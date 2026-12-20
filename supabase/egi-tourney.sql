-- =====================================================================
-- EGI MASTER · Torneo semanal online
-- Ejecuta este script en: Supabase → SQL Editor → New query → pega todo → Run
-- Se puede ejecutar varias veces sin problema (idempotente). Requiere haber
-- ejecutado antes supabase/egi.sql. No toca nada de Pocopescas.
--
-- Un torneo por semana ISO (lunes 00:00 a domingo 23:59, hora UTC). El juego
-- deduce de la semana el sitio y la regla (src/tourney/logic.ts) y envía tu
-- marca. Cada uno escribe solo la suya y solo a través de egi_tourney_submit,
-- que valida la semana en curso y un rango razonable. La clasificación solo
-- expone el nombre de usuario (nunca email ni nombre real). Al cerrar la
-- semana, el premio se reclama una sola vez por semana y cuenta.
-- =====================================================================

-- 1) Marcas -------------------------------------------------------------
create table if not exists public.egi_tourney_scores (
  week       text not null check (week ~ '^\d{4}-W\d{2}$'),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('biggest', 'weight', 'count', 'jig')),
  score      numeric not null default 0 check (score >= 0),
  catches    int not null default 0 check (catches >= 0),
  updated_at timestamptz not null default now(),
  primary key (week, user_id)
);
create index if not exists egi_tourney_scores_rank on public.egi_tourney_scores (week, score desc);

-- RLS activado y sin políticas: nadie lee ni escribe la tabla directamente;
-- todo pasa por las funciones de abajo.
alter table public.egi_tourney_scores enable row level security;
revoke all on public.egi_tourney_scores from anon, authenticated;

-- 2) Premios cobrados ---------------------------------------------------
create table if not exists public.egi_tourney_claims (
  week       text not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  rank       int not null,
  players    int not null,
  prize      int not null,
  claimed_at timestamptz not null default now(),
  primary key (week, user_id)
);
alter table public.egi_tourney_claims enable row level security;
revoke all on public.egi_tourney_claims from anon, authenticated;

-- Semana ISO en curso (UTC), mismo formato que el juego: 2026-W51
create or replace function public.egi_tourney_week(p_at timestamptz default now())
returns text language sql stable set search_path = public as $$
  select to_char(p_at at time zone 'utc', 'IYYY-"W"IW');
$$;

-- Reparto (mismo que weeklyPrize de src/tourney/logic.ts)
create or replace function public.egi_tourney_prize(p_rank int)
returns int language sql immutable as $$
  select case when p_rank < 1 then 0
              when p_rank = 1 then 3000
              when p_rank = 2 then 2000
              when p_rank = 3 then 1200
              when p_rank <= 10 then 500
              else 150 end;
$$;

-- 3) Enviar mi marca ----------------------------------------------------
-- Solo la semana en curso; la marca nunca baja (se queda la mayor).
create or replace function public.egi_tourney_submit(p_week text, p_kind text, p_score numeric, p_catches int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  top numeric;
begin
  if me is null then raise exception 'Hace falta sesión'; end if;
  if p_week is distinct from egi_tourney_week() then raise exception 'Semana cerrada'; end if;
  top := case p_kind when 'biggest' then 60000 when 'weight' then 2000000 when 'count' then 3000 when 'jig' then 3000 else null end;
  if top is null then raise exception 'Regla no válida'; end if;
  if p_score is null or p_score < 0 or p_score > top then raise exception 'Marca fuera de rango'; end if;
  if p_catches is null or p_catches < 0 or p_catches > 3000 then raise exception 'Capturas fuera de rango'; end if;
  insert into egi_tourney_scores as s (week, user_id, kind, score, catches)
  values (p_week, me, p_kind, p_score, p_catches)
  on conflict (week, user_id) do update
    set score = greatest(s.score, excluded.score),
        catches = greatest(s.catches, excluded.catches),
        kind = excluded.kind,
        updated_at = now();
end $$;

-- 4) Clasificación de una semana (top 50 y, si no estás, tu fila) ------
create or replace function public.egi_tourney_board(p_week text default null)
returns table (rank bigint, username text, score numeric, catches int, is_me boolean, players bigint)
language sql stable security definer set search_path = public as $$
  with r as (
    select s.user_id, s.score, s.catches,
           rank() over (order by s.score desc, s.updated_at asc) as rank,
           count(*) over () as players
    from egi_tourney_scores s
    where s.week = coalesce(p_week, egi_tourney_week()) and s.score > 0
  )
  select r.rank,
         coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), 'pescador') as username,
         r.score, r.catches,
         r.user_id = auth.uid() as is_me,
         r.players
  from r join auth.users u on u.id = r.user_id
  where r.rank <= 50 or r.user_id = auth.uid()
  order by r.rank;
