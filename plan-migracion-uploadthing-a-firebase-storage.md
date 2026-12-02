# Plan: de UploadThing a Firebase Storage (sólo archivos nuevos)

> **Para:** quien implementa (backend + cliente).
> **Objetivo:** que todo archivo **nuevo** se suba a Firebase Storage. Lo que ya está en UploadThing **no se migra**: se sigue mostrando y borrando desde UploadThing.
> **Verificación:** `npm run build` en `client/` y en `server/`, y `npm run test` en `server/` (ver AGENTS.md §2).
> Al terminar, actualizar **AGENTS.md** (§1, §6.1, §8 y las menciones a UploadThing de §10).

---

## 0. Resumen de la decisión

| Tema | Decisión |
|---|---|
| Dónde se guardan los nuevos | Bucket de Firebase Storage del mismo proyecto donde corre el server (`publicite-2bf22` en prod, `publicite-qa` en QA). |
| Cómo se sube | El **server** (NestJS, con `firebase-admin`, que ya está en `server/package.json`) abre una **sesión de subida reanudable** de Google Cloud Storage y le devuelve la URL de sesión al navegador. El navegador sube los bytes **directo a GCS** con `PUT`. No hay Firebase Auth en el cliente ni hay que configurar Clerk. |
| Qué se guarda en Mongo | Igual que hoy: una **key** (string). Las keys nuevas son el path del objeto y empiezan con `fb/`. Las de UploadThing no tienen `/`. Con eso se sabe de dónde viene cada archivo sin migrar datos ni cambiar schemas. |
| Cómo se muestra | Una sola función `getFileUrl(key)` (cliente) y `resolveFileUrl(key)` (server) que reemplaza a `FILE_URL + key`. Si la key empieza con `fb/`, arma la URL de Firebase; si no, la de UploadThing de siempre. |
| Cómo se borra | Keys `fb/` → mutation del server (con chequeo de permisos). Keys viejas → `UTApi.deleteFiles` como hoy. Un solo punto de entrada en el cliente decide a dónde va cada key. |
| Qué queda de UploadThing | Solamente el **borrado** de archivos viejos (`UTApi` + `UPLOADTHING_TOKEN`) y la variable `NEXT_PUBLIC_UPLOADTHING_URL` para mostrarlos. Se van el FileRouter, la ruta `/api/uploadthing`, el `NextSSRPlugin` y los hooks `useUploadThing`. |

### Por qué sesiones reanudables desde el server y no el SDK de Firebase en el navegador

- La autenticación es Clerk. Usar el SDK de cliente obliga a loguear al usuario también en Firebase Auth (integración Clerk → Firebase, custom tokens, claims con el `mongoId` en las reglas). Es más configuración y otro lugar donde se decide quién puede subir.
- Con la sesión creada por el server, **los permisos, los tipos y los tamaños los decide el server** (como hoy el FileRouter de Next), y el navegador sólo recibe una URL que sirve para subir **un** archivo a **un** path.
- Las sesiones reanudables de GCS aguantan los videos de 8 GB de Mis Producciones (se suben en partes y se pueden retomar si se corta).

---

## 1. Infraestructura (antes de tocar código)

> **Estado al 2026-12-02 — se hizo directo en prod (no en QA):**
> - Bucket `publicite-2bf22.firebasestorage.app`, región **us-central1** (la de las Functions; entra en la capa sin costo de Firebase). La región no se puede cambiar.
> - Reglas de `server/storage.rules` publicadas (`firebase deploy --only storage --project publicite-2bf22`). CORS de `server/storage.cors.json` aplicado al bucket. Probado: lectura pública de `fb/` con CORS OK, fuera de `fb/` 403, escritura anónima 403.
> - La cuenta de servicio de las Functions (`500114394304-compute@…`) ya tiene `roles/editor`, que cubre crear, leer y borrar objetos: no hizo falta tocar IAM.
> - **Variables renombradas:** Firebase Functions no acepta variables que empiecen con `FIREBASE_` (prefijo reservado; el deploy falla). Se usan `FILE_STORAGE_BUCKET`, `FILE_STORAGE_ALLOWED_ORIGINS` y, en el cliente, `NEXT_PUBLIC_FILE_STORAGE_BUCKET`. Cargadas en `server/.env`, `.env.qa`, `.env.publicite-2bf22` y `client/.env.local`. **Falta cargar `NEXT_PUBLIC_FILE_STORAGE_BUCKET` en Vercel.**
> - El ambiente QA (`publicite-qa`) no tiene bucket: el `npm run dev` local también sube al bucket de prod. Las cuentas de servicio de QA no tienen acceso a él.
> - **Credenciales locales:** cuenta de servicio `file-storage-local@publicite-2bf22.iam.gserviceaccount.com` con `roles/storage.objectAdmin` **sólo sobre el bucket** (nada del resto del proyecto). Su clave va fuera del repo y se apunta con `GOOGLE_APPLICATION_CREDENTIALS` en `server/.env.qa` (nunca en `.env` ni en `.env.publicite-*`, que se despliegan). Cada dev genera la suya desde IAM › Cuentas de servicio › Claves. Probado con `firebase-admin`: `createResumableUpload` con `origin`, `PUT` con CORS, `getMetadata` (peso real) y `delete`.

