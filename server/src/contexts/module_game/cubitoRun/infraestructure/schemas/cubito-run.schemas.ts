import { Document, Schema, Types } from 'mongoose';

/*
Datos de Cubito Run (ver AGENTS.md). Reemplazan a las tablas de Supabase que traía
el juego: nicks, ranking por nick, equipos (con sus integrantes adentro), ranking
de equipos y partidas en la nube. El usuario es siempre el `_id` de User (el
`sub` del token), para poder cruzar el ranking con los usuarios reales.
*/

export const CUBITO_RUN_MODELS = {
  nick: 'CubitoRunNick',
  nickRanking: 'CubitoRunNickRanking',
  team: 'CubitoRunTeam',
  teamRanking: 'CubitoRunTeamRanking',
  save: 'CubitoRunSave',
} as const;

// ---------- nicks reservados ----------
export interface CubitoRunNickDocument extends Document {
  nickNorm: string;
  nick: string;
  user: Types.ObjectId;
  // Cuando el dueño lo suelta: otro lo puede reservar 30 días después.
  releasedAt: Date | null;
  createdAt: Date;
}

export const CubitoRunNickSchema = new Schema<CubitoRunNickDocument>(
  {
    // Uno por nick normalizado: «Cub1to» y «Cubito» son el mismo.
    nickNorm: { type: String, required: true, unique: true },
    nick: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    releasedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'cubitorunnicks' },
);

// ---------- ranking individual (sólo modo difícil) ----------
export interface CubitoRunNickRankingDocument extends Document {
  nickNorm: string;
  nick: string;
  user: Types.ObjectId;
  puntos: number;
  nivel: number;
  tiempo: number;
}

export const CubitoRunNickRankingSchema = new Schema<CubitoRunNickRankingDocument>(
  {
    nickNorm: { type: String, required: true, unique: true },
    nick: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    puntos: { type: Number, required: true, min: 0 },
    nivel: { type: Number, required: true },
    tiempo: { type: Number, required: true },
  },
  { timestamps: true, collection: 'cubitorunnickrankings' },
);
CubitoRunNickRankingSchema.index({ puntos: -1, tiempo: 1 });

// ---------- equipos ----------
export interface CubitoRunTeamMember {
  nickNorm: string;
  nick: string;
  user: Types.ObjectId;
  captain: boolean;
  joinedAt: Date;
}

export interface CubitoRunTeamDocument extends Document {
  name: string;
  nameNorm: string;
  code: string;
  createdBy: Types.ObjectId;
  members: CubitoRunTeamMember[];
}

const CubitoRunTeamMemberSchema = new Schema<CubitoRunTeamMember>(
  {
    nickNorm: { type: String, required: true },
    nick: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    captain: { type: Boolean, default: false },
    joinedAt: { type: Date, required: true },
  },
  { _id: false },
);

export const CubitoRunTeamSchema = new Schema<CubitoRunTeamDocument>(
  {
    name: { type: String, required: true },
    nameNorm: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    members: { type: [CubitoRunTeamMemberSchema], default: [] },
  },
  { timestamps: true, collection: 'cubitorunteams' },
);
// Un nick está en un solo equipo a la vez. Parcial: un equipo que se queda sin
// integrantes (justo antes de borrarse) no choca con otro vacío.
CubitoRunTeamSchema.index(
  { 'members.nickNorm': 1 },
  {
    unique: true,
    partialFilterExpression: { 'members.nickNorm': { $exists: true } },
  },
);

// ---------- ranking de equipos (modo amigos) ----------
export interface CubitoRunTeamRankingDocument extends Document {
  team: Types.ObjectId;
  name: string;
  integrantes: string;
  puntos: number;
  nivel: number;
  tiempo: number;
}

export const CubitoRunTeamRankingSchema = new Schema<CubitoRunTeamRankingDocument>(
  {
    team: { type: Schema.Types.ObjectId, ref: CUBITO_RUN_MODELS.team, required: true, unique: true },
    name: { type: String, required: true },
    // Los nicks separados por « · », para mostrar.
    integrantes: { type: String, default: '' },
    puntos: { type: Number, required: true, min: 0 },
    nivel: { type: Number, required: true },
    tiempo: { type: Number, required: true },
  },
  { timestamps: true, collection: 'cubitorunteamrankings' },
);
CubitoRunTeamRankingSchema.index({ puntos: -1, tiempo: 1 });

// ---------- partidas en la nube ----------
export interface CubitoRunSaveDocument extends Document {
  nickNorm: string;
  user: Types.ObjectId;
  // El JSON de la partida tal cual lo manda el juego, como texto: así no hay que
  // validar sus claves (Mongo no acepta algunas, como las que empiezan con $).
  data: string;
}

export const CubitoRunSaveSchema = new Schema<CubitoRunSaveDocument>(
  {
    nickNorm: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    data: { type: String, required: true },
  },
  { timestamps: true, collection: 'cubitorunsaves' },
);
