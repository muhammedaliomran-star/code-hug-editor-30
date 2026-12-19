/**
 * The single client-side source of truth for backup tables.
 *
 * `primaryKey` is deliberately explicit: not every table uses an `id` column
 * (the sequence tables use `user_id`, and share tokens use `token`).
 * `foreignKeys` drives both validation and ID remapping during restore.
 */
export type BackupForeignKey = {
  column: string;
  parent: string;
  parentKey?: string;
};

export type BackupTableDefinition = {
  name: string;
  primaryKey: string;
  userScoped: boolean;
  foreignKeys?: BackupForeignKey[];
};

export const BACKUP_TABLE_MANIFEST: readonly BackupTableDefinition[] = [
  { name: "customers", primaryKey: "id", userScoped: true },
  { name: "suppliers", primaryKey: "id", userScoped: true },
  { name: "invoices", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }] },
  { name: "invoice_items", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }, { column: "stock_item_id", parent: "stock_items" }] },
  { name: "payments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }] },
  { name: "purchases", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "supplier_id", parent: "suppliers" }] },
  { name: "purchase_items", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "purchase_id", parent: "purchases" }, { column: "stock_item_id", parent: "stock_items" }] },
  { name: "supplier_payments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "supplier_id", parent: "suppliers" }, { column: "purchase_id", parent: "purchases" }] },
  { name: "purchase_attachments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "purchase_id", parent: "purchases" }] },
  { name: "stock_items", primaryKey: "id", userScoped: true },
  { name: "stock_adjustments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "stock_item_id", parent: "stock_items" }] },
  { name: "expenses", primaryKey: "id", userScoped: true },
  { name: "shop_settings", primaryKey: "id", userScoped: true },
  { name: "branches", primaryKey: "id", userScoped: true },
  { name: "payment_vouchers", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }, { column: "supplier_id", parent: "suppliers" }] },
  { name: "shipping_carriers", primaryKey: "id", userScoped: true },
  { name: "shipping_zones", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "carrier_id", parent: "shipping_carriers" }] },
  { name: "shipments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }, { column: "carrier_id", parent: "shipping_carriers" }, { column: "zone_id", parent: "shipping_zones" }] },
  { name: "carrier_settlements", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "carrier_id", parent: "shipping_carriers" }] },
  { name: "delivery_attempts", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "shipment_id", parent: "shipments" }] },
  { name: "stock_movements", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "stock_item_id", parent: "stock_items" }] },
  { name: "audit_events", primaryKey: "id", userScoped: true },
  { name: "audit_logs", primaryKey: "id", userScoped: true },
  { name: "return_records", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }, { column: "purchase_id", parent: "purchases" }] },
  { name: "return_items", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "return_id", parent: "return_records" }] },
  { name: "invoice_installments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }] },
  { name: "invoice_refunds", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "invoice_id", parent: "invoices" }, { column: "return_id", parent: "return_records" }] },
  { name: "daily_notes", primaryKey: "id", userScoped: true },
  { name: "warehouse_items", primaryKey: "id", userScoped: true },
  { name: "treasury_transactions", primaryKey: "id", userScoped: true },
  { name: "legacy_installment_plans", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }] },
  { name: "legacy_installments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "plan_id", parent: "legacy_installment_plans" }] },
  { name: "customer_legacy_installments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }] },
  { name: "customer_legacy_installment_payments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "installment_id", parent: "customer_legacy_installments" }] },
  { name: "customer_legacy_paper_payments", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }] },
  { name: "customer_legacy_paper_payment_items", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "payment_id", parent: "customer_legacy_paper_payments" }] },
  { name: "sales_drafts", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }, { column: "invoice_id", parent: "invoices" }] },
  { name: "sales_draft_items", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "draft_id", parent: "sales_drafts" }, { column: "stock_item_id", parent: "stock_items" }] },
  { name: "sales_draft_deposits", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "draft_id", parent: "sales_drafts" }] },
  { name: "invoice_number_sequences", primaryKey: "user_id", userScoped: true },
  { name: "purchase_number_counters", primaryKey: "user_id", userScoped: true },
  { name: "paper_ledger_share_tokens", primaryKey: "token", userScoped: true, foreignKeys: [{ column: "customer_id", parent: "customers" }] },
  { name: "paper_ledger_share_access_logs", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "token", parent: "paper_ledger_share_tokens", parentKey: "token" }, { column: "customer_id", parent: "customers" }] },
  { name: "paper_ledger_share_token_events", primaryKey: "id", userScoped: true, foreignKeys: [{ column: "token", parent: "paper_ledger_share_tokens", parentKey: "token" }, { column: "customer_id", parent: "customers" }] },
  { name: "treasury_accounts", primaryKey: "id", userScoped: true },
  { name: "treasury_manual_transactions", primaryKey: "id", userScoped: true },
  { name: "treasury_transfers", primaryKey: "id", userScoped: true },
  { name: "treasury_denomination_audits", primaryKey: "id", userScoped: true },
  { name: "staff_members", primaryKey: "id", userScoped: true },
  { name: "staff_attendance", primaryKey: "id", userScoped: true },
  { name: "shifts", primaryKey: "id", userScoped: true },
  { name: "collection_promises", primaryKey: "id", userScoped: true },
  { name: "collection_call_logs", primaryKey: "id", userScoped: true },
  { name: "collection_snoozes", primaryKey: "id", userScoped: true },
  { name: "held_invoices", primaryKey: "id", userScoped: true },
  { name: "expense_metadata", primaryKey: "id", userScoped: true },
  { name: "recurring_expenses", primaryKey: "id", userScoped: true },
  { name: "category_budgets", primaryKey: "id", userScoped: true },
  { name: "expense_settings", primaryKey: "id", userScoped: true },
  { name: "promo_coupons", primaryKey: "id", userScoped: true },
  { name: "qty_offers", primaryKey: "id", userScoped: true },
  { name: "bundles", primaryKey: "id", userScoped: true },
  { name: "loyalty_config", primaryKey: "id", userScoped: true },
  { name: "licenses", primaryKey: "id", userScoped: true },
  { name: "admin_settings", primaryKey: "id", userScoped: true },
] as const;

