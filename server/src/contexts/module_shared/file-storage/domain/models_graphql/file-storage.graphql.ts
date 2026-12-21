import { Field, Float, InputType, ObjectType } from '@nestjs/graphql';
import { IsEnum, IsNumber, IsString, MaxLength, Min } from 'class-validator';

import { UploadPurpose } from '../upload-purpose.enum';

@InputType()
export class CreateUploadSessionInput {
  @Field(() => UploadPurpose)
  @IsEnum(UploadPurpose)
  purpose: UploadPurpose;

  @Field(() => String, { description: 'Nombre original (sólo se usa la extensión).' })
  @IsString()
  @MaxLength(500)
  fileName: string;

  @Field(() => String, { description: 'Tipo MIME del archivo.' })
  @IsString()
  @MaxLength(200)
  contentType: string;

  @Field(() => Float, {
    description: 'Tamaño en bytes. Float: un Int no llega a 8 GB.',
  })
  @IsNumber()
  @Min(0)
  size: number;
}

@ObjectType()
export class UploadSession {
  @Field(() => String, {
    description: 'Key del archivo: fb/<uso>/<mongoId>/<uuid>.<ext> (sin sufijo "video").',
  })
  key: string;

  @Field(() => String, { description: 'URL de la sesión de subida reanudable de GCS.' })
  uploadUrl: string;

  @Field(() => String)
  publicUrl: string;
}

@ObjectType()
export class UploadedFile {
  @Field(() => String)
  key: string;

  @Field(() => String)
  url: string;

  @Field(() => Float, { description: 'Peso real en bytes, leído del bucket.' })
  sizeBytes: number;

  @Field(() => String)
  contentType: string;
}
