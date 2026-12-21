import { GeoReachScope, GeoZoneLevel } from 'src/contexts/module_shared/geo-reach/geo-reach.enums';
import { GeoAreasResponse } from 'src/contexts/module_shared/geo-reach/geo-reach.graphql';
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

import {
  ProductionBehaviourType,
  ProductionCollectionType,
  ProductionFileType,
  ProductionItemKind,
  ProductionLockReason,
  ProductionModerationStatus,
  ProductionOwnerType,
  ProductionRole,
  ProductionShelfCategory,
  ProductionVisibility,
} from '../../enum/production.enums';

@ObjectType()
export class ProductionIdResponse {
  @Field(() => ID)
  _id: string;
}

@ObjectType()
export class ProductionShelfLinkResponse {
  @Field(() => ProductionShelfCategory)
  category: ProductionShelfCategory;

  @Field(() => String)
  title: string;

  @Field(() => String, { nullable: true })
  subtitle?: string | null;

  @Field(() => String, { nullable: true })
  link?: string | null;

  @Field(() => String, { nullable: true })
  imageKey?: string;
}

@ObjectType({ description: 'Ubicación y radio de alcance de un blog libre' })
export class ProductionGeoLocationResponse {
  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;

  @Field(() => String)
  description: string;

  @Field(() => Boolean)
  userSetted: boolean;

  @Field(() => Float, { description: 'Radio de alcance en metros' })
  ratio: number;

  @Field(() => GeoReachScope, { description: 'radius, zone o world' })
  scope: GeoReachScope;

  @Field(() => GeoZoneLevel, { nullable: true })
  zoneLevel: GeoZoneLevel | null;

  @Field(() => GeoAreasResponse, { nullable: true })
  areas: GeoAreasResponse | null;
}

@ObjectType({ description: 'Datos públicos del dueño (usuario o grupo)' })
export class ProductionOwnerResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => String, { nullable: true })
  name?: string;

  @Field(() => String, { nullable: true })
  lastName?: string;

  @Field(() => String, { nullable: true })
  businessName?: string;

  @Field(() => String, { nullable: true, description: 'Sólo usuarios' })
  username?: string;

  @Field(() => String, { nullable: true, description: 'Sólo grupos' })
  alias?: string;

  @Field(() => String, { nullable: true })
  profilePhotoUrl?: string;
}

@ObjectType({ description: 'Qué puede hacer quien consulta el blog' })
export class ProductionViewerResponse {
  @Field(() => ProductionRole)
  role: ProductionRole;

  @Field(() => Boolean)
  canViewContent: boolean;

  @Field(() => ProductionLockReason, { nullable: true })
  lockReason?: ProductionLockReason;

  @Field(() => Boolean, { description: 'Editar header, carpetas y archivos' })
  canEdit: boolean;

  @Field(() => Boolean, { description: 'Gestionar tickets, alcance y clave' })
  canManageAccess: boolean;

  @Field(() => Boolean)
  canDelete: boolean;

  @Field(() => Boolean, { description: 'Cargar el alias/CBU de cobro' })
  canManagePayout: boolean;

  @Field(() => Boolean)
  isFan: boolean;

  @Field(() => ID, {
    nullable: true,
    description:
      'Producción con una reseña pendiente que bloquea al visitante (REV-02)',
  })
  pendingReviewProductionId?: string | null;
}

