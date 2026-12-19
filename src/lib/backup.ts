import { supabase } from "@/integrations/supabase/client";
import { BACKUP_DELETE_ORDER, BACKUP_TABLE_MANIFEST, BACKUP_TABLES } from "./backup-manifest";
import { decodeBackupFile, encodeBackupFile } from "./backup-crypto";
import { getOfflineQueueCount } from "./offline-queue";

const TABLES = BACKUP_TABLES;
const DELETE_ORDER = BACKUP_DELETE_ORDER;
const USER_SCOPED_TABLES = new Set(BACKUP_TABLE_MANIFEST.filter((table) => table.userScoped).map((table) => table.name));

export type BackupPayload = {
  app: "segilly";
  version: 2;
  exportedAt: string;
  /** Phase 2 (#15): owner binding — informational; safety comes from id remapping. */
  exportedBy?: string | null;
  tables: Record<string, unknown[]>;
};

async function currentUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("مش مسجّل دخول");
  return user.id;
}

/**
 * Phase 1 (#15): server-side owner/manager gate.
 * Fail-closed: any gate failure blocks the destructive operation.
 * Dynamic import keeps the server-function module out of unit-test bundles.
 * Env-missing platform errors are retried (transient injection flakiness).
 */
async function requireBackupAccess(): Promise<void> {
  const { callServerFn, friendlyServerFnError } = await import("./health");
  try {
    const { assertBackupAccess } = await import("./backup.functions");
    await callServerFn(() => assertBackupAccess());
  } catch (e) {
    if (e instanceof Error && /المالك أو المدير/.test(e.message)) throw e;
    throw new Error(friendlyServerFnError(e, "تعذر التحقق من صلاحية النسخ — حاول مرة تانية"));
  }
}

async function ownedIds(table: string, column: string, value: string | string[]) {
  const query = (supabase.from as any)(table).select("id");
  const scoped = Array.isArray(value) ? query.in(column, value) : query.eq(column, value);
  const { data, error } = await scoped;
  if (error) throw error;
  return (data ?? []).map((row: { id: string }) => row.id);
}

/** Reads every row the user owns and returns a portable JSON snapshot. */
export async function buildBackup(): Promise<BackupPayload> {
  const userId = await currentUserId();
  const tables: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    let query: any = (supabase as any).from(t).select("*");
    if (USER_SCOPED_TABLES.has(t)) query = query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw error;
    tables[t] = data ?? [];
  }
  return { app: "segilly", version: 2, exportedAt: new Date().toISOString(), exportedBy: userId, tables };
}

export type BackupSkipDetail = { table: string; key?: string; reason: string };
export type RestoreReport = {
  inserted: number;
  skipped: number;
  failed: Array<{ table: string; error: string }>;
  skippedDetails?: BackupSkipDetail[];
};

export type BackupOperation = {
  id?: string;
  operation_type: "export_json" | "export_excel" | "restore" | "dry_run" | "auto_export";
  status: "success" | "failed";
  source: "manual" | "automatic";
  table_count?: number;
  row_count?: number;
  inserted_count?: number;
  skipped_count?: number;
  failed_count?: number;
  skipped_details?: BackupSkipDetail[];
  error_message?: string | null;
  file_size?: number | null;
  created_at?: string;
};

export type BackupProgress = (value: number, label?: string) => void;

export type BackupArchive = {
  id: string;
  storage_path: string;
  file_name: string;
  encrypted: boolean;
  compressed: boolean;
  table_count: number;
  row_count: number;
  file_size: number;
  created_at: string;
};

export type BackupSyncStatus = { pending: number; ready: boolean; message?: string };

export function getBackupSyncStatus(): BackupSyncStatus {
  const pending = getOfflineQueueCount();
  return pending > 0
    ? { pending, ready: false, message: `يوجد ${pending} عملية معلقة لم تتم مزامنتها` }
    : { pending: 0, ready: true };
}

