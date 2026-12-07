-- =====================================================================
--  Crew Planner v3 – Datenbank-Schema für Supabase
--  Komplett im SQL Editor ausführen (Run).
--  ACHTUNG: Löscht alle bisherigen Pläne (Profile/Accounts bleiben).
-- =====================================================================

create extension if not exists pgcrypto;

-- Alte v1-Tabellen entfernen
drop table if exists public.items        cascade;
drop table if exists public.categories   cascade;
drop table if exists public.guests       cascade;
drop table if exists public.list_items   cascade;
drop table if exists public.lists        cascade;
drop table if exists public.rsvps        cascade;
drop table if exists public.events       cascade;
drop table if exists public.nights       cascade;
drop table if exists public.stays        cascade;
drop table if exists public.legs         cascade;
drop table if exists public.stations     cascade;
drop table if exists public.participants cascade;
drop table if exists public.plan_members cascade;
drop table if exists public.plans        cascade;
drop function if exists public.create_plan(text,text,text,text,date,date,text);
drop function if exists public.create_followup(uuid,text,text,date,date,uuid[]);
drop function if exists public.create_plan(text,text,text,text,date,date,text,uuid);

-- ---------------------------------------------------------------------
--  Tabellen
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  created_at   timestamptz not null default now()
);

create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users on delete cascade,
  parent_id   uuid references public.plans on delete set null,   -- Folgeplan von …
  title       text not null,
  template    text not null default 'event' check (template in ('event','roadtrip','group')),
  modules     text[] not null default '{travel,sleep,program,lists,map}',
  emoji       text not null default '✈️',
  location    text,
  start_date  date,
  end_date    date,
  description text,
  info        text,
  invite_code text not null unique default encode(gen_random_bytes(5), 'hex'),
  created_at  timestamptz not null default now()
);

-- Zugriff: wer den Plan sehen darf
create table public.plan_members (
  plan_id   uuid not null references public.plans on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  role      text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (plan_id, user_id)
);

-- Teilnehmer: jede Person im Plan, optional mit Account verknüpft (= „geclaimt“)
create table public.participants (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans on delete cascade,
  user_id    uuid references auth.users on delete set null,
  name       text not null,
  note       text,
  local      boolean not null default false,  -- vor Ort zu Hause → braucht keinen Schlafplatz
  from_date  date,                            -- Zeitraum manuell (sonst aus An-/Abreise)
  to_date    date,
  claimed_at timestamptz,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (plan_id, user_id)
);

-- Stationen: Orte mit Zeitraum (Silvester-Wohnung, Zwischenstopp, Törn, Airbnb …)
create table public.stations (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans on delete cascade,
  name       text not null,
  place      text,
  lat        double precision, lng double precision,
  start_date date,
  end_date   date,
  notes      text,
  created_at timestamptz not null default now()
);

-- Reiseabschnitte: Anreise / Abreise / Gruppenfahrt zwischen Stationen / Danach
create table public.legs (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references public.plans on delete cascade,
  phase         text not null default 'arrival' check (phase in ('arrival','departure','move','onward')),
  mode          text not null default 'flight' check (mode in ('flight','train','car','bus','other')),
  ref           text,
  participants  uuid[] not null default '{}',
  dep_place     text, dep_code text, dep_lat double precision, dep_lng double precision,
  dep_at        timestamp,
  arr_place     text, arr_code text, arr_lat double precision, arr_lng double precision,
  arr_at        timestamp,
  needs_pickup  boolean not null default false,
  pickup_by     uuid references public.participants on delete set null,
  notes         text,
  created_by    uuid default auth.uid() references auth.users on delete set null,
  created_at    timestamptz not null default now()
);

-- Schlafplätze / Unterkünfte
create table public.stays (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans on delete cascade,
  station_id uuid references public.stations on delete set null,
  everyone   boolean not null default false,   -- alle Anwesenden der Station schlafen hier
  name       text not null,
  address    text,
  lat        double precision, lng double precision,
  capacity   int,
  notes      text,
  created_at timestamptz not null default now()
);

-- Wer schläft in welcher Nacht wo (Nacht = Datum des Abends)
create table public.nights (
  plan_id        uuid not null references public.plans on delete cascade,
  participant_id uuid not null references public.participants on delete cascade,
  night          date not null,
  stay_id        uuid not null references public.stays on delete cascade,
  primary key (participant_id, night)
);

