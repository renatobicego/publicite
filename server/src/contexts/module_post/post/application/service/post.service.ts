import { BadRequestException, Inject } from '@nestjs/common';
import { ClientSession, Connection } from 'mongoose';
import { InjectConnection } from '@nestjs/mongoose';

import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { UserServiceInterface } from 'src/contexts/module_user/user/domain/service/user.service.interface';
import { PostUpdateDto } from '../../domain/entity/dto/post.update.dto';
import { PostRepositoryInterface } from '../../domain/repository/post.repository.interface';
import { PostServiceInterface } from '../../domain/service/post.service.interface';
import { PostRequest } from '../../domain/entity/models_graphql/HTTP-REQUEST/post.request';
import { PostFactory } from '../post-factory/post.factory';
import { PostType } from '../../domain/entity/enum/post-type.enum';
import { UserLocation } from '../../domain/entity/models_graphql/HTTP-REQUEST/post.location.request';
import { removeAccents_removeEmojisAndToLowerCase } from '../../domain/utils/normalice.data';
import {
  checkStopWordsAndReturnSearchQuery,
  SearchType,
} from 'src/contexts/module_shared/utils/functions/checkStopWordsAndReturnSearchQuery';
import {
  makeUserRelationMapWithoutHierarchy,
  makeUserRelationHierarchyMap,
} from 'src/contexts/module_shared/utils/functions/makeUserRelationHierarchyMap';
import { PostsMemberGroupResponse } from 'src/contexts/module_shared/sharedGraphql/group.posts.member.response';
import { PostLimitResponseGraphql } from '../../domain/entity/models_graphql/HTTP-RESPONSE/post.limit.response.graphql';
import { PostBehaviourType } from '../../domain/entity/enum/postBehaviourType.enum';
import {
  Visibility,
  Visibility_Of_Find,
} from '../../domain/entity/enum/post-visibility.enum';
import { VisibilityEnum } from '../../domain/entity/models_graphql/HTTP-REQUEST/post.update.request';
import { PostComment } from '../../domain/entity/postComment.entity';
import { normalizeAdSpace } from '../functions/adSpace';
import { AD_SPACE_MEDIA_NAME_FROM_ACCOUNT } from '../../domain/entity/enum/post-adspace.enums';
import {
  mergePostMediaSizes,
  sumMediaSizes,
  USER_STORAGE_USAGE_SERVICE,
  UserStorageUsageService,
} from 'src/contexts/module_shared/storage/user-storage.usage.service';

export class PostService implements PostServiceInterface {
  constructor(
    @Inject('PostRepositoryInterface')
    private readonly postRepository: PostRepositoryInterface,
    @InjectConnection() private readonly connection: Connection,
    private readonly logger: MyLoggerService,
    @Inject('UserServiceInterface')
    private readonly userService: UserServiceInterface,
    @Inject(USER_STORAGE_USAGE_SERVICE)
    private readonly storageUsage: UserStorageUsageService,
  ) {}

  /**
   * Cupo de almacenamiento del usuario (blogs + fotos y videos de anuncios).
   * Sólo con `PRODUCTION_STORAGE_LIMIT_ENABLED`. `excludePostId` deja afuera el
   * anuncio que se está editando, que se cuenta con `newBytes`.
   */
  private async assertStorageFits(
    userId: string,
    newBytes: number,
    session?: ClientSession,
    excludePostId?: string,
  ): Promise<void> {
    if (newBytes <= 0) return;
    const limits = await this.userService.getProductionLimitsFromUserByUserId(
      userId,
      session,
    );
    if (!limits.storageLimitEnabled) return;
    const [productionBytes, otherPostsBytes] = await Promise.all([
      this.storageUsage.getProductionBytes(userId, session),
      this.storageUsage.getPostMediaBytes(userId, session, excludePostId),
    ]);
    this.storageUsage.assertFits(
      limits.storageBytesLimit,
      productionBytes + otherPostsBytes,
      newBytes,
      'Las fotos y videos de este anuncio',
    );
  }

  private async assertAdAgent(userId: string): Promise<void> {
    if (!(await this.userService.isAdAgent(userId))) {
      throw new BadRequestException(
        'Sólo las cuentas Empresa / Agente pueden publicar espacios publicitarios.',
      );
    }
  }

