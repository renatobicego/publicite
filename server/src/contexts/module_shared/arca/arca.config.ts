import { readFileSync } from 'fs';

/**
 * Configuración de los web services de ARCA (ex AFIP), por env vars del server.
 *
 * - `ARCA_CUIT_REPRESENTADA`: CUIT dueño del certificado (11 dígitos, sin guiones).
 * - Certificado y clave privada, de una de estas dos formas:
 *   - `ARCA_CERT_BASE64` / `ARCA_KEY_BASE64`: el contenido del `.crt` y del `.key`
 *     en base64 (una línea). Es lo que va en `.env.publicite-2bf22`, porque en
 *     Firebase Functions no hay archivos propios. Tiene prioridad.
 *   - `ARCA_CERT_PATH` / `ARCA_KEY_PATH`: rutas a los archivos (local).
 * - `ARCA_WSAA_URL` / `ARCA_PADRON_A13_URL`: por defecto, producción.
 *
 * La clave privada nunca se loguea ni se copia al repo.
 */

export const ARCA_SERVICE_PADRON_A13 = 'ws_sr_padron_a13';

/** Tope por llamada a ARCA (WSAA o padrón). */
export const ARCA_TIMEOUT_MS = 10_000;

/** El ticket se renueva cuando le quedan menos de 5 minutos. */
export const ARCA_TICKET_RENEW_MARGIN_MS = 5 * 60 * 1000;

/**
 * Si ARCA dice que ya hay un ticket vigente para el certificado (lo tiene otro
 * entorno o el script de Python), no se vuelve a pedir durante este tiempo.
 */
export const ARCA_TICKET_IN_USE_COOLDOWN_MS = 15 * 60 * 1000;

/** Aviso en el log cuando el certificado vence en menos de esto. */
export const ARCA_CERT_EXPIRY_WARNING_MS = 30 * 24 * 60 * 60 * 1000;

export function getArcaWsaaUrl(): string {
  return (
    process.env.ARCA_WSAA_URL || 'https://wsaa.afip.gov.ar/ws/services/LoginCms'
  );
}

export function getArcaPadronA13Url(): string {
  return (
    process.env.ARCA_PADRON_A13_URL ||
    'https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA13'
  );
}

/** CUIT representada, sólo dígitos. `undefined` si falta o no tiene 11 dígitos. */
export function getArcaCuitRepresentada(): string | undefined {
  const cuit = String(process.env.ARCA_CUIT_REPRESENTADA ?? '').replace(/\D/g, '');
  return cuit.length === 11 ? cuit : undefined;
}

/** ¿Están cargados CUIT, certificado y clave? No lee los archivos. */
export function isArcaConfigured(): boolean {
  const hasCert = !!(process.env.ARCA_CERT_BASE64 || process.env.ARCA_CERT_PATH);
  const hasKey = !!(process.env.ARCA_KEY_BASE64 || process.env.ARCA_KEY_PATH);
  return !!getArcaCuitRepresentada() && hasCert && hasKey;
}

export interface ArcaCredentials {
  certPem: string;
  keyPem: string;
}

/** Acepta el PEM tal cual o en base64. */
function decodePem(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('-----BEGIN')) return trimmed;
  return Buffer.from(trimmed, 'base64').toString('utf8').trim();
}

function readOne(base64Var: string, pathVar: string): string {
  const inline = process.env[base64Var];
  if (inline) return decodePem(inline);
  const file = process.env[pathVar];
  if (!file) throw new Error(`Falta ${base64Var} o ${pathVar}`);
  return readFileSync(file, 'utf8').trim();
}

/**
 * Lee certificado y clave. Lanza si faltan o no son PEM (el mensaje nombra la
 * variable, nunca el contenido).
 */
export function loadArcaCredentials(): ArcaCredentials {
  const certPem = readOne('ARCA_CERT_BASE64', 'ARCA_CERT_PATH');
  const keyPem = readOne('ARCA_KEY_BASE64', 'ARCA_KEY_PATH');
  if (!certPem.includes('BEGIN CERTIFICATE')) {
    throw new Error('El certificado de ARCA no es un PEM válido');
  }
  if (!/BEGIN (RSA )?PRIVATE KEY/.test(keyPem)) {
    throw new Error('La clave privada de ARCA no es un PEM válido (sin contraseña)');
  }
  return { certPem, keyPem };
}