1. **Habilitar Storage** en los proyectos de Firebase de QA y prod (bucket por defecto `<proyecto>.firebasestorage.app` o `<proyecto>.appspot.com`, el que muestre la consola).
2. **Permisos de la cuenta de servicio** de Cloud Functions sobre el bucket:
   - `roles/storage.objectAdmin` (crear sesiones, leer metadata, borrar).
   - `roles/iam.serviceAccountTokenCreator` sobre sí misma **sólo si** se usan URLs firmadas (ver §9, opcional).
3. **Reglas de Storage** (`server/storage.rules`, y sumar `"storage": { "rules": "storage.rules" }` en `server/firebase.json`):
   ```
   rules_version = '2';
   service firebase.storage {
     match /b/{bucket}/o {
       // Lectura pública de lo subido por la app (paridad con UploadThing: URL no adivinable).
       match /fb/{allPaths=**} {
         allow read: if true;
         allow write: if false; // sólo el server (Admin SDK) crea sesiones de subida
       }
       match /{allPaths=**} {
         allow read, write: if false;
       }
     }
   }
   ```
   Las subidas por sesión reanudable creada con el Admin SDK no pasan por las reglas, así que `write: false` no las bloquea.
4. **CORS del bucket** (`server/storage.cors.json`, se aplica con `gcloud storage buckets update gs://<bucket> --cors-file=storage.cors.json`):
   ```json
   [
     {
       "origin": ["https://<dominio-prod>", "https://<dominio-qa>", "http://localhost:3000"],
       "method": ["GET", "HEAD", "PUT"],
       "responseHeader": ["Content-Type", "Content-Length", "Content-Range", "Range", "Location", "x-goog-resumable"],
       "maxAgeSeconds": 3600
     }
   ]
   ```
   Hace falta para: el `PUT` de la subida, y los visores de PDF (pdf.js) y `.docx` (`docx-preview`), que leen el archivo con `fetch` (AGENTS.md §10, "Visores de documentos").
5. **Variables de entorno**

   | Dónde | Variable | Valor |
   |---|---|---|
   | server (`.env.qa`, `.env.publicite-qa`, `.env.publicite-2bf22`) | `FILE_STORAGE_BUCKET` | nombre del bucket |
   | server | `FILE_STORAGE_ALLOWED_ORIGINS` | orígenes del cliente separados por coma (se pasa como `origin` a la sesión para que GCS devuelva CORS en el `PUT`) |
   | server | `FILE_STORAGE_PROVIDER` | `firebase` (default) \| `uploadthing` — interruptor para volver atrás (ver §8) |
   | server | `UPLOADTHING_FILE_URL` | **se mantiene** (archivos viejos) |
   | client (`.env.local` y Vercel/hosting) | `NEXT_PUBLIC_FILE_STORAGE_BUCKET` | nombre del bucket (para armar URLs) |
   | client | `NEXT_PUBLIC_UPLOADTHING_URL`, `UPLOADTHING_TOKEN` | **se mantienen** (mostrar y borrar archivos viejos) |

   En local (`npm run dev`, `NODE_ENV=qa`) el Admin SDK necesita credenciales: `GOOGLE_APPLICATION_CREDENTIALS` apuntando a una cuenta de servicio de **QA** (no commitear el JSON) o `gcloud auth application-default login`. Desplegado en Functions usa las credenciales por defecto.

---

## 2. Formato de las keys nuevas

```
fb/<uso>/<mongoIdDeQuienSube>/<uuid>.<ext>
```

- `uso`: uno de `posts`, `groups`, `credentials`, `productions`, `editor`, `receipts`, `invoices`, `workspace`, `chatbot`, `curriculums`, `novelties` (ver tabla de §3.2).
- `uuid`: `crypto.randomUUID()` sin guiones.
- `ext`: extensión del nombre original en minúsculas, sólo `[a-z0-9]{1,5}`; si no hay, se omite.
- **Ninguna parte del path puede contener el texto `video`** (ni en minúsculas ni en mayúsculas). El cliente detecta videos de Anuncios con `url.includes("video")` (`utils/functions/utils.ts`, `isVideo(url, true)`) y les saca el sufijo con `key.replace("video", "")`, que reemplaza la **primera** aparición. Por eso los usos no se llaman `videos` y la extensión de un video queda `mp4`, `mov`, etc.
- **Se conserva la convención del sufijo `"video"`** para videos (Anuncios, Producciones, bloques de video del editor): la key guardada es `fb/.../<uuid>.mp4video` y el objeto real es `fb/.../<uuid>.mp4`. No cambia nada del resto de la app.
- Detección: `isFirebaseKey(key) = key.startsWith("fb/")`. Una key de UploadThing nunca tiene `/`.

URL pública de un objeto:
```
https://firebasestorage.googleapis.com/v0/b/<bucket>/o/<encodeURIComponent(path)>?alt=media
```
(el path va **entero** codificado, incluidas las `/` → `%2F`).

