-- Permanent removal of paper-ledger account sharing.
-- This intentionally deletes share tokens, access logs, settings, and RPCs.

drop function if exists public.create_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean);
drop function if exists public.update_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean);
drop function if exists public.get_paper_ledger_share_links_v3(uuid);
drop function if exists public.revoke_paper_ledger_share_v3(uuid);
drop function if exists public.get_public_paper_ledger_share_v3(uuid, text, text);

drop function if exists public.create_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean);
drop function if exists public.update_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean);
drop function if exists public.get_paper_ledger_share_tokens(uuid);
drop function if exists public.get_paper_ledger_share_token_events(uuid);
drop function if exists public.revoke_paper_ledger_share_token(uuid);

drop function if exists public.create_paper_ledger_share_token(uuid, timestamptz, integer, text);
drop function if exists public.create_paper_ledger_share_token(uuid, timestamptz, integer);
drop function if exists public.create_paper_ledger_share_token(uuid, timestamptz);
drop function if exists public.update_paper_ledger_share_settings(uuid, timestamptz, integer, text);
drop function if exists public.update_paper_ledger_share_settings(uuid, timestamptz, integer);
drop function if exists public.get_paper_ledger_share_settings(uuid);
drop function if exists public.revoke_paper_ledger_share_tokens(uuid);

drop function if exists public.get_paper_ledger_share_access_log(uuid);
drop function if exists public.get_public_paper_ledger_share(uuid, text, text);
drop function if exists public.get_public_paper_ledger_share(uuid, text);
drop function if exists public.get_public_paper_ledger_share(uuid);

drop table if exists public.paper_ledger_share_token_events cascade;
drop table if exists public.paper_ledger_share_access_logs cascade;
drop table if exists public.paper_ledger_share_tokens cascade;

notify pgrst, 'reload schema';
