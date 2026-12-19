-- Keep the database copy of a sales draft synchronized with the edited
-- products before conversion. This prevents deleted draft items from being
-- reintroduced by convert_sales_draft.

create or replace function public.update_sales_draft_items(
  p_draft_id uuid,
  p_customer_id uuid default null,
  p_total numeric default 0,
  p_discount_pct numeric default 0,
  p_discount_amount numeric default 0,
  p_tax_pct numeric default 0,
  p_tax_amount numeric default 0,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb,
  p_expires_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_draft public.sales_drafts;
  v_item record;
  v_json jsonb;
  v_stock public.stock_items;
  v_stock_id uuid;
  v_qty integer;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'يجب إضافة صنف واحد على الأقل للمسودة';
  end if;

  select * into v_draft
    from public.sales_drafts
   where id = p_draft_id and user_id = v_user
   for update;
  if not found then raise exception 'المسودة غير موجودة'; end if;
  if v_draft.status not in ('draft', 'held') then raise exception 'المسودة غير قابلة للتعديل'; end if;
  if v_draft.expires_at is not null and v_draft.expires_at <= now() then
    raise exception 'انتهت صلاحية المسودة';
  end if;

  -- Release the reservation held by the previous item list first. The whole
  -- function is transactional, so any later validation error rolls this back.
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
  delete from public.sales_draft_items where draft_id = p_draft_id and user_id = v_user;

  for v_json in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_json->>'quantity')::integer, 0);
    if v_qty <= 0 then raise exception 'كمية غير صحيحة في المسودة'; end if;
    v_stock_id := nullif(v_json->>'stock_item_id', '')::uuid;

    if v_stock_id is not null then
      select * into v_stock
        from public.stock_items
       where id = v_stock_id and user_id = v_user
       for update;
      if not found then raise exception 'صنف المخزون غير موجود'; end if;
      if v_stock.quantity - v_stock.reserved_quantity < v_qty then
        raise exception 'الكمية المتاحة للحجز من «%» هي % فقط', v_stock.name,
          greatest(0, v_stock.quantity - v_stock.reserved_quantity);
      end if;
      update public.stock_items
         set reserved_quantity = reserved_quantity + v_qty, updated_at = now()
       where id = v_stock_id and user_id = v_user;
    end if;

    insert into public.sales_draft_items(
      user_id, draft_id, stock_item_id, name, cost, price, discount_pct, tax_pct, quantity
    ) values (
      v_user, p_draft_id, v_stock_id,
      trim(v_json->>'name'),
      coalesce((v_json->>'cost')::numeric, 0),
      coalesce((v_json->>'price')::numeric, 0),
      least(100, greatest(0, coalesce((v_json->>'discount_pct')::numeric, 0))),
      greatest(0, coalesce((v_json->>'tax_pct')::numeric, 0)),
      v_qty
    );
  end loop;

  update public.sales_drafts
     set customer_id = p_customer_id,
         total = coalesce(p_total, 0),
         discount_pct = coalesce(p_discount_pct, 0),
         discount_amount = coalesce(p_discount_amount, 0),
         tax_pct = coalesce(p_tax_pct, 0),
         tax_amount = coalesce(p_tax_amount, 0),
         notes = p_notes,
         expires_at = coalesce(p_expires_at, expires_at),
         updated_at = now()
   where id = p_draft_id and user_id = v_user;

  return jsonb_build_object('id', p_draft_id, 'items_count', jsonb_array_length(p_items));
end;
$$;

revoke all on function public.update_sales_draft_items(uuid,uuid,numeric,numeric,numeric,numeric,numeric,text,jsonb,timestamptz) from public, anon;
grant execute on function public.update_sales_draft_items(uuid,uuid,numeric,numeric,numeric,numeric,numeric,text,jsonb,timestamptz) to authenticated;
