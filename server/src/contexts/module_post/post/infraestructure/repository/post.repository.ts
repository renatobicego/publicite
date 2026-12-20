import {
  buildGeoAreas,
  buildGeoReachExpr,
  readGeoAreas,
} from 'src/contexts/module_shared/geo-reach/geo-reach';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';

import { Post } from '../../domain/entity/post.entity';
import {
  MatchCandidate,
  MatchCandidateCriteria,
  PostRepositoryInterface,
} from '../../domain/repository/post.repository.interface';
import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { PostGood } from '../../domain/entity/post-types/post.good.entity';
import {
  IPostGood,
  PostGoodModel,
} from '../schemas/post-types-schemas/post.good.schema';
import {
  IPostService,
  PostServiceModel,
} from '../schemas/post-types-schemas/post.service.schema';
import { PostService } from '../../domain/entity/post-types/post.service.entity';
import { PostPetition } from '../../domain/entity/post-types/post.petition.entity';
import { PostAdSpace } from '../../domain/entity/post-types/post.adspace.entity';
import {
  IPostAdSpace,
  PostAdSpaceModel,
} from '../schemas/post-types-schemas/post.adspace.schema';
import {
  IPostPetition,
  PostPetitionModel,
} from '../schemas/post-types-schemas/post.petition.schema';
import { PostUpdateDto } from '../../domain/entity/dto/post.update.dto';
import { PostType } from '../../domain/entity/enum/post-type.enum';
import {
  UserModel,
  IUser,
} from 'src/contexts/module_user/user/infrastructure/schemas/user.schema';
import { PostDocument } from '../schemas/post.schema';
import {
  checkStopWordsAndReturnSearchQuery,
  SearchType,
} from 'src/contexts/module_shared/utils/functions/checkStopWordsAndReturnSearchQuery';
import { UserLocation } from '../../domain/entity/models_graphql/HTTP-REQUEST/post.location.request';
import { PostReactionDocument } from '../schemas/post.reaction.schema';
import { PostsMemberGroupResponse } from 'src/contexts/module_shared/sharedGraphql/group.posts.member.response';
import { PostBehaviourType } from '../../domain/entity/enum/postBehaviourType.enum';
import { VisibilityEnum } from '../../domain/entity/models_graphql/HTTP-REQUEST/post.update.request';
import { PostComment } from '../../domain/entity/postComment.entity';
import { PostCommentDocument } from '../schemas/post.comment.schema';
import { EmitterService } from 'src/contexts/module_shared/event-emmiter/emmiter';
import { downgrade_plan_post_notification } from 'src/contexts/module_shared/event-emmiter/events';
import { BadRequestException } from '@nestjs/common';
import { PostReviewDocument } from 'src/contexts/module_post/PostReview/infrastructure/schemas/review.schema';
import {
  Visibility,
  Visibility_Of_Find,
} from '../../domain/entity/enum/post-visibility.enum';

export class PostRepository implements PostRepositoryInterface {
  constructor(
    private readonly logger: MyLoggerService,
    private readonly emmiter: EmitterService,
    @InjectConnection()
    private readonly connection: Connection,

    @InjectModel(PostGoodModel.modelName)
    private readonly postGoodDocument: Model<IPostGood>,

    @InjectModel(PostServiceModel.modelName)
    private readonly postServiceDocument: Model<IPostService>,

    @InjectModel(PostPetitionModel.modelName)
    private readonly postPetitionDocument: Model<IPostPetition>,

    @InjectModel(PostAdSpaceModel.modelName)
    private readonly postAdSpaceDocument: Model<IPostAdSpace>,

    @InjectModel(UserModel.modelName)
    private readonly userDocument: Model<IUser>,

    @InjectModel('PostReaction')
    private readonly postReactionDocument: Model<PostReactionDocument>,

    @InjectModel('PostComment')
    private readonly postCommentDocument: Model<PostCommentDocument>,

    @InjectModel('PostReview')
    private readonly postReviewDocument: Model<PostReviewDocument>,

    @InjectModel('Post')
    private readonly postDocument: Model<PostDocument>,
  ) {}

  async deleteAccount(id: string): Promise<any> {
    try {
      await this.postDocument.deleteMany({ author: id });
    } catch (error: any) {
      throw error;
    }
  }

  get getEmmiter() {
    return this.emmiter;
  }

  async activateOrDeactivatePost(_id: string, activate: boolean): Promise<any> {
    try {
      await this.postDocument.updateOne(
        { _id },
        { $set: { isActive: activate } },
      );
    } catch (error: any) {
      throw error;
    }
  }

  async create(
    post: Post,
    options?: { session?: ClientSession },
  ): Promise<string | null> {
    try {
      this.logger.log('Saving post in repository');
      const documentToSave = {
        title: post.getTitle,
        searchTitle: post.getSearchTitle,
        author: post.getAuthor,
        postType: post.getPostType,
        description: post.getDescription,
        searchDescription: post.getSearchDescription,
        visibility: post.getVisibility,
        recomendations: post.getRecomendations,
        price: post.getPrice,
        geoLocation: post.getGeoLocation,
        category: post.getCategory,
        comments: post.getComments,
        attachedFiles: post.getAttachedFiles,
        createAt: post.getCreateAt,
        postBehaviourType: post.getPostBehaviourType,
        isActive: post.getIsActive,
        endDate: post.getEndDate,
      };
      switch (post.getPostType.toLowerCase()) {
        case 'good':
          return this.saveGoodPost(documentToSave, post as PostGood, options);

        case 'service':
          return this.saveServicePost(
            documentToSave,
            post as PostService,
            options,
          );

        case 'petition':
          return this.savePetitionPost(
            documentToSave,
            post as PostPetition,
            options,
          );

        case PostType.adspace:
          return this.saveAdSpacePost(
            documentToSave,
            post as PostAdSpace,
            options,
          );

        default:
          this.logger.error('Invalid post type: ' + post.getPostType);
          throw Error;
      }
    } catch (error: any) {
      this.logger.error('Error creating post REPOSITORY: ' + error);
      throw error;
    }
  }

