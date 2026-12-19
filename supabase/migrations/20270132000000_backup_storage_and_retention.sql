-- Private cloud backup archive storage and retention metadata.

insert into storage.buckets (id, name, public)
values ('segilly-backups', 'segilly-backups', false)
on conflict (id) do update set public = false;

drop policy if exists "Users upload own backups" on storage.objects;
create policy "Users upload own backups" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'segilly-backups' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users read own backups" on storage.objects;
create policy "Users read own backups" on storage.objects
  for select to authenticated
  using (bucket_id = 'segilly-backups' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users delete own backups" on storage.objects;
create policy "Users delete own backups" on storage.objects
  for delete to authenticated
  using (bucket_id = 'segilly-backups' and (storage.foldername(name))[1] = auth.uid()::text);

alter table public.shop_settings
  add column if not exists backup_retention_days integer not null default 30
  check (backup_retention_days between 1 and 3650);

create table if not exists public.backup_archives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  encrypted boolean not null default true,
  compressed boolean not null default true,
  table_count integer not null default 0,
  row_count integer not null default 0,
  file_size bigint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists backup_archives_user_created_idx
  on public.backup_archives(user_id, created_at desc);

alter table public.backup_archives enable row level security;
drop policy if exists "Users manage own backup archives" on public.backup_archives;
create policy "Users manage own backup archives" on public.backup_archives
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, delete on public.backup_archives to authenticated;
grant all on public.backup_archives to service_role;
