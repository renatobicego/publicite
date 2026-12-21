import { Board } from "./board";
import { Magazine, PostCategory } from "./postTypes";

export interface User {
  _id: ObjectId;
  clerkId: string;
  email: string;
  username: string;
  description: string;
  profilePhotoUrl: string;
  countryRegion: string;
  isActive: boolean;
  contact: Contact;
  createdTime: string;
  subscriptions: Subscription[];
  groups: Group[];
  magazines: Magazine[];
  board: Board;
  posts: Post[];
  userRelations: UserRelations[];
  userType: UserType;
  name: string;
  lastName: string;
  userPreferences: UserPreferences;
  dni: string;
  addressPrivacy: UserRelation | "none" | "all";
  /** ID decorativo de la credencial (SP-XXXX-XXXX). */
  credentialId?: string | null;
  /** Foto de la credencial (key del archivo: Firebase Storage o UploadThing). Sin ella se usa la de perfil. */
  credentialPhotoUrl?: string | null;
  /** Color decorativo del recuadro de la credencial (#rrggbb). */
  credentialColor?: string | null;
}

/**
 * Cuenta de cobro guardada en Administrar cuenta: alias (6-20) o CBU/CVU
 * (22 dígitos). Se ofrece como opción al configurar el cobro de un ticket.
 */
export interface PayoutAccount {
  label?: string | null;
  aliasCbu: string;
}

/** Foto y color de la credencial, tal como los edita el usuario. */
export interface CredentialSettings {
  credentialPhotoUrl?: string | null;
  credentialColor?: string | null;
}

export interface GetUser
  extends Omit<
    User,
    "userPreferences" | "clerkId" | "createdTime" | "isActive" | "dni"
  > { }

export interface UserPreferences {
  searchPreference: ObjectId[] | PostCategory[];
  backgroundColor: number;
}

export type UserType = "Person" | "Business";

export interface UserPerson extends User {
  gender: string;
  birthDate: string;
}

export interface UserBusiness extends User {
  sector: BusinessSector;
  businessName: string;
}

export interface BusinessSector {
  _id: ObjectId;
  label: string;
  description: string;
}

export interface Contact {
  _id: ObjectId;
  phone?: string;
  phoneVisibility?: Visibility
  instagram?: string;
  instagramVisibility?: Visibility
  facebook?: string;
  facebookVisibility?: Visibility
  x?: string;
  xVisibility?: Visibility
  website?: string;
  websiteVisibility?: Visibility
  profesion?: {
    label: string;
    visibility: Visibility
  }
  curriculum?: {
    ref: string;
    visibility: Visibility
  }
  links?: {
    url: string;
    label: string
    visibility: Visibility
  }[]
  description?: {
    text: string;
    visibility: Visibility
  }
}

/**
 * FormTypes
 */
export interface UserPersonFormValues
  extends Omit<
    UserPerson,
    | "_id"
    | "subscriptions"
    | "posts"
    | "board"
    | "userRelations"
    | "contact"
    | "groups"
    | "magazines"
    | "userPreferences"
    | "addressPrivacy"
  > {
  contact: {
    phone: string;
  };
}

export interface UserBusinessFormValues
  extends Omit<
    UserBusiness,
    | "_id"
    | "subscriptions"
    | "posts"
    | "board"
    | "userRelations"
    | "contact"
    | "groups"
    | "magazines"
    | "sector"
    | "name"
    | "lastName"
    | "userPreferences"
    | "addressPrivacy"
  > {
  contact: {
    phone?: string;
    instagram?: string;
    facebook?: string;
    x?: string;
    website?: string;
  };
  sector: ObjectId;
  /** Sólo en el alta de una cuenta Empresa / Agente. */
  adAgent?: {
    website: string;
    taxCondition: string;
    taxNote: string;
  };
  name: string;
  lastName: string;
}

export interface EditPersonProfileProps
  extends Partial<
    Pick<
      UserPersonFormValues,
      "description" | "birthDate" | "gender" | "countryRegion" | "dni"
    >
  >,
    CredentialSettings {
  contact?: Contact;
}

export interface EditBusinessProfileProps
  extends Partial<
    Pick<
      UserBusinessFormValues,
      | "businessName"
      | "countryRegion"
      | "description"
      | "contact"
      | "dni"
      | "addressPrivacy"
    >
  >,
    CredentialSettings {
  sector: BusinessSector | ObjectId;
  contact?: Contact;
}

export type EditProfileProps =
  | EditBusinessProfileProps
  | EditPersonProfileProps;

export interface UserRelations {
  _id: ObjectId;
  userA: User;
  userB: User;
  typeRelationA: UserRelation;
  typeRelationB: UserRelation;
}

export interface ActiveUserRelation
  extends Omit<UserRelations, "userA" | "userB"> {
  userA: ObjectId;
  userB: ObjectId;
}

export interface NewContactRelationNotification {
  _id: ObjectId;
  user: Pick<User, "_id" | "username" | "profilePhotoUrl">;
  typeRelation: UserRelation;
  date: string;
}

export interface UserRelationNotification extends BaseNotification {
  frontData: {
    userRelation: {
      userFrom: Pick<User, "_id" | "username" | "profilePhotoUrl">;
      typeRelation: UserRelation;
      _id?: ObjectId;
    };
  };
}
export type UserRelationNotificationType =
  | "notification_user_new_friend_request" // Usuario A le envia la nueva relación de contacto a Usuario B
  | "notification_user_friend_request_accepted" //
  | "notification_user_friend_request_rejected" //
  | "notification_user_new_relation_change" // Nueva relacion de amistad
  | "notification_user_new_relation_accepted" // Usuario A acepto tu relacion de amistad
  | "notifications_user_new_relation_rejected"; // Usuario A rechazo tu relacion de amistad

export type ElementSharedData = {
  type: ShareTypesEnum;
  _id: string;
  description?: string;
  username: string;
  imageUrl?: string;
};

export interface ElementSharedNotification extends BaseNotification {
  frontData: {
    share: ElementSharedData;
  };
}

export type ElementSharedEventTyoe = "notification_new_shared";

export type ShareTypesEnum = "post" | "group" | "magazine" | "user";