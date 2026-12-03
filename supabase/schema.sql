-- Safe Journey · travesías compartidas (Supabase)
-- Pégalo entero en Supabase → SQL Editor → Run. Se puede volver a ejecutar sin problema.
--
-- Seguridad: las tablas no son accesibles directamente desde la app (RLS activado y sin políticas).
-- La app solo puede usar las funciones de abajo, y todas exigen el código de la travesía.
-- Sin el código no se puede leer ni escribir nada, ni listar travesías.

create table if not exists public.trips (
  code       text primary key check (code ~ '^[A-Z0-9]{10}$'),
  data       jsonb not null,                       -- origen, destino, salida y barco
  created_at timestamptz not null default now()
);

create table if not exists public.entries (
  id         text primary key check (id ~ '^[A-Za-z0-9_-]{6,40}$'),   -- lo genera el móvil (subida idempotente sin cobertura)
  trip       text not null references public.trips(code) on delete cascade,
  author     text not null check (char_length(author) between 1 and 40),
  t          timestamptz not null,
  lat        double precision not null check (lat between -90 and 90),
  lon        double precision not null check (lon between -180 and 180),
  note       text not null default '' check (char_length(note) <= 2000),
  photo      text check (photo is null or photo ~ '^[A-Z0-9]{10}/[A-Za-z0-9_-]{6,40}\.jpg$'),
  extra      jsonb not null default '{}'::jsonb,   -- distancia, desvío, llegada estimada…
  deleted    boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists entries_trip_updated on public.entries (trip, updated_at);

alter table public.trips   enable row level security;
alter table public.entries enable row level security;
revoke all on public.trips, public.entries from anon, authenticated;

-- Crear una travesía compartida
create or replace function public.sj_trip_create(p_code text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if octet_length(p_data::text) > 20000 then raise exception 'datos demasiado grandes'; end if;
  insert into trips (code, data) values (p_code, p_data);
end $$;

-- Leer los datos de una travesía (para unirse)
create or replace function public.sj_trip_get(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select data from trips where code = p_code
$$;

-- Anotaciones nuevas o cambiadas desde p_since (incluye las borradas, para sincronizar borrados)
create or replace function public.sj_entries(p_code text, p_since timestamptz default '1970-01-01')
returns setof public.entries language sql stable security definer set search_path = public as $$
  select * from entries where trip = p_code and updated_at > p_since order by updated_at
$$;

-- Subir una anotación (si ya existe con ese id, no se duplica)
create or replace function public.sj_entry_put(p_code text, p_entry jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from trips where code = p_code) then raise exception 'travesía desconocida'; end if;
  if octet_length(coalesce(p_entry->>'extra', '')) > 4000 then raise exception 'datos demasiado grandes'; end if;
  insert into entries (id, trip, author, t, lat, lon, note, photo, extra)
  values (p_entry->>'id', p_code, p_entry->>'author', (p_entry->>'t')::timestamptz,
          (p_entry->>'lat')::double precision, (p_entry->>'lon')::double precision,
          coalesce(p_entry->>'note', ''), p_entry->>'photo', coalesce(p_entry->'extra', '{}'::jsonb))
  on conflict (id) do nothing;
end $$;

-- Borrar una anotación propia (queda marcada como borrada para que desaparezca en todos los móviles)
create or replace function public.sj_entry_delete(p_code text, p_id text, p_author text)
returns void language sql security definer set search_path = public as $$
  update entries set deleted = true, note = '', photo = null, updated_at = now()
  where trip = p_code and id = p_id and author = p_author
$$;

-- ¿Existe la travesía? (lo usa la política de subida de fotos)
create or replace function public.sj_trip_exists(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from trips where code = p_code)
$$;

grant execute on function public.sj_trip_create(text, jsonb), public.sj_trip_get(text),
  public.sj_entries(text, timestamptz), public.sj_entry_put(text, jsonb),
  public.sj_entry_delete(text, text, text), public.sj_trip_exists(text) to anon, authenticated;

-- Fotos: almacén público de lectura (las rutas llevan el código y un id al azar: no se pueden adivinar ni listar).
-- Máximo 3 MB por foto y solo imágenes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sj-photos', 'sj-photos', true, 3145728, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];

drop policy if exists "sj subir fotos a travesias existentes" on storage.objects;
create policy "sj subir fotos a travesias existentes" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'sj-photos'
    and name ~ '^[A-Z0-9]{10}/[A-Za-z0-9_-]{6,40}\.jpg$'
    and public.sj_trip_exists((storage.foldername(name))[1])
  );