---

## 3. Backend (NestJS)

Módulo nuevo `server/src/contexts/module_shared/file-storage/` siguiendo el DDD del repo (y la carpeta `infraestructure`, con ese nombre):

```
module_shared/file-storage/
├── domain/
│   ├── file-storage.interface.ts         # FileStorageServiceInterface
│   ├── file-key.ts                       # isFirebaseKey, stripVideoSuffix, buildObjectPath, resolveFileUrl
│   ├── upload-purpose.enum.ts            # UploadPurpose (registerEnumType)
│   └── models_graphql/                   # inputs y responses
├── application/
│   ├── upload-rules.ts                   # tipos y topes por uso (reemplaza al FileRouter)
│   └── file-storage.service.ts
└── infraestructure/
    ├── firebase-storage.adapter.ts       # firebase-admin: sesiones, metadata, borrado
    ├── file-storage.resolver.ts
    └── file-storage.module.ts            # binding por token string 'FileStorageServiceInterface'
```

Registrar `FileStorageModule` en el `AppModule` y exportar el servicio para que lo usen `module_post`, `module_production` y `module_user`.

### 3.1 Inicialización de firebase-admin

- Si ya hay un `initializeApp()` en el bootstrap, reutilizarlo; si no, inicializar en el adapter con `initializeApp({ storageBucket: process.env.FILE_STORAGE_BUCKET })` protegido con `getApps().length`.
- `getStorage().bucket()` para el bucket.

### 3.2 Reglas por uso (reemplazan a `client/src/app/api/uploadthing/core.ts`)

`application/upload-rules.ts`. Mismos topes que hoy, para no cambiar comportamiento:

| `UploadPurpose` | Quién lo usa hoy (ruta de UploadThing) | Tipos | Tope por archivo |
|---|---|---|---|
| `posts` | `useUploadFiles` (anuncios, necesidades, CV), asistente de Cubito (`useChatbot`) — `fileUploader` | imagen, video, audio, PDF | imagen 8 MB, video 32 MB, audio 16 MB, PDF 8 MB |
| `groups` | `useUploadImage` en grupos — `fileUploader` | imagen | 8 MB |
| `credentials` | `useUploadImage` en credencial — `fileUploader` | imagen | 8 MB |
| `curriculums` | `useUploadFiles.uploadCurriculum` — `fileUploader` | PDF, imagen | 8 MB |
| `productions` | `useProductionUpload` — `productionFileUploader` | imagen 64 MB, video **8 GB**, audio 512 MB, PDF y Office/OpenDocument 256 MB (mismos MIME que hoy) | ídem |
| `productionHeaders` | foto de encabezado y estantería (`CreateProductionForm`, `EditProductionForm`, `ShelfEditorModal`) — `fileUploader` | imagen | 8 MB |
| `editor` | `BlockEditor` (imagen, audio, video, grilla de fotos) — `fileUploader` | imagen, video, audio | 8 / 32 / 16 MB |
| `novelties` | `FormBlogPost` (admin) — `fileUploader` | imagen | 8 MB |
| `workspace` | `ReferencesPanel` del Tablero — `fileUploader` | imagen | 8 MB |
| `receipts` | `TicketCheckoutModal` (comprobantes) — `uploadSingleFile` | imagen, PDF | 8 MB |
| `invoices` | `AttachFacturaModal`, `AdminProductionTicketsTable` (admin) — `uploadSingleFile` | PDF, imagen | 8 MB |

`novelties` e `invoices` exigen admin (mismo chequeo que `AdminGuard`). El resto, cualquier usuario logueado.

> Los topes de `productions` son sólo técnicos, igual que hoy: lo que limita es el almacenamiento del plan (AGENTS.md §6.1), que se sigue validando al registrar el archivo.

### 3.3 GraphQL

Todas con `@UseGuards(ClerkAuthGuard)`; el usuario sale de `request.userRequestId` (nunca del input). Resolver → adapter → service, como el resto del repo.

```graphql
enum UploadPurpose { posts groups credentials curriculums productions productionHeaders editor novelties workspace receipts invoices }

input CreateUploadSessionInput {
  purpose: UploadPurpose!
  fileName: String!
  contentType: String!
  size: Float!          # Float: un Int no llega a 8 GB (mismo motivo que ProductionFileRequest.sizeBytes)
}

type UploadSession {
  key: String!          # fb/<uso>/<mongoId>/<uuid>.<ext>  (SIN sufijo "video")
  uploadUrl: String!    # URL de la sesión reanudable de GCS
  publicUrl: String!
}

type UploadedFile {
  key: String!
  url: String!
  sizeBytes: Float!
  contentType: String!
}

type Mutation {
  createUploadSession(input: CreateUploadSessionInput!): UploadSession!
  confirmUpload(key: String!): UploadedFile!
  # Varias a la vez para no hacer N llamadas al crear un anuncio con 10 fotos.
  createUploadSessions(inputs: [CreateUploadSessionInput!]!): [UploadSession!]!
  confirmUploads(keys: [String!]!): [UploadedFile!]!
  deleteStoredFiles(keys: [String!]!): Boolean!
}
```

