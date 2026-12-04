import { NextRequest, NextResponse } from "next/server";

import { getAuthToken } from "@/services/auth-token";

/*
API del ranking de Cubito Run para el juego (public/cubito-run/index.html).

El juego cree que habla con Supabase: su SUPABASE_URL apunta a /api/cubito-run
(lo pone scripts/cubito-run-config.mjs) y llama a /rest/v1/rpc/<función> y a
/rest/v1/ranking_*. Esta ruta reenvía eso al server
(server/.../module_game/cubitoRun), que guarda todo en Mongo. Es pública (el
ranking se ve sin cuenta); en las funciones (rpc) agrega el token de Clerk de
quien juega, y el server toma de ahí el usuario.
*/

const ALLOWED_PATH = /^(rpc\/[a-z_]{1,40}|ranking_nicks|ranking_equipos)$/;
// La partida más grande que acepta el server son 200 KB.
const MAX_BODY_BYTES = 256 * 1024;

function jsonError(message: string, status: number) {
  return NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function forward(request: NextRequest, path: string[], method: "GET" | "POST") {
  const joined = path.join("/");
  if (!ALLOWED_PATH.test(joined)) return jsonError("Función desconocida", 404);
  if (method === "GET" && joined.startsWith("rpc/")) return jsonError("Función desconocida", 404);
  if (method === "POST" && !joined.startsWith("rpc/")) return jsonError("Función desconocida", 404);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  let body: string | undefined;
  if (method === "POST") {
    // Las funciones actúan con la sesión de quien llama: sólo desde el juego,
    // que está en este mismo sitio.
    const origin = request.headers.get("origin");
    if (origin && origin !== request.nextUrl.origin) return jsonError("Origen no permitido", 403);
    const token = await getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    body = await request.text();
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      return jsonError("La partida es demasiado grande", 413);
    }
  }

  try {
    const response = await fetch(`${process.env.API_URL}/cubito-run/rest/v1/${joined}`, {
      method,
      headers,
      body,
      cache: "no-store",
    });
    return new NextResponse(await response.text(), {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Cubito Run: no se pudo conectar con el server", error);
    return jsonError("No se pudo conectar", 502);
  }
}

export async function GET(request: NextRequest, props: { params: Promise<{ path: string[] }> }) {
  const { path } = await props.params;
  return forward(request, path, "GET");
}

export async function POST(request: NextRequest, props: { params: Promise<{ path: string[] }> }) {
  const { path } = await props.params;
  return forward(request, path, "POST");
}