  async deletePostById(id: string): Promise<any> {
    const session = await this.connection.startSession();
    const deletePromises: any[] = [];
    const postCommentResponse: any[] = [];
    try {
      await session.withTransaction(async () => {
        const postDeleted: any = await this.postDocument
          .findByIdAndDelete(id, {
            session,
          })
          .select('author comments reactions reviews')
          .populate({ path: 'comments' })
          .lean();

        if (!postDeleted) return null;

        if (postDeleted.comments.length > 0) {
          postDeleted.comments.map((comment: { _id: any; response: any }) => {
            if (comment.response) {
              postCommentResponse.push(comment.response);
            }
          });
        }

        if (postDeleted.postType != PostType.petition) {
          deletePromises.push(
            this.postReviewDocument.deleteMany(
              { _id: { $in: postDeleted.reviews } },
              { session },
            ),
          );
        }

        deletePromises.push(
          this.postReactionDocument.deleteMany(
            { _id: { $in: postDeleted.reactions } },
            { session },
          ),

          this.postCommentDocument.deleteMany(
            {
              $or: [
                { _id: { $in: postDeleted.comments } },
                { _id: { $in: postCommentResponse } },
              ],
            },
            { session },
          ),

          this.userDocument.updateOne(
            {
              _id: postDeleted.author,
            },
            {
              $pull: { posts: postDeleted._id },
            },
            { session },
          ),

          // Los avisos de "te contactaron por este anuncio" buscan el anuncio
          // al listarse: sin él quedan rotos, así que se van con el anuncio.
          // Se usa la colección directo para no depender del módulo de
          // notificaciones.
          this.connection
            .collection('Notifications')
            .deleteMany(
              { 'frontData.contactSeller.post': postDeleted._id },
              { session },
            ),
        );

        await Promise.all(deletePromises);
      });
    } catch (error) {
      this.logger.error('Error deleting post REPOSITORY: ' + error);
      this.logger.error('Session aborted');
      throw error;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  }

  async reactivatePostsOfAuthor(
    userId: string,
    postIds: string[],
    limits: { [behaviourType: string]: number },
  ): Promise<number> {
    const ids = postIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return 0;
    const candidates = await this.postDocument
      .find({ _id: { $in: ids }, author: new Types.ObjectId(String(userId)), isActive: false })
      .select('_id postBehaviourType')
      .lean<{ _id: Types.ObjectId; postBehaviourType: string }[]>();

    const toActivate: Types.ObjectId[] = [];
    const used: { [behaviourType: string]: number } = {};
    for (const post of candidates) {
      const type = post.postBehaviourType;
      used[type] = used[type] ?? 0;
      if (used[type] < (limits[type] ?? 0)) {
        toActivate.push(post._id);
        used[type]++;
      }
    }
    if (toActivate.length === 0) return 0;
    const result = await this.postDocument.updateMany(
      { _id: { $in: toActivate } },
      { $set: { isActive: true } },
    );
    return result.modifiedCount;
  }

  async desactivateAllPost(
    userId: string,
    criteria: { [key: string]: number },
  ): Promise<void> {
    try {
      const randomIds: string[] = [];

      const userObjectId = new Types.ObjectId(userId.toString());
      for (const [postBehaviourType, count] of Object.entries(criteria)) {
        if (count > 0) {
          const aggregationPipeline = [
            {
              $match: {
                author: userObjectId,
                postBehaviourType,
                isActive: true,
              },
            },
            { $sample: { size: count } },
            { $project: { _id: 1 } },
          ];

          const randomDocuments =
            await this.postDocument.aggregate(aggregationPipeline);
          randomDocuments.forEach((doc) => randomIds.push(doc._id));
        }
      }

      if (randomIds.length === 0) {
        this.logger.log('No se encontraron documentos para desactivar.');
        console.log('No se encontraron documentos para desactivar.');
        return;
      }

      const result = await this.postDocument.updateMany(
        { _id: { $in: randomIds } },
        { $set: { isActive: false } },
      );

      console.log(`${result.modifiedCount} posts desactivados.`);
      this.emmiter.emit(downgrade_plan_post_notification, userId);
    } catch (error) {
      console.error('Error al desactivar posts:', error);
      throw error;
    }
  }

  /*
  casos de prueba
  se elimina un comeentario con respustra, se debe eliminar los dos de la bd
  Si elimino un comentario que el owner me respondio, se deberia eliminar el comentario mio como visitante y el del owner que me respondio
  

  */

  async deleteCommentById(
    id: string,
    userRequestId: string,
    isAuthorOfPost: boolean,
    isReply: boolean,
  ): Promise<void> {
    try {
      if (isAuthorOfPost) {
        this.logger.log('Deleting comment in repository... ');
        const result = await this.postDocument.updateOne(
          { author: userRequestId, comments: id },
          { $pull: { comments: id } },
        );
        if (result.modifiedCount > 0) {
          this.logger.log('Comment deleted successfully.');
          const commentDelete: any =
            await this.postCommentDocument.findOneAndDelete({ _id: id });
          if (commentDelete && commentDelete.response) {
            this.logger.log('Comment has a response, deleting it...');
            await this.postCommentDocument.deleteOne({
              _id: commentDelete.response,
            });
            this.logger.log('Comment response deleted successfully.');
          }
        }
        if (isReply) {
          await this.postCommentDocument.updateOne(
            { response: id },
            { $set: { response: null } },
          );
          await this.postCommentDocument.deleteOne({ _id: id });
          this.logger.log('Comment response deleted successfully.');
        }
      } else {
        const result = await this.postCommentDocument.findOneAndDelete({
          _id: id,
          user: userRequestId,
        });
        if (result) {
          await this.postDocument.updateOne(
            { comments: id },
            { $pull: { comments: id } },
          );
          await this.postCommentDocument.deleteOne({ _id: result.response });
        }
      }
    } catch (error: any) {
      throw error;
    }
  }

  async findPostsByAuthorId(id: string): Promise<any> {
    try {
      this.logger.log('Finding posts by author id in repository');
      const posts = await this.postDocument
        .find({ author: id })
        .select('-searchTitle -searchDescription')
        .lean();
      return posts;
    } catch (error: any) {
      this.logger.error(
        'An error was ocurred finding posts by author id: ' + id,
      );
      throw error;
    }
  }

  async findPostById(id: string): Promise<any> {
    this.logger.log('Finding post by id in repository');

    try {
      const post = await this.postDocument
        .findById(id)
        .select('-searchTitle -searchDescription')
        .populate([
          { path: 'category', model: 'PostCategory' },
          {
            path: 'author',
            model: 'User',
            select: '_id profilePhotoUrl username lastName name contact',
            populate: { path: 'contact', model: 'Contact' },
          },
          {
            path: 'reactions',
            model: 'PostReaction',
            select: 'user reaction _id',
          },
          {
            path: 'reviews',
            model: 'PostReview',
          },
          {
            path: 'comments',
            model: 'PostComment',
            populate: [
              {
                path: 'user',
                model: 'User',
                select: '_id profilePhotoUrl username',
              },
              {
                path: 'response',
                model: 'PostComment',
                populate: {
                  path: 'user',
                  model: 'User',
                  select: '_id profilePhotoUrl username',
                },
              },
            ],
          },
        ])
        .lean();

      return post;
    } catch (error: any) {
      this.logger.error('An error occurred finding post by id: ' + id);
      throw error;
    }
  }

  async findMatchPost(postType: string, searchTerm: string): Promise<any> {
    try {
      return await this.postDocument
        .findOne({
          postType,
          $or: [
            { searchTitle: { $regex: searchTerm } },
            { searchDescription: { $regex: searchTerm } },
          ],
        })
        .populate([
          {
            path: 'reviews',
            model: 'PostReview',
          },
        ])
        .lean();
    } catch (error: any) {
      throw error;
    }
  }

  async findFriendPosts(
    postType: string,
    userRelationMap: Map<string, string[]>,
    page: number,
    limit: number,
    searchTerm?: string,
  ): Promise<any> {
    try {
      const conditions = Array.from(userRelationMap.entries()).map(
        ([key, value]) => ({
          author: key,
          'visibility.post': { $in: value },
        }),
      );

      let friendPosts: any;

      if (searchTerm) {
        const textSearchQuery = checkStopWordsAndReturnSearchQuery(
          searchTerm,
          SearchType.post,
        );
        if (!textSearchQuery) {
          this.logger.log(
            'No valid search terms provided. Returning empty result.',
          );
          return { posts: [], hasMore: false };
        }

        friendPosts = await this.postDocument
          .find({
            $and: [
              { postType, isActive: true },
              { $or: conditions },
              {
                $or: [
                  { searchTitle: { $regex: textSearchQuery, $options: 'i' } },
                  {
                    searchDescription: {
                      $regex: textSearchQuery,
                      $options: 'i',
                    },
                  },
                ],
              },
            ],
          })
          .populate([
            {
              path: 'reviews',
              model: 'PostReview',
            },
          ])
          .skip((page - 1) * limit)
          .limit(limit + 1);
      } else {
        friendPosts = await this.postDocument
          .find({
            postType,
            isActive: true,
            $or: conditions,
          })
          .populate([
            {
              path: 'author',
              model: 'User',
              select: '_id profilePhotoUrl username lastName name contact',
              populate: [
                {
                  path: 'contact',
                  model: 'Contact',
                },
              ],
            },
            {
              path: 'reviews',
              model: 'PostReview',
            },
          ])
          .skip((page - 1) * limit)
          .limit(limit + 1);
      }
      if (!friendPosts || friendPosts.length === 0) {
        return { posts: [], hasMore: false };
      }

      const hasMore = friendPosts.length > limit;
      const postResponse = friendPosts.slice(0, limit);

      return {
        posts: postResponse,
        hasMore,
      };
    } catch (error: any) {
      this.logger.error('Error fetching friend posts:', error.message);
      throw new Error('Unable to fetch friend posts. Please try again later.');
    }
  }

  async findAllFriendsPosts(
    userRelationMap: Map<string, string[]>,
    page: number,
    limit: number,
    searchTerm?: string,
  ): Promise<any> {
    try {
      const conditions = Array.from(userRelationMap.entries()).map(
        ([key, value]) => ({
          author: key,
          'visibility.post': { $in: value },
        }),
      );

      let friendPosts: any;

      if (searchTerm) {
        const textSearchQuery = checkStopWordsAndReturnSearchQuery(
          searchTerm,
          SearchType.post,
        );
        if (!textSearchQuery) {
          this.logger.log(
            'No valid search terms provided. Returning empty result.',
          );
          return { posts: [], hasMore: false };
        }

        friendPosts = await this.postDocument
          .find({
            $and: [
              { isActive: true },
              { $or: conditions },
              {
                $or: [
                  { searchTitle: { $regex: textSearchQuery, $options: 'i' } },
                  {
                    searchDescription: {
                      $regex: textSearchQuery,
                      $options: 'i',
                    },
                  },
                ],
              },
            ],
          })
          .populate([
            {
              path: 'reviews',
              model: 'PostReview',
            },
          ])
          .skip((page - 1) * limit)
          .limit(limit + 1);
      } else {
        friendPosts = await this.postDocument
          .find({
            isActive: true,
            $or: conditions,
          })
          .populate([
            {
              path: 'author',
              model: 'User',
              select: '_id profilePhotoUrl username lastName name contact',
              populate: [
                {
                  path: 'contact',
                  model: 'Contact',
                },
              ],
            },
            {
              path: 'reviews',
              model: 'PostReview',
            },
          ])
          .skip((page - 1) * limit)
          .limit(limit + 1);
      }
      if (!friendPosts || friendPosts.length === 0) {
        return { posts: [], hasMore: false };
      }

      const hasMore = friendPosts.length > limit;
      const postResponse = friendPosts.slice(0, limit);

      return {
        posts: postResponse,
        hasMore,
      };
    } catch (error: any) {
      this.logger.error('Error fetching friend posts:', error.message);
      throw new Error('Unable to fetch friend posts. Please try again later.');
    }
  }

  /**
   * Candidatos para Match IA.
   *
   * El filtro de visibilidad vive acá (y no en el módulo de match) para que haya
   * una sola definición de "qué anuncio puede ver alguien que no es de la red
   * del autor": públicos, de comportamiento libre, activos y sin vencer.
   * Los anuncios de agenda quedan fuera a propósito: Match se pide sin contexto
   * de relación, así que incluirlos expondría contenido privado.
   */
  async findCandidatesForMatch(
    criteria: MatchCandidateCriteria,
  ): Promise<MatchCandidate[]> {
    try {
      const today = new Date();
      const limit = Math.min(Math.max(Math.floor(criteria.limit) || 20, 1), 50);

      const query: any = {
        isActive: true,
        endDate: { $gte: today },
        'visibility.post': Visibility.public,
        postBehaviourType: PostBehaviourType.libre,
      };

      // Las keywords ya vienen normalizadas por el servicio de match, igual que
      // searchTitle/searchDescription (sin acentos, sin emojis, minúsculas).
      // El mínimo es 2 caracteres para no perder términos reales como "tv" o "pc".
      const keywords = (criteria.keywords ?? [])
        .map((keyword) => keyword.trim())
        .filter((keyword) => keyword.length >= 2)
        .map((keyword) => keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

      const categoryIds = (criteria.categoryIds ?? [])
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));

      // Keywords y categorías se combinan con OR, no con AND: las categorías las
      // infiere el modelo sin conocer el catálogo real, así que una categoría mal
      // adivinada NO puede descartar un anuncio que coincide por título o
      // descripción (era el motivo de que Match no devolviera nunca resultados).
      // El ranking posterior de la IA se encarga de la precisión.
      const relevanceFilters: any[] = [];
      if (keywords.length) {
        const keywordPattern = keywords.join('|');
        relevanceFilters.push(
          { searchTitle: { $regex: keywordPattern, $options: 'i' } },
          { searchDescription: { $regex: keywordPattern, $options: 'i' } },
        );
      }
      if (categoryIds.length) {
        relevanceFilters.push({ category: { $in: categoryIds } });
      }

      // Sin ninguna señal de relevancia devolver todo sería ruido puro.
      if (relevanceFilters.length === 0) return [];

      query.$or = relevanceFilters;

      if (criteria.postType) query.postType = criteria.postType;

      if (criteria.priceMin != null || criteria.priceMax != null) {
        query.price = {};
        if (criteria.priceMin != null) query.price.$gte = criteria.priceMin;
        if (criteria.priceMax != null) query.price.$lte = criteria.priceMax;
      }

      if (criteria.excludeAuthorId && Types.ObjectId.isValid(criteria.excludeAuthorId)) {
        query.author = { $ne: new Types.ObjectId(criteria.excludeAuthorId) };
      }

      const posts = await this.postDocument
        .find(query)
        .select(
          '_id title description price postType imagesUrls attachedFiles category',
        )
        .populate({ path: 'category', model: 'PostCategory', select: 'label' })
        .limit(limit)
        .lean();

      return posts.map((post: any) => ({
        postId: post._id.toString(),
        title: post.title ?? '',
        description: post.description ?? '',
        price: post.price ?? 0,
        postType: post.postType ?? '',
        // PostPetition no tiene imagesUrls: hay que degradar sin romper.
        imageUrl:
          post.imagesUrls?.[0] ?? post.attachedFiles?.[0]?.url ?? null,
        categoryLabels: Array.isArray(post.category)
          ? post.category
              .map((category: any) => category?.label)
              .filter(Boolean)
          : [],
      }));
    } catch (error: any) {
      this.logger.error('Error buscando candidatos para match:', error.message);
      throw new Error('No se pudieron buscar anuncios similares.');
    }
  }

