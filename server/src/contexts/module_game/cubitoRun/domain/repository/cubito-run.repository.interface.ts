import {
  CubitoRunNickData,
  CubitoRunNickRankingRow,
  CubitoRunScore,
  CubitoRunTeamData,
  CubitoRunTeamMemberData,
  CubitoRunTeamRankingRow,
} from '../entity/cubito-run.types';

export interface CubitoRunRepositoryInterface {
  // ---------- nicks ----------
  findNick(nickNorm: string): Promise<CubitoRunNickData | null>;
  findActiveNicksByUser(userId: string): Promise<CubitoRunNickData[]>;
  /** Borra ese documento puntual (un nick suelto que se vuelve a reservar). */
  deleteNickById(id: string): Promise<void>;
  /** Devuelve false si el nick ya existe (índice único). */
  insertNick(nick: { nickNorm: string; nick: string; user: string }): Promise<boolean>;
  /** Marca el nick como suelto si es del usuario y está activo. */
  releaseNick(nickNorm: string, userId: string): Promise<boolean>;

  // ---------- rankings ----------
  /** Guarda el resultado sólo si es mejor que el que había (más puntos; empate: menos tiempo). */
  saveBestNickScore(
    entry: { nickNorm: string; nick: string; user: string } & CubitoRunScore,
  ): Promise<void>;
  deleteNickScore(nickNorm: string): Promise<void>;
  topNicks(limit: number): Promise<CubitoRunNickRankingRow[]>;
  saveBestTeamScore(
    entry: { team: string; name: string; integrantes: string } & CubitoRunScore,
  ): Promise<void>;
  deleteTeamScore(teamId: string): Promise<void>;
  topTeams(limit: number): Promise<CubitoRunTeamRankingRow[]>;

  // ---------- equipos ----------
  findTeamByMember(nickNorm: string): Promise<CubitoRunTeamData | null>;
  findTeamByCode(code: string): Promise<CubitoRunTeamData | null>;
  /**
   * Crea el equipo con su capitán. Devuelve el motivo si choca con un índice
   * único: el código, el nombre o el nick (que ya está en otro equipo).
   */
  createTeam(team: {
    name: string;
    nameNorm: string;
    code: string;
    createdBy: string;
    captain: CubitoRunTeamMemberData;
  }): Promise<'ok' | 'code' | 'name' | 'member'>;
  /**
   * Suma al integrante si el equipo tiene lugar (en una sola operación).
   * 'full' si ya tiene el máximo; 'member' si el nick ya está en otro equipo.
   */
  addTeamMember(
    teamId: string,
    member: CubitoRunTeamMemberData,
    maxMembers: number,
  ): Promise<'ok' | 'full' | 'member'>;
  /** Saca al nick de su equipo y devuelve cómo quedó el equipo (null si no estaba en ninguno). */
  removeTeamMember(nickNorm: string): Promise<CubitoRunTeamData | null>;
  setTeamCaptain(teamId: string, nickNorm: string): Promise<void>;
  /** Borra el equipo sólo si se quedó sin integrantes. */
  deleteTeamIfEmpty(teamId: string): Promise<boolean>;

  // ---------- partidas ----------
  saveGame(nickNorm: string, userId: string, data: string): Promise<void>;
  findGame(nickNorm: string, userId: string): Promise<string | null>;
  deleteGame(nickNorm: string): Promise<void>;
}
