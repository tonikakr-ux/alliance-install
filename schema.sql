-- alliance.install CRM — схема бази для Supabase
--
-- Як застосувати: Supabase → SQL Editor → New query → вставити весь файл → Run.
-- Файл можна запускати повторно: наявні дані він не видаляє.

begin;

-- ---------------------------------------------------------------------
--  Таблиці
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null default '',
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  color      text not null default '#2B59E8' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  app_role   text not null default 'installer' check (app_role in ('admin', 'foreman', 'installer')),
  created_at timestamptz not null default now()
);

create table if not exists public.sites (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'Новий об’єкт',
  address    text not null default '',
  client     text not null default '',
  contact    text not null default '',
  phone      text not null default '',
  link       text not null default '',
  notes      text not null default '',
  rev        bigint not null default 1,
  created_at timestamptz not null default now()
);

-- поділ об'єкта на зони: [{id, name, team: [user_id…]}], порядок у масиві = порядок у списку.
-- Задача посилається на зону через doc.zone_id; права ті самі, що й на об'єкт.
alter table public.sites add column if not exists zones_enabled boolean not null default false;
alter table public.sites add column if not exists zones jsonb not null default '[]'
  check (jsonb_typeof(zones) = 'array');

create sequence if not exists public.task_seq start 101;

-- doc: title, desc, tech, instr, siteNotes, cat, prio, start, due, blocked,
--      zone_id, checklist [{id, t, d}], comments [{id, type, u, text, ts}]
create table if not exists public.tasks (
  id         text primary key default ('AI-' || nextval('public.task_seq')) check (id ~ '^AI-[0-9]+$'),
  status     text not null default 'planned'
             check (status in ('idea', 'planned', 'ready', 'progress', 'review', 'done')),
  owner      uuid references public.profiles (user_id) on delete set null,
  team       uuid[] not null default '{}',
  site_id    uuid references public.sites (id) on delete restrict,
  position   double precision not null default 0,
  doc        jsonb not null default '{}' check (jsonb_typeof(doc) = 'object'),
  rev        bigint not null default 1,
  created_by uuid default auth.uid() references public.profiles (user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists tasks_status_idx on public.tasks (status);
create index if not exists tasks_owner_idx  on public.tasks (owner);
create index if not exists tasks_site_idx   on public.tasks (site_id);

-- ---------------------------------------------------------------------
--  Перевірка ролі. SECURITY DEFINER читає profiles в обхід RLS,
--  тому політики не викликають самі себе (немає нескінченної рекурсії).
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where user_id = (select auth.uid()) and app_role = 'admin');
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where user_id = (select auth.uid()) and app_role in ('admin', 'foreman'));
$$;

-- ---------------------------------------------------------------------
--  Профіль створюється автоматично під час реєстрації, завжди як installer
-- ---------------------------------------------------------------------
create or replace function public.make_profile(p_id uuid, p_email text, p_name text) returns void
language sql security definer set search_path = '' as $$
  insert into public.profiles (user_id, email, name, color)
  values (
    p_id,
    coalesce(p_email, ''),
    coalesce(nullif(btrim(left(btrim(p_name), 80)), ''),
             nullif(left(split_part(p_email, '@', 1), 80), ''), 'Без імені'),
    (array['#2B59E8','#7C5CE0','#0E9F9A','#E2632B','#139E68','#0784B5',
           '#4F46E5','#C77E00','#0EA5B7','#D4457A','#5B6785','#B4791F'])
      [1 + (select count(*) from public.profiles)::int % 12]
  )
  on conflict (user_id) do nothing;
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.make_profile(new.id, new.email, new.raw_user_meta_data ->> 'name');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- хто зареєструвався ще до запуску цього файлу
select public.make_profile(id, email, raw_user_meta_data ->> 'name')
from auth.users order by created_at;

