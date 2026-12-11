import { isArcaConfigured } from 'src/contexts/module_shared/arca/arca.config';
import { IdentityProvider } from '../domain/identity.verification.types';

/**
 * Configuración de la verificación de identidad (env vars del server).
 *
 * - `IDENTITY_VERIFICATION_ENABLED=true`: verifica el DNI de las cuentas de
 *   persona al registrarse. Default apagado.
 * - `IDENTITY_PROVIDER`: `arca` o `didit`. Sin la variable se usa ARCA si están
 *   cargados `ARCA_CUIT_REPRESENTADA`, el certificado y la clave (ver
 *   `module_shared/arca/arca.config.ts`); si no, Didit (lo de antes).
 * - `IDENTITY_MAX_ATTEMPTS_PER_DAY` (default 5): consultas por cuenta de Clerk
 *   cada 24 h, para que nadie use el registro para probar datos ajenos.
 * - `DIDIT_API_KEY` / `DIDIT_API_URL`: Didit. Con Didit elegido y sin clave, el
 *   registro de personas queda bloqueado (se loguea el error).
 * - `IDENTITY_MOCK=true` (sólo con `NODE_ENV=qa`): no llama a nadie; ver
 *   `MockIdentityVerifier`.
 */
export function isIdentityVerificationEnabled(): boolean {
  return process.env.IDENTITY_VERIFICATION_ENABLED === 'true';
}

export function isIdentityMock(): boolean {
  return process.env.IDENTITY_MOCK === 'true' && process.env.NODE_ENV === 'qa';
}

/** Qué proveedor se usa. El simulado manda en QA. */
export function getIdentityProvider(): IdentityProvider {
  if (isIdentityMock()) return 'mock';
  const chosen = String(process.env.IDENTITY_PROVIDER ?? '').trim().toLowerCase();
  if (chosen === 'arca' || chosen === 'didit') return chosen;
  return isArcaConfigured() ? 'arca' : 'didit';
}

export function getIdentityMaxAttemptsPerDay(): number {
  const value = Number(process.env.IDENTITY_MAX_ATTEMPTS_PER_DAY);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 5;
}

export const IDENTITY_ATTEMPTS_WINDOW_MS = 24 * 60 * 60 * 1000;

export function getDiditApiKey(): string | undefined {
  return process.env.DIDIT_API_KEY || undefined;
}

export function getDiditApiUrl(): string {
  return (process.env.DIDIT_API_URL || 'https://verification.didit.me').replace(/\/+$/, '');
}

export const DIDIT_TIMEOUT_MS = 15000;
