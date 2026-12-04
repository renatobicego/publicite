import { NextRequest } from "next/server";

import { redirectToGame } from "../gameSession";

/*
Entrada al juego desde la web (/cubito-run redirige acá, ver next.config.mjs).
Pública: si hay sesión de Soon, el juego abre con la cuenta puesta, sin tocar
"Ingresar"; si no, abre sin cuenta.
*/
export async function GET(request: NextRequest) {
  return redirectToGame(request, false);
}
