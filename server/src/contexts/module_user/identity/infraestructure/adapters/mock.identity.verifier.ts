import { Injectable } from '@nestjs/common';

import { IdentityVerifierInterface } from '../../domain/identity.verifier.interface';
import {
  IdentityCheckResult,
  PersonIdentityInput,
} from '../../domain/identity.verification.types';

/**
 * Verificador simulado para QA (`IDENTITY_MOCK=true` + `NODE_ENV=qa`). No llama
 * a ARCA ni a Didit y se comporta como ARCA (`sin_verificar` no bloquea). El
 * final del DNI decide el resultado:
 * - termina en `00` → datos que no coinciden (`no_coincide`);
 * - termina en `01` → DNI no encontrado (`sin_verificar`);
 * - termina en `99` → proveedor caído (`sin_verificar`);
 * - cualquier otro → `coincide`.
 */
@Injectable()
export class MockIdentityVerifier implements IdentityVerifierInterface {
  readonly provider = 'mock' as const;
  readonly method = 'padronA13' as const;
  readonly blocksWhenUnverified = false;

  async verifyPerson(input: PersonIdentityInput): Promise<IdentityCheckResult> {
    const requestId = `mock-${Date.now()}`;
    if (input.dni.endsWith('00')) {
      return { status: 'no_coincide', outcomeCode: 'datos_distintos', requestId };
    }
    if (input.dni.endsWith('01')) {
      return { status: 'sin_verificar', outcomeCode: 'dni_no_encontrado', requestId };
    }
    if (input.dni.endsWith('99')) {
      return { status: 'sin_verificar', outcomeCode: 'arca_no_responde', requestId };
    }
    return { status: 'coincide', outcomeCode: 'coincide', requestId };
  }
}
