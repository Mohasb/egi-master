-- =====================================================================
-- EGI MASTER · configuración de Supabase (proyecto compartido con Pocopescas)
-- Ejecuta este script en: Supabase → SQL Editor → New query → pega todo → Run
-- Se puede ejecutar varias veces sin problema. No toca nada de Pocopescas.
--
-- Las dos apps comparten las cuentas (auth.users): quien se registra en una
-- entra en la otra con el mismo email/contraseña o con Google. El perfil común
-- (usuario, nombre y avatar) va en los metadatos de la cuenta, como ya hacía
-- Pocopescas. Las tablas de cada app llevan su prefijo: pocopescas_* y egi_*.
-- =====================================================================

-- 1) Perfil común para cuentas creadas con Google ------------------------
-- Pocopescas necesita un «username» en la cuenta (sus políticas lo exigen).
-- Al registrarse con email se elige en el formulario; con Google no hay
-- formulario, así que se crea uno automático a partir del email
-- (pepe.garcia@gmail.com → pepe_garcia, o pepe_garcia_4821 si ya existe).
-- También se rellenan nombre y avatar si faltan. Luego se pueden cambiar.
create or replace function public.hermanos_fill_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  base text;
  candidate text;
begin
  if coalesce(meta ->> 'username', '') = '' then
    base := lower(regexp_replace(split_part(coalesce(new.email, ''), '@', 1), '[^a-zA-Z0-9_]+', '_', 'g'));
    base := left(trim(both '_' from base), 15);
    if length(base) < 3 then base := 'pescador'; end if;
    candidate := base;
    while exists (select 1 from auth.users where lower(raw_user_meta_data ->> 'username') = candidate)
       or exists (select 1 from public.pocopescas_users where lower(username) = candidate) loop
      candidate := base || '_' || (1000 + floor(random() * 9000))::int;
    end loop;
    meta := meta || jsonb_build_object('username', candidate);
  end if;
  if coalesce(meta ->> 'name', '') = '' then
    meta := meta || jsonb_build_object('name', coalesce(nullif(meta ->> 'full_name', ''), meta ->> 'username'));
  end if;
  if coalesce(meta ->> 'avatar', '') = '' then
    meta := meta || jsonb_build_object('avatar', '🎣');
  end if;
  new.raw_user_meta_data := meta;
  return new;
end;
$$;

drop trigger if exists hermanos_fill_profile on auth.users;
create trigger hermanos_fill_profile
  before insert on auth.users
  for each row execute function public.hermanos_fill_profile();

-- 2) Partida guardada en la nube (una fila por jugador) -------------------
create table if not exists public.egi_saves (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  version    int not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.egi_saves enable row level security;
grant select, insert, update, delete on public.egi_saves to authenticated;

drop policy if exists "egi_saves_read"   on public.egi_saves;
drop policy if exists "egi_saves_insert" on public.egi_saves;
drop policy if exists "egi_saves_update" on public.egi_saves;
drop policy if exists "egi_saves_delete" on public.egi_saves;

-- Cada jugador solo ve y toca su propia partida.
create policy "egi_saves_read" on public.egi_saves
  for select to authenticated using (user_id = auth.uid());
create policy "egi_saves_insert" on public.egi_saves
  for insert to authenticated with check (user_id = auth.uid());
create policy "egi_saves_update" on public.egi_saves
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "egi_saves_delete" on public.egi_saves
  for delete to authenticated using (user_id = auth.uid());

-- La fecha de guardado la pone la base de datos (no el reloj del móvil).
create or replace function public.egi_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists egi_saves_touch on public.egi_saves;
create trigger egi_saves_touch before insert or update on public.egi_saves
  for each row execute function public.egi_touch();

-- 2b) Clasificación entre jugadores -----------------------------------
-- Se calcula a partir de las capturas de las partidas guardadas (egi_saves).
-- Tipos: count (más calamares), biggest (el más grande), weight (peso total),
-- boat (capturas en barco). p_days: últimos N días o null = desde siempre.
-- Solo devuelve el nombre de usuario (nunca email ni nombre real).
-- Top 50 y, si no estás dentro, también tu fila.
create or replace function public.egi_leaderboard(p_kind text default 'count', p_days int default null)
returns table (rank bigint, username text, value numeric, is_me boolean)
language sql stable security definer set search_path = public as $$
  with c as (
    select s.user_id,
           coalesce((x ->> 'weightG')::numeric, 0) as w,
           coalesce(x ->> 'method', 'costa') as m
    from egi_saves s
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.data -> 'catches') = 'array' then s.data -> 'catches' else '[]'::jsonb end) x
    where coalesce(x ->> 'trash', '') = ''
      and (p_days is null or case when (x ->> 'time') ~ '^\d{4}-\d{2}-\d{2}T'
                                  then (x ->> 'time')::timestamptz > now() - make_interval(days => p_days)
                                  else false end)
  ), agg as (
    select user_id,
      case p_kind
        when 'biggest' then max(w)
        when 'weight'  then sum(w)
        when 'boat'    then (count(*) filter (where m in ('fondo', 'lance', 'curry')))::numeric
        else count(*)::numeric
      end as value
    from c group by user_id
  ), ranked as (
    select a.user_id, a.value, rank() over (order by a.value desc) as rank
    from agg a where a.value > 0
  )
  select r.rank,
         coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), 'pescador') as username,
         r.value,
         r.user_id = auth.uid() as is_me
  from ranked r join auth.users u on u.id = r.user_id
  where r.rank <= 50 or r.user_id = auth.uid()
  order by r.rank, username;