-- ---------------------------------------------------------------------
--  Захист профілів: роль та email змінює лише адмін (або SQL Editor),
--  останнього адміна понизити не можна
-- ---------------------------------------------------------------------
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id <> old.user_id then
    raise exception 'Ідентифікатор профілю не змінюється' using errcode = '42501';
  end if;
  if (select auth.uid()) is not null and not public.is_admin()
     and (new.app_role <> old.app_role or new.email <> old.email) then
    raise exception 'Роль може змінити лише адміністратор' using errcode = '42501';
  end if;
  if old.app_role = 'admin' and new.app_role <> 'admin' then
    -- черга, щоб два адміни не понизили один одного одночасно
    perform pg_advisory_xact_lock(hashtext('alliance.last_admin'));
    if not exists (select 1 from public.profiles where app_role = 'admin' and user_id <> old.user_id) then
      raise exception 'Має лишитися принаймні один адміністратор' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_profile on public.profiles;
create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- ---------------------------------------------------------------------
--  Захист задач: виконавець змінює лише статус, порядок картки,
--  галочки чекліста та додає власні коментарі
-- ---------------------------------------------------------------------
create or replace function public.checklist_items(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(e - 'd' order by n), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality as x (e, n);
$$;

create or replace function public.guard_task() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid  := (select auth.uid());
  old_c jsonb := coalesce(old.doc -> 'comments', '[]'::jsonb);
  new_c jsonb := coalesce(new.doc -> 'comments', '[]'::jsonb);
begin
  if new.id <> old.id then
    raise exception 'Номер задачі не змінюється' using errcode = '42501';
  end if;

  if uid is not null and not public.is_manager() then
    if (new.owner, new.team, new.site_id, new.created_by, new.created_at)
         is distinct from (old.owner, old.team, old.site_id, old.created_by, old.created_at)
       or (new.doc - 'checklist' - 'comments') is distinct from (old.doc - 'checklist' - 'comments')
       or public.checklist_items(new.doc -> 'checklist')
         is distinct from public.checklist_items(old.doc -> 'checklist')
       or coalesce((select jsonb_agg(e order by n)
                    from jsonb_array_elements(new_c) with ordinality as x (e, n)
                    where n <= jsonb_array_length(old_c)), '[]'::jsonb) is distinct from old_c
       or exists (select 1 from jsonb_array_elements(new_c) with ordinality as x (e, n)
                  where n > jsonb_array_length(old_c) and e ->> 'u' is distinct from uid::text)
    then
      raise exception 'Монтажник може змінювати лише статус, чекліст і коментарі' using errcode = '42501';
    end if;
  end if;

  new.rev := old.rev + 1;
  return new;
end $$;

drop trigger if exists guard_task on public.tasks;
create trigger guard_task before update on public.tasks
  for each row execute function public.guard_task();

create or replace function public.bump_rev() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rev := old.rev + 1;
  return new;
end $$;

drop trigger if exists bump_rev on public.sites;
create trigger bump_rev before update on public.sites
  for each row execute function public.bump_rev();

-- ---------------------------------------------------------------------
--  Точкові зміни задачі. Кожна змінює лише свої поля, тому двоє людей,
--  що працюють з однією задачею, не затирають правки одне одного.
--  Виконуються з правами користувача, тож RLS і guard_task діють.
-- ---------------------------------------------------------------------
create or replace function public.patch_task(p_id text, p jsonb) returns setof public.tasks
language plpgsql security invoker set search_path = '' as $$
begin
  return query
  update public.tasks t set
    status   = coalesce(p ->> 'status', t.status),
    position = coalesce((p ->> 'position')::double precision, t.position),
    owner    = case when p ? 'owner'   then nullif(p ->> 'owner', '')::uuid   else t.owner   end,
    site_id  = case when p ? 'site_id' then nullif(p ->> 'site_id', '')::uuid else t.site_id end,
    team     = case when p ? 'team'
                 then array(select jsonb_array_elements_text(p -> 'team'))::uuid[] else t.team end,
    doc      = t.doc || (p - array['status', 'position', 'owner', 'site_id', 'team', 'comments'])
  where t.id = p_id
  returning t.*;
  if not found then
    raise exception 'Задачу не знайдено або немає прав на її зміну' using errcode = '42501';
  end if;
end $$;

create or replace function public.toggle_check(p_id text, p_item text, p_done boolean)
returns setof public.tasks
language plpgsql security invoker set search_path = '' as $$
begin
  return query
  update public.tasks t set doc = jsonb_set(t.doc, '{checklist}', (
    select coalesce(jsonb_agg(case when e ->> 'id' = p_item
                                   then e || jsonb_build_object('d', p_done) else e end order by n), '[]'::jsonb)
    from jsonb_array_elements(coalesce(t.doc -> 'checklist', '[]'::jsonb)) with ordinality as x (e, n)))
  where t.id = p_id
  returning t.*;
  if not found then
    raise exception 'Задачу не знайдено або немає прав на її зміну' using errcode = '42501';
  end if;
end $$;

create or replace function public.add_comment(p_id text, p_text text, p_type text default 'comment')
returns setof public.tasks
language plpgsql security invoker set search_path = '' as $$
begin
  if btrim(coalesce(p_text, '')) = '' or char_length(p_text) > 5000 then
    raise exception 'Коментар порожній або задовгий' using errcode = '22023';
  end if;
  return query
  update public.tasks t set doc = jsonb_set(t.doc, '{comments}',
    coalesce(t.doc -> 'comments', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'u', auth.uid(), 'ts', now(), 'text', btrim(p_text),
      'type', case when p_type = 'update' then 'update' else 'comment' end)))
  where t.id = p_id
  returning t.*;
  if not found then
    raise exception 'Задачу не знайдено або немає прав на її зміну' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
