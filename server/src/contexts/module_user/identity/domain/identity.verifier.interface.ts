import {
  IdentityCheckResult,
  IdentityMethod,
  IdentityProvider,
  PersonIdentityInput,
} from './identity.verification.types';

/**
 * Puerto hacia el proveedor (ARCA, Didit o el simulado de QA). Nunca lanza:
 * si no puede verificar devuelve `sin_verificar`.
 */
export interface IdentityVerifierInterface {
  readonly provider: IdentityProvider;
  readonly method: IdentityMethod;
  /**
   * Si `sin_verificar` bloquea el alta. Didit sí (decisión del 19/11: "si RENAPER
   * no responde, el usuario reintenta"); ARCA no (queda marcado para revisar).
   */
  readonly blocksWhenUnverified: boolean;
  verifyPerson(input: PersonIdentityInput): Promise<IdentityCheckResult>;
}

/** Cuenta los intentos de verificación por cuenta de Clerk. */
export interface IdentityAttemptsRepositoryInterface {
  /** Suma un intento y devuelve cuántos lleva en la ventana actual. */
  registerAttempt(clerkId: string, windowMs: number): Promise<number>;
}

export const IDENTITY_VERIFIER = 'IdentityVerifierInterface';
export const IDENTITY_VERIFICATION_SERVICE = 'IdentityVerificationServiceInterface';
export const IDENTITY_ATTEMPTS_REPOSITORY = 'IdentityAttemptsRepositoryInterface';
