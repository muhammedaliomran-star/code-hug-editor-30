/**
 * Generic offline write queue.
 * When a Supabase write fails after retries, enqueue it to localStorage.
 * On next successful `online` event or app mount, re-sync queued items.
 */

import { supabase } from "@/integrations/supabase/client";
import { safeGetItem, safeSetItem } from "@/lib/safe-storage";

export interface OfflineQueueItem {
  id: string;
  tableName: string;
  operation: "upsert" | "delete" | "update" | "rpc";
  payload: unknown;
  createdAt: string;
  retries: number;
  lastError?: string;
  /** Conflict target for upsert (e.g. "user_id,category"). */
  onConflict?: string;
}

const STORAGE_KEY = "segilly_offline_write_queue_v1";
const MAX_RETRIES = 5;
const MAX_ITEMS = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function newUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Browser fallback for older WebViews. Supabase still receives a valid UUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function normalizeLegacyUuid(item: OfflineQueueItem): OfflineQueueItem {
  const isRpc = item.operation === "rpc" && item.tableName === "__rpc__";
  const payload = (item.payload ?? {}) as Record<string, any>;

  // These rows have UUID primary keys. Older offline code used `off-...`,
  // which can never be inserted into Supabase UUID columns.
  const needsRowUuid = item.operation === "upsert"
    && (item.tableName === "expenses" || item.tableName === "stock_items")
    && payload.id !== undefined
    && !isUuid(payload.id);
  const needsPaymentUuid = isRpc
    && payload.name === "record_invoice_payment"
    && payload.args?.p_payment_id !== undefined
    && !isUuid(payload.args.p_payment_id);

  if (!needsRowUuid && !needsPaymentUuid) return item;

  const nextPayload = { ...payload };
  if (needsRowUuid) nextPayload.id = newUuid();
  if (needsPaymentUuid) {
    nextPayload.args = { ...payload.args, p_payment_id: newUuid() };
  }
  return {
    ...item,
    payload: nextPayload,
    // A migrated ID must be retried even if the old item reached MAX_RETRIES.
    retries: 0,
    lastError: undefined,
  };
}

/** Convert Supabase/PostgREST errors into a useful, user-visible message. */
export function formatOfflineError(error: unknown): string {
  if (error instanceof Error && error.message) return formatOfflineError(error.message);
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const message = value.message ?? value.error_description ?? value.details ?? value.hint ?? value.code;
    if (message) return formatOfflineError(message);
    try { return JSON.stringify(error); } catch { return "خطأ غير معروف أثناء المزامنة"; }
  }
  return String(error ?? "خطأ غير معروف أثناء المزامنة");
}

/**
 * Tables whose rows have no `id` column, so a plain upsert would insert and
 * violate a unique constraint instead of updating. Kept in sync with the
 * `onConflict` options used by the push functions in *-sync.ts.
 * (Older queued items were written before `onConflict` was stored on the
 * item, so the fallback keeps them replayable.)
 */
const CONFLICT_TARGETS: Record<string, string> = {
  category_budgets: "user_id,category",
  expense_settings: "user_id",
  loyalty_config: "user_id",
  daily_notes: "user_id,date_from,date_to",
};

const ALLOWED_OFFLINE_RPCS = new Set([
  "create_sale_with_workflow_v3",
  "record_invoice_payment",
  "update_invoice_payment",
  "void_invoice_payment",
  "create_payment_voucher",
  "update_payment_voucher",
  "void_payment_voucher",
  "void_payment_voucher_with_payment",
  "restore_payment_voucher",
  "create_manual_treasury_transaction",
  "delete_manual_treasury_transaction",
  "create_treasury_transfer",
  "delete_treasury_transfer",
  "create_sale_return_with_refund",
  "create_supplier_return",
  "update_sale_invoice_workflow",
  "create_sales_draft",
  "cancel_sales_draft",
  "convert_sales_draft",
  "apply_customer_balance_adjustment",
  "void_customer_balance_adjustment",
]);


