import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { calculateLineFinancials } from "@/lib/financial-engine";

/** Phase 3 (#17): generated row type for fetchAll mappings. */
type TableRow<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
/** payment_vouchers rows may carry legacy columns absent from generated types. */
type VoucherRow = TableRow<"payment_vouchers"> & {
  party_name?: string | null;
  party_phone?: string | null;
  invoice_id?: string | null;
};
/** courier_token lands in generated types on next regen; read tolerantly meanwhile. */
type CarrierRow = TableRow<"shipping_carriers"> & {
  courier_token?: string | null;
};
import { saveCacheToIDB, loadCacheFromIDB } from "@/lib/db-cache";
import { toast } from "sonner";

import type {
  Customer,
  CustomerStatus,
  CustomerType,
  Invoice,
  InvoiceStatus,
  InvoiceItem,
  Payment,
  Expense,
  ExpenseCategory,
  Supplier,
  PurchasePaymentType,
  Purchase,
  PurchaseItem,
  SupplierPayment,
  PurchaseAttachment,
  StockItem,
  WarehouseItem,
  WarehouseSeason,
  ReturnRecord,
  ReturnItem,
  Branch,
  PaymentVoucher,
  ShipmentCarrier,
  ShippingZone,
  ShipmentStatus,
  ShipmentCollectionStatus,
  Shipment,
  SalesDraft,
  DBState,
} from "@/types";

// ─── Cache system ─────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
let cache: {
  customers: Customer[]; invoices: Invoice[]; payments: Payment[]; expenses: Expense[]; invoiceItems: InvoiceItem[];
  suppliers: Supplier[]; purchases: Purchase[]; purchaseItems: PurchaseItem[]; supplierPayments: SupplierPayment[];
  stockItems: StockItem[];
  warehouseItems: WarehouseItem[];
  returns: ReturnRecord[];
  returnItems: ReturnItem[];
  branches: Branch[];
  paymentVouchers: PaymentVoucher[];
  carriers: ShipmentCarrier[];
  zones: ShippingZone[];
  shipments: Shipment[];
} = {
  customers: [], invoices: [], payments: [], expenses: [], invoiceItems: [],
  suppliers: [], purchases: [], purchaseItems: [], supplierPayments: [], stockItems: [], warehouseItems: [],
  returns: [], returnItems: [],
  branches: [], paymentVouchers: [],
  carriers: [], zones: [], shipments: [],
};

let loading = true;
let loaded = false;
let lastFetchErrors: string[] = [];

function notify() { listeners.forEach((l) => l()); }

function isMissingSupplierSchema(error: unknown) {
  const message = String((error as { message?: string } | null)?.message ?? error).toLowerCase();
  return message.includes("schema cache") && (message.includes("suppliers") || message.includes("supplier"));
}

function isSchemaCacheError(error: unknown) {
  const message = String((error as { message?: string } | null)?.message ?? error).toLowerCase();
  return message.includes("schema cache") && message.includes("column");
}

function isMissingPurchaseWorkflowRpc(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as any)?.message ?? error ?? "");
  return /record_purchase_with_inventory/i.test(message) && /schema cache|could not find the function/i.test(message);
}

/**
 * Hydrate the in-memory cache from IndexedDB.
 * This runs before fetchAll() so the user sees data immediately,
 * even if offline. fetchAll() then runs in the background to refresh.
 */
export async function hydrateFromIDB() {
  if (loaded) return;
  try {
    const cached = await loadCacheFromIDB();
    if (!cached) return;
    // Strip savedAt before assigning to cache
    const { savedAt: _, ...state } = cached;
    cache = state;
    loading = false;
    loaded = true;
    notify();
  } catch (e) {
    console.warn("[db] hydrateFromIDB failed:", e);
  }
}

let inflight: Promise<void> | null = null;
async function fetchAll() {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      // Safety net: never leave pages stuck on the loading skeleton.
      await Promise.race([
        fetchAllInner(),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("انتهت مهلة تحميل البيانات — تحقق من الاتصال")), 20000)),
      ]);
    } catch (e) {
      console.error("[db] fetchAll failed:", e);
      lastFetchErrors = [e instanceof Error ? e.message : String(e)];
    } finally {
      loading = false;
      inflight = null;
      notify();
    }
  })();
  return inflight;
}

async function fetchAllInner() {
  loading = true;
  lastFetchErrors = [];
  notify();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    cache = { customers: [], invoices: [], payments: [], expenses: [], invoiceItems: [], suppliers: [], purchases: [], purchaseItems: [], supplierPayments: [], stockItems: [], warehouseItems: [], returns: [], returnItems: [], branches: [], paymentVouchers: [], carriers: [], zones: [], shipments: [] };
    loading = false;
    notify();
    return;
  }
  const [c, i, p, e, ii, s, pu, pi, sp, pa, st, wh, rr, ri, br, pv, sc, sz, sh] = await Promise.all([
    supabase.from("customers").select("*").order("name"),
    supabase.from("invoices").select("*").order("created_at", { ascending: false }),
    supabase.from("payments").select("*"),
    supabase.from("expenses").select("*").order("expense_date", { ascending: false }),
    supabase.from("invoice_items").select("*").order("created_at"),
    supabase.from("suppliers").select("*").order("name"),
    supabase.from("purchases").select("*").order("created_at", { ascending: false }),
    supabase.from("purchase_items").select("*").order("created_at"),
    supabase.from("supplier_payments").select("*"),
    (supabase as any).from("purchase_attachments").select("*").order("created_at"),
    supabase.from("stock_items").select("*").order("name"),
    supabase.from("warehouse_items").select("*").order("name"),
    supabase.from("return_records").select("*").order("created_at", { ascending: false }),
    supabase.from("return_items").select("*").order("created_at"),
    supabase.from("branches").select("*").order("name"),
    supabase.from("payment_vouchers").select("*").order("voucher_date", { ascending: false }),
    supabase.from("shipping_carriers").select("*").order("name"),
    supabase.from("shipping_zones").select("*").order("name"),
    supabase.from("shipments").select("*").order("created_at", { ascending: false }),
  ]);

  const tableNames = ["customers", "invoices", "payments", "expenses", "invoice_items", "suppliers", "purchases", "purchase_items", "supplier_payments", "purchase_attachments", "stock_items", "warehouse_items", "return_records", "return_items", "branches", "payment_vouchers", "shipping_carriers", "shipping_zones", "shipments"];
  const results = [c, i, p, e, ii, s, pu, pi, sp, pa, st, wh, rr, ri, br, pv, sc, sz, sh];
  const failedTables: string[] = [];
  results.forEach((r, idx) => {
    if (r.error) {
      failedTables.push(`${tableNames[idx]}: ${r.error.message}`);
    }
  });

  if (failedTables.length > 0) {
    lastFetchErrors = failedTables;
    console.error("[fetchAll] Failed tables:", failedTables);
    toast.error(`فشل تحميل البيانات: ${failedTables.length} جدول`, {
      description: failedTables.slice(0, 3).join(", ") + (failedTables.length > 3 ? "..." : ""),
    });
  }

  cache = ({
    customers: (c.data ?? []).map((r: TableRow<"customers">) => ({
      id: r.id, name: r.name, phone: r.phone, rating: r.rating,
      status: r.status as CustomerStatus, customerType: (r.customer_type ?? 'installment') as CustomerType,
      notes: r.notes, frozen: r.frozen,
      address: r.address, joiningDate: r.joining_date,
      creditLimit: Number(r.credit_limit ?? 0) / 100, dueDay: r.due_day ?? 1,
      openingBalance: Number(r.opening_balance ?? 0) / 100,
      balanceAdjustment: Number((r as any).balance_adjustment ?? 0) / 100,
      nationalId: r.national_id,
      customerCode: r.customer_code, paperLedgerNumber: r.paper_ledger_number,
      segment: r.customer_segment ?? "regular", assignedStaffId: r.assigned_staff_id,
      preferredContact: r.preferred_contact ?? "whatsapp", preferredPaymentMethod: r.preferred_payment_method ?? "cash",
      debtAlertThreshold: Number(r.debt_alert_threshold ?? 0) / 100,
      dueNotifications: r.due_notifications ?? true, tags: r.tags ?? [],
      createdAt: r.created_at, archived: Boolean((r as any).archived), archivedAt: (r as any).archived_at ?? null,
    })),
    invoices: (i.data ?? []).map((r: TableRow<"invoices">) => ({
      id: r.id, customerId: r.customer_id, total: Number(r.total) / 100,
      downPayment: Number(r.down_payment) / 100, monthlyInstallment: Number(r.monthly_installment) / 100,
      firstDueDate: r.first_due_date, paid: Number(r.paid) / 100, notes: r.notes, internalNote: (r as any).internal_note ?? null, createdAt: r.created_at,
      discountPct: Number(r.discount_pct ?? 0), discountAmount: Number(r.discount_amount ?? 0) / 100,
      taxPct: Number(r.tax_pct ?? 0), taxAmount: Number(r.tax_amount ?? 0) / 100,
      status: (r.status ?? "pending") as InvoiceStatus, invoiceNumber: r.invoice_number, date: r.date || r.created_at,
      receiptToken: r.receipt_token,
      archived: Boolean((r as any).archived), archivedAt: (r as any).archived_at ?? null,
      archiveReason: (r as any).archive_reason ?? null, deleted: Boolean((r as any).deleted),
      deletedAt: (r as any).deleted_at ?? null, deleteReason: (r as any).delete_reason ?? null,
      branchId: (r as any).branch_id ?? null, cashierId: (r as any).cashier_id ?? null, source: (r as any).source ?? "pos",
      downPaymentMethod: (r as any).down_payment_method ?? "cash",
      downPaymentAccountId: (r as any).down_payment_account_id ?? null,
      downPaymentReference: (r as any).down_payment_reference ?? null,
      splitCashAmount: (r as any).split_cash_amount == null ? undefined : Number((r as any).split_cash_amount) / 100,
      splitElectronicAmount: (r as any).split_electronic_amount == null ? undefined : Number((r as any).split_electronic_amount) / 100,
      splitElectronicMethod: (r as any).split_electronic_method ?? null,
      externalOrderNumber: (r as any).external_order_number ?? null,
      attachmentPath: (r as any).invoice_attachment_path ?? null,
    })),
    payments: (p.data ?? []).map((r: TableRow<"payments">) => ({
      id: r.id, invoiceId: r.invoice_id, amount: Number(r.amount) / 100, paidAt: r.paid_at,
      paymentMethod: (r as any).payment_method ?? "cash",
      accountId: (r as any).account_id ?? null,
      referenceNumber: (r as any).reference_number ?? null,
      voided: Boolean((r as any).voided),
    })),
    expenses: (e.data ?? []).map((r: TableRow<"expenses">) => ({
      id: r.id, amount: Number(r.amount) / 100, category: r.category as ExpenseCategory,
      expenseDate: r.expense_date, notes: r.notes, createdAt: r.created_at,
      accountId: (r as any).account_id ?? null,
      branchId: (r as any).branch_id ?? null,
    })),
    invoiceItems: (ii.data ?? []).map((r: TableRow<"invoice_items">) => ({
      id: r.id, invoiceId: r.invoice_id, name: r.name,
      cost: Number(r.cost ?? 0) / 100, price: Number(r.price ?? 0) / 100, quantity: Number(r.quantity ?? 1),
      discountPct: Number(r.discount_pct ?? 0), discountAmount: Number(r.discount_amount ?? 0) / 100,
      taxPct: Number(r.tax_pct ?? 0), taxAmount: Number(r.tax_amount ?? 0) / 100,
      lineTotal: Number(r.line_total ?? (Number(r.price ?? 0) * Number(r.quantity ?? 1))) / 100,
      serialNumbers: Array.isArray(r.serial_numbers) ? r.serial_numbers : [],
      stockItemId: (r as any).stock_item_id ?? null,
      createdAt: r.created_at,
    })),
    suppliers: (s.data ?? []).map((r: TableRow<"suppliers">) => ({
      id: r.id, code: Number((r as any).supplier_code ?? 0) || undefined, name: r.name, contact: r.contact ?? "", notes: r.notes,
      email: (r as any).email ?? null, address: (r as any).address ?? null,
      category: (r as any).category ?? null, tags: Array.isArray((r as any).tags) ? (r as any).tags : [],
      taxNumber: (r as any).tax_number ?? null, commercialRegister: (r as any).commercial_register ?? null,
      preferredContactMethod: (r as any).preferred_contact_method ?? null,
      preferredPaymentMethod: (r as any).preferred_payment_method ?? null,
      paymentTermDays: Number((r as any).payment_term_days ?? 0), creditLimit: Number((r as any).credit_limit ?? 0) / 100,
      status: (r as any).status === "paused" ? "paused" : "active", joinedAt: (r as any).joined_at ?? r.created_at,
      archived: Boolean((r as any).archived), archivedAt: (r as any).archived_at ?? null,
      attachmentUrl: (r as any).attachment_url ?? null,
      openingBalance: Number(r.opening_balance ?? 0) / 100, nationalId: r.national_id, createdAt: r.created_at,
    })),
    purchases: (pu.data ?? []).map((r: TableRow<"purchases">) => ({
      id: r.id, supplierId: r.supplier_id, total: Number(r.total) / 100,
      purchaseNumber: Number((r as any).purchase_number ?? 0) || undefined,
      supplierInvoiceNumber: (r as any).supplier_invoice_number ?? null,
      subtotal: Number((r as any).subtotal ?? r.total) / 100,
      discountAmount: Number((r as any).discount_amount ?? 0) / 100,
      taxAmount: Number((r as any).tax_amount ?? 0) / 100,
      shippingAmount: Number((r as any).shipping_amount ?? 0) / 100,
      paidAmount: Number((r as any).paid_amount ?? (r.payment_type === "cash" ? r.total : 0)) / 100,
      dueDate: (r as any).due_date ?? null,
      status: ((r as any).status ?? "posted") as any,
      archived: Boolean((r as any).archived),
      archivedAt: (r as any).archived_at ?? null,
      archiveReason: (r as any).archive_reason ?? null,
      deleted: Boolean((r as any).deleted),
      deletedAt: (r as any).deleted_at ?? null,
      deleteReason: (r as any).delete_reason ?? null,
      paymentType: r.payment_type as PurchasePaymentType,
      attachments: ((pa.data ?? []) as any[]).filter((a) => a.purchase_id === r.id).map((a): PurchaseAttachment => ({
        id: a.id, purchaseId: a.purchase_id, storagePath: a.storage_path,
        originalName: a.original_name ?? null, mimeType: a.mime_type ?? null,
        fileSize: a.file_size == null ? null : Number(a.file_size), createdAt: a.created_at,
      })),
      purchaseDate: r.purchase_date, notes: r.notes, attachmentPath: (r as any).attachment_path ?? null, createdAt: r.created_at,
    })),
    purchaseItems: (pi.data ?? []).map((r: TableRow<"purchase_items">) => ({
      id: r.id, purchaseId: r.purchase_id, name: r.name,
      unitCost: Number(r.unit_cost ?? 0) / 100, quantity: Number(r.quantity ?? 1), createdAt: r.created_at,
      unit: (r as any).unit ?? "قطعة", batchNumber: (r as any).batch_number ?? null, expiryDate: (r as any).expiry_date ?? null,
    })),
    supplierPayments: (sp.data ?? []).map((r: TableRow<"supplier_payments">) => ({
      id: r.id, supplierId: r.supplier_id, purchaseId: (r as any).purchase_id ?? null, amount: Number(r.amount) / 100, paidAt: r.paid_at,
      paymentMethod: (r as any).payment_method ?? null, notes: (r as any).notes ?? null,
      voided: Boolean((r as any).voided), voidedAt: (r as any).voided_at ?? null, voidedReason: (r as any).voided_reason ?? null,
    })),
    stockItems: (st.data ?? []).map((r: TableRow<"stock_items">) => ({
       id: r.id, productCode: Number(r.product_code ?? 0), name: r.name,
      quantity: Number(r.quantity ?? 0),
      reservedQuantity: Number((r as any).reserved_quantity ?? 0),
      lastUnitCost: Number(r.last_unit_cost ?? 0) / 100,
      // بعض المنتجات القديمة لا تحتوي على base_cost أو تحتويه بصفر رغم أن
      // last_unit_cost محفوظ بشكل صحيح؛ استخدم التكلفة الفعلية كحل رجوع حتى
      // لا يظهر سعر الشراء بصفر داخل نموذج التعديل.
      baseCost: Number((r as any).base_cost ?? 0) > 0
        ? Number((r as any).base_cost) / 100
        : Number(r.last_unit_cost ?? 0) / 100,
      transportCost: Number((r as any).transport_cost ?? 0) / 100,
      rentCost: Number((r as any).rent_cost ?? 0) / 100,
      wastePct: Number((r as any).waste_pct ?? 0),
      salePrice: Number(r.sale_price ?? 0) / 100,
      barcode: r.barcode ?? null,
      size: r.size ?? null,
      itemType: r.item_type ?? null,
      minStock: Number(r.min_stock ?? 0),
      archived: r.archived ?? false,
      variants: Array.isArray(r.variants) ? r.variants : [],
      imageUrl: r.image_url ?? null,
      supplierId: r.supplier_id ?? null,
      category: r.category ?? null,
      createdAt: r.created_at, updatedAt: r.updated_at,
    })),
    warehouseItems: (wh.data ?? []).map((r: TableRow<"warehouse_items">) => ({
      id: r.id, name: r.name,
      quantity: Number(r.quantity ?? 0),
      unitCost: Number(r.unit_cost ?? 0) / 100,
      salePrice: Number(r.sale_price ?? 0) / 100,
      season: (r.season ?? "all") as WarehouseSeason,
      category: r.category ?? "other",
      notes: r.notes ?? null,
      createdAt: r.created_at, updatedAt: r.updated_at,
    })),
    returns: (rr.data ?? []).map((r: TableRow<"return_records">) => ({
      id: r.id, invoiceId: r.invoice_id, type: r.type as "sale" | "supplier",
      purchaseId: (r as any).purchase_id ?? null,
      totalAmount: Number(r.total_amount) / 100, reason: r.reason, notes: r.notes, createdAt: r.created_at,
      status: ((r as any).status ?? "active") as "active" | "voided",
      voidedAt: (r as any).voided_at ?? null,
      voidReason: (r as any).void_reason ?? null,
      paymentMethod: (r as any).payment_method ?? "none",
      accountId: (r as any).account_id ?? null,
      referenceNumber: (r as any).reference_number ?? null,
      settlementNotes: (r as any).settlement_notes ?? null,
    })),
    returnItems: (ri.data ?? []).map((r: TableRow<"return_items">) => ({
      id: r.id, returnId: r.return_id, name: r.name,
      unitPrice: Number(r.unit_price) / 100, quantity: Number(r.quantity), createdAt: r.created_at,
    })),
    branches: (br.data ?? []).map((r: TableRow<"branches">) => ({
      id: r.id, name: r.name, location: r.location, phone: r.phone,
      managerName: r.manager_name, isMain: r.is_main, createdAt: r.created_at,
    })),
    paymentVouchers: (pv.data ?? []).map((r: VoucherRow) => ({
      id: r.id, customerId: r.customer_id, supplierId: r.supplier_id,
      amount: Number(r.amount) / 100, type: r.type as "receipt" | "payment",
      paymentMethod: r.payment_method, description: r.description,
      voucherDate: r.voucher_date, createdAt: r.created_at, partyName: r.party_name, partyPhone: r.party_phone,
      paymentId: (r as any).payment_id ?? null,
      invoiceId: (r as any).invoice_id ?? null,
      createdBy: (r as any).created_by ?? null,
      createdByName: (r as any).created_by_name ?? null,
      voucherNumber: r.voucher_number == null ? null : Number(r.voucher_number),
      accountId: r.account_id ?? null,
      status: (r.status ?? "active") as "active" | "voided",
      voidedAt: r.voided_at ?? null,
      voidReason: r.void_reason ?? null,
    })),
    carriers: (sc.data ?? []).map((r: CarrierRow) => ({
      id: r.id, name: r.name, contactPerson: r.contact_person, phone: r.phone,
      email: r.email, baseCost: Number(r.base_cost ?? 0) / 100, active: r.active !== false, createdAt: r.created_at,
      courierToken: r.courier_token ?? null,
    })),
    zones: (sz.data ?? []).map((r: TableRow<"shipping_zones">) => ({
      id: r.id, name: r.name, carrierId: r.carrier_id,
      deliveryCost: Number(r.delivery_cost ?? 0) / 100, estimatedDays: r.estimated_days ?? 2, createdAt: r.created_at,
    })),
    shipments: (sh.data ?? []).map((r: TableRow<"shipments">) => ({
      id: r.id, invoiceId: r.invoice_id, carrierId: r.carrier_id, zoneId: r.zone_id,
      trackingNumber: r.tracking_number, status: r.status as ShipmentStatus,
      recipientName: r.recipient_name, recipientPhone: r.recipient_phone,
      deliveryAddress: r.delivery_address, actualDeliveryDate: r.actual_delivery_date,
      processingAt: r.processing_at ?? null, shippedAt: r.shipped_at ?? null,
      deliveredAt: r.delivered_at ?? null, returnedAt: r.returned_at ?? null,
      statusUpdatedBy: r.status_updated_by ?? null,
      shippingCost: Number(r.shipping_cost ?? 0) / 100,
      codAmount: Number(r.cod_amount ?? 0) / 100,
      collectionStatus: (r.collection_status ?? "uncollected") as ShipmentCollectionStatus,
      collectedAt: r.collected_at ?? null,
      settledAt: r.settled_at ?? null,
      weightKg: Number(r.weight_kg ?? 0),
      pieces: Number(r.pieces ?? 1),
      expectedDeliveryDate: r.expected_delivery_date ?? null,
      notes: r.notes, createdAt: r.created_at,
    })),

  } as unknown as NonNullable<typeof cache>);
  loading = false;
  loaded = true;
  notify();
  // Persist to IndexedDB so the app works offline after reload
  saveCacheToIDB(cache).catch(() => {});
}

