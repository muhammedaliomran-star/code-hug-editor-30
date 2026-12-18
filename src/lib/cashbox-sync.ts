/**
 * مزامنة منظومة الخزينة (Cashbox) مع قاعدة البيانات السحابية.
 * الاستراتيجية: التخزين المحلي يظل الكاش السريع للواجهة،
 * وكل عملية كتابة تُدفع للسحابة، وعند فتح الصفحة تُسحب البيانات من السحابة وتحل محل الكاش.
 */

import { supabase } from "@/integrations/supabase/client";
import { withRetry } from "@/lib/retry";
import { enqueueOffline } from "@/lib/offline-queue";
import type {
  TreasuryAccount,
  InternalTransfer,
  ManualCashTransaction,
  CashDenominationAudit,
} from "@/lib/cashbox-system";

const table = (name: string) => (supabase.from as any)(name);

async function rpcOrThrow(name: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
}

async function uid(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

/* ==================== Mappers ==================== */

const accountToRow = (a: TreasuryAccount, user_id: string) => ({
  user_id,
  ...(a.id.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i) ? { id: a.id } : {}),
  local_key: a.id,
  name: a.name,
  type: a.type,
  initial_balance: a.initialBalance ?? 0,
  active: a.active !== false,
  account_number: a.accountNumber ?? null,
  bank_name: a.bankName ?? null,
  color: a.color ?? "emerald",
});

const rowToAccount = (r: any): TreasuryAccount => ({
  id: r.local_key || r.id,
  name: r.name,
  type: r.type,
  initialBalance: Number(r.initial_balance ?? r.balance ?? 0),
  accountNumber: r.account_number ?? undefined,
  bankName: r.bank_name ?? undefined,
  color: r.color ?? undefined,
  active: r.active !== false && r.is_active !== false,
  createdAt: r.created_at,
});

const manualToRow = (t: ManualCashTransaction, user_id: string) => ({
  id: t.id,
  user_id,
  from_account_id: t.type === "out" ? t.accountId : null,
  to_account_id: t.type === "in" ? t.accountId : null,
  type: t.type === "in" ? "manual_in" : "manual_out",
  amount: t.amount ?? 0,
  category: t.category || "عام",
  description: t.title,
  reference_number: t.referenceNumber ?? null,
  created_at: t.createdAt || new Date().toISOString(),
});

const rowToManual = (r: any): ManualCashTransaction => ({
  id: r.id,
  accountId: r.from_account_id || r.to_account_id || "acc-cash-main",
  type: r.type === "manual_in" ? "in" : "out",
  category: r.category || "عام",
  amount: Number(r.amount || 0),
  date: r.created_at,
  title: r.description || "",
  notes: r.notes ?? undefined,
  referenceNumber: r.reference_number ?? undefined,
  performedBy: "",
  createdAt: r.created_at,
});

// هذه الحركات لها مصدر أساسي آخر داخل التطبيق (payments / vouchers / purchases)
// ولا يجب تحويلها إلى حركة يدوية، وإلا ستظهر مرتين في كشف الخزينة.
const isSystemTreasuryTransaction = (referenceNumber?: string | null) =>
  /^(invoice-payment|payment-voucher|purchase|purchase-return|invoice-refund|sales-draft|supplier-payment):/.test(
    String(referenceNumber || ""),
  );

const transferToRow = (t: InternalTransfer, user_id: string) => ({
  id: t.id,
  user_id,
  from_account_id: t.fromAccountId,
  to_account_id: t.toAccountId,
  type: "transfer",
  amount: t.amount ?? 0,
  fee: t.fee ?? 0,
  reference_number: t.referenceNumber ?? null,
  description: `تحويل ${t.transferNumber}`,
  created_at: t.createdAt || new Date().toISOString(),
});

const rowToTransfer = (r: any): InternalTransfer => ({
  id: r.id,
  transferNumber: r.description?.match(/#TR-\d+/)?.[0] || `#TR-${r.id.slice(0, 4)}`,
  fromAccountId: r.from_account_id || "",
  toAccountId: r.to_account_id || "",
  amount: Number(r.amount || 0),
  fee: Number(r.fee || 0),
  feeRecordedAsExpense: false,
  date: r.created_at,
  referenceNumber: r.reference_number ?? undefined,
  notes: r.description ?? undefined,
  performedBy: "",
  createdAt: r.created_at,
});

const auditToRow = (a: CashDenominationAudit, user_id: string) => ({
  id: a.id,
  user_id,
  account_id: a.accountId,
  denominations: a.denominations,
  total_counted: a.totalActualCash ?? 0,
  expected_balance: a.systemExpectedCash ?? 0,
  variance: a.variance ?? 0,
  notes: a.notes ?? null,
  created_at: a.countedAt || new Date().toISOString(),
});

const rowToAudit = (r: any): CashDenominationAudit => ({
  id: r.id,
  auditNumber: `#AUDIT-${r.id.slice(0, 4)}`,
  accountId: r.account_id || "acc-cash-main",
  countedAt: r.created_at,
  countedBy: "",
  denominations: r.denominations || { d200: 0, d100: 0, d50: 0, d20: 0, d10: 0, d5: 0, coins: 0 },
  totalActualCash: Number(r.total_counted || 0),
  systemExpectedCash: Number(r.expected_balance || 0),
  variance: Number(r.variance || 0),
  varianceReason: undefined,
  notes: r.notes ?? undefined,
  status: Number(r.variance || 0) === 0 ? "settled" : "flagged",
});

/* ==================== Push (كتابة للسحابة) ==================== */

export async function pushAccount(acc: TreasuryAccount): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  try {
    await withRetry(() => table("treasury_accounts").upsert(accountToRow(acc, user_id), { onConflict: "user_id,local_key" }));
  } catch {
    enqueueOffline({ tableName: "treasury_accounts", operation: "upsert", payload: accountToRow(acc, user_id) });
  }
}

