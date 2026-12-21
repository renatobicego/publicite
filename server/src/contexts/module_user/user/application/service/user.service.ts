import { IdentityVerificationRecord } from 'src/contexts/module_user/identity/domain/identity.verification.types';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { EmitterService } from 'src/contexts/module_shared/event-emmiter/emmiter';
import { user_created } from 'src/contexts/module_shared/event-emmiter/events';
import { Inject } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types, ObjectId } from 'mongoose';

import { UserRepositoryInterface } from '../../domain/repository/user-repository.interface';
import { UserServiceInterface } from '../../domain/service/user.service.interface';
import { User, UserPreferences } from '../../domain/entity/user.entity';
import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { ContactServiceInterface } from 'src/contexts/module_user/contact/domain/service/contact.service.interface';
import { ContactRequest } from '../adapter/dto/HTTP-REQUEST/user.request.CREATE';
import { UserPersonalUpdateDto } from '../../domain/entity/dto/user.personal.update.dto';
import { UserBusinessUpdateDto } from '../../domain/entity/dto/user.business.update.dto';
import { UserPreferencesEntityDto } from '../../domain/entity/dto/user.preferences.update.dto';
import { UP_clerkUpdateRequestDto } from 'src/contexts/module_webhook/clerk/application/dto/UP-clerk.update.request';
import { UserFindAllResponse } from '../adapter/dto/HTTP-RESPONSE/user.response.dto';
import { UserType } from '../../domain/entity/enum/user.enums';
import { CredentialInput, normalizeCredential } from '../functions/credential';
import {
  PayoutAccount,
  normalizePayoutAccounts,
} from '../functions/payoutAccounts';
import { AdAgentProfile, normalizeAdAgentData } from '../functions/adAgent';
import { UserRelation } from '../../domain/entity/userRelation.entity';
import {
  calculateContactLimitFromUser,
  calculatePostLimitFromUser,
  userWithPostsAndSubscriptions,
} from '../functions/calculatePostLimitAndContactLimit';
import {
  buildContactLimitMessage,
  buildPostLimitMessage,
} from '../functions/limitMessages';
import { SubscriptionKind } from 'src/contexts/module_shared/subscriptions/subscription.kind';
import {
  calculateProductionLimitsFromUser,
  ProductionLimits,
  userWithProductionsAndSubscriptions,
} from '../functions/calculateProductionLimits';
import { generateCredentialId } from '../functions/generateCredentialId';
import { ProductionBehaviourType } from 'src/contexts/module_shared/production-limits/production.behaviour-type.enum';
import { ProductionOwnerType } from 'src/contexts/module_shared/production-limits/production.owner-type.enum';
import { ommitUndefinedValues } from './ommit-function';
import { makeUserRelationMapWithoutHierarchy } from 'src/contexts/module_shared/utils/functions/makeUserRelationHierarchyMap';

@Injectable()
export class UserService implements UserServiceInterface {
  constructor(
    @Inject('UserRepositoryInterface')
    private readonly userRepository: UserRepositoryInterface,
    @Inject('ContactServiceInterface')
    private readonly contactService: ContactServiceInterface,
    private readonly logger: MyLoggerService,
    @InjectConnection() private readonly connection: Connection,
    @Optional() private readonly emmiter?: EmitterService,
  ) {}
  async getUsersOfAllApp(): Promise<any> {
    try {
      return await this.userRepository.getUsersOfAllApp();
    } catch (error: any) {
      throw error;
    }
  }

  async deleteAccount(id: string): Promise<any> {
    try {
      return await this.userRepository.deleteAccount(id);
    } catch (error: any) {
      throw error;
    }
  }

