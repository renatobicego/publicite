import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'crypto';

import {
  ARCA_TICKET_IN_USE_COOLDOWN_MS,
  ARCA_TICKET_RENEW_MARGIN_MS,
} from './arca.config';
import { ArcaError } from './arca.errors';
import { ArcaTicket } from './arca.wsaa';

/** Lo guardado para un certificado + servicio. Token y sign van cifrados. */
export interface StoredArcaTicket {
  tokenEnc?: string;
  signEnc?: string;
  expiresAt?: Date;
  lockedUntil?: Date;
  lockHolder?: string;
  blockedUntil?: Date;
}

/**
 * Dónde se comparte el ticket entre instancias del server. En producción es
 * Mongo (`MongoArcaTicketPersistence`); en los tests, uno en memoria.
 */
export interface ArcaTicketPersistence {
  read(id: string): Promise<StoredArcaTicket | null>;
  /** Toma el lock si está libre o vencido. `true` si lo consiguió. */
  tryLock(id: string, holder: string, until: Date): Promise<boolean>;
  /** Guarda el ticket y suelta el lock. */
  saveTicket(id: string, holder: string, data: StoredArcaTicket): Promise<void>;
  release(id: string, holder: string): Promise<void>;
  /** No pedir tickets nuevos hasta `until` (y suelta el lock). */
  block(id: string, holder: string, until: Date): Promise<void>;
  /** Borra el ticket guardado si sigue siendo ése (el padrón lo rechazó). */
  discard(id: string, tokenEnc: string): Promise<void>;
}

/**
 * Cifra token y sign con AES-256-GCM. La clave sale de la clave privada del
 * certificado: quien lee la base sin la privada no puede usarlos, y quien tiene
 * la privada podría pedir tickets igual.
 */
