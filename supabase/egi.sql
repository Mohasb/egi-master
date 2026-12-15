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

-- (Tripulaciones, torneos y chat se añadirán aquí cuando se monte el multijugador.)

-- 3) Testers: cuentas con todo desbloqueado en el juego -------------------
-- Nadie puede leer ni tocar esta tabla desde la web; el juego solo pregunta
-- «¿soy tester?» con la función de abajo. Se gestiona desde el SQL Editor.
create table if not exists public.egi_testers (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  note     text,
  added_at timestamptz not null default now()
);
alter table public.egi_testers enable row level security; -- sin políticas a propósito

create or replace function public.egi_is_tester()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from egi_testers where user_id = auth.uid());
$$;
grant execute on function public.egi_is_tester() to authenticated;

-- Para añadir testers (la persona tiene que haber creado ya su cuenta):
--   insert into public.egi_testers (user_id, note)
--   select id, 'yo' from auth.users where email = 'correo@ejemplo.com'
--   on conflict do nothing;
-- Para quitar uno:
--   delete from public.egi_testers
--   where user_id = (select id from auth.users where email = 'correo@ejemplo.com');
-- Para ver la lista:
--   select u.email, t.note, t.added_at from public.egi_testers t join auth.users u on u.id = t.user_id;