--  RLS
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.sites    enable row level security;
alter table public.tasks    enable row level security;

drop policy if exists profiles_read   on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using      (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists sites_read   on public.sites;
drop policy if exists sites_insert on public.sites;
drop policy if exists sites_update on public.sites;
drop policy if exists sites_delete on public.sites;
create policy sites_read   on public.sites for select to authenticated using (true);
create policy sites_insert on public.sites for insert to authenticated with check ((select public.is_manager()));
create policy sites_update on public.sites for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy sites_delete on public.sites for delete to authenticated using ((select public.is_manager()));

drop policy if exists tasks_read   on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;
create policy tasks_read   on public.tasks for select to authenticated using (true);
create policy tasks_insert on public.tasks for insert to authenticated with check ((select public.is_manager()));
create policy tasks_update on public.tasks for update to authenticated
  using      ((select public.is_manager()) or owner = (select auth.uid()) or (select auth.uid()) = any (team))
  with check ((select public.is_manager()) or owner = (select auth.uid()) or (select auth.uid()) = any (team));
create policy tasks_delete on public.tasks for delete to authenticated using ((select public.is_manager()));

-- ---------------------------------------------------------------------
--  Права доступу: без входу (роль anon) — нічого
-- ---------------------------------------------------------------------
revoke all on public.profiles, public.sites, public.tasks from anon, authenticated;
grant select, update                 on public.profiles to authenticated;
grant select, insert, update, delete on public.sites    to authenticated;
grant select, insert, update, delete on public.tasks    to authenticated;
revoke all on sequence public.task_seq from anon, authenticated;
grant usage on sequence public.task_seq to authenticated;

revoke execute on function
  public.make_profile(uuid, text, text), public.handle_new_user(), public.guard_profile(),
  public.guard_task(), public.bump_rev()
  from public, anon, authenticated;
revoke execute on function
  public.is_admin(), public.is_manager(), public.checklist_items(jsonb), public.patch_task(text, jsonb),
  public.toggle_check(text, text, boolean), public.add_comment(text, text, text)
  from public, anon;
grant execute on function
  public.is_admin(), public.is_manager(), public.patch_task(text, jsonb),
  public.toggle_check(text, text, boolean), public.add_comment(text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
--  Realtime: зміни колег з'являються без перезавантаження сторінки
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['profiles', 'sites', 'tasks'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;

-- оновити кеш API, щоб нові таблиці були доступні одразу
notify pgrst, 'reload schema';