**`createUploadSession`**
1. Valida `purpose` (admin si corresponde), `contentType` contra la lista del uso y `size` contra el tope del tipo. Error en español: `"El archivo supera el tamaño máximo permitido"` / `"Tipo de archivo no soportado"` (son los textos que muestra hoy `useProductionUpload`).
2. Arma el path (§2) con `crypto.randomUUID()`.
3. `bucket.file(path).createResumableUpload({ origin, metadata: { contentType, metadata: { uploadedBy: mongoId, purpose, originalName } } })`. `origin` = el `Origin` del request si está en `FILE_STORAGE_ALLOWED_ORIGINS` (si no, rechazar).
4. Devuelve `{ key, uploadUrl, publicUrl }`.

**`confirmUpload`** (se llama después del `PUT`)
1. La key tiene que ser `fb/` y del usuario (`fb/<uso>/<mongoId>/`).
2. `file.getMetadata()`: lee `size` y `contentType` **reales**.
3. Si el tamaño real supera el tope del uso o el tipo no coincide con el declarado → borra el objeto y responde error. Esto reemplaza al chequeo que hacía UploadThing del lado de ellos (la sesión no puede limitar el tamaño por sí sola).
4. Devuelve `{ key, url, sizeBytes, contentType }`. El `sizeBytes` es el que el cliente manda después en `mediaSizes` y en `uploadFile` (Producciones).

**`deleteStoredFiles`**
- Ignora (sin error) las keys que no son `fb/`: esas las sigue borrando el cliente con UploadThing.
- Le quita el sufijo `video` a cada key (`stripVideoSuffix`, con `endsWith`, no `replace`).
- Borra si quien pide es **quien subió** (segmento `<mongoId>` del path) o es admin (`User.isAdmin` no autoriza: usar el rol de Clerk como `AdminGuard`). Las demás se ignoran y se loguean.
- `file.delete({ ignoreNotFound: true })`.

> Los borrados que hace el **staff** de un blog sobre archivos que subió otra persona (p. ej. un moderador borra la foto que subió otro miembro) no pasan el chequeo de "quien subió". Para esos casos ver §3.4: los borra el server al borrar el ítem.

### 3.4 Cambios en código existente del server

| Archivo | Cambio |
|---|---|
| `module_shared/storage/uploaded-file-size.ts` | Si `isFirebaseKey(key)` → `bucket.file(stripVideoSuffix(key)).getMetadata()` y devolver `size` (confiable, no hace falta HEAD). Si no → el HEAD a UploadThing de hoy. |
| `module_production/.../production.service.ts` (`uploadFile`, ~línea 644) | Sin cambios de lógica: ya usa `fetchUploadedFileSize`. Verificar que una key `fb/` de otro usuario o de otro uso que no sea `productions` se rechace (no se puede registrar en un blog un archivo ajeno). |
| `module_production/.../production.service.ts` (borrado de ítems, carpetas y blog) | **Nuevo:** al borrar un archivo, artículo, carpeta o blog, juntar las keys `fb/` del subárbol (archivos + archivos embebidos en artículos: `data.file.key` y `data.images[].key`) y borrarlas de Firebase **después** de que confirme la transacción (si el borrado del objeto falla, se loguea; no se revierte). Esto también resuelve un hueco de hoy: el cliente no conoce el subárbol de una carpeta y sus archivos quedan huérfanos (`productionMediaCleanup.ts`). Las keys de UploadThing las sigue borrando el cliente como hoy. |
| `module_post/.../post.service.ts` (borrado de anuncio) | **Opcional, recomendado:** mismo criterio, borrar las keys `fb/` de `imagesUrls` y `attachedFiles[].url` al borrar el anuncio. Hoy lo hace el cliente (`services/postsServices.ts`); si se mueve al server, dejar en el cliente sólo las keys viejas. |
| `module_user/user/application/functions/credential.ts` | `UPLOAD_KEY_REGEX` rechaza `/`. Aceptar también `^fb\/credentials\/[a-f0-9]{24}\/[a-f0-9]{32}(\.[a-z0-9]{1,5})?$` y exigir que el `mongoId` del path sea el del usuario. Actualizar `credential.spec.ts`. |
| `module_shared/ai/ai.config.ts` | Sumar `firebasestorage.googleapis.com` a `DEFAULT_ALLOWED_IMAGE_HOSTS` (y, si se usa, `storage.googleapis.com`). Opcional: renombrar `UPLOADTHING_ALLOWED_HOSTS` → `UPLOAD_ALLOWED_IMAGE_HOSTS` leyendo las dos. |
| `module_user/valuacion/application/service/valuacion.service.ts` (~línea 426) | Hoy saca la key con `url.split('/').pop()`, que con una URL de Firebase (`.../o/fb%2Fposts%2F...?alt=media`) devuelve basura. Usar una función `urlToFileKey(url)` en `file-key.ts`: si es URL de Firebase → `decodeURIComponent` del segmento después de `/o/` sin la query; si es de UploadThing → último segmento como hoy. |
| `module_production/.../production.article-sanitize.ts` | Sin cambio de lógica (`key` ya es campo crudo). Actualizar el comentario "Keys de UploadThing". Verificar que `url` de Firebase (`https://...`) pasa el filtro de URLs. |
| Descripciones GraphQL y comentarios que dicen "Key de UploadThing" (`production.request.ts`, `production-item.request.ts`, `production-ticket.*`, `production.response.ts`, `production-community.response.ts`, `production-seudobase.response.ts`, `user.full.grapql.model.ts`, `user.credential.graphql.ts`, `user.schema.ts`, `production-item.schema.ts`, `production-ticket-purchase.schema.ts`, `production.enums.ts`, `user-storage.usage.service.ts`, `attach-factura.input.ts`, `production.resolver.ts`) | Cambiar a "Key del archivo (Firebase Storage; las anteriores, UploadThing)". Regenerar `server/src/schema.gql`. |

