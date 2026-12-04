/*
Formas que devuelve la API del juego. Los nombres de los campos son los de las
tablas y funciones de Supabase que espera el juego (no se pueden cambiar sin un
index.html nuevo).
*/

export const MAX_NICKS_PER_USER = 3;
export const MAX_TEAM_MEMBERS = 5;
export const NICK_RELEASE_DAYS = 30;
export const RANKING_LIMIT = 100;
// Topes anti-trampa básicos (100 niveles; el de equipo es por 5 jugadores).
export const MAX_NICK_SCORE = 3_000_000;
export const MAX_TEAM_SCORE = 15_000_000;
export const MAX_LEVEL = 100;
export const MAX_SAVE_BYTES = 200_000;
export const HARD_MODE = 'dificil';

export interface CubitoRunScore {
  puntos: number;
  nivel: number;
  tiempo: number;
}

export interface CubitoRunNickRankingRow extends CubitoRunScore {
  nick_norm: string;
  nick: string;
}

export interface CubitoRunTeamRankingRow extends CubitoRunScore {
  nombre: string;
  integrantes: string;
}

export interface CubitoRunMyTeamRow {
  nombre: string;
  codigo: string;
  integrantes: string[];
  capitan: boolean;
}

// ---------- datos que maneja el repositorio ----------
export interface CubitoRunNickData {
  id: string;
  nickNorm: string;
  nick: string;
  user: string;
  releasedAt: Date | null;
}

export interface CubitoRunTeamMemberData {
  nickNorm: string;
  nick: string;
  user: string;
  captain: boolean;
  joinedAt: Date;
}

export interface CubitoRunTeamData {
  id: string;
  name: string;
  code: string;
  members: CubitoRunTeamMemberData[];
}
