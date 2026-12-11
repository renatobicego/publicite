import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import {
  ARCA_CERT_EXPIRY_WARNING_MS,
  ARCA_SERVICE_PADRON_A13,
  ArcaCredentials,
  getArcaCuitRepresentada,
  loadArcaCredentials,
} from 'src/contexts/module_shared/arca/arca.config';
import {
  ArcaError,
  ArcaErrorKind,
  arcaErrorLogLabel,
  arcaErrorReason,
} from 'src/contexts/module_shared/arca/arca.errors';
import { ArcaPadronA13Client, ArcaPersona } from 'src/contexts/module_shared/arca/arca.padron-a13';
import { FetchLike } from 'src/contexts/module_shared/arca/arca.soap';
import {
  ArcaTicketCipher,
  ArcaTicketPersistence,
  ArcaTicketStore,
  ArcaTicketStoreOptions,
} from 'src/contexts/module_shared/arca/arca.ticket.store';
import {
  ArcaTicket,
  certificateNotAfter,
  requestWsaaTicket,
} from 'src/contexts/module_shared/arca/arca.wsaa';
import { IdentityVerifierInterface } from '../../domain/identity.verifier.interface';
import {
  IdentityCheckResult,
  PersonIdentityInput,
} from '../../domain/identity.verification.types';
import { evaluateArcaPersonas } from '../../application/functions/compareArcaIdentity';

/** Como mucho, cuántos CUIT/CUIL de un mismo DNI se consultan. */
export const ARCA_MAX_PERSONAS = 5;

export interface ArcaIdentityVerifierOptions {
  fetchImpl?: FetchLike;
  /** Para los tests: credenciales y CUIT sin leer env vars ni archivos. */
  credentials?: () => ArcaCredentials;
  cuit?: () => string | undefined;
  storeOptions?: ArcaTicketStoreOptions;
}

interface ArcaSetup {
  store: ArcaTicketStore;
  padron: ArcaPadronA13Client;
  cuit: string;
  ticketId: string;
}

/**
 * Verifica a quien se registra contra el padrón A13 de ARCA:
 * `getIdPersonaListByDocumento` con su DNI y `getPersona` de cada CUIT/CUIL
 * asociado. Sólo consulta el DNI que declaró esa persona.
 *
 * Nunca lanza ni devuelve datos de ARCA: sólo `coincide`, `no_coincide` o
 * `sin_verificar` con un motivo. No loguea DNI, nombres, token ni sign.
 */
export class ArcaIdentityVerifier implements IdentityVerifierInterface {
  readonly provider = 'arca' as const;
  readonly method = 'padronA13' as const;
  readonly blocksWhenUnverified = false;

  private setupCache: ArcaSetup | null = null;
  private expiryWarned = false;

  constructor(
    private readonly logger: MyLoggerService,
    private readonly persistence: ArcaTicketPersistence,
    private readonly options: ArcaIdentityVerifierOptions = {},
  ) {}

  /** Arma el cliente la primera vez (si falla, se reintenta en la próxima). */
  private setup(): ArcaSetup {
    if (this.setupCache) return this.setupCache;

    const cuit = (this.options.cuit ?? getArcaCuitRepresentada)();
    if (!cuit) {
      throw new ArcaError('not_configured', 'Falta ARCA_CUIT_REPRESENTADA (11 dígitos)');
    }
    let credentials: ArcaCredentials;
    try {
      credentials = (this.options.credentials ?? loadArcaCredentials)();
    } catch (error: any) {
      // El mensaje nombra la variable o el archivo, nunca el contenido.
      throw new ArcaError('not_configured', String(error?.message ?? 'credenciales inválidas'));
    }
    this.checkExpiry(credentials.certPem);

    const soapOptions = { fetchImpl: this.options.fetchImpl };
    const store = new ArcaTicketStore(
      this.persistence,
      new ArcaTicketCipher(credentials.keyPem),
      () => requestWsaaTicket(ARCA_SERVICE_PADRON_A13, credentials, soapOptions),
      this.options.storeOptions,
    );
    this.setupCache = {
      store,
      padron: new ArcaPadronA13Client(soapOptions),
      cuit,
      ticketId: `${cuit}:${ARCA_SERVICE_PADRON_A13}`,
    };
    return this.setupCache;
  }