### 3.5 Tests del server

- `file-key.spec.ts`: `isFirebaseKey`, `stripVideoSuffix` (una key con `video` sólo al final), `resolveFileUrl` (las dos fuentes), `urlToFileKey`, `buildObjectPath` (nunca contiene `video`, extensión saneada).
- `upload-rules.spec.ts`: tipos y topes por uso; admin en `novelties`/`invoices`.
- `file-storage.service.spec.ts` con el adapter mockeado: `confirmUpload` borra y rechaza si el tamaño real supera el tope; `deleteStoredFiles` ignora keys ajenas y las de UploadThing.
- `credential.spec.ts`: acepta la key `fb/credentials/<suMongoId>/...`, rechaza la de otro usuario.
- `production.collections.spec.ts` / tests de `uploadFile`: el tamaño de una key `fb/` sale de la metadata (adapter mockeado).
- Tests existentes que usan `https://utfs.io/f/abc` siguen pasando (son keys/URLs viejas).

---

## 4. Cliente (Next.js)

### 4.1 Piezas nuevas

**`client/src/utils/functions/fileUrl.ts`**
```ts
const FIREBASE_BUCKET = process.env.NEXT_PUBLIC_FILE_STORAGE_BUCKET as string;
const UPLOADTHING_URL = process.env.NEXT_PUBLIC_UPLOADTHING_URL as string;

export const isFirebaseKey = (key: string) => key.startsWith("fb/");
export const stripVideoSuffix = (key: string) =>
  key.endsWith("video") ? key.slice(0, -"video".length) : key;

/** URL de un archivo a partir de su key (Firebase o UploadThing). */
export const getFileUrl = (key?: string | null, { video = false } = {}) => {
  if (!key) return "";
  const clean = video ? stripVideoSuffix(key) : key;
  return isFirebaseKey(clean)
    ? `https://firebasestorage.googleapis.com/v0/b/${FIREBASE_BUCKET}/o/${encodeURIComponent(clean)}?alt=media`
    : `${UPLOADTHING_URL}${clean}`;
};
```

**Cadena Action → Service → GraphQL** (patrón del repo, AGENTS.md §7):
- `graphql/fileStorageQueries.ts`: `createUploadSessions`, `confirmUploads`, `deleteStoredFiles`.
- `services/fileStorageServices.ts`: con `getAuthToken()` / `getApiContext()`.
- `app/server/fileStorageActions.ts` (`"use server"`): `createUploadSessionsAction`, `confirmUploadsAction`, `deleteFilesService(keys)`.

**`app/server/fileStorageActions.ts` → `deleteFilesService` (reemplaza a `app/server/uploadThing.ts`)**
- Mismo nombre y firma para que el cambio en los ~15 lugares que lo llaman sea sólo el import.
- Separa las keys: `fb/` → mutation `deleteStoredFiles`; el resto → `new UTApi().deleteFiles(keys)` como hoy.
- Le quita el sufijo `video` a todas antes de mandar (hoy algunos llamadores lo quitan y otros no).
- Exige sesión de Clerk (`await auth()`); hoy la server action no valida nada y cualquiera podría borrar cualquier key de UploadThing.

**`client/src/utils/hooks/useFileUpload.ts`** (reemplaza a `useUploadThing`)
```ts
type UploadResult = { key: string; url: string; size: number; name: string; type: string };