export async function removeAccount(id: string): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  try {
    await withRetry(() => table("treasury_accounts").delete().eq("user_id", user_id).or(`id.eq.${id},local_key.eq.${id}`));
  } catch {
    enqueueOffline({ tableName: "treasury_accounts", operation: "delete", payload: { user_id, local_key: id } });
  }
}

export async function pushManualTransaction(tx: ManualCashTransaction): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  const args = {
    p_transaction_id: tx.id,
    p_account_id: tx.accountId,
    p_type: tx.type,
    p_amount: tx.amount ?? 0,
    p_category: tx.category || "عام",
    p_description: tx.title,
    p_reference_number: tx.referenceNumber ?? null,
    p_created_at: tx.createdAt || new Date().toISOString(),
  };
  try {
    await withRetry(() => rpcOrThrow("create_manual_treasury_transaction", args));
  } catch {
    enqueueOffline({ tableName: "__rpc__", operation: "rpc", payload: { name: "create_manual_treasury_transaction", args } });
  }
}

export async function removeManualTransaction(id: string): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  try {
    await withRetry(() => rpcOrThrow("delete_manual_treasury_transaction", { p_transaction_id: id }));
  } catch {
    enqueueOffline({ tableName: "__rpc__", operation: "rpc", payload: { name: "delete_manual_treasury_transaction", args: { p_transaction_id: id } } });
  }
}

export async function pushTransfer(tr: InternalTransfer): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  const args = {
    p_transfer_id: tr.id,
    p_from_account_id: tr.fromAccountId,
    p_to_account_id: tr.toAccountId,
    p_amount: tr.amount ?? 0,
    p_fee: tr.fee ?? 0,
    p_reference_number: tr.referenceNumber ?? null,
    p_description: `تحويل ${tr.transferNumber}`,
    p_created_at: tr.createdAt || new Date().toISOString(),
  };
  try {
    await withRetry(() => rpcOrThrow("create_treasury_transfer", args));
  } catch {
    enqueueOffline({ tableName: "__rpc__", operation: "rpc", payload: { name: "create_treasury_transfer", args } });
  }
}

export async function removeTransfer(id: string): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  try {
    await withRetry(() => rpcOrThrow("delete_treasury_transfer", { p_transfer_id: id }));
  } catch {
    enqueueOffline({ tableName: "__rpc__", operation: "rpc", payload: { name: "delete_treasury_transfer", args: { p_transfer_id: id } } });
  }
}

export async function pushAudit(audit: CashDenominationAudit): Promise<void> {
  const user_id = await uid();
  if (!user_id) return;
  try {
    await withRetry(() => table("treasury_denomination_audits").upsert(auditToRow(audit, user_id)));
  } catch {
    enqueueOffline({ tableName: "treasury_denomination_audits", operation: "upsert", payload: auditToRow(audit, user_id) });
  }
}

/* ==================== Pull (سحب من السحابة) ==================== */

export async function pullCashboxFromCloud(): Promise<boolean> {
  const user_id = await uid();
  if (!user_id) return false;

  // Never overwrite local treasury state while writes are still queued offline:
  // the queued rows are newer than anything already on the server. They will be
  // pushed by `drainOfflineQueue`, and the next pull will pick them up.
  const { getOfflineQueue } = await import("@/lib/offline-queue");
  const pendingTreasury = getOfflineQueue().some((q) => q.tableName.startsWith("treasury_"));
  if (pendingTreasury) return false;

  const [accounts, transactions, audits] = await Promise.all([
    table("treasury_accounts").select("*").eq("user_id", user_id).order("created_at", { ascending: true }),
    table("treasury_transactions").select("*").eq("user_id", user_id).order("created_at", { ascending: false }),
    table("treasury_denomination_audits").select("*").eq("user_id", user_id).order("created_at", { ascending: false }),
  ]);

  const mod = await import("@/lib/cashbox-system");

  if (!accounts.error && Array.isArray(accounts.data)) {
    if (accounts.data.length > 0) {
      mod.saveTreasuryAccounts(accounts.data.map(rowToAccount));
    } else {
      const local = mod.getTreasuryAccounts();
      await table("treasury_accounts").upsert(
        local.map((a) => accountToRow(a, user_id))
      );
    }
  }

  if (!transactions.error && Array.isArray(transactions.data)) {
    const transfers = transactions.data.filter((r: any) => r.type === "transfer").map(rowToTransfer);
    const manualTxs = transactions.data
      .filter((r: any) =>
        (r.type === "manual_in" || r.type === "manual_out") &&
        !isSystemTreasuryTransaction(r.reference_number),
      )
      .map(rowToManual);
    mod.saveInternalTransfers(transfers);
    mod.saveManualTransactions(manualTxs);
  }

  if (!audits.error && Array.isArray(audits.data)) {
    mod.saveDenominationAudits(audits.data.map(rowToAudit));
  }

  return true;
}
