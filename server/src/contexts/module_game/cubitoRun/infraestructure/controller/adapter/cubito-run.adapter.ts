import { HttpStatus, Inject } from '@nestjs/common';

import { CubitoRunAdapterInterface } from '../../../application/adapter/cubito-run.adapter.interface';
import { CubitoRunServiceInterface } from '../../../domain/service/cubito-run.service.interface';
import { CubitoRunError } from '../../../domain/entity/cubito-run.error';
import {
  CubitoRunNickRankingRow,
  CubitoRunTeamRankingRow,
} from '../../../domain/entity/cubito-run.types';
import { resolvePlayer } from '../../../application/functions/cubito-run.session';

export class CubitoRunAdapter implements CubitoRunAdapterInterface {
  constructor(
    @Inject('CubitoRunServiceInterface')
    private readonly service: CubitoRunServiceInterface,
  ) {}

  async rpc(
    fn: string,
    params: Record<string, unknown>,
    sessionUserId?: string,
  ): Promise<unknown> {
    const p = params ?? {};
    const user = () => resolvePlayer(sessionUserId, p.p_token);
    switch (fn) {
      case 'nick_disponible':
        return this.service.isNickAvailable(p.p_nick);
      case 'mis_nicks':
        return this.service.myNicks(user());
      case 'reservar_nick':
        return this.service.reserveNick(user(), p.p_nick);
      case 'soltar_nick':
        return this.service.releaseNick(user(), p.p_nick);
      case 'guardar_puntaje_dificil':
        return this.service.saveHardScore(
          user(),
          p.p_nick,
          p.p_modo,
          p.p_puntos,
          p.p_nivel,
          p.p_tiempo,
        );
      case 'guardar_puntaje_equipo':
        return this.service.saveTeamScore(
          user(),
          p.p_nick,
          p.p_puntos,
          p.p_nivel,
          p.p_tiempo,
        );
      case 'crear_equipo':
        return this.service.createTeam(user(), p.p_nick, p.p_nombre);
      case 'unirse_equipo':
        return this.service.joinTeam(user(), p.p_nick, p.p_codigo);
      case 'salir_equipo':
        return this.service.leaveTeam(user(), p.p_nick);
      case 'mi_equipo':
        return this.service.myTeam(user(), p.p_nick);
      case 'guardar_partida':
        return this.service.saveGame(user(), p.p_nick, p.p_datos);
      case 'cargar_partida':
        return this.service.loadGame(user(), p.p_nick);
      case 'guardar_puntaje':
        // Ranking anónimo viejo (por dispositivo, sin cuenta). Nadie lo lee y
        // dejaba escribir a cualquiera: se acepta y se descarta.
        return null;
      default:
        throw new CubitoRunError('Función desconocida', HttpStatus.NOT_FOUND);
    }
  }

  topNicks(): Promise<CubitoRunNickRankingRow[]> {
    return this.service.topNicks();
  }

  topTeams(): Promise<CubitoRunTeamRankingRow[]> {
    return this.service.topTeams();
  }
}
