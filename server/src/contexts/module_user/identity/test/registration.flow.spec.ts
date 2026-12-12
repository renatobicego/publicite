import { BadRequestException } from '@nestjs/common';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { inspect } from 'util';

import { UserService } from 'src/contexts/module_user/user/application/service/user.service';
import { UserAdapter } from 'src/contexts/module_user/user/infrastructure/adapters/user.adapter';
import { UserRepository } from 'src/contexts/module_user/user/infrastructure/repository/user.repository';
import { UserRelationModel } from 'src/contexts/module_user/user/infrastructure/schemas/user.relation.schema';
import { UserModel } from 'src/contexts/module_user/user/infrastructure/schemas/user.schema';
import { UserPersonModel } from 'src/contexts/module_user/user/infrastructure/schemas/userPerson.schema';
import { IdentityVerificationService } from '../application/service/identity.verification.service';
import { IdentityCheckResult } from '../domain/identity.verification.types';
import { IdentityVerifierInterface } from '../domain/identity.verifier.interface';
import { MongoIdentityAttemptsRepository } from '../infraestructure/repository/identity.attempts.repository';

/*
El alta de una persona completa en el server: verificación, transacción y lo que
queda guardado. Mongo en memoria (replica set, por las transacciones) y un
verificador falso: no llama a ARCA. Datos ficticios.
*/
describe('Alta de una persona con identidad verificada', () => {
  let mongod: MongoMemoryReplSet;
  let consoleSpy: jest.SpyInstance;
  const logs: string[] = [];
  const write = (...args: unknown[]) => {
    logs.push(args.map((a) => (typeof a === 'string' ? a : inspect(a, { depth: 6 }))).join(' '));
  };
  const logger: any = { log: write, warn: write, error: write };
  const previous = process.env.IDENTITY_VERIFICATION_ENABLED;
  const DNI = '30111222';

  const request = (n: number) =>
    ({
      clerkId: `user_${n}`,
      email: `persona${n}@example.com`,
      username: `persona${n}`,
      name: 'Juan',
      lastName: 'Pérez',
      dni: DNI,
      gender: 'M',
      birthDate: '1985-03-15',
      userType: 'person',
      isActive: true,
      contact: {},
    }) as any;

  const build = (verify: () => Promise<IdentityCheckResult>) => {
    const verifier: IdentityVerifierInterface = {
      provider: 'arca',
      method: 'padronA13',
      blocksWhenUnverified: false,
      verifyPerson: verify,
    };
    const repository = new UserRepository(
      logger,
      {} as any,
      mongoose.connection,
      UserModel as any,
      UserPersonModel as any,
      {} as any,
      UserModel as any,
      UserRelationModel as any,
      {} as any,
      {} as any,
    );
    const contacts: any = { createContact: async () => new Types.ObjectId() };
    const service = new UserService(repository, contacts, logger, mongoose.connection);
    const identity = new IdentityVerificationService(
      verifier,
      repository,
      new MongoIdentityAttemptsRepository(mongoose.connection),
      logger,
    );
    return new UserAdapter(logger, service as any, identity);
  };

  beforeAll(async () => {
    mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongod.getUri());
    await UserModel.init();
    await UserRelationModel.init();
  }, 120_000);

  afterAll(async () => {
    process.env.IDENTITY_VERIFICATION_ENABLED = previous;
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    process.env.IDENTITY_VERIFICATION_ENABLED = 'true';
    await UserModel.deleteMany({});
    await mongoose.connection
      .collection(MongoIdentityAttemptsRepository.COLLECTION)
      .deleteMany({});
    logs.length = 0;
    consoleSpy = jest.spyOn(console, 'log').mockImplementation(write);
  });

  afterEach(() => consoleSpy.mockRestore());

  const stored = () => UserModel.find().select('+identityVerification').lean<any[]>();

  it('coincide: crea la cuenta verificada, con el plan Gratis y sin datos de ARCA', async () => {
    const id = await build(async () => ({ status: 'coincide', outcomeCode: 'coincide' })).createUser(request(1));
    const [user] = await stored();
    expect(String(user._id)).toBe(String(id));
    expect(user.subscriptions).toHaveLength(1);
    expect(Object.keys(user.identityVerification).sort()).toEqual([
      'checkedAt',
      'method',
      'provider',
      'status',
      'verifiedAt',
    ]);
    // En las consultas comunes no viaja.
    expect((await UserModel.findById(id).lean<any>()).identityVerification).toBeUndefined();
  });

  it('sin_verificar: crea la cuenta marcada para revisar', async () => {
    await build(async () => ({ status: 'sin_verificar', outcomeCode: 'arca_no_responde' })).createUser(request(1));
    const [user] = await stored();
    expect(user.identityVerification).toMatchObject({
      status: 'sin_verificar',
      reason: 'arca_no_responde',
    });
    expect(user.identityVerification.verifiedAt).toBeUndefined();
  });

  it('no_coincide: no crea nada', async () => {
    await expect(
      build(async () => ({ status: 'no_coincide', outcomeCode: 'fecha_distinta' })).createUser(request(1)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await stored()).toHaveLength(0);
  });

  it('dos altas a la vez con el mismo DNI: queda una, y el DNI no sale en logs ni en el error', async () => {
    // Las dos pasan el chequeo previo; recién ahí se resuelve la verificación.
    let waiting = 0;
    let open: () => void = () => undefined;
    const both = new Promise<void>((resolve) => (open = resolve));
    const adapter = build(async () => {
      if (++waiting === 2) open();
      await both;
      return { status: 'coincide', outcomeCode: 'coincide' };
    });

    const results = await Promise.allSettled([
      adapter.createUser(request(1)),
      adapter.createUser(request(2)),
    ]);

    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(BadRequestException);
    expect(failed[0].reason.message).toBe('Ya hay una cuenta registrada con este DNI.');
    expect(await stored()).toHaveLength(1);
    expect(logs.join('\n')).toContain('mismo dato (dni)');
    expect(logs.join('\n')).not.toContain(DNI);
  });

  it('un email repetido tampoco se filtra', async () => {
    const ok = async () => ({ status: 'sin_verificar' as const, outcomeCode: 'arca_no_responde' });
    await build(ok).createUser(request(1));
    await expect(
      build(ok).createUser({ ...request(2), email: request(1).email }),
    ).rejects.toThrow('Ya hay una cuenta registrada con este email.');
    expect(logs.join('\n')).not.toContain(request(1).email);
  });
});
