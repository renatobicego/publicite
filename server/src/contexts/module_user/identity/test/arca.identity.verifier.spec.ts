import { InMemoryArcaTicketPersistence } from 'src/contexts/module_shared/arca/arca.ticket.store';
import {
  FAKE_SIGN,
  FAKE_TOKEN,
  FakeCall,
  FakeResponse,
  fakeFetch,
  loginOk,
  soapFault,
  soapOk,
  testCredentials,
  timeoutError,
} from 'src/contexts/module_shared/arca/test/arca.fake';
import { ArcaIdentityVerifier } from '../infraestructure/adapters/arca.identity.verifier';
import { PersonIdentityInput } from '../domain/identity.verification.types';

/*
El verificador de ARCA de punta a punta (WSAA + padrón A13) con respuestas SOAP
grabadas y un fetch falso: ningún test sale a la red.
*/

const CUIT = '20000000001';
// Datos ficticios, iguales a los de las respuestas grabadas.
const input: PersonIdentityInput = {
  dni: '30111222',
  name: 'Juan',
  lastName: 'Pérez',
  gender: 'M',
  birthDate: '1985-03-15',
  reference: 'user_prueba',
};
const PERSONAL_DATA = ['30111222', '20301112224', 'JUAN', 'Juan', 'PEREZ', 'Pérez', 'GOMEZ'];

type Handler = (call: FakeCall) => FakeResponse | Error;

function setup(handlers: {
  login?: Handler;
  list?: Handler;
  persona?: Handler;
}) {
  const logs: string[] = [];
  const logger: any = {
    log: (m: string) => logs.push(m),
    warn: (m: string) => logs.push(m),
    error: (m: string) => logs.push(m),
  };
  const { fetchImpl, calls } = fakeFetch((call) => {
    switch (call.soapMethod) {
      case 'loginCms':
        return (handlers.login ?? (() => loginOk()))(call);
      case 'getIdPersonaListByDocumento':
        return (handlers.list ?? (() => soapOk('padron-list-ok.xml')))(call);
      case 'getPersona':
        return (handlers.persona ?? (() => soapOk('padron-persona-ok.xml')))(call);
      default:
        return new Error('llamada inesperada');
    }
  });
  const verifier = new ArcaIdentityVerifier(logger, new InMemoryArcaTicketPersistence(), {
    fetchImpl,
    credentials: testCredentials,
    cuit: () => CUIT,
  });
  return { verifier, calls, logs };
}

function expectNoPersonalDataInLogs(logs: string[]) {
  const all = logs.join('\n');
  for (const value of [...PERSONAL_DATA, FAKE_TOKEN, FAKE_SIGN]) {
    expect(all).not.toContain(value);
  }
}

