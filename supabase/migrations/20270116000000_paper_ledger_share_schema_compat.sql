-- Compatibility repair for installations where the clean share table exists
-- but one or more security-control columns were not created.

alter table if exists public.paper_ledger_share_tokens
  add column if not exists expires_at timestamptz,
  add column if not exists max_views integer,
  add column if not exists view_count integer not null default 0,
  add column if not exists pin_hash text,
  add column if not exists revoked_at timestamptz,
  add column if not exists last_viewed_at timestamptz;

alter table if exists public.paper_ledger_share_tokens
  drop constraint if exists paper_ledger_share_tokens_max_views_check;

alter table if exists public.paper_ledger_share_tokens
  add constraint paper_ledger_share_tokens_max_views_check
  check (max_views is null or max_views > 0);

alter table if exists public.paper_ledger_share_tokens
  drop constraint if exists paper_ledger_share_tokens_view_count_check;

alter table if exists public.paper_ledger_share_tokens
  add constraint paper_ledger_share_tokens_view_count_check
  check (view_count >= 0);

create index if not exists paper_ledger_share_tokens_customer_idx
  on public.paper_ledger_share_tokens(customer_id, user_id, created_at desc);

notify pgrst, 'reload schema';
