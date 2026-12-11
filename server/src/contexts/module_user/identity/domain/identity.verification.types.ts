/**
 * Verificación de identidad al registrarse una persona.
 * Proveedores: ARCA (padrón A13) o Didit (RENAPER). Ver
 * `plan-feature-identidad-verificada.md`.
 */

export type IdentityProvider = 'arca' | 'didit' | 'mock';

/** Qué se consultó: el padrón A13 de ARCA o los datos de RENAPER vía Didit. */
export type IdentityMethod = 'padronA13' | 'renaperData';

/** Datos que declara quien se registra. `gender` ya viene en M/F/X. */
export interface PersonIdentityInput {
  dni: string;
  name: string;
  lastName: string;
  gender: 'M' | 'F' | 'X';
  birthDate: string; // YYYY-MM-DD
  reference: string; // clerkId, para seguir la consulta en los logs
}

/**
 * - `coincide`: el DNI existe y los datos corresponden.
 * - `no_coincide`: el DNI existe pero los datos no corresponden (o la persona
 *   figura como fallecida). El registro se bloquea.
 * - `sin_verificar`: no se pudo verificar (proveedor caído, error, DNI no
 *   encontrado). Con ARCA el registro sigue y queda marcado para revisar; con
 *   Didit se bloquea (decisión del 19/11).
 */
export type IdentityCheckStatus = 'coincide' | 'no_coincide' | 'sin_verificar';

export interface IdentityCheckResult {
  status: IdentityCheckStatus;
  /** Motivo, sin datos personales (p. ej. `dni_no_encontrado`, `arca_no_responde`). */
  outcomeCode: string;
  requestId?: string;
}

/**
 * Lo que se guarda en `User.identityVerification`. Nada de lo que devuelve el
 * proveedor (nombre, domicilio, CUIT…): sólo el resultado y las fechas.
 */
export interface IdentityVerificationRecord {
  provider: IdentityProvider;
  method: IdentityMethod;
  status: 'coincide' | 'sin_verificar';
  /** Sólo en `sin_verificar`: por qué no se pudo verificar. */
  reason?: string;
  requestId?: string;
  checkedAt: Date;
  /** Sólo en `coincide`. Lo usa el índice único de DNI verificado. */
  verifiedAt?: Date;
}