const { startUpload, isUploading } = useFileUpload(purpose, {
  onUploadProgress?: (percent: number) => void,  // 0–100, del total de archivos
  onUploadError?: (error: { code: "TOO_LARGE" | "BAD_TYPE" | "NETWORK" | "UNKNOWN"; message: string }) => void,
  onClientUploadComplete?: (res: UploadResult[]) => void,
});
// startUpload(files: File[]): Promise<UploadResult[] | undefined>   — NO lanza, igual que useUploadThing
```
- Misma forma que `useUploadThing` (`startUpload` resuelve `undefined` si falla y avisa por `onUploadError`) para que el reemplazo en cada pantalla sea mecánico. `res[i].key`, `res[i].url` y `res[i].size` existen igual que hoy; `ufsUrl` desaparece (usar `url`).
- Flujo: `createUploadSessionsAction` → por cada archivo, subida a `uploadUrl` → `confirmUploadsAction` → resultado con `size` **real** de `confirmUpload`.
- **Subida a la sesión reanudable** (`utils/functions/resumableUpload.ts`):
  - En partes de 8 MiB (múltiplo de 256 KiB) con `XMLHttpRequest` (por el progreso de `upload.onprogress`): `PUT uploadUrl`, headers `Content-Range: bytes <inicio>-<fin>/<total>`. GCS responde `308` mientras faltan partes y `200/201` al terminar.
  - Archivos de ≤ 8 MiB: un solo `PUT` con el archivo entero.
  - Si una parte falla por red: hasta 3 reintentos con espera creciente; antes de reintentar, `PUT` vacío con `Content-Range: bytes */<total>` para saber hasta dónde llegó (header `Range` del `308`) y seguir desde ahí.
  - Los archivos de una misma llamada se suben de a uno (como hoy con varias fotos el progreso es uno solo).
  - Si falla la subida o `confirmUpload`, se borran las keys ya subidas de esa llamada (`deleteFilesService`).
- Mensajes de error iguales a los de hoy (`"El archivo supera el tamaño máximo permitido"`, `"No se pudo subir el archivo"`, `"Error al subir el archivo/imagen: ..."`).
- Validación previa en el cliente de tipo y tamaño con la misma tabla del server (`utils/data/uploadRules.ts`, **duplicada a propósito** como los otros espejos del repo; se cambian juntas) para avisar antes de abrir la sesión.

### 4.2 Reemplazos en el cliente

**A. Mostrar archivos: `FILE_URL + key` → `getFileUrl(key)`** (con `{ video: true }` donde hoy se hace `.replace("video", "")`)

- `utils/data/urls.ts`: quitar `FILE_URL` del export cuando no quede ningún uso (que el build lo confirme).
- `app/(root)/(explorar)/producciones/productionMedia.ts` → `resolveProductionFileUrl` pasa a llamar a `getFileUrl(key, { video: isVideoFile })` (lo usan los visores, tickets y admin).
- `app/(root)/(explorar)/anuncios/[id]/Images.tsx`
- `app/(root)/(explorar)/anuncios/[id]/Data/AccordionData/AttachedFiles.tsx`
- `app/(root)/(explorar)/anuncios/seudobase/components/PostsSeudoBaseTable.tsx`
- `app/(root)/(explorar)/grupos/[id]/(components)/GroupInfo.tsx`
- `app/(root)/crear/anuncio/components/Upload/UploadImages.tsx`
- `app/(root)/crear/grupo/UploadProfileImage.tsx`
- `app/(root)/crear/produccion/components/CreateProductionForm.tsx`
- `app/(root)/editar/anuncio/[id]/ImagePreview.tsx`
- `app/(root)/editar/produccion/[id]/components/EditProductionForm.tsx`
- `app/(root)/cubito/workspace/match/MatchResults.tsx`
- `app/(root)/revistas/[id]/MagazineHeader.tsx`
- `components/Credential/CredentialCard.tsx`
- `components/cards/MagazineCard.tsx`, `PostCard/PostImage.tsx`, `GroupCard.tsx`
- `components/grids/PostGridList.tsx`
- `components/modals/ContactPetition/ContactPetitionCard.tsx`, `ReviewModal/ReviewPost.tsx`
- `components/notifications/postsActivity/PostActivityImage.tsx`, `postsCalification/PostCalificationNotification.tsx`, `groups/GroupImage.tsx`, `contactSeller/NewContactPost.tsx`, `sharedElements/ElementShared.tsx`
- `components/buttons/UsernameAvatar.tsx` (importa `FILE_URL`; revisar si lo usa)
- `app/(root)/(explorar)/perfiles/[id]/(components)/sections/UserInfo.tsx`: el CV usa `https://utfs.io/f/${curriculum.ref}` **hardcodeado** → `getFileUrl(curriculum.ref)`.

Buscar al final que no quede ninguno: `grep -rn "FILE_URL\|utfs.io\|NEXT_PUBLIC_UPLOADTHING_URL" client/src` (sólo debe quedar en `fileUrl.ts`).

**B. Subir: `useUploadThing(ruta)` → `useFileUpload(purpose)`**