function assertBackupSyncReady() {
  const status = getBackupSyncStatus();
  if (!status.ready) throw new Error(`${status.message}. نفّذ المزامنة ثم أعد النسخ.`);
}

const BACKUP_STATUS_KEY = "segilly_backup_status_v1";

function writeLocalBackupStatus(operation: BackupOperation) {
  try {
    localStorage.setItem(BACKUP_STATUS_KEY, JSON.stringify({ ...operation, created_at: new Date().toISOString() }));
  } catch {
    // Local status is only a UI fallback; the database operation is authoritative.
  }
}

export function getLocalBackupStatus(): BackupOperation | null {
  try {
    const value = localStorage.getItem(BACKUP_STATUS_KEY);
    return value ? (JSON.parse(value) as BackupOperation) : null;
  } catch {
    return null;
  }
}

export async function recordBackupOperation(operation: BackupOperation): Promise<void> {
  writeLocalBackupStatus(operation);
  const userId = await currentUserId();
  const { error } = await (supabase as any).from("backup_operations").insert({
    user_id: userId,
    operation_type: operation.operation_type,
    status: operation.status,
    source: operation.source,
    table_count: operation.table_count ?? null,
    row_count: operation.row_count ?? null,
    inserted_count: operation.inserted_count ?? null,
    skipped_count: operation.skipped_count ?? null,
    failed_count: operation.failed_count ?? null,
    skipped_details: operation.skipped_details ?? [],
    error_message: operation.error_message ?? null,
    file_size: operation.file_size ?? null,
  });
  if (error) throw error;
}

export async function listBackupOperations(limit = 10): Promise<BackupOperation[]> {
  const userId = await currentUserId();
  const { data, error } = await (supabase as any)
    .from("backup_operations")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as BackupOperation[];
}

export async function getBackupRetentionDays(): Promise<number> {
  const userId = await currentUserId();
  const { data } = await (supabase as any).from("shop_settings").select("backup_retention_days").eq("user_id", userId).maybeSingle();
  return Number(data?.backup_retention_days ?? 30);
}

export async function setBackupRetentionDays(days: number): Promise<void> {
  const userId = await currentUserId();
  const value = Math.max(1, Math.min(3650, Math.round(days)));
  const { error } = await (supabase as any).from("shop_settings").update({ backup_retention_days: value }).eq("user_id", userId);
  if (error) throw error;
}

export async function listBackupArchives(limit = 20): Promise<BackupArchive[]> {
  const userId = await currentUserId();
  const { data, error } = await (supabase as any).from("backup_archives").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []) as BackupArchive[];
}

export async function deleteExpiredBackupArchives(retentionDays?: number): Promise<number> {
  const userId = await currentUserId();
  const days = retentionDays ?? await getBackupRetentionDays();
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const { data, error } = await (supabase as any).from("backup_archives").select("id, storage_path").eq("user_id", userId).lt("created_at", cutoff);
  if (error) throw error;
  let deleted = 0;
  for (const archive of data ?? []) {
    await supabase.storage.from("segilly-backups").remove([archive.storage_path]);
    const result = await (supabase as any).from("backup_archives").delete().eq("id", archive.id).eq("user_id", userId);
    if (!result.error) deleted++;
  }
  return deleted;
}

export async function uploadBackupArchive(
  content: string,
  metadata: { encrypted: boolean; compressed: boolean; tableCount: number; rowCount: number; fileSize: number },
  retentionDays?: number,
): Promise<BackupArchive> {
  assertBackupSyncReady();
  const userId = await currentUserId();
  const id = freshId();
  const fileName = `segilly-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.segilly.json`;
  const storagePath = `${userId}/${id}/${fileName}`;
  const { error: uploadError } = await supabase.storage.from("segilly-backups").upload(storagePath, new Blob([content], { type: "application/json" }), { contentType: "application/json", upsert: false });
  if (uploadError) throw uploadError;
  const { data, error } = await (supabase as any).from("backup_archives").insert({
    user_id: userId,
    storage_path: storagePath,
    file_name: fileName,
    encrypted: metadata.encrypted,
    compressed: metadata.compressed,
    table_count: metadata.tableCount,
    row_count: metadata.rowCount,
    file_size: metadata.fileSize,
  }).select("*").single();
  if (error) {
    await supabase.storage.from("segilly-backups").remove([storagePath]);
    throw error;
  }
  await deleteExpiredBackupArchives(retentionDays).catch(() => undefined);
  return data as BackupArchive;
}

