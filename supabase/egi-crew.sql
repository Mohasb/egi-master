-- =====================================================================
-- EGI MASTER · Tripulación (clanes, amigos, chat, ranking)
-- Ejecuta este script en: Supabase → SQL Editor → New query → pega todo → Run
-- Necesita haber ejecutado antes supabase/egi.sql (tabla egi_saves).
-- Se puede ejecutar varias veces sin problema. No toca nada de Pocopescas.
--
-- Privacidad: a los demás jugadores solo se les enseña el nombre de usuario
-- (nunca el email ni el nombre real). Las tablas de tripulaciones, miembros y
-- amigos no se pueden leer directamente: todo pasa por funciones que
-- comprueban quién pregunta. El chat solo lo leen y escriben los miembros de
-- la tripulación. Sin filtros ni moderación (grupo cerrado, decisión del dueño).
-- =====================================================================

-- 1) Tablas -------------------------------------------------------------
create table if not exists public.egi_crews (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 3 and 24),
  motto      text not null default '' check (char_length(motto) <= 60),
  code       text not null unique,
  color_a    smallint not null default 0 check (color_a between 0 and 9),
  color_b    smallint not null default 1 check (color_b between 0 and 9),
  emblem     smallint not null default 0 check (emblem between 0 and 7),
  is_open    boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists egi_crews_name_key on public.egi_crews (lower(name));

-- Un jugador está como mucho en una tripulación.
create table if not exists public.egi_crew_members (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  crew_id   uuid not null references public.egi_crews (id) on delete cascade,
  role      text not null default 'member' check (role in ('captain', 'member')),
  joined_at timestamptz not null default now()
);
create index if not exists egi_crew_members_crew on public.egi_crew_members (crew_id);

create table if not exists public.egi_crew_messages (
  id         bigint generated always as identity primary key,
  crew_id    uuid not null references public.egi_crews (id) on delete cascade,
  user_id    uuid default auth.uid() references auth.users (id) on delete set null,
  username   text not null default '',
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists egi_crew_messages_crew on public.egi_crew_messages (crew_id, id desc);

create table if not exists public.egi_friends (
  requester  uuid not null references auth.users (id) on delete cascade,
  addressee  uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index if not exists egi_friends_pair on public.egi_friends (least(requester, addressee), greatest(requester, addressee));
create index if not exists egi_friends_addressee on public.egi_friends (addressee);

-- 2) Seguridad de las tablas --------------------------------------------
-- Tripulaciones, miembros y amigos: RLS sin políticas (nadie las lee
-- directamente; solo las funciones de abajo).
alter table public.egi_crews enable row level security;
alter table public.egi_crew_members enable row level security;
alter table public.egi_friends enable row level security;
alter table public.egi_crew_messages enable row level security;
revoke all on table public.egi_crews, public.egi_crew_members, public.egi_friends from anon, authenticated;
revoke all on table public.egi_crew_messages from anon, authenticated;
grant select, insert on table public.egi_crew_messages to authenticated;

-- Tripulación del que pregunta (o null).
create or replace function public.egi_my_crew()
returns uuid language sql stable security definer set search_path = public as $$
  select crew_id from egi_crew_members where user_id = auth.uid();
$$;

-- Nombre de usuario público de una cuenta (nunca email ni nombre real).
create or replace function public.egi_username(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(raw_user_meta_data ->> 'username', ''), 'pescador') from auth.users where id = p_user;
$$;

-- Chat: solo los miembros leen y escriben el de su tripulación.
drop policy if exists "egi_msg_read" on public.egi_crew_messages;
drop policy if exists "egi_msg_insert" on public.egi_crew_messages;
create policy "egi_msg_read" on public.egi_crew_messages
  for select to authenticated using (crew_id = public.egi_my_crew());
create policy "egi_msg_insert" on public.egi_crew_messages
  for insert to authenticated with check (user_id = auth.uid() and crew_id = public.egi_my_crew());

-- El autor, el nombre y la hora los pone la base de datos.
create or replace function public.egi_msg_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();
  new.username := coalesce(public.egi_username(auth.uid()), 'pescador');
  new.body := left(btrim(new.body), 500);
  new.created_at := now();
  return new;
end $$;
drop trigger if exists egi_msg_fill on public.egi_crew_messages;
create trigger egi_msg_fill before insert on public.egi_crew_messages
  for each row execute function public.egi_msg_fill();

-- Se guardan los últimos 100 mensajes de cada tripulación.
create or replace function public.egi_msg_prune()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from egi_crew_messages
   where crew_id = new.crew_id
     and id < (select id from egi_crew_messages where crew_id = new.crew_id order by id desc offset 99 limit 1);
  return null;
end $$;
drop trigger if exists egi_msg_prune on public.egi_crew_messages;
create trigger egi_msg_prune after insert on public.egi_crew_messages
  for each row execute function public.egi_msg_prune();

-- Chat en tiempo real (Supabase Realtime, cambios de la tabla).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'egi_crew_messages') then
    alter publication supabase_realtime add table public.egi_crew_messages;
  end if;
