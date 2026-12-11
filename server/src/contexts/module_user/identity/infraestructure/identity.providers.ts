import { Provider } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { MongoArcaTicketPersistence } from 'src/contexts/module_shared/arca/arca.ticket.mongo';
import {
  IDENTITY_ATTEMPTS_REPOSITORY,
  IDENTITY_VERIFICATION_SERVICE,
  IDENTITY_VERIFIER,
  IdentityVerifierInterface,
} from '../domain/identity.verifier.interface';
import {
  getIdentityProvider,
  isIdentityVerificationEnabled,
} from '../application/identity.config';
import { IdentityVerificationService } from '../application/service/identity.verification.service';
import { ArcaIdentityVerifier } from './adapters/arca.identity.verifier';
import { DiditIdentityVerifier } from './adapters/didit.identity.verifier';
import { MockIdentityVerifier } from './adapters/mock.identity.verifier';
import { MongoIdentityAttemptsRepository } from './repository/identity.attempts.repository';

function buildVerifier(
  logger: MyLoggerService,
  connection: Connection,
): IdentityVerifierInterface {
  const provider = getIdentityProvider();
  if (isIdentityVerificationEnabled()) {
    logger.log(`Verificación de identidad prendida con ${provider}`);
  }
  switch (provider) {
    case 'mock':
      return new MockIdentityVerifier();
    case 'arca':
      return new ArcaIdentityVerifier(
        logger,
        new MongoArcaTicketPersistence(connection),
      );
    default:
      return new DiditIdentityVerifier(logger);
  }
}

/** Se registran en `UserModule`, que es donde se crean las cuentas. */
export const IDENTITY_PROVIDERS: Provider[] = [
  {
    provide: IDENTITY_VERIFIER,
    useFactory: buildVerifier,
    inject: [MyLoggerService, getConnectionToken()],
  },
  {
    provide: IDENTITY_ATTEMPTS_REPOSITORY,
    useFactory: (connection: Connection) =>
      new MongoIdentityAttemptsRepository(connection),
    inject: [getConnectionToken()],
  },
  {
    provide: IDENTITY_VERIFICATION_SERVICE,
    useClass: IdentityVerificationService,
  },
];