$$;
grant execute on function public.egi_leaderboard(text, int) to anon, authenticated;

-- (Tripulaciones, torneos y chat se añadirán aquí cuando se monte el multijugador.)

-- 3) Testers y administración ------------------------------------------
-- El administrador es el mismo que el de Pocopescas (tabla pocopescas_admins,
-- creada por el admin.sql de Pocopescas). El admin tiene todo desbloqueado y,
-- desde el juego (Tu cuenta → Panel de administración), ve las cuentas
-- registradas y marca o desmarca testers. Nadie más puede leer estas tablas.
create table if not exists public.egi_testers (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  note     text,
  added_at timestamptz not null default now()
);
alter table public.egi_testers enable row level security; -- sin políticas a propósito

-- ¿Tengo todo desbloqueado? (tester o admin)
create or replace function public.egi_is_tester()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from egi_testers where user_id = auth.uid()) or pocopescas_is_admin();
$$;

-- Lista de cuentas para el panel (solo admin)
create or replace function public.egi_admin_users()
returns table (
  user_id uuid, email text, username text, name text, provider text,
  created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean,
  is_tester boolean, is_admin boolean, has_save boolean, coins int, save_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not pocopescas_is_admin() then raise exception 'Solo administradores'; end if;
  return query
  select u.id, u.email::text,
         u.raw_user_meta_data ->> 'username',
         coalesce(u.raw_user_meta_data ->> 'name', u.raw_user_meta_data ->> 'full_name'),
         coalesce(u.raw_app_meta_data ->> 'provider', 'email'),
         u.created_at, u.last_sign_in_at, u.email_confirmed_at is not null,
         exists (select 1 from egi_testers t where t.user_id = u.id),
         exists (select 1 from pocopescas_admins a where a.user_id = u.id),
         s.user_id is not null,
         (s.data ->> 'doblones')::numeric::int,
         s.updated_at
  from auth.users u
  left join egi_saves s on s.user_id = u.id
  order by u.last_sign_in_at desc nulls last;
end $$;

-- Marcar / desmarcar tester (solo admin)
create or replace function public.egi_admin_set_tester(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not pocopescas_is_admin() then raise exception 'Solo administradores'; end if;
  if p_on then
    insert into egi_testers (user_id) values (p_user) on conflict do nothing;
  else
    delete from egi_testers where user_id = p_user;
  end if;
end $$;

revoke all on function public.egi_is_tester() from public, anon;
revoke all on function public.egi_admin_users() from public, anon;
revoke all on function public.egi_admin_set_tester(uuid, boolean) from public, anon;
grant execute on function public.egi_is_tester() to authenticated;
grant execute on function public.egi_admin_users() to authenticated;
grant execute on function public.egi_admin_set_tester(uuid, boolean) to authenticated;
