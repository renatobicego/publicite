import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { ClerkAuthGuardOptional } from 'src/contexts/module_shared/auth/clerk-auth/clerk.auth.guard.optional';

import { CubitoRunAdapterInterface } from '../../application/adapter/cubito-run.adapter.interface';

/*
API del juego Cubito Run. Imita la API REST de Supabase (PostgREST) que usa el
juego, para no tener que cambiar su código: el index.html apunta su
SUPABASE_URL a la web (/api/cubito-run), que reenvía acá.
  POST /cubito-run/rest/v1/rpc/<función>   (parámetros p_* en el body)
  GET  /cubito-run/rest/v1/ranking_nicks    (top 100 individual, modo difícil)
  GET  /cubito-run/rest/v1/ranking_equipos  (top 100 de equipos)
Público. Las funciones de cuenta usan el usuario de la sesión de Clerk, que la
web reenvía en `Authorization` (ver cubito-run.session.ts).
*/
@Controller('cubito-run/rest/v1')
export class CubitoRunController {
  constructor(
    @Inject('CubitoRunAdapterInterface')
    private readonly adapter: CubitoRunAdapterInterface,
  ) {}

  @Post('rpc/:fn')
  @UseGuards(ClerkAuthGuardOptional)
  async rpc(
    @Param('fn') fn: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { userRequestId?: string },
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.adapter.rpc(fn, body, req.userRequestId);
    // Siempre JSON: el juego hace JSON.parse de la respuesta, y Nest manda un
    // texto suelto (p. ej. el código de un equipo) sin comillas.
    res.status(200).type('application/json').send(JSON.stringify(result ?? null));
  }

  @Get('ranking_nicks')
  rankingNicks() {
    return this.adapter.topNicks();
  }

  @Get('ranking_equipos')
  rankingEquipos() {
    return this.adapter.topTeams();
  }
}
