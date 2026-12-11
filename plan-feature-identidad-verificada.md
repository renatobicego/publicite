# Plan — Identidad verificada al registrarse

> **Historia.**
> - **19/11/2026:** se implementó con **Didit** (DNI + sexo + fecha contra RENAPER, USD 0,20 por consulta).
>   Si no aprueba **o Didit no responde**, se bloquea el registro.
> - **09/12/2026:** se suma **ARCA, padrón A13** (gratis, con certificado propio). Compara DNI, nombre,
>   apellido y fecha de nacimiento. Si ARCA no responde, el registro **sigue** y la cuenta queda marcada
>   para revisar. Didit queda como alternativa (`IDENTITY_PROVIDER=didit`) hasta confirmar ARCA en prod.
>
> **Estado:** en producción con ARCA desde el 11/12/2026 (certificado de la empresa, vence el 10/12/2028).
> Verificado contra ARCA real con el CUIT propio; falta la primera consulta con el DNI de una persona (§7).

---

## 1. Resultados

| Resultado | Cuándo (ARCA) | Qué pasa |
|---|---|---|
| `coincide` | El DNI existe y coinciden al menos un nombre y un apellido, y la fecha si ARCA la trae | Se crea la cuenta con `identityVerification.status = 'coincide'` y `verifiedAt` |
| `no_coincide` | El DNI existe pero los datos no corresponden, o la persona figura fallecida | **No se crea** (400). Mensaje genérico: no dice qué dato falló ni que figura fallecida |
| `sin_verificar` | ARCA no responde, error, certificado, DNI no encontrado | **Se crea igual** con `status = 'sin_verificar'` y `reason`, para revisar |

Con **Didit** los estados son los mismos, pero `sin_verificar` sigue bloqueando (503), como se decidió el 19/11.

**Qué ve el cliente:** sólo el alta o el mensaje de error. `coincide` y `sin_verificar` responden igual
(el id de la cuenta), así no se puede saber si un DNI existe en ARCA. Nunca recibe datos de ARCA.

## 2. Reglas

- **Sólo personas.** Las empresas y las cuentas anteriores no se verifican.
- **Sólo el DNI de quien se registra.** `POST /user/personal` y `/user/business` exigen el token de Clerk
  y que el `clerkId` del body sea el del token (`ClerkSignupGuard`). Antes eran públicos.
- **Tope de intentos:** 5 consultas por cuenta de Clerk cada 24 h (`IDENTITY_MAX_ATTEMPTS_PER_DAY`).
  Al pasarlo: 429. Colección `identityverificationattempts` (sólo `clerkId`, conteo y vencimiento; TTL).
- **Un DNI verificado es una sola cuenta.** Se revisa antes de consultar y lo garantiza el índice único
  parcial sobre `dni` (sólo usuarios con `identityVerification.verifiedAt`). `sin_verificar` no lo tiene.
- **Qué se guarda:** `{ provider, method, status, reason?, requestId?, checkedAt, verifiedAt? }`. Nada de
  lo que devuelve ARCA (ni nombre, ni domicilio, ni actividad, ni CUIT). El subdocumento es `select: false`.
- **Logs:** estado, motivo, duración y `clerkId`. Nunca DNI, nombres, token ni sign (tampoco un hash del
  DNI). Los faultstring de ARCA se loguean con los números largos tapados.

## 3. Comparación de nombres (`compareArcaIdentity.ts`)

- Normaliza: mayúsculas, sin tildes ni signos, espacios simples (Ñ → N).
- Alcanza con **una palabra del nombre y una del apellido** (la gente omite segundos nombres o un apellido).
- No cuentan solas las partículas (DE, DEL, LA, Y, SAN…) ni las letras sueltas.
- **Letra perdida:** ARCA pierde caracteres especiales ("HÖLLMAYER" → "H LLMAYER" o "HLLMAYER"). En
  palabras de 4 letras o más se toleran hasta 2 letras cambiadas por espacio, o 1 de menos.
- Acepta el campo entero sin espacios ("D'Angelo" = "DANGELO") y registros viejos con todo en `apellido`.
- **Fecha:** si ARCA la trae, tiene que ser igual. Se compara el `AAAA-MM-DD` del texto (sin pasar por
  `Date`, para no correrla por zona horaria).
