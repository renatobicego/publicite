import {
  CubitoRunNickRankingRow,
  CubitoRunTeamRankingRow,
} from '../../domain/entity/cubito-run.types';

export interface CubitoRunAdapterInterface {
  /**
   * Una función de Supabase que llama el juego (`POST /rest/v1/rpc/<fn>`) con
   * sus parámetros `p_*`. `sessionUserId` es el mongoId de la sesión de Clerk
   * (sin sesión, las funciones de cuenta fallan).
   */
  rpc(
    fn: string,
    params: Record<string, unknown>,
    sessionUserId?: string,
  ): Promise<unknown>;
  topNicks(): Promise<CubitoRunNickRankingRow[]>;
  topTeams(): Promise<CubitoRunTeamRankingRow[]>;
}