$$;

-- 5) Cobrar premios de semanas cerradas (últimas 8, una vez cada una) ---
create or replace function public.egi_tourney_claim()
returns table (week text, rank int, players int, prize int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  cur text := egi_tourney_week();
  rec record;
begin
  if me is null then raise exception 'Hace falta sesión'; end if;
  for rec in
    select x.week, x.rank::int as rank, x.players::int as players
    from (
      select s.week, s.user_id,
             rank() over (partition by s.week order by s.score desc, s.updated_at asc) as rank,
             count(*) over (partition by s.week) as players
      from egi_tourney_scores s
      where s.week < cur and s.week >= egi_tourney_week(now() - interval '56 days') and s.score > 0
    ) x
    where x.user_id = me
      and not exists (select 1 from egi_tourney_claims c where c.week = x.week and c.user_id = me)
    order by x.week
  loop
    insert into egi_tourney_claims (week, user_id, rank, players, prize)
    values (rec.week, me, rec.rank, rec.players, egi_tourney_prize(rec.rank))
    on conflict do nothing;
    if found then
      week := rec.week; rank := rec.rank; players := rec.players; prize := egi_tourney_prize(rec.rank);
      return next;
    end if;
  end loop;
end $$;

revoke all on function public.egi_tourney_submit(text, text, numeric, int) from public, anon;
revoke all on function public.egi_tourney_claim() from public, anon;
grant execute on function public.egi_tourney_week(timestamptz) to anon, authenticated;
grant execute on function public.egi_tourney_prize(int) to anon, authenticated;
grant execute on function public.egi_tourney_submit(text, text, numeric, int) to authenticated;
grant execute on function public.egi_tourney_board(text) to anon, authenticated;
grant execute on function public.egi_tourney_claim() to authenticated;

-- =====================================================================
-- 6) Retos entre amigos (torneo contra bots con código compartido)
-- Un código (p. ej. «ncw1k9xq2») fija categoría, sitio, regla y semilla de
-- los bots: quien lo abre juega exactamente el mismo torneo. Aquí se guarda
-- la marca de cada uno por código para ver quién ha quedado mejor.
-- =====================================================================
create table if not exists public.egi_challenge_scores (
  code       text not null check (code ~ '^[nml][cb][wcb][0-9a-z]{1,7}$'),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  score      numeric not null default 0 check (score >= 0),
  catches    int not null default 0 check (catches >= 0),
  place      int not null default 0 check (place >= 0),
  updated_at timestamptz not null default now(),
  primary key (code, user_id)
);
alter table public.egi_challenge_scores enable row level security;
revoke all on public.egi_challenge_scores from anon, authenticated;

-- Guarda mi marca del reto (se queda la mejor si lo repito).
create or replace function public.egi_challenge_submit(p_code text, p_score numeric, p_catches int, p_place int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  top numeric;
begin
  if me is null then raise exception 'Hace falta sesión'; end if;
  if p_code is null or p_code !~ '^[nml][cb][wcb][0-9a-z]{1,7}$' then raise exception 'Código no válido'; end if;
  top := case substr(p_code, 3, 1) when 'b' then 60000 when 'w' then 200000 else 500 end;
  if p_score is null or p_score < 0 or p_score > top then raise exception 'Marca fuera de rango'; end if;
  if p_catches is null or p_catches < 0 or p_catches > 500 then raise exception 'Capturas fuera de rango'; end if;
  if p_place is null or p_place < 1 or p_place > 20 then raise exception 'Puesto fuera de rango'; end if;
  insert into egi_challenge_scores as s (code, user_id, score, catches, place)
  values (p_code, me, p_score, p_catches, p_place)
  on conflict (code, user_id) do update
    set score = greatest(s.score, excluded.score),
        catches = case when excluded.score > s.score then excluded.catches else s.catches end,
        place = case when excluded.score > s.score then excluded.place else least(s.place, excluded.place) end,
        updated_at = now();
end $$;

-- Quién ha jugado ese código y cómo ha quedado (solo nombre de usuario).
create or replace function public.egi_challenge_board(p_code text)
returns table (rank bigint, username text, score numeric, catches int, place int, is_me boolean)
language sql stable security definer set search_path = public as $$
  select rank() over (order by s.score desc, s.updated_at asc) as rank,
         coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), 'pescador') as username,
         s.score, s.catches, s.place,
         s.user_id = auth.uid() as is_me
  from egi_challenge_scores s join auth.users u on u.id = s.user_id
  where s.code = p_code
  order by 1
  limit 50;
$$;

revoke all on function public.egi_challenge_submit(text, numeric, int, int) from public, anon;
grant execute on function public.egi_challenge_submit(text, numeric, int, int) to authenticated;
grant execute on function public.egi_challenge_board(text) to anon, authenticated;