@ObjectType()
export class ProductionResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => ID)
  owner: string;

  @Field(() => ProductionOwnerType)
  ownerType: ProductionOwnerType;

  @Field(() => ProductionOwnerResponse, { nullable: true })
  ownerInfo?: ProductionOwnerResponse | null;

  @Field(() => ID, { description: 'Usuario contra cuyo plan cuentan los límites' })
  creator: string;

  @Field(() => String)
  title: string;

  @Field(() => String, { nullable: true })
  description?: string;

  @Field(() => String, { nullable: true })
  headerPhotoKey?: string | null;

  @Field(() => String, { nullable: true })
  welcomeText?: string | null;

  @Field(() => String, { nullable: true })
  welcomeVideoKey?: string | null;

  @Field(() => String, { description: 'URL autogenerada del blog (BLG-02)' })
  url: string;

  @Field(() => [ProductionShelfLinkResponse])
  shelf: ProductionShelfLinkResponse[];

  @Field(() => [ID])
  showcase: string[];

  @Field(() => ProductionVisibility)
  visibility: ProductionVisibility;

  @Field(() => ProductionBehaviourType, {
    nullable: true,
    description: 'Blogs personales: libre o agenda. null en blogs de grupo',
  })
  behaviourType: ProductionBehaviourType | null;

  @Field(() => ProductionGeoLocationResponse, {
    nullable: true,
    description: 'Ubicación y radio (sólo blogs libres)',
  })
  geoLocation: ProductionGeoLocationResponse | null;

  @Field(() => Date, {
    nullable: true,
    description: 'Vigencia: desde cuándo se ve el blog (null = siempre)',
  })
  activeFrom?: Date | null;

  @Field(() => Date, {
    nullable: true,
    description: 'Vigencia: hasta cuándo se ve el blog (null = sin vencimiento)',
  })
  activeUntil?: Date | null;

  @Field(() => Boolean, { description: 'Si el blog pide clave (INV-01)' })
  hasAccessKey: boolean;

  @Field(() => Int, { description: 'Archivos + artículos del blog' })
  filesCount: number;

  @Field(() => Int, {
    nullable: true,
    description: 'Carpetas del blog. Sólo al abrir el blog (null en listados)',
  })
  foldersCount?: number | null;

  @Field(() => Int, {
    nullable: true,
    description:
      'Archivos + artículos sueltos en la raíz. Sólo al abrir el blog (null en listados)',
  })
  rootFilesCount?: number | null;

  @Field(() => Int, {
    nullable: true,
    description: 'Cupo de archivos por blog (sólo staff)',
  })
  filesPerBlogLimit?: number | null;

  @Field(() => Int)
  fansCount: number;

  @Field(() => Float, {
    nullable: true,
    description: 'Promedio de calificaciones de las reseñas',
  })
  rating?: number | null;

  @Field(() => Int, { nullable: true })
  reviewsCount?: number | null;

  @Field(() => Boolean)
  isFeatured: boolean;

  @Field(() => ProductionModerationStatus, {
    nullable: true,
    description: 'Sólo staff del blog',
  })
  moderationStatus?: ProductionModerationStatus | null;

  @Field(() => String, {
    nullable: true,
    description: 'Alias/CBU de cobro (sólo el admin del blog, TKT-11)',
  })
  aliasCbu?: string | null;

  @Field(() => Float, {
    description: 'Comisión de Soonpublicité sobre los tickets pagos (0-100)',
  })
  ticketCommissionPercent: number;

  @Field(() => Date, { nullable: true })
  createdAt?: Date;

  @Field(() => Date, { nullable: true })
  updatedAt?: Date;

  @Field(() => ProductionViewerResponse)
  viewer: ProductionViewerResponse;
}

@ObjectType()
export class ProductionListResponse {
  @Field(() => [ProductionResponse])
  productions: ProductionResponse[];

  @Field(() => Boolean)
  hasMore: boolean;
}

@ObjectType()
export class ProductionPostcardResponse {
  @Field(() => Float, { nullable: true })
  latitude?: number;

  @Field(() => Float, { nullable: true })
  longitude?: number;

  @Field(() => String, { nullable: true })
  authorship?: string;

  @Field(() => String, { nullable: true })
  dedication?: string;

  @Field(() => String, { nullable: true })
  description?: string;
}

@ObjectType()
export class ProductionArticleBlockResponse {
  @Field(() => String)
  type: string;

  @Field(() => String)
  data: string;
}

