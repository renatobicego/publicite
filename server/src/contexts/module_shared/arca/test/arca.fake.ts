import { readFileSync } from 'fs';
import * as path from 'path';
import * as forge from 'node-forge';

import { ArcaCredentials } from '../arca.config';
import { FetchLike } from '../arca.soap';

/*
Ayudas para los tests de ARCA: respuestas SOAP grabadas (datos ficticios), un
`fetch` falso que nunca sale a la red y un certificado autofirmado generado en
el momento. Nada de esto toca a ARCA.
*/

export const FIXTURES_DIR = path.join(__dirname, 'fixtures');

export function fixture(name: string, vars: Record<string, string> = {}): string {
  let xml = readFileSync(path.join(FIXTURES_DIR, name), 'utf8');
  for (const [key, value] of Object.entries(vars)) {
    xml = xml.split(`{{${key}}}`).join(value);
  }
  return xml;
}

export interface FakeResponse {
  status: number;
  body: string;
}

export interface FakeCall {
  url: string;
  body: string;
  soapMethod: string;
}

const ok = (body: string): FakeResponse => ({ status: 200, body });
/** ARCA manda los SOAP Fault con HTTP 500. */
export const soapFault = (name: string): FakeResponse => ({ status: 500, body: fixture(name) });
export const soapOk = (name: string): FakeResponse => ok(fixture(name));

export const FAKE_TOKEN = 'TOKEN-FICTICIO-PD94bWwgdmVyc2lvbj0iMS4w';
export const FAKE_SIGN = 'SIGN-FICTICIO-c2lnbi1maWN0aWNpbw';

export function loginOk(
  expiresInMs = 12 * 60 * 60 * 1000,
  token = FAKE_TOKEN,
  sign = FAKE_SIGN,
): FakeResponse {
  return ok(
    fixture('wsaa-login-ok.xml', {
      EXPIRATION: new Date(Date.now() + expiresInMs).toISOString(),
      TOKEN: token,
      SIGN: sign,
    }),
  );
}

export function timeoutError(): Error {
  const error = new Error('The operation was aborted due to timeout');
  error.name = 'TimeoutError';
  return error;
}

function soapMethodOf(body: string): string {
  const match = body.match(/<(?:\w+:)?(loginCms|getIdPersonaListByDocumento|getPersona|dummy)\b/);
  return match ? match[1] : 'desconocido';
}

/** `fetch` falso: cada llamada pasa por `handler` y queda anotada en `calls`. */
export function fakeFetch(
  handler: (call: FakeCall) => FakeResponse | Error | Promise<FakeResponse | Error>,
) {
  const calls: FakeCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call = { url, body: init.body, soapMethod: soapMethodOf(init.body) };
    calls.push(call);
    const response = await handler(call);
    if (response instanceof Error) throw response;
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      text: async () => response.body,
    };
  };
  return { fetchImpl, calls };
}

let cached: ArcaCredentials | null = null;

/** Certificado autofirmado de prueba (RSA 1024, se genera una vez por archivo). */
export function testCredentials(): ArcaCredentials {
  if (cached) return cached;
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const attrs = [
    { name: 'commonName', value: 'prueba' },
    { type: '2.5.4.5', value: 'CUIT 20000000001' }, // serialNumber, como en ARCA
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  cached = {
    certPem: forge.pki.certificateToPem(cert),
    keyPem: forge.pki.privateKeyToPem(keys.privateKey),
  };
  return cached;
}