  private checkExpiry(certPem: string): void {
    const notAfter = certificateNotAfter(certPem);
    if (!notAfter) return;
    const left = notAfter.getTime() - Date.now();
    if (left <= 0) {
      throw new ArcaError('certificate', `El certificado de ARCA venció el ${notAfter.toISOString().slice(0, 10)}`);
    }
    if (left < ARCA_CERT_EXPIRY_WARNING_MS && !this.expiryWarned) {
      this.expiryWarned = true;
      this.logger.warn(`El certificado de ARCA vence el ${notAfter.toISOString().slice(0, 10)}: renovarlo`);
    }
  }

  /** Corre la llamada con el ticket; si el padrón lo rechaza, pide otro y reintenta una vez. */
  private async withTicket<T>(setup: ArcaSetup, call: (ticket: ArcaTicket) => Promise<T>): Promise<T> {
    const ticket = await setup.store.getTicket(setup.ticketId);
    try {
      return await call(ticket);
    } catch (error) {
      if (error instanceof ArcaError && error.kind === 'invalid_token') {
        return call(await setup.store.renew(setup.ticketId, ticket));
      }
      throw error;
    }
  }

  async verifyPerson(input: PersonIdentityInput): Promise<IdentityCheckResult> {
    const started = Date.now();
    let result: IdentityCheckResult;

    try {
      result = await this.check(input);
    } catch (error: any) {
      const kind: ArcaErrorKind = error instanceof ArcaError ? error.kind : 'fault';
      result = { status: 'sin_verificar', outcomeCode: arcaErrorReason(kind) };
      if (kind !== 'not_found') {
        const detail = error instanceof ArcaError ? error.message : String(error?.name ?? 'Error');
        this.logger.error(`ARCA: ${arcaErrorLogLabel(kind)} — ${detail}`);
      }
    }

    this.logger.log(
      `Verificación ARCA: ${result.status} (${result.outcomeCode}) en ${Date.now() - started} ms, cuenta ${input.reference}`,
    );
    return result;
  }

  private async check(input: PersonIdentityInput): Promise<IdentityCheckResult> {
    const setup = this.setup();

    const ids = await this.withTicket(setup, (ticket) =>
      setup.padron.getIdPersonaListByDocumento(ticket, setup.cuit, input.dni),
    );
    if (ids.length === 0) {
      return { status: 'sin_verificar', outcomeCode: 'dni_no_encontrado' };
    }

    const settled = await Promise.allSettled(
      ids.slice(0, ARCA_MAX_PERSONAS).map((id) =>
        this.withTicket(setup, (ticket) => setup.padron.getPersona(ticket, setup.cuit, id)),
      ),
    );

    const personas: ArcaPersona[] = [];
    const failures: unknown[] = [];
    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        if (outcome.value) personas.push(outcome.value);
      } else if (!(outcome.reason instanceof ArcaError && outcome.reason.kind === 'not_found')) {
        failures.push(outcome.reason);
      }
    }

    // Si no se pudo leer ninguna persona, el error explica por qué.
    if (personas.length === 0 && failures.length > 0) throw failures[0];
    if (failures.length > 0) {
      const kinds = failures.map((f) => (f instanceof ArcaError ? f.kind : 'fault')).join(', ');
      this.logger.warn(`ARCA: fallaron ${failures.length} de ${settled.length} consultas de getPersona (${kinds})`);
    }

    const incomplete = failures.length > 0 || ids.length > ARCA_MAX_PERSONAS;
    return evaluateArcaPersonas(
      {
        dni: input.dni,
        name: input.name,
        lastName: input.lastName,
        birthDate: input.birthDate,
      },
      personas,
      { incomplete },
    );
  }
}