| Archivo | Uso |
|---|---|
| `utils/hooks/useUploadFiles.tsx` | `posts` (y `curriculums` en `uploadCurriculum`: abrir un segundo `useFileUpload("curriculums")`) |
| `utils/hooks/useUploadImage.tsx` | recibe el uso por parámetro: `useUploadImage("groups")` en `CreateGroupForm`, `EditGroup`; `useUploadImage("credentials")` en `CredentialEditor`, `CredentialPhotoPrompt`. `OptionsDropdown` (grupos) sólo usa `deleteFile`. |
| `app/(root)/(explorar)/producciones/[id]/components/useProductionUpload.ts` | `productions`. Mantener progreso fino por archivo (hoy `uploadProgressGranularity: "fine"`). |
| `app/(root)/(explorar)/producciones/[id]/components/ShelfEditorModal.tsx` | `productionHeaders` |
| `app/(root)/crear/produccion/components/CreateProductionForm.tsx`, `app/(root)/editar/produccion/[id]/components/EditProductionForm.tsx` | `productionHeaders` |
| `app/(root)/(explorar)/producciones/[id]/components/TicketCheckoutModal.tsx` | `receipts` |
| `app/(root)/admin/invoices/AttachFacturaModal.tsx`, `app/(root)/admin/production-tickets/AdminProductionTicketsTable.tsx` | `invoices`. Hoy guardan `ufsUrl ?? url` como `facturaUrl` → guardar `res[0].url`. |
| `components/BlockEditor/BlockEditor.tsx` | `editor`. Sigue guardando `{ url, key }` en los bloques; el video sigue con `` `${key}video` ``. **Recomendado:** al mostrar un bloque, resolver la URL desde la `key` con `getFileUrl` (y usar `url` sólo si no hay `key`), así no dependemos de la URL guardada. |
| `app/(root)/novedades/admin/[[...id]]/FormBlogPost.tsx` | `novelties` |
| `app/(root)/cubito/workspace/panels/ReferencesPanel.tsx` | `workspace`. Guarda `file.url` y lo manda a la IA → por eso el server tiene que aceptar el host de Firebase (§3.4, `ai.config.ts`). |
| `components/buttons/ChatbotButton/useChatbot.ts` | `posts` (crea el anuncio del asistente con `imagesUrls` y `mediaSizes`) |

**C. Borrar: import de `@/app/server/uploadThing` → `@/app/server/fileStorageActions`**

`useUploadFiles`, `useUploadImage`, `useProductionUpload`, `ShelfEditorModal`, `TicketCheckoutModal`, `FormBlogPost`, `BlockEditor`, `productionMediaCleanup.ts`, `useWorkspace.ts`, `CreateService.tsx`, `useChatbot.ts`, `services/postsServices.ts`. Como `deleteFilesService` ya quita el sufijo `video`, se puede dejar de hacerlo en cada llamador (opcional; hacerlo dos veces no rompe porque se usa `endsWith`).

**D. Quitar UploadThing de la subida**

- Borrar `app/api/uploadthing/core.ts`, `app/api/uploadthing/route.ts`, `utils/uploadThing.ts`.
- `app/(root)/layout.tsx`: quitar `NextSSRPlugin`, `extractRouterConfig` y el import de `ourFileRouter`.
- `proxy.ts`: quitar `"/api/uploadThing"` de las rutas públicas.
- `package.json`: quitar `@uploadthing/react`. **Mantener `uploadthing`** (lo usa `UTApi` para borrar los archivos viejos).
- Comentarios "Key de UploadThing" en `types/userTypes.d.ts`, `types/productionTypes.ts`, `sanitizeBlocks.ts`, `CredentialCard.tsx`, `handleFileSubmission.ts`, tools del `BlockEditor` → "key del archivo".

### 4.3 Lo que no cambia

- Schemas de Mongo y tipos GraphQL de las entidades: siguen siendo strings.
- Sufijo `"video"`, `mediaSizes`, `mergePostMediaSizes`, cupo de almacenamiento (§6.1): igual. El peso de los archivos nuevos sale de `confirmUpload` (real) en vez del que devolvía UploadThing.
- Compresión de imágenes (`browser-image-compression`) en Anuncios y donde ya se hace. Las fotos de un blog siguen sin comprimirse.
- `sanitizeBlocks.ts` / `production.article-sanitize.ts`: `key` sigue siendo campo crudo y la URL de Firebase es `https`.

---

## 5. Orden de trabajo sugerido

1. **Infra en QA** (§1): Storage, reglas, CORS, env vars, credenciales locales.
2. **Server:** módulo `file-storage` + tests (§3.1–3.3, §3.5). `npm run build` y `npm run test`.
3. **Server:** cambios en código existente (§3.4). Regenerar `schema.gql`.
4. **Cliente:** `fileUrl.ts` y reemplazo de todos los `FILE_URL + key` (§4.2 A). Esto se puede subir **solo**, antes que lo demás: con keys viejas se comporta igual que hoy.
5. **Cliente:** `useFileUpload`, `deleteFilesService` nuevo y reemplazo de subidas y borrados (§4.2 B y C).
6. **Cliente:** sacar el FileRouter y `@uploadthing/react` (§4.2 D). `npm run build` y `npm run lint`.
7. Pruebas manuales en QA (§6).
8. Infra en prod (§1) → deploy del server → deploy del cliente (en ese orden: el cliente nuevo necesita las mutations).
9. Actualizar **AGENTS.md** y el glosario si menciona UploadThing.

---

## 6. Pruebas manuales en QA (checklist)

Para cada caso: subir, ver que se muestra, que la key guardada empieza con `fb/`, y borrar (que el objeto desaparezca del bucket).