  async activateOrDeactivatePost(
    _id: string,
    activate: boolean,
    postBehaviourType: PostBehaviourType,
    userRequestId: string,
  ): Promise<any> {
    try {
      if (activate) {
        const isAllowedToActivate =
          await this.userService.isThisUserAllowedToPost(
            userRequestId,
            postBehaviourType,
          );

        if (!isAllowedToActivate) {
          throw new BadRequestException(
            await this.userService.getPostLimitMessage(
              userRequestId,
              postBehaviourType,
              'activar este',
            ),
          );
        }
        await this.postRepository.activateOrDeactivatePost(_id, true);
      } else {
        await this.postRepository.activateOrDeactivatePost(_id, false);
      }
    } catch (error: any) {
      throw error;
    }
  }

  async create(post: PostRequest): Promise<any> {
    const postType = post.postType?.toLowerCase();
    if (!postType) throw new BadRequestException('Post type is required');
    // Espacios publicitarios: sólo las cuentas Empresa / Agente.
    if (postType === PostType.adspace) {
      await this.assertAdAgent(post.author);
      // Vía pública: el nombre es el de la empresa con la que se registró.
      if (
        AD_SPACE_MEDIA_NAME_FROM_ACCOUNT.includes(post.adSpace?.medium as any)
      ) {
        const profile = await this.userService.getAdAgentProfile(post.author);
        post.adSpace = {
          ...post.adSpace,
          mediaName: profile?.businessName ?? '',
        } as any;
      }
    }
    const postFactory = PostFactory.getInstance(this.logger);
    const postMapped = postFactory.createPost(postType as PostType, post);

    const author = postMapped.getAuthor ?? undefined;
    const postBehaviourType = postMapped.getPostBehaviourType ?? undefined;
    if (!author || !postBehaviourType)
      throw new Error('Author or postBehaviourType is required');

    const session = await this.connection.startSession();
    let newPostId: string | null;
    try {
      const newPostIdId = await session.withTransaction(async () => {
        const isThisUserAllowedToPost =
          await this.userService.isThisUserAllowedToPost(
            author,
            postBehaviourType,
          );

        if (!isThisUserAllowedToPost)
          throw new BadRequestException(
            await this.userService.getPostLimitMessage(
              author,
              postBehaviourType,
              'publicar uno nuevo',
            ),
          );

        // Fotos y videos: suman al almacenamiento del plan (con los blogs).
        const mediaSizes = mergePostMediaSizes(
          (post as any).imagesUrls,
          [],
          post.mediaSizes,
        );
        await this.assertStorageFits(author, sumMediaSizes(mediaSizes), session);

        //Post to save
        newPostId = await this.postRepository.create(postMapped, {
          session,
        });
        if (!newPostId) {
          throw new Error('Error al crear el post');
        }
        if (mediaSizes.length > 0) {
          await this.postRepository.setMediaSizes(newPostId, mediaSizes, session);
        }

        //Post to save in user
        await this.userService.saveNewPostInUser(newPostId, post.author, {
          session,
        });
        return newPostId;
      });

      return {
        _id: newPostIdId,
      };
    } catch (error: any) {
      throw error;
    } finally {
      session.endSession();
    }
  }

  async deletePostById(id: string): Promise<void> {
    try {
      this.logger.log('Deleting post with id: ' + id);
      return await this.postRepository.deletePostById(id);
    } catch (error: any) {
      this.logger.log('An error was ocurred deleting a post with id: ' + id);
      throw error;
    }
  }

  async deleteAccount(id: string): Promise<void> {
    try {
      await this.postRepository.deleteAccount(id);
    } catch (error: any) {
      throw error;
    }
  }
  /*
  Vuelve a activar anuncios que apagó un downgrade (p. ej. cuando se recupera el
  cobro de un grupo de Hacete Amigo), sin pasarse de lo que hoy permite el plan.
  Sólo toca anuncios del usuario que sigan inactivos.
  */
  async reactivatePostsWithinLimits(userId: string, postIds: string[]): Promise<number> {
    if (!postIds?.length) return 0;
    const limits = await this.userService.getPostAndLimitsFromUserByUserId(userId);
    if (!limits) return 0;
    const reactivated = await this.postRepository.reactivatePostsOfAuthor(userId, postIds, {
      libre: Math.max(0, limits.libreAvailable),
      agenda: Math.max(0, limits.agendaAvailable),
    });
    this.logger.log(`Anuncios reactivados de ${userId}: ${reactivated} de ${postIds.length}`);
    return reactivated;
  }

