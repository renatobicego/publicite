import { Types } from 'mongoose';

import { CubitoRunError } from '../../domain/entity/cubito-run.error';

/*
Quién juega. El juego está en el mismo sitio que la web (/cubito-run/), así que
cada llamada lleva la sesión de Clerk: la web (client/src/app/api/cubito-run/rest)
la reenvía como token de Clerk y ClerkAuthGuardOptional deja el mongoId en
`userRequestId`. Ése es el usuario; el juego no puede elegir otro.

El juego guarda además su propio "token" (`p_token`, sin firma, lo arma la web
al entrar) sólo para saber que hay cuenta y mostrar el nombre. Si su `sub` no es
el usuario de la sesión (se cambió de cuenta en la web), se rechaza para que el
juego olvide la cuenta vieja: el juego borra su sesión con cualquier error que
diga "sesión".
*/

export const NO_SESSION = 'Iniciá sesión en Soon para jugar con tu cuenta';
export const CHANGED_SESSION =
  'Tu sesión de Soon cambió: volvé a entrar al juego';

function gameTokenUser(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    );
    return typeof payload?.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Devuelve el mongoId de quien juega o tira el error que ve el jugador. */
export function resolvePlayer(
  sessionUserId: unknown,
  gameToken: unknown,
): string {
  if (
    typeof sessionUserId !== 'string' ||
    !Types.ObjectId.isValid(sessionUserId)
  ) {
    throw new CubitoRunError(NO_SESSION);
  }
  const tokenUser = gameTokenUser(gameToken);
  if (tokenUser && tokenUser !== sessionUserId) {
    throw new CubitoRunError(CHANGED_SESSION);
  }
  return sessionUserId;
}
