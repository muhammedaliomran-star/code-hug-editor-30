import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Database,
  Upload,
  Trash2,
  FileJson,
  FileSpreadsheet,
  RotateCcw,
  ShieldAlert,
  RefreshCw,
  Clock,
} from "lucide-react";
import {
  downloadExcelBackup,
  downloadJsonBackup,
  downloadAccountingAuditLog,
  resetInventoryStock,
  resetCustomerOpeningBalances,
  dataCounts,
  createBackendBackup,
  deleteExpiredBackupArchives,
  getBackupRetentionDays,
  getBackupSyncStatus,
  listBackupArchives,
  downloadStoredBackup,
  setBackupRetentionDays,
  dryRunBackupRestore,
  getLocalBackupStatus,
  listBackupOperations,
  type BackupOperation,
  restoreJsonBackup,
  validateBackupDeep,
  wipeAllData,
} from "@/lib/backup";
import { verifyManagerPinAsync } from "@/lib/security";
import { recordAuditLog, type AuditActionType, type AuditSeverity } from "@/lib/audit";
import { fmt, type AutoBackupFrequency } from "@/lib/store";
import { TabProps, Section, Field } from "./shared";
const TABLE_LABELS: Record<string, string> = {
  customers: "العملاء",
  suppliers: "الموردين",
  invoices: "فواتير البيع",
  invoice_items: "أصناف الفواتير",
  payments: "الدفعات والتحصيلات",
  purchases: "فواتير الشراء",
  purchase_items: "أصناف الشراء",
  supplier_payments: "مدفوعات الموردين",
  stock_items: "أصناف المخزن",
  stock_adjustments: "تسويات المخزن",
  expenses: "المصروفات",
};