end $$;

-- 3) Puntos de la semana --------------------------------------------------
-- La semana empieza el lunes a las 00:00 (hora de España). Puntos: 10 por
-- calamar + 1 por cada 100 g. Salen de las partidas guardadas (egi_saves).
create or replace function public.egi_week_start()
returns timestamptz language sql stable as $$
  select date_trunc('week', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
$$;

create or replace function public.egi_week_stats(p_users uuid[])
returns table (user_id uuid, catches int, grams numeric)
language sql stable security definer set search_path = public as $$
  select s.user_id, count(*)::int, coalesce(sum(coalesce((x ->> 'weightG')::numeric, 0)), 0)
  from egi_saves s
  cross join lateral jsonb_array_elements(case when jsonb_typeof(s.data -> 'catches') = 'array' then s.data -> 'catches' else '[]'::jsonb end) x
  where s.user_id = any (p_users)
    and coalesce(x ->> 'trash', '') = ''
    and (x ->> 'time') ~ '^\d{4}-\d{2}-\d{2}T'
    and (x ->> 'time')::timestamptz >= public.egi_week_start()
  group by s.user_id;
$$;

-- 4) Tripulaciones --------------------------------------------------------
-- Mi tripulación con sus miembros (null si no estoy en ninguna).
create or replace function public.egi_crew_me()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cid uuid;
  res jsonb;
begin
  if me is null then return null; end if;
  select crew_id into cid from egi_crew_members where user_id = me;
  if cid is null then return null; end if;
  select jsonb_build_object(
    'crew', jsonb_build_object('id', c.id, 'name', c.name, 'motto', c.motto, 'code', c.code,
                               'color_a', c.color_a, 'color_b', c.color_b, 'emblem', c.emblem,
                               'is_open', c.is_open, 'created_at', c.created_at),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', m.user_id,
               'username', public.egi_username(m.user_id),
               'role', m.role,
               'rep', (sv.data ->> 'reputation')::numeric::int,
               'catches', coalesce(st.catches, 0),
               'grams', coalesce(st.grams, 0)::int,
               'points', (10 * coalesce(st.catches, 0) + floor(coalesce(st.grams, 0) / 100))::int,
               'joined_at', m.joined_at,
               'is_me', m.user_id = me)
             order by (10 * coalesce(st.catches, 0) + floor(coalesce(st.grams, 0) / 100)) desc, m.joined_at)
      from egi_crew_members m
      left join egi_saves sv on sv.user_id = m.user_id
      left join public.egi_week_stats(array(select user_id from egi_crew_members where crew_id = cid)) st on st.user_id = m.user_id
      where m.crew_id = cid), '[]'::jsonb))
  into res
  from egi_crews c where c.id = cid;
  return res;
end $$;

-- Código de invitación (6 letras/números sin confusiones: sin 0/O ni 1/I).
create or replace function public.egi_crew_new_code()
returns text language plpgsql volatile set search_path = public as $$
declare
  abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from egi_crews where code = c);
  end loop;
  return c;
end $$;