@ObjectType({ description: 'Ticket que habilita el contenido (TKT-01..04)' })
export class ProductionTicketSummaryResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => ID, {
    nullable: true,
    description: 'Carpeta o archivo al que aplica; null = todo el blog',
  })
  target?: string | null;

  @Field(() => Boolean)
  isPaid: boolean;

  @Field(() => Float)
  price: number;

  @Field(() => String)
  currency: string;

  @Field(() => Int, { nullable: true })
  durationHours?: number | null;

  @Field(() => Boolean)
  untilClose: boolean;
}

@ObjectType()
export class ProductionItemAccessResponse {
  @Field(() => Boolean)
  canViewContent: boolean;

  @Field(() => ProductionLockReason, { nullable: true })
  lockReason?: ProductionLockReason;

  @Field(() => ProductionTicketSummaryResponse, { nullable: true })
  ticket?: ProductionTicketSummaryResponse | null;
}

@ObjectType({
  description: 'Miniatura de un elemento dentro de una carpeta (vista previa)',
})
export class ProductionFolderPreviewResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => ProductionItemKind)
  kind: ProductionItemKind;

  @Field(() => ProductionFileType, { nullable: true })
  fileType?: ProductionFileType;

  @Field(() => String, {
    nullable: true,
    description:
      'Key del archivo (Firebase Storage; las anteriores, UploadThing), sólo en fotos que el usuario puede ver; el resto se muestra con su ícono',
  })
  key?: string | null;
}

@ObjectType()
export class ProductionItemResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => ID)
  production: string;

  @Field(() => ID, { nullable: true })
  parent?: string | null;

  @Field(() => ProductionItemKind)
  kind: ProductionItemKind;

  @Field(() => String, {
    description: 'Nombre de la carpeta o título del archivo/artículo',
  })
  name: string;

  @Field(() => ProductionVisibility, {
    nullable: true,
    description: 'Alcance propio; null = hereda',
  })
  visibility?: ProductionVisibility | null;

  @Field(() => ProductionVisibility, { description: 'Alcance que efectivamente aplica' })
  effectiveVisibility: ProductionVisibility;

  @Field(() => String, { nullable: true, description: 'ID editable (BLG-13)' })
  fileName?: string;

  @Field(() => ProductionFileType, { nullable: true })
  fileType?: ProductionFileType;

  @Field(() => String, {
    nullable: true,
    description: 'Key del archivo (Firebase Storage; las anteriores, UploadThing); null si el contenido está bloqueado',
  })
  key?: string | null;

  @Field(() => ProductionPostcardResponse, { nullable: true })
  postcard?: ProductionPostcardResponse | null;

  @Field(() => [ProductionArticleBlockResponse], { nullable: true })
  blocks?: ProductionArticleBlockResponse[] | null;

  @Field(() => [ProductionFolderPreviewResponse], {
    nullable: true,
    description:
      'Sólo carpetas, al listar un nivel: hasta 9 elementos de adentro para la vista previa',
  })
  folderPreview?: ProductionFolderPreviewResponse[] | null;

  @Field(() => ProductionCollectionType, {
    nullable: true,
    description: 'Sólo carpetas: tipo de colección; null = carpeta común',
  })
  collectionType?: ProductionCollectionType | null;

  @Field(() => Boolean, {
    nullable: true,
    description: 'Sólo carpetas: si el álbum tiene Love It',
  })
  loveItEnabled?: boolean | null;

  @Field(() => String, {
    nullable: true,
    description: 'Sólo carpetas: sinopsis o texto de la colección',
  })
  description?: string | null;

  @Field(() => ID, {
    nullable: true,
    description: 'Sólo carpetas: foto de adentro usada como afiche o tapa',
  })
  coverItem?: string | null;

  @Field(() => ProductionModerationStatus, {
    nullable: true,
    description: 'Sólo staff del blog',
  })
  moderationStatus?: ProductionModerationStatus | null;

  @Field(() => Date, { nullable: true })
  createdAt?: Date;

  @Field(() => Date, { nullable: true })
  updatedAt?: Date;

  @Field(() => ProductionItemAccessResponse)
  access: ProductionItemAccessResponse;
}