-- Programm
create table public.events (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans on delete cascade,
  station_id uuid references public.stations on delete set null,
  title      text not null,
  start_at   timestamp,
  end_at     timestamp,
  place      text,
  lat        double precision, lng double precision,
  notes      text,
  created_at timestamptz not null default now()
);

create table public.rsvps (
  plan_id        uuid not null references public.plans on delete cascade,
  event_id       uuid not null references public.events on delete cascade,
  participant_id uuid not null references public.participants on delete cascade,
  status         text not null check (status in ('yes','maybe','no')),
  primary key (event_id, participant_id)
);

-- Listen („Wer bringt was“)
create table public.lists (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.plans on delete cascade,
  name       text not null,
  emoji      text not null default '🎒',
  created_at timestamptz not null default now()
);
create table public.list_items (
  id             uuid primary key default gen_random_uuid(),
  plan_id        uuid not null references public.plans on delete cascade,
  list_id        uuid not null references public.lists on delete cascade,
  title          text not null,
  participant_id uuid references public.participants on delete set null,
  done           boolean not null default false,
  created_at     timestamptz not null default now()
);

-- Gemeinsamer Flug-Cache: einmal eingetragen → für alle vorausgefüllt
create table if not exists public.flight_cache (
  ref        text not null,
  date       date not null,
  dep_code   text, dep_name text, dep_lat double precision, dep_lng double precision,
  arr_code   text, arr_name text, arr_lat double precision, arr_lng double precision,
  dep_time   text, arr_time text, arr_day_offset int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (ref, date)
);

create index on public.participants (plan_id);
create index on public.legs (plan_id);
create index on public.stations (plan_id);
create index on public.stays (plan_id);
create index on public.nights (plan_id);
create index on public.events (plan_id);
create index on public.rsvps (plan_id);
create index on public.list_items (plan_id);
create index if not exists members_user_idx on public.plan_members (user_id);

-- ---------------------------------------------------------------------
--  Hilfsfunktionen
-- ---------------------------------------------------------------------
create or replace function public.is_member(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from plan_members where plan_id = p and user_id = auth.uid());
$$;

create or replace function public.is_owner(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from plans where id = p and owner_id = auth.uid());
$$;

create or replace function public.shares_plan_with(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from plan_members a join plan_members b on a.plan_id = b.plan_id
    where a.user_id = auth.uid() and b.user_id = other);
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Teilnehmer gelöscht → aus Reiseabschnitten entfernen
create or replace function public.participant_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update legs set participants = array_remove(participants, old.id) where plan_id = old.plan_id and old.id = any(participants);
  return old;
end $$;
create trigger participant_cleanup after delete on public.participants
  for each row execute function public.participant_cleanup();

