-- 🏷️ Cubito Run (Soonpublicité) — nicks reservados con la cuenta Soon + ranking por nick
-- Pegar en Supabase → SQL Editor → Run. Se puede volver a ejecutar sin perder datos.
--
-- Cómo funciona:
--   · La web de Soon (soonpublicite.com) firma un token (JWT HS256) para el usuario que ingresó:
--       { "sub": "<id del usuario en Soon>", "name": "<nombre para mostrar>", "exp": <vencimiento, en segundos> }
--     con un SECRETO que comparte solo con este Supabase (nunca va en el juego).
--   · El juego manda ese token a estas funciones; acá se verifica la firma, así nadie puede hacerse pasar por otro.
--   · Cada usuario de Soon reserva hasta 3 nicks. Un nick no se puede repetir ni «copiar»: se compara normalizado
--     (sin mayúsculas, acentos, espacios, puntos ni guiones, y con 0→o, 1→i, l→i, 3→e, 4→a, 5→s, 7→t, 8→b, @→a, $→s).
--   · Solo los nicks reservados entran al ranking; cada nick guarda su MEJOR resultado.
--   · Un nick se puede soltar: sale del ranking y otro lo puede reservar recién 30 días después.
--
-- Después de correr esto, cargar el secreto (una sola vez):
--   insert into public.config_privada (clave, valor) values ('soon_jwt_secreto', 'EL-SECRETO-COMPARTIDO-CON-LA-WEB-DE-SOON')
--   on conflict (clave) do update set valor = excluded.valor;

create extension if not exists pgcrypto with schema extensions;

-- 🔒 configuración privada: con seguridad de filas y sin políticas, nadie la lee desde afuera
create table if not exists public.config_privada (
  clave text primary key,
  valor text not null
);
alter table public.config_privada enable row level security;

-- ✂️ normalización del nick (la misma que usa el juego)
create or replace function public.nick_norm(p text)
returns text
language sql
immutable
as $$
  select regexp_replace(
           translate(lower(coalesce(p, '')),
                     'áàäâãéèëêíìïîóòöôõúùüûñç0134578@$l',
                     'aaaaaeeeeiiiiooooouuuuncoieastbasi'),
           '[^a-z0-9]', '', 'g');
$$;

-- ✅ forma válida: 3 a 16 caracteres; letras, números, espacio, punto o guion; con al menos 3 letras o números
create or replace function public.nick_valido(p text)
returns boolean
language sql
immutable
as $$
  select char_length(trim(coalesce(p, ''))) between 3 and 16
     and trim(p) ~ '^[[:alnum:]áéíóúüñÁÉÍÓÚÜÑ ._-]+$'
     and char_length(public.nick_norm(p)) >= 3;
$$;

