import { Inject } from '@nestjs/common';

import { CubitoRunServiceInterface } from '../../domain/service/cubito-run.service.interface';
import { CubitoRunRepositoryInterface } from '../../domain/repository/cubito-run.repository.interface';
import { CubitoRunError } from '../../domain/entity/cubito-run.error';
import {
  CubitoRunMyTeamRow,
  CubitoRunNickData,
  CubitoRunNickRankingRow,
  CubitoRunScore,
  CubitoRunTeamData,
  CubitoRunTeamRankingRow,
  HARD_MODE,
  MAX_LEVEL,
  MAX_NICK_SCORE,
  MAX_NICKS_PER_USER,
  MAX_SAVE_BYTES,
  MAX_TEAM_MEMBERS,
  MAX_TEAM_SCORE,
  NICK_RELEASE_DAYS,
  RANKING_LIMIT,
} from '../../domain/entity/cubito-run.types';
import {
  generateTeamCode,
  isValidNick,
  isValidTeamName,
  nickNorm,
  normalizeTeamCode,
} from '../functions/cubito-run.names';

/*
Port a Mongo de las funciones SQL de Supabase que traía el juego
(cubito-run-v1.2/extras/supabase). Los mensajes de error son los mismos: el juego
se los muestra al jugador.
*/

const MSG = {
  invalidNick: 'Nick inválido: de 3 a 16 letras o números',
  nickTaken: 'Ese nick ya es de otro jugador',
  nickRecentlyReleased: 'Ese nick se soltó hace poco: queda libre 30 días después',
  tooManyNicks: `Ya tenés ${MAX_NICKS_PER_USER} nicks reservados`,
  notYourNick: 'Ese nick no es tuyo',
  onlyHardMode: 'Solo el modo difícil entra al ranking',
  invalidScore: 'puntaje inválido',
  invalidData: 'datos inválidos',
  invalidTeamName: 'Nombre de equipo inválido: de 3 a 24 letras o números',
  alreadyInTeam: 'Ese nick ya está en un equipo: primero salí del otro',
  teamNameTaken: 'Ya existe un equipo con ese nombre',
  teamNotFound: 'No hay ningún equipo con ese código',
  teamFull: `El equipo ya tiene ${MAX_TEAM_MEMBERS} jugadores`,
  notInTeam: 'Ese nick no está en ningún equipo',
  saveTooBig: 'La partida es demasiado grande',
};

const RELEASE_MS = NICK_RELEASE_DAYS * 24 * 60 * 60 * 1000;

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

function parseScore(
  puntos: unknown,
  nivel: unknown,
  tiempo: unknown,
  maxScore: number,
): CubitoRunScore {
  if (!isIntegerBetween(puntos, 0, maxScore)) throw new CubitoRunError(MSG.invalidScore);
  if (
    !isIntegerBetween(nivel, 1, MAX_LEVEL) ||
    !isIntegerBetween(tiempo, 0, Number.MAX_SAFE_INTEGER)
  ) {
    throw new CubitoRunError(MSG.invalidData);
  }
  return { puntos, nivel, tiempo };
}