- [ ] Anuncio: crear con 3 fotos + 1 video + adjunto PDF; ver detalle, tarjeta, grilla, revista, notificaciones. Editar: quitar una foto y sumar otra. Borrar el anuncio.
- [ ] Anuncio rechazado por cupo de almacenamiento: lo recién subido se borra del bucket.
- [ ] Necesidad con adjuntos; CV en Configuración (y "Descargar CV" en el perfil).
- [ ] Asistente de Cubito: crear anuncio con fotos.
- [ ] Grupo: crear con foto, cambiarla (la vieja se borra), borrar grupo.
- [ ] Credencial: subir foto, cambiarla, quitarla.
- [ ] Blog: foto de encabezado, estantería con imagen, subir foto / video grande (≥ 1 GB, cortar la red a mitad y ver que retoma) / audio / PDF (visor pdf.js) / `.docx` (visor) / `.xlsx` (descarga). Mover a carpeta. Borrar archivo, artículo con media embebida, carpeta con contenido y el blog entero: no quedan objetos en el bucket.
- [ ] Blog: archivo que no entra en el espacio libre → aviso antes de subir (dueño) / rechazo del server (grupo) y el objeto se borra.
- [ ] Tickets: comprobantes del comprador; el staff y el admin los ven. Factura del admin.
- [ ] Facturas de suscripción (admin).
- [ ] Novedades (admin) con imágenes.
- [ ] Tablero de trabajo: referencias → generar imagen y Match IA (la IA acepta la URL de Firebase). Valuación → "crear anuncio desde valuación" con las fotos.
- [ ] **Archivos viejos:** anuncios, blogs, grupos y credenciales con keys de UploadThing se siguen viendo y borrando.
- [ ] Un usuario no puede borrar con `deleteStoredFiles` una key `fb/` de otro (respuesta OK, objeto intacto).
- [ ] `createUploadSession` con un video de 9 GB o un `.exe` → rechazado. Declarar 1 KB y subir 50 MB a `posts` → `confirmUpload` lo borra y rechaza.

---

## 7. Riesgos y cómo se cubren

| Riesgo | Mitigación |
|---|---|
| El navegador declara un tamaño falso al abrir la sesión | `confirmUpload` lee la metadata real y borra lo que se pasa del tope; Producciones ya toma el peso real del server (`fetchUploadedFileSize`). |
| Alguien sube con la sesión y nunca confirma (objetos huérfanos) | Regla de ciclo de vida opcional en el bucket o un script periódico que borre objetos de `fb/` con más de 24 h que no estén referenciados. Fase 2; hoy con UploadThing pasa lo mismo. |
| `key.replace("video", "")` y `url.includes("video")` en el cliente | Paths sin el texto `video` (§2) + `stripVideoSuffix` con `endsWith` en el código nuevo. |
| La key nueva tiene `/` y algún validador o URL la rompe | `encodeURIComponent` en `getFileUrl`/`resolveFileUrl`; `credential.ts` actualizado; buscar otros regex de keys (`grep -rn "A-Za-z0-9_-" server/src`). |
| Visores de PDF/Office sin CORS | CORS del bucket (§1.4) incluye `GET`/`HEAD` para los dominios del cliente. |
| Comprobantes y facturas son datos sensibles y quedan con URL pública | Igual que hoy en UploadThing (URL no adivinable). Mejora opcional en §9. |
| Costos de egreso de GCS por video | Revisar en la consola de facturación las primeras semanas; considerar CDN (§9). |

---

## 8. Cómo volver atrás

- **No borrar el FileRouter ni `@uploadthing/react` (paso 6 del §5) hasta que prod lleve 2 semanas estable.** Mientras tanto, `useFileUpload` tiene un fallback a `useUploadThing` detrás de `NEXT_PUBLIC_FILE_STORAGE_PROVIDER` (`firebase` por defecto, `uploadthing` para volver atrás).
- En el server, `FILE_STORAGE_PROVIDER=uploadthing` hace que `createUploadSession` responda un error controlado `UPLOAD_PROVIDER_DISABLED`, para que nadie suba a Firebase mientras se vuelve atrás.
- Las keys `fb/` ya guardadas se siguen viendo aunque se vuelva a UploadThing para las subidas nuevas (`getFileUrl` decide por la key).

---

## 9. Fuera de alcance (posibles fases siguientes)

- Migrar los archivos viejos de UploadThing a Firebase (script: bajar, subir a `fb/legacy/...`, reescribir keys en `posts`, `groups`, `users`, `productions`, `productionitems`, `productionticketpurchases`, `invoices`, bloques de artículos y novedades). Al terminar, dar de baja UploadThing.
- Comprobantes y facturas privados: guardarlos bajo `fb/private/...` (reglas `read: false`) y servirlos con URLs firmadas de corta duración desde una query del server que valide que quien pide es el comprador, el staff del blog o el admin.
- Generar miniaturas de fotos con una Function `onObjectFinalized` para no servir originales de 64 MB en las grillas de Producciones.
- CDN delante del bucket (Cloud CDN / dominio propio) si el egreso sube.
