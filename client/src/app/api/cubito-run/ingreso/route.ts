import { NextRequest } from "next/server";

import { redirectToGame } from "../gameSession";

/*
Botón "Ingresar con mi cuenta Soon" del juego (lo apunta acá
scripts/cubito-run-config.mjs, con ?volver=<página del juego>). Exige sesión:
sin ella manda a iniciar sesión y vuelve. Con sesión, vuelve al juego al
instante con la cuenta puesta. Normalmente no se usa: entrando por /cubito-run
(ver jugar/route.ts) el juego ya abre con la cuenta.
*/
export async function GET(request: NextRequest) {
  return redirectToGame(request, true);
}
