import { BadRequestException } from '@nestjs/common';

import { DNI_ALREADY_VERIFIED_MESSAGE } from 'src/contexts/module_user/identity/application/functions/identityMessages';

const MESSAGES: Record<string, string> = {
  dni: DNI_ALREADY_VERIFIED_MESSAGE,
  email: 'Ya hay una cuenta registrada con este email.',
  username: 'Ese nombre de usuario ya está en uso.',
};

/**
 * Error de índice único (E11000) al crear una cuenta, traducido a un mensaje
 * para el usuario. El original no se puede loguear ni devolver: trae el valor
 * repetido (el DNI o el email). `null` si el error es otro.
 */
export function duplicateAccountError(
  error: any,
): { field: string; exception: BadRequestException } | null {
  if (error?.code !== 11000) return null;
  const key = Object.keys(error.keyPattern ?? {})[0] ?? '';
  const field = MESSAGES[key] ? key : 'otro';
  return {
    field,
    exception: new BadRequestException(
      MESSAGES[key] ?? 'Ya existe una cuenta con esos datos.',
    ),
  };
}
