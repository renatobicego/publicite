import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { ArcaError } from '../arca.errors';
import { MongoArcaTicketPersistence } from '../arca.ticket.mongo';
import {
  ArcaTicketCipher,
  ArcaTicketPersistence,
  ArcaTicketStore,
  InMemoryArcaTicketPersistence,
  importArcaTicket,
} from '../arca.ticket.store';
import { ArcaTicket } from '../arca.wsaa';

const ID = '20000000001:ws_sr_padron_a13';
const HOUR = 60 * 60 * 1000;
const cipher = new ArcaTicketCipher('clave-privada-de-prueba');
const noSleep = () => new Promise<void>((r) => setImmediate(r));

function ticket(n: number, expiresInMs = 12 * HOUR): ArcaTicket {
  return { token: `token-${n}`, sign: `sign-${n}`, expiresAt: new Date(Date.now() + expiresInMs) };
}

/** WSAA falso: cuenta los pedidos y tarda un poco, como el de verdad. */
function fakeWsaa(make: (n: number) => ArcaTicket | Error = (n) => ticket(n)) {
  let count = 0;
  const request = jest.fn(async () => {
    count++;
    await new Promise((r) => setTimeout(r, 20));
    const result = make(count);
    if (result instanceof Error) throw result;
    return result;
  });
  return { request, count: () => count };
}

describe('ArcaTicketCipher', () => {
  it('cifra y descifra; con otra clave no descifra', () => {
    const enc = cipher.encrypt('token-secreto');
    expect(enc).not.toContain('token-secreto');
    expect(cipher.decrypt(enc)).toBe('token-secreto');
    expect(new ArcaTicketCipher('otra').decrypt(enc)).toBeNull();
    expect(cipher.decrypt('basura')).toBeNull();
  });
});

