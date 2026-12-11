import * as forge from 'node-forge';

import { ArcaCredentials, getArcaWsaaUrl } from './arca.config';
import { ArcaError } from './arca.errors';
import { findFirst, parseXml, postSoap, SoapOptions } from './arca.soap';

/** Ticket de acceso de WSAA. Dura unas 12 h. */
export interface ArcaTicket {
  token: string;
  sign: string;
  expiresAt: Date;
}

/** Fecha en ISO 8601 con zona `+00:00`, igual que el script de referencia. */
function isoUtc(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

/**
 * Ticket de requerimiento de acceso (TRA). Ventana de ±10 minutos para tolerar
 * relojes desfasados.
 */
export function buildTra(service: string, now: Date = new Date()): string {
  const uniqueId = Math.floor(now.getTime() / 1000);
  const from = new Date(now.getTime() - 10 * 60 * 1000);
  const to = new Date(now.getTime() + 10 * 60 * 1000);
  return (
    '<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header>' +
    `<uniqueId>${uniqueId}</uniqueId>` +
    `<generationTime>${isoUtc(from)}</generationTime>` +
    `<expirationTime>${isoUtc(to)}</expirationTime>` +
    `</header><service>${service}</service></loginTicketRequest>`
  );
}

/**
 * Firma el TRA en CMS/PKCS#7 SignedData con el contenido adentro y SHA-256, en
 * DER y base64. Equivale a
 * `openssl cms -sign -nodetach -binary -outform DER -md sha256`.
 */
export function signTra(tra: string, credentials: ArcaCredentials): string {
  let certificate: forge.pki.Certificate;
  let key: forge.pki.PrivateKey;
  try {
    certificate = forge.pki.certificateFromPem(credentials.certPem);
    key = forge.pki.privateKeyFromPem(credentials.keyPem);
  } catch {
    throw new ArcaError('certificate', 'No se pudo leer el certificado o la clave de ARCA');
  }

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, 'utf8');
  p7.addCertificate(certificate);
  p7.addSigner({
    key: key as any,
    certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // forge acepta un Date para signingTime aunque los tipos digan string.
      { type: forge.pki.oids.signingTime, value: new Date() as any },
    ],
  });
  p7.sign();
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(der);
}

/** Vencimiento del certificado, para avisar antes de que venza. */
export function certificateNotAfter(certPem: string): Date | null {
  try {
    return forge.pki.certificateFromPem(certPem).validity.notAfter;
  } catch {
    return null;
  }
}

/**
 * Lee el `loginCmsReturn`: un XML escapado dentro del SOAP con token, sign y
 * expirationTime.
 */
export function parseLoginCmsResponse(body: any): ArcaTicket {
  const inner = findFirst(body, 'loginCmsReturn');
  if (typeof inner !== 'string' || !inner.trim()) {
    throw new ArcaError('bad_response', 'WSAA respondió sin loginCmsReturn');
  }
  const ticket = parseXml(inner);
  const token = findFirst(ticket, 'token');
  const sign = findFirst(ticket, 'sign');
  const expiration = findFirst(ticket, 'expirationTime');
  const expiresAt = new Date(String(expiration ?? ''));
  if (!token || !sign || Number.isNaN(expiresAt.getTime())) {
    throw new ArcaError('bad_response', 'El ticket de WSAA vino incompleto');
  }
  return { token: String(token), sign: String(sign), expiresAt };
}

/** Pide un ticket nuevo a WSAA (`loginCms`). */
export async function requestWsaaTicket(
  service: string,
  credentials: ArcaCredentials,
  options: SoapOptions & { url?: string; now?: Date } = {},
): Promise<ArcaTicket> {
  const cms = signTra(buildTra(service, options.now), credentials);
  const body = await postSoap(
    options.url ?? getArcaWsaaUrl(),
    '<wsaa:loginCms xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">' +
      `<wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms>`,
    options,
  );
  return parseLoginCmsResponse(body);
}