-- 🔑 verifica el token de Soon y devuelve el id del usuario (solo la usan las funciones de abajo)
create or replace function public.soon_usuario(p_token text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  partes  text[];
  secreto text;
  firma   text;
  b64     text;
  datos   jsonb;
begin
  select valor into secreto from public.config_privada where clave = 'soon_jwt_secreto';
  if secreto is null then raise exception 'Falta configurar el secreto de Soon'; end if;
  partes := string_to_array(coalesce(p_token, ''), '.');
  if array_length(partes, 1) is distinct from 3 then raise exception 'Tu sesión de Soon no es válida'; end if;
  firma := translate(encode(hmac(partes[1] || '.' || partes[2], secreto, 'sha256'), 'base64'), E'+/=\n', '-_');
  if firma <> partes[3] then raise exception 'Tu sesión de Soon no es válida'; end if;
  b64 := translate(partes[2], '-_', '+/');
  b64 := b64 || repeat('=', (4 - char_length(b64) % 4) % 4);
  datos := convert_from(decode(b64, 'base64'), 'utf8')::jsonb;
  if (datos->>'exp') is not null and (datos->>'exp')::bigint < extract(epoch from now()) then
    raise exception 'Tu sesión de Soon venció: volvé a ingresar';
  end if;
  if coalesce(datos->>'sub', '') = '' then raise exception 'Tu sesión de Soon no es válida'; end if;
  return datos->>'sub';
end;
$$;
revoke execute on function public.soon_usuario(text) from public, anon, authenticated;

-- 🏷️ nicks reservados (no se expone a quién pertenece cada uno)
create table if not exists public.nicks (
  nick_norm text primary key,
  nick      text not null,
  usuario   text not null,
  creado    timestamptz not null default now()
);
alter table public.nicks add column if not exists liberado timestamptz;   -- 🔓 cuando el dueño lo suelta: otro lo puede usar 30 días después
create index if not exists nicks_usuario_idx on public.nicks (usuario);
alter table public.nicks enable row level security;

-- 🏆 ranking por nick (lectura pública; se escribe solo por la función)
create table if not exists public.ranking_nicks (
  nick_norm   text primary key references public.nicks (nick_norm) on delete cascade,
  nick        text not null,
  puntos      integer not null default 0 check (puntos >= 0),
  nivel       integer not null default 1,
  tiempo      integer not null default 0,
  actualizado timestamptz not null default now()
);
create index if not exists ranking_nicks_orden_idx on public.ranking_nicks (puntos desc, tiempo asc);
alter table public.ranking_nicks enable row level security;
drop policy if exists "ranking nicks lectura publica" on public.ranking_nicks;
create policy "ranking nicks lectura publica" on public.ranking_nicks for select using (true);
grant select on public.ranking_nicks to anon, authenticated;

-- ¿está libre? (true también si no existe; el juego lo pregunta mientras se escribe)
create or replace function public.nick_disponible(p_nick text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.nick_valido(p_nick)
     and not exists (select 1 from public.nicks where nick_norm = public.nick_norm(p_nick)
                       and (liberado is null or liberado > now() - interval '30 days'));
$$;

-- mis nicks (los del usuario de Soon del token)
create or replace function public.mis_nicks(p_token text)
returns table (nick text)
language plpgsql
security definer
set search_path = public
as $$
declare v_u text := public.soon_usuario(p_token);
begin
  return query select n.nick from public.nicks n where n.usuario = v_u and n.liberado is null order by n.creado;
end;
$$;

-- reservar un nick (hasta 3 por usuario)
create or replace function public.reservar_nick(p_token text, p_nick text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_u    text := public.soon_usuario(p_token);
  v_norm text := public.nick_norm(p_nick);
  v_due  text;
  v_lib  timestamptz;
begin
  if not public.nick_valido(p_nick) then raise exception 'Nick inválido: de 3 a 16 letras o números'; end if;
  perform pg_advisory_xact_lock(hashtext('cubito_nicks:' || v_u));
  select usuario, liberado into v_due, v_lib from public.nicks where nick_norm = v_norm;
  if v_due = v_u and v_lib is null then return; end if;
  if v_due is not null and v_due <> v_u and (v_lib is null or v_lib > now() - interval '30 days') then
    raise exception '%', case when v_lib is null then 'Ese nick ya es de otro jugador' else 'Ese nick se soltó hace poco: queda libre 30 días después' end;
  end if;
  if (select count(*) from public.nicks where usuario = v_u and liberado is null) >= 3 then raise exception 'Ya tenés 3 nicks reservados'; end if;
  delete from public.nicks where nick_norm = v_norm;   -- el que estaba suelto (propio, o de otro hace más de 30 días)
  insert into public.nicks (nick_norm, nick, usuario) values (v_norm, trim(p_nick), v_u);
exception when unique_violation then
  raise exception 'Ese nick ya es de otro jugador';
end;
$$;

-- guardar el puntaje de un nick propio (queda el MEJOR: más puntos; con los mismos puntos, menos tiempo)
create or replace function public.guardar_puntaje_nick(p_token text, p_nick text, p_puntos integer, p_nivel integer, p_tiempo integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_u    text := public.soon_usuario(p_token);
  v_norm text := public.nick_norm(p_nick);
  v_nick text;
begin
  select nick into v_nick from public.nicks where nick_norm = v_norm and usuario = v_u and liberado is null;
  if v_nick is null then raise exception 'Ese nick no es tuyo'; end if;
  if p_puntos < 0 or p_puntos > 3000000 then raise exception 'puntaje inválido'; end if;   -- tope anti-trampa básico
  if p_nivel < 1 or p_nivel > 100 or p_tiempo < 0 then raise exception 'datos inválidos'; end if;
  insert into public.ranking_nicks as r (nick_norm, nick, puntos, nivel, tiempo)
  values (v_norm, v_nick, p_puntos, p_nivel, p_tiempo)
  on conflict (nick_norm) do update
    set puntos = excluded.puntos, nivel = excluded.nivel, tiempo = excluded.tiempo, nick = excluded.nick, actualizado = now()
    where excluded.puntos > r.puntos or (excluded.puntos = r.puntos and excluded.tiempo < r.tiempo);
end;
$$;

-- soltar un nick propio: sale del ranking y otro lo puede reservar 30 días después
create or replace function public.soltar_nick(p_token text, p_nick text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_u text := public.soon_usuario(p_token);
begin
  update public.nicks set liberado = now() where nick_norm = public.nick_norm(p_nick) and usuario = v_u and liberado is null;
  if not found then raise exception 'Ese nick no es tuyo'; end if;
  delete from public.ranking_nicks where nick_norm = public.nick_norm(p_nick);
end;
$$;

grant execute on function public.soltar_nick(text, text) to anon, authenticated;
grant execute on function public.nick_disponible(text) to anon, authenticated;
grant execute on function public.mis_nicks(text) to anon, authenticated;
grant execute on function public.reservar_nick(text, text) to anon, authenticated;
grant execute on function public.guardar_puntaje_nick(text, text, integer, integer, integer) to anon, authenticated;
