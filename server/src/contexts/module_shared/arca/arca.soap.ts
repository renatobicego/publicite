import { XMLParser } from 'fast-xml-parser';

import { ArcaError, classifyArcaFault } from './arca.errors';
import { ARCA_TIMEOUT_MS } from './arca.config';

/** `fetch` inyectable para los tests (nunca se llama a ARCA en los tests). */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export interface SoapOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/**
 * Sin prefijos de namespace y con todos los valores como texto: el DNI, el CUIT
 * y las fechas no se convierten a número.
 */
const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
});

export function parseXml(xml: string): any {
  return parser.parse(xml);
}

/** Escapa un valor para meterlo dentro de un elemento XML. */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Primer valor con esa etiqueta, a cualquier profundidad. */
export function findFirst(node: any, tag: string): any {
  if (node === null || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFirst(item, tag);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (tag in node) return node[tag];
  for (const value of Object.values(node)) {
    const found = findFirst(value, tag);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Todos los valores con esa etiqueta, a cualquier profundidad (aplana listas). */
export function findAll(node: any, tag: string, out: any[] = []): any[] {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((item) => findAll(item, tag, out));
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === tag) {
      if (Array.isArray(value)) out.push(...value);
      else out.push(value);
    } else {
      findAll(value, tag, out);
    }
  }
  return out;
}

/** Tapa números de 7 caracteres o más, con o sin puntos y guiones (DNI, CUIT). */
export function redactNumbers(text: string): string {
  return text.replace(/\d[\d.-]{5,}\d/g, '***');
}

function isTimeout(error: any): boolean {
  const name = String(error?.name ?? '');
  return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * POST de un sobre SOAP 1.1 (`SOAPAction: ""`). Devuelve el `Body` ya
 * parseado. Los errores salen siempre como `ArcaError`: los SOAP Fault (que
 * ARCA manda con HTTP 500) se clasifican por su faultcode/faultstring.
 */
export async function postSoap(
  url: string,
  bodyXml: string,
  options: SoapOptions = {},
): Promise<any> {
  const fetchImpl: FetchLike = options.fetchImpl ?? (fetch as any);
  const envelope =
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soapenv:Body>${bodyXml}</soapenv:Body></soapenv:Envelope>`;

  let response: Awaited<ReturnType<FetchLike>>;
  let text: string;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: '""',
      },
      body: envelope,
      signal: AbortSignal.timeout(options.timeoutMs ?? ARCA_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (error: any) {
    if (isTimeout(error)) {
      throw new ArcaError('timeout', 'ARCA no respondió a tiempo');
    }
    throw new ArcaError('unavailable', `No se pudo conectar con ARCA (${error?.name ?? 'error'})`);
  }

  let parsed: any;
  try {
    parsed = parseXml(text);
  } catch {
    parsed = null;
  }

  const fault = parsed ? findFirst(parsed, 'Fault') : undefined;
  if (fault && typeof fault === 'object') {
    const faultCode = String(fault.faultcode ?? '');
    const faultString = String(fault.faultstring ?? '');
    const kind = classifyArcaFault(faultCode, faultString);
    // El mensaje termina en los logs: se tapan los números largos por si ARCA
    // repite un DNI o un CUIT (que contiene el DNI).
    throw new ArcaError(
      kind,
      redactNumbers(`SOAP Fault ${faultCode}: ${faultString}`).slice(0, 300),
      faultCode,
    );
  }

  if (!response.ok) {
    const kind = response.status >= 500 ? 'unavailable' : 'bad_response';
    throw new ArcaError(kind, `ARCA respondió HTTP ${response.status} sin SOAP Fault`);
  }

  const body = parsed ? findFirst(parsed, 'Body') : undefined;
  if (!body || typeof body !== 'object') {
    throw new ArcaError('bad_response', 'Respuesta de ARCA sin Body SOAP');
  }
  return body;
}
