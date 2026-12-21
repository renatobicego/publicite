import { Schema, model, Document } from 'mongoose';
import { UserType } from '../../domain/entity/enum/user.enums';

export interface UserPreferences {
  searchPreference: Schema.Types.ObjectId[];
  backgroundColor: number | undefined;
}

interface IUser extends Document {
  clerkId: string;
  email: string;
  username: string;
  description: string;
  profilePhotoUrl: string;
  countryRegion: string;
  isActive: boolean;
  isAdmin: boolean;
  dni: string;
  addressPrivacy: string;
  contact: Schema.Types.ObjectId;
  createdTime: string;
  subscriptions: Schema.Types.ObjectId[];
  accountType: Schema.Types.ObjectId;
  groups: Schema.Types.ObjectId[];
  magazines: Schema.Types.ObjectId[];
  board: Schema.Types.ObjectId | undefined;
  posts: Schema.Types.ObjectId[];
  productions: Schema.Types.ObjectId[];
  credentialId: string | undefined;
  credentialPhotoUrl: string | undefined;
  credentialColor: string | undefined;
  payoutAccounts?: { label?: string | null; aliasCbu: string }[];
  adAgent?: { website: string; taxCondition: string; taxNote: string };
  identityVerification?: {
    provider: string;
    method: string;
    status?: string;
    reason?: string;
    requestId?: string;
    checkedAt?: Date;
    verifiedAt?: Date;
  };
  userRelations: Schema.Types.ObjectId[];
  userType: UserType;
  name: string;
  lastName: string;
  finder: string;
  userPreferences: UserPreferences | null | undefined;
  notifications: Schema.Types.ObjectId[];
  friendRequests: Schema.Types.ObjectId[];
  activeRelations: Schema.Types.ObjectId[];
}

const UserSchema = new Schema<IUser>(
  {
    clerkId: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    username: { type: String, required: true, unique: true },
    description: { type: String },
    profilePhotoUrl: { type: String },
    countryRegion: { type: String },
    isActive: { type: Boolean, default: true },
    // Se carga A MANO en la base. Sirve para saber en Mongo quién es admin
    // (p. ej. a quién notificar); la AUTORIZACIÓN sigue siendo el rol de Clerk
    // (AdminGuard), así que hay que mantener los dos a la par.
    isAdmin: { type: Boolean, default: false },
    dni: { type: String, required: true },
    addressPrivacy: { type: String, required: true },
    contact: { type: Schema.Types.ObjectId, ref: 'Contact' },
    createdTime: { type: String, default: '' },
    subscriptions: [{ type: Schema.Types.ObjectId, ref: 'Subscription' }],
    accountType: { type: Schema.Types.ObjectId, ref: 'AccountType' },
    groups: [{ type: Schema.Types.ObjectId, ref: 'Group' }],
    magazines: [{ type: Schema.Types.ObjectId, ref: 'Magazine' }],
    board: { type: Schema.Types.ObjectId, ref: 'Board' },
    posts: [{ type: Schema.Types.ObjectId, ref: 'Post' }],
    // Mis Producciones (RNF-06/RNF-09): blogs del usuario e ID decorativo de
    // credencial. El credentialId es único pero sparse: los usuarios creados
    // antes de MP no lo tienen y se completa de forma perezosa al leerlo.
    productions: [{ type: Schema.Types.ObjectId, ref: 'Production' }],
    credentialId: { type: String, unique: true, sparse: true },
    // Credencial del cartel: foto propia (key del archivo, Firebase Storage o UploadThing; distinta de la
    // foto de perfil de Clerk) y color decorativo del borde (hex). Opcionales.
    credentialPhotoUrl: { type: String },
    credentialColor: { type: String },
    // Cuenta Empresa / Agente (la única que publica espacios publicitarios).
    // Sólo en cuentas Empresa creadas como agente; sin el campo = no es agente.
    adAgent: {
      type: {
        website: { type: String, default: '' },
        taxCondition: { type: String, required: true },
        taxNote: { type: String, required: true },
      },
      default: undefined,
      _id: false,
    },
    // Cuentas de cobro guardadas (alias o CBU/CVU) que se ofrecen como
    // opciones al configurar el alias de cobro de un ticket. La primera es la
    // que se propone por defecto.
    payoutAccounts: {
      type: [
        {
          label: { type: String, default: null },
          aliasCbu: { type: String, required: true },
        },
      ],
      default: undefined,
      _id: false,
    },
    // Verificación de identidad al registrarse (sólo personas; ARCA o RENAPER).
    // Sin el campo = cuenta anterior a la verificación. `status`:
    // `coincide` (con `verifiedAt`) o `sin_verificar` (con `reason`, para
    // revisar). Las verificaciones de Didit anteriores no tienen `status`: con
    // `verifiedAt` cuentan como `coincide`. No se guarda nada de lo que devuelve
    // el proveedor. `select: false`: no sale en ninguna consulta salvo que se pida.
    identityVerification: {
      type: {
        provider: { type: String },
        method: { type: String },
        status: { type: String },
        reason: { type: String },
        requestId: { type: String },
        checkedAt: { type: Date },
        verifiedAt: { type: Date },
      },
      default: undefined,
      _id: false,
      select: false,
    },
    userRelations: [{ type: Schema.Types.ObjectId, ref: 'UserRelation' }],
    userType: { type: String, enum: Object.values(UserType), required: true },
    name: { type: String, required: true },
    lastName: { type: String, required: true },
    finder: { type: String, required: true },
    userPreferences: {
      searchPreference: [{ type: Schema.Types.ObjectId, ref: 'PostCategory' }],
      backgroundColor: { type: Number, default: undefined },
    },
    notifications: [{ type: Schema.Types.ObjectId, ref: 'notification' }],
    friendRequests: [{ type: Schema.Types.ObjectId, ref: 'notification' }],
    activeRelations: [{ type: Schema.Types.ObjectId, ref: 'UserRelation' }],
  },
  { discriminatorKey: 'userType', collection: 'users' },
);

//Indices
// Un DNI verificado pertenece a una sola cuenta. Parcial: las cuentas sin
// verificar (anteriores, empresas) pueden repetir DNI.
UserSchema.index(
  { dni: 1 },
  {
    unique: true,
    partialFilterExpression: { 'identityVerification.verifiedAt': { $exists: true } },
  },
);
// Cuentas que se registraron sin poder verificar la identidad (ARCA caído, DNI
// no encontrado…), para revisarlas. Parcial: sólo indexa ésas.
UserSchema.index(
  { 'identityVerification.status': 1 },
  { partialFilterExpression: { 'identityVerification.status': 'sin_verificar' } },
);
UserSchema.index({ name: 1 });
UserSchema.index({ finder: 1 });
// Parcial: sólo indexa a los admins, que son un puñado.
UserSchema.index(
  { isAdmin: 1 },
  { partialFilterExpression: { isAdmin: true } },
);

const UserModel = model<IUser>('User', UserSchema);

export { UserModel, IUser, UserSchema };