  async makeFriendRelationBetweenUsers(
    backData: { userIdFrom: string; userIdTo: string },
    typeOfRelation: string,
    session: any,
  ): Promise<string | null> {
    try {
      const userRelation = new UserRelation(
        backData.userIdFrom,
        backData.userIdTo,
        typeOfRelation,
        typeOfRelation,
      );
      const userRelationId =
        await this.userRepository.makeFriendRelationBetweenUsers(
          userRelation,
          session,
        );

      const maxRelation = await this.getLimitContactsFromUserByUserId(
        backData.userIdTo,
        session,
      );

      const activeRelationOfUser =
        await this.userRepository.getActiveRelationsOfUser(
          backData.userIdTo,
          session,
        );

      if (activeRelationOfUser && activeRelationOfUser.length < maxRelation) {
        await this.userRepository.pushActiveRelationToUser(
          backData.userIdTo,
          userRelationId,
          session,
        );
      }

      return userRelationId;
    } catch (error: any) {
      throw error;
    }
  }

  async createUser(
    userEntity: User,
    contactDto: any,
    identityVerification?: IdentityVerificationRecord | null,
  ): Promise<string> {
    this.logger.log(
      'Creating ACCOUNT -> start process in the service: ' + UserService.name,
    );
    let userId: string;
    let user: any;
    const session = await this.connection.startSession();

    try {
      userId = await session.withTransaction(async () => {
        const contactId = await this.createContact(contactDto, session);
        userEntity.setContact(contactId as unknown as ObjectId);

        switch (userEntity.getUserType?.toLowerCase()) {
          case UserType.Person:
            this.logger.log(
              'Creating PERSONAL ACCOUNT with username: ' +
                userEntity.getUsername,
            );
            user = await this.userRepository.save(
              userEntity,
              session,
              identityVerification,
            );

            return user;

          case UserType.Business:
            this.logger.log(
              'Creating BUSINESS ACCOUNT with username: ' +
                userEntity.getUsername,
            );

            user = await this.userRepository.save(userEntity, session);

            return user;

          default:
            throw new BadRequestException('Invalid user type');
        }
      });
      await this.userRepository.createPubliciteRelation(userId);

      // Regalos de planes hechos a este email antes de que tuviera cuenta: se le
      // asignan ahora. Un fallo no corta el alta de la cuenta.
      try {
        await this.emmiter?.emitAsync(user_created, {
          userId: String(userId),
          email: userEntity.getEmail,
        });
      } catch (error: any) {
        this.logger.error('Error avisando el alta del usuario: ' + (error?.message ?? error));
      }

      return userId;
    } catch (error) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }

