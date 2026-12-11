import {
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  evaluateDiditResponse,
  toRenaperGender,
} from '../application/functions/evaluateDiditResponse';
import { getIdentityProvider } from '../application/identity.config';
import { IdentityVerificationService } from '../application/service/identity.verification.service';
import {
  IdentityAttemptsRepositoryInterface,
  IdentityVerifierInterface,
} from '../domain/identity.verifier.interface';
import { IdentityCheckResult } from '../domain/identity.verification.types';
import { MockIdentityVerifier } from '../infraestructure/adapters/mock.identity.verifier';

const renaper = (outcome_code: string, validation: any = {}, source_data: any = {}) => ({
  request_id: 'req-1',
  status: 'Approved',
  match_type: 'full_match',
  validations: [
    { outcome_code, service_id: 'arg_renaper_data', validation, source_data },
  ],
});

describe('evaluateDiditResponse', () => {
  it('MATCH coincide', () => {
    expect(evaluateDiditResponse(renaper('MATCH'))).toEqual({
      status: 'coincide',
      outcomeCode: 'MATCH',
      requestId: 'req-1',
    });
  });

  it('acepta la respuesta anidada en database_validation', () => {
    const body = { request_id: 'req-2', database_validation: renaper('MATCH') };
    expect(evaluateDiditResponse(body).status).toBe('coincide');
  });

  it('PARTIAL_MATCH con fecha distinta no coincide', () => {
    const r = evaluateDiditResponse(
      renaper('PARTIAL_MATCH', {
        identification_number: 'full_match',
        date_of_birth: 'no_match',
      }),
    );
    expect(r.status).toBe('no_coincide');
  });

  it('PARTIAL_MATCH sólo por el nombre coincide', () => {
    const r = evaluateDiditResponse(
      renaper(
        'PARTIAL_MATCH',
        { identification_number: 'full_match', date_of_birth: 'full_match', full_name: 'no_match' },
        { gender_match: true },
      ),
    );
    expect(r.status).toBe('coincide');
  });

  it.each(['NO_MATCH', 'DOCUMENT_NOT_FOUND', 'MINOR_BLOCKED', 'DECEASED'])(
    '%s no coincide',
    (code) => {
      expect(evaluateDiditResponse(renaper(code)).status).toBe('no_coincide');
    },
  );

  it.each(['INCONCLUSIVE', 'REGISTRY_UNAVAILABLE', 'REGISTRY_ERROR'])(
    '%s queda sin verificar',
    (code) => {
      expect(evaluateDiditResponse(renaper(code)).status).toBe('sin_verificar');
    },
  );

  it('sin validaciones queda sin verificar', () => {
    expect(evaluateDiditResponse(null).status).toBe('sin_verificar');
  });

  it('traduce el sexo a M/F/X', () => {
    expect(toRenaperGender('M')).toBe('M');
    expect(toRenaperGender('O')).toBe('X');
    expect(toRenaperGender(undefined)).toBe('X');
  });
});

describe('getIdentityProvider', () => {
  const keys = [
    'IDENTITY_PROVIDER',
    'IDENTITY_MOCK',
    'NODE_ENV',
    'ARCA_CUIT_REPRESENTADA',
    'ARCA_CERT_BASE64',
    'ARCA_KEY_BASE64',
    'ARCA_CERT_PATH',
    'ARCA_KEY_PATH',
  ];
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    keys.forEach((k) => {
      saved[k] = process.env[k];
      delete process.env[k];
    });
  });
  afterEach(() => {
    keys.forEach((k) => {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    });
  });

  it('sin ARCA cargado sigue con Didit (lo de antes)', () => {
    expect(getIdentityProvider()).toBe('didit');
  });

  it('con CUIT, certificado y clave pasa solo a ARCA', () => {
    process.env.ARCA_CUIT_REPRESENTADA = '20-00000000-1';
    process.env.ARCA_CERT_BASE64 = 'x';
    process.env.ARCA_KEY_BASE64 = 'y';
    expect(getIdentityProvider()).toBe('arca');
  });

  it('IDENTITY_PROVIDER manda', () => {
    process.env.ARCA_CUIT_REPRESENTADA = '20000000001';
    process.env.ARCA_CERT_PATH = 'a';
    process.env.ARCA_KEY_PATH = 'b';
    process.env.IDENTITY_PROVIDER = 'didit';
    expect(getIdentityProvider()).toBe('didit');
  });

  it('el simulado sólo en QA', () => {
    process.env.IDENTITY_MOCK = 'true';
    expect(getIdentityProvider()).toBe('didit');
    process.env.NODE_ENV = 'qa';
    expect(getIdentityProvider()).toBe('mock');
  });
});

