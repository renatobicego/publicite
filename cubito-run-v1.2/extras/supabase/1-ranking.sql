-- Ranking de Cubito Run (Soonpublicité)
-- Pegar en Supabase → SQL Editor → Run. Se puede volver a ejecutar sin perder datos.
-- Orden del ranking: más puntos primero; si empatan, gana el de menor tiempo.

create table if not exists public.ranking (
  jugador     text primary key,                 -- id anónimo del dispositivo
  nombre      text not null check (char_length(nombre) between 3 and 16),
  puntos      integer not null check (puntos >= 0),
  actualizado timestamptz not null default now()
);

-- columnas nuevas: nivel alcanzado y tiempo total (en segundos)
alter table public.ranking add column if not exists nivel  integer not null default 1;
alter table public.ranking add column if not exists tiempo integer not null default 0;

drop index if exists ranking_puntos_idx;
create index if not exists ranking_orden_idx on public.ranking (puntos desc, tiempo asc);

-- Seguridad: cualquiera puede LEER el ranking; nadie escribe directo en la tabla
alter table public.ranking enable row level security;

drop policy if exists "ranking lectura publica" on public.ranking;
create policy "ranking lectura publica" on public.ranking
  for select using (true);

-- La función anterior (sin tiempo) se reemplaza por esta
drop function if exists public.guardar_puntaje(text, text, integer);

-- La única forma de escribir: guarda el MEJOR resultado de cada jugador
-- (más puntos; con los mismos puntos, menos tiempo)
create or replace function public.guardar_puntaje(p_jugador text, p_nombre text, p_puntos integer, p_nivel integer, p_tiempo integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_puntos < 0 or p_puntos > 3000000 then         -- tope anti-trampa básico (100 niveles)
    raise exception 'puntaje inválido';
  end if;
  if p_nivel < 1 or p_nivel > 100 or p_tiempo < 0 then
    raise exception 'datos inválidos';
  end if;
  if char_length(trim(p_nombre)) < 3 or char_length(trim(p_nombre)) > 16 then
    raise exception 'nombre inválido';
  end if;

  insert into public.ranking (jugador, nombre, puntos, nivel, tiempo)
  values (p_jugador, trim(p_nombre), p_puntos, p_nivel, p_tiempo)
  on conflict (jugador) do update
    set nombre = excluded.nombre,
        puntos = case when excluded.puntos > ranking.puntos
                        or (excluded.puntos = ranking.puntos and excluded.tiempo < ranking.tiempo)
                      then excluded.puntos else ranking.puntos end,
        nivel  = case when excluded.puntos > ranking.puntos
                        or (excluded.puntos = ranking.puntos and excluded.tiempo < ranking.tiempo)
                      then excluded.nivel else ranking.nivel end,
        tiempo = case when excluded.puntos > ranking.puntos
                        or (excluded.puntos = ranking.puntos and excluded.tiempo < ranking.tiempo)
                      then excluded.tiempo else ranking.tiempo end,
        actualizado = case when excluded.puntos > ranking.puntos
                             or (excluded.puntos = ranking.puntos and excluded.tiempo < ranking.tiempo)
                           then now() else ranking.actualizado end;
end;
$$;

grant execute on function public.guardar_puntaje(text, text, integer, integer, integer) to anon;
