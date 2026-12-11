import { Connection } from 'mongoose';

import { ArcaTicketPersistence, StoredArcaTicket } from './arca.ticket.store';

/**
 * Ticket de WSAA compartido en Mongo (colección `arcatickets`, un documento por
 * CUIT + servicio). Así lo usan todas las instancias de Firebase Functions y
 * sobrevive a los arranques en frío. Token y sign se guardan cifrados.
 *
 * Usa la colección directo de la conexión (sin modelo) porque no es una
 * entidad del negocio.
 */
export class MongoArcaTicketPersistence implements ArcaTicketPersistence {
  static readonly COLLECTION = 'arcatickets';

  constructor(private readonly connection: Connection) {}

  private get collection() {
    return this.connection.collection<any>(MongoArcaTicketPersistence.COLLECTION);
  }

  async read(id: string): Promise<StoredArcaTicket | null> {
    return (await this.collection.findOne({ _id: id })) as StoredArcaTicket | null;
  }

  async tryLock(id: string, holder: string, until: Date): Promise<boolean> {
    const now = new Date();
    try {
      // Si el documento existe con un lock vigente, el filtro no coincide y el
      // upsert choca con el _id existente: otra instancia lo tiene.
      await this.collection.updateOne(
        {
          _id: id,
          $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lte: now } }],
        },
        { $set: { lockedUntil: until, lockHolder: holder } },
        { upsert: true },
      );
      return true;
    } catch (error: any) {
      if (error?.code === 11000) return false;
      throw error;
    }
  }

  async saveTicket(id: string, holder: string, data: StoredArcaTicket): Promise<void> {
    await this.collection.updateOne(
      { _id: id },
      {
        $set: {
          tokenEnc: data.tokenEnc,
          signEnc: data.signEnc,
          expiresAt: data.expiresAt,
          updatedAt: new Date(),
        },
        $unset: { blockedUntil: '' },
      },
      { upsert: true },
    );
    await this.release(id, holder);
  }

  async release(id: string, holder: string): Promise<void> {
    await this.collection.updateOne(
      { _id: id, lockHolder: holder },
      { $unset: { lockedUntil: '', lockHolder: '' } },
    );
  }

  async block(id: string, holder: string, until: Date): Promise<void> {
    await this.collection.updateOne(
      { _id: id },
      { $set: { blockedUntil: until } },
      { upsert: true },
    );
    await this.release(id, holder);
  }

  async discard(id: string, tokenEnc: string): Promise<void> {
    await this.collection.updateOne(
      { _id: id, tokenEnc },
      { $unset: { tokenEnc: '', signEnc: '', expiresAt: '' } },
    );
  }
}