export async function downloadStoredBackup(archive: BackupArchive, password: string): Promise<unknown> {
  const { data, error } = await supabase.storage.from("segilly-backups").download(archive.storage_path);
  if (error) throw error;
  const content = await data.text();
  return decodeBackupFile(content, password);
}

export async function createBackendBackup(retentionDays?: number): Promise<BackupArchive> {
  assertBackupSyncReady();
  const { createBackendBackup: create } = await import("./backup.functions");
  const { callServerFn } = await import("./health");
  const archive = await callServerFn(() => create({ data: { retentionDays } }));
  return archive as BackupArchive;
}

// ==================== Phase 2 (#15): deep validation + id remap ====================

const FK_MAP = Object.fromEntries(
  BACKUP_TABLE_MANIFEST
    .filter((table) => table.foreignKeys?.length)
    .map((table) => [table.name, table.foreignKeys ?? []]),
);

const PRIMARY_KEY_MAP = new Map(
  BACKUP_TABLE_MANIFEST.map((table) => [table.name, table.primaryKey]),
);

const MAX_ROWS_PER_TABLE = 20000;
const MAX_TOTAL_ROWS = 100000;

export type DeepValidation = {
  valid: boolean;
  /** First error (drop-in compatible with BackupValidationResult.error). */
  error?: string;
  errors: string[];
  tableCount: number;
  totalRows: number;
};

/**
 * Structural dry run: envelope + unknown tables + primary-key presence/uniqueness +
 * child→parent references + size caps. Pure function, writes nothing.
 */
