import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { MongoIdentityAttemptsRepository } from '../infraestructure/repository/identity.attempts.repository';

describe('MongoIdentityAttemptsRepository', () => {
  let mongod: MongoMemoryServer;
  let repo: MongoIdentityAttemptsRepository;
  const DAY = 24 * 60 * 60 * 1000;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    repo = new MongoIdentityAttemptsRepository(mongoose.connection);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('cuenta por cuenta de Clerk y sólo guarda el conteo', async () => {
    expect(await repo.registerAttempt('user_1', DAY)).toBe(1);
    expect(await repo.registerAttempt('user_1', DAY)).toBe(2);
    expect(await repo.registerAttempt('user_2', DAY)).toBe(1);
    const doc = await mongoose.connection
      .collection<any>(MongoIdentityAttemptsRepository.COLLECTION)
      .findOne({ _id: 'user_1' });
    expect(Object.keys(doc!).sort()).toEqual(['_id', 'count', 'expiresAt']);
  });

  it('intentos simultáneos no se pierden', async () => {
    const counts = await Promise.all(
      Array.from({ length: 10 }, () => repo.registerAttempt('user_3', DAY)),
    );
    expect(counts.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('vencida la ventana, vuelve a 1', async () => {
    expect(await repo.registerAttempt('user_4', 1)).toBe(1);
    await new Promise((r) => setTimeout(r, 10));
    expect(await repo.registerAttempt('user_4', DAY)).toBe(1);
  });

  it('crea el índice TTL', async () => {
    const indexes = await mongoose.connection
      .collection(MongoIdentityAttemptsRepository.COLLECTION)
      .indexes();
    expect(indexes.some((i) => i.expireAfterSeconds === 0 && i.key.expiresAt === 1)).toBe(true);
  });
});
