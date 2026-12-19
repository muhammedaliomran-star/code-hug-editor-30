-- Backup hardening follow-up.
-- Keeps the client and SQL restore contracts aligned:
--   * supports tables whose primary key is user_id or token, not only id;
--   * includes purchase_attachments in restore and wipe;
--   * keeps shop_settings during a factory reset;
--   * validates the same primary-key contract used by the client manifest.

create or replace function public.restore_backup(
  p_tables jsonb,
  p_exported_by text default null,
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order text[] := array[
    'customers', 'suppliers', 'stock_items', 'expenses', 'branches',
    'shipping_carriers', 'shipping_zones', 'shop_settings',
    'legacy_installment_plans', 'legacy_installments',
    'customer_legacy_installments', 'customer_legacy_paper_payments',
    'sales_drafts', 'invoices', 'purchases', 'invoice_number_sequences',
    'purchase_number_counters', 'invoice_items', 'payments',
    'invoice_installments', 'customer_legacy_installment_payments',
    'customer_legacy_paper_payment_items', 'purchase_items',
    'supplier_payments', 'purchase_attachments', 'sales_draft_items',
    'sales_draft_deposits', 'treasury_transactions', 'treasury_accounts',
    'treasury_manual_transactions', 'treasury_transfers',
    'treasury_denomination_audits', 'payment_vouchers', 'invoice_refunds',
    'return_records', 'return_items', 'shipments', 'carrier_settlements',
    'delivery_attempts', 'stock_adjustments', 'stock_movements',
    'warehouse_items', 'daily_notes', 'paper_ledger_share_tokens',
    'paper_ledger_share_access_logs', 'paper_ledger_share_token_events',
    'audit_events', 'audit_logs', 'staff_members', 'staff_attendance',
    'shifts', 'collection_promises', 'collection_call_logs',
    'collection_snoozes', 'held_invoices', 'expense_metadata',
    'recurring_expenses', 'category_budgets', 'expense_settings',
    'promo_coupons', 'qty_offers', 'bundles', 'loyalty_config',
    'licenses', 'admin_settings'
  ];
  v_key text;
  v_rows jsonb;
  v_row jsonb;
  v_clean jsonb;
  v_cols text[];
  v_has_user boolean;
  v_primary_key text;
  v_is_user_scoped boolean;
  v_conflict boolean;
  v_inserted int := 0;
  v_skipped int := 0;
  v_total int := 0;
  v_errors jsonb := '[]'::jsonb;
  v_skipped_details jsonb := '[]'::jsonb;
  v_seen jsonb := '{}'::jsonb;
begin
  perform public.assert_backup_manager();
  if p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'بيانات الجداول ناقصة';
  end if;

  for v_key in select jsonb_object_keys(p_tables) loop
    if not (v_key = any (v_order)) then
      v_errors := v_errors || jsonb_build_object('table', v_key, 'error', 'جدول غير معروف — لن يُستورد');
    end if;
  end loop;

  foreach v_key in array v_order loop
    v_rows := p_tables -> v_key;
    if v_rows is null then continue; end if;
    if jsonb_typeof(v_rows) <> 'array' then
      v_errors := v_errors || jsonb_build_object('table', v_key, 'error', 'بيانات الجدول غير صالحة');
      continue;
    end if;
    v_total := v_total + jsonb_array_length(v_rows);

    v_primary_key := case v_key
      when 'invoice_number_sequences' then 'user_id'
      when 'purchase_number_counters' then 'user_id'
      when 'paper_ledger_share_tokens' then 'token'
      else 'id'
    end;

    for v_row in select * from jsonb_array_elements(v_rows) loop
      if jsonb_typeof(v_row) <> 'object'
         or not (v_row ? v_primary_key)
         or jsonb_typeof(v_row -> v_primary_key) <> 'string' then
        v_errors := v_errors || jsonb_build_object(
          'table', v_key,
          'error', format('سجل بدون مفتاح صالح: %s', v_primary_key)
        );
        continue;
      end if;
      if v_seen ? v_key and (v_seen -> v_key) ? (v_row ->> v_primary_key) then
        v_errors := v_errors || jsonb_build_object('table', v_key, 'error', 'مفتاح مكرر داخل النسخة');
      else
        v_seen := jsonb_set(
          v_seen,
          array[v_key],
          coalesce(v_seen -> v_key, '{}'::jsonb) || jsonb_build_object(v_row ->> v_primary_key, true)
        );
      end if;
    end loop;
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object(
      'ok', false,
      'tableCount', (select count(*) from jsonb_object_keys(p_tables)),
      'totalRows', v_total,
      'inserted', 0,
      'skipped', 0,
      'failed', v_errors
    );
  end if;

  foreach v_key in array v_order loop
    v_rows := p_tables -> v_key;
    if v_rows is null or jsonb_array_length(v_rows) = 0 then continue; end if;
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = v_key
    ) then
      v_skipped := v_skipped + jsonb_array_length(v_rows);
      v_skipped_details := v_skipped_details || jsonb_build_object(
        'table', v_key,
        'reason', 'الجدول غير موجود في قاعدة البيانات الحالية'
      );
      continue;
    end if;

    select array_agg(c.column_name)
      into v_cols
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = v_key;

    select exists(
      select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_key
        and c.column_name = 'user_id'
    ) into v_has_user;
    v_is_user_scoped := v_has_user;

    for v_row in select * from jsonb_array_elements(v_rows) loop
      select jsonb_object_agg(j.k, j.v)
        into v_clean
      from jsonb_each(v_row) as j(k, v)
      where j.k = any (v_cols);

      -- Never trust ownership from the file. The caller owns the restored rows.
      if v_has_user then
        v_clean := v_clean || jsonb_build_object('user_id', v_user::text);
      end if;

      if p_dry_run then
        if v_is_user_scoped then
          execute format(
            'select exists (select 1 from public.%I t where t.%I::text = $1 and t.user_id = $2)',
            v_key, v_primary_key
          ) into v_conflict using v_clean ->> v_primary_key, v_user::text;
        else
          execute format(
            'select exists (select 1 from public.%I t where t.%I::text = $1)',
            v_key, v_primary_key
          ) into v_conflict using v_clean ->> v_primary_key;
        end if;
        if v_conflict then
          v_skipped := v_skipped + 1;
          v_skipped_details := v_skipped_details || jsonb_build_object(
            'table', v_key,
            'key', v_clean ->> v_primary_key,
            'reason', 'السجل موجود مسبقًا وسيتم تخطيه'
          );
        end if;
        continue;
      end if;

      begin
        execute format(
          'insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)',
          v_key, v_key
        ) using jsonb_build_array(v_clean);
        v_inserted := v_inserted + 1;
      exception when unique_violation then
        v_skipped := v_skipped + 1;
        v_skipped_details := v_skipped_details || jsonb_build_object(
          'table', v_key,
          'key', coalesce(v_clean ->> v_primary_key, ''),
          'reason', 'تعارض مع سجل موجود مسبقًا'
        );
      when others then
        raise exception 'فشل إدخال سجل في %: %', v_key, sqlerrm;
      end;
    end loop;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'exportedBy', p_exported_by,
    'tableCount', (select count(*) from jsonb_object_keys(p_tables)),
    'totalRows', v_total,
    'inserted', v_inserted,
    'skipped', v_skipped,
    'skippedDetails', v_skipped_details,
    'failed', '[]'::jsonb
  );