create or replace function public.egi_crew_create(p_name text, p_motto text, p_color_a int, p_color_b int, p_emblem int, p_open boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  cid uuid;
begin
  if me is null then raise exception 'login'; end if;
  if exists (select 1 from egi_crew_members where user_id = me) then raise exception 'already_in_crew'; end if;
  if char_length(n) < 3 or char_length(n) > 24 or n ~ '[[:cntrl:]<>]' then raise exception 'bad_name'; end if;
  if exists (select 1 from egi_crews where lower(name) = lower(n)) then raise exception 'name_taken'; end if;
  begin
    insert into egi_crews (name, motto, code, color_a, color_b, emblem, is_open)
    values (n, left(regexp_replace(btrim(coalesce(p_motto, '')), '\s+', ' ', 'g'), 60), public.egi_crew_new_code(),
            greatest(0, least(9, coalesce(p_color_a, 0))), greatest(0, least(9, coalesce(p_color_b, 1))),
            greatest(0, least(7, coalesce(p_emblem, 0))), coalesce(p_open, true))
    returning id into cid;
  exception when unique_violation then
    raise exception 'name_taken';
  end;
  insert into egi_crew_members (user_id, crew_id, role) values (me, cid, 'captain');
  return cid;
end $$;

-- Entrar (común a «con código» y «desde el buscador»). Máximo 30 miembros.
create or replace function public.egi_crew_enter(p_crew uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'login'; end if;
  if exists (select 1 from egi_crew_members where user_id = me) then raise exception 'already_in_crew'; end if;
  perform 1 from egi_crews where id = p_crew for update;
  if not found then raise exception 'crew_not_found'; end if;
  if (select count(*) from egi_crew_members where crew_id = p_crew) >= 30 then raise exception 'crew_full'; end if;
  insert into egi_crew_members (user_id, crew_id, role) values (me, p_crew, 'member');
  return p_crew;
end $$;

create or replace function public.egi_crew_join_code(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cid uuid;
begin
  select id into cid from egi_crews where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if cid is null then raise exception 'code_not_found'; end if;
  return public.egi_crew_enter(cid);
end $$;

create or replace function public.egi_crew_join(p_crew uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from egi_crews where id = p_crew) then raise exception 'crew_not_found'; end if;
  if not (select is_open from egi_crews where id = p_crew) then raise exception 'crew_closed'; end if;
  return public.egi_crew_enter(p_crew);
end $$;

-- Buscar tripulaciones por nombre (sin el código de invitación).
create or replace function public.egi_crew_search(p_q text default '')
returns table (id uuid, name text, motto text, color_a smallint, color_b smallint, emblem smallint, is_open boolean, members int)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.motto, c.color_a, c.color_b, c.emblem, c.is_open,
         (select count(*) from egi_crew_members m where m.crew_id = c.id)::int as members
  from egi_crews c
  where coalesce(btrim(p_q), '') = ''
     or position(lower(btrim(p_q)) in lower(c.name)) > 0
  order by members desc, c.created_at
  limit 20;
$$;

-- Salir. Si sale el capitán, manda el más veterano; si no queda nadie, se hunde el barco.
create or replace function public.egi_crew_leave()
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cid uuid;
  was text;
  heir uuid;
begin
  select crew_id, role into cid, was from egi_crew_members where user_id = me;
  if cid is null then return; end if;
  perform 1 from egi_crews where id = cid for update;
  delete from egi_crew_members where user_id = me;
  if not exists (select 1 from egi_crew_members where crew_id = cid) then
    delete from egi_crews where id = cid;
  elsif was = 'captain' then
    select user_id into heir from egi_crew_members where crew_id = cid order by joined_at limit 1;
    update egi_crew_members set role = 'captain' where user_id = heir;
  end if;
end $$;

-- Expulsar (solo el capitán).
create or replace function public.egi_crew_kick(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  select crew_id into cid from egi_crew_members where user_id = me and role = 'captain';
  if cid is null then raise exception 'not_captain'; end if;
  if p_user = me then raise exception 'self'; end if;
  delete from egi_crew_members where user_id = p_user and crew_id = cid;
end $$;

-- Pasar el mando (solo el capitán).
create or replace function public.egi_crew_transfer(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  select crew_id into cid from egi_crew_members where user_id = me and role = 'captain';
  if cid is null then raise exception 'not_captain'; end if;
  if p_user = me or not exists (select 1 from egi_crew_members where user_id = p_user and crew_id = cid) then raise exception 'not_member'; end if;
  update egi_crew_members set role = 'member' where user_id = me;
  update egi_crew_members set role = 'captain' where user_id = p_user;
end $$;

-- Ranking de tripulaciones de la semana (top 50 y la mía si no está).
create or replace function public.egi_crew_ranking()
returns table (rank bigint, crew_id uuid, name text, color_a smallint, color_b smallint, emblem smallint,
               members int, catches int, grams int, points int, is_mine boolean)
language sql stable security definer set search_path = public as $$
  with m as (select cm.crew_id, cm.user_id from egi_crew_members cm),
  st as (select * from public.egi_week_stats(array(select user_id from m))),
  agg as (
    select c.id, c.name, c.color_a, c.color_b, c.emblem, c.created_at,
           count(m.user_id)::int as members,
           coalesce(sum(st.catches), 0)::int as catches,
           coalesce(sum(st.grams), 0) as grams
    from egi_crews c
    join m on m.crew_id = c.id
    left join st on st.user_id = m.user_id
    group by c.id
  ),
  pts as (select agg.*, (10 * agg.catches + floor(agg.grams / 100))::int as points from agg),
  ranked as (select pts.*, rank() over (order by pts.points desc, pts.members desc) as rk from pts)
  select r.rk, r.id, r.name, r.color_a, r.color_b, r.emblem, r.members, r.catches, r.grams::int, r.points,
         r.id is not distinct from public.egi_my_crew()
  from ranked r
  where r.rk <= 50 or r.id = public.egi_my_crew()
  order by r.rk, r.created_at;
$$;

-- 5) Amigos ---------------------------------------------------------------
-- Pedir amistad por nombre de usuario. Si él ya te la había pedido, quedáis como amigos.
create or replace function public.egi_friend_request(p_username text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
begin
  if me is null then raise exception 'login'; end if;
  select id into them from auth.users
   where lower(raw_user_meta_data ->> 'username') = lower(btrim(coalesce(p_username, '')))
   limit 1;
  if them is null then raise exception 'user_not_found'; end if;
  if them = me then raise exception 'self'; end if;
  if exists (select 1 from egi_friends where requester = them and addressee = me and status = 'pending') then
    update egi_friends set status = 'accepted' where requester = them and addressee = me;
    return 'accepted';
  end if;
  if exists (select 1 from egi_friends where least(requester, addressee) = least(me, them) and greatest(requester, addressee) = greatest(me, them) and status = 'accepted') then
    raise exception 'already_friends';
  end if;
  if exists (select 1 from egi_friends where requester = me and addressee = them) then raise exception 'already_sent'; end if;
  if (select count(*) from egi_friends where requester = me or addressee = me) >= 200 then raise exception 'too_many'; end if;
  insert into egi_friends (requester, addressee) values (me, them);
  return 'sent';
end $$;

-- Aceptar o rechazar una solicitud que me han hecho.
create or replace function public.egi_friend_respond(p_user uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if p_accept then
    update egi_friends set status = 'accepted' where requester = p_user and addressee = me and status = 'pending';
  else
    delete from egi_friends where requester = p_user and addressee = me and status = 'pending';
  end if;
end $$;

-- Quitar amigo (o cancelar una solicitud enviada).
create or replace function public.egi_friend_remove(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from egi_friends
   where (requester = auth.uid() and addressee = p_user) or (requester = p_user and addressee = auth.uid());
end $$;

-- Mis amigos y solicitudes. De los amigos: reputación, tripulación y su
-- captura destacada (la más grande de sus últimas 20).
create or replace function public.egi_friends_list()
returns table (user_id uuid, username text, status text, since timestamptz, rep int, crew_name text,
               best_species text, best_weight int, best_time timestamptz, last_time timestamptz)
language sql stable security definer set search_path = public as $$
  with f as (
    select case when requester = auth.uid() then addressee else requester end as uid,
           case when status = 'accepted' then 'friend' when requester = auth.uid() then 'outgoing' else 'incoming' end as st,
           created_at
    from egi_friends
    where requester = auth.uid() or addressee = auth.uid()
  )
  select f.uid, public.egi_username(f.uid), f.st, f.created_at,
         case when f.st = 'friend' then (sv.data ->> 'reputation')::numeric::int end,
         case when f.st = 'friend' then c.name end,
         case when f.st = 'friend' then h.sp end,
         case when f.st = 'friend' then h.w::int end,
         case when f.st = 'friend' then h.t end,
         case when f.st = 'friend' then lt.t end
  from f
  left join egi_saves sv on sv.user_id = f.uid
  left join egi_crew_members cm on cm.user_id = f.uid
  left join egi_crews c on c.id = cm.crew_id
  left join lateral (
    select x ->> 'species' as sp, coalesce((x ->> 'weightG')::numeric, 0) as w, (x ->> 'time')::timestamptz as t
    from (
      select x from jsonb_array_elements(case when jsonb_typeof(sv.data -> 'catches') = 'array' then sv.data -> 'catches' else '[]'::jsonb end) x
      where coalesce(x ->> 'trash', '') = '' and (x ->> 'time') ~ '^\d{4}-\d{2}-\d{2}T'
      order by x ->> 'time' desc limit 20
    ) last20
    order by w desc limit 1
  ) h on true
  left join lateral (
    select max((x ->> 'time')::timestamptz) as t
    from jsonb_array_elements(case when jsonb_typeof(sv.data -> 'catches') = 'array' then sv.data -> 'catches' else '[]'::jsonb end) x
    where coalesce(x ->> 'trash', '') = '' and (x ->> 'time') ~ '^\d{4}-\d{2}-\d{2}T'
  ) lt on true
  order by case f.st when 'incoming' then 0 when 'friend' then 1 else 2 end, public.egi_username(f.uid);
$$;

-- 6) Permisos de las funciones -------------------------------------------
-- Solo jugadores con cuenta. Las internas (puntos, código) no se exponen.
revoke all on function public.egi_my_crew() from public, anon;
revoke all on function public.egi_username(uuid) from public, anon, authenticated;
revoke all on function public.egi_msg_fill() from public, anon, authenticated;
revoke all on function public.egi_msg_prune() from public, anon, authenticated;
revoke all on function public.egi_week_stats(uuid[]) from public, anon, authenticated;
revoke all on function public.egi_crew_new_code() from public, anon, authenticated;
revoke all on function public.egi_crew_enter(uuid) from public, anon, authenticated;
revoke all on function public.egi_crew_me() from public, anon;
revoke all on function public.egi_crew_create(text, text, int, int, int, boolean) from public, anon;
revoke all on function public.egi_crew_join_code(text) from public, anon;
revoke all on function public.egi_crew_join(uuid) from public, anon;
revoke all on function public.egi_crew_search(text) from public, anon;
revoke all on function public.egi_crew_leave() from public, anon;
revoke all on function public.egi_crew_kick(uuid) from public, anon;
revoke all on function public.egi_crew_transfer(uuid) from public, anon;
revoke all on function public.egi_crew_ranking() from public, anon;
revoke all on function public.egi_friend_request(text) from public, anon;
revoke all on function public.egi_friend_respond(uuid, boolean) from public, anon;
revoke all on function public.egi_friend_remove(uuid) from public, anon;
revoke all on function public.egi_friends_list() from public, anon;

grant execute on function public.egi_my_crew() to authenticated;
grant execute on function public.egi_crew_me() to authenticated;
grant execute on function public.egi_crew_create(text, text, int, int, int, boolean) to authenticated;
grant execute on function public.egi_crew_join_code(text) to authenticated;
grant execute on function public.egi_crew_join(uuid) to authenticated;
grant execute on function public.egi_crew_search(text) to authenticated;
grant execute on function public.egi_crew_leave() to authenticated;
grant execute on function public.egi_crew_kick(uuid) to authenticated;
grant execute on function public.egi_crew_transfer(uuid) to authenticated;
grant execute on function public.egi_crew_ranking() to authenticated;
grant execute on function public.egi_friend_request(text) to authenticated;
grant execute on function public.egi_friend_respond(uuid, boolean) to authenticated;
grant execute on function public.egi_friend_remove(uuid) to authenticated;
grant execute on function public.egi_friends_list() to authenticated;