function membersInOrder(team: CubitoRunTeamData) {
  return [...team.members].sort(
    (a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime(),
  );
}

export class CubitoRunService implements CubitoRunServiceInterface {
  constructor(
    @Inject('CubitoRunRepositoryInterface')
    private readonly repository: CubitoRunRepositoryInterface,
  ) {}

  /** Un nick suelto bloquea a otros jugadores hasta 30 días después. */
  private isStillBlocked(nick: CubitoRunNickData, now: number): boolean {
    return !nick.releasedAt || new Date(nick.releasedAt).getTime() > now - RELEASE_MS;
  }

  /** nick_propio: el nick tiene que estar reservado (y no suelto) por el usuario. */
  private async ownNick(userId: string, nick: unknown): Promise<CubitoRunNickData> {
    const found = await this.repository.findNick(nickNorm(nick));
    if (!found || found.user !== userId || found.releasedAt) {
      throw new CubitoRunError(MSG.notYourNick);
    }
    return found;
  }

  // ---------- nicks ----------
  async isNickAvailable(nick: unknown): Promise<boolean> {
    if (!isValidNick(nick)) return false;
    const found = await this.repository.findNick(nickNorm(nick));
    return !found || !this.isStillBlocked(found, Date.now());
  }

  async myNicks(userId: string): Promise<{ nick: string }[]> {
    const nicks = await this.repository.findActiveNicksByUser(userId);
    return nicks.map(({ nick }) => ({ nick }));
  }

  async reserveNick(userId: string, nick: unknown): Promise<void> {
    if (!isValidNick(nick)) throw new CubitoRunError(MSG.invalidNick);
    const norm = nickNorm(nick);
    const existing = await this.repository.findNick(norm);

    if (existing && existing.user === userId && !existing.releasedAt) return;
    if (existing && existing.user !== userId && this.isStillBlocked(existing, Date.now())) {
      throw new CubitoRunError(
        existing.releasedAt ? MSG.nickRecentlyReleased : MSG.nickTaken,
      );
    }

    const active = await this.repository.findActiveNicksByUser(userId);
    if (active.length >= MAX_NICKS_PER_USER) throw new CubitoRunError(MSG.tooManyNicks);

    // El que estaba suelto (propio, o de otro hace más de 30 días) se reemplaza.
    if (existing) await this.repository.deleteNickById(existing.id);
    const inserted = await this.repository.insertNick({
      nickNorm: norm,
      nick: nick.trim(),
      user: userId,
    });
    if (!inserted) throw new CubitoRunError(MSG.nickTaken);

    // Dos reservas al mismo tiempo pueden pasarse del tope: se vuelve a contar y,
    // si sobra, se deshace ésta.
    const after = await this.repository.findActiveNicksByUser(userId);
    if (after.length > MAX_NICKS_PER_USER) {
      const mine = after.find((item) => item.nickNorm === norm);
      if (mine) await this.repository.deleteNickById(mine.id);
      throw new CubitoRunError(MSG.tooManyNicks);
    }
  }

  async releaseNick(userId: string, nick: unknown): Promise<void> {
    const own = await this.ownNick(userId, nick);
    await this.leaveTeamOf(own.nickNorm);
    const released = await this.repository.releaseNick(own.nickNorm, userId);
    if (!released) throw new CubitoRunError(MSG.notYourNick);
    await this.repository.deleteNickScore(own.nickNorm);
    await this.repository.deleteGame(own.nickNorm);
  }

  // ---------- puntajes ----------
  async saveHardScore(
    userId: string,
    nick: unknown,
    mode: unknown,
    puntos: unknown,
    nivel: unknown,
    tiempo: unknown,
  ): Promise<void> {
    if (mode !== HARD_MODE) throw new CubitoRunError(MSG.onlyHardMode);
    const own = await this.ownNick(userId, nick);
    const score = parseScore(puntos, nivel, tiempo, MAX_NICK_SCORE);
    await this.repository.saveBestNickScore({
      nickNorm: own.nickNorm,
      nick: own.nick,
      user: userId,
      ...score,
    });
  }

  async saveTeamScore(
    userId: string,
    nick: unknown,
    puntos: unknown,
    nivel: unknown,
    tiempo: unknown,
  ): Promise<void> {
    const own = await this.ownNick(userId, nick);
    const team = await this.repository.findTeamByMember(own.nickNorm);
    if (!team) throw new CubitoRunError(MSG.notInTeam);
    const score = parseScore(puntos, nivel, tiempo, MAX_TEAM_SCORE);
    await this.repository.saveBestTeamScore({
      team: team.id,
      name: team.name,
      integrantes: membersInOrder(team)
        .map((member) => member.nick)
        .join(' · '),
      ...score,
    });
  }

  // ---------- equipos ----------
  async createTeam(userId: string, nick: unknown, name: unknown): Promise<string> {
    const own = await this.ownNick(userId, nick);
    if (!isValidTeamName(name)) throw new CubitoRunError(MSG.invalidTeamName);
    if (await this.repository.findTeamByMember(own.nickNorm)) {
      throw new CubitoRunError(MSG.alreadyInTeam);
    }

    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateTeamCode();
      const result = await this.repository.createTeam({
        name: name.trim(),
        nameNorm: nickNorm(name),
        code,
        createdBy: userId,
        captain: {
          nickNorm: own.nickNorm,
          nick: own.nick,
          user: userId,
          captain: true,
          joinedAt: new Date(),
        },
      });
      if (result === 'ok') return code;
      if (result === 'name') throw new CubitoRunError(MSG.teamNameTaken);
      if (result === 'member') throw new CubitoRunError(MSG.alreadyInTeam);
      // 'code': el código salió repetido, se prueba con otro.
    }
    throw new Error('No se pudo generar un código de equipo');
  }

  async joinTeam(userId: string, nick: unknown, code: unknown): Promise<string> {
    const own = await this.ownNick(userId, nick);
    const team = await this.repository.findTeamByCode(normalizeTeamCode(code));
    if (!team) throw new CubitoRunError(MSG.teamNotFound);
    if (await this.repository.findTeamByMember(own.nickNorm)) {
      throw new CubitoRunError(MSG.alreadyInTeam);
    }

    const result = await this.repository.addTeamMember(
      team.id,
      {
        nickNorm: own.nickNorm,
        nick: own.nick,
        user: userId,
        captain: false,
        joinedAt: new Date(),
      },
      MAX_TEAM_MEMBERS,
    );
    if (result === 'full') throw new CubitoRunError(MSG.teamFull);
    if (result === 'member') throw new CubitoRunError(MSG.alreadyInTeam);
    return team.name;
  }

  async leaveTeam(userId: string, nick: unknown): Promise<void> {
    const own = await this.ownNick(userId, nick);
    await this.leaveTeamOf(own.nickNorm);
  }

  /** Si sale el último, el equipo y su ranking se borran; si sale el capitán, pasa al más antiguo. */
  private async leaveTeamOf(norm: string): Promise<void> {
    const team = await this.repository.removeTeamMember(norm);
    if (!team) return;
    if (team.members.length === 0) {
      if (await this.repository.deleteTeamIfEmpty(team.id)) {
        await this.repository.deleteTeamScore(team.id);
      }
      return;
    }
    if (!team.members.some((member) => member.captain)) {
      await this.repository.setTeamCaptain(team.id, membersInOrder(team)[0].nickNorm);
    }
  }

  async myTeam(userId: string, nick: unknown): Promise<CubitoRunMyTeamRow[]> {
    const own = await this.ownNick(userId, nick);
    const team = await this.repository.findTeamByMember(own.nickNorm);
    if (!team) return [];
    const me = team.members.find((member) => member.nickNorm === own.nickNorm);
    return [
      {
        nombre: team.name,
        codigo: team.code,
        integrantes: membersInOrder(team).map((member) => member.nick),
        capitan: !!me?.captain,
      },
    ];
  }

  // ---------- partidas ----------
  async saveGame(userId: string, nick: unknown, data: unknown): Promise<void> {
    const own = await this.ownNick(userId, nick);
    if (data === undefined || data === null) throw new CubitoRunError(MSG.invalidData);
    const serialized = JSON.stringify(data);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_SAVE_BYTES) {
      throw new CubitoRunError(MSG.saveTooBig);
    }
    await this.repository.saveGame(own.nickNorm, userId, serialized);
  }

  async loadGame(userId: string, nick: unknown): Promise<unknown> {
    const own = await this.ownNick(userId, nick);
    const data = await this.repository.findGame(own.nickNorm, userId);
    return data ? JSON.parse(data) : null;
  }

  // ---------- rankings ----------
  topNicks(): Promise<CubitoRunNickRankingRow[]> {
    return this.repository.topNicks(RANKING_LIMIT);
  }

  topTeams(): Promise<CubitoRunTeamRankingRow[]> {
    return this.repository.topTeams(RANKING_LIMIT);
  }
}
