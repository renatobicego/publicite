-- 👥 Cubito Run (Soonpublicité) — ranking difícil, equipos de 5 amigos y partidas guardadas en la nube
-- Correr DESPUÉS de 1-ranking.sql y 2-nicks-y-cuenta-soon.sql (usa soon_usuario, nick_norm y la tabla nicks).
-- Pegar en Supabase → SQL Editor → Run. Se puede volver a ejecutar sin perder datos.
--
-- Qué agrega:
--   · El ranking individual queda SOLO para el modo difícil (el servidor rechaza los demás modos).
--   · Equipos: un nick propio crea el equipo con un nombre y recibe un código de 6 letras; hasta 4 amigos más
--     se suman con ese código (cada uno con su propio nick y su cuenta Soon). Un nick está en un solo equipo a la vez.
--     El equipo rankea con su MEJOR partida del modo amigos.
--   · Partidas: cada nick guarda su partida en la nube y la retoma desde otro teléfono o computadora.

-- ===================== 🔥 ranking individual: solo modo difícil =====================
create or replace function public.guardar_puntaje_dificil(p_token text, p_nick text, p_modo text, p_puntos integer, p_nivel integer, p_tiempo integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_modo is distinct from 'dificil' then raise exception 'Solo el modo difícil entra al ranking'; end if;
  perform public.guardar_puntaje_nick(p_token, p_nick, p_puntos, p_nivel, p_tiempo);
end;
$$;
grant execute on function public.guardar_puntaje_dificil(text, text, text, integer, integer, integer) to anon, authenticated;
-- La versión vieja ya no se llama desde afuera (solo a través de la de arriba)
revoke execute on function public.guardar_puntaje_nick(text, text, integer, integer, integer) from public, anon, authenticated;

-- ===================== 👥 equipos =====================
create table if not exists public.equipos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  nombre_norm text not null unique,
  codigo      text not null unique,
  creado_por  text not null,                -- usuario de Soon del capitán (no se expone)
  creado      timestamptz not null default now()
);
alter table public.equipos enable row level security;   -- sin políticas: nadie lee directo

create table if not exists public.equipo_miembros (
  nick_norm text primary key references public.nicks (nick_norm) on delete cascade,   -- un nick, un equipo
  equipo_id uuid not null references public.equipos (id) on delete cascade,
  nick      text not null,
  usuario   text not null,
  capitan   boolean not null default false,
  unido     timestamptz not null default now()
);
create index if not exists equipo_miembros_equipo_idx on public.equipo_miembros (equipo_id);
alter table public.equipo_miembros enable row level security;

create table if not exists public.ranking_equipos (
  equipo_id   uuid primary key references public.equipos (id) on delete cascade,
  nombre      text not null,
  integrantes text not null default '',      -- los nicks, separados por « · » (para mostrar)
  puntos      integer not null default 0 check (puntos >= 0),
  nivel       integer not null default 1,
  tiempo      integer not null default 0,
  actualizado timestamptz not null default now()
);
create index if not exists ranking_equipos_orden_idx on public.ranking_equipos (puntos desc, tiempo asc);
alter table public.ranking_equipos enable row level security;
drop policy if exists "ranking equipos lectura publica" on public.ranking_equipos;
create policy "ranking equipos lectura publica" on public.ranking_equipos for select using (true);
grant select on public.ranking_equipos to anon, authenticated;

-- nombre de equipo: 3 a 24 caracteres, letras, números, espacio, punto o guion
create or replace function public.equipo_valido(p text)
returns boolean language sql immutable as $$
  select coalesce(char_length(trim(p)) between 3 and 24 and trim(p) ~ '^[[:alnum:] ._-]+$'
                  and char_length(regexp_replace(p, '[^[:alnum:]]', '', 'g')) >= 3, false);
$$;

-- el nick tiene que ser del usuario del token
create or replace function public.nick_propio(p_token text, p_nick text)
returns text language plpgsql security definer set search_path = public as $$
declare v_u text := public.soon_usuario(p_token); v_ok boolean;
begin
  select true into v_ok from public.nicks where nick_norm = public.nick_norm(p_nick) and usuario = v_u and liberado is null;
  if v_ok is null then raise exception 'Ese nick no es tuyo'; end if;
  return v_u;