export function validateBackupDeep(value: unknown): DeepValidation {
  const fail = (error: string): DeepValidation =>
    ({ valid: false, error, errors: [error], tableCount: 0, totalRows: 0 });
  if (!value || typeof value !== "object") return fail("الملف فارغ أو ليس كائناً");
  const payload = value as Record<string, unknown>;
  if (payload.app !== "segilly") return fail("الملف ليس نسخة احتياطية سِجلّي");
  if (![1, 2].includes(Number(payload.version))) return fail("إصدار النسخة غير مدعوم");
  if (!payload.tables || typeof payload.tables !== "object") return fail("بيانات الجداول ناقصة");
  if (!payload.exportedAt || typeof payload.exportedAt !== "string") return fail("تاريخ التصدير غير موجود");

  const errors: string[] = [];
  const seen = new Set<string>();
  const tables = payload.tables as Record<string, unknown[]>;
  const names = Object.keys(tables);
  const known = new Set<string>(TABLES);
  const idSets = new Map<string, Set<string>>();
  let totalRows = 0;

  for (const name of names) {
    const rows = tables[name];
    if (!Array.isArray(rows)) {
      errors.push(`الجدول "${name}" بياناته غير صالحة`);
      continue;
    }
    if (!known.has(name)) {
      errors.push(`جدول غير معروف: "${name}" — لن يُستورد`);
      continue;
    }
    if (rows.length > MAX_ROWS_PER_TABLE) {
      errors.push(`الجدول "${name}" كبير جداً (${rows.length} سجل — الحد ${MAX_ROWS_PER_TABLE})`);
    }
    totalRows += rows.length;
    const ids = new Set<string>();
    const primaryKey = PRIMARY_KEY_MAP.get(name) ?? "id";
    rows.forEach((r, i) => {
      if (!r || typeof r !== "object" || typeof (r as Record<string, unknown>)[primaryKey] !== "string") {
        errors.push(`سجل ${i + 1} في "${name}" بدون مفتاح ${primaryKey} صالح`);
        return;
      }
      const key = (r as Record<string, unknown>)[primaryKey] as string;
      if (ids.has(key)) errors.push(`مفتاح مكرر في "${name}"`);
      else ids.add(key);
    });
    idSets.set(name, ids);
  }
  if (totalRows > MAX_TOTAL_ROWS) {
    errors.push(`حجم النسخة كبير جداً (${totalRows} سجل — الحد ${MAX_TOTAL_ROWS})`);
  }

  // Child → parent references, only when the parent table is in the payload
  for (const [table, rels] of Object.entries(FK_MAP)) {
    const rows = tables[table];
    if (!Array.isArray(rows)) continue;
    for (const { column, parent } of rels) {
      const parentIds = idSets.get(parent);
      if (!parentIds) continue;
      for (const r of rows) {
        if (!r || typeof r !== "object") continue;
        const v = (r as Record<string, unknown>)[column];
        if (typeof v === "string" && v && !parentIds.has(v) && !seen.has(`${table}.${column}:${v}`)) {
          seen.add(`${table}.${column}:${v}`);
          errors.push(`سجل في "${table}" يشير إلى "${parent}" غير موجود في النسخة`);
        }
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, error: errors[0], errors, tableCount: names.length, totalRows };
  }
  return { valid: true, errors: [], tableCount: names.length, totalRows };
}

function freshId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    // fall through to manual generator
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Cross-owner safety: every restored row gets a fresh id and mapped
 * foreign keys are rewritten to the new ids. Ownership/timestamp columns
 * are stripped — the server forces user_id to the caller.
 */
export function remapBackupIds(
  tables: Record<string, unknown[]>,
): Record<string, Record<string, unknown>[]> {
  const maps = new Map<string, Map<string, string>>();
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const [table, rows] of Object.entries(tables)) {
    if (!Array.isArray(rows)) continue;
    const map = new Map<string, string>();
    const fresh: Record<string, unknown>[] = [];
    const primaryKey = PRIMARY_KEY_MAP.get(table) ?? "id";
    for (const source of rows) {
      if (!source || typeof source !== "object") continue;
      const row = { ...(source as Record<string, unknown>) };
      const oldKey = typeof row[primaryKey] === "string" ? row[primaryKey] : null;
      // user_id is re-owned by the server and must not be regenerated. For
      // token-keyed share records, generate a new token and remap children.
      if (primaryKey !== "user_id") {
        const newKey = freshId();
        if (oldKey) map.set(oldKey, newKey);
        row[primaryKey] = newKey;
      }
      delete row.created_at;
      delete row.updated_at;
      // Keep user_id only for the two user-keyed sequence tables. The SQL
      // restore function validates that key, then overwrites it with auth.uid().
      if (primaryKey !== "user_id") delete row.user_id;
      delete row.owner_id;
      fresh.push(row);
    }
    maps.set(table, map);
    out[table] = fresh;
  }
  for (const [table, rels] of Object.entries(FK_MAP)) {
    const rows = out[table];
    if (!rows) continue;
    for (const row of rows) {
      for (const { column, parent } of rels) {
        const v = row[column];
        if (typeof v === "string" && v) {
          const replacement = maps.get(parent)?.get(v);
          if (replacement) row[column] = replacement;
        }
      }
    }
  }
  return out;
}

/**
 * Restores a JSON snapshot atomically on the server:
 * gate → deep validation → id remap → single-transaction insert.
 * Nothing is written unless the whole payload validates.
 */
