import { Document, model, Schema, Types } from 'mongoose';

import {
  ProductionCollectionType,
  ProductionFileType,
  ProductionItemKind,
  ProductionModerationStatus,
  ProductionVisibility,
} from '../../domain/entity/enum/production.enums';

export interface ProductionItemDocument extends Document {
  production: Types.ObjectId;
  parent: Types.ObjectId | null;
  kind: ProductionItemKind;
  name: string;
  searchName: string;
  visibility: ProductionVisibility | null;
  moderationStatus: ProductionModerationStatus;
  createdBy: Types.ObjectId;
  // Sólo carpetas: colección (álbum, película, serie, disco) y Love It.
  collectionType?: ProductionCollectionType | null;
  loveItEnabled?: boolean;
  description?: string;
  coverItem?: Types.ObjectId | null;
  // Sólo archivos y artículos.
  fileName?: string;
  fileType?: ProductionFileType;
  key?: string;
  // Tamaño del archivo en bytes (el real del bucket; en archivos anteriores de UploadThing, el del CDN o el del cliente).
  // Se usa para el cupo de almacenamiento por usuario. Sólo en archivos.
  sizeBytes?: number;
  postcard?: {
    latitude?: number;
    longitude?: number;
    authorship?: string;
    dedication?: string;
    description?: string;
  };
  blocks?: { type: string; data: string }[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Nodo del árbol Blog → Carpetas → Subcarpetas → Archivos (BLG-07). Carpetas,
 * archivos y artículos comparten colección con `kind` como discriminator.
 */
export const ProductionItemSchema = new Schema<ProductionItemDocument>(
  {
    production: {
      type: Schema.Types.ObjectId,
      ref: 'Production',
      required: true,
    },
    // null = raíz del blog. Sólo una carpeta puede ser padre.
    parent: {
      type: Schema.Types.ObjectId,
      ref: 'ProductionItem',
      default: null,
    },
    name: { type: String, required: true, trim: true },
    searchName: { type: String, default: '' },
    // null = hereda del padre (VIS-03); un valor propio sobreescribe (VIS-04).
    // Mongoose no valida el enum sobre null, así que null queda permitido.
    visibility: {
      type: String,
      enum: Object.values(ProductionVisibility),
      default: null,
    },
    moderationStatus: {
      type: String,
      enum: Object.values(ProductionModerationStatus),
      default: ProductionModerationStatus.active,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    collection: 'productionitems',
    discriminatorKey: 'kind',
    timestamps: true,
  },
);

ProductionItemSchema.index({ production: 1, parent: 1 });
ProductionItemSchema.index({ production: 1, kind: 1 });
// ID `fileName` único dentro de su contenedor (BLG-13).
ProductionItemSchema.index(
  { production: 1, parent: 1, fileName: 1 },
  {
    unique: true,
    partialFilterExpression: { fileName: { $exists: true } },
    name: 'unique_fileName_per_container',
  },
);

// Una carpeta puede ser una colección (álbum, película, serie, disco) con su
// propia pantalla. Las carpetas anteriores no tienen estos campos: son comunes.
export const ProductionFolderSchema = new Schema({
  collectionType: {
    type: String,
    enum: [...Object.values(ProductionCollectionType), null],
    default: null,
  },
  // Love It: sólo en álbumes, lo prende el staff.
  loveItEnabled: { type: Boolean, default: false },
  // Sinopsis o texto de la colección.
  description: { type: String, default: '' },
  // Foto de adentro que se usa como afiche o tapa.
  coverItem: {
    type: Schema.Types.ObjectId,
    ref: 'ProductionItem',
    default: null,
  },
});

export const ProductionFileSchema = new Schema({
  fileName: { type: String, required: true, trim: true },
  fileType: {
    type: String,
    enum: Object.values(ProductionFileType),
    required: true,
  },
  // Key del archivo (Firebase Storage `fb/...`; las anteriores, UploadThing) (RNF-04). A los videos el cliente les concatena "video".
  key: { type: String, required: true },
  // Tamaño en bytes informado por el cliente (cupo de almacenamiento por usuario).
  sizeBytes: { type: Number, default: 0, min: 0 },
  postcard: {
    type: new Schema(
      {
        latitude: { type: Number },
        longitude: { type: Number },
        authorship: { type: String },
        dedication: { type: String },
        description: { type: String },
      },
      { _id: false },
    ),
    default: undefined,
  },
});

export const ProductionArticleSchema = new Schema({
  fileName: { type: String, required: true, trim: true },
  // JSON de bloques de Editor.js, `data` stringificado (patrón Novelty).
  blocks: {
    type: [
      new Schema(
        {
          type: { type: String, required: true },
          data: { type: String, required: true },
        },
        { _id: false },
      ),
    ],
    default: [],
  },
});

const ProductionItemModel = model<ProductionItemDocument>(
  'ProductionItem',
  ProductionItemSchema,
);

export const PRODUCTION_ITEM_DISCRIMINATORS = [
  {
    name: 'ProductionFolder',
    schema: ProductionFolderSchema,
    value: ProductionItemKind.folder,
  },
  {
    name: 'ProductionFile',
    schema: ProductionFileSchema,
    value: ProductionItemKind.file,
  },
  {
    name: 'ProductionArticle',
    schema: ProductionArticleSchema,
    value: ProductionItemKind.article,
  },
];

export default ProductionItemModel;
