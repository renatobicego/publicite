import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { CubitoRunController } from '../controller/cubito-run.controller';
import { CubitoRunAdapter } from '../controller/adapter/cubito-run.adapter';
import { CubitoRunService } from '../../application/service/cubito-run.service';
import { CubitoRunRepository } from '../repository/cubito-run.repository';
import {
  CUBITO_RUN_MODELS,
  CubitoRunNickRankingSchema,
  CubitoRunNickSchema,
  CubitoRunSaveSchema,
  CubitoRunTeamRankingSchema,
  CubitoRunTeamSchema,
} from '../schemas/cubito-run.schemas';

export const CUBITO_RUN_SCHEMAS = [
  { name: CUBITO_RUN_MODELS.nick, schema: CubitoRunNickSchema },
  { name: CUBITO_RUN_MODELS.nickRanking, schema: CubitoRunNickRankingSchema },
  { name: CUBITO_RUN_MODELS.team, schema: CubitoRunTeamSchema },
  { name: CUBITO_RUN_MODELS.teamRanking, schema: CubitoRunTeamRankingSchema },
  { name: CUBITO_RUN_MODELS.save, schema: CubitoRunSaveSchema },
];

export const CUBITO_RUN_PROVIDERS = [
  { provide: 'CubitoRunRepositoryInterface', useClass: CubitoRunRepository },
  { provide: 'CubitoRunServiceInterface', useClass: CubitoRunService },
  { provide: 'CubitoRunAdapterInterface', useClass: CubitoRunAdapter },
];

@Module({
  imports: [MongooseModule.forFeature(CUBITO_RUN_SCHEMAS)],
  controllers: [CubitoRunController],
  providers: CUBITO_RUN_PROVIDERS,
})
export class CubitoRunModule {}
