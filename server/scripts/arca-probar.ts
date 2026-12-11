import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { createInterface } from 'readline/promises';

import {
  ARCA_SERVICE_PADRON_A13,
  getArcaCuitRepresentada,
  loadArcaCredentials,
} from '../src/contexts/module_shared/arca/arca.config';
import { ArcaPadronA13Client } from '../src/contexts/module_shared/arca/arca.padron-a13';
import { MongoArcaTicketPersistence } from '../src/contexts/module_shared/arca/arca.ticket.mongo';
import {
  ArcaTicketCipher,
  importArcaTicket,
} from '../src/contexts/module_shared/arca/arca.ticket.store';
import {
  buildTra,
  certificateNotAfter,
  signTra,
} from '../src/contexts/module_shared/arca/arca.wsaa';
import { ArcaIdentityVerifier } from '../src/contexts/module_user/identity/infraestructure/adapters/arca.identity.verifier';

/*
Prueba la verificación de identidad con ARCA con el mismo código del registro,
sin crear ninguna cuenta. Corre desde server/:

  npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts --estado
      Estado del padrón A13 (método dummy, sin credenciales ni datos).
  npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts --firma
      Revisa el certificado y la clave: firma un TRA SIN mandarlo a ARCA.
  npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts
      Pide DNI, nombre, apellido y fecha de nacimiento por teclado (no quedan en
      el historial de la terminal) y muestra sólo el resultado: coincide,
      no_coincide o sin_verificar, con el motivo. Nunca muestra lo que devolvió
      ARCA. La consulta queda registrada en ARCA a nombre del CUIT del certificado.
  npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts --importar-ticket <ticket.json>
      Carga en `arcatickets` un ticket vigente que ya dio WSAA (el ticket.json del
      script de Python: token, sign y vence), para usarlo en vez de pedir otro.

Usa .env.qa (o el archivo de --env <archivo>): ARCA_CUIT_REPRESENTADA, el
certificado y la clave, y DATABASE_URI para guardar el ticket en la colección
`arcatickets`, el mismo lugar que usa el server de ese entorno.

OJO: ARCA da un solo ticket por certificado y dura 12 h. Si lo saca esta prueba
(con la base de QA), producción no puede sacar otro hasta que venza: en ese caso,
importarlo también en producción con --importar-ticket y --env.
*/

const args = process.argv.slice(2);
const envIndex = args.indexOf('--env');
const envFile = envIndex >= 0 ? args[envIndex + 1] : '.env.qa';
dotenv.config({ path: path.resolve(process.cwd(), envFile) });

const consoleLogger: any = {
  log: (m: string) => console.log(`  · ${m}`),
  warn: (m: string) => console.warn(`  ! ${m}`),
  error: (m: string) => console.error(`  ✗ ${m}`),
  debug: () => undefined,
  verbose: () => undefined,
};

async function estado() {
  const status = await new ArcaPadronA13Client().dummy();
  console.log('Padrón A13:', status);
}

function firma() {
  const cuit = getArcaCuitRepresentada();
  console.log(`CUIT representada: ${cuit ? 'cargado' : 'FALTA (11 dígitos)'}`);
  const credentials = loadArcaCredentials();
  const notAfter = certificateNotAfter(credentials.certPem);
  console.log(`Certificado vence: ${notAfter ? notAfter.toISOString().slice(0, 10) : 'no se pudo leer'}`);
  const cms = signTra(buildTra(ARCA_SERVICE_PADRON_A13), credentials);
  console.log(`Firma OK: CMS de ${Buffer.from(cms, 'base64').length} bytes (no se mandó a ARCA).`);
}

async function verificar() {
  const uri = process.env.DATABASE_URI;
  if (!uri) throw new Error(`Falta DATABASE_URI en ${envFile}`);

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const dni = (await rl.question('DNI (sin puntos): ')).trim();
  const name = (await rl.question('Nombre: ')).trim();
  const lastName = (await rl.question('Apellido: ')).trim();
  const birthDate = (await rl.question('Fecha de nacimiento (AAAA-MM-DD): ')).trim();
  rl.close();

  if (!/^\d{7,8}$/.test(dni)) throw new Error('El DNI tiene que tener 7 u 8 dígitos, sin puntos.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) throw new Error('La fecha va como AAAA-MM-DD.');
  if (!name || !lastName) throw new Error('Faltan el nombre o el apellido.');

  await mongoose.connect(uri);
  try {
    const verifier = new ArcaIdentityVerifier(
      consoleLogger,
      new MongoArcaTicketPersistence(mongoose.connection),
    );
    const result = await verifier.verifyPerson({
      dni,
      name,
      lastName,
      gender: 'X',
      birthDate,
      reference: 'script-arca-probar',
    });
    console.log(`\nResultado: ${result.status} (${result.outcomeCode})`);
  } finally {
    await mongoose.disconnect();
  }
}

async function importarTicket(file: string | undefined) {
  if (!file) throw new Error('Falta la ruta del ticket.json.');
  const uri = process.env.DATABASE_URI;
  if (!uri) throw new Error(`Falta DATABASE_URI en ${envFile}`);
  const cuit = getArcaCuitRepresentada();
  if (!cuit) throw new Error('Falta ARCA_CUIT_REPRESENTADA (11 dígitos).');
  const credentials = loadArcaCredentials();

  const raw = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const expires = raw.vence ?? raw.expirationTime ?? raw.expiresAt;
  const ticket = {
    token: String(raw.token ?? ''),
    sign: String(raw.sign ?? ''),
    expiresAt: new Date(expires),
  };

  await mongoose.connect(uri);
  try {
    await importArcaTicket(
      new MongoArcaTicketPersistence(mongoose.connection),
      new ArcaTicketCipher(credentials.keyPem),
      `${cuit}:${ARCA_SERVICE_PADRON_A13}`,
      ticket,
    );
    console.log(`Ticket cargado en la base de ${envFile}; vence ${ticket.expiresAt.toISOString()}.`);
  } finally {
    await mongoose.disconnect();
  }
}

async function main() {
  const importIndex = args.indexOf('--importar-ticket');
  if (importIndex >= 0) return importarTicket(args[importIndex + 1]);
  if (args.includes('--estado')) return estado();
  if (args.includes('--firma')) return firma();
  return verificar();
}

main().catch((error) => {
  console.error(`Error: ${error?.message ?? error}`);
  process.exit(1);
});
