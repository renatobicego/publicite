import { ArcaPersona } from 'src/contexts/module_shared/arca/arca.padron-a13';
import { IdentityCheckResult } from '../../domain/identity.verification.types';

/** Lo que declaró quien se registra. */
export interface DeclaredIdentity {
  dni: string;
  name: string;
  lastName: string;
  birthDate: string; // YYYY-MM-DD
}

/**
 * Palabras que no alcanzan solas para decir que un nombre coincide: si no, "DE"
 * de "DE LA FUENTE" coincidiría con "DE LA TORRE".
 */
const PARTICLES = new Set([
  'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'E', 'DA', 'DO', 'DOS', 'DAS',
  'DI', 'VON', 'VAN', 'DER', 'SAN', 'SANTA',
]);

/** Mayúsculas, sin tildes ni signos y con espacios simples. La Ñ queda como N. */
export function normalizeName(value: string | undefined | null): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .trim();
}

/** Palabras que cuentan para comparar: sin partículas ni letras sueltas. */
export function significantWords(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((word) => word.length >= 2 && !PARTICLES.has(word));
}

/** `short` es `long` con una letra de menos. */
function isOneDeletion(long: string, short: string): boolean {
  if (long.length !== short.length + 1) return false;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < long.length && j < short.length) {
    if (long[i] === short[j]) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      i++;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * ¿La palabra que escribió la persona aparece en el texto de ARCA?
 *
 * ARCA pierde caracteres especiales: "HÖLLMAYER" puede venir como "H LLMAYER"
 * (la letra pasa a ser un espacio) o "HLLMAYER" (desaparece). En palabras de 4
 * letras o más se tolera hasta 2 letras cambiadas por espacio, o 1 de menos.
 */
export function wordMatches(word: string, arcaNormalized: string): boolean {
  const arcaWords = arcaNormalized.split(' ').filter(Boolean);
  if (arcaWords.includes(word)) return true;
  if (word.length < 4) return false;

  for (let start = 0; start + word.length <= arcaNormalized.length; start++) {
    if (start > 0 && arcaNormalized[start - 1] !== ' ') continue;
    const end = start + word.length;
    if (end < arcaNormalized.length && arcaNormalized[end] !== ' ') continue;
    let gaps = 0;
    let ok = true;
    for (let k = 0; k < word.length; k++) {
      const c = arcaNormalized[start + k];
      if (c === word[k]) continue;
      if (c === ' ' && gaps < 2) {
        gaps++;
        continue;
      }
      ok = false;
      break;
    }
    if (ok && gaps > 0) return true;
  }

  return arcaWords.some((w) => w.length >= 3 && isOneDeletion(word, w));
}

/**
 * ¿Coincide un campo (nombre o apellido)? Alcanza con una palabra. También
 * acepta el campo entero sin espacios ("D'Angelo" = "DANGELO").
 */
export function fieldMatches(declared: string, arcaValue: string): boolean {
  const declaredNorm = normalizeName(declared);
  const arcaNorm = normalizeName(arcaValue);
  if (!declaredNorm || !arcaNorm) return false;
  if (declaredNorm.replace(/ /g, '') === arcaNorm.replace(/ /g, '')) return true;
  return significantWords(declaredNorm).some((word) => wordMatches(word, arcaNorm));
}

/** Fecha de ARCA como `YYYY-MM-DD`, tomada del texto (sin pasar por `Date`). */
export function arcaDate(value: string | undefined): string | null {
  if (!value) return null;
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

export type PersonaComparison =
  | 'coincide'
  | 'fallecida'
  | 'nombre_distinto'
  | 'apellido_distinto'
  | 'fecha_distinta';

/** Compara lo declarado con una persona del padrón. */
export function comparePersona(
  declared: DeclaredIdentity,
  persona: ArcaPersona,
): PersonaComparison {
  if (persona.fechaFallecimiento) return 'fallecida';

  // Registros viejos traen todo en `apellido` y el nombre vacío (o al revés).
  const nameTarget = persona.nombre || persona.apellido || '';
  const lastNameTarget = persona.apellido || persona.nombre || '';
  if (!fieldMatches(declared.lastName, lastNameTarget)) return 'apellido_distinto';
  if (!fieldMatches(declared.name, nameTarget)) return 'nombre_distinto';

  const arcaBirth = arcaDate(persona.fechaNacimiento);
  const declaredBirth = String(declared.birthDate ?? '').slice(0, 10);
  if (arcaBirth && declaredBirth && arcaBirth !== declaredBirth) return 'fecha_distinta';

  return 'coincide';
}

const digits = (value: string | undefined) =>
  String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');

/**
 * Decide con todas las personas que ARCA asoció al DNI (puede haber más de un
 * CUIT/CUIL). Alcanza con que una coincida.
 *
 * `incomplete`: alguna consulta falló o quedaron ids sin consultar; si ninguna
 * coincide, no se puede decir que no corresponde (la que faltó podría ser) y
 * queda `sin_verificar`.
 */
export function evaluateArcaPersonas(
  declared: DeclaredIdentity,
  personas: ArcaPersona[],
  { incomplete }: { incomplete: boolean },
): IdentityCheckResult {
  const dni = digits(declared.dni);
  const relevant = personas.filter(
    (p) => !p.numeroDocumento || digits(p.numeroDocumento) === dni,
  );

  if (relevant.length === 0) {
    return {
      status: 'sin_verificar',
      outcomeCode: incomplete ? 'arca_error' : 'dni_no_encontrado',
    };
  }

  const comparisons = relevant.map((p) => comparePersona(declared, p));
  if (comparisons.includes('coincide')) {
    return { status: 'coincide', outcomeCode: 'coincide' };
  }
  if (incomplete) {
    return { status: 'sin_verificar', outcomeCode: 'arca_error' };
  }
  if (comparisons.includes('fallecida')) {
    return { status: 'no_coincide', outcomeCode: 'fallecida' };
  }
  return { status: 'no_coincide', outcomeCode: comparisons[0] };
}