function storeSuite(name: string, makePersistence: () => Promise<ArcaTicketPersistence>) {
  describe(`ArcaTicketStore (${name})`, () => {
    let persistence: ArcaTicketPersistence;

    beforeEach(async () => {
      persistence = await makePersistence();
    });

    it('reusa el ticket vigente sin volver a pedirlo', async () => {
      const wsaa = fakeWsaa();
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      const first = await store.getTicket(ID);
      const second = await store.getTicket(ID);
      expect(second).toEqual(first);
      expect(wsaa.count()).toBe(1);
    });

    it('lo guarda cifrado en la base', async () => {
      const store = new ArcaTicketStore(persistence, cipher, fakeWsaa().request);
      await store.getTicket(ID);
      const stored = await persistence.read(ID);
      expect(stored?.tokenEnc).toBeDefined();
      expect(JSON.stringify(stored)).not.toContain('token-1');
      expect(JSON.stringify(stored)).not.toContain('sign-1');
    });

    it('renueva cuando le quedan menos de 5 minutos', async () => {
      const wsaa = fakeWsaa((n) => (n === 1 ? ticket(1, 4 * 60 * 1000) : ticket(n)));
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      await store.getTicket(ID);
      const renewed = await store.getTicket(ID);
      expect(renewed.token).toBe('token-2');
      expect(wsaa.count()).toBe(2);
    });

    it('10 pedidos simultáneos en un proceso → un solo loginCms', async () => {
      const wsaa = fakeWsaa();
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      const tickets = await Promise.all(Array.from({ length: 10 }, () => store.getTicket(ID)));
      expect(new Set(tickets.map((t) => t.token)).size).toBe(1);
      expect(wsaa.count()).toBe(1);
    });

    it('dos instancias a la vez → un solo loginCms; la otra espera el ticket guardado', async () => {
      const wsaa = fakeWsaa();
      const a = new ArcaTicketStore(persistence, cipher, wsaa.request, { sleep: noSleep });
      const b = new ArcaTicketStore(persistence, cipher, wsaa.request, { sleep: noSleep });
      const [ta, tb] = await Promise.all([a.getTicket(ID), b.getTicket(ID)]);
      expect(ta.token).toBe(tb.token);
      expect(wsaa.count()).toBe(1);
    });

    it('una instancia nueva (arranque en frío) usa el ticket de la base', async () => {
      const wsaa = fakeWsaa();
      await new ArcaTicketStore(persistence, cipher, wsaa.request).getTicket(ID);
      const cold = new ArcaTicketStore(persistence, cipher, wsaa.request);
      expect((await cold.getTicket(ID)).token).toBe('token-1');
      expect(wsaa.count()).toBe(1);
    });

    it('alreadyAuthenticated: no vuelve a pedir durante el enfriamiento', async () => {
      const wsaa = fakeWsaa(() => new ArcaError('ticket_in_use', 'ya hay uno'));
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      await expect(store.getTicket(ID)).rejects.toMatchObject({ kind: 'ticket_in_use' });
      await expect(store.getTicket(ID)).rejects.toMatchObject({ kind: 'ticket_in_use' });
      expect(wsaa.count()).toBe(1);
      expect((await persistence.read(ID))?.lockedUntil ?? null).toBeNull();
    });

    it('si WSAA falla, suelta el lock y el próximo pedido reintenta', async () => {
      const wsaa = fakeWsaa((n) => (n === 1 ? new ArcaError('unavailable', 'caído') : ticket(n)));
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      await expect(store.getTicket(ID)).rejects.toMatchObject({ kind: 'unavailable' });
      expect((await store.getTicket(ID)).token).toBe('token-2');
    });

    it('renew pide otro ticket cuando el padrón rechaza el guardado', async () => {
      const wsaa = fakeWsaa();
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      const first = await store.getTicket(ID);
      expect((await store.renew(ID, first)).token).toBe('token-2');
      expect((await store.getTicket(ID)).token).toBe('token-2');
    });

    it('si WSAA no da otro, renew falla pero no borra el ticket guardado', async () => {
      const wsaa = fakeWsaa((n) =>
        n === 1 ? ticket(1) : new ArcaError('ticket_in_use', 'coe.alreadyAuthenticated'),
      );
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      const first = await store.getTicket(ID);
      await expect(store.renew(ID, first)).rejects.toMatchObject({ kind: 'ticket_in_use' });
      // Las demás consultas (y otras instancias) siguen con el que había.
      expect((await store.getTicket(ID)).token).toBe('token-1');
      const other = new ArcaTicketStore(persistence, cipher, wsaa.request);
      expect((await other.getTicket(ID)).token).toBe('token-1');
      expect(wsaa.count()).toBe(2);
    });

    it('un ticket cifrado con otra clave (cambió el certificado) se ignora', async () => {
      await new ArcaTicketStore(persistence, new ArcaTicketCipher('cert-viejo'), fakeWsaa().request).getTicket(ID);
      const wsaa = fakeWsaa((n) => ticket(100 + n));
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request);
      expect((await store.getTicket(ID)).token).toBe('token-101');
    });

    it('usa un ticket importado sin pedir otro, aunque hubiera enfriamiento', async () => {
      const busy = fakeWsaa(() => new ArcaError('ticket_in_use', 'coe.alreadyAuthenticated'));
      await expect(
        new ArcaTicketStore(persistence, cipher, busy.request).getTicket(ID),
      ).rejects.toMatchObject({ kind: 'ticket_in_use' });

      await importArcaTicket(persistence, cipher, ID, ticket(99));
      const stored = await persistence.read(ID);
      expect(JSON.stringify(stored)).not.toContain('token-99');

      const wsaa = fakeWsaa();
      const fresh = new ArcaTicketStore(persistence, cipher, wsaa.request);
      await expect(fresh.getTicket(ID)).resolves.toMatchObject({ token: 'token-99', sign: 'sign-99' });
      expect(wsaa.count()).toBe(0);
    });

    it('no importa un ticket vencido o incompleto', async () => {
      await expect(importArcaTicket(persistence, cipher, ID, ticket(1, -1000))).rejects.toThrow('venció');
      await expect(
        importArcaTicket(persistence, cipher, ID, { ...ticket(1), sign: '' }),
      ).rejects.toThrow('token o sign');
      await expect(
        importArcaTicket(persistence, cipher, ID, { ...ticket(1), expiresAt: new Date('x') }),
      ).rejects.toThrow('vencimiento');
      expect(await persistence.read(ID)).toBeNull();
    });

    it('si la otra instancia no guarda el ticket a tiempo, no se queda esperando', async () => {
      await persistence.tryLock(ID, 'otra-instancia', new Date(Date.now() + 60_000));
      const wsaa = fakeWsaa();
      const store = new ArcaTicketStore(persistence, cipher, wsaa.request, {
        waitMs: 30,
        pollMs: 5,
      });
      await expect(store.getTicket(ID)).rejects.toMatchObject({ kind: 'unavailable' });
      expect(wsaa.count()).toBe(0);
    });
  });
}

storeSuite('memoria', async () => new InMemoryArcaTicketPersistence());

describe('con Mongo', () => {
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  storeSuite('Mongo', async () => {
    await mongoose.connection.collection(MongoArcaTicketPersistence.COLLECTION).deleteMany({});
    return new MongoArcaTicketPersistence(mongoose.connection);
  });

  it('el lock es exclusivo hasta que vence', async () => {
    const persistence = new MongoArcaTicketPersistence(mongoose.connection);
    await mongoose.connection.collection(MongoArcaTicketPersistence.COLLECTION).deleteMany({});
    expect(await persistence.tryLock(ID, 'a', new Date(Date.now() + 60_000))).toBe(true);
    expect(await persistence.tryLock(ID, 'b', new Date(Date.now() + 60_000))).toBe(false);
    await persistence.release(ID, 'b'); // no es suyo: no lo suelta
    expect(await persistence.tryLock(ID, 'c', new Date(Date.now() + 60_000))).toBe(false);
    await persistence.release(ID, 'a');
    expect(await persistence.tryLock(ID, 'c', new Date(Date.now() - 1))).toBe(true);
    // Vencido: lo puede tomar otro.
    expect(await persistence.tryLock(ID, 'd', new Date(Date.now() + 60_000))).toBe(true);
  });
});
