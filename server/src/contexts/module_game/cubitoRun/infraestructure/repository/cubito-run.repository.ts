import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { CubitoRunRepositoryInterface } from '../../domain/repository/cubito-run.repository.interface';
import {
  CubitoRunNickData,
  CubitoRunNickRankingRow,
  CubitoRunScore,
  CubitoRunTeamData,
  CubitoRunTeamMemberData,
  CubitoRunTeamRankingRow,
} from '../../domain/entity/cubito-run.types';
import {
  CUBITO_RUN_MODELS,
  CubitoRunNickDocument,
  CubitoRunNickRankingDocument,
  CubitoRunSaveDocument,
  CubitoRunTeamDocument,
  CubitoRunTeamRankingDocument,
} from '../schemas/cubito-run.schemas';

function isDuplicateKey(error: any): boolean {
  return error?.code === 11000;
}

function duplicatedField(error: any): string {
  return Object.keys(error?.keyPattern ?? error?.keyValue ?? {})[0] ?? '';
}

function toNick(doc: any): CubitoRunNickData {
  return {
    id: String(doc._id),
    nickNorm: doc.nickNorm,
    nick: doc.nick,
    user: String(doc.user),
    releasedAt: doc.releasedAt ?? null,
  };
}

function toMember(member: any): CubitoRunTeamMemberData {
  return {
    nickNorm: member.nickNorm,
    nick: member.nick,
    user: String(member.user),
    captain: !!member.captain,
    joinedAt: member.joinedAt,
  };
}

function toTeam(doc: any): CubitoRunTeamData {
  return {
    id: String(doc._id),
    name: doc.name,
    code: doc.code,
    members: (doc.members ?? []).map(toMember),
  };
}

function memberForDb(member: CubitoRunTeamMemberData) {
  return { ...member, user: new Types.ObjectId(member.user) };
}

// "Mejor resultado": más puntos; con los mismos puntos, menos tiempo.
function worseThan(score: CubitoRunScore) {
  return {
    $or: [
      { puntos: { $lt: score.puntos } },
      { puntos: score.puntos, tiempo: { $gt: score.tiempo } },
    ],
  };
}

export class CubitoRunRepository implements CubitoRunRepositoryInterface {
  constructor(
    @InjectModel(CUBITO_RUN_MODELS.nick)
    private readonly nickModel: Model<CubitoRunNickDocument>,
    @InjectModel(CUBITO_RUN_MODELS.nickRanking)
    private readonly nickRankingModel: Model<CubitoRunNickRankingDocument>,
    @InjectModel(CUBITO_RUN_MODELS.team)
    private readonly teamModel: Model<CubitoRunTeamDocument>,
    @InjectModel(CUBITO_RUN_MODELS.teamRanking)
    private readonly teamRankingModel: Model<CubitoRunTeamRankingDocument>,
    @InjectModel(CUBITO_RUN_MODELS.save)
    private readonly saveModel: Model<CubitoRunSaveDocument>,
  ) {}

  // ---------- nicks ----------
  async findNick(nickNorm: string): Promise<CubitoRunNickData | null> {
    const doc = await this.nickModel.findOne({ nickNorm }).lean();
    return doc ? toNick(doc) : null;
  }

  async findActiveNicksByUser(userId: string): Promise<CubitoRunNickData[]> {
    const docs = await this.nickModel
      .find({ user: new Types.ObjectId(userId), releasedAt: null })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    return docs.map(toNick);
  }

  async deleteNickById(id: string): Promise<void> {
    await this.nickModel.deleteOne({ _id: id });
  }

