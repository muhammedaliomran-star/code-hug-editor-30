-- Required by paper-ledger share PIN hashing.
create extension if not exists pgcrypto;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

alter function public.create_paper_ledger_share_token_v4(uuid, timestamptz, integer, text)
  set search_path = public, extensions;

alter function public.get_public_paper_ledger_share_v4(uuid, text, text)
  set search_path = public, extensions;

notify pgrst, 'reload schema';
