import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { type StaffRole } from "@/lib/staff";

export type AuditActionType =
  | "INVOICE_CREATE"
  | "INVOICE_UPDATE"
  | "INVOICE_DELETE"
  | "PAYMENT_COLLECT"
  | "PAYMENT_DELETE"
  | "CUSTOMER_CREATE"
  | "CUSTOMER_UPDATE"
  | "CUSTOMER_DELETE"
  | "CUSTOMER_ARCHIVE"
  | "CUSTOMER_DELETE_PERMANENT"
  | "CUSTOMER_DEBT_DISCOUNT"
  | "CUSTOMER_DEBT_WRITE_OFF"
  | "CUSTOMER_DEBT_DISCOUNT_VOID"
  | "STOCK_CREATE"
  | "STOCK_UPDATE"
  | "STOCK_DELETE"
  | "STOCK_DELTA"
  | "EXPENSE_CREATE"
  | "RETURN_CREATE"
  | "DISCOUNT_APPLIED"
  | "LOYALTY_REDEEM"
  | "SHIFT_OPEN"
  | "SHIFT_CLOSE"
  | "SETTINGS_UPDATE"
  | "PRICE_OVERRIDE"
  | "BACKUP_EXPORT"
  | "BACKUP_RESTORE"
  | "DATA_WIPE"
  | "DATA_RESET"
  | "RECONCILIATION_FIX";

export type AuditModule =
  | "invoices"
  | "payments"
  | "customers"
  | "inventory"
  | "expenses"
  | "returns"
  | "discounts"
  | "staff"
  | "settings";

export type AuditSeverity = "info" | "warning" | "danger" | "critical";

export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO string
  action: AuditActionType;
  module: AuditModule;
  severity: AuditSeverity;
  staffId?: string;
  staffName: string;
  staffRole: StaffRole | "system";
  branchName?: string;
  entityId?: string;
  entityName?: string;
  title: string;
  details?: string;
  oldValue?: string | number | null;
  newValue?: string | number | null;
  ipAddress?: string;
  operationId?: string;
  source?: "application" | "offline" | "database";
  syncStatus?: "pending" | "synced" | "failed";
}