export const BACKUP_TABLES = BACKUP_TABLE_MANIFEST.map((table) => table.name);
export const BACKUP_TABLE_BY_NAME = new Map(BACKUP_TABLE_MANIFEST.map((table) => [table.name, table]));
export const BACKUP_DELETE_ORDER = [
  "admin_settings", "licenses", "loyalty_config", "bundles", "qty_offers", "promo_coupons",
  "expense_settings", "category_budgets", "recurring_expenses", "expense_metadata", "held_invoices",
  "collection_call_logs", "collection_promises", "collection_snoozes", "shifts", "staff_attendance",
  "staff_members", "treasury_denomination_audits", "treasury_transfers", "treasury_manual_transactions",
  "treasury_accounts", "invoice_installments", "audit_logs", "audit_events", "delivery_attempts",
  "carrier_settlements", "shipments", "shipping_zones", "shipping_carriers", "stock_movements",
  "return_items", "return_records", "invoice_refunds", "customer_legacy_paper_payment_items",
  "customer_legacy_paper_payments", "customer_legacy_installment_payments", "customer_legacy_installments",
  "legacy_installments", "legacy_installment_plans", "sales_draft_deposits", "sales_draft_items", "sales_drafts",
  "treasury_transactions", "paper_ledger_share_token_events", "paper_ledger_share_access_logs",
  "paper_ledger_share_tokens", "daily_notes", "warehouse_items", "invoice_number_sequences",
  "purchase_number_counters", "payment_vouchers", "branches", "expenses", "supplier_payments",
  "purchase_attachments", "purchase_items", "purchases", "stock_adjustments", "stock_items",
  "invoice_items", "invoices", "payments", "customers", "suppliers",
] as const;
