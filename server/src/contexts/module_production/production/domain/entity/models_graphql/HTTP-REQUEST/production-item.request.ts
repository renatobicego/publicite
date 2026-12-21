import { Field, Float, ID, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  ProductionCollectionType,
  ProductionFileType,
  ProductionVisibility,
} from '../../enum/production.enums';

@InputType({ description: 'Dorso de la postal (BLG-08)' })
export class ProductionPostcardInput {
  @Field(() => Float, { nullable: true })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @Field(() => Float, { nullable: true })
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  authorship?: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  dedication?: string;

  @Field(() => String, {
    nullable: true,
    description: 'Descripción guiada ("¿Qué sentiste este día?")',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

@InputType({ description: 'Bloque de Editor.js; data es el JSON stringificado' })
export class ProductionArticleBlockInput {
  @Field(() => String)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  type: string;

  // Sin tope de largo: el texto de un artículo no tiene límite propio. El techo
  // real es el body de la request (10mb en `index.ts`) y los 16MB por documento
  // de Mongo.
  @Field(() => String)
  @IsString()
  data: string;
}

@InputType()
export class ProductionFolderRequest {
  @Field(() => ID)
  @IsMongoId()
  productionId: string;

  @Field(() => ID, { nullable: true, description: 'Carpeta padre; vacío = raíz' })
  @IsOptional()
  @IsMongoId()
  parentId?: string;

  @Field(() => String)
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la carpeta es obligatorio' })
  @MaxLength(120)
  name: string;

  @Field(() => ProductionVisibility, {
    nullable: true,
    description: 'Alcance propio; vacío = hereda del padre (VIS-03/04)',
  })
  @IsOptional()
  @IsEnum(ProductionVisibility)
  visibility?: ProductionVisibility;

  @Field(() => ProductionCollectionType, {
    nullable: true,
    description: 'Colección (álbum, película, serie, disco); vacío = carpeta común',
  })
  @IsOptional()
  @IsEnum(ProductionCollectionType)
  collectionType?: ProductionCollectionType;

  @Field(() => Boolean, {
    nullable: true,
    description: 'Love It (sólo álbumes)',
  })
  @IsOptional()
  @IsBoolean()
  loveItEnabled?: boolean;
}

@InputType()
export class ProductionFolderUpdateRequest {
  @Field(() => String)
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la carpeta es obligatorio' })
  @MaxLength(120)
  name: string;

  // Los campos de colección son opcionales: si no llegan, no se tocan. Un
  // `collectionType` en null vuelve la carpeta a común.
  @Field(() => ProductionCollectionType, {
    nullable: true,
    description: 'Colección; null = carpeta común; sin enviar = no cambia',
  })
  @IsOptional()
  @IsEnum(ProductionCollectionType)
  collectionType?: ProductionCollectionType | null;

  @Field(() => Boolean, { nullable: true, description: 'Love It (sólo álbumes)' })
  @IsOptional()
  @IsBoolean()
  loveItEnabled?: boolean;

  @Field(() => String, {
    nullable: true,
    description: 'Sinopsis o texto de la colección',
  })
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @Field(() => ID, {
    nullable: true,
    description: 'Foto de la carpeta usada como afiche o tapa; null = ninguna',
  })
  @IsOptional()
  @IsMongoId()
  coverItemId?: string | null;
}

@InputType({ description: 'Archivo ya subido a Firebase Storage o UploadThing (BLG-08..12)' })
export class ProductionFileRequest {
  @Field(() => ID)
  @IsMongoId()
  productionId: string;

  @Field(() => ID, { nullable: true, description: 'Carpeta; vacío = raíz' })
  @IsOptional()
  @IsMongoId()
  parentId?: string;

  @Field(() => ProductionFileType)
  @IsEnum(ProductionFileType)
  fileType: ProductionFileType;

  @Field(() => String, { description: 'Key del archivo (Firebase Storage; las anteriores, UploadThing)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  key: string;

  // Float: un Int de GraphQL es de 32 bits y no alcanza para archivos de más
  // de 2 GB (un video puede pesar hasta 8 GB).
  @Field(() => Float, {
    nullable: true,
    description: 'Tamaño del archivo en bytes (cupo de almacenamiento por usuario)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  sizeBytes?: number;

  @Field(() => String, {
    nullable: true,
    description:
      'ID editable del archivo, único en su carpeta (BLG-13). Si se omite se genera',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fileName?: string;

  @Field(() => String, { nullable: true, description: 'Título visible' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @Field(() => ProductionPostcardInput, { nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProductionPostcardInput)
  postcard?: ProductionPostcardInput;

  @Field(() => ProductionVisibility, { nullable: true })
  @IsOptional()
  @IsEnum(ProductionVisibility)
  visibility?: ProductionVisibility;
}

@InputType()
export class ProductionFileUpdateRequest {
  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fileName?: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @Field(() => ProductionPostcardInput, { nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProductionPostcardInput)
  postcard?: ProductionPostcardInput;
}

@InputType({ description: 'Artículo de blog con editor de bloques (BLG-14..17)' })
export class ProductionArticleRequest {
  @Field(() => ID)
  @IsMongoId()
  productionId: string;

  @Field(() => ID, { nullable: true, description: 'Carpeta; vacío = raíz' })
  @IsOptional()
  @IsMongoId()
  parentId?: string;

  @Field(() => String)
  @IsString()
  @IsNotEmpty({ message: 'El título del artículo es obligatorio' })
  @MaxLength(200)
  title: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fileName?: string;

  @Field(() => [ProductionArticleBlockInput])
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionArticleBlockInput)
  blocks: ProductionArticleBlockInput[];

  @Field(() => ProductionVisibility, { nullable: true })
  @IsOptional()
  @IsEnum(ProductionVisibility)
  visibility?: ProductionVisibility;
}

@InputType()
export class ProductionArticleUpdateRequest {
  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fileName?: string;

  @Field(() => [ProductionArticleBlockInput], { nullable: true })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionArticleBlockInput)
  blocks?: ProductionArticleBlockInput[];
}