-- Plan anlegen (+ Mitgliedschaft, eigener Teilnehmer, Station, Liste je nach Vorlage)
create or replace function public.create_plan(
  p_title text, p_template text, p_emoji text, p_location text,
  p_start date, p_end date, p_description text, p_parent uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; nm text; t text := coalesce(p_template, 'event');
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into plans (owner_id, parent_id, title, template, modules, emoji, location, start_date, end_date, description)
  values (auth.uid(), p_parent, p_title, t,
          case t when 'roadtrip' then '{route,travel,program,lists,map}'::text[]
                 when 'group'    then '{route,travel,sleep,program,lists,map}'::text[]
                 else '{travel,sleep,program,lists,map}'::text[] end,
          coalesce(nullif(p_emoji,''),'✈️'), p_location, p_start, p_end, p_description)
  returning id into pid;
  insert into plan_members (plan_id, user_id, role) values (pid, auth.uid(), 'owner');
  select display_name into nm from profiles where id = auth.uid();
  insert into participants (plan_id, user_id, name, claimed_at) values (pid, auth.uid(), coalesce(nullif(nm,''),'Ich'), now());
  if t = 'event' or p_location is not null then
    insert into stations (plan_id, name, place, start_date, end_date)
    values (pid, coalesce(p_location, p_title), p_location, p_start, p_end);
  end if;
  insert into lists (plan_id, name, emoji) values (pid,
    case t when 'event' then 'Wer bringt was' when 'group' then 'Einkaufsliste' else 'Packliste' end,
    case t when 'event' then '🍾' when 'group' then '🛒' else '🎒' end);
  return pid;
end $$;

-- Folgeplan: neue Reise mit ausgewählten Teilnehmern (als übernehmbare Profile)
create or replace function public.create_followup(
  p_parent uuid, p_title text, p_location text, p_start date, p_end date, p_participants uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; r record;
begin
  if not is_member(p_parent) then raise exception 'kein Zugriff'; end if;
  pid := create_plan(p_title, 'group', '🧭', p_location, p_start, p_end, null, p_parent);
  for r in select * from participants where plan_id = p_parent and id = any(p_participants)
           and (user_id is null or user_id <> auth.uid()) loop
    insert into participants (plan_id, name, note) values (pid, r.name, r.note);
  end loop;
  return pid;
end $$;

-- Per Code beitreten
create or replace function public.join_plan(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select id into pid from plans where invite_code = lower(trim(p_code));
  if pid is null then raise exception 'Einladungscode ungültig'; end if;
  insert into plan_members (plan_id, user_id) values (pid, auth.uid()) on conflict do nothing;
  return pid;
end $$;

-- Vorhandenes Profil übernehmen
create or replace function public.claim_participant(p_participant uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  select plan_id into pid from participants where id = p_participant;
  if pid is null or not is_member(pid) then raise exception 'kein Zugriff'; end if;
  if exists (select 1 from participants where plan_id = pid and user_id = auth.uid()) then
    raise exception 'Du hast in diesem Plan schon ein Profil'; end if;
  update participants set user_id = auth.uid(), claimed_at = now()
   where id = p_participant and user_id is null;
  if not found then raise exception 'Dieses Profil wurde schon übernommen'; end if;
end $$;

-- Als neue Person beitreten
create or replace function public.add_self(p_plan uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not is_member(p_plan) then raise exception 'kein Zugriff'; end if;
  select id into nid from participants where plan_id = p_plan and user_id = auth.uid();
  if nid is not null then return nid; end if;
  insert into participants (plan_id, user_id, name, claimed_at) values (p_plan, auth.uid(), p_name, now())
  returning id into nid;
  return nid;
end $$;

-- Verknüpfung lösen (Organisator) bzw. eigenes Profil freigeben
create or replace function public.unclaim_participant(p_participant uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid; u uuid;
begin
  select plan_id, user_id into pid, u from participants where id = p_participant;
  if not (is_owner(pid) or u = auth.uid()) then raise exception 'nur Organisator'; end if;
  if u = (select owner_id from plans where id = pid) then raise exception 'Organisator-Profil bleibt verknüpft'; end if;
  update participants set user_id = null, claimed_at = null where id = p_participant;
end $$;

create or replace function public.rotate_invite(p_plan uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text := encode(gen_random_bytes(5), 'hex');
begin
  if not is_owner(p_plan) then raise exception 'nur Organisator'; end if;
  update plans set invite_code = c where id = p_plan;
  return c;
end $$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.plans        enable row level security;
alter table public.plan_members enable row level security;
alter table public.flight_cache enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (id = auth.uid() or shares_plan_with(id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy plans_select on public.plans for select using (owner_id = auth.uid() or is_member(id));
create policy plans_update on public.plans for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy plans_delete on public.plans for delete using (owner_id = auth.uid());

create policy members_select on public.plan_members for select using (is_member(plan_id));
create policy members_delete on public.plan_members for delete
  using (role <> 'owner' and (user_id = auth.uid() or is_owner(plan_id)));

drop policy if exists flight_cache_rw on public.flight_cache;
create policy flight_cache_rw on public.flight_cache for all to authenticated using (true) with check (true);

do $$
declare t text;
begin
  foreach t in array array['participants','stations','legs','stays','nights','events','rsvps','lists','list_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %1$s_all on public.%1$s for all using (is_member(plan_id)) with check (is_member(plan_id))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
--  Rechte (neue Supabase-Projekte geben Tabellen nicht automatisch frei)
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------
--  Realtime
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['plans','plan_members','participants','stations','legs','stays','nights','events','rsvps','lists','list_items'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