/** Verificador falso con el resultado y la regla de bloqueo que se le pidan. */
function fakeVerifier(
  result: IdentityCheckResult,
  provider: 'arca' | 'didit' = 'arca',
): IdentityVerifierInterface & { verifyPerson: jest.Mock } {
  return {
    provider,
    method: provider === 'arca' ? 'padronA13' : 'renaperData',
    blocksWhenUnverified: provider === 'didit',
    verifyPerson: jest.fn().mockResolvedValue(result),
  };
}

class InMemoryAttempts implements IdentityAttemptsRepositoryInterface {
  counts = new Map<string, number>();
  async registerAttempt(clerkId: string): Promise<number> {
    const next = (this.counts.get(clerkId) ?? 0) + 1;
    this.counts.set(clerkId, next);
    return next;
  }
}

describe('IdentityVerificationService', () => {
  const logs: string[] = [];
  const logger: any = {
    log: (m: string) => logs.push(m),
    warn: (m: string) => logs.push(m),
    error: (m: string) => logs.push(m),
  };
  // Datos ficticios.
  const input = {
    dni: '30111222',
    name: 'Juan',
    lastName: 'Pérez',
    gender: 'M',
    birthDate: '1985-03-15',
    clerkId: 'user_1',
  };
  let exists: jest.Mock;
  let attempts: InMemoryAttempts;
  const previous = {
    enabled: process.env.IDENTITY_VERIFICATION_ENABLED,
    max: process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY,
  };

  const build = (verifier: IdentityVerifierInterface) =>
    new IdentityVerificationService(
      verifier,
      { existsVerifiedPersonWithDni: exists } as any,
      attempts,
      logger,
    );

  beforeEach(() => {
    process.env.IDENTITY_VERIFICATION_ENABLED = 'true';
    delete process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY;
    exists = jest.fn().mockResolvedValue(false);
    attempts = new InMemoryAttempts();
    logs.length = 0;
  });

  afterAll(() => {
    process.env.IDENTITY_VERIFICATION_ENABLED = previous.enabled;
    if (previous.max === undefined) delete process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY;
    else process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY = previous.max;
  });

  it('apagada no verifica', async () => {
    process.env.IDENTITY_VERIFICATION_ENABLED = 'false';
    const verifier = fakeVerifier({ status: 'coincide', outcomeCode: 'coincide' });
    await expect(build(verifier).verifyPersonForRegistration(input)).resolves.toBeNull();
    expect(verifier.verifyPerson).not.toHaveBeenCalled();
  });

  it('coincide: devuelve el registro verificado y pasa nombre y apellido', async () => {
    const verifier = fakeVerifier({ status: 'coincide', outcomeCode: 'coincide' });
    const record = await build(verifier).verifyPersonForRegistration(input);
    expect(record).toMatchObject({ provider: 'arca', method: 'padronA13', status: 'coincide' });
    expect(record?.verifiedAt).toBeInstanceOf(Date);
    expect(record?.checkedAt).toBeInstanceOf(Date);
    expect(verifier.verifyPerson).toHaveBeenCalledWith(
      expect.objectContaining({ dni: '30111222', name: 'Juan', lastName: 'Pérez', reference: 'user_1' }),
    );
  });

  it('no_coincide: bloquea con un mensaje que no dice qué falló', async () => {
    const verifier = fakeVerifier({ status: 'no_coincide', outcomeCode: 'fallecida' });
    const error = await build(verifier)
      .verifyPersonForRegistration(input)
      .catch((e) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.message).toContain('Los datos no coinciden');
    expect(error.message).not.toMatch(/fallec/i);
  });

  it('sin_verificar con ARCA: crea la cuenta marcada para revisar', async () => {
    const verifier = fakeVerifier({ status: 'sin_verificar', outcomeCode: 'arca_no_responde' });
    const record = await build(verifier).verifyPersonForRegistration(input);
    expect(record).toMatchObject({ status: 'sin_verificar', reason: 'arca_no_responde' });
    expect(record?.verifiedAt).toBeUndefined();
  });

  it('sin_verificar con Didit: sigue bloqueando (503), como antes', async () => {
    const verifier = fakeVerifier({ status: 'sin_verificar', outcomeCode: 'HTTP_500' }, 'didit');
    await expect(build(verifier).verifyPersonForRegistration(input)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('un DNI ya verificado en otra cuenta se rechaza sin consultar', async () => {
    exists.mockResolvedValue(true);
    const verifier = fakeVerifier({ status: 'coincide', outcomeCode: 'coincide' });
    await expect(build(verifier).verifyPersonForRegistration(input)).rejects.toThrow(
      'Ya hay una cuenta registrada con este DNI.',
    );
    expect(verifier.verifyPerson).not.toHaveBeenCalled();
  });

  it('tope de intentos por cuenta: al sexto, 429 sin consultar', async () => {
    const verifier = fakeVerifier({ status: 'no_coincide', outcomeCode: 'nombre_distinto' });
    const service = build(verifier);
    for (let i = 0; i < 5; i++) {
      await expect(service.verifyPersonForRegistration(input)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    const error = await service.verifyPersonForRegistration(input).catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(verifier.verifyPerson).toHaveBeenCalledTimes(5);
    // Otra cuenta no se ve afectada.
    await expect(
      service.verifyPersonForRegistration({ ...input, clerkId: 'user_2' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('el tope se configura por env', async () => {
    process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY = '1';
    const verifier = fakeVerifier({ status: 'no_coincide', outcomeCode: 'x' });
    const service = build(verifier);
    await expect(service.verifyPersonForRegistration(input)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.verifyPersonForRegistration(input)).rejects.toBeInstanceOf(HttpException);
    expect(verifier.verifyPerson).toHaveBeenCalledTimes(1);
  });

  it('rechaza DNI con puntos, fecha inválida o sin nombre, sin consultar', async () => {
    const verifier = fakeVerifier({ status: 'coincide', outcomeCode: 'coincide' });
    const service = build(verifier);
    for (const bad of [
      { dni: '30.111.222' },
      { birthDate: '' },
      { name: '  ' },
      { lastName: '' },
    ]) {
      await expect(service.verifyPersonForRegistration({ ...input, ...bad })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(verifier.verifyPerson).not.toHaveBeenCalled();
  });

  it('los logs no llevan DNI ni nombres', async () => {
    const service = build(fakeVerifier({ status: 'sin_verificar', outcomeCode: 'dni_no_encontrado' }));
    await service.verifyPersonForRegistration(input);
    const all = logs.join('\n');
    expect(all).toContain('dni_no_encontrado');
    for (const value of ['30111222', 'Juan', 'Pérez']) expect(all).not.toContain(value);
  });

  it('el simulado de QA funciona como ARCA', async () => {
    const service = build(new MockIdentityVerifier());
    await expect(service.verifyPersonForRegistration(input)).resolves.toMatchObject({ status: 'coincide' });
    await expect(
      service.verifyPersonForRegistration({ ...input, dni: '30111200' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.verifyPersonForRegistration({ ...input, dni: '30111299' }),
    ).resolves.toMatchObject({ status: 'sin_verificar', reason: 'arca_no_responde' });
  });
});