// Optional `table` enables a partial refresh (single table) instead of reloading
// all 18 tables. Used by realtime handlers to avoid heavy full reloads.
// NOTE: any single-table refresh MUST reuse the same row→cache mapping used by
// fetchAll, otherwise raw snake_case/cents rows land in a camelCase cache and the
// UI silently renders wrong numbers.
export async function invalidateCache(table?: string) {
  const dailyMap: Record<string, { cacheKey: keyof typeof cache; fetch: () => PromiseLike<{ data: any[] | null; error: any }>; map: (r: any) => any }> = {
    invoices: {
      cacheKey: "invoices",
      fetch: () => supabase.from("invoices").select("*").order("created_at", { ascending: false }),
      map: (r) => ({
        id: r.id, customerId: r.customer_id, total: Number(r.total) / 100,
        downPayment: Number(r.down_payment) / 100, monthlyInstallment: Number(r.monthly_installment) / 100,
        firstDueDate: r.first_due_date, paid: Number(r.paid) / 100, notes: r.notes, internalNote: (r as any).internal_note ?? null, createdAt: r.created_at,
        discountPct: Number(r.discount_pct ?? 0), discountAmount: Number(r.discount_amount ?? 0) / 100,
        taxPct: Number(r.tax_pct ?? 0), taxAmount: Number(r.tax_amount ?? 0) / 100,
        status: r.status ?? "pending", invoiceNumber: r.invoice_number, date: r.date || r.created_at,
        receiptToken: r.receipt_token,
        archived: Boolean((r as any).archived), archivedAt: (r as any).archived_at ?? null,
        archiveReason: (r as any).archive_reason ?? null, deleted: Boolean((r as any).deleted),
        deletedAt: (r as any).deleted_at ?? null, deleteReason: (r as any).delete_reason ?? null,
        branchId: (r as any).branch_id ?? null, cashierId: (r as any).cashier_id ?? null, source: (r as any).source ?? "pos",
        externalOrderNumber: (r as any).external_order_number ?? null,
        attachmentPath: (r as any).invoice_attachment_path ?? null,
      }),
    },
    payments: {
      cacheKey: "payments",
      fetch: () => supabase.from("payments").select("*"),
      map: (r) => ({ id: r.id, invoiceId: r.invoice_id, amount: Number(r.amount) / 100, paidAt: r.paid_at }),
    },
    expenses: {
      cacheKey: "expenses",
      fetch: () => supabase.from("expenses").select("*").order("expense_date", { ascending: false }),
      map: (r) => ({
        id: r.id, amount: Number(r.amount) / 100, category: r.category,
        expenseDate: r.expense_date, notes: r.notes, createdAt: r.created_at,
        accountId: r.account_id ?? null, branchId: r.branch_id ?? null,
      }),
    },
    return_records: {
      cacheKey: "returns",
      fetch: () => supabase.from("return_records").select("*").order("created_at", { ascending: false }),
      map: (r) => ({
        id: r.id, invoiceId: r.invoice_id, type: r.type,
        totalAmount: Number(r.total_amount) / 100, reason: r.reason, notes: r.notes, createdAt: r.created_at,
      }),
    },
    customers: {
      cacheKey: "customers",
      fetch: () => supabase.from("customers").select("*").order("name"),
      map: (r) => ({
        id: r.id, name: r.name, phone: r.phone, rating: r.rating,
        status: r.status, customerType: r.customer_type ?? "installment",
        notes: r.notes, frozen: r.frozen,
        address: r.address, joiningDate: r.joining_date,
        creditLimit: Number(r.credit_limit ?? 0) / 100, dueDay: r.due_day ?? 1,
        openingBalance: Number(r.opening_balance ?? 0) / 100,
        balanceAdjustment: Number((r as any).balance_adjustment ?? 0) / 100,
        nationalId: r.national_id,
        customerCode: r.customer_code, paperLedgerNumber: r.paper_ledger_number,
        segment: r.customer_segment ?? "regular", assignedStaffId: r.assigned_staff_id,
        preferredContact: r.preferred_contact ?? "whatsapp", preferredPaymentMethod: r.preferred_payment_method ?? "cash",
        debtAlertThreshold: Number(r.debt_alert_threshold ?? 0) / 100,
        dueNotifications: r.due_notifications ?? true, tags: r.tags ?? [],
        createdAt: r.created_at,
      }),
    },
    invoice_items: {
      cacheKey: "invoiceItems",
      fetch: () => supabase.from("invoice_items").select("*").order("created_at"),
      map: (r) => ({
        id: r.id, invoiceId: r.invoice_id, name: r.name,
        cost: Number(r.cost ?? 0) / 100, price: Number(r.price ?? 0) / 100, quantity: Number(r.quantity ?? 1),
        discountPct: Number(r.discount_pct ?? 0), discountAmount: Number(r.discount_amount ?? 0) / 100,
        taxPct: Number(r.tax_pct ?? 0), taxAmount: Number(r.tax_amount ?? 0) / 100,
        lineTotal: Number(r.line_total ?? (Number(r.price ?? 0) * Number(r.quantity ?? 1))) / 100,
        serialNumbers: Array.isArray(r.serial_numbers) ? r.serial_numbers : [],
        stockItemId: r.stock_item_id ?? null,
        createdAt: r.created_at,
      }),
    },
    return_items: {
      cacheKey: "returnItems",
      fetch: () => supabase.from("return_items").select("*").order("created_at"),
      map: (r) => ({
        id: r.id, returnId: r.return_id, name: r.name,
        unitPrice: Number(r.unit_price) / 100, quantity: Number(r.quantity), createdAt: r.created_at,
      }),
    },
    payment_vouchers: {
      cacheKey: "paymentVouchers",
      fetch: () => supabase.from("payment_vouchers").select("*").order("voucher_date", { ascending: false }),
      map: (r) => ({
        id: r.id, customerId: r.customer_id, supplierId: r.supplier_id,
        amount: Number(r.amount) / 100, type: r.type, paymentMethod: r.payment_method,
        description: r.description, voucherDate: r.voucher_date, createdAt: r.created_at,
        partyName: r.party_name, partyPhone: r.party_phone,
        paymentId: (r as any).payment_id ?? null,
        invoiceId: (r as any).invoice_id ?? null,
        accountId: (r as any).account_id ?? null,
        status: ((r as any).status ?? "active") as "active" | "voided",
        voidedAt: (r as any).voided_at ?? null,
        voidReason: (r as any).void_reason ?? null,
      }),
    },
    stock_items: {
      cacheKey: "stockItems",
      fetch: () => supabase.from("stock_items").select("*").order("name"),
      map: (r) => ({
        id: r.id, name: r.name,
        quantity: Number(r.quantity ?? 0),
        lastUnitCost: Number(r.last_unit_cost ?? 0) / 100,
        baseCost: Number((r as any).base_cost ?? 0) > 0
          ? Number((r as any).base_cost) / 100
          : Number(r.last_unit_cost ?? 0) / 100,
        transportCost: Number((r as any).transport_cost ?? 0) / 100,
        rentCost: Number((r as any).rent_cost ?? 0) / 100,
        wastePct: Number((r as any).waste_pct ?? 0),
        salePrice: Number(r.sale_price ?? 0) / 100,
        barcode: r.barcode ?? null,
        size: r.size ?? null,
        itemType: r.item_type ?? null,
        minStock: Number(r.min_stock ?? 0),
        archived: r.archived ?? false,
        variants: Array.isArray(r.variants) ? r.variants : [],
        imageUrl: r.image_url ?? null,
        supplierId: r.supplier_id ?? null,
        category: r.category ?? null,
        createdAt: r.created_at, updatedAt: r.updated_at,
      }),
    },
  };
  const entry = table ? dailyMap[table] : undefined;
  if (!entry) {
    loaded = false;
    await fetchAll();
    return;
  }
  try {
    const { data, error } = await entry.fetch();
    if (error) throw error;
    (cache as any)[entry.cacheKey] = (data ?? []).map(entry.map);
  } catch (e) {
    console.error("[db] refreshTable failed, falling back to full reload:", e);
    loaded = false;
    await fetchAll();
    return;
  }
  // keep the offline IndexedDB snapshot in sync with the partial refresh
  saveCacheToIDB(cache).catch(() => {});
  notify();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export async function uid() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return user.id;
}

async function recomputeInvoicePaid(invoiceId: string) {
  try {
    const { error } = await supabase.rpc("recalculate_invoice_paid", { p_invoice_id: invoiceId });
    if (!error) return;
  } catch {
    // Continue to fallback
  }

  try {
    const { data: inv } = await supabase
      .from("invoices")
      .select("id, down_payment, total, status")
      .eq("id", invoiceId)
      .maybeSingle();

    if (inv) {
      const { data: pmts } = await supabase
        .from("payments")
        .select("amount")
        .eq("invoice_id", invoiceId);

      const sumP = (pmts || []).reduce((acc: number, p: any) => acc + (Number(p.amount) || 0), 0);
      const correctPaid = Number(inv.down_payment || 0) + sumP;
      const newStatus = correctPaid >= Number(inv.total || 0) ? "paid" : (inv.status === "cancelled" ? "cancelled" : "pending");
      
      await supabase
        .from("invoices")
        .update({ paid: correctPaid, status: newStatus })
        .eq("id", invoiceId);
    }
  } catch (err) {
    console.error("recomputeInvoicePaid error:", err);
  }
}

async function assertInvoiceAllowed(inv: {
  customerId: string; total: number; downPayment: number; monthlyInstallment: number; paid?: number;
}) {
  const { data: c, error } = await supabase
    .from("customers")
    .select("id,name,frozen,status,credit_limit,opening_balance,customer_type,balance_adjustment")
    .eq("id", inv.customerId)
    .maybeSingle();
  if (error) throw error;
  if (!c) throw new Error("العميل غير موجود");

  const paid = inv.paid ?? inv.downPayment;
  const remaining = Math.max(0, Number(inv.total) - Number(paid));
  const limit = Number(c.credit_limit ?? 0);
  const flagged = Boolean(c.frozen) || c.status === "defaulter";

  // دفتر حساب العميل بالقروش (نفس وحدات credit_limit): إجمالي − سداد − سندات قبض مستقلة − تسوية.
  let netBalance = 0;
  if (flagged || (limit > 0 && remaining > 0)) {
    const { data: invs, error: invsErr } = await supabase
      .from("invoices").select("total,paid").eq("customer_id", inv.customerId);
    if (invsErr) throw invsErr;
    let pvs: any[] | null = null;
    try {
      const q = await supabase
        .from("payment_vouchers")
        .select("amount,type,payment_id,invoice_id,status")
        .eq("customer_id", inv.customerId)
        .eq("type", "receipt")
        .is("payment_id", null);
      if (q.error) throw q.error;
      pvs = q.data;
    } catch {
      // عمود invoice_id غير موجود بعد (migration لم يُطبَّق) — نرجع للاختيار القديم
      const fallback = await supabase
        .from("payment_vouchers")
        .select("amount,type,payment_id,status")
        .eq("customer_id", inv.customerId)
        .eq("type", "receipt")
        .is("payment_id", null);
      if (fallback.error) throw fallback.error;
      pvs = fallback.data;
    }
    const gross =
      (invs ?? []).reduce((s: number, r: any) => s + (Number(r.total) - Number(r.paid)), 0)
      + Number(c.opening_balance ?? 0);
    const receipts = (pvs ?? [])
      .filter((v: any) => (v.status ?? "active") === "active" && !v.invoice_id)
      .reduce((s: number, v: any) => s + Number(v.amount ?? 0), 0);
    netBalance = gross - receipts - Number(c.balance_adjustment ?? 0);
  }

  // الحظر يسري فقط طالما عليه رصيد فعلي: بعد تسوية الحساب (الرصيد = صفر)
  // يُرفع الحظر عن «المجمد» و«المماطل» معًا — مطابقًا لواجهة فاتورة جديدة.
  if (netBalance > 0) {
    if (c.frozen) throw new Error(`العميل «${c.name}» مجمّد — لا يمكن فتح فاتورة جديدة قبل تسوية حسابه`);
    if (c.status === "defaulter") throw new Error(`العميل «${c.name}» مماطل — لا يمكن فتح فاتورة جديدة قبل تسوية حسابه`);
  }

  if (c.customer_type === "cash" && (remaining > 0 || Number(inv.monthlyInstallment) > 0)) {
    throw new Error(`«${c.name}» عميل فوري (نقدي) — لازم تحصيل كامل المبلغ، أو غيّر نوع العميل لقسط أولًا`);
  }

  if (limit > 0 && remaining > 0 && netBalance + remaining > limit) {
    throw new Error(`تجاوز سقف المديونية: الحد ${Math.round(limit)} والمديونية بعد الفاتورة ${Math.round(netBalance + remaining)}`);
  }
}

export function invoiceItemFinancials(item: {
  price: number;
  quantity?: number;
  discountPct?: number;
  taxPct?: number;
  serialNumbers?: string[];
}) {
  const lf = calculateLineFinancials({
    price: item.price,
    quantity: item.quantity,
    discountPct: item.discountPct,
    taxPct: item.taxPct,
  });
  return {
    discount_pct: lf.discountPct,
    discount_amount: lf.discountAmount * 100,
    tax_pct: lf.taxPct,
    tax_amount: lf.taxAmount * 100,
    line_total: lf.lineTotal * 100,
    serial_numbers: (item.serialNumbers ?? []).map((value) => value.trim()).filter(Boolean),
  };
}

function mapPaperLedgerTimelineEvent(event: any) {
  return {
    id: event.id,
    eventType: event.event_type,
    eventDate: event.event_date,
    createdAt: event.created_at,
    amount: Number(event.amount_cents ?? 0) / 100,
    notes: event.notes ?? null,
    voided: Boolean(event.voided),
    voidedAt: event.voided_at ?? null,
    voidReason: event.void_reason ?? null,
    productName: event.product_name ?? null,
    quantity: Number(event.quantity ?? 0),
    purchaseTotal: Number(event.purchase_total_cents ?? 0) / 100,
    saleTotal: Number(event.sale_total_cents ?? 0) / 100,
    profitAmount: Number(event.profit_amount_cents ?? 0) / 100,
    profitPercentage: Number(event.profit_percentage ?? 0),
    paymentId: event.payment_id ?? null,
  };
}

// ─── DB object ────────────────────────────────────────────────────────────────

/** True when PostgREST reports a missing column (database not migrated yet). */
function isMissingColumnError(err: any): boolean {
  const msg = String(err?.message ?? "");
  return /column .* does not exist|schema cache|Could not find the '[^']+' column/i.test(msg);
}

function isOfflineMutationError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const message = String((error as { message?: string } | null)?.message ?? error ?? "").toLowerCase();
  return /failed to fetch|network|offline|timed out|timeout|fetch failed|load failed/.test(message);
}

function explainCustomerSettlementError(error: unknown): Error {
  const raw = error as { message?: string; details?: string; hint?: string; code?: string } | null;
  const message = String(raw?.message ?? raw?.details ?? raw?.hint ?? error ?? "").trim();
  if (/PGRST202|42883|function .*apply_customer_balance_adjustment|could not find the function|schema cache/i.test(`${raw?.code ?? ""} ${message}`)) {
    return new Error("ميزة تسوية الحساب غير مفعّلة على قاعدة البيانات. شغّل Migration رقم 20270133000000_customer_balance_settlements.sql على Supabase ثم أعد تحميل التطبيق.");
  }
  if (/لا تملك صلاحية|صلاحية تسوية|manager|owner/i.test(message)) {
    return new Error("تسوية الحساب متاحة للمالك أو المدير فقط.");
  }
  if (message) return new Error(message);
  return new Error("تعذر تسجيل التسوية. افتح تفاصيل الخطأ أو راجع اتصال قاعدة البيانات.");
}

async function enqueueFinancialRpc(name: string, args: Record<string, unknown>): Promise<void> {
  const { enqueueOffline } = await import("@/lib/offline-queue");
  enqueueOffline({
    tableName: "__rpc__",
    operation: "rpc",
    payload: { name, args },
  });
}

