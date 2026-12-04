#!/usr/bin/env node
/*
Conecta el juego Cubito Run (public/cubito-run/index.html) con nuestro backend.

El juego viene ofuscado y preparado para Supabase, con dos constantes en texto
plano que el autor deja vacías:
  const SUPABASE_URL='',SUPABASE_ANON_KEY=''   → a dónde pide el ranking
  const _0x....='';let _0x....=!!![]||!!(SUPABASE_URL&&SUPABASE_ANON_KEY)
                                               → a dónde manda "Ingresar con Soon"
Este script las completa con nuestras rutas: /api/cubito-run (que reenvía al
server, module_game/cubitoRun) y /api/cubito-run/ingreso. La clave "anon" no se
usa, pero tiene que tener algo para que el juego prenda el ranking.

Correrlo cada vez que se reemplaza la carpeta del juego por una versión nueva:
  node scripts/cubito-run-config.mjs            (desde client/)
Se puede correr de nuevo sin problema. Si el formato del juego cambió y no
encuentra las constantes, falla sin tocar nada.
*/
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const API_URL = "/api/cubito-run";
const ANON_KEY = "soon";
const LOGIN_URL = "/api/cubito-run/ingreso?volver=";

const file =
  process.argv[2] ?? fileURLToPath(new URL("../public/cubito-run/index.html", import.meta.url));

let html = readFileSync(file, "utf8");

function replaceOnce(pattern, replacement, label) {
  const matches = html.match(new RegExp(pattern.source, "g")) ?? [];
  if (matches.length !== 1) {
    console.error(
      `No encontré ${label} (${matches.length} coincidencias). ¿Cambió el formato del juego? No se modificó nada.`
    );
    process.exit(1);
  }
  html = html.replace(pattern, replacement);
}

replaceOnce(
  /const SUPABASE_URL='[^']*',SUPABASE_ANON_KEY='[^']*'/,
  `const SUPABASE_URL='${API_URL}',SUPABASE_ANON_KEY='${ANON_KEY}'`,
  "SUPABASE_URL / SUPABASE_ANON_KEY"
);
replaceOnce(
  /const (_0x[0-9a-f]+)='[^']*';(let _0x[0-9a-f]+=!!!\[\]\|\|!!\(SUPABASE_URL&&SUPABASE_ANON_KEY\))/,
  `const $1='${LOGIN_URL}';$2`,
  "la URL de ingreso con Soon"
);

writeFileSync(file, html);
console.log(`Cubito Run conectado a ${API_URL} (ingreso: ${LOGIN_URL}) en ${file}`);