- **Varios CUIT/CUIL** para un DNI: se consultan hasta 5 y alcanza con que uno coincida. Si alguno falla y
  ninguno coincide, queda `sin_verificar`.

## 4. Implementación

**Server — `module_shared/arca/`** (genérico, sirve para otros servicios de ARCA):
- `arca.config.ts`: env vars, lectura del certificado y la clave.
- `arca.soap.ts`: POST SOAP 1.1 con timeout de 10 s; los SOAP Fault salen como `ArcaError` clasificado
  (`arca.errors.ts`: caído, timeout, certificado, no autorizado, ticket en uso, token inválido, no existe).
- `arca.wsaa.ts`: TRA (±10 min), firma CMS/PKCS#7 DER con SHA-256 con `node-forge` (equivale a
  `openssl cms -sign -nodetach -binary -md sha256`; verificado con `openssl cms -verify`) y lectura del
  `loginCmsReturn`.
- `arca.ticket.store.ts` + `arca.ticket.mongo.ts`: el ticket (~12 h) se cachea en memoria y en Mongo
  (colección `arcatickets`, un documento por CUIT + servicio), con token y sign cifrados (AES-256-GCM con
  clave derivada de la privada). Se renueva con 5 min de margen. **Lock:** una sola renovación por proceso y
  un lock en Mongo entre instancias de Firebase Functions; la que no lo tiene espera el ticket guardado. Si
  ARCA responde `coe.alreadyAuthenticated`, no se vuelve a pedir por 15 min.
- `arca.padron-a13.ts`: `getIdPersonaListByDocumento`, `getPersona` (sólo nombre, apellido, documento,
  nacimiento y fallecimiento; el resto se descarta) y `dummy`.

**Server — `module_user/identity/`:**
- `ArcaIdentityVerifier` (`infraestructure/adapters/`): lista + personas en paralelo; si el padrón rechaza
  el token, pide otro y reintenta una vez. Nunca lanza.
- `IdentityVerificationService`: formato → DNI ya verificado → tope de intentos → proveedor → decide.
- `identity.providers.ts` elige el proveedor (`getIdentityProvider`): `IDENTITY_MOCK` en QA; si no,
  `IDENTITY_PROVIDER`; si no, **ARCA cuando están CUIT, certificado y clave**, y si no Didit.
- `UserAdapter.createUser` llama a la verificación **antes** de crear nada y le pasa nombre y apellido.

**Cliente:**
- `postUserPerson` / `postUserBusiness` mandan el token de Clerk.
- El onboarding de persona muestra **Nombre** y **Apellido** editables (precargados de Clerk) y los textos
  hablan de "registros oficiales" (sirven para ARCA y Didit).

**Tests** (ninguno llama a ARCA; respuestas SOAP grabadas con datos ficticios en
`module_shared/arca/test/fixtures/`): `arca.soap`, `arca.wsaa` (firma con un certificado autofirmado),
`arca.ticket.store` (memoria y Mongo en memoria: reuso, margen, 10 pedidos simultáneos, dos instancias,
arranque en frío, `alreadyAuthenticated`), `compareArcaIdentity`, `arca.identity.verifier` (éxito, sin
resultados, Fault de token, no autorizado, certificado, timeout, varios CUIT, logs sin datos personales),
`identity.verification`, `identity.attempts.repository` y `clerk.signup.guard`.

## 5. Configuración

| Variable | Dónde | Para qué |
|---|---|---|
| `IDENTITY_VERIFICATION_ENABLED` | server | `true` prende la verificación de personas |
| `IDENTITY_PROVIDER` | server | `arca` / `didit`. Vacío = ARCA si está configurado, si no Didit |
| `IDENTITY_MAX_ATTEMPTS_PER_DAY` | server | Default 5 |
| `ARCA_CUIT_REPRESENTADA` | server | CUIT dueño del certificado (11 dígitos) |
| `ARCA_CERT_BASE64` / `ARCA_KEY_BASE64` | server (prod) | Contenido del `.crt` y del `.key` en base64, una línea. Prioridad sobre las rutas |
| `ARCA_CERT_PATH` / `ARCA_KEY_PATH` | server (local) | Rutas a los archivos, fuera del repo |
| `ARCA_WSAA_URL` / `ARCA_PADRON_A13_URL` | server | Opcionales; por defecto producción |
| `DIDIT_API_KEY` / `DIDIT_API_URL` | server | Didit |
| `IDENTITY_MOCK` | server (sólo `NODE_ENV=qa`) | Sin proveedor: DNI `…00` no coincide, `…01` no encontrado, `…99` caído |
| `NEXT_PUBLIC_IDENTITY_VERIFICATION_ENABLED` | client | Sólo textos del onboarding |