@ObjectType({
  description:
    'Nodo del mapa del blog: todo el árbol en una lista plana (sólo staff)',
})
export class ProductionMapNodeResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => ID, { nullable: true, description: 'null = raíz del blog' })
  parent?: string | null;

  @Field(() => ProductionItemKind)
  kind: ProductionItemKind;

  @Field(() => String)
  name: string;

  @Field(() => ProductionFileType, { nullable: true })
  fileType?: ProductionFileType | null;

  @Field(() => ProductionVisibility, {
    nullable: true,
    description: 'Alcance propio; null = hereda',
  })
  visibility?: ProductionVisibility | null;
}

@ObjectType()
export class ProductionBreadcrumbResponse {
  @Field(() => ID)
  _id: string;

  @Field(() => String)
  name: string;
}

@ObjectType({ description: 'Grilla de un nivel del árbol (PC-06)' })
export class ProductionItemsResponse {
  @Field(() => ProductionResponse)
  production: ProductionResponse;

  @Field(() => ProductionItemResponse, { nullable: true })
  parent?: ProductionItemResponse | null;

  @Field(() => [ProductionBreadcrumbResponse], {
    description: 'Camino desde la raíz hasta la carpeta actual',
  })
  breadcrumb: ProductionBreadcrumbResponse[];

  @Field(() => [ProductionItemResponse])
  items: ProductionItemResponse[];
}

@ObjectType({ description: 'Límites de Mis Producciones del usuario (RNF-06)' })
export class ProductionLimitsResponse {
  @Field(() => Int)
  personalBlogCount: number;

  @Field(() => Int)
  groupBlogCount: number;

  @Field(() => Int)
  totalPersonalBlogLimit: number;

  @Field(() => Int)
  totalGroupBlogLimit: number;

  @Field(() => Int)
  personalBlogsAvailable: number;

  @Field(() => Int, { description: 'Blogs personales libres del usuario' })
  libreBlogCount: number;

  @Field(() => Int, { description: 'Blogs personales de agenda del usuario' })
  agendaBlogCount: number;

  @Field(() => Int, { description: 'Cupo de blogs libres del plan' })
  totalLibreBlogLimit: number;

  @Field(() => Int, { description: 'Cupo de blogs de agenda del plan' })
  totalAgendaBlogLimit: number;

  @Field(() => Int)
  libreBlogsAvailable: number;

  @Field(() => Int)
  agendaBlogsAvailable: number;

  @Field(() => Int)
  groupBlogsAvailable: number;

  @Field(() => Int, { description: 'Cupo de archivos por blog' })
  filesPerBlogLimit: number;

  @Field(() => Boolean, {
    description: 'Si el plan permite emitir tickets pagos (PLN-02/03)',
  })
  canSellPaidTickets: boolean;

  @Field(() => Boolean, {
    description: 'Feature flag: si se aplica el límite de cantidad de blogs',
  })
  blogLimitEnabled: boolean;

  @Field(() => Boolean, {
    description:
      'Feature flag: si se aplica el límite de cantidad de archivos por blog',
  })
  filesPerBlogLimitEnabled: boolean;

  @Field(() => Boolean, {
    description: 'Feature flag: si se aplica el límite de almacenamiento',
  })
  storageLimitEnabled: boolean;

  @Field(() => Float, {
    description: 'Límite de almacenamiento del usuario en bytes (suma de sus blogs)',
  })
  storageBytesLimit: number;

  @Field(() => Float, {
    description: 'Bytes de almacenamiento usados por el usuario (todos sus blogs)',
  })
  storageUsedBytes: number;

  @Field(() => Float, {
    description: 'Bytes de almacenamiento disponibles para el usuario',
  })
  storageAvailableBytes: number;
}