end;
$$;

revoke all on function public.restore_backup(jsonb, text, boolean) from public;
grant execute on function public.restore_backup(jsonb, text, boolean) to authenticated;

create or replace function public.wipe_user_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order text[] := array[
    'admin_settings', 'licenses', 'loyalty_config', 'bundles', 'qty_offers', 'promo_coupons',
    'expense_settings', 'category_budgets', 'recurring_expenses', 'expense_metadata',
    'paper_ledger_share_token_events', 'paper_ledger_share_access_logs', 'paper_ledger_share_tokens',
    'held_invoices', 'collection_call_logs', 'collection_promises', 'collection_snoozes',
    'shifts', 'staff_attendance', 'staff_members', 'treasury_denomination_audits',
    'treasury_transfers', 'treasury_manual_transactions', 'treasury_transactions', 'treasury_accounts',
    'invoice_refunds', 'invoice_installments', 'customer_legacy_paper_payment_items',
    'customer_legacy_paper_payments', 'customer_legacy_installment_payments',
    'customer_legacy_installments', 'legacy_installments', 'legacy_installment_plans',
    'daily_notes', 'audit_logs', 'audit_events', 'delivery_attempts', 'carrier_settlements',
    'shipments', 'shipping_zones', 'shipping_carriers', 'stock_movements', 'return_items',
    'return_records', 'payment_vouchers', 'sales_draft_deposits', 'sales_draft_items',
    'sales_drafts', 'supplier_payments', 'purchase_attachments', 'purchase_items', 'purchases',
    'stock_adjustments', 'stock_items', 'invoice_items', 'invoices', 'payments', 'customers',
    'suppliers', 'branches', 'expenses', 'warehouse_items', 'invoice_number_sequences',
    'purchase_number_counters'
  ];
  v_t text;
  v_n int;
  v_deleted jsonb := '{}'::jsonb;
  v_has_user boolean;
begin
  perform public.assert_backup_manager();
  foreach v_t in array v_order loop
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = v_t
    ) then continue; end if;

    select exists(
      select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_t
        and c.column_name = 'user_id'
    ) into v_has_user;
    if not v_has_user then continue; end if;

    execute format('delete from public.%I where user_id = $1', v_t) using v_user;
    get diagnostics v_n = row_count;
    v_deleted := v_deleted || jsonb_build_object(v_t, v_n);
  end loop;

  -- shop_settings is deliberately absent: Factory Reset clears business data
  -- but keeps the shop identity and backup preferences.
  return jsonb_build_object('ok', true, 'deleted', v_deleted);
end;
$$;

revoke all on function public.wipe_user_data() from public;
grant execute on function public.wipe_user_data() to authenticated;
