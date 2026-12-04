import { randomInt } from 'crypto';

/*
Reglas de nicks y nombres de equipo de Cubito Run. Son las mismas que traían los
SQL de Supabase del juego (cubito-run-v1.2/extras/supabase), que el juego también
aplica de su lado: si cambian, se cambian en los dos.
*/

// Letras que se parecen se cuentan como la misma: «Cub1to» choca con «Cubito».
const NORM_FROM = 'áàäâãéèëêíìïîóòöôõúùüûñç0134578@$l';
const NORM_TO = 'aaaaaeeeeiiiiooooouuuuncoieastbasi';
const NORM_MAP = new Map<string, string>(
  [...NORM_FROM].map((char, index) => [char, NORM_TO[index]]),
);

/** Nick normalizado: sin mayúsculas, acentos, espacios ni signos, y con 0→o, 1→i, l→i, etc. */
export function nickNorm(value: unknown): string {
  const lower = String(value ?? '').toLowerCase();
  let result = '';
  for (const char of lower) result += NORM_MAP.get(char) ?? char;
  return result.replace(/[^a-z0-9]/g, '');
}

/** 3 a 16 caracteres; letras, números, espacio, punto o guion; al menos 3 letras o números. */
export function isValidNick(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const length = [...trimmed].length;
  return (
    length >= 3 &&
    length <= 16 &&
    /^[\p{L}\p{N} ._-]+$/u.test(trimmed) &&
    nickNorm(value).length >= 3
  );
}

/** Nombre de equipo: 3 a 24 caracteres, letras, números, espacio, punto o guion. */
export function isValidTeamName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const length = [...trimmed].length;
  return (
    length >= 3 &&
    length <= 24 &&
    /^[\p{L}\p{N} ._-]+$/u.test(trimmed) &&
    value.replace(/[^\p{L}\p{N}]/gu, '').length >= 3
  );
}

// Sin letras ni números que se confunden (0/O, 1/I/L).
const TEAM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Código de 6 letras para sumarse a un equipo (al azar criptográfico: es lo que deja entrar). */
export function generateTeamCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += TEAM_CODE_ALPHABET[randomInt(TEAM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeTeamCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}