export const db = {
  /**
   * العملاء المتأخرون فعليًا حسب جدول الأقساط (فواتير + أرصدة افتتاحية).
   * يعيد خريطة: customer_id → { daysLate, amount }.
   */
  /**
   * توليد جدول أقساط للأرصدة الافتتاحية الناقصة (idempotent).
   * بيرجع عدد العملاء والأقساط اللي اتولّدت — لو الـ RPC مش متاح بيرمي خطأ.
   */
  async generateMissingLegacySchedules(monthly = 500): Promise<{ customers: number; installments: number }> {
    const { data, error } = await (supabase.rpc as any)("generate_missing_legacy_installment_schedules", { p_monthly: monthly });
    if (error) throw error;
    const payload = (data ?? {}) as any;
    return { customers: Number(payload.customers ?? 0), installments: Number(payload.installments ?? 0) };
  },
  async getOverdueCustomers(): Promise<Record<string, { daysLate: number; amount: number }>> {
    const { data, error } = await (supabase.rpc as any)("get_overdue_customers");
    if (error) throw error;
    const map: Record<string, { daysLate: number; amount: number }> = {};
    for (const row of (data ?? []) as any[]) {
      if (!row?.customer_id) continue;
      map[row.customer_id] = {
        daysLate: Number(row.days_late ?? 0),
        amount: Number(row.overdue_amount ?? 0) / 100,
      };
    }
    return map;
  },
  async getCustomerAccountDetails(customerId: string): Promise<{ customer: any; invoices: any[]; payments: any[]; legacyInstallments: any[]; paperPayments: any[] }> {
    const { data, error } = await (supabase.rpc as any)("get_customer_account_details", { p_customer_id: customerId });
    if (error) throw error;
    const payload = (data ?? {}) as any;
    const c = payload.customer ?? {};
    return {
      customer: {
        id: c.id, customerCode: Number(c.customer_code ?? 0) || undefined, name: c.name, phone: c.phone ?? "",
        rating: Number(c.rating ?? 0), status: c.status ?? "neutral", customerType: c.customer_type ?? "installment",
        notes: c.notes ?? null, frozen: Boolean(c.frozen), address: c.address ?? null, joiningDate: c.joining_date,
        creditLimit: Number(c.credit_limit ?? 0) / 100, dueDay: Number(c.due_day ?? 1), openingBalance: Number(c.opening_balance ?? 0) / 100,
        balanceAdjustment: Number(c.balance_adjustment ?? 0) / 100,
        nationalId: c.national_id ?? undefined, paperLedgerNumber: c.paper_ledger_number ?? undefined,
        createdAt: c.created_at,
      },
      invoices: (payload.invoices ?? []).map((i: any) => ({
        id: i.id, customerId: i.customer_id, total: Number(i.total ?? 0) / 100, downPayment: Number(i.down_payment ?? 0) / 100,
        monthlyInstallment: Number(i.monthly_installment ?? 0) / 100, firstDueDate: i.first_due_date, paid: Number(i.paid ?? 0) / 100,
        notes: i.notes ?? null, internalNote: i.internal_note ?? null, createdAt: i.created_at, status: i.status ?? "pending", invoiceNumber: i.invoice_number,
        archived: Boolean(i.archived), deleted: Boolean(i.deleted), date: i.date || i.created_at,
      })),
      payments: (payload.payments ?? []).map((p: any) => ({
        id: p.id, invoiceId: p.invoice_id, amount: Number(p.amount ?? 0) / 100, paidAt: p.paid_at,
        paymentMethod: p.payment_method ?? "cash", accountId: p.account_id ?? null,
        referenceNumber: p.reference_number ?? null, voided: Boolean(p.voided),
      })),
      legacyInstallments: (payload.legacy_installments ?? []).map((row: any) => ({
        id: row.id, installmentNumber: Number(row.installment_number), dueDate: row.due_date,
        amount: Number(row.amount_cents ?? 0) / 100, paidAmount: Number(row.paid_amount_cents ?? 0) / 100,
        remainingAmount: Number(row.remaining_cents ?? 0) / 100, status: row.status ?? "upcoming",
        payments: (row.payments ?? []).map((payment: any) => ({ amount: Number(payment.amount_cents ?? 0) / 100, paidAt: payment.paid_at, notes: payment.notes ?? null })),
      })),
      paperPayments: (payload.paper_payments ?? []).map((row: any) => ({
        id: row.id, paperMonth: row.paper_month, paidDate: row.paid_date,
        amount: Number(row.amount_cents ?? 0) / 100, notes: row.notes ?? null,
      })),
    };
  },

  async getCustomerInstallmentPlan(customerId: string): Promise<any | null> {
    const { data, error } = await (supabase.rpc as any)("get_customer_installment_plan", { p_customer_id: customerId });
    if (error) throw error;
    if (!data) return null;
    return {
      id: data.id,
      customerId: data.customer_id,
      mode: data.mode ?? "flexible",
      monthlyAmount: Number(data.monthly_amount_cents ?? 0) / 100,
      targetMonths: Number(data.target_months ?? 0),
      firstDueDate: data.first_due_date,
      isActive: Boolean(data.is_active),
      updatedAt: data.updated_at,
    };
  },

  async saveCustomerInstallmentPlan(customerId: string, plan: { monthlyAmount: number; targetMonths: number; firstDueDate: string; mode?: "flexible" | "fixed" }): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("upsert_customer_installment_plan", {
      p_customer_id: customerId,
      p_monthly_amount: plan.monthlyAmount,
      p_target_months: plan.targetMonths,
      p_first_due_date: plan.firstDueDate,
      p_mode: plan.mode ?? "flexible",
    });
    if (error) throw error;
    return {
      id: data?.id,
      customerId: data?.customer_id ?? customerId,
      mode: data?.mode ?? plan.mode ?? "flexible",
      monthlyAmount: Number(data?.monthly_amount_cents ?? Math.round(plan.monthlyAmount * 100)) / 100,
      targetMonths: Number(data?.target_months ?? plan.targetMonths),
      firstDueDate: data?.first_due_date ?? plan.firstDueDate,
      isActive: Boolean(data?.is_active ?? true),
      updatedAt: data?.updated_at ?? new Date().toISOString(),
    };
  },

  async getCustomerPaperLedger(customerId: string): Promise<{ customer: any; legacyInstallments: any[]; paperPayments: any[] }> {
    const { data, error } = await (supabase.rpc as any)("get_customer_paper_ledger", { p_customer_id: customerId });
    if (error) throw error;
    const payload = (data ?? {}) as any;
    const c = payload.customer ?? {};
    return {
      customer: { id: c.id, customerCode: Number(c.customer_code ?? 0) || undefined, name: c.name, phone: c.phone ?? "", createdAt: c.created_at },
      legacyInstallments: (payload.legacy_installments ?? []).map((row: any) => ({
        id: row.id, installmentNumber: Number(row.installment_number), dueDate: row.due_date,
        amount: Number(row.amount_cents ?? 0) / 100, paidAmount: Number(row.paid_amount_cents ?? 0) / 100,
        remainingAmount: Number(row.remaining_cents ?? 0) / 100, status: row.status ?? "upcoming",
      })),
      paperPayments: (payload.paper_payments ?? []).map((row: any) => ({
        id: row.id, paperMonth: row.paper_month, paidDate: row.paid_date,
        amount: Number(row.amount_cents ?? 0) / 100, notes: row.notes ?? null,
        operationId: row.operation_id ?? null, voided: Boolean(row.voided), voidedAt: row.voided_at ?? null, voidReason: row.void_reason ?? null,
        items: (row.items ?? []).map((item: any) => ({
          id: item.id,
          productName: item.product_name ?? "",
          acquiredDate: item.acquired_date ?? null,
          quantity: Number(item.quantity ?? 0),
          purchaseUnitAmount: Number(item.purchase_unit_amount_cents ?? 0) / 100,
          saleUnitAmount: Number(item.sale_unit_amount_cents ?? 0) / 100,
          purchaseTotal: Number(item.purchase_total_cents ?? 0) / 100,
          saleTotal: Number(item.sale_total_cents ?? 0) / 100,
          profitAmount: Number(item.profit_amount_cents ?? 0) / 100,
          profitPercentage: Number(item.profit_percentage ?? 0),
        })),
      })),
    };
  },

  async searchCustomersForPaperLedger(query: string, limit = 12, offset = 0): Promise<Customer[]> {
    const { data, error } = await (supabase.rpc as any)("search_customers_for_paper_ledger", {
      p_query: query.trim(),
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    return ((data ?? []) as any[]).map((row) => ({
      id: row.id,
      name: row.name ?? "",
      phone: row.phone ?? "",
      customerCode: Number(row.customer_code ?? 0) || undefined,
      frozen: Boolean(row.frozen),
      status: row.status ?? "neutral",
    } as Customer));
  },

  async getCustomerPaperLedgerTimeline(customerId: string): Promise<any[]> {
    const { data, error } = await (supabase.rpc as any)("get_customer_paper_ledger_timeline", { p_customer_id: customerId });
    if (error) throw error;
    return ((data ?? []) as any[]).filter((event) => event.event_type !== "payment" || Number(event.amount_cents ?? 0) > 0).map(mapPaperLedgerTimelineEvent);
  },

  async getCustomerPaperLedgerTimelinePage(customerId: string, limit = 50, offset = 0): Promise<{ items: any[]; totalCount: number; hasMore: boolean }> {
    const { data, error } = await (supabase.rpc as any)("get_customer_paper_ledger_timeline_page", {
      p_customer_id: customerId,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    const payload = (data ?? {}) as any;
    const items = ((payload.items ?? []) as any[]).filter((event) => event.event_type !== "payment" || Number(event.amount_cents ?? 0) > 0).map(mapPaperLedgerTimelineEvent);
    return { items, totalCount: Number(payload.total_count ?? 0), hasMore: Boolean(payload.has_more) };
  },

  async getCustomerPaperLedgerSummary(customerId: string, fromDate?: string | null, toDate?: string | null): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("get_customer_paper_ledger_summary", {
      p_customer_id: customerId,
      p_from_date: fromDate ?? null,
      p_to_date: toDate ?? null,
    });
    if (error) throw error;
    return {
      fromDate: data?.from_date ?? null,
      toDate: data?.to_date ?? null,
      paymentCount: Number(data?.payment_count ?? 0),
      productCount: Number(data?.product_count ?? 0),
      totalAmount: Number(data?.total_amount_cents ?? 0) / 100,
      purchaseTotal: Number(data?.purchase_total_cents ?? 0) / 100,
      saleTotal: Number(data?.sale_total_cents ?? 0) / 100,
      profitTotal: Number(data?.profit_total_cents ?? 0) / 100,
      paidMonths: Number(data?.paid_months ?? 0),
      totalMonths: Number(data?.total_months ?? 0),
      missedMonths: Number(data?.missed_months ?? 0),
      latestPaymentDate: data?.latest_payment_date ?? null,
      latestProductDate: data?.latest_product_date ?? null,
    };
  },

  async ensureCustomerLegacyInstallmentSchedule(customerId: string, monthlyInstallment: number): Promise<any[]> {
    const { data, error } = await (supabase.rpc as any)("ensure_customer_legacy_installment_schedule", {
      p_customer_id: customerId,
      p_monthly_installment: monthlyInstallment,
      p_first_due_date: null,
    });
    if (error) throw error;
    return (data ?? []).map((row: any) => ({
      id: row.id, installmentNumber: Number(row.installment_number), dueDate: row.due_date,
      amount: Number(row.amount_cents ?? 0) / 100, paidAmount: Number(row.paid_amount_cents ?? 0) / 100,
      remainingAmount: Number(row.remaining_cents ?? 0) / 100, status: row.status ?? "upcoming",
    }));
  },

  async recordCustomerLegacyInstallmentPayment(installmentId: string, amount: number, paidDate: string, notes?: string | null): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("record_customer_legacy_installment_payment", {
      p_installment_id: installmentId,
      p_amount: amount,
      p_paid_date: paidDate,
      p_notes: notes ?? null,
    });
    if (error) throw error;
    return data;
  },

  async recordCustomerLegacyPaperPayment(customerId: string, paidDate: string, amount: number, notes?: string | null, operationId?: string | null, items: Array<{ productName: string; acquiredDate?: string; quantity: number; purchaseUnitAmount: number; saleUnitAmount: number }> = []): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("record_customer_legacy_paper_payment_with_products_v3", {
      p_customer_id: customerId,
      p_paid_date: paidDate,
      p_amount: amount,
      p_notes: notes ?? null,
      p_operation_id: operationId ?? null,
      p_items: items.map((item) => ({
        product_name: item.productName,
        quantity: item.quantity,
        purchase_unit_amount: item.purchaseUnitAmount,
        sale_unit_amount: item.saleUnitAmount,
        acquired_date: (item as any).acquiredDate ?? paidDate,
      })),
    });
    if (error) throw error;
    return data;
  },

  async voidCustomerLegacyPaperPayment(paymentId: string, reason?: string | null): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("void_customer_legacy_paper_payment", {
      p_payment_id: paymentId,
      p_reason: reason ?? null,
    });
    if (error) throw error;
    return data;
  },

  async updateCustomerLegacyPaperPayment(paymentId: string, paidDate: string, amount: number, notes: string | null, items: Array<{ productName: string; acquiredDate: string; quantity: number; purchaseUnitAmount: number; saleUnitAmount: number }>): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("update_customer_legacy_paper_payment", {
      p_payment_id: paymentId, p_paid_date: paidDate, p_amount: amount, p_notes: notes,
      p_items: items.map((item) => ({ product_name: item.productName, acquired_date: item.acquiredDate, quantity: item.quantity, purchase_unit_amount: item.purchaseUnitAmount, sale_unit_amount: item.saleUnitAmount })),
    });
    if (error) {
      if (error.code === "PGRST202" || /update_customer_legacy_paper_payment/i.test(String(error.message ?? ""))) {
        throw new Error("ميزة تعديل الدفتر الورقي غير مفعلة على قاعدة البيانات. شغّل Migration الخاصة بتعديل السداد أولًا.");
      }
      throw error;
    }
    return data;
  },

  async restoreCustomerLegacyPaperPayment(paymentId: string): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("restore_customer_legacy_paper_payment", {
      p_payment_id: paymentId,
    });
    if (error) throw error;
    return data;
  },

  async getPaperLedgerShareTokenV4(customerId: string): Promise<any | null> {
    const { data, error } = await (supabase.rpc as any)("get_paper_ledger_share_token_v4", {
      p_customer_id: customerId,
    });
    if (error) throw error;
    return data ?? null;
  },

  async getPaperLedgerShareSettingsV4(customerId: string): Promise<any | null> {
    const { data, error } = await (supabase.rpc as any)("get_paper_ledger_share_settings_v4", { p_customer_id: customerId });
    if (error) throw error;
    return data ?? null;
  },

  async createPaperLedgerShareTokenV4(input: { customerId: string; expiresAt?: string | null; maxViews?: number | null; pin?: string | null }): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("create_paper_ledger_share_token_v4", {
      p_customer_id: input.customerId,
      p_expires_at: input.expiresAt ?? null,
      p_max_views: input.maxViews ?? null,
      p_pin: input.pin ?? null,
    });
    if (error) throw error;
    return data;
  },

  async revokePaperLedgerShareTokenV4(token: string): Promise<void> {
    const { error } = await (supabase.rpc as any)("revoke_paper_ledger_share_token_v4", { p_token: token });
    if (error) throw error;
  },

  async updatePaperLedgerShareTokenV4(input: { token: string; expiresAt?: string | null; maxViews?: number | null; pin?: string | null; keepPin?: boolean }): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("update_paper_ledger_share_token_v4", {
      p_token: input.token,
      p_expires_at: input.expiresAt ?? null,
      p_max_views: input.maxViews ?? null,
      p_pin: input.pin ?? null,
      p_keep_pin: input.keepPin ?? false,
    });
    if (error) throw error;
    return data;
  },

  async updatePaperLedgerShareSlugV4(token: string, slug: string): Promise<any> {
    const { data, error } = await (supabase.rpc as any)("update_paper_ledger_share_slug_v4", { p_token: token, p_slug: slug });
    if (error) throw error;
    return data;
  },

  async getPaperLedgerShareAccessLogV4(customerId: string): Promise<any[]> {
    const { data, error } = await (supabase.rpc as any)("get_paper_ledger_share_access_log_v4", {
      p_customer_id: customerId,
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  },

  invalidate: fetchAll,
  async addCustomer(c: Partial<Omit<Customer, "id" | "createdAt">> & { name: string }): Promise<Customer | undefined> {
    const user_id = await uid();
    const { data: inserted, error } = await supabase.from("customers").insert({
      user_id, name: c.name, phone: c.phone ?? "", rating: c.rating, status: c.status,
      customer_type: c.customerType ?? 'installment',
      notes: c.notes, frozen: c.frozen,
      address: c.address, joining_date: c.joiningDate, national_id: c.nationalId,
      paper_ledger_number: c.paperLedgerNumber,
      customer_segment: c.segment ?? "regular", assigned_staff_id: c.assignedStaffId,
      preferred_contact: c.preferredContact ?? "whatsapp", preferred_payment_method: c.preferredPaymentMethod ?? "cash",
      debt_alert_threshold: (c.debtAlertThreshold ?? 0) * 100, due_notifications: c.dueNotifications ?? true,
      tags: c.tags ?? [],
      credit_limit: (c.creditLimit ?? 0) * 100, due_day: c.dueDay,
      opening_balance: (c.openingBalance ?? 0) * 100,
    }).select("id").single();
    if (error) {
      if (isMissingColumnError(error)) {
        throw new Error("CUSTOMER_PROFILE_MIGRATION_REQUIRED");
      }
      throw error;
    }
    await fetchAll();
    return inserted
      ? cache.customers.find((item) => item.id === inserted.id) ?? ({ ...(c as any), id: inserted.id, createdAt: new Date().toISOString() } as Customer)
      : undefined;
  },
  async updateCustomer(id: string, patch: Partial<Customer>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.phone !== undefined) upd.phone = patch.phone;
    if (patch.rating !== undefined) upd.rating = patch.rating;
    if (patch.status !== undefined) upd.status = patch.status;
    if (patch.customerType !== undefined) upd.customer_type = patch.customerType;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    if (patch.frozen !== undefined) upd.frozen = patch.frozen;
    if (patch.address !== undefined) upd.address = patch.address;
    if (patch.nationalId !== undefined) upd.national_id = patch.nationalId;
    if (patch.paperLedgerNumber !== undefined) upd.paper_ledger_number = patch.paperLedgerNumber;
    if (patch.segment !== undefined) upd.customer_segment = patch.segment;
    if (patch.assignedStaffId !== undefined) upd.assigned_staff_id = patch.assignedStaffId;
    if (patch.preferredContact !== undefined) upd.preferred_contact = patch.preferredContact;
    if (patch.preferredPaymentMethod !== undefined) upd.preferred_payment_method = patch.preferredPaymentMethod;
    if (patch.debtAlertThreshold !== undefined) upd.debt_alert_threshold = (patch.debtAlertThreshold ?? 0) * 100;
    if (patch.dueNotifications !== undefined) upd.due_notifications = patch.dueNotifications;
    if (patch.tags !== undefined) upd.tags = patch.tags;
    if (patch.joiningDate !== undefined) upd.joining_date = patch.joiningDate;
    if (patch.creditLimit !== undefined) upd.credit_limit = (patch.creditLimit ?? 0) * 100;
    if (patch.dueDay !== undefined) upd.due_day = patch.dueDay;
    if (patch.openingBalance !== undefined) upd.opening_balance = (patch.openingBalance ?? 0) * 100;
    const { data: updated, error } = await supabase
      .from("customers")
      .update(upd)
      .eq("id", id)
      .select("id,name")
      .single();
    if (error) {
      if (isMissingColumnError(error)) {
        throw new Error("CUSTOMER_PROFILE_MIGRATION_REQUIRED");
      }
      throw error;
    }
    if (!updated) throw new Error("تعذر العثور على العميل أو لا تملك صلاحية تعديله");
    await fetchAll();
  },
  async applyCustomerBalanceAdjustment(input: { customerId: string; amount: number; kind?: "discount" | "write_off"; reason: string; notes?: string | null; operationId?: string }) {
    const operationId = input.operationId ?? crypto.randomUUID();
    const args = {
      p_customer_id: input.customerId,
      p_amount: Math.round((input.amount ?? 0) * 100),
      p_kind: input.kind ?? "write_off",
      p_reason: input.reason,
      p_notes: input.notes ?? null,
      p_operation_id: operationId,
    };
    try {
      const { data, error } = await (supabase.rpc as any)("apply_customer_balance_adjustment", args);
      if (error) throw error;
      await fetchAll();
      return {
        adjustmentId: String(data?.adjustment_id ?? ""),
        appliedAmount: Number(data?.applied_amount ?? 0) / 100,
        balanceAfter: Number(data?.balance_after ?? 0) / 100,
      };
    } catch (error) {
      if (!isOfflineMutationError(error)) throw explainCustomerSettlementError(error);
      await enqueueFinancialRpc("apply_customer_balance_adjustment", args);
      throw new Error("تم حفظ طلب التسوية للمزامنة عند عودة الإنترنت");
    }
  },
  async voidCustomerBalanceAdjustment(adjustmentId: string, reason = "إلغاء تسوية مديونية العميل") {
    const args = { p_adjustment_id: adjustmentId, p_reason: reason };
    try {
      const { error } = await (supabase.rpc as any)("void_customer_balance_adjustment", args);
      if (error) throw error;
      await fetchAll();
    } catch (error) {
      if (!isOfflineMutationError(error)) throw explainCustomerSettlementError(error);
      await enqueueFinancialRpc("void_customer_balance_adjustment", args);
      throw new Error("تم حفظ طلب الإلغاء للمزامنة عند عودة الإنترنت");
    }
  },
  async listCustomerBalanceAdjustments(customerId: string) {
    const { data, error } = await (supabase.rpc as any)("list_customer_balance_adjustments", { p_customer_id: customerId });
    if (error) throw error;
    return ((data ?? []) as any[]).map((row) => ({
      id: row.id,
      amount: Number(row.amount ?? 0) / 100,
      kind: row.kind === "discount" ? ("discount" as const) : ("write_off" as const),
      reason: row.reason ?? "",
      notes: row.notes ?? null,
      status: row.status === "voided" ? ("voided" as const) : ("active" as const),
      createdAt: row.created_at,
      voidedAt: row.voided_at ?? null,
      voidReason: row.void_reason ?? null,
    }));
  },
  async removeCustomer(id: string) {
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) {
      if ((error as any).code === "23503" || /foreign key|violates.*constraint/i.test(error.message ?? "")) {
        throw new Error("لا يمكن حذف العميل لأنه مرتبط بفواتير أو دفعات مالية. استخدم تجميد العميل للحفاظ على السجل المحاسبي.");
      }
      throw error;
    }
    const { data: stillThere, error: verifyError } = await supabase
      .from("customers")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (verifyError) throw verifyError;
    if (stillThere) throw new Error("تعذر تأكيد حذف العميل. لم يتم تغيير البيانات.");
    await fetchAll();
  },
  async archiveCustomer(id: string) {
    const { error } = await supabase.from("customers").update({ archived: true, archived_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async restoreCustomer(id: string) {
    const { error } = await supabase.from("customers").update({ archived: false, archived_at: null }).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async deleteArchivedCustomerWithPin(id: string, pin: string) {
    const { error } = await (supabase.rpc as any)("delete_archived_customer_with_pin", {
      p_customer_id: id,
      p_pin: pin,
    });
    if (error) throw error;
    await fetchAll();
  },
  async listSalesDrafts(): Promise<SalesDraft[]> {
    const [{ data: drafts, error }, { data: items, error: itemsError }, { data: deposits, error: depositsError }] = await Promise.all([
      (supabase.from as any)("sales_drafts").select("*").in("status", ["draft", "held"]).order("created_at", { ascending: false }),
      (supabase.from as any)("sales_draft_items").select("*").order("created_at", { ascending: true }),
      (supabase.from as any)("sales_draft_deposits").select("*").in("status", ["held", "applied"]).order("created_at", { ascending: true }),
    ]);
    if (error) throw error;
    if (itemsError) throw itemsError;
    if (depositsError) throw depositsError;
    return ((drafts ?? []) as any[]).map((row) => ({
      id: row.id,
      draftNumber: Number(row.draft_number),
      customerId: row.customer_id,
      total: Number(row.total ?? 0) / 100,
      discountPct: Number(row.discount_pct ?? 0),
      discountAmount: Number(row.discount_amount ?? 0) / 100,
      taxPct: Number(row.tax_pct ?? 0),
      taxAmount: Number(row.tax_amount ?? 0) / 100,
      notes: row.notes,
      status: row.status,
      depositTotal: Number(row.deposit_total ?? 0) / 100,
      depositMethod: ((deposits ?? []) as any[]).find((deposit) => deposit.draft_id === row.id)?.payment_method ?? "cash",
      depositAccountId: ((deposits ?? []) as any[]).find((deposit) => deposit.draft_id === row.id)?.account_id ?? null,
      depositReference: ((deposits ?? []) as any[]).find((deposit) => deposit.draft_id === row.id)?.reference_number ?? null,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      items: ((items ?? []) as any[]).filter((item) => item.draft_id === row.id).map((item) => ({
        id: item.id,
        stockId: item.stock_item_id,
        name: item.name,
        cost: Number(item.cost ?? 0) / 100,
        price: Number(item.price ?? 0) / 100,
        discountPct: Number(item.discount_pct ?? 0),
        taxPct: Number(item.tax_pct ?? 0),
        quantity: Number(item.quantity ?? 1),
      })),
    })) as SalesDraft[];
  },
  async saveSalesDraft(input: {
    id?: string;
    customerId?: string | null;
    total: number;
    discountPct?: number;
    discountAmount?: number;
    taxPct?: number;
    taxAmount?: number;
    notes?: string | null;
    items: Array<{ name: string; cost: number; price: number; quantity: number; discountPct?: number; taxPct?: number; stockId?: string | null }>;
    deposit?: number;
    depositMethod?: string;
    depositAccountId?: string | null;
    depositReference?: string | null;
    expiresAt?: string | null;
  }): Promise<{ id: string; draftNumber: number }> {
    const id = input.id ?? crypto.randomUUID();
    // Resuming a draft must update the existing record. Calling
    // create_sales_draft with an existing id intentionally used to be a no-op,
    // which made the editor look successful while keeping the old items.
    if (input.id) {
      await this.updateSalesDraftItems(input.id, {
        customerId: input.customerId,
        total: input.total,
        discountPct: input.discountPct,
        discountAmount: input.discountAmount,
        taxPct: input.taxPct,
        taxAmount: input.taxAmount,
        notes: input.notes,
        items: input.items,
        expiresAt: input.expiresAt,
        deposit: input.deposit,
        depositMethod: input.depositMethod,
        depositAccountId: input.depositAccountId,
        depositReference: input.depositReference,
      });
      const drafts = await this.listSalesDrafts();
      const updated = drafts.find((draft) => draft.id === input.id);
      return { id: input.id, draftNumber: updated?.draftNumber ?? 0 };
    }
    const rpcArgs = {
      p_draft_id: id,
      p_customer_id: input.customerId ?? null,
      p_total: input.total * 100,
      p_discount_pct: input.discountPct ?? 0,
      p_discount_amount: (input.discountAmount ?? 0) * 100,
      p_tax_pct: input.taxPct ?? 0,
      p_tax_amount: (input.taxAmount ?? 0) * 100,
      p_notes: input.notes ?? null,
      p_items: input.items.map((item) => ({
        stock_item_id: item.stockId ?? null,
        name: item.name,
        cost: item.cost * 100,
        price: item.price * 100,
        discount_pct: item.discountPct ?? 0,
        tax_pct: item.taxPct ?? 0,
        quantity: item.quantity,
      })),
      p_deposit: (input.deposit ?? 0) * 100,
      p_deposit_method: input.depositMethod ?? "cash",
      p_deposit_account_id: input.depositAccountId ?? null,
      p_deposit_reference: input.depositReference ?? null,
      p_expires_at: input.expiresAt ?? null,
    };
    let data: any;
    try {
      const result = await (supabase.rpc as any)("create_sales_draft", rpcArgs);
      if (result.error) throw result.error;
      data = result.data;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("create_sales_draft", rpcArgs);
      return { id, draftNumber: 0 };
    }
    await fetchAll();
    const result = data as { id: string; draft_number: number };
    return { id: result.id, draftNumber: Number(result.draft_number) };
  },
  async cancelSalesDraft(id: string, refund = true) {
    const rpcArgs = { p_draft_id: id, p_refund: refund };
    try {
      const { error } = await (supabase.rpc as any)("cancel_sales_draft", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("cancel_sales_draft", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async expireSalesDrafts() {
    const { data, error } = await (supabase.rpc as any)("expire_sales_drafts");
    if (error) throw error;
    await fetchAll();
    return Number(data ?? 0);
  },
  async updateSalesDraftItems(id: string, input: {
    customerId?: string | null;
    total: number;
    discountPct?: number;
    discountAmount?: number;
    taxPct?: number;
    taxAmount?: number;
    notes?: string | null;
    items: Array<{ name: string; cost: number; price: number; quantity: number; discountPct?: number; taxPct?: number; stockId?: string | null }>;
    expiresAt?: string | null;
    deposit?: number;
    depositMethod?: string;
    depositAccountId?: string | null;
    depositReference?: string | null;
  }) {
    const { error } = await (supabase.rpc as any)("update_sales_draft_items", {
      p_draft_id: id,
      p_customer_id: input.customerId ?? null,
      // sales_drafts stores monetary values in piasters, just like the
      // create_sales_draft RPC. Keep resumed drafts in the same unit.
      p_total: (input.total ?? 0) * 100,
      p_discount_pct: input.discountPct ?? 0,
      p_discount_amount: (input.discountAmount ?? 0) * 100,
      p_tax_pct: input.taxPct ?? 0,
      p_tax_amount: (input.taxAmount ?? 0) * 100,
      p_notes: input.notes ?? null,
      p_items: input.items.map((item) => ({
        name: item.name,
        cost: (item.cost ?? 0) * 100,
        price: (item.price ?? 0) * 100,
        quantity: item.quantity,
        discount_pct: item.discountPct ?? 0,
        tax_pct: item.taxPct ?? 0,
        stock_item_id: item.stockId ?? null,
      })),
      p_expires_at: input.expiresAt ?? null,
      p_deposit: (input.deposit ?? 0) * 100,
      p_deposit_method: input.depositMethod ?? "cash",
      p_deposit_account_id: input.depositAccountId ?? null,
      p_deposit_reference: input.depositReference ?? null,
    });
    if (error) throw error;
    await fetchAll();
  },
  async convertSalesDraft(id: string, input: {
    invoiceId: string;
    downPayment: number;
    monthlyInstallment: number;
    firstDueDate: string;
    notes?: string | null;
    discountPct?: number;
    discountAmount?: number;
    taxPct?: number;
    taxAmount?: number;
    status: string;
    paid: number;
    downPaymentMethod?: string;
    downPaymentAccountId?: string | null;
    downPaymentReference?: string | null;
    splitCashAmount?: number;
    splitElectronicAmount?: number;
    splitElectronicMethod?: string | null;
    shipment?: Record<string, unknown> | null;
    branchId?: string | null;
    cashierId?: string | null;
    source?: string | null;
    externalOrderNumber?: string | null;
  }) {
    const rpcArgs = {
      p_draft_id: id,
      p_invoice_id: input.invoiceId,
      p_down_payment: input.downPayment * 100,
      p_monthly_installment: input.monthlyInstallment * 100,
      p_first_due_date: input.firstDueDate,
      p_notes: input.notes ?? null,
      p_discount_pct: input.discountPct ?? 0,
      p_discount_amount: (input.discountAmount ?? 0) * 100,
      p_tax_pct: input.taxPct ?? 0,
      p_tax_amount: (input.taxAmount ?? 0) * 100,
      p_status: input.status,
      p_paid: input.paid * 100,
      p_down_payment_method: input.downPaymentMethod ?? "cash",
      p_down_payment_account_id: input.downPaymentAccountId ?? null,
      p_down_payment_reference: input.downPaymentReference ?? null,
      p_split_cash_amount: (input.splitCashAmount ?? 0) * 100,
      p_split_electronic_amount: (input.splitElectronicAmount ?? 0) * 100,
      p_split_electronic_method: input.splitElectronicMethod ?? null,
      p_shipment: input.shipment ?? null,
      p_branch_id: input.branchId ?? null,
      p_cashier_id: input.cashierId ?? null,
      p_source: input.source ?? "pos",
      p_external_order_number: input.externalOrderNumber ?? null,
    };
    try {
      const { data, error } = await (supabase.rpc as any)("convert_sales_draft", rpcArgs);
      if (error) throw error;
      await fetchAll();
      return data as string;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("convert_sales_draft", rpcArgs);
      return input.invoiceId;
    }
  },
  async setInvoiceDate(invoiceId: string, invoiceDate: string) {
    const { error } = await (supabase.rpc as any)("set_sale_invoice_datetime", {
      p_invoice_id: invoiceId,
      p_invoice_at: invoiceDate,
    });
    if (error) throw error;
    await fetchAll();
  },
  async setInvoiceInternalNote(invoiceId: string, note: string | null) {
    const { error } = await (supabase.rpc as any)("set_sale_invoice_internal_note", {
      p_invoice_id: invoiceId,
      p_internal_note: note?.trim() || null,
    });
    if (error) throw error;
    await fetchAll();
  },
  async revertInvoiceToSalesDraft(invoiceId: string) {
    const draftId = crypto.randomUUID();
    const { data, error } = await (supabase.rpc as any)("revert_sale_invoice_to_draft", {
      p_invoice_id: invoiceId,
      p_draft_id: draftId,
    });
    if (error) throw error;
    await fetchAll();
    const result = data as { id: string; draft_number: number };
    return { id: result.id, draftNumber: Number(result.draft_number) };
  },
  async addInvoice(inv: Omit<Invoice, "id" | "createdAt" | "paid" | "receiptToken"> & {
    paid?: number;
    items?: Array<{ name: string; cost: number; price: number; quantity?: number; discountPct?: number; taxPct?: number; serialNumbers?: string[]; stockId?: string | null }>;
    downPaymentMethod?: string;
    downPaymentAccountId?: string | null;
    downPaymentReference?: string | null;
    splitCashAmount?: number;
    splitElectronicAmount?: number;
    splitElectronicMethod?: string | null;
    branchId?: string | null;
    cashierId?: string | null;
    source?: string | null;
    externalOrderNumber?: string | null;
    attachmentPath?: string | null;
    internalNote?: string | null;
    workflowInvoiceId?: string;
    shipment?: { carrierId: string; zoneId?: string; trackingNumber?: string; recipientName?: string; recipientPhone?: string; deliveryAddress?: string };
  }): Promise<string | undefined> {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (!offline) {
      await uid();
      await assertInvoiceAllowed(inv);
    }

    const items = (inv.items ?? []).map((it) => ({
      name: it.name,
      cost: it.cost,
      price: it.price,
      quantity: Math.max(1, Math.floor(it.quantity ?? 1)),
      discount_pct: it.discountPct ?? 0,
      tax_pct: it.taxPct ?? 0,
      serial_numbers: it.serialNumbers ?? [],
      stock_item_id: it.stockId ?? null,
    }));

    const invoiceId = inv.workflowInvoiceId ?? crypto.randomUUID();
    const rpcArgs = {
      p_customer_id: inv.customerId,
      p_total: (inv.total ?? 0) * 100,
      p_down_payment: (inv.downPayment ?? 0) * 100,
      p_monthly_installment: (inv.monthlyInstallment ?? 0) * 100,
      p_first_due_date: inv.firstDueDate,
      p_notes: inv.notes,
      p_discount_pct: inv.discountPct ?? 0,
      p_discount_amount: (inv.discountAmount ?? 0) * 100,
      p_tax_pct: inv.taxPct ?? 0,
      p_tax_amount: (inv.taxAmount ?? 0) * 100,
      p_status: inv.status ?? "pending",
      p_paid: (inv.paid ?? inv.downPayment ?? 0) * 100,
      p_invoice_id: invoiceId,
      p_down_payment_method: inv.downPaymentMethod ?? "cash",
      p_down_payment_account_id: inv.downPaymentAccountId ?? null,
      p_down_payment_reference: inv.downPaymentReference ?? null,
      p_split_cash_amount: (inv.splitCashAmount ?? inv.downPayment ?? 0) * 100,
      p_split_electronic_amount: (inv.splitElectronicAmount ?? 0) * 100,
      p_split_electronic_method: inv.splitElectronicMethod ?? null,
      p_branch_id: inv.branchId ?? null,
      p_cashier_id: inv.cashierId ?? null,
      p_source: inv.source ?? "pos",
      p_external_order_number: inv.externalOrderNumber ?? null,
      p_internal_note: inv.internalNote ?? null,
      p_shipment: inv.shipment ? {
        carrier_id: inv.shipment.carrierId,
        zone_id: inv.shipment.zoneId ?? null,
        tracking_number: inv.shipment.trackingNumber ?? null,
        recipient_name: inv.shipment.recipientName ?? null,
        recipient_phone: inv.shipment.recipientPhone ?? null,
        delivery_address: inv.shipment.deliveryAddress ?? null,
      } : null,
      p_items: items.map((it) => ({
        ...it,
        cost: (it.cost ?? 0) * 100,
        price: (it.price ?? 0) * 100,
      })),
    };
    let data: unknown;
    try {
      const result = await (supabase.rpc as any)("create_sale_with_workflow_v5", {
        ...rpcArgs,
        p_invoice_at: inv.date ?? new Date().toISOString(),
      });
      data = result.data;
      if (result.error) throw result.error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("create_sale_with_workflow_v5", {
        ...rpcArgs,
        p_invoice_at: inv.date ?? new Date().toISOString(),
      });
      return invoiceId;
    }
    if (inv.attachmentPath) {
      const { error: attachmentError } = await (supabase.from("invoices") as any)
        .update({ invoice_attachment_path: inv.attachmentPath })
        .eq("id", data as string);
      if (attachmentError) throw attachmentError;
    }
    await fetchAll();
    return (data as string | undefined) ?? undefined;
  },
  async getInvoiceNumber(invoiceId: string): Promise<string | null> {
    const { data, error } = await supabase.from("invoices").select("invoice_number").eq("id", invoiceId).maybeSingle();
    if (error) throw error;
    return (data as any)?.invoice_number ?? null;
  },
  async getDailySalesSummary(from: string, to: string, customerId?: string, type: "all" | "cash" | "installment" = "all") {
    const { data, error } = await (supabase.rpc as any)("get_daily_sales_summary", {
      p_from: from,
      p_to: to,
      p_customer_id: customerId && customerId !== "all" ? customerId : null,
      p_type: type,
    });
    if (error) throw error;
    const row = (data ?? {}) as Record<string, unknown>;
    const money = (key: string) => Number(row[key] ?? 0) / 100;
    return {
      invoiceCount: Number(row.invoice_count ?? 0),
      salesTotal: money("sales_total"),
      paidTotal: money("paid_total"),
      downPayments: money("down_payments"),
      cashSalesTotal: money("cash_sales_total"),
      installmentSalesTotal: money("installment_sales_total"),
      paymentsTotal: money("payments_total"),
      returnsTotal: money("returns_total"),
      remainingTotal: money("remaining_total"),
    };
  },
  async listInvoicesPage(
    page: number,
    pageSize: number,
    filters: {
      search?: string;
      tab?: "active" | "overdue" | "settled" | "cancelled" | "archived" | "deleted" | "all";
      dateFrom?: string | null;
      dateTo?: string | null;
      customerId?: string | null;
      paymentFilter?: "all" | "cash" | "installments";
      paymentStatus?: "all" | "paid" | "partial" | "overdue" | "unpaid";
      branchId?: string | null;
    } = {},
  ): Promise<{ rows: Invoice[]; total: number }> {
    const from = Math.max(0, page - 1) * pageSize;
    const to = from + pageSize - 1;
    const tab = filters.tab ?? "active";
    let query: any = supabase
      .from("invoices")
      .select("*", { count: "exact" })
      .order("date", { ascending: false, nullsFirst: false });

    if (tab === "deleted") query = query.eq("deleted", true);
    else if (tab === "archived") query = query.eq("archived", true).eq("deleted", false);
    else if (tab === "cancelled") query = query.eq("deleted", false).eq("status", "cancelled");
    else {
      query = query.eq("deleted", false).neq("status", "cancelled");
      if (tab !== "all") query = query.eq("archived", false);
      if (tab === "settled") query = query.eq("status", "paid");
      if (tab === "active") query = query.neq("status", "paid");
      if (tab === "overdue") {
        query = query.neq("status", "paid").lt("first_due_date", new Date().toISOString().slice(0, 10));
      }
    }

    if (filters.customerId && filters.customerId !== "all") query = query.eq("customer_id", filters.customerId);
    if (filters.branchId && filters.branchId !== "all") query = query.eq("branch_id", filters.branchId);
    if (filters.dateFrom) query = query.gte("date", `${filters.dateFrom}T00:00:00`);
    if (filters.dateTo) query = query.lt("date", `${filters.dateTo}T23:59:59.999`);

    if (filters.paymentFilter === "installments") query = query.gt("monthly_installment", 0);
    if (filters.paymentFilter === "cash") query = query.lte("monthly_installment", 0).eq("status", "paid");
    if (filters.paymentStatus === "paid") query = query.eq("status", "paid");
    if (filters.paymentStatus === "partial") query = query.gt("paid", 0).neq("status", "paid");
    if (filters.paymentStatus === "unpaid") query = query.lte("paid", 0).neq("status", "paid");
    if (filters.paymentStatus === "overdue") query = query.neq("status", "paid").lt("first_due_date", new Date().toISOString().slice(0, 10));

    const search = filters.search?.trim().replace(/^#/, "").replace(/[,%()]/g, " ");
    if (search) {
      const customerSearch: any = supabase
        .from("customers")
        .select("id")
        .or(`name.ilike.%${search}%,phone.ilike.%${search}%`)
        .limit(200);
      const { data: matchingCustomers, error: customerError } = await customerSearch;
      if (customerError) throw customerError;
      const ids = ((matchingCustomers ?? []) as Array<{ id: string }>).map((row) => row.id);
      const invoicePart = `invoice_number.ilike.%${search}%`;
      query = ids.length > 0
        ? query.or(`${invoicePart},customer_id.in.(${ids.join(",")})`)
        : query.ilike("invoice_number", `%${search}%`);
    }

    const { data, count, error } = await query.range(from, to);
    if (error) throw error;
    const rows = ((data ?? []) as Array<any>).map((r) => ({
      id: r.id,
      customerId: r.customer_id,
      total: Number(r.total) / 100,
      downPayment: Number(r.down_payment) / 100,
      monthlyInstallment: Number(r.monthly_installment) / 100,
      firstDueDate: r.first_due_date,
      paid: Number(r.paid) / 100,
      notes: r.notes,
      internalNote: r.internal_note ?? null,
      createdAt: r.created_at,
      discountPct: Number(r.discount_pct ?? 0),
      discountAmount: Number(r.discount_amount ?? 0) / 100,
      taxPct: Number(r.tax_pct ?? 0),
      taxAmount: Number(r.tax_amount ?? 0) / 100,
      status: (r.status ?? "pending") as InvoiceStatus,
      invoiceNumber: r.invoice_number,
      date: r.date || r.created_at,
      receiptToken: r.receipt_token,
      archived: Boolean(r.archived),
      archivedAt: r.archived_at ?? null,
      archiveReason: r.archive_reason ?? null,
      deleted: Boolean(r.deleted),
      deletedAt: r.deleted_at ?? null,
      deleteReason: r.delete_reason ?? null,
      branchId: r.branch_id ?? null,
      cashierId: r.cashier_id ?? null,
      source: r.source ?? "pos",
      downPaymentMethod: r.down_payment_method ?? "cash",
      downPaymentAccountId: r.down_payment_account_id ?? null,
      downPaymentReference: r.down_payment_reference ?? null,
      splitCashAmount: r.split_cash_amount == null ? undefined : Number(r.split_cash_amount) / 100,
      splitElectronicAmount: r.split_electronic_amount == null ? undefined : Number(r.split_electronic_amount) / 100,
      splitElectronicMethod: r.split_electronic_method ?? null,
      externalOrderNumber: r.external_order_number ?? null,
      attachmentPath: r.invoice_attachment_path ?? null,
    } as Invoice));
    return { rows, total: count ?? rows.length };
  },
  async listReturnsPage(
    page: number,
    pageSize: number,
    filters: { search?: string; type?: "all" | "sale" | "supplier"; status?: "all" | "active" | "voided"; dateFrom?: string; dateTo?: string; partyId?: string; actorId?: string } = {},
  ): Promise<{ rows: Array<ReturnRecord & { items: ReturnItem[] }>; total: number }> {
    const from = Math.max(0, page - 1) * pageSize;
    const to = from + pageSize - 1;
    let query: any = supabase
      .from("return_records")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false });
    if (filters.type && filters.type !== "all") query = query.eq("type", filters.type);
    if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.dateFrom) query = query.gte("created_at", `${filters.dateFrom}T00:00:00`);
    if (filters.dateTo) query = query.lt("created_at", `${filters.dateTo}T23:59:59.999`);
    const search = filters.search?.trim().replace(/[,%()]/g, " ");
    if (search || (filters.type && filters.type !== "all") || (filters.status && filters.status !== "all") || filters.dateFrom || filters.dateTo || filters.partyId || filters.actorId) {
      const { data: matchingIds, error: searchError } = await (supabase.rpc as any)("search_return_ids_filtered", {
        p_search: search || null,
        p_type: filters.type && filters.type !== "all" ? filters.type : null,
        p_status: filters.status && filters.status !== "all" ? filters.status : null,
        p_date_from: filters.dateFrom || null,
        p_date_to: filters.dateTo || null,
        p_party_id: filters.partyId || null,
        p_actor_id: filters.actorId || null,
      });
      if (searchError) throw searchError;
      const ids = ((matchingIds ?? []) as Array<{ id: string }>).map((row) => row.id);
      if (!ids.length) return { rows: [], total: 0 };
      query = query.in("id", ids);
    }
    const { data, count, error } = await query.range(from, to);
    if (error) throw error;
    const rawRows = (data ?? []) as Array<any>;
    const ids = rawRows.map((row) => row.id);
    const { data: itemRows, error: itemError } = ids.length
      ? await supabase.from("return_items").select("*").in("return_id", ids)
      : { data: [], error: null };
    if (itemError) throw itemError;
    const invoiceIds = rawRows.map((row) => row.invoice_id).filter(Boolean);
    const purchaseIds = rawRows.map((row) => row.purchase_id).filter(Boolean);
    const [invoiceResult, purchaseResult] = await Promise.all([
      invoiceIds.length ? supabase.from("invoices").select("id,invoice_number,customer_id").in("id", invoiceIds) : Promise.resolve({ data: [], error: null } as any),
      purchaseIds.length ? supabase.from("purchases").select("id,purchase_number,supplier_id").in("id", purchaseIds) : Promise.resolve({ data: [], error: null } as any),
    ]);
    if (invoiceResult.error) throw invoiceResult.error;
    if (purchaseResult.error) throw purchaseResult.error;
    const invoiceMap = new Map((invoiceResult.data ?? []).map((row: any) => [row.id, row]));
    const purchaseMap = new Map((purchaseResult.data ?? []).map((row: any) => [row.id, row]));
    const customerIds = (invoiceResult.data ?? []).map((row: any) => row.customer_id).filter(Boolean);
    const supplierIds = (purchaseResult.data ?? []).map((row: any) => row.supplier_id).filter(Boolean);
    const [customerResult, supplierResult] = await Promise.all([
      customerIds.length ? supabase.from("customers").select("id,name").in("id", customerIds) : Promise.resolve({ data: [], error: null } as any),
      supplierIds.length ? supabase.from("suppliers").select("id,name").in("id", supplierIds) : Promise.resolve({ data: [], error: null } as any),
    ]);
    if (customerResult.error) throw customerResult.error;
    if (supplierResult.error) throw supplierResult.error;
    const partyMap = new Map<string, string>([
      ...(customerResult.data ?? []).map((row: any) => [row.id, row.name] as [string, string]),
      ...(supplierResult.data ?? []).map((row: any) => [row.id, row.name] as [string, string]),
    ]);
    const actorIds = rawRows.flatMap((row) => [row.created_by, row.voided_by]).filter(Boolean);
    const { data: profiles, error: profilesError } = actorIds.length
      ? await supabase.from("profiles").select("id,display_name").in("id", [...new Set(actorIds)])
      : { data: [], error: null } as any;
    if (profilesError) throw profilesError;
    const actorMap = new Map((profiles ?? []).map((row: any) => [row.id, row.display_name || row.id]));
    const itemsByReturn = new Map<string, ReturnItem[]>();
    for (const row of (itemRows ?? []) as Array<any>) {
      const list = itemsByReturn.get(row.return_id) ?? [];
      list.push({ id: row.id, returnId: row.return_id, name: row.name, unitPrice: Number(row.unit_price ?? 0) / 100, quantity: Number(row.quantity ?? 0), createdAt: row.created_at });
      itemsByReturn.set(row.return_id, list);
    }
    const rows = rawRows.map((row) => ({
      id: row.id,
      invoiceId: row.invoice_id ?? null,
      purchaseId: row.purchase_id ?? null,
      type: row.type as "sale" | "supplier",
      totalAmount: Number(row.total_amount ?? 0) / 100,
      reason: row.reason ?? null,
      notes: row.notes ?? null,
      createdAt: row.created_at,
      status: (row.status ?? "active") as "active" | "voided",
      voidedAt: row.voided_at ?? null,
      voidReason: row.void_reason ?? null,
      invoiceNumber: row.invoice_id ? invoiceMap.get(row.invoice_id)?.invoice_number ?? null : null,
      purchaseNumber: row.purchase_id ? purchaseMap.get(row.purchase_id)?.purchase_number ?? null : null,
      partyName: row.invoice_id
        ? partyMap.get(invoiceMap.get(row.invoice_id)?.customer_id) ?? null
        : row.purchase_id
          ? partyMap.get(purchaseMap.get(row.purchase_id)?.supplier_id) ?? null
          : null,
      createdByName: row.created_by ? actorMap.get(row.created_by) ?? null : null,
      voidedByName: row.voided_by ? actorMap.get(row.voided_by) ?? null : null,
      items: itemsByReturn.get(row.id) ?? [],
    }));
    return { rows, total: count ?? rows.length };
  },
  async getReturnsSummary(filters: { search?: string; type?: "all" | "sale" | "supplier"; status?: "all" | "active" | "voided"; dateFrom?: string; dateTo?: string; partyId?: string; actorId?: string } = {}) {
    const { data, error } = await (supabase.rpc as any)("get_returns_summary", {
      p_search: filters.search?.trim() || null,
      p_type: filters.type && filters.type !== "all" ? filters.type : null,
      p_status: filters.status && filters.status !== "all" ? filters.status : null,
      p_date_from: filters.dateFrom || null,
      p_date_to: filters.dateTo || null,
      p_party_id: filters.partyId || null,
      p_actor_id: filters.actorId || null,
    });
    if (error) throw error;
    const summary = (data ?? {}) as Record<string, unknown>;
    return {
      totalAmount: Number(summary.total_amount ?? 0) / 100,
      salesAmount: Number(summary.sales_amount ?? 0) / 100,
      supplierAmount: Number(summary.supplier_amount ?? 0) / 100,
      operationCount: Number(summary.operation_count ?? 0),
    };
  },
  async listReturnActors() {
    const { data, error } = await (supabase.from("return_records") as any)
      .select("created_by")
      .not("created_by", "is", null);
    if (error) throw error;
    const ids = [...new Set((data ?? []).map((row: any) => row.created_by).filter(Boolean))];
    if (!ids.length) return [];
    const { data: profiles, error: profileError } = await supabase.from("profiles").select("id,display_name").in("id", ids);
    if (profileError) throw profileError;
    return (profiles ?? []).map((profile: any) => ({ id: profile.id, name: profile.display_name || profile.id }));
  },
  async listReturnSources(type: "sale" | "supplier", search = "", limit = 50) {
    const term = search.trim().replace(/[,%()]/g, " ");
    if (type === "sale") {
      const invoiceSelect = "id,invoice_number,total,date,created_at,customer_id";
      const baseInvoices = () => supabase.from("invoices").select(invoiceSelect).eq("deleted", false);
      let rows: any[] = [];
      let customerNames = new Map<string, string>();

      if (!term) {
        const { data, error } = await baseInvoices().order("created_at", { ascending: false }).limit(limit);
        if (error) throw error;
        rows = data ?? [];
      } else {
        // Search customers first, then fetch their invoices in a separate query.
        // Combining `customer_id.in (...)` with invoice-number OR conditions in
        // one PostgREST expression was intermittently returning no rows.
        const customerResult = await supabase
          .from("customers")
          .select("id,name,phone")
          .or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
          .limit(100);
        if (customerResult.error) throw customerResult.error;
        const customerIds = (customerResult.data ?? []).map((row: any) => row.id).filter(Boolean);
        customerNames = new Map((customerResult.data ?? []).map((row: any) => [row.id, row.name || row.phone || ""]));

        const queries: any[] = [
          baseInvoices().ilike("invoice_number", `%${term}%`).limit(limit),
        ];
        if (customerIds.length) queries.push(baseInvoices().in("customer_id", customerIds).limit(limit));
        if (/^\d+(\.\d+)?$/.test(term)) queries.push(baseInvoices().eq("total", Math.round(Number(term) * 100)).limit(limit));
        if (/^\d{4}-\d{2}-\d{2}$/.test(term)) queries.push(baseInvoices().eq("date", term).limit(limit));

        const results = await Promise.all(queries);
        const failed = results.find((result) => result.error);
        if (failed?.error) throw failed.error;
        const byId = new Map<string, any>();
        results.forEach((result) => (result.data ?? []).forEach((row: any) => byId.set(row.id, row)));
        rows = [...byId.values()]
          .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
          .slice(0, limit);
      }

      return rows.map((row: any) => ({
        id: row.id,
        invoiceNumber: row.invoice_number,
        total: Number(row.total ?? 0) / 100,
        date: row.date,
        createdAt: row.created_at,
        customerId: row.customer_id,
        customerName: customerNames.get(row.customer_id) || null,
      }));
    }
    let query: any = supabase.from("purchases").select("id,purchase_number,supplier_invoice_number,total,purchase_date,created_at,supplier_id").eq("deleted", false).order("created_at", { ascending: false }).limit(limit);
    if (term) {
      const supplierResult = await supabase.from("suppliers").select("id").or(`name.ilike.%${term}%,contact.ilike.%${term}%`).limit(100);
      if (supplierResult.error) throw supplierResult.error;
      const parts = [`purchase_number.eq.${Number(term) || -1}`, `supplier_invoice_number.ilike.%${term}%`];
      const supplierIds = (supplierResult.data ?? []).map((row: any) => row.id);
      if (supplierIds.length) parts.push(`supplier_id.in.(${supplierIds.join(",")})`);
      if (/^\d+(\.\d+)?$/.test(term)) parts.push(`total.eq.${Math.round(Number(term) * 100)}`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(term)) parts.push(`purchase_date.eq.${term}`);
      query = query.or(parts.join(","));
    }
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row: any) => ({
      id: row.id,
      purchaseNumber: row.purchase_number,
      supplierInvoiceNumber: row.supplier_invoice_number,
      total: Number(row.total ?? 0) / 100,
      purchaseDate: row.purchase_date,
      createdAt: row.created_at,
      supplierId: row.supplier_id,
    }));
  },
  async listPaymentVouchersPage(
    page: number,
    pageSize: number,
    filters: { search?: string; type?: "all" | "receipt" | "payment"; paymentMethod?: string; accountId?: string; status?: "all" | "active" | "voided"; dateFrom?: string; dateTo?: string } = {},
  ): Promise<{ rows: PaymentVoucher[]; total: number }> {
    const from = Math.max(0, page - 1) * pageSize;
    const to = from + pageSize - 1;
    let query: any = supabase
      .from("payment_vouchers")
      .select("*", { count: "exact" })
      .order("voucher_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (filters.type && filters.type !== "all") query = query.eq("type", filters.type);
    if (filters.paymentMethod && filters.paymentMethod !== "all") query = query.eq("payment_method", filters.paymentMethod);
    if (filters.accountId && filters.accountId !== "all") query = query.eq("account_id", filters.accountId);
    if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.dateFrom) query = query.gte("voucher_date", filters.dateFrom);
    if (filters.dateTo) query = query.lte("voucher_date", filters.dateTo);

    const search = filters.search?.trim().replace(/^#/, "").replace(/[,%()]/g, " ");
    if (search) {
      const [customersResult, suppliersResult, invoicesResult] = await Promise.all([
        supabase.from("customers").select("id").or(`name.ilike.%${search}%,phone.ilike.%${search}%`).limit(200),
        supabase.from("suppliers").select("id").or(`name.ilike.%${search}%,contact.ilike.%${search}%`).limit(200),
        supabase.from("invoices").select("id").eq("invoice_number", search).limit(200),
      ]);
      if (customersResult.error) throw customersResult.error;
      if (suppliersResult.error) throw suppliersResult.error;
      if (invoicesResult.error) throw invoicesResult.error;
      const customerIds = ((customersResult.data ?? []) as Array<{ id: string }>).map((row) => row.id);
      const supplierIds = ((suppliersResult.data ?? []) as Array<{ id: string }>).map((row) => row.id);
      const invoiceIds = ((invoicesResult.data ?? []) as Array<{ id: string }>).map((row) => row.id);
      const parts = [`description.ilike.%${search}%`];
      if (customerIds.length) parts.push(`customer_id.in.(${customerIds.join(",")})`);
      if (supplierIds.length) parts.push(`supplier_id.in.(${supplierIds.join(",")})`);
      if (invoiceIds.length) {
        const { data: linkedPayments, error: linkedPaymentsError } = await supabase
          .from("payments")
          .select("id")
          .in("invoice_id", invoiceIds)
          .limit(500);
        if (linkedPaymentsError) throw linkedPaymentsError;
        const paymentIds = (linkedPayments ?? []).map((row: any) => row.id);
        if (paymentIds.length) parts.push(`payment_id.in.(${paymentIds.join(",")})`);
      }
      if (/^\d+$/.test(search)) {
        const { data: numericMatches, error: numericSearchError } = await (supabase.rpc as any)("search_payment_voucher_ids", { p_search: search });
        if (numericSearchError) throw numericSearchError;
        const ids = ((numericMatches ?? []) as Array<{ id: string }>).map((row) => row.id);
        if (ids.length) parts.push(`id.in.(${ids.join(",")})`);
        parts.push(`voucher_number.eq.${Number(search)}`);
      }
      query = query.or(parts.join(","));
    }

    const { data, count, error } = await query.range(from, to);
    if (error) throw error;
    const rawRows = (data ?? []) as Array<any>;
    const paymentIds = rawRows.map((row) => row.payment_id).filter(Boolean);
    const directInvoiceIds = rawRows.map((row) => row.invoice_id).filter(Boolean);
    const invoiceByPayment = new Map<string, string | number | null>();
    const linkedInvoiceIds = new Set<string>(directInvoiceIds);
    let linkedPaymentRows: Array<{ id: string; invoice_id: string | null }> = [];
    if (paymentIds.length) {
      const { data: payments, error: paymentsError } = await supabase
        .from("payments")
        .select("id,invoice_id")
        .in("id", paymentIds);
      if (paymentsError) throw paymentsError;
      linkedPaymentRows = (payments ?? []) as Array<{ id: string; invoice_id: string | null }>;
      for (const payment of linkedPaymentRows) if (payment.invoice_id) linkedInvoiceIds.add(payment.invoice_id);
    }
    const { data: linkedInvoices, error: linkedInvoicesError } = linkedInvoiceIds.size
      ? await supabase.from("invoices").select("id,invoice_number").in("id", Array.from(linkedInvoiceIds))
      : { data: [], error: null };
    if (linkedInvoicesError) throw linkedInvoicesError;
    const invoiceNumbers = new Map((linkedInvoices ?? []).map((invoice: any) => [invoice.id, invoice.invoice_number]));
    for (const payment of linkedPaymentRows) invoiceByPayment.set(payment.id, invoiceNumbers.get(payment.invoice_id) ?? null);
    const rows = rawRows.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      supplierId: row.supplier_id,
      amount: Number(row.amount ?? 0) / 100,
      type: row.type as "receipt" | "payment",
      paymentMethod: row.payment_method,
      description: row.description,
      voucherDate: row.voucher_date,
      createdAt: row.created_at,
      paymentId: row.payment_id ?? null,
      invoiceId: row.invoice_id ?? null,
      createdBy: row.created_by ?? null,
      createdByName: row.created_by_name ?? null,
      invoiceNumber: row.invoice_id
        ? invoiceNumbers.get(row.invoice_id) ?? null
        : row.payment_id ? invoiceByPayment.get(row.payment_id) ?? null : null,
      voucherNumber: row.voucher_number == null ? null : Number(row.voucher_number),
      accountId: row.account_id ?? null,
      status: (row.status ?? "active") as "active" | "voided",
      voidedAt: row.voided_at ?? null,
      voidReason: row.void_reason ?? null,
    })) as PaymentVoucher[];
    return { rows, total: count ?? rows.length };
  },
  async listPaymentVoucherAudit(voucherId?: string): Promise<Array<{
    id: string;
    operation: string;
    recordId: string | null;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
    reason: string | null;
    actorUserId: string | null;
    createdAt: string;
  }>> {
    let query = supabase
      .from("audit_events")
      .select("id,operation,record_id,before_data,after_data,reason,actor_user_id,created_at")
      .eq("record_type", "payment_vouchers")
      .order("created_at", { ascending: false })
      .limit(200);
    if (voucherId) query = query.eq("record_id", voucherId);
    const { data, error } = await query;
    if (error) throw error;
    return ((data ?? []) as Array<any>).map((row) => ({
      id: row.id,
      operation: row.operation,
      recordId: row.record_id ?? null,
      beforeData: row.before_data ?? null,
      afterData: row.after_data ?? null,
      reason: row.reason ?? null,
      actorUserId: row.actor_user_id ?? null,
      createdAt: row.created_at,
    }));
  },
  async getPaymentVoucherSummary(filters: {
    search?: string;
    type?: "all" | "receipt" | "payment";
    paymentMethod?: string;
    accountId?: string;
    status?: "all" | "active" | "voided";
    dateFrom?: string;
    dateTo?: string;
  } = {}): Promise<{ receipts: number; payments: number; balance: number; count: number }> {
    const { data, error } = await (supabase.rpc as any)("get_payment_voucher_summary", {
      p_search: filters.search?.trim().replace(/^#/, "") || null,
      p_type: filters.type && filters.type !== "all" ? filters.type : null,
      p_payment_method: filters.paymentMethod && filters.paymentMethod !== "all" ? filters.paymentMethod : null,
      p_account_id: filters.accountId && filters.accountId !== "all" ? filters.accountId : null,
      p_status: filters.status && filters.status !== "all" ? filters.status : null,
      p_date_from: filters.dateFrom || null,
      p_date_to: filters.dateTo || null,
    });
    if (error) throw error;
    const summary = (data ?? {}) as Record<string, unknown>;
    return {
      receipts: Number(summary.receipts ?? 0),
      payments: Number(summary.payments ?? 0),
      balance: Number(summary.balance ?? 0),
      count: Number(summary.count ?? 0),
    };
  },
  async listPaymentFinancialAudit(filters: {
    recordType?: "all" | "payment_vouchers" | "payments" | "treasury_transactions";
    operation?: "all" | "insert" | "update" | "delete";
    actorUserId?: string;
    dateFrom?: string;
    dateTo?: string;
  } = {}): Promise<Array<{
    id: string;
    recordType: string;
    recordId: string | null;
    operation: string;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
    reason: string | null;
    actorUserId: string | null;
    actorName: string | null;
    invoiceNumber: string | number | null;
    createdAt: string;
  }>> {
    const { data, error } = await (supabase.rpc as any)("get_payment_financial_audit", {
      p_record_type: filters.recordType && filters.recordType !== "all" ? filters.recordType : null,
      p_operation: filters.operation && filters.operation !== "all" ? filters.operation : null,
      p_actor_user_id: filters.actorUserId || null,
      p_date_from: filters.dateFrom ? `${filters.dateFrom}T00:00:00.000Z` : null,
      p_date_to: filters.dateTo ? `${filters.dateTo}T23:59:59.999Z` : null,
    });
    if (error) throw error;
    const rawRows = (data ?? []) as Array<any>;
    const invoiceIds = rawRows
      .flatMap((row) => [row.after_data?.invoice_id, row.before_data?.invoice_id])
      .filter(Boolean);
    const actorIds = rawRows.map((row) => row.actor_user_id).filter(Boolean);
    const [invoiceResult, profileResult] = await Promise.all([
      invoiceIds.length
        ? supabase.from("invoices").select("id,invoice_number").in("id", [...new Set(invoiceIds)])
        : Promise.resolve({ data: [], error: null } as any),
      actorIds.length
        ? supabase.from("profiles").select("id,display_name").in("id", [...new Set(actorIds)])
        : Promise.resolve({ data: [], error: null } as any),
    ]);
    if (invoiceResult.error) throw invoiceResult.error;
    if (profileResult.error) throw profileResult.error;
    const invoiceMap = new Map((invoiceResult.data ?? []).map((row: any) => [row.id, row.invoice_number]));
    const profileMap = new Map((profileResult.data ?? []).map((row: any) => [row.id, row.display_name]));
    return rawRows.map((row) => ({
      id: row.id,
      recordType: row.record_type,
      recordId: row.record_id ?? null,
      operation: row.operation,
      beforeData: row.before_data ?? null,
      afterData: row.after_data ?? null,
      reason: row.reason ?? null,
      actorUserId: row.actor_user_id ?? null,
      actorName: profileMap.get(row.actor_user_id) || row.actor_name || (row.actor_user_id ? "مستخدم بدون اسم" : "النظام"),
      invoiceNumber: invoiceMap.get(row.after_data?.invoice_id ?? row.before_data?.invoice_id) ?? null,
      createdAt: row.created_at,
    }));
  },
  async listAllPaymentVouchers(
    filters: { search?: string; type?: "all" | "receipt" | "payment"; paymentMethod?: string; accountId?: string; status?: "all" | "active" | "voided"; dateFrom?: string; dateTo?: string } = {},
  ): Promise<PaymentVoucher[]> {
    const pageSize = 500;
    const rows: PaymentVoucher[] = [];
    for (let page = 1; ; page += 1) {
      const result = await db.listPaymentVouchersPage(page, pageSize, filters);
      rows.push(...result.rows);
      if (result.rows.length < pageSize || rows.length >= result.total) break;
    }
    return rows;
  },
  async listTreasuryAccounts(): Promise<Array<{ id: string; name: string; type: string; initialBalance: number; active: boolean; createdAt: string }>> {
    const { data, error } = await (supabase.from as any)("treasury_accounts")
      .select("id,local_key,name,type,initial_balance,active,created_at")
      .eq("active", true)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return ((data ?? []) as Array<any>).map((row) => ({
      id: row.local_key || row.id,
      name: row.name,
      type: row.type || "cash",
      initialBalance: Number(row.initial_balance ?? 0),
      active: row.active !== false,
      createdAt: row.created_at,
    }));
  },
  async addInvoiceItem(invoiceId: string, item: { name: string; cost: number; price: number; quantity?: number; discountPct?: number; taxPct?: number; serialNumbers?: string[]; stockId?: string | null }) {
    const current = cache.invoiceItems.filter((row) => row.invoiceId === invoiceId).map((row) => ({
      name: row.name, cost: row.cost, price: row.price, quantity: row.quantity,
      discountPct: row.discountPct, taxPct: row.taxPct, serialNumbers: row.serialNumbers, stockId: row.stockItemId,
    }));
    current.push(item);
    const total = current.reduce((sum, row) => sum + calculateLineFinancials({ price: row.price, quantity: row.quantity, discountPct: row.discountPct, taxPct: row.taxPct }).lineTotal, 0);
    await db.replaceInvoiceItems(invoiceId, total, current);
  },
  async replaceInvoiceItems(invoiceId: string, total: number, items: Array<{ name: string; cost: number; price: number; quantity?: number; discountPct?: number; taxPct?: number; serialNumbers?: string[]; stockId?: string | null }>) {
    const { error } = await (supabase.rpc as any)("replace_invoice_items", {
      p_invoice_id: invoiceId,
      p_total: (total ?? 0) * 100,
      p_items: items.map((item) => ({
        name: item.name,
        cost: (item.cost ?? 0) * 100,
        price: (item.price ?? 0) * 100,
        quantity: Math.max(1, Math.floor(item.quantity ?? 1)),
        discount_pct: item.discountPct ?? 0,
        tax_pct: item.taxPct ?? 0,
        serial_numbers: item.serialNumbers ?? [],
        stock_item_id: item.stockId ?? null,
      })),
    });
    if (error) throw error;
    await fetchAll();
  },
  async updateInvoiceWorkflow(invoiceId: string, input: {
    total: number;
    downPayment: number;
    monthlyInstallment: number;
    firstDueDate: string;
    notes: string | null;
    items?: Array<{ name: string; cost: number; price: number; quantity?: number; discountPct?: number; taxPct?: number; serialNumbers?: string[]; stockId?: string | null }>;
    status?: string | null;
  }) {
    const rpcArgs = {
      p_invoice_id: invoiceId,
      p_total: (input.total ?? 0) * 100,
      p_down_payment: (input.downPayment ?? 0) * 100,
      p_monthly_installment: (input.monthlyInstallment ?? 0) * 100,
      p_first_due_date: input.firstDueDate,
      p_notes: input.notes ?? null,
      p_status: input.status ?? null,
      p_items: input.items === undefined ? null : input.items.map((item) => ({
        name: item.name,
        cost: (item.cost ?? 0) * 100,
        price: (item.price ?? 0) * 100,
        quantity: Math.max(1, Math.floor(item.quantity ?? 1)),
        discount_pct: item.discountPct ?? 0,
        tax_pct: item.taxPct ?? 0,
        serial_numbers: item.serialNumbers ?? [],
        stock_item_id: item.stockId ?? null,
      })),
    };
    try {
      const { error } = await (supabase.rpc as any)("update_sale_invoice_workflow", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("update_sale_invoice_workflow", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async updateInvoiceItem(id: string, patch: Partial<{ name: string; cost: number; price: number; quantity: number; discountPct: number; taxPct: number; serialNumbers: string[] }>) {
    const existing = cache.invoiceItems.find((row) => row.id === id);
    if (!existing) throw new Error("بند الفاتورة غير موجود");
    const rows = cache.invoiceItems.filter((row) => row.invoiceId === existing.invoiceId).map((row) => row.id === id ? {
      name: patch.name ?? row.name, cost: patch.cost ?? row.cost, price: patch.price ?? row.price,
      quantity: patch.quantity ?? row.quantity, discountPct: patch.discountPct ?? row.discountPct,
      taxPct: patch.taxPct ?? row.taxPct, serialNumbers: patch.serialNumbers ?? row.serialNumbers, stockId: row.stockItemId,
    } : { name: row.name, cost: row.cost, price: row.price, quantity: row.quantity, discountPct: row.discountPct, taxPct: row.taxPct, serialNumbers: row.serialNumbers, stockId: row.stockItemId });
    const total = rows.reduce((sum, row) => sum + calculateLineFinancials({ price: row.price, quantity: row.quantity, discountPct: row.discountPct, taxPct: row.taxPct }).lineTotal, 0);
    await db.replaceInvoiceItems(existing.invoiceId, total, rows);
  },
  async removeInvoiceItem(id: string) {
    const existing = cache.invoiceItems.find((row) => row.id === id);
    if (!existing) throw new Error("بند الفاتورة غير موجود");
    const rows = cache.invoiceItems.filter((row) => row.invoiceId === existing.invoiceId && row.id !== id).map((row) => ({
      name: row.name, cost: row.cost, price: row.price, quantity: row.quantity,
      discountPct: row.discountPct, taxPct: row.taxPct, serialNumbers: row.serialNumbers, stockId: row.stockItemId,
    }));
    if (rows.length === 0) throw new Error("لا يمكن حذف كل أصناف الفاتورة");
    const total = rows.reduce((sum, row) => sum + calculateLineFinancials({ price: row.price, quantity: row.quantity, discountPct: row.discountPct, taxPct: row.taxPct }).lineTotal, 0);
    await db.replaceInvoiceItems(existing.invoiceId, total, rows);
  },

  async addBranch(b: Omit<Branch, "id" | "createdAt">) {
    const user_id = await uid();
    const { data, error } = await supabase.from("branches").insert({
      user_id, name: b.name, location: b.location, phone: b.phone,
      manager_name: b.managerName, is_main: b.isMain
    }).select("id").single();
    if (error) throw error;
    await fetchAll();
    return data ? { id: data.id as string } : null;
  },
  async updateBranch(id: string, patch: Partial<Branch>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.location !== undefined) upd.location = patch.location;
    if (patch.phone !== undefined) upd.phone = patch.phone;
    if (patch.managerName !== undefined) upd.manager_name = patch.managerName;
    if (patch.isMain !== undefined) upd.is_main = patch.isMain;
    const { error } = await supabase.from("branches").update(upd).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async removeBranch(id: string) {
    const { error } = await supabase.from("branches").delete().eq("id", id);
    if (error) throw error;
    await fetchAll();
  },

  async addPaymentVoucher(v: Omit<PaymentVoucher, "id" | "createdAt">) {
    let user_id: string;
    try {
      user_id = await uid();
    } catch {
      const { data } = await supabase.auth.getSession();
      user_id = data.session?.user?.id ?? "";
      if (!user_id) throw new Error("Not authenticated");
    }
    const id = crypto.randomUUID();
    const rpcArgs = {
      p_voucher_id: id,
      p_customer_id: v.customerId ?? null,
      p_supplier_id: v.supplierId ?? null,
      p_payment_id: v.paymentId ?? null,
      p_amount: (v.amount ?? 0) * 100,
      p_type: v.type,
      p_payment_method: v.paymentMethod ?? "cash",
      p_account_id: v.accountId ?? null,
      p_description: v.description ?? null,
      p_voucher_date: v.voucherDate,
    };
    try {
      const { error } = await (supabase.rpc as any)("create_payment_voucher", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("create_payment_voucher", rpcArgs);
      return;
    }
    // ربط سند المقدم بالفاتورة (best-effort): يمنع احتسابه مع invoices.paid مرتين.
    if (v.invoiceId) {
      try {
        await supabase.from("payment_vouchers").update({ invoice_id: v.invoiceId }).eq("id", id);
      } catch {
        // تجاهل — السند يبقى مستقلًا في أسوأ الحالات
      }
    }
    await fetchAll();
  },
  async updatePaymentVoucher(id: string, v: Omit<PaymentVoucher, "id" | "createdAt">) {
    const rpcArgs = {
      p_voucher_id: id,
      p_customer_id: v.customerId ?? null,
      p_supplier_id: v.supplierId ?? null,
      p_amount: (v.amount ?? 0) * 100,
      p_type: v.type,
      p_payment_method: v.paymentMethod ?? "cash",
      p_account_id: v.accountId ?? null,
      p_description: v.description ?? null,
      p_voucher_date: v.voucherDate,
    };
    try {
      const { error } = await (supabase.rpc as any)("update_payment_voucher", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("update_payment_voucher", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async removePaymentVoucher(id: string) {
    const rpcArgs = { p_voucher_id: id, p_reason: "إلغاء سند من شاشة الدفعات" };
    try {
      const { error } = await (supabase.rpc as any)("void_payment_voucher", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("void_payment_voucher", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async voidPaymentVoucherWithPayment(id: string) {
    const rpcArgs = { p_voucher_id: id, p_reason: "إلغاء سند ودفعة الفاتورة المرتبطة" };
    try {
      const { error } = await (supabase.rpc as any)("void_payment_voucher_with_payment", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("void_payment_voucher_with_payment", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async restorePaymentVoucher(id: string) {
    const rpcArgs = { p_voucher_id: id };
    try {
      const { error } = await (supabase.rpc as any)("restore_payment_voucher", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("restore_payment_voucher", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async removeInvoice(id: string) {
    const { error } = await (supabase.rpc as any)("soft_delete_sale_invoice", { p_invoice_id: id, p_reason: "نقل الفاتورة إلى سلة المحذوفات" });
    if (error) throw error;
    await fetchAll();
  },
  async archiveInvoice(id: string, reason?: string) {
    const { error } = await (supabase.rpc as any)("archive_sale_invoice", { p_invoice_id: id, p_reason: reason ?? null });
    if (error) throw error;
    await fetchAll();
  },
  async restoreInvoice(id: string) {
    const { error } = await (supabase.rpc as any)("restore_sale_invoice", { p_invoice_id: id });
    if (error) throw error;
    await fetchAll();
  },
  async restoreDeletedInvoice(id: string) {
    const { error } = await (supabase.rpc as any)("restore_deleted_sale_invoice", { p_invoice_id: id });
    if (error) throw error;
    await fetchAll();
  },

  async updateInvoice(id: string, patch: Partial<Pick<Invoice, "total" | "downPayment" | "monthlyInstallment" | "firstDueDate" | "notes" | "status" | "paid">>) {
    const current = cache.invoices.find((invoice) => invoice.id === id);
    if (!current) throw new Error("الفاتورة غير موجودة");
    await db.updateInvoiceWorkflow(id, {
      total: patch.total ?? current.total,
      downPayment: patch.downPayment ?? current.downPayment,
      monthlyInstallment: patch.monthlyInstallment ?? current.monthlyInstallment,
      firstDueDate: patch.firstDueDate ?? current.firstDueDate,
      notes: patch.notes === undefined ? current.notes : patch.notes,
      status: patch.status ?? null,
    });
  },
  async reconcileInvoicePaid(invoiceId: string) {
    await recomputeInvoicePaid(invoiceId);
    await fetchAll();
  },
  async updateInvoiceStatus(invoiceId: string, status: InvoiceStatus) {
    const { error } = await (supabase.rpc as any)("set_sale_invoice_status", { p_invoice_id: invoiceId, p_status: status });
    if (error) throw error;
    await fetchAll();
  },
  async setInvoicePaidAndStatus(invoiceId: string, paid: number, status?: InvoiceStatus) {
    const upd: any = { paid: (paid ?? 0) * 100 };
    if (status) upd.status = status;
    const { error } = await supabase.from("invoices").update(upd).eq("id", invoiceId);
    if (error) throw error;
    await fetchAll();
  },
  async updateStockCost(stockId: string, cost: number) {
    const { error } = await supabase.from("stock_items").update({ last_unit_cost: (cost ?? 0) * 100 }).eq("id", stockId);
    if (error) throw error;
    await fetchAll();
  },
  async updatePayment(id: string, amount: number) {
    const rpcArgs = { p_payment_id: id, p_amount: (amount ?? 0) * 100 };
    try {
      const { error } = await supabase.rpc("update_invoice_payment", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("update_invoice_payment", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async removePayment(id: string) {
    const rpcArgs = { p_payment_id: id, p_reason: "إلغاء دفعة من سجل العميل" };
    try {
      const { error } = await supabase.rpc("void_invoice_payment", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("void_invoice_payment", rpcArgs);
      return;
    }
    await fetchAll();
  },
  async recordPayment(invoiceId: string, amount: number, details?: { paymentMethod?: string; accountId?: string | null; referenceNumber?: string | null; paidAt?: string }): Promise<string> {
    const invoice = cache.invoices.find((row) => row.id === invoiceId);
    if (!invoice) throw new Error("الفاتورة غير موجودة");
    const rpcArgs = {
      p_invoice_id: invoiceId,
      p_customer_id: invoice.customerId,
      p_amount: (amount ?? 0) * 100,
      p_payment_id: crypto.randomUUID(),
      p_voucher_id: crypto.randomUUID(),
      p_paid_at: details?.paidAt ?? new Date().toISOString(),
      p_payment_method: details?.paymentMethod ?? "cash",
      p_account_id: details?.accountId ?? null,
      p_description: details?.referenceNumber
        ? `تحصيل دفعة فاتورة — ${details.referenceNumber}`
        : "تحصيل دفعة فاتورة",
    };
    try {
      const { error } = await (supabase.rpc as any)("record_invoice_payment_with_voucher", rpcArgs);
      if (error) throw error;
    } catch (error) {
      if (!isOfflineMutationError(error)) throw error;
      await enqueueFinancialRpc("record_invoice_payment_with_voucher", rpcArgs);
      return rpcArgs.p_payment_id;
    }
    await fetchAll();
    return rpcArgs.p_payment_id;
  },
  async recordInvoicePaymentWithVoucher(input: {
    invoiceId: string;
    customerId: string;
    amount: number;
    paidAt: string;
    paymentMethod?: string;
    accountId?: string | null;
    description?: string | null;
  }): Promise<{ paymentId: string; voucherId: string }> {
    const rpcArgs = {
      p_invoice_id: input.invoiceId,
      p_customer_id: input.customerId,
      p_amount: (input.amount ?? 0) * 100,
      p_paid_at: input.paidAt,
      p_payment_method: input.paymentMethod ?? "cash",
      p_account_id: input.accountId ?? null,
      p_description: input.description ?? null,
      p_payment_id: crypto.randomUUID(),
      p_voucher_id: crypto.randomUUID(),
    };
    const { data, error } = await (supabase.rpc as any)("record_invoice_payment_with_voucher", rpcArgs);
    if (error) throw error;
    await fetchAll();
    return {
      paymentId: data?.payment_id ?? rpcArgs.p_payment_id,
      voucherId: data?.voucher_id ?? rpcArgs.p_voucher_id,
    };
  },
  async recordLegacyInstallmentPaymentWithVoucher(input: {
    installmentId: string;
    customerId: string;
    amount: number;
    paidDate: string;
    paymentMethod?: string;
    accountId?: string | null;
    description?: string | null;
  }): Promise<{ legacyPaymentId: string; voucherId: string }> {
    const rpcArgs = {
      p_installment_id: input.installmentId,
      p_customer_id: input.customerId,
      p_amount: input.amount,
      p_paid_date: input.paidDate,
      p_payment_method: input.paymentMethod ?? "cash",
      p_account_id: input.accountId ?? null,
      p_description: input.description ?? null,
      p_voucher_id: crypto.randomUUID(),
    };
    const { data, error } = await (supabase.rpc as any)("record_legacy_installment_payment_with_voucher", rpcArgs);
    if (error) throw error;
    await fetchAll();
    return {
      legacyPaymentId: data?.legacy_payment_id ?? "",
      voucherId: data?.voucher_id ?? rpcArgs.p_voucher_id,
    };
  },
  async addExpense(exp: Omit<Expense, "id" | "createdAt">): Promise<string | undefined> {
    let user_id: string;
    try {
      user_id = await uid();
    } catch {
      // offline auth failure — try cached session
      try {
        const { data } = await supabase.auth.getSession();
        user_id = data.session?.user?.id ?? "";
      } catch { user_id = ""; }
      if (!user_id) throw new Error("Not authenticated");
    }
    try {
      const row: any = {
        user_id, amount: (exp.amount ?? 0) * 100, category: exp.category,
        expense_date: exp.expenseDate, notes: exp.notes,
      };
      if (exp.accountId !== undefined) row.account_id = exp.accountId ?? null;
      if (exp.branchId !== undefined) row.branch_id = exp.branchId ?? null;

      let res = await supabase.from("expenses").insert(row).select("id").single();
      if (res.error && isMissingColumnError(res.error)) {
        // pre-migration database: fall back to the legacy column set
        delete row.account_id;
        delete row.branch_id;
        res = await supabase.from("expenses").insert(row).select("id").single();
      }
      if (res.error) throw res.error;

      await invalidateCache("expenses");
      return (res.data as { id?: string } | null)?.id;
    } catch (err) {
      // offline fallback: enqueue for later replay
      let queuedId: string | null = null;
      try {
        const { enqueueOffline } = await import("./offline-queue");
        queuedId = crypto.randomUUID();
        enqueueOffline({
          tableName: "expenses",
          operation: "upsert",
          payload: {
            id: queuedId!,
            user_id,
            amount: (exp.amount ?? 0) * 100,
            category: exp.category,
            expense_date: exp.expenseDate,
            notes: exp.notes,
            ...(exp.accountId !== undefined ? { account_id: exp.accountId ?? null } : {}),
            ...(exp.branchId !== undefined ? { branch_id: exp.branchId ?? null } : {}),
          },
          onConflict: "id",
        });
      } catch { /* ignore */ }
      if (queuedId) return queuedId;
      throw err;
    }
  },
  async updateExpense(id: string, patch: Partial<Omit<Expense, "id" | "createdAt">>) {
    const upd: any = {};
    if (patch.amount !== undefined) upd.amount = (patch.amount ?? 0) * 100;
    if (patch.category !== undefined) upd.category = patch.category;
    if (patch.expenseDate !== undefined) upd.expense_date = patch.expenseDate;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    if (patch.accountId !== undefined) upd.account_id = patch.accountId ?? null;
    if (patch.branchId !== undefined) upd.branch_id = patch.branchId ?? null;
    try {
      let res = await supabase.from("expenses").update(upd).eq("id", id);
      if (res.error && isMissingColumnError(res.error)) {
        const legacy: any = { ...upd };
        delete legacy.account_id;
        delete legacy.branch_id;
        res = await supabase.from("expenses").update(legacy).eq("id", id);
      }
      if (res.error) throw res.error;

      await invalidateCache("expenses");
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        enqueueOffline({ tableName: "expenses", operation: "update", payload: { id, ...upd } });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async removeExpense(id: string) {
    try {
      const { error } = await supabase.from("expenses").delete().eq("id", id);
      if (error) throw error;
      await invalidateCache("expenses");
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        let user_id;
        try { user_id = await uid(); } catch { user_id = undefined; }
        enqueueOffline({ tableName: "expenses", operation: "delete", payload: user_id ? { id, user_id } : { id } });
      } catch { /* ignore */ }
      throw err;
    }
  },

  async getDailyNote(dateFrom: string, dateTo: string): Promise<string | null> {
    try {
      const user_id = await uid();
      const { data, error } = await supabase
        .from("daily_notes")
        .select("note")
        .eq("user_id", user_id)
        .eq("date_from", dateFrom)
        .eq("date_to", dateTo)
        .maybeSingle();
      if (error) return null;
      return (data as { note?: string } | null)?.note ?? null;
    } catch {
      return null;
    }
  },

  async saveDailyNote(dateFrom: string, dateTo: string, note: string): Promise<void> {
    let user_id: string;
    try { user_id = await uid(); }
    catch {
      try { const { data } = await supabase.auth.getSession(); user_id = data.session?.user?.id ?? ""; } catch { user_id = ""; }
      if (!user_id) throw new Error("Not authenticated");
    }
    try {
      const { error } = await supabase
        .from("daily_notes")
        .upsert(
          { user_id, date_from: dateFrom, date_to: dateTo, note, updated_at: new Date().toISOString() },
          { onConflict: "user_id,date_from,date_to" },
        );
      if (error) throw error;
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        enqueueOffline({ tableName: "daily_notes", operation: "upsert", payload: { user_id, date_from: dateFrom, date_to: dateTo, note, updated_at: new Date().toISOString() }, onConflict: "user_id,date_from,date_to" });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async addSupplier(s: Omit<Supplier, "id" | "createdAt">) {
    const user_id = await uid();
    const fullInsert = {
      user_id, supplier_code: s.code ?? null, name: s.name, contact: s.contact, notes: s.notes,
      email: s.email ?? null, address: s.address ?? null, category: s.category ?? null, tags: s.tags ?? [],
      tax_number: s.taxNumber ?? null, commercial_register: s.commercialRegister ?? null,
      preferred_contact_method: s.preferredContactMethod ?? null, preferred_payment_method: s.preferredPaymentMethod ?? null,
      payment_term_days: s.paymentTermDays ?? 0, credit_limit: (s.creditLimit ?? 0) * 100,
      status: s.status ?? "active", joined_at: s.joinedAt ?? new Date().toISOString().slice(0, 10), attachment_url: s.attachmentUrl ?? null,
      opening_balance: (s.openingBalance ?? 0) * 100,
    };
    const { error } = await supabase.from("suppliers").insert(fullInsert);
    if (error) {
      if (!isMissingSupplierSchema(error)) throw error;
      const legacy = await supabase.from("suppliers").insert({
        user_id, name: s.name, contact: s.contact, notes: s.notes,
        opening_balance: (s.openingBalance ?? 0) * 100,
      });
      if (legacy.error) throw legacy.error;
      toast.info("تم حفظ المورد بالحقول الأساسية. طبّق تحديث قاعدة البيانات لحفظ باقي التفاصيل.");
    }
    await fetchAll();
  },
  async updateSupplier(id: string, patch: Partial<Omit<Supplier, "id" | "createdAt">>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.contact !== undefined) upd.contact = patch.contact;
    if (patch.email !== undefined) upd.email = patch.email;
    if (patch.address !== undefined) upd.address = patch.address;
    if (patch.category !== undefined) upd.category = patch.category;
    if (patch.tags !== undefined) upd.tags = patch.tags;
    if (patch.taxNumber !== undefined) upd.tax_number = patch.taxNumber;
    if (patch.commercialRegister !== undefined) upd.commercial_register = patch.commercialRegister;
    if (patch.preferredContactMethod !== undefined) upd.preferred_contact_method = patch.preferredContactMethod;
    if (patch.preferredPaymentMethod !== undefined) upd.preferred_payment_method = patch.preferredPaymentMethod;
    if (patch.paymentTermDays !== undefined) upd.payment_term_days = patch.paymentTermDays;
    if (patch.creditLimit !== undefined) upd.credit_limit = (patch.creditLimit ?? 0) * 100;
    if (patch.status !== undefined) upd.status = patch.status;
    if (patch.archived !== undefined) {
      upd.archived = patch.archived;
      upd.archived_at = patch.archived ? new Date().toISOString() : null;
    }
    if (patch.joinedAt !== undefined) upd.joined_at = patch.joinedAt;
    if (patch.attachmentUrl !== undefined) upd.attachment_url = patch.attachmentUrl;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    if (patch.openingBalance !== undefined) upd.opening_balance = (patch.openingBalance ?? 0) * 100;
    const { error } = await supabase.from("suppliers").update(upd).eq("id", id);
    if (error) {
      if (!isMissingSupplierSchema(error)) throw error;
      const legacyUpd: Record<string, unknown> = {};
      if (patch.name !== undefined) legacyUpd.name = patch.name;
      if (patch.contact !== undefined) legacyUpd.contact = patch.contact;
      if (patch.notes !== undefined) legacyUpd.notes = patch.notes;
      if (patch.openingBalance !== undefined) legacyUpd.opening_balance = (patch.openingBalance ?? 0) * 100;
      const legacy = await supabase.from("suppliers").update(legacyUpd).eq("id", id);
      if (legacy.error) throw legacy.error;
      toast.info("تم تحديث البيانات الأساسية. طبّق تحديث قاعدة البيانات لحفظ باقي التفاصيل.");
    }
    await fetchAll();
  },
  async removeSupplier(id: string) {
    const linkedPurchase = cache.purchases.some((purchase) => purchase.supplierId === id);
    const linkedPayment = cache.supplierPayments.some((payment) => payment.supplierId === id);
    if (linkedPurchase || linkedPayment) {
      const { error } = await supabase.from("suppliers").update({ archived: true, archived_at: new Date().toISOString() } as any).eq("id", id);
      if (error) throw error;
      await fetchAll();
      return { archived: true };
    }
    const { error } = await supabase.from("suppliers").delete().eq("id", id);
    if (error) throw error;
    await fetchAll();
    return { archived: false };
  },
  async restoreSupplier(id: string) {
    const { error } = await supabase.from("suppliers").update({ archived: false, archived_at: null } as any).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async deleteArchivedSupplierWithPin(id: string, pin: string) {
    const { error } = await (supabase as any).rpc("delete_archived_supplier_with_pin", { p_supplier_id: id, p_pin: pin });
    if (error) throw error;
    await fetchAll();
  },
  async addPurchase(
    p: Omit<Purchase, "id" | "createdAt"> & { items: Array<{ name: string; unitCost: number; quantity: number; unit?: string; batchNumber?: string | null; expiryDate?: string | null }> }
  ) {
    const items = p.items.map((item) => ({ name: item.name, unitCost: (item.unitCost ?? 0) * 100, quantity: item.quantity, unit: item.unit ?? "قطعة", batchNumber: item.batchNumber ?? null, expiryDate: item.expiryDate ?? null }));
    const workflowPayload = {
      p_supplier_id: p.supplierId, p_total: (p.total ?? 0) * 100, p_payment_type: p.paymentType,
      p_purchase_date: p.purchaseDate, p_notes: p.notes, p_purchase_id: undefined,
      p_supplier_invoice_number: p.supplierInvoiceNumber ?? null, p_due_date: p.dueDate ?? null,
      p_paid_amount: (p.paidAmount ?? (p.paymentType === "cash" ? p.total : 0)) * 100,
      p_discount_amount: (p.discountAmount ?? 0) * 100, p_tax_amount: (p.taxAmount ?? 0) * 100,
      p_shipping_amount: (p.shippingAmount ?? 0) * 100, p_subtotal: (p.subtotal ?? p.total) * 100,
      p_status: p.status ?? "posted",
      p_items: items,
    };
    let rpcResult = await (supabase as any).rpc("record_purchase_with_inventory", workflowPayload);
    let { data: purchaseId, error } = rpcResult;
    if (error && isMissingPurchaseWorkflowRpc(error)) {
      if (p.status === "draft") {
        throw new Error("لا يمكن حفظ المسودة قبل تطبيق تحديث قاعدة البيانات. طبّق Migration الخاصة بفواتير الشراء أولاً.");
      }
      const legacyItems = p.items.map((item) => ({ name: item.name, unitCost: (item.unitCost ?? 0) * 100, quantity: item.quantity }));
      const legacyNotes = [p.supplierInvoiceNumber ? `رقم فاتورة المورد: ${p.supplierInvoiceNumber}` : "", p.notes ?? ""].filter(Boolean).join(" — ") || null;
      const legacy = await (supabase as any).rpc("record_purchase_with_inventory", {
        p_supplier_id: p.supplierId, p_total: (p.total ?? 0) * 100, p_payment_type: p.paymentType,
        p_purchase_date: p.purchaseDate, p_notes: legacyNotes, p_items: legacyItems,
      });
      purchaseId = legacy.data;
      error = legacy.error;
      if (!error) toast.info("تم حفظ الفاتورة بالوضع المتوافق. طبّق Migration فواتير الشراء لتفعيل الكود والتفاصيل الإضافية.");
    }
    if (error) throw error;
    if (p.attachmentPath) {
      const savedPurchaseId = typeof purchaseId === "string" ? purchaseId : null;
      const latest = savedPurchaseId ? { data: { id: savedPurchaseId } } : await supabase.from("purchases").select("id").eq("supplier_id", p.supplierId).eq("purchase_date", p.purchaseDate).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (latest.data?.id) {
        const attached = await supabase.from("purchases").update({ attachment_path: p.attachmentPath }).eq("id", latest.data.id);
        if (attached.error && !isSchemaCacheError(attached.error)) throw attached.error;
        const paths = p.attachmentPath.split("|").map((path) => path.trim()).filter(Boolean);
        if (paths.length) {
          const currentUserId = await uid();
          const { error: attachmentError } = await (supabase as any).from("purchase_attachments").insert(paths.map((storagePath) => ({
            user_id: currentUserId, purchase_id: latest.data.id, storage_path: storagePath,
            original_name: storagePath.split("/").pop() ?? storagePath,
          })));
          // The table is introduced by a later migration; legacy clients may still save
          // through attachment_path until that migration has reached the project.
          if (attachmentError && !isSchemaCacheError(attachmentError)) throw attachmentError;
        }
      }
    }
    if (p.paymentType === "cash" && typeof purchaseId === "string") {
      const { syncPurchaseCashOutflow } = await import("@/lib/cashbox-system");
      const supplier = cache.suppliers.find((item) => item.id === p.supplierId);
      syncPurchaseCashOutflow({ purchaseId, amount: p.total ?? 0, date: p.purchaseDate, supplierName: supplier?.name });
    }
    await fetchAll();
  },
  async getNextPurchaseNumber() {
    const { data, error } = await (supabase as any).rpc("get_next_purchase_number");
    if (error) throw error;
    return Number(data ?? 1);
  },
  async postPurchaseDraft(id: string) {
    const { error } = await (supabase as any).rpc("post_purchase_draft", { p_purchase_id: id });
    if (error) throw error;
    const purchase = cache.purchases.find((item) => item.id === id);
    if (purchase?.paymentType === "cash") {
      const { syncPurchaseCashOutflow } = await import("@/lib/cashbox-system");
      const supplier = cache.suppliers.find((item) => item.id === purchase.supplierId);
      syncPurchaseCashOutflow({ purchaseId: id, amount: purchase.total, date: purchase.purchaseDate, supplierName: supplier?.name });
    }
    await fetchAll();
  },
  async archivePurchase(id: string, reason?: string) {
    const { error } = await (supabase as any).rpc("archive_purchase", { p_purchase_id: id, p_reason: reason || null });
    if (error) throw error;
    await fetchAll();
  },
  async unarchivePurchase(id: string) {
    const { error } = await (supabase as any).rpc("unarchive_purchase", { p_purchase_id: id });
    if (error) throw error;
    await fetchAll();
  },
  async removePurchase(id: string, reason?: string) {
    const purchase = cache.purchases.find((item) => item.id === id);
    const { error } = await (supabase as any).rpc("delete_purchase_with_inventory", { p_purchase_id: id, p_reason: reason || null });
    if (error) {
      const message = String(error.message ?? error);
      if (message.includes("المخزون لا يسمح بحذف الفاتورة")) {
        const { error: archiveError } = await (supabase as any).rpc("archive_purchase", {
          p_purchase_id: id,
          p_reason: reason || "تمت أرشفة الفاتورة لأن جزءًا من مخزونها تم بيعه",
        });
        if (archiveError) throw error;
        await fetchAll();
        return { archived: true };
      }
      throw error;
    }
    if (purchase?.paymentType === "cash") {
      const { removePurchaseCashOutflow } = await import("@/lib/cashbox-system");
      removePurchaseCashOutflow(id);
    }
    await fetchAll();
    return { archived: false };
  },
  async restorePurchase(id: string) {
    const { error } = await (supabase as any).rpc("restore_purchase_from_trash", { p_purchase_id: id });
    if (error) throw error;
    const purchase = cache.purchases.find((item) => item.id === id);
    if (purchase?.paymentType === "cash") {
      const { syncPurchaseCashOutflow } = await import("@/lib/cashbox-system");
      const supplier = cache.suppliers.find((item) => item.id === purchase.supplierId);
      syncPurchaseCashOutflow({ purchaseId: id, amount: purchase.total, date: purchase.purchaseDate, supplierName: supplier?.name });
    }
    await fetchAll();
  },
  async permanentlyDeletePurchase(id: string, pin: string) {
    const { data: purchase } = await supabase.from("purchases").select("attachment_path").eq("id", id).maybeSingle();
    const { data: normalizedAttachments } = await (supabase as any).from("purchase_attachments").select("storage_path").eq("purchase_id", id);
    const { error } = await (supabase as any).rpc("permanently_delete_purchase_with_pin", { p_purchase_id: id, p_pin: pin });
    if (error) throw error;
    const paths = Array.from(new Set([
      ...((normalizedAttachments ?? []) as any[]).map((a) => String(a.storage_path ?? "").trim()),
      ...String((purchase as any)?.attachment_path ?? "").split("|").map((path) => path.trim()),
    ].filter(Boolean)));
    if (paths.length > 0) {
      const { error: storageError } = await supabase.storage.from("purchase-invoices").remove(paths);
      if (storageError) toast.warning("تم حذف الفاتورة، لكن تعذر حذف أحد المرفقات من التخزين.");
    }
    await fetchAll();
  },
  async recordPurchasePayment(id: string, amount: number, paymentMethod = "cash", notes?: string) {
    const { data: paymentId, error } = await (supabase as any).rpc("record_purchase_payment", {
      p_purchase_id: id, p_amount: amount * 100, p_payment_method: paymentMethod, p_notes: notes || null,
    });
    if (error) throw error;
    if (paymentMethod === "cash") {
      const purchase = cache.purchases.find((item) => item.id === id);
      if (purchase) {
        const { syncPurchaseCashOutflow } = await import("@/lib/cashbox-system");
        const supplier = cache.suppliers.find((item) => item.id === purchase.supplierId);
        syncPurchaseCashOutflow({ purchaseId: `${id}:payment:${paymentId}`, amount, date: new Date().toISOString().slice(0, 10), supplierName: supplier?.name });
      }
    }
    await fetchAll();
  },
  async getFinancialReport(start: Date, end: Date) {
    const s = start.toISOString();
    const e = end.toISOString();
    
    const [sales, purchases, expenses, returns, saleItems] = await Promise.all([
      supabase.from("invoices").select("id, total, tax_amount, status").gte("created_at", s).lte("created_at", e),
      supabase.from("purchases").select("total, payment_type").eq("deleted", false).eq("archived", false).gte("purchase_date", s).lte("purchase_date", e),
      supabase.from("expenses").select("amount, category").gte("expense_date", s).lte("expense_date", e),
      supabase.from("return_records").select("total_amount").gte("created_at", s).lte("created_at", e),
      supabase.from("invoice_items").select("invoice_id, cost"),
    ]);
    
    const validSales = (sales.data ?? []).filter((invoice: any) => invoice.status !== "cancelled");
    const totalSales = validSales.reduce((acc: number, curr: any) => acc + (Number(curr.total) || 0), 0);
    const totalTax = validSales.reduce((acc: number, curr: any) => acc + (Number(curr.tax_amount) || 0), 0);
    const totalPurchases = (purchases.data ?? []).reduce((acc: number, curr: any) => acc + (Number(curr.total) || 0), 0);
    const cashPurchases = (purchases.data ?? []).filter((purchase: any) => purchase.payment_type === "cash").reduce((acc: number, curr: any) => acc + (Number(curr.total) || 0), 0);
    const totalExpenses = (expenses.data ?? []).reduce((acc: number, curr: any) => acc + (Number(curr.amount) || 0), 0);
    const totalReturns = (returns.data ?? []).filter((item: any) => item.type === "sale").reduce((acc: number, curr: any) => acc + (Number(curr.total_amount) || 0), 0);
    
    const netSales = totalSales - totalTax - totalReturns;

    const periodInvoiceIds = new Set(validSales.map((invoice: any) => invoice.id));
    const periodSaleItems = (saleItems.data ?? []).filter((item: any) => periodInvoiceIds.has(item.invoice_id));
    const cogs = periodSaleItems.reduce((sum: number, item: any) => sum + (Number(item.cost) || 0), 0);
    
    const grossProfit = netSales - cogs;
    const netProfit = grossProfit - totalExpenses - cashPurchases;
    
    return {
      sales: totalSales,
      purchases: totalPurchases,
      expenses: totalExpenses,
      grossProfit,
      netProfit,
      tax: totalTax,
      returns: totalReturns,
      expenseBreakdown: (expenses.data ?? []),
    };
  },
  async updatePurchase(
    id: string,
    p: {
      supplierId: string; total: number; paymentType: PurchasePaymentType;
      purchaseDate: string; notes: string | null; supplierInvoiceNumber?: string | null;
      dueDate?: string | null; paidAmount?: number; subtotal?: number; discountAmount?: number; taxAmount?: number; shippingAmount?: number;
      items: Array<{ name: string; unitCost: number; quantity: number; unit?: string; batchNumber?: string | null; expiryDate?: string | null }>;
    },
  ) {
    const { error } = await (supabase as any).rpc("update_purchase_with_inventory", {
      p_purchase_id: id, p_supplier_id: p.supplierId, p_total: p.total * 100, p_payment_type: p.paymentType,
      p_purchase_date: p.purchaseDate, p_notes: p.notes,
      p_supplier_invoice_number: p.supplierInvoiceNumber ?? null, p_due_date: p.dueDate ?? null,
      p_paid_amount: (p.paidAmount ?? 0) * 100, p_subtotal: (p.subtotal ?? p.total) * 100,
      p_discount_amount: (p.discountAmount ?? 0) * 100, p_tax_amount: (p.taxAmount ?? 0) * 100, p_shipping_amount: (p.shippingAmount ?? 0) * 100,
      p_items: p.items.map((item) => ({ name: item.name, unitCost: item.unitCost * 100, quantity: item.quantity, unit: item.unit ?? "قطعة", batchNumber: item.batchNumber ?? null, expiryDate: item.expiryDate ?? null })),
    });
    if (error) throw error;
    const { syncPurchaseCashOutflow, removePurchaseCashOutflow } = await import("@/lib/cashbox-system");
    if (p.paymentType === "cash") {
      const supplier = cache.suppliers.find((item) => item.id === p.supplierId);
      syncPurchaseCashOutflow({ purchaseId: id, amount: p.total, date: p.purchaseDate, supplierName: supplier?.name });
    } else {
      removePurchaseCashOutflow(id);
    }
    await fetchAll();
  },


  async upsertStockDeltas(items: Array<{ name: string; quantity: number; unitCost: number; barcode?: string | null }>) {
    const user_id = await uid();
    for (const it of items) {
      const name = it.name.trim();
      if (!name || it.quantity <= 0) continue;
      let existing: { id: string; quantity: number } | null = null;
      if (it.barcode) {
        const { data } = await supabase
          .from("stock_items")
          .select("id,quantity")
          .eq("user_id", user_id)
          .eq("barcode", it.barcode)
          .maybeSingle();
        existing = data;
      }
      if (!existing) {
        const { data } = await supabase
          .from("stock_items")
          .select("id,quantity")
          .eq("user_id", user_id)
          .eq("name", name)
          .maybeSingle();
        existing = data;
      }
      if (existing?.id) {
        const upd: { quantity: number; last_unit_cost: number; barcode?: string } = {
          quantity: Number(existing.quantity) + it.quantity,
          last_unit_cost: (it.unitCost ?? 0) * 100,
        };
        if (it.barcode) upd.barcode = it.barcode;
        await supabase.from("stock_items")
          .update(upd)
          .eq("id", existing.id);
      } else {
        await supabase.from("stock_items").insert({
          user_id, name, quantity: it.quantity, last_unit_cost: (it.unitCost ?? 0) * 100,
          barcode: it.barcode || null,
        });
      }
    }
  },
  async deductStock(items: Array<{ stockId: string; quantity: number }>) {
    const mapped = (items ?? [])
      .filter((it) => it.stockId && it.quantity > 0)
      .map((it) => ({ stock_item_id: it.stockId, quantity: it.quantity }));
    if (mapped.length === 0) return;
    const { error } = await (supabase.rpc as any)("deduct_stock", { p_items: mapped });
    if (error) throw error;
    await fetchAll();
  },
  async recordSupplierPayment(supplierId: string, amount: number) {
    const { error } = await (supabase as any).rpc("record_supplier_payment_fifo", {
      p_supplier_id: supplierId,
      p_amount: (amount ?? 0) * 100,
      p_payment_method: "cash",
      p_notes: null,
    });
    if (error) throw error;
    await fetchAll();
  },
  async updateSupplierPayment(id: string, amount: number) {
    if (!(amount > 0)) throw new Error("أدخل مبلغ صحيح");
    const { error } = await supabase.from("supplier_payments").update({ amount: (amount ?? 0) * 100 }).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async removeSupplierPayment(id: string) {
    const { error } = await supabase.from("supplier_payments").delete().eq("id", id);
    if (error) throw error;
    await fetchAll();
  },

  async updateStockItem(
    id: string,
    patch: Partial<{ name: string; quantity: number; lastUnitCost: number; baseCost: number; transportCost: number; rentCost: number; wastePct: number; effectiveUnitCost: number; salePrice: number; barcode: string | null; size: string | null; itemType: string | null; minStock: number; variants: any[]; imageUrl: string | null; supplierId: string | null; category: string | null; season: string | null }>,
    adjustment?: { delta: number; reason: string; notes?: string },
    options?: { skipRefresh?: boolean },
  ) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.quantity !== undefined) upd.quantity = patch.quantity;
    if (patch.lastUnitCost !== undefined) upd.last_unit_cost = Math.round((patch.lastUnitCost ?? 0) * 100);
    if (patch.baseCost !== undefined) upd.base_cost = Math.round((patch.baseCost ?? 0) * 100);
    if (patch.transportCost !== undefined) upd.transport_cost = Math.round((patch.transportCost ?? 0) * 100);
    if (patch.rentCost !== undefined) upd.rent_cost = Math.round((patch.rentCost ?? 0) * 100);
    if (patch.wastePct !== undefined) upd.waste_pct = patch.wastePct ?? 0;
    if (patch.effectiveUnitCost !== undefined) upd.last_unit_cost = Math.round((patch.effectiveUnitCost ?? 0) * 100);
    if (patch.salePrice !== undefined) upd.sale_price = Math.round((patch.salePrice ?? 0) * 100);
    if (patch.barcode !== undefined) upd.barcode = patch.barcode || null;
    if (patch.size !== undefined) upd.size = patch.size || null;
    if (patch.itemType !== undefined) upd.item_type = patch.itemType || null;
    if (patch.minStock !== undefined) upd.min_stock = patch.minStock;
    if (patch.variants !== undefined) upd.variants = patch.variants;
    if (patch.imageUrl !== undefined) upd.image_url = patch.imageUrl;
    if (patch.supplierId !== undefined) upd.supplier_id = patch.supplierId;
    if (patch.category !== undefined) upd.category = patch.category;
    if (patch.season !== undefined) upd.season = patch.season;
    try {
      const { error } = await supabase.from("stock_items").update(upd).eq("id", id);
      if (error) throw error;
      if (adjustment && adjustment.delta !== 0) {
        const user_id = await uid();
        await supabase.from("stock_adjustments").insert({
          user_id, stock_item_id: id, delta: adjustment.delta,
          reason: adjustment.reason, notes: adjustment.notes ?? null,
        });
      }
      if (!options?.skipRefresh) await fetchAll();
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        const payload: any = { id, ...upd };
        enqueueOffline({ tableName: "stock_items", operation: "update", payload });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async archiveStockItem(id: string) {
    try {
      const { error } = await supabase.from("stock_items").update({ archived: true }).eq("id", id);
      if (error) throw error;
      await fetchAll();
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        enqueueOffline({ tableName: "stock_items", operation: "update", payload: { id, archived: true } });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async restoreStockItem(id: string) {
    try {
      const { error } = await supabase.from("stock_items").update({ archived: false }).eq("id", id);
      if (error) throw error;
      await fetchAll();
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        enqueueOffline({ tableName: "stock_items", operation: "update", payload: { id, archived: false } });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async hardDeleteStockItem(id: string) {
    return this.deleteArchivedStockItemWithPin(id, "101099");
  },
  async deleteArchivedStockItemWithPin(id: string, pin: string) {
    const { error } = await (supabase.rpc as any)("delete_archived_stock_item_with_pin", {
      p_stock_item_id: id,
      p_pin: pin,
    });
    if (error) throw error;
    await fetchAll();
  },
  async removeStockItem(id: string) {
    // Backwards-compatible alias → archive (soft delete).
    return this.archiveStockItem(id);
  },
  async adjustStock(id: string, delta: number, reason: string, notes?: string) {
    if (!delta) throw new Error("أدخل كمية التعديل");
    try {
      const { data, error } = await (supabase.rpc as any)("adjust_stock_atomic", {
        p_stock_item_id: id,
        p_delta: delta,
        p_reason: reason,
        p_notes: notes?.trim() || null,
      });
      if (error) throw error;
      await fetchAll();
      return Number(data ?? 0);
    } catch (err) {
      try {
        const { enqueueOffline } = await import("./offline-queue");
        enqueueOffline({ tableName: "stock_items", operation: "update", payload: { id, quantity_delta: delta } });
      } catch { /* ignore */ }
      throw err;
    }
  },
  async addStockItem(item: {
    productCode?: number; name: string; quantity?: number; lastUnitCost?: number; baseCost?: number; transportCost?: number; rentCost?: number; wastePct?: number; effectiveUnitCost?: number; salePrice?: number; barcode?: string | null;
    size?: string | null; itemType?: string | null; minStock?: number;
    lowStockAlert?: number; season?: string | null; category?: string | null; notes?: string | null;
    variants?: any[]; imageUrl?: string | null; supplierId?: string | null;
  }, options?: { skipRefresh?: boolean }) {
    let user_id: string;
    try {
      user_id = await uid();
    } catch {
      try {
        const { data } = await supabase.auth.getSession();
        user_id = data.session?.user?.id ?? "";
      } catch { user_id = ""; }
      if (!user_id) throw new Error("Not authenticated");
    }
    try {
      const { error } = await supabase.from("stock_items").insert({
        user_id,
        name: item.name,
        quantity: item.quantity ?? 0,
        last_unit_cost: Math.round((item.effectiveUnitCost ?? item.lastUnitCost ?? 0) * 100),
        base_cost: Math.round((item.baseCost ?? item.lastUnitCost ?? 0) * 100),
        transport_cost: Math.round((item.transportCost ?? 0) * 100),
        rent_cost: Math.round((item.rentCost ?? 0) * 100),
        waste_pct: item.wastePct ?? 0,
        sale_price: Math.round((item.salePrice ?? 0) * 100),
        barcode: item.barcode ?? null,
        size: item.size ?? null,
        item_type: item.itemType ?? null,
        min_stock: item.minStock ?? 0,
        season: item.season ?? "summer",
      variants: item.variants ?? [],
      image_url: item.imageUrl ?? null,
      supplier_id: item.supplierId ?? null,
      category: item.category ?? null,
      });
      if (error) throw error;
      // The insert is already committed. A refresh failure must not enqueue
      // the same product a second time or turn a successful save into an error.
      if (!options?.skipRefresh) {
        try {
          await fetchAll();
        } catch {
          // The product is saved; the next refresh will load it.
        }
      }
      return undefined;
    } catch (err) {
      if (!isOfflineMutationError(err)) throw err;
      try {
        const { enqueueOffline } = await import("./offline-queue");
        const queuedId = crypto.randomUUID();
        enqueueOffline({
          tableName: "stock_items",
          operation: "upsert",
          payload: {
            id: queuedId,
            user_id,
            name: item.name,
            quantity: item.quantity ?? 0,
            last_unit_cost: Math.round((item.effectiveUnitCost ?? item.lastUnitCost ?? 0) * 100),
            base_cost: Math.round((item.baseCost ?? item.lastUnitCost ?? 0) * 100),
            transport_cost: Math.round((item.transportCost ?? 0) * 100),
            rent_cost: Math.round((item.rentCost ?? 0) * 100),
            waste_pct: item.wastePct ?? 0,
            sale_price: Math.round((item.salePrice ?? 0) * 100),
            barcode: item.barcode ?? null,
            size: item.size ?? null,
            item_type: item.itemType ?? null,
            min_stock: item.minStock ?? 0,
            season: item.season ?? "summer",
            category: item.category ?? null,
          },
          onConflict: "id",
        });
        return queuedId;
      } catch { /* ignore */ }
      throw err;
    }
  },

  async addWarehouseItem(item: {
    name: string; quantity?: number; unitCost?: number; salePrice?: number;
    season?: WarehouseSeason; category?: string; notes?: string | null;
  }) {
    const user_id = await uid();
    const { data, error } = await supabase.from("warehouse_items").insert({
      user_id,
      name: item.name,
      quantity: item.quantity ?? 0,
      unit_cost: item.unitCost ?? 0,
      sale_price: (item.salePrice ?? 0) * 100,
      season: item.season ?? "all",
      category: item.category ?? "other",
      notes: item.notes ?? null,
    }).select("id").single();
    if (error) throw error;
    await fetchAll();
    return data?.id as string | undefined;
  },
  async updateWarehouseItem(id: string, patch: Partial<{
    name: string; quantity: number; unitCost: number; salePrice: number;
    season: WarehouseSeason; category: string; notes: string | null;
  }>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.quantity !== undefined) upd.quantity = patch.quantity;
    if (patch.unitCost !== undefined) upd.unit_cost = patch.unitCost;
    if (patch.salePrice !== undefined) upd.sale_price = (patch.salePrice ?? 0) * 100;
    if (patch.season !== undefined) upd.season = patch.season;
    if (patch.category !== undefined) upd.category = patch.category;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    const { error } = await supabase.from("warehouse_items").update(upd).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async removeWarehouseItem(id: string) {
    const { error } = await supabase.from("warehouse_items").delete().eq("id", id);
    if (error) throw error;
    await fetchAll();
  },

  async addReturn(r: {
    invoiceId: string | null;
    purchaseId?: string | null;
    type: "sale" | "supplier";
    totalAmount: number;
    reason: string | null;
    notes: string | null;
    items: Array<{ name: string; unitPrice: number; quantity: number }>;
    refundPaymentMethod?: string;
    refundAccountId?: string | null;
    refundReferenceNumber?: string | null;
  }) {
    if (r.type === "sale" && r.invoiceId) {
      const rpcArgs = {
        p_invoice_id: r.invoiceId,
        p_reason: r.reason?.trim() || "مرتجع بيع",
        p_items: r.items.map((item) => ({ name: item.name, unit_price: (item.unitPrice ?? 0) * 100, quantity: item.quantity })),
        p_payment_method: r.refundPaymentMethod ?? "cash",
        p_account_id: r.refundAccountId ?? null,
        p_reference_number: r.refundReferenceNumber ?? null,
        p_return_id: crypto.randomUUID(),
      };
      try {
        const { error } = await (supabase.rpc as any)("create_sale_return_with_refund", rpcArgs);
        if (error) {
          const message = String(error.message ?? error.details ?? error);
          const missingSignature = /could not find the function|function .*create_sale_return_with_refund.*does not exist|p_return_id/i.test(message);
          if (!missingSignature) throw error;

          // Compatibility with production databases that still expose the
          // previous six-argument function signature.
          const { p_return_id: _ignoredReturnId, ...legacyArgs } = rpcArgs;
          const retry = await (supabase.rpc as any)("create_sale_return_with_refund", legacyArgs);
          if (retry.error) throw retry.error;
        }
      } catch (error) {
        if (!isOfflineMutationError(error)) throw error;
        await enqueueFinancialRpc("create_sale_return_with_refund", rpcArgs);
        return;
      }
      await fetchAll();
      return;
    }
    if (r.type === "supplier" && r.purchaseId) {
      const rpcArgs = {
        p_purchase_id: r.purchaseId,
        p_reason: r.reason?.trim() || "مرتجع مورد",
        p_items: r.items.map((item) => ({ name: item.name, unit_cost: (item.unitPrice ?? 0) * 100, quantity: item.quantity })),
        p_return_id: crypto.randomUUID(),
        p_payment_method: r.refundPaymentMethod ?? "none",
        p_account_id: r.refundAccountId ?? null,
        p_reference_number: r.refundReferenceNumber ?? null,
        p_settlement_notes: r.notes ?? null,
      };
      try {
        const { error } = await (supabase.rpc as any)("create_supplier_return", rpcArgs);
        if (error) throw error;
      } catch (error) {
        if (!isOfflineMutationError(error)) throw error;
        await enqueueFinancialRpc("create_supplier_return", rpcArgs);
        return;
      }
      await fetchAll();
      return;
    }
    const user_id = await uid();
    const { data, error } = await supabase.from("return_records").insert({
      user_id,
      invoice_id: r.invoiceId,
      type: r.type,
      total_amount: (r.totalAmount ?? 0) * 100,
      reason: r.reason,
      notes: r.notes,
    }).select("id").single();
    
    if (error) throw error;
    
    const returnId = data?.id;
    if (returnId && r.items.length > 0) {
      const rows = r.items.map((it) => ({
        user_id,
        return_id: returnId,
        name: it.name,
        unit_price: (it.unitPrice ?? 0) * 100,
        quantity: it.quantity,
      }));
      const { error: e2 } = await supabase.from("return_items").insert(rows);
      if (e2) throw e2;
    }
    await fetchAll();
  },
  async removeReturn(id: string) {
    const current = cache.returns.find((item) => item.id === id);
    if (!current) throw new Error("المرتجع غير موجود");
    const rpcName = current.type === "sale"
      ? "delete_sale_return_with_reversal"
      : "void_supplier_return_with_reversal";
    const rpcArgs = { p_return_id: id };
    const { error } = await (supabase.rpc as any)(rpcName, rpcArgs);
    if (error) throw error;
    await fetchAll();
  },
  async addCarrier(c: Omit<ShipmentCarrier, "id" | "createdAt">) {
    const user_id = await uid();
    const { error } = await supabase.from("shipping_carriers").insert({
      user_id, name: c.name, contact_person: c.contactPerson, phone: c.phone,
      email: c.email, base_cost: c.baseCost * 100, active: c.active
    });
    if (error) throw error;
    await fetchAll();
  },
  async updateCarrier(id: string, patch: Partial<ShipmentCarrier>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.contactPerson !== undefined) upd.contact_person = patch.contactPerson;
    if (patch.phone !== undefined) upd.phone = patch.phone;
    if (patch.email !== undefined) upd.email = patch.email;
    if (patch.baseCost !== undefined) upd.base_cost = patch.baseCost * 100;
    if (patch.active !== undefined) upd.active = patch.active;
    const { error } = await supabase.from("shipping_carriers").update(upd).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async addZone(z: Omit<ShippingZone, "id" | "createdAt">) {
    const user_id = await uid();
    const { error } = await supabase.from("shipping_zones").insert({
      user_id, name: z.name, carrier_id: z.carrierId,
      delivery_cost: z.deliveryCost * 100, estimated_days: z.estimatedDays,
    });
    if (error) throw error;
    await fetchAll();
  },
  async updateZone(id: string, patch: Partial<ShippingZone>) {
    const upd: any = {};
    if (patch.name !== undefined) upd.name = patch.name;
    if (patch.carrierId !== undefined) upd.carrier_id = patch.carrierId;
    if (patch.deliveryCost !== undefined) upd.delivery_cost = patch.deliveryCost * 100;
    if (patch.estimatedDays !== undefined) upd.estimated_days = patch.estimatedDays;
    const { error } = await supabase.from("shipping_zones").update(upd).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async removeZone(id: string) {
    const { error } = await supabase.from("shipping_zones").delete().eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async addShipment(s: Omit<Shipment, "id" | "createdAt">) {
    if (s.status !== "pending") throw new Error("الشحنة الجديدة يجب أن تبدأ بحالة قيد الانتظار");
    const { data, error } = await (supabase as any).rpc("create_invoice_shipment", {
      p_invoice_id: s.invoiceId,
      p_carrier_id: s.carrierId,
      p_zone_id: s.zoneId,
      p_tracking_number: s.trackingNumber,
    });
    if (error) throw error;
    const created = Array.isArray(data) ? data[0] : data;
    const moneyPatch: any = {};
    if (s.shippingCost) moneyPatch.shipping_cost = s.shippingCost * 100;
    if (s.codAmount) moneyPatch.cod_amount = s.codAmount * 100;
    if (s.weightKg) moneyPatch.weight_kg = s.weightKg;
    if (s.pieces) moneyPatch.pieces = s.pieces;
    if (s.expectedDeliveryDate) moneyPatch.expected_delivery_date = s.expectedDeliveryDate;
    if (created?.id && Object.keys(moneyPatch).length) {
      await supabase.from("shipments").update(moneyPatch).eq("id", created.id);
    }
    await fetchAll();
  },
  async updateShipment(id: string, patch: Partial<Shipment>) {
    if (patch.status !== undefined) {
      await this.updateShipmentStatus(id, patch.status);
      delete patch.status;
    }
    const upd: any = {};
    if (patch.carrierId !== undefined) upd.carrier_id = patch.carrierId;
    if (patch.zoneId !== undefined) upd.zone_id = patch.zoneId;
    if (patch.trackingNumber !== undefined) upd.tracking_number = patch.trackingNumber;
    if (patch.recipientName !== undefined) upd.recipient_name = patch.recipientName;
    if (patch.recipientPhone !== undefined) upd.recipient_phone = patch.recipientPhone;
    if (patch.deliveryAddress !== undefined) upd.delivery_address = patch.deliveryAddress;
    if (patch.shippingCost !== undefined) upd.shipping_cost = patch.shippingCost * 100;
    if (patch.codAmount !== undefined) upd.cod_amount = patch.codAmount * 100;
    if (patch.weightKg !== undefined) upd.weight_kg = patch.weightKg;
    if (patch.pieces !== undefined) upd.pieces = patch.pieces;
    if (patch.expectedDeliveryDate !== undefined) upd.expected_delivery_date = patch.expectedDeliveryDate;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    if (Object.keys(upd).length === 0) return;
    const { error } = await supabase.from("shipments").update(upd).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async updateShipmentStatus(id: string, status: ShipmentStatus, reason?: string) {
    const { error } = await supabase.from("shipments").update({ status, notes: reason?.trim() || null }).eq("id", id);
    if (error) throw error;
    await fetchAll();
  },
  async bulkShipmentStatus(ids: string[], status: ShipmentStatus, reason?: string) {
    let ok = 0; const errors: string[] = [];
    for (const id of ids) {
      const { error } = await supabase.from("shipments").update({ status, notes: reason?.trim() || null }).eq("id", id);
      if (error) errors.push(error.message); else ok += 1;
    }
    await fetchAll();
    return { ok, errors };
  },
  async bulkAssignCarrier(ids: string[], carrierId: string) {
    const { error } = await supabase.from("shipments").update({ carrier_id: carrierId }).in("id", ids);
    if (error) throw error;
    await fetchAll();
  },
  async settleCarrierCollections(carrierId: string) {
    const { data, error } = await supabase.rpc("settle_carrier_collections", { p_carrier_id: carrierId });
    if (error) throw error;
    await fetchAll();
    return Number(data ?? 0);
  },
};

// ─── React hook ───────────────────────────────────────────────────────────────

export function useDB(): DBState {
  const [, setTick] = useState(0);
  const refresh = useCallback(async () => { await fetchAll(); }, []);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    if (!loaded) {
      // Hydrate from IndexedDB first (fast, offline-ready), then fetch fresh data
      hydrateFromIDB().then(() => {
        if (!loaded) fetchAll();
      }).catch(() => {
        if (!loaded) fetchAll();
      });
    }
    return () => { listeners.delete(l); };
  }, []);
  return { 
    ...cache, 
    loading, 
    refresh,
    fetchErrors: lastFetchErrors,
    carriers: cache.carriers,
    zones: cache.zones,
    shipments: cache.shipments,

    addBranch: db.addBranch,
    updateBranch: db.updateBranch,
    removeBranch: db.removeBranch,
    addPaymentVoucher: db.addPaymentVoucher,
    removePaymentVoucher: db.removePaymentVoucher,
    addPurchase: db.addPurchase,
    removePurchase: db.removePurchase,
    getFinancialReport: db.getFinancialReport,
    addCarrier: db.addCarrier,
    updateCarrier: db.updateCarrier,
    addZone: db.addZone,
    updateZone: db.updateZone,
    removeZone: db.removeZone,
    addShipment: db.addShipment,
    updateShipment: db.updateShipment,
    updateShipmentStatus: db.updateShipmentStatus,
    settleCarrierCollections: db.settleCarrierCollections,
    applyCustomerBalanceAdjustment: db.applyCustomerBalanceAdjustment,
    voidCustomerBalanceAdjustment: db.voidCustomerBalanceAdjustment,
    listCustomerBalanceAdjustments: db.listCustomerBalanceAdjustments,
  };
}
