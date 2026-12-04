import { auth, currentUser } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

/*
Abre el juego Cubito Run (public/cubito-run/) con la cuenta de Soon puesta.

El juego no tiene login propio: si recibe #soon_token=<jwt> en la dirección,
guarda la cuenta (lee `sub` y `name` del jwt, no la firma) y la usa para el
ranking. Acá ese token no da permisos: es sólo para que el juego sepa que hay
cuenta y muestre el nombre. Quién juega lo decide el server con la sesión de
Clerk, que viaja en cada llamada (ver rest/v1/[...path]/route.ts), así que no
hace falta firmarlo ni que venza.
*/

const GAME_PATH = "/cubito-run/";

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** Sólo se vuelve a una página del juego en este mismo sitio. */
function gameUrl(request: NextRequest): URL {
  const origin = request.nextUrl.origin;
  const volver = request.nextUrl.searchParams.get("volver");
  if (volver) {
    try {
      const url = new URL(volver, origin);
      if (url.origin === origin && url.pathname.startsWith(GAME_PATH)) {
        url.hash = "";
        return url;
      }
    } catch {
      // dirección inválida: se va al inicio del juego
    }
  }
  return new URL(`${GAME_PATH}index.html`, origin);
}

/**
 * Redirige al juego. Con sesión de Soon (y onboarding hecho) le pasa la cuenta;
 * sin sesión, si `requireLogin`, manda a iniciar sesión y vuelve; si no, abre
 * el juego sin cuenta (se puede jugar igual, sin ranking).
 */
export async function redirectToGame(request: NextRequest, requireLogin: boolean) {
  const { userId, sessionClaims, redirectToSignIn } = await auth();
  if (!userId && requireLogin) return redirectToSignIn({ returnBackUrl: request.url });

  const target = gameUrl(request);
  const mongoId = sessionClaims?.metadata?.mongoId;
  if (userId && mongoId) {
    const user = await currentUser();
    const name = user?.username || user?.firstName || "Jugador";
    const token = `${base64Url({ alg: "none", typ: "JWT" })}.${base64Url({ sub: String(mongoId), name })}.`;
    target.hash = `soon_token=${encodeURIComponent(token)}`;
  }

  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
