-- Run once in Supabase Dashboard → SQL Editor.
create table if not exists public.topics (
  id text primary key,
  name text not null check (char_length(name) <= 45),
  icon text not null default 'generic',
  icon_data text not null default '' check (char_length(icon_data) <= 180000),
  day text not null default 'day1',
  position int not null default 0
);

-- Workshop days (Day 1, Day 2, ...) are editable in Settings → Topics.
create table if not exists public.days (
  id text primary key,
  name text not null check (char_length(name) <= 45),
  position int not null default 0
);
insert into public.days (id, name, position) values ('day1', 'Day 1', 0), ('day2', 'Day 2', 1) on conflict (id) do nothing;
-- Older installs limited topics to day1/day2; days now come from the table above.
alter table public.topics drop constraint if exists topics_day_check;

create table if not exists public.prompts (
  id text primary key,
  topic_id text not null references public.topics(id) on delete cascade,
  name text not null check (char_length(name) <= 65),
  text text not null default '' check (char_length(text) <= 200000),
  position int not null default 0
);
create index if not exists prompts_topic_id_idx on public.prompts(topic_id);

create table if not exists public.links (
  id text primary key,
  name text not null check (char_length(name) <= 65),
  url text not null check (url ~ '^https?://'),
  position int not null default 0
);

-- Only signed-in users (the account created by npm run create-user) can read or write.
-- Also turn OFF public sign-ups: Dashboard → Authentication → Sign In / Providers → "Allow new users to sign up".
alter table public.topics enable row level security;
alter table public.prompts enable row level security;
alter table public.links enable row level security;
alter table public.days enable row level security;
drop policy if exists "anon all" on public.topics;
drop policy if exists "anon all" on public.prompts;
drop policy if exists "anon all" on public.links;
drop policy if exists "signed in all" on public.topics;
drop policy if exists "signed in all" on public.prompts;
drop policy if exists "signed in all" on public.links;
drop policy if exists "signed in all" on public.days;
create policy "signed in all" on public.topics for all to authenticated using (true) with check (true);
create policy "signed in all" on public.prompts for all to authenticated using (true) with check (true);
create policy "signed in all" on public.links for all to authenticated using (true) with check (true);
create policy "signed in all" on public.days for all to authenticated using (true) with check (true);
revoke all on public.topics, public.prompts, public.links, public.days from anon;
grant select, insert, update, delete on public.topics, public.prompts, public.links, public.days to authenticated;
