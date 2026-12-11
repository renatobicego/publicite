const MAGAZINES = "/revistas";
const GROUPS = "/grupos";
const PROFILE = "/perfiles";
const CONFIGURATION = "/configuracion";
const POSTS = "/anuncios";
const SERVICES = "/servicios";
const GOODS = "/bienes";
const NEEDS = "/necesidades";
const SUBSCRIPTIONS = "/suscripciones";
const SUSCRIBE = "/suscribirse";
const PACKS = "/packs-publicaciones";
const CREATE = "/crear";
const CREATE_POST = "/crear/anuncio";
const CREATE_PETITION = "/crear/necesidad";
const CREATE_MAGAZINE = "/crear/revista";
const CREATE_GROUP = "/crear/grupo";
const POST_RECENTS = `${POSTS}/recientes`;
const POST_CONTACTS = `${POSTS}/contactos`;
const POST_LIBRE = `${POSTS}/libres`;
const POST_BEST = `${POSTS}/mejor-puntuados`;
const POST_NEXT_TO_EXPIRE = `${POSTS}/proximos-a-vencer`;
const POST_SEUDOBASE = `${POSTS}/seudobase`;
// Espacios publicitarios (radio, TV, vía pública…): `/<slug del medio>` por solapa.
const POST_AD_SPACES = `${POSTS}/espacios-publicitarios`;
const BOARDS = "/pizarras";
const EDIT_POST = "/editar/anuncio";
const EDIT_PETITION = "/editar/necesidad";
const EDIT_MAGAZINE = "/editar/revista";
const EDIT_GROUP = "/editar/grupo";
const FILE_URL = process.env.NEXT_PUBLIC_UPLOADTHING_URL as string;
const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL;
const CUBITO = "/cubito";
// Juego Cubito Run (carpeta estática public/cubito-run/). /cubito-run pasa por
// /api/cubito-run/jugar, que lo abre con la cuenta de Soon si hay sesión.
const CUBITO_RUN = "/cubito-run";
// Juegos en Ciudad Soon (carpeta estática public/juegos-ciudad-soon/).
const JUEGOS_CIUDAD_SOON = "/juegos-ciudad-soon";
const PRODUCTIONS = "/producciones";
// Solapas del explorar de Producciones (como Anuncios Libres / Agenda).
const PRODUCTIONS_LIBRE = "/producciones/libres";
const PRODUCTIONS_CONTACTS = "/producciones/contactos";
const CREATE_PRODUCTION = "/crear/produccion";
const EDIT_PRODUCTION = "/editar/produccion";
const MY_PRODUCTION_TICKETS = "/producciones/mis-tickets";
const ADMIN = "/admin";
const ADMIN_INVOICES = "/admin/facturas";
const ADMIN_PRODUCTION_TICKETS = "/admin/tickets-producciones";
const ADMIN_PRODUCTION_REPORTS = "/admin/denuncias-producciones";
// Pruebas de MercadoPago de la Fase 0 (se borra al terminar las pruebas).
const ADMIN_MP_TEST = "/admin/prueba-mp";
const ADMIN_PLAN_GIFTS = "/admin/regalos";
// Regalo de planes: comprar un regalo y canjear el link.
const GIFT_PLAN = "/regalar";
const REDEEM_GIFT = "/canjear";
const MY_PLAN_GIFTS = "/regalar/mis-regalos";
// Hacete Amigo: el grupo del plan compartido y el link de invitación.
const FRIEND_PLAN = "/hacete-amigo";
const FRIEND_PLAN_JOIN = "/hacete-amigo/unirse";
const FRIEND_PLAN_INFO = "/suscripciones/hacete-amigo";
const NOVELTIES = "/novedades";
export {
  MAGAZINES,
  GROUPS,
  PROFILE,
  CONFIGURATION,
  POSTS,
  SUBSCRIPTIONS,
  PACKS,
  CREATE,
  CREATE_POST,
  CREATE_PETITION,
  CREATE_MAGAZINE,
  POST_CONTACTS,
  CREATE_GROUP,
  SUSCRIBE,
  POST_RECENTS,
  POST_BEST,
  POST_NEXT_TO_EXPIRE,
  POST_SEUDOBASE,
  BOARDS,
  EDIT_POST,
  EDIT_PETITION,
  GOODS,
  EDIT_MAGAZINE,
  EDIT_GROUP,
  FILE_URL,
  socketUrl,
  SERVICES,
  NEEDS,
  POST_LIBRE,
  POST_AD_SPACES,
  CUBITO,
  CUBITO_RUN,
  JUEGOS_CIUDAD_SOON,
  PRODUCTIONS,
  PRODUCTIONS_LIBRE,
  PRODUCTIONS_CONTACTS,
  CREATE_PRODUCTION,
  EDIT_PRODUCTION,
  MY_PRODUCTION_TICKETS,
  ADMIN,
  ADMIN_INVOICES,
  ADMIN_PRODUCTION_TICKETS,
  ADMIN_PRODUCTION_REPORTS,
  ADMIN_MP_TEST,
  ADMIN_PLAN_GIFTS,
  GIFT_PLAN,
  REDEEM_GIFT,
  MY_PLAN_GIFTS,
  FRIEND_PLAN,
  FRIEND_PLAN_JOIN,
  FRIEND_PLAN_INFO,
  NOVELTIES,
};
