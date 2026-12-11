import {
  IdentityCheckResult,
  IdentityProvider,
} from '../../domain/identity.verification.types';

export const DNI_ALREADY_VERIFIED_MESSAGE =
  'Ya hay una cuenta registrada con este DNI.';

export const TOO_MANY_ATTEMPTS_MESSAGE =
  'Hiciste demasiados intentos de verificar tu identidad. Probá de nuevo mañana.';

const UNAVAILABLE_MESSAGE =
  'No pudimos verificar tu DNI en este momento. Probá de nuevo en unos minutos.';

/**
 * Con ARCA el mensaje es siempre el mismo: no dice qué dato falló ni si la
 * persona figura como fallecida, para no dar información sobre un DNI ajeno.
 */
const ARCA_NO_MATCH_MESSAGE =
  'Los datos no coinciden con los registrados para ese DNI. Revisá el DNI, el nombre, el apellido y la fecha de nacimiento tal como figuran en tu documento.';

/** Mensaje para el usuario cuando la verificación no deja crear la cuenta. */
export function identityRejectionMessage(
  result: IdentityCheckResult,
  provider: IdentityProvider,
): string {
  if (result.status === 'sin_verificar') return UNAVAILABLE_MESSAGE;
  if (provider !== 'didit') return ARCA_NO_MATCH_MESSAGE;

  switch (result.outcomeCode) {
    case 'DOCUMENT_NOT_FOUND':
    case 'INVALID_DOCUMENT_FORMAT':
      return 'No encontramos ese DNI en RENAPER. Revisá el número.';
    case 'MINOR_BLOCKED':
      return 'Tenés que ser mayor de edad para registrarte.';
    case 'DOCUMENT_SUPERSEDED':
      return 'Ese DNI fue reemplazado por un ejemplar más nuevo. Revisá el número.';
    case 'NO_MATCH':
    case 'PARTIAL_MATCH':
      return 'Los datos no coinciden con los de RENAPER. Revisá el DNI, el sexo y la fecha de nacimiento.';
    default:
      return 'No pudimos verificar tu identidad con esos datos. Revisá el DNI, el sexo y la fecha de nacimiento.';
  }
}