end; $$;
revoke execute on function public.nick_propio(text, text) from public, anon, authenticated;

-- crear un equipo: devuelve el código para pasarles a los amigos
create or replace function public.crear_equipo(p_token text, p_nick text, p_nombre text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_u text := public.nick_propio(p_token, p_nick); v_id uuid; v_cod text;
begin
  if not public.equipo_valido(p_nombre) then raise exception 'Nombre de equipo inválido: de 3 a 24 letras o números'; end if;
  if exists (select 1 from public.equipo_miembros where nick_norm = public.nick_norm(p_nick)) then raise exception 'Ese nick ya está en un equipo: primero salí del otro'; end if;
  loop
    v_cod := upper(substr(translate(encode(gen_random_bytes(6), 'base64'), '+/=01OIl', ''), 1, 6));
    exit when char_length(v_cod) = 6 and not exists (select 1 from public.equipos where codigo = v_cod);
  end loop;
  insert into public.equipos (nombre, nombre_norm, codigo, creado_por) values (trim(p_nombre), public.nick_norm(p_nombre), v_cod, v_u) returning id into v_id;
  insert into public.equipo_miembros (nick_norm, equipo_id, nick, usuario, capitan) values (public.nick_norm(p_nick), v_id, trim(p_nick), v_u, true);
  return v_cod;
exception when unique_violation then
  raise exception 'Ya existe un equipo con ese nombre';
end; $$;

-- sumarse con el código (máximo 5 por equipo)
create or replace function public.unirse_equipo(p_token text, p_nick text, p_codigo text)
returns text language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick); v_id uuid; v_nombre text;
begin
  select id, nombre into v_id, v_nombre from public.equipos where codigo = upper(trim(p_codigo));
  if v_id is null then raise exception 'No hay ningún equipo con ese código'; end if;
  perform pg_advisory_xact_lock(hashtext('cubito_equipo:' || v_id));
  if exists (select 1 from public.equipo_miembros where nick_norm = public.nick_norm(p_nick)) then raise exception 'Ese nick ya está en un equipo: primero salí del otro'; end if;
  if (select count(*) from public.equipo_miembros where equipo_id = v_id) >= 5 then raise exception 'El equipo ya tiene 5 jugadores'; end if;
  insert into public.equipo_miembros (nick_norm, equipo_id, nick, usuario) values (public.nick_norm(p_nick), v_id, trim(p_nick), v_u);
  return v_nombre;
end; $$;

-- salir del equipo (si sale el último, el equipo y su ranking se borran; si sale el capitán, pasa al más antiguo)
create or replace function public.salir_equipo(p_token text, p_nick text)
returns void language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick); v_id uuid;
begin
  delete from public.equipo_miembros where nick_norm = public.nick_norm(p_nick) returning equipo_id into v_id;
  if v_id is null then return; end if;
  if not exists (select 1 from public.equipo_miembros where equipo_id = v_id) then delete from public.equipos where id = v_id; return; end if;
  if not exists (select 1 from public.equipo_miembros where equipo_id = v_id and capitan) then
    update public.equipo_miembros set capitan = true where nick_norm = (select nick_norm from public.equipo_miembros where equipo_id = v_id order by unido limit 1);
  end if;
end; $$;

-- mi equipo: nombre, código e integrantes (vacío si no tiene)
create or replace function public.mi_equipo(p_token text, p_nick text)
returns table (nombre text, codigo text, integrantes text[], capitan boolean)
language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick);
begin
  return query
    select e.nombre, e.codigo, array(select m2.nick from public.equipo_miembros m2 where m2.equipo_id = e.id order by m2.unido), m.capitan
    from public.equipo_miembros m join public.equipos e on e.id = m.equipo_id
    where m.nick_norm = public.nick_norm(p_nick);
end; $$;

