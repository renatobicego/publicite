/**
 * Errores de ARCA clasificados para decidir qué hacer y loguear sin datos
 * personales.
 *
 * - `unavailable`: ARCA no responde, 5xx sin SOAP o servicio caído.
 * - `timeout`: se pasó del tope de 10 s.
 * - `certificate`: certificado vencido, inválido, no confiable o firma rechazada.
 * - `not_authorized`: el certificado no está autorizado al servicio o a la CUIT.
 * - `ticket_in_use`: ARCA ya dio un ticket vigente para este certificado
 *   (`coe.alreadyAuthenticated`) y no lo tenemos.
 * - `invalid_token`: el padrón rechazó el token o el sign (malformado o vencido).
 * - `not_found`: el padrón dice que no existe la persona.
 * - `not_configured`: faltan CUIT, certificado o clave.
 * - `bad_response` / `fault`: respuesta inesperada u otro SOAP Fault.
 */
export type ArcaErrorKind =
  | 'unavailable'
  | 'timeout'
  | 'certificate'
  | 'not_authorized'
  | 'ticket_in_use'
  | 'invalid_token'
  | 'not_found'
  | 'not_configured'
  | 'bad_response'
  | 'fault';

export class ArcaError extends Error {
  constructor(
    readonly kind: ArcaErrorKind,
    message: string,
    readonly faultCode?: string,
  ) {
    super(message);
    this.name = 'ArcaError';
  }
}

/**
 * Traduce un SOAP Fault (faultcode + faultstring) a un tipo de error. Los
 * códigos de WSAA vienen como `ns1:coe.alreadyAuthenticated`, `ns1:cms.cert.expired`,
 * etc.; los del padrón son textos ("Token malformado", "coe.notAuthorized"…).
 */
export function classifyArcaFault(
  faultCode: string | undefined,
  faultString: string | undefined,
): ArcaErrorKind {
  const text = `${faultCode ?? ''} ${faultString ?? ''}`.toLowerCase();

  if (text.includes('alreadyauthenticated')) return 'ticket_in_use';
  if (
    text.includes('notauthorized') ||
    text.includes('no autorizad') ||
    text.includes('wsn.notfound')
  ) {
    return 'not_authorized';
  }
  if (text.includes('cms.') || text.includes('certificado')) return 'certificate';
  if (/token|sign/.test(text) && /malformad|expirad|vencid|inv[aá]lid|incorrect/.test(text)) {
    return 'invalid_token';
  }
  if (/no existe|inexistente|not found/.test(text)) return 'not_found';
  if (/unavailable|internalerror|no disponible|ldap\./.test(text)) return 'unavailable';
  return 'fault';
}

/**
 * Motivo que se guarda en `User.identityVerification.reason` y se loguea cuando
 * la verificación queda `sin_verificar`. No lleva datos personales.
 */
export function arcaErrorReason(kind: ArcaErrorKind): string {
  switch (kind) {
    case 'unavailable':
    case 'timeout':
      return 'arca_no_responde';
    case 'certificate':
      return 'arca_certificado';
    case 'not_authorized':
      return 'arca_no_autorizado';
    case 'ticket_in_use':
      return 'arca_ticket_en_uso';
    case 'invalid_token':
      return 'arca_token_invalido';
    case 'not_found':
      return 'dni_no_encontrado';
    case 'not_configured':
      return 'arca_sin_configurar';
    default:
      return 'arca_error';
  }
}

/** Texto para el log, por tipo de problema (los que pide distinguir el plan). */
export function arcaErrorLogLabel(kind: ArcaErrorKind): string {
  switch (kind) {
    case 'unavailable':
    case 'timeout':
      return 'ARCA caído o sin respuesta';
    case 'certificate':
      return 'certificado de ARCA vencido o inválido';
    case 'not_authorized':
      return 'certificado de ARCA no autorizado al servicio';
    case 'ticket_in_use':
      return 'ARCA ya dio un ticket vigente a otro lado (otro entorno o el script)';
    case 'invalid_token':
      return 'ticket de ARCA rechazado';
    case 'not_found':
      return 'DNI no encontrado en el padrón';
    case 'not_configured':
      return 'ARCA sin configurar (falta CUIT, certificado o clave)';
    default:
      return 'error de ARCA';
  }
}