describe('ArcaIdentityVerifier', () => {
  it('éxito: coincide, y consulta sólo el DNI declarado', async () => {
    const { verifier, calls, logs } = setup({});
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'coincide',
      outcomeCode: 'coincide',
    });
    expect(calls.map((c) => c.soapMethod)).toEqual([
      'loginCms',
      'getIdPersonaListByDocumento',
      'getPersona',
    ]);
    expect(calls[1].body).toContain('<documento>30111222</documento>');
    expect(calls[1].body).toContain(`<cuitRepresentada>${CUIT}</cuitRepresentada>`);
    expect(calls[2].body).toContain('<idPersona>20301112224</idPersona>');
    expectNoPersonalDataInLogs(logs);
  });

  it('reusa el ticket entre registros', async () => {
    const { verifier, calls } = setup({});
    await verifier.verifyPerson(input);
    await verifier.verifyPerson(input);
    expect(calls.filter((c) => c.soapMethod === 'loginCms')).toHaveLength(1);
  });

  it('datos distintos: no_coincide', async () => {
    const { verifier, logs } = setup({});
    await expect(verifier.verifyPerson({ ...input, lastName: 'Rodríguez' })).resolves.toEqual({
      status: 'no_coincide',
      outcomeCode: 'apellido_distinto',
    });
    expectNoPersonalDataInLogs(logs);
    expect(logs.join('\n')).not.toContain('Rodr');
  });

  it('persona fallecida: no_coincide', async () => {
    const { verifier } = setup({ persona: () => soapOk('padron-persona-fallecida.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({
      status: 'no_coincide',
      outcomeCode: 'fallecida',
    });
  });

  it('varios CUIT/CUIL: consulta todos y alcanza con uno', async () => {
    const { verifier, calls } = setup({
      list: () => soapOk('padron-list-two.xml'),
      persona: (call) =>
        call.body.includes('27301112225')
          ? soapOk('padron-persona-otra.xml')
          : soapOk('padron-persona-ok.xml'),
    });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({ status: 'coincide' });
    expect(calls.filter((c) => c.soapMethod === 'getPersona')).toHaveLength(2);
  });

  it('DNI sin resultados: sin_verificar (dni_no_encontrado)', async () => {
    const { verifier, calls, logs } = setup({ list: () => soapOk('padron-list-empty.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'sin_verificar',
      outcomeCode: 'dni_no_encontrado',
    });
    expect(calls.some((c) => c.soapMethod === 'getPersona')).toBe(false);
    expect(logs.join('\n')).toContain('dni_no_encontrado');
    expectNoPersonalDataInLogs(logs);
  });

  it('Fault "no existe": sin_verificar (dni_no_encontrado)', async () => {
    const { verifier, logs } = setup({ list: () => soapFault('padron-fault-no-existe.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({
      status: 'sin_verificar',
      outcomeCode: 'dni_no_encontrado',
    });
    expectNoPersonalDataInLogs(logs);
  });

  it('Fault de token: descarta el ticket, pide otro y reintenta una vez', async () => {
    let listCalls = 0;
    let logins = 0;
    const { verifier, calls } = setup({
      login: () => {
        logins++;
        return loginOk(12 * 60 * 60 * 1000, `token-${logins}`, `sign-${logins}`);
      },
      list: () => (++listCalls === 1 ? soapFault('padron-fault-token-malformado.xml') : soapOk('padron-list-ok.xml')),
    });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({ status: 'coincide' });
    expect(logins).toBe(2);
    const lists = calls.filter((c) => c.soapMethod === 'getIdPersonaListByDocumento');
    expect(lists[0].body).toContain('<token>token-1</token>');
    expect(lists[1].body).toContain('<token>token-2</token>');
  });

  it('Fault de token que se repite: sin_verificar (arca_token_invalido)', async () => {
    const { verifier, logs } = setup({ list: () => soapFault('padron-fault-token-malformado.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'sin_verificar',
      outcomeCode: 'arca_token_invalido',
    });
    expectNoPersonalDataInLogs(logs);
  });

  it('Fault de no autorizado: sin_verificar y el log lo distingue', async () => {
    const { verifier, logs } = setup({ list: () => soapFault('padron-fault-not-authorized.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'sin_verificar',
      outcomeCode: 'arca_no_autorizado',
    });
    expect(logs.join('\n')).toContain('no autorizado');
    expectNoPersonalDataInLogs(logs);
  });

  it('certificado vencido según WSAA: sin_verificar (arca_certificado)', async () => {
    const { verifier, logs } = setup({ login: () => soapFault('wsaa-fault-cert-expired.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({
      status: 'sin_verificar',
      outcomeCode: 'arca_certificado',
    });
    expect(logs.join('\n')).toContain('certificado');
  });

  it('ticket en uso en otro lado: sin_verificar (arca_ticket_en_uso)', async () => {
    const { verifier } = setup({ login: () => soapFault('wsaa-fault-already-authenticated.xml') });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({
      status: 'sin_verificar',
      outcomeCode: 'arca_ticket_en_uso',
    });
  });

  it('timeout: sin_verificar (arca_no_responde) y el log dice que ARCA está caído', async () => {
    const { verifier, logs } = setup({ list: () => timeoutError() });
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'sin_verificar',
      outcomeCode: 'arca_no_responde',
    });
    expect(logs.join('\n')).toContain('ARCA caído');
    expectNoPersonalDataInLogs(logs);
  });

  it('si falla una de varias personas y la otra no coincide: sin_verificar', async () => {
    const { verifier } = setup({
      list: () => soapOk('padron-list-two.xml'),
      persona: (call) =>
        call.body.includes('27301112225') ? soapOk('padron-persona-otra.xml') : timeoutError(),
    });
    await expect(verifier.verifyPerson(input)).resolves.toMatchObject({
      status: 'sin_verificar',
      outcomeCode: 'arca_error',
    });
  });

  it('sin configurar: sin_verificar sin llamar a ARCA', async () => {
    const logs: string[] = [];
    const logger: any = { log: (m: string) => logs.push(m), warn: jest.fn(), error: (m: string) => logs.push(m) };
    const { fetchImpl, calls } = fakeFetch(() => new Error('no debería llamar'));
    const verifier = new ArcaIdentityVerifier(logger, new InMemoryArcaTicketPersistence(), {
      fetchImpl,
      credentials: testCredentials,
      cuit: () => undefined,
    });
    await expect(verifier.verifyPerson(input)).resolves.toEqual({
      status: 'sin_verificar',
      outcomeCode: 'arca_sin_configurar',
    });
    expect(calls).toHaveLength(0);
  });
});