Lista sin valores: `server/.env.example`. El certificado va como variable del `.env.publicite-2bf22` (como
las demás claves del proyecto) para que el deploy no dependa de crear secretos antes; se puede pasar a
Secret Manager más adelante.

**Un solo ticket por certificado.** ARCA no da un ticket nuevo mientras haya otro vigente (12 h). Si el
mismo certificado se usa en prod, en local (base de QA) o con el script de Python, el que llegue segundo
queda en `sin_verificar` hasta que venza el otro. Con ARCA eso no bloquea registros, pero no verifica.

## 6. Para salir a producción

1. **Deploy del cliente primero** (Vercel): manda el token en el alta. Después el server: si se deploya el
   server antes, las altas fallan (403) hasta que llegue el cliente.
2. Con el certificado definitivo, en `server/.env.publicite-2bf22`:
   - `ARCA_CUIT_REPRESENTADA=<CUIT>`
   - `ARCA_CERT_BASE64=` y `ARCA_KEY_BASE64=` (en PowerShell:
     `[Convert]::ToBase64String([IO.File]::ReadAllBytes("ruta\certificado.crt"))`).
   - Sin `IDENTITY_PROVIDER`, el server pasa solo a ARCA. `IDENTITY_VERIFICATION_ENABLED=true` ya está.
3. Deploy de Functions. En el log de arranque: "Verificación de identidad prendida con arca".
4. Probar con un DNI propio (§7). Mientras prod use el certificado, no usar el script de Python ni
   `arca-probar.ts` contra la base de QA.
5. Revisar las cuentas `sin_verificar`: `db.users.find({ 'identityVerification.status': 'sin_verificar' })`.
6. Confirmado ARCA, se puede borrar Didit (adapter, `DIDIT_*`) y su crédito.

## 7. Cómo probar con un DNI real

Desde `server/`, con las rutas del certificado y el CUIT en `.env.qa`:

```
npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts --estado   # estado del padrón (dummy)
npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts --firma    # certificado y clave, sin red
npx ts-node -r tsconfig-paths/register scripts/arca-probar.ts            # pide DNI, nombre, apellido y fecha
```

Muestra sólo `coincide` / `no_coincide` / `sin_verificar` y el motivo. Guarda el ticket en la base del
`.env` usado (QA por defecto): **durante 12 h prod no puede sacar otro con el mismo certificado.** Para
probar con prod ya andando, usar `--env .env.publicite-2bf22` (comparte el ticket de prod) o registrarse
en la app con una cuenta de prueba y borrarla después.

**Si ya hay un ticket vigente** (por ejemplo, el `ticket.json` del script de Python), en vez de esperar a
que venza se carga en la base del entorno: `scripts/arca-probar.ts --importar-ticket <ruta>` (con
`--env .env.publicite-2bf22` para producción). Si el padrón rechaza un ticket, el server pide otro pero no
borra el guardado: si WSAA no da otro, se sigue usando el que había.

## 8. Pendiente

- La forma exacta de algunas respuestas del A13 (el Fault de "no existe", el formato de
  `fechaNacimiento`) sale de la documentación; el código acepta las variantes conocidas. Validarlo con la
  primera consulta real.
- No hay pantalla de admin para las cuentas `sin_verificar` (se consultan en la base).
- El e2e `test/user/CREATE/user.create.e2e-spec.ts` ya no compilaba antes de este cambio; si se arregla,
  tiene que mandar un token de Clerk o reemplazar `ClerkSignupGuard`.