  async findPostSummaryForMatch(postId: string): Promise<MatchCandidate | null> {
    if (!Types.ObjectId.isValid(postId)) return null;

    const post: any = await this.postDocument
      .findById(postId)
      .select('_id title description price postType imagesUrls attachedFiles category')
      .populate({ path: 'category', model: 'PostCategory', select: 'label' })
      .lean();

    if (!post) return null;

    return {
      postId: post._id.toString(),
      title: post.title ?? '',
      description: post.description ?? '',
      price: post.price ?? 0,
      postType: post.postType ?? '',
      imageUrl: post.imagesUrls?.[0] ?? post.attachedFiles?.[0]?.url ?? null,
      categoryLabels: Array.isArray(post.category)
        ? post.category.map((category: any) => category?.label).filter(Boolean)
        : [],
    };
  }

  async isPostAuthor(postId: string, userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(postId) || !Types.ObjectId.isValid(userId)) {
      return false;
    }
    const post = await this.postDocument
      .findOne({ _id: postId, author: new Types.ObjectId(userId) })
      .select('_id')
      .lean();
    return post != null;
  }

  async findCategoryIdsByLabels(labels: string[]): Promise<string[]> {
    const clean = (labels ?? [])
      .map((label) => label?.trim())
      .filter((label) => label && label.length >= 2)
      .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

    if (clean.length === 0) return [];

    const categories = await this.connection
      .collection('postcategories')
      .find({ label: { $regex: clean.join('|'), $options: 'i' } })
      .limit(20)
      .toArray();

    return categories.map((category: any) => category._id.toString());
  }

  async findAllPostByPostType(
    page: number,
    limit: number,
    postType: string,
    userLocation: UserLocation,
    searchTerm?: string,
    userRequestId?: string,
    adSpaceMedium?: string,
  ): Promise<any> {
    try {
      this.logger.log(`Finding posts by postType: ${postType}`);
      const today = new Date();
      const viewerAreas = buildGeoAreas(userLocation.areas);

      // Prepara el stage de filtrado
      const matchStage: any = {
        postType,
        'visibility.post': 'public',
        isActive: true,
        endDate: { $gte: today },
      };
      // Espacios publicitarios: sub-solapa por medio (radio, TV…).
      if (adSpaceMedium) matchStage['adSpace.medium'] = adSpaceMedium;

      if (userRequestId) {
        matchStage.author = { $ne: userRequestId };
      }

      // Si se especifica un término de búsqueda, lo procesamos
      if (searchTerm) {
        const textSearchQuery = checkStopWordsAndReturnSearchQuery(
          searchTerm,
          SearchType.post,
        );
        if (!textSearchQuery) {
          this.logger.log(
            'No valid search terms provided. Returning empty result.',
          );
          return { posts: [], hasMore: false };
        }

        matchStage.$or = [
          { searchTitle: { $regex: textSearchQuery, $options: 'i' } },
          { searchDescription: { $regex: textSearchQuery, $options: 'i' } },
        ];
        matchStage.postBehaviourType = 'libre';
      }

      // Agregación optimizada
      const posts = await this.postDocument.aggregate([
        {
          $geoNear: {
            near: {
              type: 'Point',
              coordinates: [userLocation.longitude, userLocation.latitude],
            },
            distanceField: 'distance',
            spherical: true,
            query: matchStage,
          },
        },
        {
          $match: {
            $expr: buildGeoReachExpr('$distance', viewerAreas),
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'author',
            foreignField: '_id',
            as: 'author',
            pipeline: [
              {
                $project: {
                  _id: 1,
                  profilePhotoUrl: 1,
                  username: 1,
                  lastName: 1,
                  name: 1,
                  contact: 1,
                },
              },
            ], // Solo traemos los campos necesarios
          },
        },
        { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'contacts',
            localField: 'author.contact',
            foreignField: '_id',
            as: 'author.contact',
            pipeline: [
              {
                $project: {
                  _id: 1,
                  facebook: 1,
                  phone: 1,
                  instagram: 1,
                  website: 1,
                  x: 1,
                },
              },
            ], // Solo traemos los campos necesarios
          },
        },
        {
          $unwind: {
            path: '$author.contact',
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $lookup: {
            from: 'postcategories',
            localField: 'category',
            foreignField: '_id',
            as: 'category',
            pipeline: [{ $project: { _id: 1, label: 1 } }], // Solo traemos los campos necesarios
          },
        },
        {
          $addFields: {
            author: {
              _id: '$author._id',
              profilePhotoUrl: '$author.profilePhotoUrl',
              username: '$author.username',
              lastName: '$author.lastName',
              name: '$author.name',
              contact: '$author.contact',
            },
            categories: {
              $map: {
                input: '$category',
                as: 'category',
                in: {
                  _id: '$$category._id',
                  label: '$$category.label',
                },
              },
            },
          },
        },
        // Paginación optimizada
        // Geolocalizados: del más cercano al más lejano (el más lejano, último).
        { $sort: { distance: 1, _id: 1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit + 1 },
      ]);
      if (!posts) {
        return { posts: [], hasMore: false };
      }

      // Determinamos si hay más posts basados en el límite
      const hasMore = posts.length > limit;
      const postResponse = posts.slice(0, limit); // Solo devolvemos hasta el límite

      return {
        posts: postResponse,
        hasMore,
      };
    } catch (error: any) {
      this.logger.error(
        `An error occurred finding all posts by postType: ${postType}`,
        error,
      );
      throw error;
    }
  }

  async findAllPostsGlobal(
    page: number,
    limit: number,
    userLocation: UserLocation,
    userRelationMap?: Map<string, string[]>,
    searchTerm?: string,
  ): Promise<any> {
    try {
      this.logger.log('Finding all posts (global)');
      const today = new Date();
      const viewerAreas = buildGeoAreas(userLocation.areas);

      const isAuthenticated = userRelationMap !== undefined;
      const openVisibility = isAuthenticated ? ['public', 'registered'] : ['public'];

      const andClauses: any[] = [
        { isActive: true, endDate: { $gte: today } },
      ];

      if (userRelationMap && userRelationMap.size > 0) {
        const friendConditions = Array.from(userRelationMap.entries()).map(
          ([authorId, visibilityValues]) => ({
            author: new Types.ObjectId(authorId),
            'visibility.post': { $in: visibilityValues },
          }),
        );
        andClauses.push({
          $or: [
            { 'visibility.post': { $in: openVisibility } },
            ...friendConditions,
          ],
        });
      } else {
        andClauses.push({ 'visibility.post': { $in: openVisibility } });
      }

      if (searchTerm) {
        const textSearchQuery = checkStopWordsAndReturnSearchQuery(
          searchTerm,
          SearchType.post,
        );
        if (!textSearchQuery) {
          this.logger.log('No valid search terms. Returning empty result.');
          return { posts: [], hasMore: false };
        }
        andClauses.push({
          $or: [
            { searchTitle: { $regex: textSearchQuery, $options: 'i' } },
            { searchDescription: { $regex: textSearchQuery, $options: 'i' } },
          ],
        });
        andClauses.push({ postBehaviourType: 'libre' });
      }

      const matchStage = { $and: andClauses };

      const friendAuthorIds =
        userRelationMap && userRelationMap.size > 0
          ? Array.from(userRelationMap.keys()).map(
              (id) => new Types.ObjectId(id),
            )
          : [];

      const geoExpr =
        friendAuthorIds.length > 0
          ? {
              $expr: {
                $or: [
                  { $in: ['$author', friendAuthorIds] },
                  buildGeoReachExpr('$distance', viewerAreas),
                ],
              },
            }
          : { $expr: buildGeoReachExpr('$distance', viewerAreas) };

      const pipeline: any[] = [
        {
          $geoNear: {
            near: {
              type: 'Point',
              coordinates: [userLocation.longitude, userLocation.latitude],
            },
            distanceField: 'distance',
            spherical: true,
            query: matchStage,
          },
        },
        { $match: geoExpr },
      ];

      const posts = await this.postDocument.aggregate([
        ...pipeline,
        {
          $lookup: {
            from: 'users',
            localField: 'author',
            foreignField: '_id',
            as: 'author',
            pipeline: [
              {
                $project: {
                  _id: 1,
                  profilePhotoUrl: 1,
                  username: 1,
                  lastName: 1,
                  name: 1,
                  contact: 1,
                },
              },
            ],
          },
        },
        { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'contacts',
            localField: 'author.contact',
            foreignField: '_id',
            as: 'author.contact',
            pipeline: [
              {
                $project: {
                  _id: 1,
                  facebook: 1,
                  phone: 1,
                  instagram: 1,
                  website: 1,
                  x: 1,
                },
              },
            ],
          },
        },
        {
          $unwind: {
            path: '$author.contact',
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $lookup: {
            from: 'postcategories',
            localField: 'category',
            foreignField: '_id',
            as: 'category',
            pipeline: [{ $project: { _id: 1, label: 1 } }],
          },
        },
        {
          $addFields: {
            author: {
              _id: '$author._id',
              profilePhotoUrl: '$author.profilePhotoUrl',
              username: '$author.username',
              lastName: '$author.lastName',
              name: '$author.name',
              contact: '$author.contact',
            },
            categories: {
              $map: {
                input: '$category',
                as: 'category',
                in: {
                  _id: '$$category._id',
                  label: '$$category.label',
                },
              },
            },
          },
        },
        { $sort: { createAt: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit + 1 },
      ]);

      if (!posts) {
        return { posts: [], hasMore: false };
      }

      const hasMore = posts.length > limit;
      const postResponse = posts.slice(0, limit);

      return {
        posts: postResponse,
        hasMore,
      };
    } catch (error: any) {
      this.logger.error('An error occurred finding all posts (global)', error);
      throw error;
    }
  }

  async findAllPosts(
    page: number,
    limit: number,
    userLocation: UserLocation,
    searchTerm?: string,
    userRequestId?: string,
  ): Promise<any> {
    try {
      try {
        this.logger.log('Finding all posts');
        const today = new Date();
        const viewerAreas = buildGeoAreas(userLocation.areas);

        // Prepara el stage de filtrado
        const matchStage: any = {
          'visibility.post': 'public',
          isActive: true,
          endDate: { $gte: today },
        };

        if (userRequestId) {
          matchStage.author = { $ne: userRequestId };
        }

        // Si se especifica un término de búsqueda, lo procesamos
        if (searchTerm) {
          const textSearchQuery = checkStopWordsAndReturnSearchQuery(
            searchTerm,
            SearchType.post,
          );
          if (!textSearchQuery) {
            this.logger.log(
              'No valid search terms provided. Returning empty result.',
            );
            return { posts: [], hasMore: false };
          }

          matchStage.$or = [
            { searchTitle: { $regex: textSearchQuery, $options: 'i' } },
            { searchDescription: { $regex: textSearchQuery, $options: 'i' } },
          ];
          matchStage.postBehaviourType = 'libre';
        }

        // Agregación optimizada
        const posts = await this.postDocument.aggregate([
          {
            $geoNear: {
              near: {
                type: 'Point',
                coordinates: [userLocation.longitude, userLocation.latitude],
              },
              distanceField: 'distance',
              spherical: true,
              query: matchStage,
            },
          },
          {
            $match: {
              $expr: buildGeoReachExpr('$distance', viewerAreas),
            },
          },
          {
            $lookup: {
              from: 'users',
              localField: 'author',
              foreignField: '_id',
              as: 'author',
              pipeline: [
                {
                  $project: {
                    _id: 1,
                    profilePhotoUrl: 1,
                    username: 1,
                    lastName: 1,
                    name: 1,
                    contact: 1,
                  },
                },
              ], // Solo traemos los campos necesarios
            },
          },
          { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: 'contacts',
              localField: 'author.contact',
              foreignField: '_id',
              as: 'author.contact',
              pipeline: [
                {
                  $project: {
                    _id: 1,
                    facebook: 1,
                    phone: 1,
                    instagram: 1,
                    website: 1,
                    x: 1,
                  },
                },
              ], // Solo traemos los campos necesarios
            },
          },
          {
            $unwind: {
              path: '$author.contact',
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $lookup: {
              from: 'postcategories',
              localField: 'category',
              foreignField: '_id',
              as: 'category',
              pipeline: [{ $project: { _id: 1, label: 1 } }], // Solo traemos los campos necesarios
            },
          },
          {
            $addFields: {
              author: {
                _id: '$author._id',
                profilePhotoUrl: '$author.profilePhotoUrl',
                username: '$author.username',
                lastName: '$author.lastName',
                name: '$author.name',
                contact: '$author.contact',
              },
              categories: {
                $map: {
                  input: '$category',
                  as: 'category',
                  in: {
                    _id: '$$category._id',
                    label: '$$category.label',
                  },
                },
              },
            },
          },
          // Paginación optimizada
          // Geolocalizados: del más cercano al más lejano (el más lejano, último).
          { $sort: { distance: 1, _id: 1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit + 1 },
        ]);
        if (!posts) {
          return { posts: [], hasMore: false };
        }

        // Determinamos si hay más posts basados en el límite
        const hasMore = posts.length > limit;
        const postResponse = posts.slice(0, limit); // Solo devolvemos hasta el límite

        return {
          posts: postResponse,
          hasMore,
        };
      } catch (error: any) {
        this.logger.error('An error occurred finding all posts', error);
        throw error;
      }
    } catch (error: any) {
      throw error;
    }
  }

  async findPostOfGroupMembers(
    membersId: any[],
    conditionsOfSearch: any[],
    userLocation: UserLocation,
    limit: number,
    page: number,
  ): Promise<PostsMemberGroupResponse | null> {
    try {
      if (membersId.length === 0) return { userAndPosts: [], hasMore: false };
      const viewerAreas = buildGeoAreas(userLocation.areas);
      const pipeline: any[] = [
        {
          $geoNear: {
            near: {
              type: 'Point',
              coordinates: [userLocation.longitude, userLocation.latitude],
            },
            distanceField: 'distance',
            spherical: true,
          },
        },
        {
          $match: {
            $or: [
              {
                $and: [
                  {
                    author: {
                      $in: membersId.map((f) => new Types.ObjectId(f)),
                    },
                  },
                  { postBehaviourType: 'libre' },
                  { isActive: true },
                  { $expr: buildGeoReachExpr('$distance', viewerAreas) },
                ],
              },
              {
                $and: [
                  { $or: conditionsOfSearch },
                  { postBehaviourType: 'agenda' },
                  { isActive: true },
                ],
              },
            ],
          },
        },
        {
          $addFields: {
            authorObjectId: { $toObjectId: '$author' }, // Convierte el autor a ObjectId
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'authorObjectId',
            foreignField: '_id',
            as: 'author',
            pipeline: [
              {
                $project: {
                  _id: 1,
                  name: 1,
                  lastName: 1,
                  profilePhotoUrl: 1,
                  username: 1,
                },
              },
            ],
          },
        },
        { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'postreviews', // NOMBRE SCHEMA
            localField: 'reviews', // El campo en 'posts' que contiene los ObjectId de 'PostReview'
            foreignField: '_id', // El campo que se compara en la colección 'PostReview'
            as: 'reviews', // El nombre del campo donde se guardarán las reseñas pobladas
          },
        },
        { $skip: (page - 1) * limit },
        { $limit: limit + 1 }, // Se toma 1 extra para verificar si hay más páginas
      ];

      const posts = await this.postDocument.aggregate(pipeline);
      if (!posts || posts.length === 0) {
        return { userAndPosts: [], hasMore: false };
      }

      const hasMore = posts.length > limit;
      const postResponse = posts.slice(0, limit);

      return {
        userAndPosts: postResponse,
        hasMore,
      };
    } catch (error: any) {
      console.error(error);
      throw error;
    }
  }

  async findPostByIdAndCategoryPostsRecomended(id: string): Promise<any> {
    try {
      const today = new Date();
      const postById = await this.findPostById(id);
      if (!postById) return { post: null, recomended: [] };
      const category = postById.category?.[0]?._id ?? null;
      const userLocation = postById.geoLocation.location.coordinates;
      // Recomendados: se miran desde el anuncio, con sus propias zonas.
      const viewerAreas = readGeoAreas(postById.geoLocation?.areas);
      const query: Record<string, any> = {
        isActive: true,
        endDate: { $gte: today },
        category: category,
        _id: { $ne: postById._id },
        postType: postById.postType,
      };
      // Los espacios publicitarios no tienen categoría: se recomiendan por medio.
      if (postById.postType === PostType.adspace) {
        delete query.category;
        query['adSpace.medium'] = postById.adSpace?.medium;
      }

      const pipeline: any = [
        {
          $geoNear: {
            near: {
              type: 'Point',
              coordinates: userLocation,
            },
            distanceField: 'distance',
            spherical: true,
            query: query,
          },
        },
        {
          $match: {
            $expr: buildGeoReachExpr('$distance', viewerAreas),
          },
        },
        { $limit: 4 }, // Limitar los resultados a 4
      ];

      if (postById.postType !== PostType.petition) {
        pipeline.push({
          $lookup: {
            from: 'postreviews', // NOMBRE SCHEMA
            localField: 'reviews', // El campo en 'posts' que contiene los ObjectId de 'PostReview'
            foreignField: '_id', // El campo que se compara en la colección 'PostReview'
            as: 'reviews', // El nombre del campo donde se guardarán las reseñas pobladas
          },
        });
      }

      const posts = await this.postDocument.aggregate(pipeline);

      return {
        post: postById,
        recomended: posts,
      };
    } catch (error: any) {
      throw error;
    }
  }

  async setResponseOnComment(
    commentId: string,
    responseId: string,
    session: any,
  ): Promise<any> {
    try {
      return await this.postCommentDocument.updateOne(
        { _id: commentId },
        { $set: { response: responseId } },
        { session },
      );
    } catch (error: any) {
      throw error;
    }
  }

  async savePostComment(postComment: PostComment, session?: any): Promise<any> {
    try {
      const postCommentDocument = new this.postCommentDocument(postComment);
      const postCommentSaved = await postCommentDocument.save({ session });
      const populatedPostComment = await postCommentSaved.populate({
        path: 'user',
        select: 'username profilePhotoUrl',
      });
      return populatedPostComment;
    } catch (error: any) {
      throw error;
    }
  }

  async saveGoodPost(
    baseObj: any,
    post: PostGood,
    options?: { session?: ClientSession },
  ): Promise<string | null> {
    try {
      const newPost = {
        ...baseObj,
        imagesUrls: post.getImageUrls,
        year: post.getYear,
        brand: post.getBrand,
        modelType: post.getModel,
        reviews: post.getReviews,
        condition: post.getCondition,
      };
      const postPostedDocument = new this.postGoodDocument(newPost);
      const documentSaved: any = await postPostedDocument.save(options);
      this.logger.log('Post good created successfully');
      return documentSaved._id.toString() ?? null;
    } catch (error: any) {
      this.logger.error('Error creating PostGood REPOSITORY: ' + error);
      throw error;
    }
  }
  async saveServicePost(
    baseObj: any,
    post: PostService,
    options?: { session?: ClientSession },
  ): Promise<string | null> {
    try {
      const newPost = {
        ...baseObj,
        frequencyPrice: post.getfrequencyPrice,
        imagesUrls: post.getImageUrls,
        reviews: post.getReviews,
      };

      const postPostedDocument = new this.postServiceDocument(newPost);
      const documentSaved: any = await postPostedDocument.save(options);

      this.logger.log('Post service created successfully');
      return documentSaved._id.toString() ?? null;
    } catch (error: any) {
      this.logger.error('Error creating PostService REPOSITORY: ' + error);
      throw error;
    }
  }

  async savePetitionPost(
    baseObj: any,
    post: PostPetition,
    options?: { session?: ClientSession },
  ): Promise<string | null> {
    try {
      const newPost = {
        ...baseObj,
        toPrice: post.getToPrice,
        frequencyPrice: post.getFrequencyPrice,
        petitionType: post.getPetitionType,
      };

      const postPostedDocument = new this.postPetitionDocument(newPost);
      const documentSaved: any = await postPostedDocument.save(options);
      this.logger.log('Post service created successfully');
      return documentSaved._id.toString() ?? null;
    } catch (error: any) {
      this.logger.error('Error creating PostService REPOSITORY: ' + error);
      throw error;
    }
  }

  async saveAdSpacePost(
    baseObj: any,
    post: PostAdSpace,
    options?: { session?: ClientSession },
  ): Promise<string | null> {
    const postPostedDocument = new this.postAdSpaceDocument({
      ...baseObj,
      frequencyPrice: post.getfrequencyPrice,
      imagesUrls: post.getImageUrls,
      reviews: post.getReviews,
      adSpace: post.getAdSpace,
    });
    const documentSaved: any = await postPostedDocument.save(options);
    this.logger.log('Post ad space created successfully');
    return documentSaved._id.toString() ?? null;
  }

  /** Tipo de un anuncio (para reglas que dependen de él), o null si no existe. */
  async findAdSpaceById(
    id: string,
  ): Promise<{ postType: string; adSpace?: any } | null> {
    const doc: any = await this.postDocument
      .findById(id)
      .select('postType adSpace')
      .lean();
    return doc ? { postType: doc.postType, adSpace: doc.adSpace } : null;
  }

  async findPostTypeById(id: string): Promise<string | null> {
    const doc: any = await this.postDocument
      .findById(id)
      .select('postType')
      .lean();
    return doc?.postType ?? null;
  }

  async setCommenOnPost(
    postId: string,
    postCommentId: string,
    session?: any,
  ): Promise<any> {
    try {
      await this.postDocument.updateOne(
        { _id: postId },
        { $push: { comments: postCommentId } },
        { session },
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findMediaInfo(id: string): Promise<{
    author: string;
    imagesUrls: string[];
    mediaSizes: { key: string; sizeBytes: number }[];
  } | null> {
    const doc: any = await this.postDocument
      .findById(id)
      .select('author imagesUrls mediaSizes')
      .lean();
    if (!doc) return null;
    return {
      author: doc.author?.toString(),
      imagesUrls: doc.imagesUrls ?? [],
      mediaSizes: doc.mediaSizes ?? [],
    };
  }

  async setMediaSizes(
    id: string,
    mediaSizes: { key: string; sizeBytes: number }[],
    session?: any,
  ): Promise<void> {
    await this.postDocument.updateOne(
      { _id: id },
      { $set: { mediaSizes } },
      { session },
    );
  }

  async updatePostById(
    postUpdate: PostUpdateDto,
    id: string,
    postType: string,
  ): Promise<any> {
    try {
      let postId;
      switch (postType) {
        case PostType.good:
          this.logger.warn('Updating POST TYPE: ' + postType);
          postId = await this.postGoodDocument.findByIdAndUpdate(
            id,
            postUpdate,
          );
          return postId?._id;
        case PostType.service:
          this.logger.warn('Updating POST TYPE: ' + postType);
          postId = await this.postServiceDocument.findByIdAndUpdate(
            id,
            postUpdate,
          );
          return postId?._id;
        case PostType.petition:
          this.logger.warn('Updating POST TYPE: ' + postType);
          postId = await this.postPetitionDocument.findByIdAndUpdate(
            id,
            postUpdate,
          );
          return postId?._id;
        case PostType.adspace:
          this.logger.warn('Updating POST TYPE: ' + postType);
          postId = await this.postAdSpaceDocument.findByIdAndUpdate(
            id,
            postUpdate,
            { runValidators: true },
          );
          return postId?._id;
        default:
          this.logger.error(
            'Invalid post type we could not update: ' + postType,
          );
          throw new BadRequestException();
      }
    } catch (error: any) {
      throw error;
    }
  }

  async updateCommentById(
    id: string,
    comment: string,
    userRequestId: string,
  ): Promise<any> {
    try {
      return await this.postCommentDocument.updateOne(
        { _id: id, user: userRequestId },
        { $set: { comment, isEdited: true } },
        { new: true },
      );
    } catch (error: any) {
      throw error;
    }
  }

  async updateEndDateFromPostById(
    postId: string,
    userRequestId: string,
    newDate: Date,
  ): Promise<any> {
    try {
      await this.postDocument.updateOne(
        { _id: postId, author: userRequestId },
        { $set: { endDate: newDate } },
      );

      this.logger.log(
        `Updating end date from post with id: ${postId} successfully updated`,
      );
      return `End Date from post with id: ${postId} successfully updated`;
    } catch (error: any) {
      this.logger.error('Error updating end date:', error);
      throw error;
    }
  }

  async updateBehaviourType(
    _id: string,
    objectUpdate: {
      postBehaviourType: PostBehaviourType;
      visibility: VisibilityEnum;
    },
  ): Promise<any> {
    try {
      await this.postDocument.updateOne({ _id }, objectUpdate);
    } catch (error: any) {
      throw error;
    }
  }

  async makeReactionSchemaAndSetReactionToPost(
    postId: string,
    reaction: { user: string; reaction: string },
    session: any,
  ): Promise<any> {
    try {
      const postReaction = new this.postReactionDocument(reaction);
      const postReactionSaved = await postReaction.save(session);
      if (!postReactionSaved._id) {
        throw new Error('Error saving post reaction');
      }
      await this.postDocument
        .updateOne(
          { _id: postId },
          { $push: { reactions: postReactionSaved._id } },
        )
        .session(session);

      return postReactionSaved._id;
    } catch (error: any) {
      throw error;
    }
  }

  async removeReactionFromPost(
    userRequestId: string,
    _id: string,
  ): Promise<any> {
    try {
      const result = await this.postReactionDocument.deleteOne({
        user: userRequestId,
        _id: _id,
      });
      if (result.deletedCount > 0) {
        await this.postDocument.updateOne(
          { reactions: _id },
          { $pull: { reactions: _id } },
        );
      }
    } catch (error: any) {
      throw error;
    }
  }
}