function readQueue(): OfflineQueueItem[] {
  try {
    const raw = safeGetItem(STORAGE_KEY);
    const items = raw ? JSON.parse(raw) as OfflineQueueItem[] : [];
    // Older product writes supplied product_code from the UI. Remove it so
    // Supabase can assign the next value from the database sequence safely.
    const normalizedItems = items.map((item) => {
      if (item.lastError === "[object Object]") {
        return normalizeLegacyUuid({ ...item, lastError: "رسالة الخطأ القديمة غير قابلة للعرض — اضغط إعادة المحاولة لمعرفة السبب الحقيقي" });
      }
      const normalized = normalizeLegacyUuid(item);
      if (normalized !== item) return normalized;
      if (item.tableName !== "stock_items" || item.operation !== "upsert") return item;
      const payload = { ...((item.payload ?? {}) as Record<string, unknown>) };
      if (!("product_code" in payload)) return item;
      delete payload.product_code;
      return { ...item, payload, retries: 0, lastError: undefined };
    });
    // Persist migrations immediately so a failed retry keeps the same UUID
    // instead of generating a new one on every render or retry click.
    if (JSON.stringify(normalizedItems) !== raw) writeQueue(normalizedItems);
    return normalizedItems;
  } catch {
    return [];
  }
}

function writeQueue(items: OfflineQueueItem[]): void {
  safeSetItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
}

/**
 * Add a failed operation to the offline queue.
 */