export async function restoreJsonBackup(value: unknown): Promise<RestoreReport> {
  await requireBackupAccess();
  const deep = validateBackupDeep(value);
  if (!deep.valid) throw new Error(deep.error ?? "ملف النسخة غير صالح");
  const payload = value as BackupPayload;
  const tables = remapBackupIds(payload.tables as Record<string, unknown[]>);
  const { restoreBackup } = await import("./backup.functions");
  const { callServerFn, friendlyServerFnError } = await import("./health");
  let result: RestoreReport & { ok: boolean };
  try {
    result = await callServerFn(() =>
      restoreBackup({ data: { tables, exportedBy: payload.exportedBy ?? null } }),
    );
  } catch (e) {
    await recordBackupOperation({ operation_type: "restore", status: "failed", source: "manual", error_message: e instanceof Error ? e.message : "تعذر الاسترجاع" }).catch(() => undefined);
    throw new Error(friendlyServerFnError(e, "تعذر الاسترجاع"));
  }
  if (!result.ok) {
    const first = result.failed[0];
    await recordBackupOperation({
      operation_type: "restore",
      status: "failed",
      source: "manual",
      table_count: deep.tableCount,
      row_count: deep.totalRows,
      skipped_count: result.skipped,
      failed_count: result.failed.length,
      skipped_details: result.skippedDetails ?? [],
      error_message: first ? `${first.table}: ${first.error}` : "تعذر الاسترجاع — راجع البيانات",
    }).catch(() => undefined);
    throw new Error(first ? `${first.table}: ${first.error}` : "تعذر الاسترجاع — راجع البيانات");
  }
  await recordBackupOperation({
    operation_type: "restore",
    status: "success",
    source: "manual",
    table_count: deep.tableCount,
    row_count: deep.totalRows,
    inserted_count: result.inserted,
    skipped_count: result.skipped,
    failed_count: result.failed.length,
    skipped_details: result.skippedDetails ?? [],
  }).catch(() => undefined);
  return { inserted: result.inserted, skipped: result.skipped, failed: result.failed, skippedDetails: result.skippedDetails };
}

/** Server-side dry run: validates the remapped payload and reports conflicts without writing. */
export async function dryRunBackupRestore(value: unknown): Promise<RestoreReport & { ok: boolean; tableCount: number; totalRows: number }> {
  await requireBackupAccess();
  const deep = validateBackupDeep(value);
  if (!deep.valid) throw new Error(deep.error ?? "ملف النسخة غير صالح");
  const payload = value as BackupPayload;
  const tables = remapBackupIds(payload.tables as Record<string, unknown[]>);
  const { restoreBackup } = await import("./backup.functions");
  const { callServerFn } = await import("./health");
  const result = await callServerFn(() => restoreBackup({ data: { tables, exportedBy: payload.exportedBy ?? null, dryRun: true } }));
  await recordBackupOperation({
    operation_type: "dry_run",
    status: result.ok ? "success" : "failed",
    source: "manual",
    table_count: deep.tableCount,
    row_count: deep.totalRows,
    skipped_count: result.skipped,
    failed_count: result.failed.length,
    skipped_details: result.skippedDetails ?? [],
    error_message: result.failed[0]?.error ?? null,
  }).catch(() => undefined);
  return { ...result, tableCount: deep.tableCount, totalRows: deep.totalRows };
}

