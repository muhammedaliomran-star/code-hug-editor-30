-- Make cancelling a sales draft idempotent. A repeated click or a stale
-- dialog must never leave the reservation locked or fail on a duplicate
-- treasury reversal.

create or replace function public.cancel_sales_draft(
  p_draft_id uuid,
  p_refund boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_draft public.sales_drafts;
  v_item record;
  v_refund_reference text;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;

  select * into v_draft
    from public.sales_drafts
   where id = p_draft_id and user_id = v_user
   for update;
  if not found then raise exception 'المسودة غير موجودة'; end if;

  -- The operation is intentionally idempotent. If another click already
  -- cancelled it, the requested end state is already satisfied.
  if v_draft.status = 'cancelled' then return; end if;
  if v_draft.status not in ('draft', 'held') then
    raise exception 'المسودة غير قابلة للإلغاء';
  end if;

  for v_item in
    select stock_item_id, quantity
      from public.sales_draft_items
     where draft_id = p_draft_id and user_id = v_user
  loop
    if v_item.stock_item_id is not null then
      update public.stock_items
         set reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
             updated_at = now()
       where id = v_item.stock_item_id and user_id = v_user;
    end if;
  end loop;

  for v_item in
    select *
      from public.sales_draft_deposits
     where draft_id = p_draft_id and user_id = v_user and status = 'held'
     for update
  loop
    if p_refund then
      update public.sales_draft_deposits
         set status = 'refunded', updated_at = now()
       where id = v_item.id;

      v_refund_reference := 'sales-draft-deposit-refund:' || v_item.id::text;
      if not exists (
        select 1 from public.treasury_transactions
         where user_id = v_user and reference_number = v_refund_reference
      ) then
        insert into public.treasury_transactions(
          user_id, from_account_id, type, amount, category, description, reference_number
        ) values (
          v_user, coalesce(nullif(v_item.account_id, ''), 'acc-cash-main'),
          'manual_out', v_item.amount, 'رد عربون', 'رد عربون مسودة بيع', v_refund_reference
        );
      end if;
    else
      update public.sales_draft_deposits
         set status = 'forfeited', updated_at = now()
       where id = v_item.id;
    end if;
  end loop;

  update public.sales_drafts
     set status = 'cancelled', updated_at = now()
   where id = p_draft_id and user_id = v_user;
end;
$$;

revoke all on function public.cancel_sales_draft(uuid, boolean) from public, anon;
grant execute on function public.cancel_sales_draft(uuid, boolean) to authenticated;
