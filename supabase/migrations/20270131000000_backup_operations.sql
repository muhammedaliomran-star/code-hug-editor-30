-- Persistent backup operation history.
-- The backup file itself is never stored here; this table records status,
-- counts, and conflict details so the owner can verify what happened.

create table if not exists public.backup_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_type text not null check (operation_type in ('export_json', 'export_excel', 'restore', 'dry_run', 'auto_export')),
  status text not null check (status in ('success', 'failed')),
  source text not null default 'manual' check (source in ('manual', 'automatic')),
  table_count integer,
  row_count integer,
  inserted_count integer,
  skipped_count integer,
  failed_count integer,
  skipped_details jsonb not null default '[]'::jsonb,
  error_message text,
  file_size bigint,
  created_at timestamptz not null default now()
);

create index if not exists backup_operations_user_created_idx
  on public.backup_operations(user_id, created_at desc);

alter table public.backup_operations enable row level security;

drop policy if exists "Users read own backup operations" on public.backup_operations;
create policy "Users read own backup operations" on public.backup_operations
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users insert own backup operations" on public.backup_operations;
create policy "Users insert own backup operations" on public.backup_operations
  for insert to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.backup_operations to authenticated;
grant all on public.backup_operations to service_role;
