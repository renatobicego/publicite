import {
  CubitoRunMyTeamRow,
  CubitoRunNickRankingRow,
  CubitoRunTeamRankingRow,
} from '../entity/cubito-run.types';

/*
Lógica del ranking, los nicks, los equipos y las partidas de Cubito Run. Cada
método es una de las funciones de Supabase que llama el juego (el nombre va al
lado). `userId` sale siempre del token verificado.
*/
export interface CubitoRunServiceInterface {
  isNickAvailable(nick: unknown): Promise<boolean>; // nick_disponible
  myNicks(userId: string): Promise<{ nick: string }[]>; // mis_nicks
  reserveNick(userId: string, nick: unknown): Promise<void>; // reservar_nick
  releaseNick(userId: string, nick: unknown): Promise<void>; // soltar_nick

  saveHardScore(
    userId: string,
    nick: unknown,
    mode: unknown,
    puntos: unknown,
    nivel: unknown,
    tiempo: unknown,
  ): Promise<void>; // guardar_puntaje_dificil
  saveTeamScore(
    userId: string,
    nick: unknown,
    puntos: unknown,
    nivel: unknown,
    tiempo: unknown,
  ): Promise<void>; // guardar_puntaje_equipo

  createTeam(userId: string, nick: unknown, name: unknown): Promise<string>; // crear_equipo
  joinTeam(userId: string, nick: unknown, code: unknown): Promise<string>; // unirse_equipo
  leaveTeam(userId: string, nick: unknown): Promise<void>; // salir_equipo
  myTeam(userId: string, nick: unknown): Promise<CubitoRunMyTeamRow[]>; // mi_equipo

  saveGame(userId: string, nick: unknown, data: unknown): Promise<void>; // guardar_partida
  loadGame(userId: string, nick: unknown): Promise<unknown>; // cargar_partida

  topNicks(): Promise<CubitoRunNickRankingRow[]>; // ranking_nicks
  topTeams(): Promise<CubitoRunTeamRankingRow[]>; // ranking_equipos
}
