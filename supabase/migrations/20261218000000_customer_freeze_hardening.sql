-- Ensure customer freezing is available for existing installations.
alter table public.customers
  add column if not exists frozen boolean not null default false;

update public.customers
set frozen = false
where frozen is null;

create index if not exists customers_user_frozen_idx
  on public.customers(user_id, frozen);

grant select, update on public.customers to authenticated;