      this.logger.error('Error in service. The user has not been created');
      this.logger.error(error);
      throw error;
    } finally {
      session.endSession();
    }
  }

  async createContact(
    contactDto: ContactRequest,
    session: any,
  ): Promise<Types.ObjectId> {
    try {
      return await this.contactService.createContact(contactDto, session);
    } catch (error: any) {
      throw error;
    }
  }
  async findAllUsers(
    user: string,
    limit: number,
    page: number,
  ): Promise<UserFindAllResponse> {
    try {
      if (page <= 0) page = 1;
      return await this.userRepository.findAllUsers(user, limit, page);
    } catch (error: any) {
      throw error;
    }
  }

  async findUserByIdByOwnUser(_id: string): Promise<any> {
    try {
      const user = await this.userRepository.findUserByIdByOwnUser(_id);
      return await this.withCredentialId(user, _id);
    } catch (error: any) {
      throw error;
    }
  }

  /**
   * Completa el ID decorativo de credencial (RNF-09) en un perfil ya leído. Los
   * usuarios creados antes de MP no lo tienen: se genera la primera vez que se
   * muestra su credencial.
   */
  private async withCredentialId(user: any, userId: string): Promise<any> {
    if (!user || user.credentialId) return user;
    user.credentialId = await this.getCredentialIdOfUser(userId);
    return user;
  }

  async findProfileUserByExternalUserById(
    _id: string,
    userRequestId?: string,
  ): Promise<any> {
    try {
      this.logger.log('finding user profile...');
      // Traemos las relaciones del usuario
      const userRelations: any = await this.getRelationsFromUserByUserId(_id);

      let userRelationMap: Map<string, string[]> = new Map();
      let conditionOfVisibility = [
        {
          author: 'none',
          visibility: { $in: ['public'] },
        },
      ];

      if (userRelations && userRelations.length > 0 && userRequestId) {
        const userRelationFilter = userRelations.filter(
          (userRelation: { userA: ObjectId; userB: ObjectId }) =>
            userRelation.userA.toString() === userRequestId ||
            userRelation.userB.toString() === userRequestId,
        );

        if (userRelationFilter.length > 0) {
          this.logger.log('User relation filter success');
          const visibility = userRelationFilter[0].typeRelationA;

          //hacemos el mapping
          userRelationMap = makeUserRelationMapWithoutHierarchy(
            userRelationFilter,
            _id,
            visibility,
          );

          if (userRelationMap && userRelationMap.size > 0) {
            this.logger.log('Making visibility condition...');
            // generamos la condicion de busqueda
            conditionOfVisibility = Array.from(userRelationMap.entries()).map(
              ([key, value]) => ({
                author: key,
                visibility: { $in: value },
              }),
            );
          }
        }
      }

      this.logger.log('Searching user with magazine and posts conditions...');
      const user = await this.userRepository.getProfileUserByExternalUserById(
        _id,
        conditionOfVisibility,
      );

      user.isFriendRequestPending = false;
      user.isAcceptRequestFriend = {
        value: false,
        notification_id: '',
        type: '',
        toRelationShipChange: '',
        userRelationId: '',
        newRelation: '',
      };

      if (user && userRequestId) {
        if (user.friendRequests && user.friendRequests.length > 0) {
          user.friendRequests.map((friend_Request: any) => {
            if (friend_Request.backData.userIdFrom == userRequestId) {
              user.isFriendRequestPending = true;
            } else if (
              friend_Request.backData.userIdFrom == _id &&
              friend_Request.backData.userIdTo == userRequestId
            ) {
              user.isAcceptRequestFriend = {
                value: true,
                notification_id: friend_Request._id ?? '',
                type: friend_Request.event ?? '',
                toRelationShipChange: friend_Request.frontData.userRelation._id
                  ? friend_Request.frontData.userRelation.typeRelation
                  : '',
                userRelationId: friend_Request.frontData.userRelation._id,
                newRelation: friend_Request.frontData.userRelation._id
                  ? ''
                  : friend_Request.frontData.userRelation.typeRelation,
              };
            }
          });
        }
      }
      console.log(JSON.stringify(user, null, 2));
      return await this.withCredentialId(user, _id);
    } catch (error: any) {
      throw error;
    }
  }

  async getUserPersonalInformationByUsername(username: string): Promise<any> {
    try {
      const user =
        await this.userRepository.getUserPersonalInformationByUsername(
          username,
        );
      return user;
    } catch (error: any) {
      this.logger.error('An error has occurred in user service: ' + error);
      throw error;
    }
  }

  async getUserPreferencesByUsername(
    username: string,
  ): Promise<UserPreferences | null> {
    try {
      const userPreferences =
        await this.userRepository.getUserPreferencesByUsername(username);
      return userPreferences;
    } catch (error: any) {
      throw error;
    }
  }

  async getRelationsFromUserByUserId(userRequestId: string): Promise<any[]> {
    try {
      this.logger.log('finding relations from user with id: ' + userRequestId);
      const userRelationDocument =
        await this.userRepository.getRelationsFromUserByUserId(userRequestId);
      const { userRelations } = userRelationDocument;
      return userRelations ?? [];
    } catch (error: any) {
      throw error;
    }
  }

  async getPostAndLimitsFromUserByUserId(author: string): Promise<any> {
    try {
      const userWithSubscriptionsAndPosts: userWithPostsAndSubscriptions =
        await this.userRepository.getPostAndLimitsFromUserByUserId(author);
      if (!userWithSubscriptionsAndPosts) {
        this.logger.log('User not found');
        return false;
      }

      return calculatePostLimitFromUser(
        userWithSubscriptionsAndPosts,
        this.logger,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async getPostAndContactLimit(author: string): Promise<{
    agendaPostCount: number;
    librePostCount: number;
    totalAgendaPostLimit: number;
    totalLibrePostLimit: number;
    agendaAvailable: number;
    libreAvailable: number;
    contactLimit: number;
    contactCount: number;
    contactAvailable: number;
    carryoverExpiresAt?: string | null;
    totalAgendaPostLimitAfterCarryover?: number | null;
    totalLibrePostLimitAfterCarryover?: number | null;
    contactLimitAfterCarryover?: number | null;
  }> {
    try {
      const userWithSubscriptionsAndPosts: userWithPostsAndSubscriptions =
        await this.userRepository.getPostAndContactLimitsFromUserByUserId(
          author,
        );
      if (userWithSubscriptionsAndPosts === null) {
        return {
          agendaPostCount: 0,
          librePostCount: 0,
          totalAgendaPostLimit: 0,
          totalLibrePostLimit: 0,
          agendaAvailable: 0,
          libreAvailable: 0,
          contactLimit: 0,
          contactCount: 0,
          contactAvailable: 0,
        };
      }
      const {
        agendaPostCount,
        librePostCount,
        totalAgendaPostLimit,
        totalLibrePostLimit,
        agendaAvailable,
        libreAvailable,
      } = calculatePostLimitFromUser(
        userWithSubscriptionsAndPosts,
        this.logger,
      );
      const { contactLimit, contactCount, contactAvailable } =
        calculateContactLimitFromUser(
          userWithSubscriptionsAndPosts,
          this.logger,
        );

      return {
        agendaPostCount,
        librePostCount,
        totalAgendaPostLimit,
        totalLibrePostLimit,
        agendaAvailable,
        libreAvailable,
        contactLimit,
        contactCount,
        contactAvailable,
        ...this.limitsAfterCarryover(userWithSubscriptionsAndPosts),
      };
    } catch (error: any) {
      throw error;
    }
  }

  /*
  Si el usuario tiene un extra temporal de cambio de plan, hasta cuándo dura (el
  que vence primero) y cómo quedan los límites de anuncios y contactos sin él.
  */
  private limitsAfterCarryover(user: any): {
    carryoverExpiresAt: string | null;
    totalAgendaPostLimitAfterCarryover: number | null;
    totalLibrePostLimitAfterCarryover: number | null;
    contactLimitAfterCarryover: number | null;
  } {
    const none = {
      carryoverExpiresAt: null,
      totalAgendaPostLimitAfterCarryover: null,
      totalLibrePostLimitAfterCarryover: null,
      contactLimitAfterCarryover: null,
    };
    const subscriptions: any[] = user?.subscriptions ?? [];
    const carryoverDates = subscriptions
      .filter((s) => s?.kind === SubscriptionKind.CARRYOVER && s?.expiresAt)
      .map((s) => new Date(s.expiresAt).getTime());
    if (carryoverDates.length === 0) return none;

    const earliest = Math.min(...carryoverDates);
    const remaining = {
      ...user,
      subscriptions: subscriptions.filter(
        (s) =>
          !(
            s?.kind === SubscriptionKind.CARRYOVER &&
            s?.expiresAt &&
            new Date(s.expiresAt).getTime() === earliest
          ),
      ),
    };
    const posts = calculatePostLimitFromUser(remaining, this.logger);
    const contacts = calculateContactLimitFromUser(remaining, this.logger);
    return {
      carryoverExpiresAt: new Date(earliest).toISOString(),
      totalAgendaPostLimitAfterCarryover: posts.totalAgendaPostLimit,
      totalLibrePostLimitAfterCarryover: posts.totalLibrePostLimit,
      contactLimitAfterCarryover: contacts.contactLimit,
    };
  }

  /**
   * Mensaje de "no hay cupo" para un anuncio, con cuántos tiene y cuántos tiene
   * que desactivar (los límites pueden haber bajado con lo publicado activo).
   */
  async getPostLimitMessage(
    userId: string,
    postBehaviourType: string,
    action: 'publicar uno nuevo' | 'activar este',
  ): Promise<string> {
    const limits = await this.getPostAndContactLimit(userId);
    const isAgenda = postBehaviourType === 'agenda';
    return buildPostLimitMessage(
      postBehaviourType,
      isAgenda ? limits.agendaPostCount : limits.librePostCount,
      isAgenda ? limits.totalAgendaPostLimit : limits.totalLibrePostLimit,
      action,
    );
  }

  async getLimitContactsFromUserByUserId(
    userRequestId: string,
    session?: any,
  ): Promise<any> {
    try {
      this.logger.log('finding relations from user with id: ' + userRequestId);
      let maxContacts = 0;
      const userSubscriptionPlans =
        await this.userRepository.getLimitContactsFromUserByUserId(
          userRequestId,
          session,
        );

      if (!userSubscriptionPlans || userSubscriptionPlans.length === 0)
        return maxContacts;

      // Un pack de tokens o de MB no trae maxContacts: cuenta 0 (antes daba NaN).
      const subscriptions: any[] = userSubscriptionPlans.subscriptions ?? [];
      subscriptions.forEach((plan: any) => {
        const value = plan?.subscriptionPlan?.maxContacts;
        if (typeof value === 'number' && Number.isFinite(value)) maxContacts += value;
      });

      return maxContacts;
    } catch (error: any) {
      throw error;
    }
  }

  async getActiveRelationOfUser(userRequestId: string): Promise<any> {
    try {
      return await this.userRepository.getActiveRelationsOfUser(userRequestId);
    } catch (error: any) {
      throw error;
    }
  }

  async getMongoIdByClerkId(clerk_id: string): Promise<void> {
    try {
      return await this.userRepository.getMongoIdByClerkId(clerk_id);
    } catch (error: any) {
      throw error;
    }
  }

  async isThisUserAllowedToPost(
    authorId: string,
    postBehaviourType: string,
  ): Promise<boolean> {
    try {
      const {
        agendaPostCount,
        librePostCount,
        totalAgendaPostLimit,
        totalLibrePostLimit,
      } = await this.getPostAndLimitsFromUserByUserId(authorId);
      switch (postBehaviourType) {
        case 'agenda':
          if (agendaPostCount >= totalAgendaPostLimit) {
            this.logger.warn('Agenda post limit reached');
            return false;
          }
          return true;
        case 'libre':
          if (librePostCount >= totalLibrePostLimit) {
            this.logger.warn('Libre post limit reached');
            return false;
          }
          return true;
        default:
          this.logger.warn('Invalid post type specified');
          return false;
      }
    } catch (error: any) {
      this.logger.error(
        'Error while verifying user posting permissions',
        error,
      );
      throw error;
    }
  }

  /**
   * Límites de Mis Producciones del usuario (RNF-06). Espejo de
   * `getPostAndLimitsFromUserByUserId` para MP.
   */
  async getProductionLimitsFromUserByUserId(
    ownerId: string,
    session?: ClientSession,
  ): Promise<ProductionLimits> {
    try {
      const userWithProductionsAndSubscriptions: userWithProductionsAndSubscriptions =
        await this.userRepository.getProductionsAndLimitsFromUserByUserId(
          ownerId,
          session,
        );

      if (!userWithProductionsAndSubscriptions) {
        this.logger.warn('User not found while calculating production limits');
        throw new BadRequestException('Usuario no encontrado');
      }

      return calculateProductionLimitsFromUser(
        userWithProductionsAndSubscriptions,
        this.logger,
      );
    } catch (error: any) {
      throw error;
    }
  }

  /**
   * Gate de cupo de blogs (PLN-04). Se llama ANTES de persistir, dentro de la
   * transacción de creación, igual que `isThisUserAllowedToPost`.
   *
   * En un blog de grupo el cupo se descuenta del plan del `creator` del grupo
   * (GRP-08/RNF-14), por eso `ownerId` es siempre un usuario: quien crea el blog.
   */
  async isThisUserAllowedToCreateBlog(
    ownerId: string,
    ownerType: ProductionOwnerType,
    session?: ClientSession,
    behaviourType: ProductionBehaviourType = ProductionBehaviourType.libre,
  ): Promise<boolean> {
    try {
      const { libreBlogsAvailable, agendaBlogsAvailable, groupBlogsAvailable } =
        await this.getProductionLimitsFromUserByUserId(ownerId, session);

      switch (ownerType) {
        case ProductionOwnerType.Group:
          if (groupBlogsAvailable <= 0) {
            this.logger.warn('Group blog limit reached');
            return false;
          }
          return true;
        case ProductionOwnerType.User: {
          // Cupo separado por comportamiento, como los anuncios.
          const available =
            behaviourType === ProductionBehaviourType.agenda
              ? agendaBlogsAvailable
              : libreBlogsAvailable;
          if (available <= 0) {
            this.logger.warn(`Personal ${behaviourType} blog limit reached`);
            return false;
          }
          return true;
        }
        default:
          this.logger.warn('Invalid production owner type specified');
          return false;
      }
    } catch (error: any) {
      this.logger.error(
        'Error while verifying user blog creation permissions',
        error,
      );
      throw error;
    }
  }

  /**
   * Devuelve el ID decorativo de credencial del usuario y lo genera si todavía
   * no tiene uno (RNF-09), para cubrir a los usuarios creados antes de MP.
   */
  async getCredentialIdOfUser(userId: string): Promise<string | null> {
    try {
      const credentialId =
        await this.userRepository.getCredentialIdByUserId(userId);
      if (credentialId) return credentialId;

      this.logger.log('Generating credential id for user: ' + userId);
      return await this.userRepository.setCredentialId(
        userId,
        generateCredentialId(),
      );
    } catch (error: any) {
      throw error;
    }
  }

  async pushNotificationToUserArrayNotifications(
    notification: Types.ObjectId,
    userId: string,
    userIdFrom: string,
    session?: any,
  ): Promise<any> {
    try {
      this.logger.log(
        'Notification received in the service: ' + UserService.name,
      );
      if (userId == userIdFrom) {
        this.logger.log('User id and user id from are the same');
        return;
      }
      await this.userRepository.pushNotification(notification, userId, session);
    } catch (error: any) {
      throw error;
    }
  }
  async pushNewFriendRequestOrRelationRequestToUser(
    notificationId: Types.ObjectId,
    backData: any,
    session: any,
  ): Promise<any> {
    try {
      this.logger.log(
        'Notification received in the service: ' + UserService.name,
      );

      await this.userRepository.pushNewFriendRequestOrRelationRequestToUser(
        notificationId,
        backData,
        session,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async removeFriendRequest(
    previousNotificationId: string,
    backData: {
      userIdFrom: string;
      userIdTo: string;
    },
    session: any,
  ) {
    try {
      await this.userRepository.removeFriendRequest(
        previousNotificationId,
        backData,
        session,
      );
    } catch (error: any) {
      throw error;
    }
  }
  async removeFriend(
    relationId: string,
    friendRequestId?: string,
  ): Promise<any> {
    try {
      return await this.userRepository.removeFriend(
        relationId,
        friendRequestId,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async removeActiveRelationOfUser(
    userId: string,
    session?: any,
  ): Promise<any> {
    try {
      const limitContact: number =
        await this.getLimitContactsFromUserByUserId(userId);
      const activeRelations: [] = await this.getActiveRelationOfUser(userId);
      let contactExceded: number = 0;
      const activeRelationsLenght: number = activeRelations.length ?? 0;

      if (limitContact < activeRelationsLenght) {
        contactExceded = activeRelationsLenght - limitContact;
        this.logger.warn(
          'Limite de contactos: ' +
            limitContact +
            ' Contactos actuales: ' +
            activeRelationsLenght +
            ' Contactos a eliminar: ' +
            contactExceded,
        );
        const contactsToDelete: any[] = activeRelations.slice(
          limitContact,
          limitContact + contactExceded,
        );
        return await this.userRepository.removeActiveRelationOfUser(
          userId,
          contactsToDelete,
          session,
        );
      } else {
        this.logger.warn(
          'Limite de contactos: ' +
            limitContact +
            ' Contactos actuales: ' +
            activeRelationsLenght +
            ' Contactos a eliminar: ' +
            contactExceded,
        );
        return true;
      }
    } catch (error: any) {
      throw error;
    }
  }

  async saveNewPostInUser(
    postId: string,
    authorId: string,
    options?: { session?: ClientSession },
  ): Promise<any> {
    try {
      this.logger.log('Creating post in the service: ' + UserService.name);
      return await this.userRepository.saveNewPost(postId, authorId, options);
    } catch (error: any) {
      throw error;
    }
  }

  async saveNewProductionInUser(
    productionId: string,
    ownerId: string,
    options?: { session?: ClientSession },
  ): Promise<any> {
    try {
      this.logger.log(
        'Creating production in the service: ' + UserService.name,
      );
      return await this.userRepository.saveNewProduction(
        productionId,
        ownerId,
        options,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async removeProductionFromUser(
    productionId: string,
    ownerId: string,
    options?: { session?: ClientSession },
  ): Promise<any> {
    try {
      this.logger.log(
        'Removing production in the service: ' + UserService.name,
      );
      return await this.userRepository.removeProductionFromUser(
        productionId,
        ownerId,
        options,
      );
    } catch (error: any) {
      throw error;
    }
  }
  async setSubscriptionToUser(
    external_reference: string,
    sub_id: any,
    session: any,
  ): Promise<any> {
    try {
      this.logger.log(
        'Setting suscription to user in the service: ' + UserService.name,
      );
      await this.userRepository.setSubscriptionToUser(
        external_reference,
        sub_id,
        session,
      );
    } catch (error: any) {
      throw error;
    }
  }

  async setNewActiveUserRelations(
    activeRelations: string[],
    userRequestId: string,
  ): Promise<any> {
    try {
      if (activeRelations.length <= 0) return null;
      const newActiveRelationLength = activeRelations.length;
      const limitAvailableOfUser: number =
        await this.getLimitContactsFromUserByUserId(userRequestId);

      if (newActiveRelationLength > limitAvailableOfUser) {
        throw new BadRequestException(
          buildContactLimitMessage(newActiveRelationLength, limitAvailableOfUser),
        );
      }

      return await this.userRepository.setNewActiveUserRelations(
        activeRelations,
        userRequestId,
      );
    } catch (error: any) {
      throw error;
    }
  }

  /**
   * Guarda la foto y el color de la credencial del cartel. Devuelve también la
   * foto anterior para que el cliente la borre (Firebase Storage o UploadThing) si cambió.
   */
  async updateCredential(
    userRequestId: string,
    input: CredentialInput,
  ): Promise<{
    credentialPhotoUrl: string | null;
    credentialColor: string | null;
    previousCredentialPhotoUrl: string | null;
  }> {
    try {
      const credential = normalizeCredential(input, userRequestId);
      const previous = await this.userRepository.updateCredential(
        userRequestId,
        credential,
      );
      if (!previous) throw new BadRequestException('Usuario no encontrado.');
      return {
        ...credential,
        previousCredentialPhotoUrl: previous.credentialPhotoUrl ?? null,
      };
    } catch (error: any) {
      throw error;
    }
  }

  /** `true` si es una cuenta Empresa / Agente (publica espacios publicitarios). */
  async isAdAgent(userId: string): Promise<boolean> {
    const user = await this.userRepository.findAdAgentProfile(userId);
    return !!user?.adAgent;
  }

  async getAdAgentProfile(userId: string): Promise<AdAgentProfile | null> {
    const user = await this.userRepository.findAdAgentProfile(userId);
    if (!user?.adAgent) return null;
    return {
      userId: user._id,
      businessName: user.businessName ?? null,
      countryRegion: user.countryRegion ?? null,
      website: user.adAgent.website ?? '',
      taxCondition: user.adAgent.taxCondition,
      taxNote: user.adAgent.taxNote,
    };
  }

  /** Edita el sitio web y los impuestos de una cuenta que ya es agente. */
  async updateAdAgent(
    userRequestId: string,
    input: { website?: string; taxCondition?: string; taxNote?: string },
  ): Promise<AdAgentProfile> {
    const adAgent = normalizeAdAgentData(input as any);
    const updated = await this.userRepository.updateAdAgent(userRequestId, adAgent);
    if (!updated) {
      throw new BadRequestException('Tu cuenta no es una cuenta Empresa / Agente.');
    }
    return (await this.getAdAgentProfile(userRequestId))!;
  }

  /** Cuentas de cobro guardadas del usuario (alias o CBU/CVU). */
  async getPayoutAccounts(userRequestId: string): Promise<PayoutAccount[]> {
    const accounts = await this.userRepository.getPayoutAccounts(userRequestId);
    if (!accounts) throw new BadRequestException('Usuario no encontrado.');
    return accounts.map((a) => ({ label: a.label ?? null, aliasCbu: a.aliasCbu }));
  }

  /** Reemplaza la lista entera de cuentas de cobro. Vacía = quitar todas. */
  async updatePayoutAccounts(
    userRequestId: string,
    accounts: { label?: string | null; aliasCbu: string }[],
  ): Promise<PayoutAccount[]> {
    const normalized = normalizePayoutAccounts(accounts);
    const found = await this.userRepository.updatePayoutAccounts(
      userRequestId,
      normalized,
    );
    if (!found) throw new BadRequestException('Usuario no encontrado.');
    return normalized;
  }

  async updateFriendRelationOfUsers(
    userRelationId: string,
    typeOfRelation: string,
    session: any,
  ): Promise<void> {
    try {
      this.logger.log(
        'Updating friend relation in the service: ' + UserService.name,
      );

      await this.userRepository.updateFriendRelationOfUsers(
        userRelationId,
        typeOfRelation,
        session,
      );
    } catch (error: any) {
      this.logger.error(
        'An error has occurred in user service - updateFriendRelationOfUsers: ' +
          error,
      );
      throw error;
    }
  }

  async updateUserPreferencesByUsername(
    username: string,
    userPreference: UserPreferencesEntityDto,
  ): Promise<any> {
    try {
      const updated = ommitUndefinedValues(userPreference);
      return await this.userRepository.updateUserPreferencesByUsername(
        username,
        updated as UserPreferencesEntityDto,
      );
    } catch (error: any) {
      this.logger.error(
        'An error has occurred in user service - updateUserPreferencesByUsername: ' +
          error,
      );
      throw error;
    }
  }

  async updateUser(
    username: string,
    req: UserPersonalUpdateDto | UserBusinessUpdateDto,
    type: UserType,
  ): Promise<UserPersonalUpdateDto | UserBusinessUpdateDto> {
    this.logger.log('Updating user in the service: ' + UserService.name);
    try {
      const { description, ...userPayload } = req as any;

      if (description !== undefined) {
        const contactId =
          await this.userRepository.getContactIdByUsername(username);
        if (!contactId) {
          this.logger.warn(
            'User without contact reference, skipping description update: ' +
              username,
          );
        } else {
          await this.contactService.updateContact(contactId, { description });
        }
      }

      const updated = ommitUndefinedValues(userPayload);
      if (type === UserType.Person) {
        return await this.userRepository.update(username, updated, type);
      } else if (type === UserType.Business) {
        return await this.userRepository.update(username, updated, type);
      } else {
        throw new Error('Invalid user type');
      }
    } catch (error: any) {
      this.logger.error(
        'User has not been updated. error in service: ' + error.message,
      );
      throw error;
    }
  }

  async updateUserByClerkId(req: UP_clerkUpdateRequestDto): Promise<any> {
    const clerkId = req.clerkId;
    try {
      return await this.userRepository.updateByClerkId(clerkId, req);
    } catch (error: any) {
      this.logger.error(
        'An error has occurred in user service - UpdateUserByClerk: ' +
          error.message,
      );
      throw error;
    }
  }
}

