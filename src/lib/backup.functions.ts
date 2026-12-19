import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { BACKUP_TABLE_MANIFEST } from "./backup-manifest";

/**
 * Phase 1 (#15): server-side gate for backup restore / full wipe.
 *
 * Client-side tab hiding is UI affordance only — this function is the real
 * enforcement. Follows the product's role spec (roles.ts ABILITIES):
 * "التقارير والنسخ الاحتياطي" is granted to owner + manager.
 */
async function assertDataManager(
  supabase: { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown }> },
  userId: string,
): Promise<void> {
  const { data: isOwner } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "owner",
  });
  if (isOwner === true) return;

  const { data: isManager } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "manager",
  });
  if (isManager === true) return;

  throw new Error("النسخ الاحتياطي والمسح للمالك أو المدير فقط");
}

/** Throws unless the caller is owner or manager. Call before restore/wipe. */
export const assertBackupAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertDataManager(supabase as never, userId);
    return { ok: true as const };
  });

/**
 * Server-side archive path for large workspaces. Data is collected and stored
 * in private Storage without sending the full payload through the browser.
 * The normal browser export remains encrypted; this path is intentionally
 * marked unencrypted in metadata until a server-side key-management service is
 * configured, so the UI can warn instead of claiming false encryption.
 */
export const createBackendBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ retentionDays: z.number().int().min(1).max(3650).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertDataManager(supabase as never, userId);
    const tables: Record<string, unknown[]> = {};
    for (const definition of BACKUP_TABLE_MANIFEST) {
      const { data: rows, error } = await (supabase as any).from(definition.name).select("*").eq("user_id", userId);
      if (error) throw new Error(`${definition.name}: ${error.message}`);
      tables[definition.name] = rows ?? [];
    }
    const payload = { app: "segilly", version: 2, exportedAt: new Date().toISOString(), exportedBy: userId, tables };
    const content = JSON.stringify(payload);
    const fileName = `segilly-backend-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    const storagePath = `${userId}/backend/${crypto.randomUUID()}/${fileName}`;
    const { error: uploadError } = await (supabase as any).storage.from("segilly-backups").upload(storagePath, new Blob([content], { type: "application/json" }), { contentType: "application/json", upsert: false });
    if (uploadError) throw new Error(uploadError.message);
    const rowCount = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
    const { data: archive, error: archiveError } = await (supabase as any).from("backup_archives").insert({
      user_id: userId,
      storage_path: storagePath,
      file_name: fileName,
      encrypted: false,
      compressed: false,
      table_count: Object.keys(tables).length,
      row_count: rowCount,
      file_size: new Blob([content]).size,
    }).select("*").single();
    if (archiveError) throw new Error(archiveError.message);
    return archive;
  });

const restoreSchema = z.object({
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  exportedBy: z.string().max(100).nullable().optional(),
  dryRun: z.boolean().optional(),
});

export type ServerRestoreResult = {
  ok: boolean;
  tableCount?: number;
  totalRows?: number;
  inserted: number;
  skipped: number;
  failed: Array<{ table: string; error: string }>;
  skippedDetails?: Array<{ table: string; key?: string; reason: string }>;
};

/**
 * Phase 2 (#15): single-transaction restore.
 * The SQL function gates, validates, then inserts — nothing is written
 * unless the whole payload validates (dryRun previews without writing).
 */
export const restoreBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => restoreSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertDataManager(supabase as never, userId);
    const { data: result, error } = await (supabase as any).rpc("restore_backup", {
      p_tables: data.tables,
      p_exported_by: data.exportedBy ?? null,
      p_dry_run: data.dryRun ?? false,
    });
    if (error) throw new Error(error.message);
    return result as ServerRestoreResult;
  });

/**
 * Phase 2 (#15): single-transaction wipe with per-table counts.
 * Phase 3 (security review): explicit JS role check like assertBackupAccess
 * (defense in depth — the SQL function gates again server-side).
 */
export const wipeUserData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertDataManager(supabase as never, userId);
    const { data: result, error } = await (supabase as any).rpc("wipe_user_data");
    if (error) throw new Error(error.message);
    return result as { ok: boolean; deleted: Record<string, number> };
  });