export function enqueueOffline(item: Omit<OfflineQueueItem, "id" | "createdAt" | "retries">): void {
  const queue = readQueue();
  queue.unshift({
    ...item,
    id: `oq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    retries: 0,
  });
  writeQueue(queue);
}

/**
 * Get all queued items (for display / debugging).
 */
export function getOfflineQueue(): OfflineQueueItem[] {
  return readQueue();
}

/**
 * Get count of queued items.
 */
export function getOfflineQueueCount(): number {
  return readQueue().length;
}

/**
 * Remove a successfully synced item from the queue.
 */
export function dequeueOffline(id: string): void {
  writeQueue(readQueue().filter((item) => item.id !== id));
}

export async function retryOfflineQueueItem(id: string): Promise<void> {
  const item = readQueue().find((entry) => entry.id === id);
  if (!item) throw new Error("العملية غير موجودة في الطابور");
  try {
    await applyQueuedItem(item);
    dequeueOffline(id);
  } catch (error) {
    writeQueue(readQueue().map((entry) => entry.id === id
      ? { ...entry, retries: entry.retries + 1, lastError: formatOfflineError(error) }
      : entry));
    throw error;
  }
}

/**
 * Retry all queued items using a provided sync function.
 * @param syncFn - async function that receives (item) and throws on failure
 * @returns number of successfully synced items
 */
export async function syncOfflineQueue(
  syncFn: (item: OfflineQueueItem) => Promise<void>,
): Promise<number> {
  const queue = readQueue().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (queue.length === 0) return 0;

  let synced = 0;
  const remaining: OfflineQueueItem[] = [];

  for (const item of queue) {
    if (item.retries >= MAX_RETRIES) {
      remaining.push(item);
      continue;
    }
    try {
      await syncFn(item);
      synced++;
    } catch (error) {
      remaining.push({
        ...item,
        retries: item.retries + 1,
        lastError: formatOfflineError(error),
      });
    }
  }

  writeQueue(remaining);
  return synced;
}

/**
 * Clear the entire queue (e.g. after user signs out).
 */
export function clearOfflineQueue(): void {
  writeQueue([]);
}

// ─── Default executor ─────────────────────────────────────────────────────────

const table = (name: string) => (supabase.from as any)(name);

/**
 * Replay a single queued write against Supabase.
 * Throws on failure so `syncOfflineQueue` can bump its retry counter.
 */
export async function applyQueuedItem(item: OfflineQueueItem): Promise<void> {
  if (!item.tableName) throw new Error("queue item without table name");

  // Migrate legacy treasury queue entries written before treasury RPC-only
  // writes were enabled. They must never be replayed as direct table writes.
  if (item.tableName === "treasury_transactions") {
    const row = (item.payload ?? {}) as Record<string, any>;
    if (item.operation === "upsert") {
      if (row.type === "transfer") {
        const { error } = await (supabase.rpc as any)("create_treasury_transfer", {
          p_transfer_id: row.id,
          p_from_account_id: row.from_account_id,
          p_to_account_id: row.to_account_id,
          p_amount: row.amount,
          p_fee: row.fee ?? 0,
          p_reference_number: row.reference_number ?? null,
          p_description: row.description ?? null,
          p_created_at: row.created_at ?? new Date().toISOString(),
        });
        if (error) throw error;
        return;
      }
      const { error } = await (supabase.rpc as any)("create_manual_treasury_transaction", {
        p_transaction_id: row.id,
        p_account_id: row.from_account_id || row.to_account_id || "acc-cash-main",
        p_type: row.type === "manual_out" ? "out" : "in",
        p_amount: row.amount,
        p_category: row.category ?? "عام",
        p_description: row.description ?? null,
        p_reference_number: row.reference_number ?? null,
        p_created_at: row.created_at ?? new Date().toISOString(),
      });
      if (error) throw error;
      return;
    }
    if (item.operation === "delete") {
      const { error } = await (supabase.rpc as any)("delete_treasury_transaction", {
        p_transaction_id: row.id,
      });
      if (error) throw error;
      return;
    }
    throw new Error("Unsupported legacy treasury queue operation");
  }

  if (item.operation === "rpc") {
    const normalizedItem = normalizeLegacyUuid(item);
    const payload = (normalizedItem.payload ?? {}) as { name?: string; args?: Record<string, unknown> };
    if (!payload.name || !ALLOWED_OFFLINE_RPCS.has(payload.name)) {
      throw new Error("RPC is not allowed in offline queue");
    }
    const { error } = await (supabase.rpc as any)(payload.name, payload.args ?? {});
    if (error) throw error;
    return;
  }

  if (item.operation === "upsert") {
    const options = item.onConflict ?? CONFLICT_TARGETS[item.tableName];
    const { error } = await table(item.tableName).upsert(
      item.payload as never,
      options ? { onConflict: options } : undefined,
    );
    if (error) throw error;
    return;
  }

  if (item.operation === "update") {
    const payload = (item.payload ?? {}) as Record<string, unknown>;
    const id = payload.id;
    if (id === undefined) throw new Error("queue update item without id");
    const { id: _id, ...rest } = payload;
    const { error } = await table(item.tableName).update(rest as never).eq("id", id as never);
    if (error) throw error;
    return;
  }

  const filters = (item.payload ?? {}) as Record<string, unknown>;
  const keys = Object.keys(filters);
  if (keys.length === 0) {
    // Refuse to run an unfiltered DELETE — that would wipe the table.
    throw new Error(`refusing unfiltered delete on ${item.tableName}`);
  }

  let query = table(item.tableName).delete();
  for (const key of keys) query = query.eq(key, filters[key] as never);
  const { error } = await query;
  if (error) throw error;
}

/**
 * Flush the offline write queue to Supabase.
 *
 * This is the missing piece that made the queue a one-way street: writes
 * were enqueued by all *-sync.ts modules and never replayed, so failed
 * writes silently disappeared (and were eventually dropped at 200 items).
 *
 * Concurrent callers share one in-flight run: two listeners (this hook and
 * useNetworkStatus) can both fire on the same `online` event, and two
 * overlapping drains would both read the queue and overwrite each other's
 * result, losing or duplicating items.
 *
 * @returns number of items successfully written
 */
let inFlightDrain: Promise<number> | null = null;

export function drainOfflineQueue(): Promise<number> {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return Promise.resolve(0);
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.resolve(0);
  }
  if (inFlightDrain) return inFlightDrain;

  inFlightDrain = syncOfflineQueue(applyQueuedItem).finally(() => {
    inFlightDrain = null;
  });
  return inFlightDrain;
}