  async insertNick(nick: {
    nickNorm: string;
    nick: string;
    user: string;
  }): Promise<boolean> {
    try {
      await this.nickModel.create({
        ...nick,
        user: new Types.ObjectId(nick.user),
        releasedAt: null,
      });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }

  async releaseNick(nickNorm: string, userId: string): Promise<boolean> {
    const result = await this.nickModel.updateOne(
      { nickNorm, user: new Types.ObjectId(userId), releasedAt: null },
      { $set: { releasedAt: new Date() } },
    );
    return result.modifiedCount > 0;
  }

  // ---------- rankings ----------
  async saveBestNickScore(
    entry: { nickNorm: string; nick: string; user: string } & CubitoRunScore,
  ): Promise<void> {
    try {
      await this.nickRankingModel.updateOne(
        { nickNorm: entry.nickNorm, ...worseThan(entry) },
        {
          $set: {
            nick: entry.nick,
            user: new Types.ObjectId(entry.user),
            puntos: entry.puntos,
            nivel: entry.nivel,
            tiempo: entry.tiempo,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      // Ya hay un resultado igual o mejor: el upsert choca con el índice único.
      if (isDuplicateKey(error)) return;
      throw error;
    }
  }

  async deleteNickScore(nickNorm: string): Promise<void> {
    await this.nickRankingModel.deleteOne({ nickNorm });
  }

  async topNicks(limit: number): Promise<CubitoRunNickRankingRow[]> {
    const docs = await this.nickRankingModel
      .find({})
      .sort({ puntos: -1, tiempo: 1, updatedAt: 1 })
      .limit(limit)
      .lean();
    return docs.map((doc) => ({
      nick_norm: doc.nickNorm,
      nick: doc.nick,
      puntos: doc.puntos,
      nivel: doc.nivel,
      tiempo: doc.tiempo,
    }));
  }

  async saveBestTeamScore(
    entry: { team: string; name: string; integrantes: string } & CubitoRunScore,
  ): Promise<void> {
    try {
      await this.teamRankingModel.updateOne(
        { team: new Types.ObjectId(entry.team), ...worseThan(entry) },
        {
          $set: {
            name: entry.name,
            integrantes: entry.integrantes,
            puntos: entry.puntos,
            nivel: entry.nivel,
            tiempo: entry.tiempo,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      if (isDuplicateKey(error)) return;
      throw error;
    }
  }

  async deleteTeamScore(teamId: string): Promise<void> {
    await this.teamRankingModel.deleteOne({ team: new Types.ObjectId(teamId) });
  }

  async topTeams(limit: number): Promise<CubitoRunTeamRankingRow[]> {
    const docs = await this.teamRankingModel
      .find({})
      .sort({ puntos: -1, tiempo: 1, updatedAt: 1 })
      .limit(limit)
      .lean();
    return docs.map((doc) => ({
      nombre: doc.name,
      integrantes: doc.integrantes,
      puntos: doc.puntos,
      nivel: doc.nivel,
      tiempo: doc.tiempo,
    }));
  }

  // ---------- equipos ----------
  async findTeamByMember(nickNorm: string): Promise<CubitoRunTeamData | null> {
    const doc = await this.teamModel.findOne({ 'members.nickNorm': nickNorm }).lean();
    return doc ? toTeam(doc) : null;
  }

  async findTeamByCode(code: string): Promise<CubitoRunTeamData | null> {
    const doc = await this.teamModel.findOne({ code }).lean();
    return doc ? toTeam(doc) : null;
  }

  async createTeam(team: {
    name: string;
    nameNorm: string;
    code: string;
    createdBy: string;
    captain: CubitoRunTeamMemberData;
  }): Promise<'ok' | 'code' | 'name' | 'member'> {
    try {
      await this.teamModel.create({
        name: team.name,
        nameNorm: team.nameNorm,
        code: team.code,
        createdBy: new Types.ObjectId(team.createdBy),
        members: [memberForDb(team.captain)],
      });
      return 'ok';
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const field = duplicatedField(error);
      if (field === 'code') return 'code';
      if (field === 'nameNorm') return 'name';
      return 'member';
    }
  }

  async addTeamMember(
    teamId: string,
    member: CubitoRunTeamMemberData,
    maxMembers: number,
  ): Promise<'ok' | 'full' | 'member'> {
    try {
      // Hay lugar si no existe la posición `maxMembers - 1` del arreglo.
      const updated = await this.teamModel.findOneAndUpdate(
        { _id: teamId, [`members.${maxMembers - 1}`]: { $exists: false } },
        { $push: { members: memberForDb(member) } },
        { new: true },
      );
      return updated ? 'ok' : 'full';
    } catch (error) {
      if (isDuplicateKey(error)) return 'member';
      throw error;
    }
  }

  async removeTeamMember(nickNorm: string): Promise<CubitoRunTeamData | null> {
    const doc = await this.teamModel
      .findOneAndUpdate(
        { 'members.nickNorm': nickNorm },
        { $pull: { members: { nickNorm } } },
        { new: true },
      )
      .lean();
    return doc ? toTeam(doc) : null;
  }

  async setTeamCaptain(teamId: string, nickNorm: string): Promise<void> {
    await this.teamModel.updateOne(
      { _id: teamId, 'members.nickNorm': nickNorm },
      { $set: { 'members.$.captain': true } },
    );
  }

  async deleteTeamIfEmpty(teamId: string): Promise<boolean> {
    const result = await this.teamModel.deleteOne({
      _id: teamId,
      members: { $size: 0 },
    });
    return result.deletedCount > 0;
  }

  // ---------- partidas ----------
  async saveGame(nickNorm: string, userId: string, data: string): Promise<void> {
    await this.saveModel.updateOne(
      { nickNorm },
      { $set: { user: new Types.ObjectId(userId), data } },
      { upsert: true },
    );
  }

  async findGame(nickNorm: string, userId: string): Promise<string | null> {
    const doc = await this.saveModel
      .findOne({ nickNorm, user: new Types.ObjectId(userId) })
      .lean();
    return doc?.data ?? null;
  }

  async deleteGame(nickNorm: string): Promise<void> {
    await this.saveModel.deleteOne({ nickNorm });
  }
}