export function downloadBlob(content: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export async function downloadJsonBackup(password = "", onProgress?: BackupProgress, retentionDays?: number) {
  try {
    assertBackupSyncReady();
    onProgress?.(5, "قراءة البيانات");
    const backup = await buildBackup();
    const rowCount = Object.values(backup.tables).reduce((sum, rows) => sum + rows.length, 0);
    const encoded = await encodeBackupFile(backup, password, (value) => onProgress?.(value, "ضغط وتشفير النسخة"));
    downloadBlob(encoded.content, `segilly-backup-${stamp()}.segilly.json`, "application/json");
    onProgress?.(85, "رفع النسخة إلى التخزين السحابي");
    await uploadBackupArchive(encoded.content, { encrypted: encoded.encrypted, compressed: encoded.compressed, tableCount: Object.keys(backup.tables).length, rowCount, fileSize: encoded.size }, retentionDays);
    onProgress?.(100, "اكتمل النسخ");
    await recordBackupOperation({ operation_type: "export_json", status: "success", source: "manual", table_count: Object.keys(backup.tables).length, row_count: rowCount, file_size: encoded.size });
    return backup;
  } catch (e) {
    await recordBackupOperation({ operation_type: "export_json", status: "failed", source: "manual", error_message: e instanceof Error ? e.message : "تعذر التصدير" }).catch(() => undefined);
    throw e;
  }
}

/** One sheet per table, opens in Excel / Google Sheets. */
export async function downloadExcelBackup() {
  try {
    assertBackupSyncReady();
    const [{ utils, write }, backup] = await Promise.all([import("xlsx"), buildBackup()]);
    const wb = utils.book_new();
    for (const [name, rows] of Object.entries(backup.tables)) {
      const ws = utils.json_to_sheet(rows.length ? (rows as object[]) : [{}]);
      utils.book_append_sheet(wb, ws, name.slice(0, 31));
    }
    const out = write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    downloadBlob(out, `segilly-backup-${stamp()}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    await recordBackupOperation({ operation_type: "export_excel", status: "success", source: "manual", table_count: Object.keys(backup.tables).length, row_count: Object.values(backup.tables).reduce((sum, rows) => sum + rows.length, 0), file_size: out.byteLength });
  } catch (e) {
    await recordBackupOperation({ operation_type: "export_excel", status: "failed", source: "manual", error_message: e instanceof Error ? e.message : "تعذر التصدير" }).catch(() => undefined);
    throw e;
  }
}

/** Row counts per table — used by the settings "data" tab. */
export async function dataCounts(): Promise<Record<string, number>> {
  const userId = await currentUserId();
  const out: Record<string, number> = {};
  await Promise.all(
    DELETE_ORDER.map(async (t) => {
      let query: any = (supabase as any).from(t).select("*", { count: "exact", head: true });
      if (USER_SCOPED_TABLES.has(t)) query = query.eq("user_id", userId);
      else query = query.eq("id", "00000000-0000-0000-0000-000000000000");
      const { count } = await query;
      out[t] = count ?? 0;
    }),
  );
  return out;
}

/**
 * Danger zone: deletes every business record for the signed-in user. Shop
 * settings are intentionally excluded from the server wipe order and kept.
 * Runs as a single server transaction — any failure rolls everything back.
 */
export async function wipeAllData(): Promise<void> {
  await requireBackupAccess();
  const { wipeUserData } = await import("./backup.functions");
  const { callServerFn, friendlyServerFnError } = await import("./health");
  try {
    await callServerFn(() => wipeUserData());
  } catch (e) {
    throw new Error(friendlyServerFnError(e, "تعذر المسح"));
  }
}

export async function downloadAccountingAuditLog() {
  const userId = await currentUserId();
  const { data, error } = await supabase.from("audit_events").select("*").eq("user_id", userId).order("created_at", { ascending: false });
  if (error) throw error;
  downloadBlob(JSON.stringify(data, null, 2), `audit-log-${stamp()}.json`, "application/json");
}

export async function resetInventoryStock() {
  const userId = await currentUserId();
  const { error } = await supabase.from("stock_items").update({ quantity: 0 }).eq("user_id", userId);
  if (error) throw error;
}

export async function resetCustomerOpeningBalances() {
  const userId = await currentUserId();
  const { error } = await supabase.from("customers").update({ opening_balance: 0 }).eq("user_id", userId);
  if (error) throw error;
}

// ==================== Backup Validation ====================

export type BackupValidationResult = {
  valid: boolean;
  error?: string;
  tableCount?: number;
  totalRows?: number;
};

/** Validates a JSON backup payload without restoring it. */
export function validateBackupJson(value: unknown): BackupValidationResult {
  if (!value || typeof value !== "object") {
    return { valid: false, error: "الملف فارغ أو ليس كائناً" };
  }
  const payload = value as Record<string, unknown>;

  if (payload.app !== "segilly") {
    return { valid: false, error: "الملف ليس نسخة احتياطية سِجلّي" };
  }
  if (![1, 2].includes(Number(payload.version))) {
    return { valid: false, error: "إصدار النسخة غير مدعوم" };
  }
  if (!payload.tables || typeof payload.tables !== "object") {
    return { valid: false, error: "بيانات الجداول ناقصة" };
  }
  if (!payload.exportedAt || typeof payload.exportedAt !== "string") {
    return { valid: false, error: "تاريخ التصدير غير موجود" };
  }

  const tables = payload.tables as Record<string, unknown[]>;
  const tableNames = Object.keys(tables);
  let totalRows = 0;
  for (const name of tableNames) {
    if (!Array.isArray(tables[name])) {
      return { valid: false, error: `الجدول "${name}" بياناته غير صالحة` };
    }
    totalRows += tables[name].length;
  }

  return { valid: true, tableCount: tableNames.length, totalRows };
}

// ==================== Auto Backup Executor ====================

const AUTO_BACKUP_KEY = "segilly_last_auto_backup_v1";
const autoBackupKey = (userId?: string | null) => userId ? `${AUTO_BACKUP_KEY}:${userId}` : AUTO_BACKUP_KEY;

/** Checks if auto-backup is due and returns true if so. */
export function isAutoBackupDue(frequency: "weekly" | "monthly" | "off", userId?: string | null): boolean {
  if (frequency === "off") return false;
  const lastRun = localStorage.getItem(autoBackupKey(userId));
  if (!lastRun) return true;

  const last = new Date(lastRun).getTime();
  const now = Date.now();
  const diffMs = now - last;

  if (frequency === "weekly" && diffMs >= 7 * 24 * 60 * 60 * 1000) return true;
  if (frequency === "monthly" && diffMs >= 30 * 24 * 60 * 60 * 1000) return true;
  return false;
}

/** Marks auto-backup as completed. */
export function markAutoBackupDone(userId?: string | null): void {
  localStorage.setItem(autoBackupKey(userId), new Date().toISOString());
}

/** Executes auto-backup if due. Returns the backup payload or null. */
export async function executeAutoBackup(
  frequency: "weekly" | "monthly" | "off",
): Promise<BackupPayload | null> {
  if (frequency === "off") return null;
  try {
    assertBackupSyncReady();
    const userId = await currentUserId();
    if (!isAutoBackupDue(frequency, userId)) return null;
    const backup = await buildBackup();
    const rowCount = Object.values(backup.tables).reduce((sum, rows) => sum + rows.length, 0);
    // Automatic backups cannot safely persist a user password in localStorage;
    // they are compressed and stored privately, while manual backups can use AES-GCM.
    const encoded = await encodeBackupFile(backup, "");
    downloadBlob(
      encoded.content,
      `segilly-backup-${stamp()}.segilly.json`,
      "application/json",
    );
    await uploadBackupArchive(encoded.content, { encrypted: false, compressed: encoded.compressed, tableCount: Object.keys(backup.tables).length, rowCount, fileSize: encoded.size });
    markAutoBackupDone(userId);
    await recordBackupOperation({ operation_type: "auto_export", status: "success", source: "automatic", table_count: Object.keys(backup.tables).length, row_count: rowCount, file_size: encoded.size });
    return backup;
  } catch (e) {
    console.error("Auto-backup failed:", e);
    await recordBackupOperation({ operation_type: "auto_export", status: "failed", source: "automatic", error_message: e instanceof Error ? e.message : "تعذر النسخ التلقائي" }).catch(() => undefined);
    return null;
  }
}