export interface AuditTrailFilters {
  search?: string;
  module?: string;
  severity?: string;
  staff?: string;
  date?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditTrailPage {
  logs: AuditLogEntry[];
  totalCount: number;
  hasMore: boolean;
}

function createUuid(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

async function getUserIdAsync(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

export async function getActiveStaffSnapshot(): Promise<{ staffId: string; staffName: string; staffRole: StaffRole; branchName: string }> {
  try {
    const userId = await getUserIdAsync();
    if (userId) {
      const { data } = await (supabase as any)
        .from("staff_members")
        .select("id,name,role,branch_name")
        .eq("user_id", userId)
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (data) {
        return {
          staffId: data.id,
          staffName: data.name,
          staffRole: data.role || "admin",
          branchName: data.branch_name || "الفرع الرئيسي",
        };
      }
    }
  } catch (e) {
    // ignore
  }
  return { staffId: "system", staffName: "المستخدم المصادق عليه", staffRole: "admin", branchName: "الفرع الرئيسي" };
}

/**
 * Global helper to record any system or user activity
 * Saves to Supabase database with localStorage fallback for offline
 */
export async function recordAuditLog(entry: Partial<AuditLogEntry> & { action: AuditActionType; module: AuditModule; title: string }) {
  const userId = await getUserIdAsync();
  const staff = await getActiveStaffSnapshot();

  if (!userId) {
    console.warn("Audit log skipped: no authenticated user");
    return null;
  }

  const newLog: AuditLogEntry = {
    id: createUuid(),
    timestamp: new Date().toISOString(),
    severity: entry.severity || "info",
    staffId: entry.staffId || staff.staffId,
    staffName: entry.staffName || staff.staffName,
    staffRole: entry.staffRole || staff.staffRole,
    branchName: entry.branchName || staff.branchName,
    operationId: entry.operationId || createUuid(),
    source: "application",
    syncStatus: "synced",
    ...entry,
  };

  try {
    const { error } = await (supabase as any).from("audit_logs").insert({
      id: newLog.id,
      user_id: userId,
      action: newLog.action,
      module: newLog.module,
      severity: newLog.severity,
      staff_id: newLog.staffId || null,
      staff_name: newLog.staffName,
      staff_role: newLog.staffRole,
      branch_name: newLog.branchName || null,
      entity_id: newLog.entityId || null,
      entity_name: newLog.entityName || null,
      title: newLog.title,
      details: newLog.details || null,
      old_value: newLog.oldValue != null ? String(newLog.oldValue) : null,
      new_value: newLog.newValue != null ? String(newLog.newValue) : null,
      ip_address: newLog.ipAddress || null,
      operation_id: newLog.operationId || null,
      source: newLog.source || "application",
      sync_status: "synced",
      created_at: newLog.timestamp,
    });

    if (error) {
      console.error("Failed to save audit log to Supabase:", error);
      // Fallback to localStorage for offline
      newLog.source = "offline";
      newLog.syncStatus = "pending";
      saveToLocalStorageFallback(newLog);
    }

    window.dispatchEvent(new Event("segilly_audit_updated"));
    return newLog;
  } catch (e) {
    console.error("Audit log error:", e);
    newLog.source = "offline";
    newLog.syncStatus = "pending";
    saveToLocalStorageFallback(newLog);
    return newLog;
  }
}

function saveToLocalStorageFallback(log: AuditLogEntry) {
  if (typeof window === "undefined") return;
  try {
    const key = "segilly_audit_offline_queue_v1";
    const raw = localStorage.getItem(key);
    const queue: AuditLogEntry[] = raw ? JSON.parse(raw) : [];
    queue.push(log);
    localStorage.setItem(key, JSON.stringify(queue.slice(-200)));
  } catch {
    // silent
  }
}

/**
 * Re-sync offline audit queue back to Supabase when online
 */
export async function syncOfflineAuditQueue(): Promise<number> {
  if (typeof window === "undefined") return 0;
  const key = "segilly_audit_offline_queue_v1";
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return 0;
    const queue: AuditLogEntry[] = JSON.parse(raw);
    if (queue.length === 0) return 0;

    const userId = await getUserIdAsync();
    if (!userId) return 0;

    let synced = 0;
    const failed: AuditLogEntry[] = [];

    for (const log of queue) {
      try {
        const { error } = await (supabase as any).from("audit_logs").upsert({
          id: log.id,
          user_id: userId,
          action: log.action,
          module: log.module,
          severity: log.severity,
          staff_id: log.staffId || null,
          staff_name: log.staffName,
          staff_role: log.staffRole,
          branch_name: log.branchName || null,
          entity_id: log.entityId || null,
          entity_name: log.entityName || null,
          title: log.title,
          details: log.details || null,
          old_value: log.oldValue != null ? String(log.oldValue) : null,
          new_value: log.newValue != null ? String(log.newValue) : null,
          ip_address: log.ipAddress || null,
          operation_id: log.operationId || null,
          source: "application",
          sync_status: "synced",
          created_at: log.timestamp,
        }, { onConflict: "id" });

        if (!error) synced++;
        else failed.push(log);
      } catch {
        failed.push(log);
      }
    }

    // Keep only failed items in queue
    localStorage.setItem(key, JSON.stringify(failed.slice(-200)));
    return synced;
  } catch {
    return 0;
  }
}

function dateRangeForAudit(date?: string) {
  if (!date) return { from: null, to: null };
  const from = new Date(`${date}T00:00:00`).toISOString();
  const to = new Date(`${date}T23:59:59.999`).toISOString();
  return { from, to };
}

export async function fetchAuditTrailPage(filters: AuditTrailFilters = {}): Promise<AuditTrailPage> {
  const { from, to } = dateRangeForAudit(filters.date);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.max(1, Math.min(200, filters.pageSize ?? 50));
  const { data, error } = await (supabase.rpc as any)("get_audit_trail_page", {
    p_page: page,
    p_page_size: pageSize,
    p_search: filters.search || null,
    p_module: filters.module || null,
    p_severity: filters.severity || null,
    p_staff: filters.staff || null,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  const rows = (data ?? []) as any[];
  const totalCount = Number(rows[0]?.total_count ?? 0);
  return {
    totalCount,
    hasMore: page * pageSize < totalCount,
    logs: rows.map((row) => ({
      id: row.id,
      timestamp: row.event_at,
      action: row.action as AuditActionType,
      module: row.module as AuditModule,
      severity: row.severity as AuditSeverity,
      staffId: row.staff_id || undefined,
      staffName: row.staff_name || "",
      staffRole: (row.staff_role as StaffRole | "system") || "system",
      branchName: row.branch_name || undefined,
      entityId: row.entity_id || undefined,
      entityName: row.entity_name || undefined,
      title: row.title || "",
      details: row.details || undefined,
      oldValue: row.old_value || undefined,
      newValue: row.new_value || undefined,
      ipAddress: row.ip_address || undefined,
      operationId: row.operation_id || undefined,
      source: row.source || "database",
      syncStatus: row.sync_status || "synced",
    })),
  };
}

export async function fetchAuditTrailStats() {
  const { data, error } = await (supabase.rpc as any)("get_audit_trail_stats");
  if (error) throw error;
  return {
    total: Number(data?.total ?? 0),
    todayCount: Number(data?.today_count ?? 0),
    warningCount: Number(data?.warning_count ?? 0),
    staffCount: Number(data?.staff_count ?? 0),
  };
}

export function useAuditLogs(filters: AuditTrailFilters = {}) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [stats, setStats] = useState({ total: 0, todayCount: 0, warningCount: 0, staffCount: 0, staffActionCounts: [] as { name: string; count: number }[] });
  const pageRef = useRef(1);
  const filterKey = JSON.stringify(filters);

  const loadLogs = useCallback(async (append = false) => {
    setLoading(true);
    try {
      const page = append ? pageRef.current + 1 : 1;
      const result = await fetchAuditTrailPage({ ...filters, page });
      const dbStats = await fetchAuditTrailStats();
      setLogs((previous) => append ? [...previous, ...result.logs] : result.logs);
      setTotalCount(result.totalCount);
      setHasMore(result.hasMore);
      pageRef.current = page;
      setStats({ ...dbStats, staffActionCounts: [] });
      setLastLoadedAt(new Date());
    } catch (error) {
      console.error("Failed to load audit trail:", error);
      if (!append) setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [filterKey]);

  useEffect(() => {
    loadLogs(false);
  }, [loadLogs]);

  useEffect(() => {
    const handler = () => loadLogs(false);
    window.addEventListener("segilly_audit_updated", handler);
    return () => window.removeEventListener("segilly_audit_updated", handler);
  }, [loadLogs]);

  const reload = useCallback(() => {
    loadLogs(false);
  }, [loadLogs]);

  const loadMore = useCallback(() => loadLogs(true), [loadLogs]);

  const addLog = useCallback(async (entry: Omit<AuditLogEntry, "id" | "timestamp">) => {
    return await recordAuditLog(entry);
  }, []);

  return {
    logs,
    stats,
    loading,
    addLog,
    reload,
    loadMore,
    hasMore,
    totalCount,
    lastLoadedAt,
  };
}

export const ACTION_TYPE_META: Record<
  AuditActionType,
  { label: string; module: AuditModule; severity: AuditSeverity; iconName: string }
> = {
  INVOICE_CREATE: { label: "إصدار فاتورة بيع", module: "invoices", severity: "info", iconName: "FilePlus" },
  INVOICE_UPDATE: { label: "تعديل بيانات فاتورة", module: "invoices", severity: "warning", iconName: "FileEdit" },
  INVOICE_DELETE: { label: "حذف فاتورة بيع", module: "invoices", severity: "critical", iconName: "FileX" },
  PAYMENT_COLLECT: { label: "تحصيل دفعة أو قسط", module: "payments", severity: "info", iconName: "CheckCircle2" },
  PAYMENT_DELETE: { label: "إلغاء أو حذف دفعة", module: "payments", severity: "danger", iconName: "Trash2" },
  CUSTOMER_CREATE: { label: "إضافة عميل جديد", module: "customers", severity: "info", iconName: "UserPlus" },
  CUSTOMER_UPDATE: { label: "تعديل بيانات عميل", module: "customers", severity: "info", iconName: "UserCheck" },
  CUSTOMER_DELETE: { label: "حذف عميل من النظام", module: "customers", severity: "danger", iconName: "UserX" },
  CUSTOMER_ARCHIVE: { label: "أرشفة عميل", module: "customers", severity: "warning", iconName: "Archive" },
  CUSTOMER_DELETE_PERMANENT: { label: "حذف عميل نهائياً", module: "customers", severity: "critical", iconName: "UserX" },
  STOCK_CREATE: { label: "إضافة صنف جديد بالمخزن", module: "inventory", severity: "info", iconName: "PackagePlus" },
  STOCK_UPDATE: { label: "تعديل سعر أو بيانات منتج", module: "inventory", severity: "warning", iconName: "PackageCheck" },
  STOCK_DELETE: { label: "حذف صنف من المخزن", module: "inventory", severity: "danger", iconName: "PackageX" },
  STOCK_DELTA: { label: "تسوية كميات الجرد والمخزن", module: "inventory", severity: "warning", iconName: "Layers" },
  EXPENSE_CREATE: { label: "تسجيل مصروف من الخزينة", module: "expenses", severity: "warning", iconName: "Receipt" },
  RETURN_CREATE: { label: "معالجة مرتجع بضاعة", module: "returns", severity: "warning", iconName: "RotateCcw" },
  DISCOUNT_APPLIED: { label: "تطبيق خصم أو كوبون", module: "discounts", severity: "warning", iconName: "Tag" },
  LOYALTY_REDEEM: { label: "استبدال نقاط ولاء العميل", module: "discounts", severity: "info", iconName: "Gift" },
  SHIFT_OPEN: { label: "فتح وردية كاشير", module: "staff", severity: "info", iconName: "Unlock" },
  SHIFT_CLOSE: { label: "إغلاق وردية وجرد الدرج", module: "staff", severity: "warning", iconName: "Lock" },
  SETTINGS_UPDATE: { label: "تعديل إعدادات النظام الحساسة", module: "settings", severity: "danger", iconName: "Sliders" },
  PRICE_OVERRIDE: { label: "تغيير سعر بيع مباشر في الكاشير", module: "invoices", severity: "danger", iconName: "AlertTriangle" },
  BACKUP_EXPORT: { label: "تنزيل نسخة احتياطية", module: "settings", severity: "info", iconName: "Download" },
  BACKUP_RESTORE: { label: "استرجاع نسخة احتياطية", module: "settings", severity: "warning", iconName: "Upload" },
  DATA_WIPE: { label: "مسح كافة البيانات نهائياً", module: "settings", severity: "critical", iconName: "Trash2" },
  DATA_RESET: { label: "تصفير انتقائي للبيانات", module: "settings", severity: "warning", iconName: "RotateCcw" },
  RECONCILIATION_FIX: { label: "إصلاح من مركز المطابقة", module: "settings", severity: "warning", iconName: "ClipboardCheck" },
};

export const MODULE_META: Record<AuditModule, { label: string; color: string }> = {
  invoices: { label: "الفواتير والمبيعات", color: "text-blue-500 bg-blue-500/10 border-blue-500/20" },
  payments: { label: "التحصيلات والدفعات", color: "text-emerald-500 bg-emerald-500/10 border-emerald-500/20" },
  customers: { label: "العملاء والحسابات", color: "text-violet-500 bg-violet-500/10 border-violet-500/20" },
  inventory: { label: "المخزن والمنتجات", color: "text-amber-500 bg-amber-500/10 border-amber-500/20" },
  expenses: { label: "المصروفات والخزينة", color: "text-rose-500 bg-rose-500/10 border-rose-500/20" },
  returns: { label: "المرتجعات", color: "text-orange-500 bg-orange-500/10 border-orange-500/20" },
  discounts: { label: "الخصومات والولاء", color: "text-pink-500 bg-pink-500/10 border-pink-500/20" },
  staff: { label: "الموظفين والورديات", color: "text-cyan-500 bg-cyan-500/10 border-cyan-500/20" },
  settings: { label: "إعدادات النظام", color: "text-slate-500 bg-slate-500/10 border-slate-500/20" },
};
