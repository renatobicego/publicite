import { getArcaPadronA13Url } from './arca.config';
import { escapeXml, findAll, findFirst, postSoap, SoapOptions } from './arca.soap';
import { ArcaTicket } from './arca.wsaa';

const NAMESPACE = 'http://a13.soap.ws.server.puc.sr/';

/**
 * Lo único que se lee de `getPersona`. El domicilio, la actividad y el resto
 * de la respuesta se descartan acá mismo y no salen de este archivo.
 */
export interface ArcaPersona {
  idPersona?: string;
  nombre?: string;
  apellido?: string;
  numeroDocumento?: string;
  fechaNacimiento?: string;
  fechaFallecimiento?: string;
}

function text(value: any): string | undefined {
  if (value === undefined || value === null || typeof value === 'object') return undefined;
  const s = String(value).trim();
  return s ? s : undefined;
}

/** Cliente del padrón A13 (`personaServiceA13`). */
export class ArcaPadronA13Client {
  constructor(private readonly options: SoapOptions & { url?: string } = {}) {}

  private call(method: string, ticket: ArcaTicket, cuit: string, param: string, value: string) {
    return postSoap(
      this.options.url ?? getArcaPadronA13Url(),
      `<a13:${method} xmlns:a13="${NAMESPACE}">` +
        `<token>${escapeXml(ticket.token)}</token>` +
        `<sign>${escapeXml(ticket.sign)}</sign>` +
        `<cuitRepresentada>${escapeXml(cuit)}</cuitRepresentada>` +
        `<${param}>${escapeXml(value)}</${param}>` +
        `</a13:${method}>`,
      this.options,
    );
  }

  /** CUIT/CUIL asociados a un DNI. Lista vacía si no hay ninguno. */
  async getIdPersonaListByDocumento(
    ticket: ArcaTicket,
    cuit: string,
    documento: string,
  ): Promise<string[]> {
    const body = await this.call('getIdPersonaListByDocumento', ticket, cuit, 'documento', documento);
    const ids = findAll(body, 'idPersona')
      .map((v) => text(v))
      .filter((v): v is string => !!v && /^\d{11}$/.test(v));
    return [...new Set(ids)];
  }

  /** Persona de un CUIT/CUIL, sólo con los campos de `ArcaPersona`. */
  async getPersona(ticket: ArcaTicket, cuit: string, idPersona: string): Promise<ArcaPersona | null> {
    const body = await this.call('getPersona', ticket, cuit, 'idPersona', idPersona);
    const persona = findFirst(body, 'persona');
    if (!persona || typeof persona !== 'object') return null;
    return {
      idPersona: text(persona.idPersona),
      nombre: text(persona.nombre),
      apellido: text(persona.apellido),
      numeroDocumento: text(persona.numeroDocumento),
      fechaNacimiento: text(persona.fechaNacimiento),
      fechaFallecimiento: text(persona.fechaFallecimiento),
    };
  }

  /** Estado del servicio (no usa credenciales ni datos personales). */
  async dummy(): Promise<{ appserver?: string; authserver?: string; dbserver?: string }> {
    const body = await postSoap(
      this.options.url ?? getArcaPadronA13Url(),
      `<a13:dummy xmlns:a13="${NAMESPACE}"/>`,
      this.options,
    );
    return {
      appserver: text(findFirst(body, 'appserver')),
      authserver: text(findFirst(body, 'authserver')),
      dbserver: text(findFirst(body, 'dbserver')),
    };
  }
}
