import { BadRequestException } from '@nestjs/common';

/** Key de UploadThing (fotos anteriores): letras, números, guiones y guiones bajos. */
const UPLOAD_KEY_REGEX = /^[A-Za-z0-9_-]{1,128}$/;
/** Key de Firebase Storage: `fb/credentials/<mongoId>/<uuid>.<ext>`. */
const FIREBASE_CREDENTIAL_KEY_REGEX =
  /^fb\/credentials\/([a-f0-9]{24})\/[a-f0-9]{32}(\.[a-z0-9]{1,5})?$/;
/** Color decorativo de la credencial: hex de 6 dígitos (`#rrggbb`). */
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export interface CredentialInput {
  credentialPhotoUrl?: string | null;
  credentialColor?: string | null;
}

/**
 * true si la foto es una key válida: de UploadThing, o de Firebase Storage
 * subida por el mismo usuario para la credencial.
 */
function isValidCredentialPhoto(photo: string, userId?: string): boolean {
  if (UPLOAD_KEY_REGEX.test(photo)) return true;
  const match = FIREBASE_CREDENTIAL_KEY_REGEX.exec(photo);
  return !!match && !!userId && match[1] === userId;
}

/**
 * Normaliza y valida la credencial que manda el cliente. Un valor vacío o
 * nulo significa "quitar" (vuelve a la foto de perfil / al color por defecto).
 * `userId` es el del token: una key de Firebase tiene que ser suya.
 */
export function normalizeCredential(
  input: CredentialInput,
  userId?: string,
): {
  credentialPhotoUrl: string | null;
  credentialColor: string | null;
} {
  const photo = input.credentialPhotoUrl?.trim() || null;
  const color = input.credentialColor?.trim() || null;

  if (photo && !isValidCredentialPhoto(photo, userId)) {
    throw new BadRequestException('La foto de la credencial no es válida.');
  }
  if (color && !HEX_COLOR_REGEX.test(color)) {
    throw new BadRequestException(
      'El color de la credencial debe tener el formato #rrggbb.',
    );
  }
  return {
    credentialPhotoUrl: photo,
    credentialColor: color ? color.toLowerCase() : null,
  };
}
