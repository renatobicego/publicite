import { Connection } from 'mongoose';

import { IdentityAttemptsRepositoryInterface } from '../../domain/identity.verifier.interface';

/**
 * Intentos de verificación por cuenta de Clerk (colección
 * `identityverificationattempts`). Guarda sólo el `clerkId`, el conteo y cuándo
 * vence la ventana: ningún dato de la persona. Mongo borra los documentos
 * vencidos solo (índice TTL).
 */
export class MongoIdentityAttemptsRepository
  implements IdentityAttemptsRepositoryInterface
{
  static readonly COLLECTION = 'identityverificationattempts';
  private indexReady: Promise<unknown> | null = null;

  constructor(private readonly connection: Connection) {}

  private get collection() {
    return this.connection.collection<any>(MongoIdentityAttemptsRepository.COLLECTION);
  }

  private ensureIndex(): Promise<unknown> {
    if (!this.indexReady) {
      this.indexReady = this.collection
        .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
        .catch(() => {
          this.indexReady = null;
        });
    }
    return this.indexReady;
  }

  async registerAttempt(clerkId: string, windowMs: number): Promise<number> {
    await this.ensureIndex();
    const now = new Date();
    const windowEnd = new Date(now.getTime() + windowMs);
    // Una sola operación atómica: si la ventana sigue abierta suma 1; si venció
    // (o no existe), arranca de nuevo en 1.
    const doc = await this.collection.findOneAndUpdate(
      { _id: clerkId },
      [
        {
          $set: {
            count: {
              $cond: [{ $gt: ['$expiresAt', now] }, { $add: ['$count', 1] }, 1],
            },
            expiresAt: {
              $cond: [{ $gt: ['$expiresAt', now] }, '$expiresAt', windowEnd],
            },
          },
        },
      ],
      { upsert: true, returnDocument: 'after' },
    );
    return Number(doc?.count ?? 1);
  }
}
