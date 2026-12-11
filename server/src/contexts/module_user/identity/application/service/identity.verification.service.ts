import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

import { MyLoggerService } from 'src/contexts/module_shared/logger/logger.service';
import { UserRepositoryInterface } from 'src/contexts/module_user/user/domain/repository/user-repository.interface';
import {
  IDENTITY_ATTEMPTS_REPOSITORY,
  IDENTITY_VERIFIER,
  IdentityAttemptsRepositoryInterface,
  IdentityVerifierInterface,
} from '../../domain/identity.verifier.interface';
import { IdentityVerificationRecord } from '../../domain/identity.verification.types';
import {
  IDENTITY_ATTEMPTS_WINDOW_MS,
  getIdentityMaxAttemptsPerDay,
  isIdentityVerificationEnabled,
} from '../identity.config';
import { toRenaperGender } from '../functions/evaluateDiditResponse';
import {
  DNI_ALREADY_VERIFIED_MESSAGE,
  TOO_MANY_ATTEMPTS_MESSAGE,
  identityRejectionMessage,
} from '../functions/identityMessages';

export interface PersonRegistrationIdentity {
  dni: string;
  name: string;
  lastName: string;
  gender: string;
  birthDate: string;
  clerkId: string;
}

export interface IdentityVerificationServiceInterface {
  verifyPersonForRegistration(
    input: PersonRegistrationIdentity,
  ): Promise<IdentityVerificationRecord | null>;
}

/**
 * Verifica la identidad de una persona antes de crear su cuenta.
 *
 * - `coincide`: devuelve el registro a guardar (con `verifiedAt`).
 * - `no_coincide`: lanza 400 y la cuenta no se crea.
 * - `sin_verificar`: con ARCA devuelve el registro marcado para revisar (la
 *   cuenta se crea); con Didit lanza 503 (decisión del 19/11).
 *
 * Con `IDENTITY_VERIFICATION_ENABLED` apagado devuelve `null` y el alta sigue
 * como antes. Al cliente sólo le llega el alta o el mensaje de error: nunca lo
 * que respondió el proveedor.
 */
@Injectable()
export class IdentityVerificationService
  implements IdentityVerificationServiceInterface
{
  constructor(
    @Inject(IDENTITY_VERIFIER)
    private readonly verifier: IdentityVerifierInterface,
    @Inject('UserRepositoryInterface')
    private readonly userRepository: UserRepositoryInterface,
    @Inject(IDENTITY_ATTEMPTS_REPOSITORY)
    private readonly attempts: IdentityAttemptsRepositoryInterface,
    private readonly logger: MyLoggerService,
  ) {}

  async verifyPersonForRegistration(
    input: PersonRegistrationIdentity,
  ): Promise<IdentityVerificationRecord | null> {
    if (!isIdentityVerificationEnabled()) return null;

    const dni = String(input.dni ?? '').trim();
    const birthDate = String(input.birthDate ?? '').slice(0, 10);
    const name = String(input.name ?? '').trim();
    const lastName = String(input.lastName ?? '').trim();
    const clerkId = String(input.clerkId ?? '').trim();
    if (!/^\d{7,8}$/.test(dni) || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      throw new BadRequestException(
        'Revisá el DNI (sin puntos) y la fecha de nacimiento.',
      );
    }
    if (!name || !lastName) {
      throw new BadRequestException(
        'Completá tu nombre y apellido tal como figuran en tu DNI.',
      );
    }
    if (!clerkId) throw new BadRequestException('Falta la cuenta a registrar.');

    // Tope por cuenta de Clerk: el registro no sirve para probar datos ajenos
    // (tampoco para averiguar si un DNI ya tiene cuenta, por eso va primero).
    const attempts = await this.attempts.registerAttempt(
      clerkId,
      IDENTITY_ATTEMPTS_WINDOW_MS,
    );
    if (attempts > getIdentityMaxAttemptsPerDay()) {
      this.logger.warn(
        `Verificación de identidad: cuenta ${clerkId} superó el tope de intentos`,
      );
      throw new HttpException(TOO_MANY_ATTEMPTS_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }

    // Antes de consultar: un DNI verificado es una sola cuenta.
    if (await this.userRepository.existsVerifiedPersonWithDni(dni)) {
      throw new BadRequestException(DNI_ALREADY_VERIFIED_MESSAGE);
    }

    const result = await this.verifier.verifyPerson({
      dni,
      name,
      lastName,
      gender: toRenaperGender(input.gender),
      birthDate,
      reference: clerkId,
    });

    const checkedAt = new Date();
    const base = {
      provider: this.verifier.provider,
      method: this.verifier.method,
      ...(result.requestId && { requestId: result.requestId }),
      checkedAt,
    };

    if (result.status === 'coincide') {
      return { ...base, status: 'coincide', verifiedAt: checkedAt };
    }

    if (result.status === 'sin_verificar' && !this.verifier.blocksWhenUnverified) {
      this.logger.warn(
        `Cuenta ${clerkId} registrada sin verificar identidad (${result.outcomeCode}): queda para revisar`,
      );
      return { ...base, status: 'sin_verificar', reason: result.outcomeCode };
    }

    this.logger.warn(
      `Registro bloqueado por verificación de identidad: ${result.status} (${result.outcomeCode}), cuenta ${clerkId}`,
    );
    const message = identityRejectionMessage(result, this.verifier.provider);
    if (result.status === 'sin_verificar') {
      throw new ServiceUnavailableException(message);
    }
    throw new BadRequestException(message);
  }
}