  async desactivatePostByUserId(userId: string): Promise<void> {
    try {
      let totalLibresExceded = 0;
      let totalAgendaExceded = 0;
      const {
        agendaPostCount,
        librePostCount,
        totalAgendaPostLimit,
        totalLibrePostLimit,
      } = await this.userService.getPostAndLimitsFromUserByUserId(userId);
      if (totalLibrePostLimit - librePostCount < 0) {
        totalLibresExceded = Math.abs(totalLibrePostLimit - librePostCount);
      }
      if (totalAgendaPostLimit - agendaPostCount < 0) {
        totalAgendaExceded = Math.abs(totalAgendaPostLimit - agendaPostCount);
      }
      const criteria = {
        agenda: totalAgendaExceded,
        libre: totalLibresExceded,
      };
      this.logger.log(
        `totalLibresExceded: ${totalLibresExceded}, totalAgendaExceded: ${totalAgendaExceded}`,
      );
      if (totalAgendaExceded === 0 && totalLibresExceded === 0) return;
      await this.postRepository.desactivateAllPost(userId, criteria);
    } catch (error: any) {
      throw error;
    }
  }

  async deleteCommentById(
    id: string,
    userRequestId: string,
    isAuthorOfPost: boolean,
    isReply: boolean,
  ): Promise<void> {
    try {
      await this.postRepository.deleteCommentById(
        id,
        userRequestId,
        isAuthorOfPost,
        isReply,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findMatchPost(postType: string, searchTerm: string): Promise<void> {
    try {
      const termsWithOutAccentsAndEmojis =
        removeAccents_removeEmojisAndToLowerCase(searchTerm);
      const searchTermNormalized = checkStopWordsAndReturnSearchQuery(
        termsWithOutAccentsAndEmojis,
        SearchType.post,
      );
      if (searchTermNormalized === null) return;
      return await this.postRepository.findMatchPost(
        postType,
        searchTermNormalized,
      );
    } catch (error: any) {
      throw error;
    }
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
      return await this.postRepository.findAllPostByPostType(
        page,
        limit,
        postType,
        userLocation,
        searchTerm,
        userRequestId,
        postType === PostType.adspace ? adSpaceMedium : undefined,
      );
    } catch (error: any) {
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
      return await this.postRepository.findAllPosts(
        page,
        limit,
        userLocation,
        searchTerm,
        userRequestId,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findAllPostsGlobal(
    page: number,
    limit: number,
    userLocation: UserLocation,
    userRequestId?: string,
    searchTerm?: string,
  ): Promise<any> {
    try {
      this.logger.log('Finding all posts global');

      if (!userRequestId) {
        return await this.postRepository.findAllPostsGlobal(
          page,
          limit,
          userLocation,
          undefined,
          searchTerm,
        );
      }

      const userActiveRelation = await this.userService.getActiveRelationOfUser(userRequestId);
      const userRelationMap: Map<string, string[]> = userActiveRelation
        ? makeUserRelationHierarchyMap(userActiveRelation, userRequestId)
        : new Map();

      return await this.postRepository.findAllPostsGlobal(
        page,
        limit,
        userLocation,
        userRelationMap,
        searchTerm,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findPostsByAuthorId(id: string): Promise<any> {
    try {
      this.logger.log('Finding posts by author id: ' + id);
      return await this.postRepository.findPostsByAuthorId(id);
    } catch (error: any) {
      this.logger.error(
        'An error was ocurred finding posts by author id: ' + id,
      );
      throw error;
    }
  }
  async findPostById(id: string): Promise<void> {
    try {
      this.logger.log('Finding posts by  id: ' + id);
      return await this.postRepository.findPostById(id);
    } catch (error: any) {
      this.logger.error(
        'An error was ocurred finding posts by author id: ' + id,
      );
      throw error;
    }
  }

  async findFriendPosts(
    postType: string,
    userRequestId: string,
    page: number,
    limit: number,
    visibility: Visibility_Of_Find,
    searchTerm?: string,
  ): Promise<any> {
    try {
      const relationMap: Map<string, string[]> = await this.makeUserRelationMap(
        userRequestId,
        visibility,
      );
      if (relationMap.size === 0 || relationMap === null || !relationMap)
        return { posts: [], hasMore: false };
      return await this.postRepository.findFriendPosts(
        postType,
        relationMap,
        page,
        limit,
        searchTerm,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findAllFriendsPosts(
    userRequestId: string,
    page: number,
    limit: number,
    visibility: Visibility_Of_Find,
    searchTerm?: string,
  ): Promise<any> {
    try {
      const relationMap: Map<string, string[]> = await this.makeUserRelationMap(
        userRequestId,
        visibility,
      );
      if (relationMap.size === 0 || relationMap === null || !relationMap)
        return { posts: [], hasMore: false };
      return await this.postRepository.findAllFriendsPosts(
        relationMap,
        page,
        limit,
        searchTerm,
      );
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
      return await this.postRepository.findPostOfGroupMembers(
        membersId,
        conditionsOfSearch,
        userLocation,
        limit,
        page,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async findPostByIdAndCategoryPostsRecomended(id: string): Promise<any> {
    try {
      return await this.postRepository.findPostByIdAndCategoryPostsRecomended(
        id,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async getPostAndContactLimit(
    userRequestId: string,
  ): Promise<PostLimitResponseGraphql> {
    try {
      return await this.userService.getPostAndContactLimit(userRequestId);
    } catch (error: any) {
      throw error;
    }
  }

  async makeUserRelationMap(
    userRequestId: string,
    visibility: Visibility_Of_Find,
  ): Promise<any> {
    const userActiveRelation =
      await this.userService.getActiveRelationOfUser(userRequestId);

    if (!userActiveRelation || userActiveRelation === null) return;

    if (visibility === Visibility_Of_Find.hierarchy) {
      return makeUserRelationHierarchyMap(userActiveRelation, userRequestId);
    } else {
      return makeUserRelationMapWithoutHierarchy(
        userActiveRelation,
        userRequestId,
        visibility,
      );
    }
  }

  async makeReactionSchemaAndSetReactionToPost(
    postId: string,
    reaction: { user: string; reaction: string },
    session: any,
  ): Promise<void> {
    try {
      this.logger.log('Setting reactions to posts id: ' + postId);
      return await this.postRepository.makeReactionSchemaAndSetReactionToPost(
        postId,
        reaction,
        session,
      );
    } catch (error: any) {
      this.logger.error(
        'An error was ocurred setting reactions to posts id: ' + postId,
      );
      throw error;
    }
  }

  async makeResponseAndPutResponseInComment(
    author: string,
    commentId: string,
    response: string,
    session: any,
  ): Promise<any> {
    try {
      const newResponse = new PostComment(author, response, false);
      const commentResponse = await this.postRepository.savePostComment(
        newResponse,
        session,
      );
      const commentResponseId = commentResponse._id;
      if (!commentResponseId)
        throw new Error(
          'Error al crear la respuesta in makeCommentSchemaAndPutCommentInPost',
        );
      await this.postRepository.setResponseOnComment(
        commentId,
        commentResponseId,
        session,
      );
      return commentResponse;
    } catch (error: any) {
      throw error;
    }
  }

  async makeCommentSchemaAndPutCommentInPost(
    postId: string,
    userCommentId: string,
    comment: string,
    session: any,
  ): Promise<any> {
    try {
      const newComment = new PostComment(userCommentId, comment, false);
      const postComment = await this.postRepository.savePostComment(
        newComment,
        session,
      );
      const postCommentId = postComment._id;
      if (!postCommentId)
        throw new Error(
          'Error al crear el comentario in makeCommentSchemaAndPutCommentInPost',
        );
      await this.postRepository.setCommenOnPost(postId, postCommentId, session);
      return postComment;
    } catch (error: any) {
      throw error;
    }
  }

  async updatePostById(
    postUpdate: PostUpdateDto,
    id: string,
    postType: string,
  ): Promise<any> {
    const { mediaSizes: incoming, ...fields } = postUpdate;
    if (postType === PostType.adspace) {
      const stored = await this.postRepository.findAdSpaceById(id);
      if (stored?.postType !== PostType.adspace) {
        throw new BadRequestException('El anuncio no es un espacio publicitario');
      }
      if (fields.adSpace !== undefined) {
        // La dirección y el alcance salen de la ubicación, que no se edita:
        // se conservan los guardados (y el medio no cambia).
        const kept = stored.adSpace ?? {};
        fields.adSpace = normalizeAdSpace({
          ...fields.adSpace,
          medium: kept.medium ?? fields.adSpace?.medium,
          // Vía pública: el nombre sale de la cuenta, no del formulario.
          ...(AD_SPACE_MEDIA_NAME_FROM_ACCOUNT.includes(kept.medium) && {
            mediaName: kept.mediaName,
          }),
          placeAddress: kept.placeAddress ?? null,
          coverageArea: kept.coverageArea ?? null,
          coverageName: kept.coverageName ?? null,
        });
      }
      // No usan categorías: el medio hace de categoría.
      fields.category = [];
      // Siempre público (geolocalizado).
      if (fields.visibility) {
        fields.visibility = { ...fields.visibility, post: Visibility.public };
      }
    } else {
      delete fields.adSpace;
    }
    // Sin cambios en las fotos, el peso guardado queda igual.
    if (fields.imagesUrls === undefined) {
      return await this.postRepository.updatePostById(fields, id, postType);
    }

    const current = await this.postRepository.findMediaInfo(id);
    if (!current) throw new BadRequestException('Anuncio no encontrado');
    const mediaSizes = mergePostMediaSizes(
      fields.imagesUrls,
      current.mediaSizes,
      incoming,
    );
    const newTotal = sumMediaSizes(mediaSizes);

    // Sólo se valida si el anuncio pesa más que antes (quitar fotos libera).
    if (newTotal > sumMediaSizes(current.mediaSizes)) {
      await this.assertStorageFits(current.author, newTotal, undefined, id);
    }
    return await this.postRepository.updatePostById(
      { ...fields, mediaSizes },
      id,
      postType,
    );
  }

  async updateEndDateFromPostById(
    postId: string,
    userRequestId: string,
    newDate: Date,
  ): Promise<void> {
    try {
      this.logger.log('Updating end date from post with id: ' + postId);
      return await this.postRepository.updateEndDateFromPostById(
        postId,
        userRequestId,
        newDate,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async updateBehaviourType(
    _id: string,
    postBehaviourType: PostBehaviourType,
    userRequestId: string,
    visibility: VisibilityEnum,
  ): Promise<any> {
    try {
      this.logger.log('Updating behaviour_type from post with id: ' + _id);
      if (
        postBehaviourType === PostBehaviourType.agenda &&
        (await this.postRepository.findPostTypeById(_id)) === PostType.adspace
      ) {
        throw new BadRequestException(
          'Los espacios publicitarios son siempre geolocalizados: no pueden pasar a la agenda.',
        );
      }
      const isAllawedToChange = await this.userService.isThisUserAllowedToPost(
        userRequestId,
        postBehaviourType,
      );

      if (isAllawedToChange) {
        const makeObjectUpdate = {
          postBehaviourType: postBehaviourType,
          visibility: visibility,
        };

        await this.postRepository.updateBehaviourType(_id, makeObjectUpdate);
      } else {
        throw new BadRequestException(
          'You are not allowed to change behaviour_type, please upgrade your plan',
        );
      }
    } catch (error: any) {
      throw error;
    }
  }

  async updateCommentById(
    id: string,
    comment: string,
    userRequestId: string,
  ): Promise<void> {
    try {
      this.logger.log('Updating comment from post with id: ' + id);
      return await this.postRepository.updateCommentById(
        id,
        comment,
        userRequestId,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async removeReactionFromPost(
    userRequestId: string,
    _id: string,
  ): Promise<any> {
    try {
      this.logger.log('Removing reaction from post with id: ' + _id);
      await this.postRepository.removeReactionFromPost(userRequestId, _id);
    } catch (error: any) {
      this.logger.error(
        'An error was ocurred removing reaction from post with id: ' + _id,
      );
      throw error;
    }
  }
}

