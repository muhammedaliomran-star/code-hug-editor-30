-- Remove every direct table privilege from authenticated users.
-- RLS does not protect TRUNCATE, so revoke it explicitly as well.

revoke all privileges on table public.treasury_transactions from authenticated;
grant select on table public.treasury_transactions to authenticated;