export function DataTab({ form, set }: TabProps) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [restoreInput, setRestoreInput] = useState<HTMLInputElement | null>(null);

  // Selective resets confirmation state
  const [selectiveResetType, setSelectiveResetType] = useState<"stock" | "balances" | null>(null);

  // Phase 0 (#15): restore preview — validated payload awaiting explicit confirmation
  const [restorePreview, setRestorePreview] = useState<{
    payload: unknown;
    tableCount: number;
    totalRows: number;
    dryRun?: { skipped: number; skippedDetails?: Array<{ table: string; key?: string; reason: string }> };
  } | null>(null);
  const [backupOperations, setBackupOperations] = useState<BackupOperation[]>([]);
  const [localBackupStatus, setLocalBackupStatus] = useState<BackupOperation | null>(null);
  const [backupPassword, setBackupPassword] = useState("");
  const [backupProgress, setBackupProgress] = useState(0);
  const [retentionDays, setRetentionDays] = useState(30);
  const [backupArchives, setBackupArchives] = useState<Array<{ id: string; storage_path: string; file_name: string; created_at: string; encrypted: boolean; row_count: number }>>([]);

  // Phase 2 (#15): manager-PIN re-auth, valid 10 minutes (session only)
  const [pin, setPin] = useState("");
  const REAUTH_TTL_MS = 10 * 60 * 1000;
  const REAUTH_KEY = "segilly_backup_reauth_at";
  const isReauthFresh = () => {
    try {
      return Date.now() - Number(sessionStorage.getItem(REAUTH_KEY) ?? 0) < REAUTH_TTL_MS;
    } catch {
      return false;
    }
  };
  const ensureReauth = async (): Promise<boolean> => {
    if (isReauthFresh()) return true;
    if (!pin.trim()) {
      toast.error("أدخل PIN المدير للمتابعة");
      return false;
    }
    const ok = await verifyManagerPinAsync(pin);
    if (!ok) {
      toast.error("PIN المدير غير صحيح");
      return false;
    }
    try {
      sessionStorage.setItem(REAUTH_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    return true;
  };

  const load = useCallback(() => {
    dataCounts()
      .then(setCounts)
      .catch(() => setCounts({}));
  }, []);

  useEffect(load, [load]);

  const loadBackupOperations = useCallback(() => {
    setLocalBackupStatus(getLocalBackupStatus());
    listBackupOperations(10).then(setBackupOperations).catch(() => setBackupOperations([]));
  }, []);

  useEffect(loadBackupOperations, [loadBackupOperations]);

  useEffect(() => {
    getBackupRetentionDays().then(setRetentionDays).catch(() => undefined);
    listBackupArchives(8).then(setBackupArchives).catch(() => setBackupArchives([]));
  }, []);

  const prepareRestore = async (payload: unknown) => {
    const validation = validateBackupDeep(payload);
    if (!validation.valid) throw new Error(validation.error ?? "ملف النسخة غير صالح");
    setBusy("dry-run");
    try {
      const dryRun = await dryRunBackupRestore(payload);
      setRestorePreview({
        payload,
        tableCount: validation.tableCount ?? 0,
        totalRows: validation.totalRows ?? 0,
        dryRun,
      });
      toast[dryRun.skipped > 0 ? "warning" : "success"](
        dryRun.skipped > 0 ? `الفحص اكتشف ${dryRun.skipped} تعارضًا قبل الاسترجاع` : "فحص النسخة اكتمل ولا توجد تعارضات معروفة",
      );
      loadBackupOperations();
    } finally {
      setBusy(null);
    }
  };

  const run = async (
    key: string,
    fn: () => Promise<unknown>,
    ok: string,
    audit?: { action: AuditActionType; title: string; severity?: AuditSeverity; details?: string },
  ) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      if (audit) {
        try {
          await recordAuditLog({
            action: audit.action,
            module: "settings",
            severity: audit.severity ?? "info",
            title: audit.title,
            details: audit.details,
          });
        } catch {
          // Audit is best-effort — never block the user flow
        }
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
      loadBackupOperations();
    }
  };

  // Phase 0 (#15): audited restore with explicit confirmation
  const confirmRestore = async () => {
    if (!restorePreview || busy !== null) return;
    // Phase 2 (#15): fresh manager-PIN re-auth before writing
    if (!(await ensureReauth())) return;
    setBusy("restore");
    try {
      const report = await restoreJsonBackup(restorePreview.payload);
      toast.success(
        `تم الاسترجاع: ${report.inserted} سجل، وتم تخطي ${report.skipped} سجل`,
      );
      if ((report.skippedDetails?.length ?? 0) > 0) {
        toast.warning("تفاصيل السجلات المتخطاة", {
          description: report.skippedDetails
            ?.slice(0, 3)
            .map((item) => `${TABLE_LABELS[item.table] ?? item.table}${item.key ? ` (${item.key})` : ""}: ${item.reason}`)
            .join(" • "),
        });
      }
      if (report.failed.length > 0)
        toast.error(`تعذر استرجاع ${report.failed.length} سجل`);
      try {
        await recordAuditLog({
          action: "BACKUP_RESTORE",
          module: "settings",
          severity: "warning",
          title: "استرجاع نسخة احتياطية من ملف JSON",
          details: `جداول: ${restorePreview.tableCount}، مسترجعة: ${report.inserted}، متخطاة: ${report.skipped}، فاشلة: ${report.failed.length}${
            (restorePreview.payload as { exportedBy?: string | null })?.exportedBy
              ? `، المصدّر الأصلي: ${(restorePreview.payload as { exportedBy?: string }).exportedBy}`
              : ""
          }`,
        });
      } catch {
        // best-effort
      }
      load();
      loadBackupOperations();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "تعذر استرجاع النسخة");
    } finally {
      setBusy(null);
      setRestorePreview(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2 animate-[fade-in_0.3s_ease-out]">
      <div className="grid gap-6 h-fit">
        <Section
          icon={<Clock className="w-5 h-5 text-primary" />}
          title="النسخ الاحتياطي التلقائي"
          hint="ينشئ التطبيق ملف JSON تلقائيًا عند استحقاق الموعد، ثم ينزّله على جهازك للحفظ خارج التطبيق."
        >
          <div className="grid gap-4">
            <Field label="تكرار النسخ الاحتياطي التلقائي">
              <Select
                value={form.autoBackupFrequency ?? "weekly"}
                onValueChange={(v) => {
                  set("autoBackupFrequency", v as AutoBackupFrequency);
                  toast.success("تم تحديث دورية النسخ الاحتياطي");
                }}
              >
                <SelectTrigger className="h-11 rounded-2xl bg-foreground/[0.03] border-foreground/10 focus:bg-background transition-all font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="weekly">نسخ أسبوعي (موصى به لحماية البيانات)</SelectItem>
                  <SelectItem value="monthly">نسخ شهري (نهاية كل دورة محاسبية)</SelectItem>
                  <SelectItem value="off">إيقاف النسخ التلقائي</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <div className="rounded-2xl bg-foreground/[0.02] border border-foreground/5 p-3.5 text-xs text-muted-foreground leading-relaxed">
              {form.autoBackupFrequency === "off" ? (
                <span>
                  ⚠️ النسخ التلقائي معطل حالياً. نوصي بتفعيل النسخ الأسبوعي أو الشهري لضمان حفظ بياناتك بانتظام.
                </span>
              ) : (
                <span>
                  💡 سينزّل النظام نسخة JSON تلقائيًا كل{" "}
                  <strong className="text-foreground">
                    {form.autoBackupFrequency === "weekly" ? "أسبوع" : "شهر"}
                  </strong>{" "}
                  لحفظها على جهازك المحلي بأمان. يجب فتح التطبيق مرة واحدة على الأقل بعد موعد النسخ.
                </span>
              )}
            </div>
            <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-bold text-muted-foreground">حالة آخر نسخة</span>
                <span className={localBackupStatus?.status === "success" ? "text-emerald-500 font-black" : localBackupStatus?.status === "failed" ? "text-danger font-black" : "text-muted-foreground font-bold"}>
                  {!localBackupStatus ? "لا توجد نسخة مسجلة" : localBackupStatus.status === "success" ? "ناجحة" : "فاشلة"}
                </span>
              </div>
              {localBackupStatus?.created_at && (
                <div className="mt-1 text-muted-foreground">
                  {new Date(localBackupStatus.created_at).toLocaleString("ar-EG")}
                  {localBackupStatus.error_message ? ` — ${localBackupStatus.error_message}` : ""}
                </div>
              )}
            </div>
            <div className="grid gap-2 rounded-2xl border border-primary/15 bg-primary/[0.03] p-3.5">
              <Field label="كلمة مرور تشفير النسخة">
                <Input
                  type="password"
                  value={backupPassword}
                  onChange={(event) => setBackupPassword(event.target.value)}
                  placeholder="مطلوبة لتشفير النسخة قبل الرفع"
                  className="h-10 rounded-xl bg-background/40"
                />
              </Field>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                سيتم ضغط النسخة وتشفيرها بـ AES-GCM قبل التنزيل والتخزين السحابي. لا يمكن استعادة نسخة مشفرة بدون كلمة المرور.
              </p>
              <Field label="الاحتفاظ بالنسخ السحابية">
                <Select value={String(retentionDays)} onValueChange={async (value) => {
                  const days = Number(value);
                  setRetentionDays(days);
                  await setBackupRetentionDays(days).then(() => deleteExpiredBackupArchives(days)).catch((error) => toast.error(error instanceof Error ? error.message : "تعذر حفظ سياسة الاحتفاظ"));
                }}>
                  <SelectTrigger className="h-10 rounded-xl bg-background/40"><SelectValue /></SelectTrigger>
                  <SelectContent dir="rtl">
                    <SelectItem value="7">7 أيام</SelectItem>
                    <SelectItem value="30">30 يومًا</SelectItem>
                    <SelectItem value="90">90 يومًا</SelectItem>
                    <SelectItem value="365">سنة</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {backupProgress > 0 && backupProgress < 100 && (
                <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                  <div className="h-full bg-primary transition-all" style={{ width: `${backupProgress}%` }} />
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px]">
                <span className={getBackupSyncStatus().ready ? "text-emerald-500 font-bold" : "text-amber-500 font-bold"}>
                  {getBackupSyncStatus().ready ? "المزامنة مكتملة" : getBackupSyncStatus().message}
                </span>
              </div>
            </div>
          </div>
        </Section>

        <Section
          icon={<Database className="w-5 h-5" />}
          title="ملخص حجم السجلات"
          hint="عدد السجلات المخزنة والمسجلة في قاعدة البيانات السحابية."
        >
          <div className="grid grid-cols-2 gap-2.5">
            {Object.entries(TABLE_LABELS).map(([key, label]) => (
              <div
                key={key}
                className="rounded-2xl bg-foreground/[0.03] border border-foreground/5 p-3.5 flex items-center justify-between transition-all hover:bg-foreground/[0.05]"
              >
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  {label}
                </span>
                <span className="text-sm font-black tabular-nums text-primary">
                  {counts ? fmt(counts[key] ?? 0) : "…"}
                </span>
              </div>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-4 gap-2 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground"
            onClick={load}
          >
            <RotateCcw className="w-3.5 h-3.5" /> تحديث الإحصائيات
          </Button>
        </Section>
      </div>

      <div className="grid gap-6 h-fit">
        <Section
          icon={<FileSpreadsheet className="w-5 h-5 text-emerald-500" />}
          title="النسخ الاحتياطي والمراجعة المحاسبية"
          hint="تصدير وتنزيل كافة بياناتك أو كشف الحركة المحاسبية في ملفات Excel و JSON."
        >
          <div className="grid gap-2.5">
            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] p-3 text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
              ⚠️ ملف Excel مخصص للعرض والتقارير فقط ولا يمكن استخدامه لاسترجاع البيانات. استخدم «نسخة كاملة JSON» للاستعادة.
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                className="h-11 gap-2 rounded-2xl bg-foreground/5 hover:bg-foreground/10 border-none transition-all font-bold text-xs"
                disabled={busy !== null}
                onClick={() => {
                  setBackupProgress(1);
                  return run("json", () => downloadJsonBackup(backupPassword, (value) => setBackupProgress(value), retentionDays), "تم ضغط وتشفير ورفع النسخة الاحتياطية (JSON)", {
                    action: "BACKUP_EXPORT",
                    title: "تنزيل نسخة احتياطية كاملة (JSON)",
                  });
                }}
              >
                <FileJson className="w-4 h-4 opacity-70" /> نسخة كاملة JSON
              </Button>
              <Button
                variant="secondary"
                className="h-11 gap-2 rounded-2xl bg-foreground/5 hover:bg-foreground/10 border-none transition-all font-bold text-xs"
                disabled={busy !== null}
                onClick={() =>
                  run("xlsx", downloadExcelBackup, "تم تنزيل ملف Excel الشامل", {
                    action: "BACKUP_EXPORT",
                    title: "تنزيل ملف Excel مجمّع",
                  })
                }
              >
                <FileSpreadsheet className="w-4 h-4 opacity-70 text-emerald-500" /> ملف Excel مجمّع
              </Button>
            </div>
            <Button
              variant="outline"
              className="h-11 gap-2 rounded-2xl border-primary/20 bg-primary/[0.04] font-bold text-xs"
              disabled={busy !== null}
              onClick={() => run("backend-backup", () => createBackendBackup(retentionDays), "تم إنشاء نسخة كبيرة من الخادم وتخزينها سحابيًا", { action: "BACKUP_EXPORT", title: "نسخة احتياطية كبيرة من الخادم" })}
            >
              <Database className="w-4 h-4" /> نسخة كبيرة من الخادم
            </Button>

            <Button
              variant="outline"
              className="h-11 gap-2 rounded-2xl border-emerald-500/20 bg-emerald-500/[0.04] hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold text-xs"
              disabled={busy !== null}
              onClick={() =>
                run("audit", downloadAccountingAuditLog, "تم تنزيل كشف المراجعة المحاسبية باللغة العربية", {
                  action: "BACKUP_EXPORT",
                  title: "تنزيل كشف المراجعة المحاسبية",
                })
              }
            >
              <FileSpreadsheet className="w-4 h-4" /> كشف المراجعة المحاسبية الشامل (Arabic Audit Log)
            </Button>

            <input
              ref={setRestoreInput}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                try {
                  const payload = await (async () => {
                    const text = await file.text();
                    try { return await import("@/lib/backup-crypto").then(({ decodeBackupFile }) => decodeBackupFile(text, backupPassword)); }
                    catch { return JSON.parse(text); }
                  })();
                  await prepareRestore(payload);
                } catch (error: unknown) {
                  toast.error(error instanceof Error ? error.message : "تعذر قراءة ملف النسخة");
                  setBusy(null);
                }
              }}
            />
            <Button
              variant="outline"
              className="h-11 gap-2 rounded-2xl font-bold text-xs"
              disabled={busy !== null}
              onClick={() => restoreInput?.click()}
            >
              <Upload className="w-4 h-4" /> استرجاع بيانات من ملف JSON
            </Button>
            {backupArchives.length > 0 && (
              <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-black">
                  <span>النسخ السحابية السابقة</span>
                  <Button variant="ghost" size="sm" className="h-7 rounded-lg text-[10px]" onClick={() => listBackupArchives(8).then(setBackupArchives).catch(() => undefined)}>تحديث</Button>
                </div>
                <div className="grid gap-1.5">
                  {backupArchives.map((archive) => (
                    <div key={archive.id} className="flex items-center justify-between gap-2 rounded-xl bg-foreground/[0.03] px-2.5 py-2 text-[10px]">
                      <span className="text-muted-foreground">{new Date(archive.created_at).toLocaleString("ar-EG")}</span>
                      <span className={archive.encrypted ? "text-emerald-500" : "text-amber-500"}>{archive.encrypted ? "مشفرة" : "غير مشفرة"}</span>
                      <Button variant="ghost" size="sm" className="h-7 rounded-lg text-[10px]" disabled={busy !== null} onClick={async () => {
                        setBusy("cloud-restore");
                        try { await prepareRestore(await downloadStoredBackup(archive, backupPassword)); }
                        catch (error) { toast.error(error instanceof Error ? error.message : "تعذر قراءة النسخة السحابية"); }
                        finally { setBusy(null); }
                      }}>فحص واستعادة</Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {backupOperations.length > 0 && (
              <div className="mt-2 rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-black">آخر عمليات النسخ والاسترجاع</span>
                  <Button variant="ghost" size="sm" className="h-7 rounded-lg text-[10px]" onClick={loadBackupOperations}>
                    <RotateCcw className="ml-1 h-3 w-3" /> تحديث
                  </Button>
                </div>
                <div className="grid gap-1.5">
                  {backupOperations.slice(0, 5).map((operation) => (
                    <div key={operation.id ?? `${operation.operation_type}-${operation.created_at}`} className="flex items-center justify-between gap-2 rounded-xl bg-foreground/[0.03] px-2.5 py-2 text-[10px]">
                      <span className={operation.status === "success" ? "text-emerald-500 font-bold" : "text-danger font-bold"}>
                        {operation.status === "success" ? "ناجحة" : "فاشلة"}
                      </span>
                      <span className="text-muted-foreground">
                        {operation.operation_type === "dry_run" ? "فحص استرجاع" : operation.operation_type === "restore" ? "استرجاع" : operation.operation_type === "export_excel" ? "تصدير Excel" : operation.operation_type === "auto_export" ? "نسخ تلقائي" : "تصدير JSON"}
                      </span>
                      <span className="text-muted-foreground">{operation.created_at ? new Date(operation.created_at).toLocaleString("ar-EG") : ""}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Section>

        {/* العمليات الانتقائية ومنطقة الخطر */}
        <Section
          icon={<ShieldAlert className="w-5 h-5 text-danger" />}
          title="التصفير الانتقائي ومنطقة الخطر"
          hint="إجراءات حساسة لتصفير الأرصدة أو مسح البيانات."
        >
          <div className="grid gap-2.5">
            <div className="grid sm:grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-10 gap-2 rounded-xl text-amber-600 dark:text-amber-400 border-amber-500/20 bg-amber-500/[0.02] hover:bg-amber-500/10 font-bold text-xs"
                onClick={() => setSelectiveResetType("stock")}
              >
                <RefreshCw className="w-3.5 h-3.5" /> تصفير كميات المخزون لـ 0
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-10 gap-2 rounded-xl text-amber-600 dark:text-amber-400 border-amber-500/20 bg-amber-500/[0.02] hover:bg-amber-500/10 font-bold text-xs"
                onClick={() => setSelectiveResetType("balances")}
              >
                <RefreshCw className="w-3.5 h-3.5" /> تصفير أرصدة العملاء الافتتاحية
              </Button>
            </div>

            <Button
              variant="outline"
              className="h-11 w-full gap-2 rounded-2xl text-danger border-danger/20 bg-danger/[0.02] hover:bg-danger/10 font-black text-xs transition-all"
              onClick={() => {
                setConfirmText("");
                setConfirmOpen(true);
              }}
            >
              <Trash2 className="w-4 h-4" /> مسح كافة البيانات نهائياً (Factory Reset)
            </Button>
          </div>
        </Section>
      </div>

      {/* مودال تأكيد التصفير الانتقائي */}
      <AlertDialog open={selectiveResetType !== null} onOpenChange={(v) => !v && setSelectiveResetType(null)}>
        <AlertDialogContent dir="rtl" className="rounded-[2.5rem] p-6 max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right text-lg font-black">
              {selectiveResetType === "stock"
                ? "تأكيد تصفير كميات المخزون؟"
                : "تأكيد تصفير الأرصدة الافتتاحية؟"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right text-xs leading-relaxed text-muted-foreground">
              {selectiveResetType === "stock"
                ? "سيتم ضبط رصيد جميع أصناف المخزن ليكون 0 دون حذف المنتجات نفسها."
                : "سيتم تصفير الأرصدة الافتتاحية لجميع العملاء المسجلين."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 gap-2">
            <AlertDialogCancel className="rounded-xl font-bold">إلغاء</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-amber-500 text-black font-black"
              onClick={async () => {
                if (selectiveResetType === "stock") {
                  await run("reset-stock", resetInventoryStock, "تم تصفير كميات المخزون بنجاح", {
                    action: "DATA_RESET",
                    severity: "warning",
                    title: "تصفير كميات المخزون لـ 0",
                  });
                } else if (selectiveResetType === "balances") {
                  await run("reset-balances", resetCustomerOpeningBalances, "تم تصفير الأرصدة الافتتاحية", {
                    action: "DATA_RESET",
                    severity: "warning",
                    title: "تصفير الأرصدة الافتتاحية للعملاء",
                  });
                }
                setSelectiveResetType(null);
                load();
              }}
            >
              تأكيد التصفير
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* مودال تأكيد الاسترجاع (Phase 0 #15) */}
      <AlertDialog
        open={restorePreview !== null}
        onOpenChange={(v) => {
          if (!v && busy === null) {
            setRestorePreview(null);
            setPin("");
          }
        }}
      >
        <AlertDialogContent dir="rtl" className="rounded-[2.5rem] p-6 max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right text-lg font-black">
              تأكيد استرجاع النسخة الاحتياطية؟
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right text-xs leading-relaxed text-muted-foreground">
              الملف يحتوي على{" "}
              <strong className="text-foreground">{restorePreview?.tableCount ?? 0} جدول</strong> و{" "}
              <strong className="text-foreground">{restorePreview?.totalRows ?? 0} سجل</strong>.
              <br />
              سيتم دمج البيانات في حسابك الحالي — البيانات الموجودة لن تُستبدل،
              ولن تُستورد أي بيانات ملكية من حساب آخر.
              <br />
              <br />
              نتيجة الفحص المسبق: {" "}
              <strong className={restorePreview?.dryRun?.skipped ? "text-amber-500" : "text-emerald-500"}>
                {restorePreview?.dryRun?.skipped ?? 0} تعارض
              </strong>
              {(restorePreview?.dryRun?.skippedDetails?.length ?? 0) > 0 && (
                <span className="block mt-2 rounded-xl bg-amber-500/[0.08] p-2 text-amber-700 dark:text-amber-300">
                  {restorePreview?.dryRun?.skippedDetails?.slice(0, 5).map((item, index) => (
                    <span key={`${item.table}-${item.key}-${index}`} className="block">
                      • {TABLE_LABELS[item.table] ?? item.table}{item.key ? ` (${item.key})` : ""}: {item.reason}
                    </span>
                  ))}
                  {(restorePreview?.dryRun?.skippedDetails?.length ?? 0) > 5 && <span className="block mt-1">… توجد تعارضات أخرى في سجل العمليات</span>}
                </span>
              )}
              <br />
              <br />
              أدخل <strong className="text-foreground">PIN المدير</strong> للتأكيد
              (صالح لمدة 10 دقائق).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="PIN المدير"
            className="h-12 rounded-2xl bg-foreground/[0.03] text-center font-bold tracking-widest"
          />
          <AlertDialogFooter className="mt-4 gap-2">
            <AlertDialogCancel className="rounded-xl font-bold" disabled={busy !== null}>
              إلغاء
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-primary font-black"
              disabled={busy !== null}
              onClick={confirmRestore}
            >
              {busy === "restore" ? "جاري الاسترجاع…" : "تأكيد الاسترجاع"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* مودال المسح الشامل */}
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(v) => {
          setConfirmOpen(v);
          if (!v) setPin("");
        }}
      >
        <AlertDialogContent
          dir="rtl"
          className="rounded-[2.5rem] border-danger/10 bg-card/95 backdrop-blur-2xl p-8 max-w-lg shadow-2xl"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right text-2xl font-black tracking-tight text-danger">
              حذف كل البيانات بشكل نهائي؟
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right text-sm leading-relaxed">
              هذا الإجراء سيقوم بمسح كافة الفواتير، العملاء، الموردين، والمخزون بشكل نهائي لا رجعة فيه.
              <br />
              <br />
              لتأكيد الحذف النهائي، يرجى كتابة كلمة <strong className="text-foreground">حذف</strong> في الحقل أدناه،
              ثم إدخال <strong className="text-foreground">PIN المدير</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="اكتب حذف هنا"
            className="h-12 rounded-2xl bg-foreground/[0.03] border-danger/20 focus:border-danger transition-all text-center font-bold"
          />
          <Input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="PIN المدير"
            className="h-12 rounded-2xl bg-foreground/[0.03] border-danger/20 focus:border-danger transition-all text-center font-bold tracking-widest"
          />
          <AlertDialogFooter className="mt-6 gap-3 sm:justify-end">
            <AlertDialogCancel className="rounded-2xl border-none hover:bg-foreground/5 h-12 px-6 font-bold">
              إلغاء
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={confirmText.trim() !== "حذف" || busy !== null}
              className="rounded-2xl bg-danger h-12 px-8 font-black text-white transition-all hover:bg-danger/90 hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-danger/20"
              onClick={async () => {
                // Phase 2 (#15): fresh manager-PIN re-auth before wiping
                if (!(await ensureReauth())) return;
                await run("wipe", wipeAllData, "تم حذف جميع بيانات النشاط بنجاح", {
                  action: "DATA_WIPE",
                  severity: "critical",
                  title: "مسح كافة البيانات نهائياً (Factory Reset)",
                });
                setConfirmOpen(false);
                load();
              }}
            >
              حذف نهائي
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