export class ArcaTicketCipher {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = createHash('sha256').update(`arca-ticket:${secret}`).digest();
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
  }

  /** `null` si no se puede descifrar (por ejemplo, cambió el certificado). */
  decrypt(value: string | undefined): string | null {
    if (!value) return null;
    try {
      const [iv, tag, data] = value.split('.').map((p) => Buffer.from(p, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
}

export interface ArcaTicketStoreOptions {
  /** Cuánto dura el lock mientras se pide un ticket a WSAA. */
  lockMs?: number;
  /** Cuánto espera una instancia el ticket que está pidiendo otra. */
  waitMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Cache del ticket de WSAA, en tres niveles:
 * 1. memoria del proceso;
 * 2. la base (`persistence`), compartida entre instancias y arranques en frío;
 * 3. WSAA, sólo si no hay ticket con más de 5 minutos de vida.
 *
 * ARCA rechaza pedir un ticket mientras hay otro vigente
 * (`coe.alreadyAuthenticated`), así que el pedido va con lock: dentro del
 * proceso hay una sola promesa en vuelo y entre instancias un lock en la base.
 * La que no tiene el lock espera el ticket que guarda la otra.
 */
export class ArcaTicketStore {
  private readonly memory = new Map<string, ArcaTicket>();
  private readonly inflight = new Map<string, Promise<ArcaTicket>>();
  private readonly lockMs: number;
  private readonly waitMs: number;
  private readonly pollMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly persistence: ArcaTicketPersistence,
    private readonly cipher: ArcaTicketCipher,
    private readonly requestTicket: () => Promise<ArcaTicket>,
    options: ArcaTicketStoreOptions = {},
  ) {
    this.lockMs = options.lockMs ?? 30_000;
    this.waitMs = options.waitMs ?? 12_000;
    this.pollMs = options.pollMs ?? 500;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private isFresh(ticket: ArcaTicket | null | undefined): ticket is ArcaTicket {
    return !!ticket && ticket.expiresAt.getTime() - ARCA_TICKET_RENEW_MARGIN_MS > this.now();
  }

  /** Ticket vigente para `id` (CUIT + servicio). Lanza `ArcaError` si no hay. */
  async getTicket(id: string): Promise<ArcaTicket> {
    const cached = this.memory.get(id);
    if (this.isFresh(cached)) return cached;

    const pending = this.inflight.get(id);
    if (pending) return pending;

    const promise = this.load(id).finally(() => this.inflight.delete(id));
    this.inflight.set(id, promise);
    return promise;
  }

  /**
   * El padrón rechazó `rejected` (malformado o vencido antes de tiempo): pide
   * otro a WSAA y lo devuelve. El rechazado NO se borra de la base: si WSAA no da
   * otro (por ejemplo, `alreadyAuthenticated` porque para ARCA sigue vigente),
   * las demás consultas siguen usándolo en vez de quedarse sin ticket.
   */
  async renew(id: string, rejected: ArcaTicket): Promise<ArcaTicket> {
    const cached = this.memory.get(id);
    if (cached?.token === rejected.token) this.memory.delete(id);
    const pending = this.inflight.get(id);
    if (pending) return pending;
    const promise = this.load(id, rejected.token).finally(() => this.inflight.delete(id));
    this.inflight.set(id, promise);
    return promise;
  }

  private fromStored(stored: StoredArcaTicket | null): ArcaTicket | null {
    if (!stored?.expiresAt) return null;
    const token = this.cipher.decrypt(stored.tokenEnc);
    const sign = this.cipher.decrypt(stored.signEnc);
    if (!token || !sign) return null;
    return { token, sign, expiresAt: new Date(stored.expiresAt) };
  }

  /** `rejectedToken`: un ticket guardado con ese token no sirve (lo rechazó el padrón). */
  private async load(id: string, rejectedToken?: string): Promise<ArcaTicket> {
    const stored = await this.persistence.read(id);
    const shared = this.fromStored(stored);
    if (this.isFresh(shared) && shared.token !== rejectedToken) {
      this.memory.set(id, shared);
      return shared;
    }

    if (stored?.blockedUntil && new Date(stored.blockedUntil).getTime() > this.now()) {
      throw new ArcaError(
        'ticket_in_use',
        'ARCA ya dio un ticket vigente a otro lado; se reintenta más tarde',
      );
    }

    const holder = randomUUID();
    const locked = await this.persistence.tryLock(
      id,
      holder,
      new Date(this.now() + this.lockMs),
    );
    if (!locked) return this.waitForOther(id);

    try {
      const ticket = await this.requestTicket();
      await this.persistence.saveTicket(id, holder, {
        tokenEnc: this.cipher.encrypt(ticket.token),
        signEnc: this.cipher.encrypt(ticket.sign),
        expiresAt: ticket.expiresAt,
      });
      this.memory.set(id, ticket);
      return ticket;
    } catch (error) {
      if (error instanceof ArcaError && error.kind === 'ticket_in_use') {
        await this.persistence
          .block(id, holder, new Date(this.now() + ARCA_TICKET_IN_USE_COOLDOWN_MS))
          .catch(() => undefined);
      } else {
        await this.persistence.release(id, holder).catch(() => undefined);
      }
      throw error;
    }
  }

  /** Otra instancia tiene el lock: espera a que guarde el ticket. */
  private async waitForOther(id: string): Promise<ArcaTicket> {
    const deadline = this.now() + this.waitMs;
    while (this.now() < deadline) {
      await this.sleep(this.pollMs);
      const stored = await this.persistence.read(id);
      const ticket = this.fromStored(stored);
      if (this.isFresh(ticket)) {
        this.memory.set(id, ticket);
        return ticket;
      }
      const lockActive =
        !!stored?.lockedUntil && new Date(stored.lockedUntil).getTime() > this.now();
      if (!lockActive) break;
    }
    throw new ArcaError('unavailable', 'Otra instancia estaba pidiendo el ticket de ARCA y no lo guardó a tiempo');
  }
}

/**
 * Carga un ticket que WSAA ya dio en otro lado (por ejemplo, el `ticket.json` del
 * script de Python), así no hay que esperar a que venza: mientras esté vigente,
 * ARCA no da otro para el mismo certificado. Pisa lo guardado y levanta el
 * enfriamiento de `alreadyAuthenticated`.
 */
export async function importArcaTicket(
  persistence: ArcaTicketPersistence,
  cipher: ArcaTicketCipher,
  id: string,
  ticket: ArcaTicket,
  now: number = Date.now(),
): Promise<void> {
  if (!ticket.token || !ticket.sign) {
    throw new Error('El ticket no tiene token o sign.');
  }
  const expiresAt = ticket.expiresAt instanceof Date ? ticket.expiresAt.getTime() : NaN;
  if (Number.isNaN(expiresAt)) {
    throw new Error('El ticket no tiene una fecha de vencimiento válida.');
  }
  if (expiresAt - ARCA_TICKET_RENEW_MARGIN_MS <= now) {
    throw new Error('El ticket ya venció o vence en menos de 5 minutos.');
  }
  await persistence.saveTicket(id, `import:${randomUUID()}`, {
    tokenEnc: cipher.encrypt(ticket.token),
    signEnc: cipher.encrypt(ticket.sign),
    expiresAt: ticket.expiresAt,
  });
}

/** Implementación en memoria (tests y script de prueba sin base). */
export class InMemoryArcaTicketPersistence implements ArcaTicketPersistence {
  private readonly docs = new Map<string, StoredArcaTicket>();

  constructor(private readonly now: () => number = Date.now) {}

  async read(id: string): Promise<StoredArcaTicket | null> {
    const doc = this.docs.get(id);
    return doc ? { ...doc } : null;
  }

  async tryLock(id: string, holder: string, until: Date): Promise<boolean> {
    const doc = this.docs.get(id) ?? {};
    if (doc.lockedUntil && doc.lockedUntil.getTime() > this.now()) return false;
    this.docs.set(id, { ...doc, lockedUntil: until, lockHolder: holder });
    return true;
  }

  async saveTicket(id: string, holder: string, data: StoredArcaTicket): Promise<void> {
    const doc = this.docs.get(id) ?? {};
    const mine = doc.lockHolder === holder;
    this.docs.set(id, {
      ...doc,
      ...data,
      ...(mine && { lockedUntil: undefined, lockHolder: undefined }),
      blockedUntil: undefined,
    });
  }

  async release(id: string, holder: string): Promise<void> {
    const doc = this.docs.get(id);
    if (doc?.lockHolder === holder) {
      this.docs.set(id, { ...doc, lockedUntil: undefined, lockHolder: undefined });
    }
  }

  async block(id: string, holder: string, until: Date): Promise<void> {
    const doc = this.docs.get(id) ?? {};
    const mine = doc.lockHolder === holder;
    this.docs.set(id, {
      ...doc,
      blockedUntil: until,
      ...(mine && { lockedUntil: undefined, lockHolder: undefined }),
    });
  }

  async discard(id: string, tokenEnc: string): Promise<void> {
    const doc = this.docs.get(id);
    if (doc?.tokenEnc === tokenEnc) {
      this.docs.set(id, { ...doc, tokenEnc: undefined, signEnc: undefined, expiresAt: undefined });
    }
  }
}