-- guardar el puntaje del equipo (lo manda cualquiera de sus integrantes; queda el MEJOR)
create or replace function public.guardar_puntaje_equipo(p_token text, p_nick text, p_puntos integer, p_nivel integer, p_tiempo integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick); v_id uuid; v_nombre text; v_int text;
begin
  select m.equipo_id into v_id from public.equipo_miembros m where m.nick_norm = public.nick_norm(p_nick);
  if v_id is null then raise exception 'Ese nick no está en ningún equipo'; end if;
  if p_puntos < 0 or p_puntos > 15000000 then raise exception 'puntaje inválido'; end if;   -- tope anti-trampa básico (5 jugadores)
  if p_nivel < 1 or p_nivel > 100 or p_tiempo < 0 then raise exception 'datos inválidos'; end if;
  select nombre into v_nombre from public.equipos where id = v_id;
  select string_agg(nick, ' · ' order by unido) into v_int from public.equipo_miembros where equipo_id = v_id;
  insert into public.ranking_equipos as r (equipo_id, nombre, integrantes, puntos, nivel, tiempo)
  values (v_id, v_nombre, v_int, p_puntos, p_nivel, p_tiempo)
  on conflict (equipo_id) do update
    set puntos = excluded.puntos, nivel = excluded.nivel, tiempo = excluded.tiempo, nombre = excluded.nombre, integrantes = excluded.integrantes, actualizado = now()
    where excluded.puntos > r.puntos or (excluded.puntos = r.puntos and excluded.tiempo < r.tiempo);
end; $$;

-- ===================== 💾 partidas guardadas en la nube =====================
create table if not exists public.partidas (
  nick_norm   text primary key references public.nicks (nick_norm) on delete cascade,
  usuario     text not null,
  datos       jsonb not null,
  actualizado timestamptz not null default now()
);
alter table public.partidas enable row level security;   -- sin políticas: solo por las funciones

create or replace function public.guardar_partida(p_token text, p_nick text, p_datos jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick);
begin
  if octet_length(p_datos::text) > 200000 then raise exception 'La partida es demasiado grande'; end if;
  insert into public.partidas (nick_norm, usuario, datos) values (public.nick_norm(p_nick), v_u, p_datos)
  on conflict (nick_norm) do update set datos = excluded.datos, usuario = excluded.usuario, actualizado = now();
end; $$;

create or replace function public.cargar_partida(p_token text, p_nick text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_u text := public.nick_propio(p_token, p_nick); v jsonb;
begin
  select datos into v from public.partidas where nick_norm = public.nick_norm(p_nick) and usuario = v_u;
  return v;
end; $$;

-- ===================== 🔓 soltar un nick: también sale del equipo y se borra su partida =====================
create or replace function public.soltar_nick(p_token text, p_nick text)
returns void language plpgsql security definer set search_path = public as $$
declare v_u text := public.soon_usuario(p_token);
begin
  if exists (select 1 from public.equipo_miembros where nick_norm = public.nick_norm(p_nick) and usuario = v_u) then perform public.salir_equipo(p_token, p_nick); end if;
  update public.nicks set liberado = now() where nick_norm = public.nick_norm(p_nick) and usuario = v_u and liberado is null;
  if not found then raise exception 'Ese nick no es tuyo'; end if;
  delete from public.ranking_nicks where nick_norm = public.nick_norm(p_nick);
  delete from public.partidas where nick_norm = public.nick_norm(p_nick);
end; $$;

grant execute on function public.crear_equipo(text, text, text) to anon, authenticated;
grant execute on function public.unirse_equipo(text, text, text) to anon, authenticated;
grant execute on function public.salir_equipo(text, text) to anon, authenticated;
grant execute on function public.mi_equipo(text, text) to anon, authenticated;
grant execute on function public.guardar_puntaje_equipo(text, text, integer, integer, integer) to anon, authenticated;
grant execute on function public.guardar_partida(text, text, jsonb) to anon, authenticated;
grant execute on function public.cargar_partida(text, text) to anon, authenticated;
grant execute on function public.soltar_nick(text, text) to anon, authenticated;
