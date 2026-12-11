import { ArcaError, classifyArcaFault } from '../arca.errors';
import { ArcaPadronA13Client } from '../arca.padron-a13';
import { escapeXml, postSoap, redactNumbers } from '../arca.soap';
import { FAKE_SIGN, FAKE_TOKEN, fakeFetch, soapFault, soapOk, timeoutError } from './arca.fake';

const TICKET = { token: FAKE_TOKEN, sign: FAKE_SIGN, expiresAt: new Date(Date.now() + 3600_000) };

async function soapError(promise: Promise<unknown>): Promise<ArcaError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ArcaError);
    return error as ArcaError;
  }
  throw new Error('No lanzó');
}

describe('classifyArcaFault', () => {
  it.each([
    ['ns1:coe.alreadyAuthenticated', 'El CEE ya posee un TA valido', 'ticket_in_use'],
    ['ns1:coe.notAuthorized', 'Computador no autorizado a acceder al servicio', 'not_authorized'],
    ['soap:Server', 'coe.notAuthorized', 'not_authorized'],
    ['ns1:cms.cert.expired', 'Certificado expirado', 'certificate'],
    ['ns1:cms.sign.invalid', 'Firma inválida o algoritmo no soportado', 'certificate'],
    ['soap:Server', 'Token malformado', 'invalid_token'],
    ['soap:Server', 'El token ha expirado', 'invalid_token'],
    ['soap:Server', 'No existe persona con ese Id', 'not_found'],
    ['ns1:wsaa.unavailable', 'Servicio no disponible', 'unavailable'],
    ['soap:Server', 'Algo raro', 'fault'],
  ])('%s / %s → %s', (code, text, kind) => {
    expect(classifyArcaFault(code, text)).toBe(kind);
  });
});

describe('postSoap', () => {
  it('manda SOAP 1.1 con SOAPAction vacío y devuelve el Body', async () => {
    const { fetchImpl, calls } = fakeFetch(() => soapOk('padron-dummy-ok.xml'));
    const status = await new ArcaPadronA13Client({ fetchImpl, url: 'https://arca.test/a13' }).dummy();
    expect(status).toEqual({ appserver: 'OK', authserver: 'OK', dbserver: 'OK' });
    expect(calls[0].url).toBe('https://arca.test/a13');
    expect(calls[0].body).toContain('<soapenv:Envelope');
    expect(calls[0].soapMethod).toBe('dummy');
  });

  it('un SOAP Fault con HTTP 500 sale como ArcaError clasificado', async () => {
    const { fetchImpl } = fakeFetch(() => soapFault('padron-fault-token-malformado.xml'));
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl }));
    expect(error.kind).toBe('invalid_token');
  });

  it('tapa los números largos del faultstring (DNI o CUIT)', async () => {
    const { fetchImpl } = fakeFetch(() => soapFault('padron-fault-no-existe.xml'));
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl }));
    expect(error.kind).toBe('not_found');
    expect(error.message).not.toContain('20301112224');
    expect(redactNumbers('DNI 30.111.222 y CUIT 20-30111222-4')).toBe('DNI *** y CUIT ***');
  });

  it('HTTP 500 sin XML = ARCA caído', async () => {
    const { fetchImpl } = fakeFetch(() => ({ status: 503, body: '<html>Service Unavailable</html' }));
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl }));
    expect(error.kind).toBe('unavailable');
  });

  it('timeout del fetch → timeout', async () => {
    const { fetchImpl } = fakeFetch(() => timeoutError());
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl }));
    expect(error.kind).toBe('timeout');
  });

  it('corta de verdad a los timeoutMs', async () => {
    const fetchImpl: any = (_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    const started = Date.now();
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl, timeoutMs: 50 }));
    expect(error.kind).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('error de red → unavailable', async () => {
    const { fetchImpl } = fakeFetch(() => new TypeError('fetch failed'));
    const error = await soapError(postSoap('https://arca.test', '<x/>', { fetchImpl }));
    expect(error.kind).toBe('unavailable');
  });
});

describe('ArcaPadronA13Client', () => {
  it('lista los CUIT/CUIL de un DNI y escapa lo que manda', async () => {
    const { fetchImpl, calls } = fakeFetch(() => soapOk('padron-list-two.xml'));
    const client = new ArcaPadronA13Client({ fetchImpl });
    const ids = await client.getIdPersonaListByDocumento(
      { ...TICKET, token: 'a<b&c' },
      '20000000001',
      '30111222',
    );
    expect(ids).toEqual(['27301112225', '20301112224']);
    expect(calls[0].soapMethod).toBe('getIdPersonaListByDocumento');
    expect(calls[0].body).toContain('<token>a&lt;b&amp;c</token>');
    expect(calls[0].body).toContain('<documento>30111222</documento>');
    expect(calls[0].body).toContain('<cuitRepresentada>20000000001</cuitRepresentada>');
  });

  it('sin resultados devuelve una lista vacía', async () => {
    const { fetchImpl } = fakeFetch(() => soapOk('padron-list-empty.xml'));
    const ids = await new ArcaPadronA13Client({ fetchImpl }).getIdPersonaListByDocumento(
      TICKET,
      '20000000001',
      '30111222',
    );
    expect(ids).toEqual([]);
  });

  it('getPersona devuelve sólo los campos que se usan (sin domicilio ni actividad)', async () => {
    const { fetchImpl } = fakeFetch(() => soapOk('padron-persona-ok.xml'));
    const persona = await new ArcaPadronA13Client({ fetchImpl }).getPersona(
      TICKET,
      '20000000001',
      '20301112224',
    );
    expect(persona).toEqual({
      idPersona: '20301112224',
      nombre: 'JUAN CARLOS',
      apellido: 'PEREZ GOMEZ',
      numeroDocumento: '30111222',
      fechaNacimiento: '1985-03-15T12:00:00-03:00',
      fechaFallecimiento: undefined,
    });
    expect(JSON.stringify(persona)).not.toContain('CALLE');
  });

  it('escapeXml', () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;');
  });
});
