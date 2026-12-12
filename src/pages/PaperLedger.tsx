import { AppShell } from "@/components/AppShell";
import { PageTransition } from "@/components/PageTransition";
import { PageHeader } from "@/components/PageHeader";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { DatePickerField } from "@/components/DatePickerField";
import { useDB, db, fmt, type Customer } from "@/lib/store";
import { getCustomerCode } from "@/lib/customer-utils";
import { cairoToday, isoToDDMMYYYY } from "@/lib/date-utils";
import { useNavigate } from "@/lib/router-compat";
import { toast } from "sonner";
import { ArrowRight, BookOpen, CalendarDays, Check, Clipboard, Eye, FileDown, FileSpreadsheet, Link2, LockKeyhole, Pencil, Plus, Search, Share2, Trash2, UserRound, WalletCards, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";

const today = cairoToday;
const LAST_PAPER_LEDGER_OPERATION_DATE_KEY = "paper-ledger:last-operation-date";
type LedgerPeriod = "6" | "12" | "year" | "all" | "custom";
type PaperProductDraft = { id: string; productName: string; acquiredDate: string; quantity: string; purchaseUnitAmount: string; saleUnitAmount: string };

function readableShareError(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const message = typeof candidate.message === "string" ? candidate.message : "";
    const details = typeof candidate.details === "string" ? candidate.details : "";
    const hint = typeof candidate.hint === "string" ? candidate.hint : "";
    const code = typeof candidate.code === "string" ? ` (${candidate.code})` : "";
    return [message, details, hint].filter(Boolean).join(" — ") + code || fallback;
  }
  return fallback;
}

function normalizeShareSlug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}

function paperLedgerPeriodRange(period: LedgerPeriod, selectedYear: string, customFrom: string, customTo: string): [string | null, string | null] {
  const end = today();
  if (period === "all") return [null, end];
  if (period === "year") return [`${selectedYear}-01-01`, `${selectedYear}-12-31`];
  if (period === "custom") return [customFrom || null, customTo || end];
  const endDate = new Date(`${end}T12:00:00`);
  endDate.setDate(1);
  endDate.setMonth(endDate.getMonth() - (Number(period) - 1));
  const from = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, "0")}-01`;
  return [from, end];
}

function getLastPaperLedgerOperationDate() {
  if (typeof window === "undefined") return today();
  return window.localStorage.getItem(LAST_PAPER_LEDGER_OPERATION_DATE_KEY) || today();
}

function profitOnCostPercentage(purchaseTotal: number, profitAmount: number) {
  return purchaseTotal > 0 ? (profitAmount / purchaseTotal) * 100 : 0;
}

function persistCustomerInUrl(customerId: string | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (customerId) url.searchParams.set("customerId", customerId);
  else url.searchParams.delete("customerId");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export default function PaperLedgerPage() {
  const data = useDB();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const searchSequence = useRef(0);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("customerId");
  });
  const [paidDate, setPaidDate] = useState(getLastPaperLedgerOperationDate);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [productRows, setProductRows] = useState<PaperProductDraft[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [timelineHasMore, setTimelineHasMore] = useState(false);
  const [loadingMoreTimeline, setLoadingMoreTimeline] = useState(false);
  const [ledgerSummary, setLedgerSummary] = useState<any | null>(null);
  const [legacyInstallments, setLegacyInstallments] = useState<any[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [voidDialogRecord, setVoidDialogRecord] = useState<any | null>(null);
  const [voidReason, setVoidReason] = useState("تم تسجيل السداد بالخطأ");
  const [restoreDialogRecord, setRestoreDialogRecord] = useState<any | null>(null);
  const [operationId, setOperationId] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [formStep, setFormStep] = useState<1 | 2 | 3 | 4>(1);
  const [period, setPeriod] = useState<LedgerPeriod>("12");
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [customFrom, setCustomFrom] = useState(() => `${new Date().getFullYear()}-01-01`);
  const [customTo, setCustomTo] = useState(today);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareExpiry, setShareExpiry] = useState<"quarter-hour" | "hour" | "day" | "two-days" | "month" | "six-months" | "year" | "never">("day");
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareExpiresAt, setShareExpiresAt] = useState<string | null>(null);
  const [shareMaxViews, setShareMaxViews] = useState<"unlimited" | "1" | "5" | "10">("unlimited");
  const [sharePin, setSharePin] = useState("");
  const [shareHasPin, setShareHasPin] = useState(false);
  const [shareViewCount, setShareViewCount] = useState(0);
  const [shareAccessLog, setShareAccessLog] = useState<any[]>([]);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareSlug, setShareSlug] = useState("");
  const [shareSlugDraft, setShareSlugDraft] = useState("");
  const [shareAccessExpanded, setShareAccessExpanded] = useState(false);
  const [sharePinEditing, setSharePinEditing] = useState(false);
  const [sharePinConfirm, setSharePinConfirm] = useState("");
  const [shareRevokeConfirm, setShareRevokeConfirm] = useState(false);
  const [shareEditingSettings, setShareEditingSettings] = useState(false);

  const selectedCustomer = data.customers.find((customer) => customer.id === selectedCustomerId)
    ?? customerResults.find((customer) => customer.id === selectedCustomerId)
    ?? null;

  const shareUrl = shareToken && typeof window !== "undefined"
    ? `${window.location.origin}/paper-ledger-share/${encodeURIComponent(shareSlug || shareToken)}`
    : "";

  const shareExpiryDate = (preset: typeof shareExpiry) => {
    if (preset === "never") return null;
    const minutes: Record<Exclude<typeof shareExpiry, "never">, number> = {
      "quarter-hour": 15,
      hour: 60,
      day: 24 * 60,
      "two-days": 2 * 24 * 60,
      month: 30 * 24 * 60,
      "six-months": 180 * 24 * 60,
      year: 365 * 24 * 60,
    };
    return new Date(Date.now() + minutes[preset] * 60_000).toISOString();
  };

  const shareExpiryPresetFromDate = (expiresAt: string | null): typeof shareExpiry => {
    if (!expiresAt) return "never";
    const remainingMinutes = Math.max(1, (new Date(expiresAt).getTime() - Date.now()) / 60_000);
    if (remainingMinutes <= 30) return "quarter-hour";
    if (remainingMinutes <= 90) return "hour";
    if (remainingMinutes <= 36 * 60) return "day";
    if (remainingMinutes <= 4 * 24 * 60) return "two-days";
    if (remainingMinutes <= 45 * 24 * 60) return "month";
    if (remainingMinutes <= 240 * 24 * 60) return "six-months";
    return "year";
  };

  const openShareDialog = async () => {
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    setShareOpen(true);
    setShareCopied(false);
    setShareLoading(true);
    setShareToken(null);
    setShareSlug("");
    setShareSlugDraft("");
    setShareExpiresAt(null);
    setShareHasPin(false);
    setShareViewCount(0);
    setShareAccessLog([]);
    setShareAccessExpanded(false);
    setSharePinEditing(false);
    setSharePin("");
    setSharePinConfirm("");
    setShareEditingSettings(false);
    try {
      const current = await db.getPaperLedgerShareSettingsV4(selectedCustomer.id);
      setShareToken(current?.token ?? null);
      setShareSlug(current?.share_slug ?? "");
      setShareSlugDraft(current?.share_slug ?? "");
      setShareExpiresAt(current?.expires_at ?? null);
      setShareExpiry(shareExpiryPresetFromDate(current?.expires_at ?? null));
      setShareMaxViews(current?.max_views ? String(current.max_views) as typeof shareMaxViews : "unlimited");
      setShareHasPin(Boolean(current?.has_pin));
      setShareViewCount(Number(current?.view_count ?? 0));
    } catch (error) {
      console.error("[paper-ledger-share] load active token failed", error);
      const message = readableShareError(error, "تعذر تحميل حالة رابط المشاركة");
      const readRpcUnavailable = /get_paper_ledger_share_token_v4|PGRST202|schema cache/i.test(message);
      if (!readRpcUnavailable) toast.error(message || "تعذر تحميل حالة رابط المشاركة");
    } finally {
      setShareLoading(false);
    }
    try {
      const accessLog = await db.getPaperLedgerShareAccessLogV4(selectedCustomer.id);
      setShareAccessLog(accessLog);
    } catch (error) {
      // The access log is optional for displaying the active link. Keep the link usable
      // when the access-log migration has not been applied yet.
      console.warn("[paper-ledger-share] access log unavailable", error);
    }
  };

  const generateShareLink = async () => {
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    if (sharePin.trim() !== sharePinConfirm.trim()) return toast.error("رمزا PIN غير متطابقين");
    if (sharePin.trim() && sharePin.trim().length < 4) return toast.error("رمز PIN يجب أن يكون 4 أرقام على الأقل");
    try {
      setShareBusy(true);
      const result = await db.createPaperLedgerShareTokenV4({
        customerId: selectedCustomer.id,
        expiresAt: shareExpiryDate(shareExpiry),
        maxViews: shareMaxViews === "unlimited" ? null : Number(shareMaxViews),
        pin: sharePin.trim() || null,
      });
      setShareToken(result?.token ?? null);
      const generatedSlug = normalizeShareSlug(shareSlugDraft) || `ledger-${String(result?.token ?? "").replaceAll("-", "").slice(0, 12)}`;
      const slugResult = result?.token ? await db.updatePaperLedgerShareSlugV4(result.token, generatedSlug) : null;
      setShareSlug(slugResult?.share_slug ?? generatedSlug);
      setShareSlugDraft(slugResult?.share_slug ?? generatedSlug);
      setShareExpiresAt(result?.expires_at ?? null);
      setShareHasPin(Boolean(sharePin.trim()));
      setShareViewCount(Number(result?.view_count ?? 0));
      setSharePin("");
      setSharePinConfirm("");
      setShareCopied(false);
      toast.success("تم إنشاء رابط مشاركة الحساب");
    } catch (error) {
      toast.error(readableShareError(error, "تعذر إنشاء رابط المشاركة"));
    } finally {
      setShareBusy(false);
    }
  };

  const revokeShareLink = async () => {
    if (!shareToken) return;
    try {
      setShareBusy(true);
      await db.revokePaperLedgerShareTokenV4(shareToken);
      setShareToken(null);
      setShareExpiresAt(null);
      setShareHasPin(false);
      setShareViewCount(0);
      setShareAccessLog([]);
      setShareCopied(false);
      toast.success("تم إيقاف صلاحية الرابط");
    } catch (error) {
      toast.error(`تعذر إيقاف رابط المشاركة: ${readableShareError(error, "خطأ غير معروف")}`);
    } finally {
      setShareBusy(false);
    }
  };

  const updateSharePin = async () => {
    if (!shareToken) return;
    if (sharePin.trim() !== sharePinConfirm.trim()) return toast.error("رمزا PIN غير متطابقين");
    if (sharePin.trim() && sharePin.trim().length < 4) return toast.error("رمز PIN يجب أن يكون 4 أرقام على الأقل");
    try {
      setShareBusy(true);
      const result = await db.updatePaperLedgerShareTokenV4({
        token: shareToken,
        expiresAt: shareExpiresAt,
        maxViews: shareMaxViews === "unlimited" ? null : Number(shareMaxViews),
        pin: sharePin.trim() || null,
        keepPin: false,
      });
      setShareHasPin(Boolean(result?.has_pin));
      setSharePin("");
      setSharePinConfirm("");
      setSharePinEditing(false);
      toast.success(result?.has_pin ? "تم تغيير رمز PIN" : "تمت إزالة حماية PIN");
    } catch (error) {
      toast.error(readableShareError(error, "تعذر تحديث رمز PIN"));
    } finally {
      setShareBusy(false);
    }
  };

  const saveShareSettings = async () => {
    if (!shareToken) return;
    try {
      setShareBusy(true);
      const result = await db.updatePaperLedgerShareTokenV4({
        token: shareToken,
        expiresAt: shareExpiryDate(shareExpiry),
        maxViews: shareMaxViews === "unlimited" ? null : Number(shareMaxViews),
        keepPin: true,
      });
      setShareExpiresAt(result?.expires_at ?? null);
      setShareViewCount(Number(result?.view_count ?? shareViewCount));
      const normalizedSlug = normalizeShareSlug(shareSlugDraft);
      if (normalizedSlug && normalizedSlug !== shareSlug) {
        const slugResult = await db.updatePaperLedgerShareSlugV4(shareToken, normalizedSlug);
        setShareSlug(slugResult?.share_slug ?? normalizedSlug);
        setShareSlugDraft(slugResult?.share_slug ?? normalizedSlug);
      }
      setShareEditingSettings(false);
      toast.success("تم حفظ إعدادات الرابط");
    } catch (error) {
      toast.error(readableShareError(error, "تعذر حفظ إعدادات الرابط"));
    } finally {
      setShareBusy(false);
    }
  };

  const copyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      toast.success("تم نسخ الرابط");
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      toast.error("تعذر نسخ الرابط تلقائيًا");
    }
  };

  const openShareLink = () => {
    if (!shareUrl) return;
    window.open(shareUrl, "_blank", "noopener,noreferrer");
  };

  useEffect(() => {
    if (!selectedCustomerId) persistCustomerInUrl(null);
  }, [selectedCustomerId]);

  useEffect(() => {
    const requestId = ++searchSequence.current;
    const timer = window.setTimeout(async () => {
      try {
        const result = await db.searchCustomersForPaperLedger(query, 12, 0);
        if (requestId === searchSequence.current) setCustomerResults(result);
      } catch (error) {
        if (requestId === searchSequence.current) {
          setCustomerResults([]);
          console.error("[paper-ledger] customer search failed", error);
        }
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  const filteredCustomers = customerResults;

  const productSummary = useMemo(() => productRows.reduce((summary, row) => {
    const quantity = Number(row.quantity) || 0;
    const purchaseTotal = quantity * (Number(row.purchaseUnitAmount) || 0);
    const saleTotal = quantity * (Number(row.saleUnitAmount) || 0);
    summary.purchaseTotal += purchaseTotal;
    summary.saleTotal += saleTotal;
    return summary;
  }, { purchaseTotal: 0, saleTotal: 0 }), [productRows]);
  const productProfit = productSummary.saleTotal - productSummary.purchaseTotal;
  const productProfitPercentage = profitOnCostPercentage(productSummary.purchaseTotal, productProfit);

  const loadRecords = async (customer: Customer | null) => {
    if (!customer) { setRecords([]); setTimeline([]); setTimelineHasMore(false); setLedgerSummary(null); setLegacyInstallments([]); return; }
    setLoadingRecords(true);
    try {
      const [details, timelinePage, summary] = await Promise.all([
        db.getCustomerPaperLedger(customer.id),
        db.getCustomerPaperLedgerTimelinePage(customer.id, 50, 0),
        db.getCustomerPaperLedgerSummary(customer.id, ...paperLedgerPeriodRange(period, selectedYear, customFrom, customTo)),
      ]);
      setRecords(details.paperPayments ?? []);
      setTimeline(timelinePage.items);
      setTimelineHasMore(timelinePage.hasMore);
      setLedgerSummary(summary);
      setLegacyInstallments(details.legacyInstallments ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تحميل سجل الدفتر الورقي");
    } finally {
      setLoadingRecords(false);
    }
  };

  useEffect(() => { void loadRecords(selectedCustomer); }, [selectedCustomerId, selectedCustomer?.id, period, selectedYear, customFrom, customTo]);

  const loadMoreTimeline = async () => {
    if (!selectedCustomer || loadingMoreTimeline || !timelineHasMore) return;
    setLoadingMoreTimeline(true);
    try {
      const page = await db.getCustomerPaperLedgerTimelinePage(selectedCustomer.id, 50, timeline.length);
      setTimeline((current) => [...current, ...page.items]);
      setTimelineHasMore(page.hasMore);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تحميل المزيد من السجل");
    } finally {
      setLoadingMoreTimeline(false);
    }
  };

  const voidRecord = async (record: any) => {
    const paymentId = record.eventType === "product" ? record.paymentId : record.id;
    if (!paymentId) return toast.error("تعذر تحديد العملية المرتبطة");
    setVoidReason("تم تسجيل السداد بالخطأ");
    setVoidDialogRecord({ ...record, paymentId });
  };

  const confirmVoidRecord = async () => {
    if (!voidDialogRecord || !voidReason.trim()) return toast.error("سبب الإلغاء مطلوب");
    try {
      setVoidingId(voidDialogRecord.paymentId);
      await db.voidCustomerLegacyPaperPayment(voidDialogRecord.paymentId, voidReason.trim());
      toast.success("تم إلغاء السداد مع الاحتفاظ بسجله");
      setVoidDialogRecord(null);
      await loadRecords(selectedCustomer);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر إلغاء السداد");
    } finally {
      setVoidingId(null);
    }
  };

  const restoreRecord = async (record: any) => {
    setRestoreDialogRecord(record);
  };

  const confirmRestoreRecord = async () => {
    if (!restoreDialogRecord) return;
    try {
      const paymentId = restoreDialogRecord.paymentId ?? restoreDialogRecord.id;
      setVoidingId(paymentId);
      await db.restoreCustomerLegacyPaperPayment(paymentId);
      toast.success("تم استرجاع السداد والمنتجات المرتبطة به");
      setRestoreDialogRecord(null);
      await loadRecords(selectedCustomer);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر استرجاع السداد");
    } finally {
      setVoidingId(null);
    }
  };

  const editRecord = (event: any) => {
    const paymentId = event.eventType === "product" ? event.paymentId : event.id;
    const record = records.find((item) => item.id === paymentId);
    if (!record || record.voided) return toast.error("لا يمكن تعديل سجل ملغى");
    setEditingPaymentId(paymentId);
    setPaidDate(record.paidDate);
    setAmount(record.amount > 0 ? String(record.amount) : "");
    setNotes(record.notes ?? "");
    setProductRows((record.items ?? []).map((item: any) => ({
      id: item.id ?? crypto.randomUUID(), productName: item.productName ?? "", acquiredDate: item.acquiredDate ?? record.paidDate,
      quantity: String(item.quantity ?? ""), purchaseUnitAmount: String(item.purchaseUnitAmount ?? ""), saleUnitAmount: String(item.saleUnitAmount ?? ""),
    })));
    setFormStep(1);
    window.setTimeout(() => document.getElementById("paper-ledger-entry")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };

  const cancelEdit = () => { setEditingPaymentId(null); setAmount(""); setNotes(""); setProductRows([]); setFormStep(1); };

  const selectCustomer = (customer: Customer) => {
    setSelectedCustomerId(customer.id);
    persistCustomerInUrl(customer.id);
    setQuery(customer.name);
    setAmount("");
    setProductRows([]);
  };

  const availableYears = useMemo(() => {
    const years = new Set(records.map((record) => String(record.paperMonth).slice(0, 4)));
    years.add(String(new Date().getFullYear()));
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [records]);

  const chartData = useMemo(() => {
    const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const current = new Date(`${today()}T12:00:00`);
    current.setDate(1);
    const currentMonthKey = monthKey(current);
    const paymentRecords = records.filter((record) => Number(record.amount ?? 0) > 0);
    let monthKeys: string[] = [];

    if (period === "year") {
      monthKeys = Array.from({ length: 12 }, (_, index) => `${selectedYear}-${String(index + 1).padStart(2, "0")}`);
    } else if (period === "all") {
      const keys = paymentRecords.filter((record) => !record.voided).map((record) => String(record.paperMonth).slice(0, 7)).sort();
      if (keys.length > 0) {
        const start = new Date(`${keys[0]}-01T12:00:00`);
        const end = new Date(`${currentMonthKey}-01T12:00:00`);
        for (const date = new Date(start); date <= end; date.setMonth(date.getMonth() + 1)) monthKeys.push(monthKey(date));
      }
    } else if (period === "custom") {
      const start = new Date(`${customFrom || currentMonthKey}-01T12:00:00`);
      const end = new Date(`${(customTo || today()).slice(0, 7)}-01T12:00:00`);
      for (const date = new Date(start); date <= end; date.setMonth(date.getMonth() + 1)) monthKeys.push(monthKey(date));
    } else {
      const count = Number(period);
      monthKeys = Array.from({ length: count }, (_, index) => {
        const date = new Date(current);
        date.setMonth(current.getMonth() - (count - 1 - index));
        return monthKey(date);
      });
    }

    const activeRecords = paymentRecords.filter((record) => !record.voided);
    const recordsByMonth = new Map<string, number>();
    const recordCountByMonth = new Map<string, number>();
    activeRecords.forEach((record) => {
      const key = String(record.paperMonth).slice(0, 7);
      recordsByMonth.set(key, (recordsByMonth.get(key) ?? 0) + Number(record.amount ?? 0));
      recordCountByMonth.set(key, (recordCountByMonth.get(key) ?? 0) + 1);
    });
    const scopedRecords = period === "year"
      ? paymentRecords.filter((record) => String(record.paperMonth).startsWith(`${selectedYear}-`))
      : period === "all"
        ? paymentRecords
        : paymentRecords.filter((record) => monthKeys.includes(String(record.paperMonth).slice(0, 7)));
    const activeScopedRecords = scopedRecords.filter((record) => !record.voided);
    const paidMonths = new Set(activeScopedRecords
      .map((record) => String(record.paperMonth).slice(0, 7))
      .filter((key) => key <= currentMonthKey));
    const paperTotalMonths = monthKeys.filter((key) => key <= currentMonthKey).length;
    const paperMissedMonths = Math.max(paperTotalMonths - paidMonths.size, 0);
    const upcomingInstallments = legacyInstallments.filter((row) => row.status === "upcoming" || row.status === "partial");
    const upcoming = upcomingInstallments.length;
    const nextInstallment = [...upcomingInstallments]
      .filter((row) => row.status === "upcoming" || row.status === "partial")
      .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] ?? null;
    const latestRecord = [...activeScopedRecords].sort((a, b) => String(b.paidDate).localeCompare(String(a.paidDate)))[0];
    const monthly = monthKeys.map((key) => {
      const date = new Date(`${key}-01T12:00:00`);
      return { key, label: new Intl.DateTimeFormat("ar-EG", { month: "short", year: period === "all" ? "2-digit" : undefined }).format(date), amount: recordsByMonth.get(key) ?? 0, count: recordCountByMonth.get(key) ?? 0 };
    });
    const formatMonth = (key: string) => new Intl.DateTimeFormat("ar-EG", { month: "long", year: "numeric" }).format(new Date(`${key}-01T12:00:00`));
    const periodLabel = period === "custom"
      ? `من ${isoToDDMMYYYY(customFrom)} إلى ${isoToDDMMYYYY(customTo)}`
      : period === "all" && monthKeys.length > 0
      ? `من ${formatMonth(monthKeys[0])} حتى الآن`
      : period === "year" ? `سنة ${selectedYear}` : `آخر ${period} أشهر`;
    return {
      paidMonths: ledgerSummary?.paidMonths ?? paidMonths.size,
      total: ledgerSummary?.totalAmount ?? activeScopedRecords.reduce((sum, record) => sum + Number(record.amount ?? 0), 0),
      scopedRecords,
      latestAmount: Number(latestRecord?.amount ?? 0),
      latestDate: latestRecord?.paidDate ?? null,
      nextInstallment,
      upcoming,
      upcomingAmount: upcomingInstallments.reduce((sum, row) => sum + Number(row.remainingAmount ?? 0), 0),
      installmentScheduleCount: legacyInstallments.length,
      paperSalesTotal: ledgerSummary?.saleTotal ?? 0,
      paperProfitTotal: ledgerSummary?.profitTotal ?? 0,
      paperProfitPercentage: profitOnCostPercentage(ledgerSummary?.purchaseTotal ?? 0, ledgerSummary?.profitTotal ?? 0),
      averageMonthlyPayment: (ledgerSummary?.totalAmount ?? activeScopedRecords.reduce((sum, record) => sum + Number(record.amount ?? 0), 0)) / Math.max(ledgerSummary?.totalMonths ?? paperTotalMonths, 1),
      commitmentLabel: (ledgerSummary?.missedMonths ?? paperMissedMonths) === 0 ? "ملتزم" : "متأخر",
      periodLabel,
      activeScopedCount: ledgerSummary?.paymentCount ?? activeScopedRecords.length,
      paperTotalMonths: ledgerSummary?.totalMonths ?? paperTotalMonths,
      paperMissedMonths: ledgerSummary?.missedMonths ?? paperMissedMonths,
      donut: [
        { name: "مسدد ورقيًا", value: paidMonths.size, color: "#54c92d" },
        { name: "غير مسدد", value: paperMissedMonths, color: "#f4b41a" },
      ],
      monthly,
    };
  }, [customFrom, customTo, legacyInstallments, ledgerSummary, period, records, selectedYear]);

  const exportExcel = async () => {
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    const XLSX = await import("xlsx");
    const scopedKeys = new Set(chartData.monthly.map((month) => month.key));
    const inScope = (date: string) => period === "all" || scopedKeys.has(String(date).slice(0, 7));
    const rows = [
      ...chartData.scopedRecords.map((record) => ({
        "النوع": "سداد ورقي",
        "اسم المنتج": "",
        "تاريخ أخذ المنتج": "",
        "الكمية": "",
        "سعر الشراء": "",
        "سعر البيع": "",
        "الربح": "",
        "نسبة الربح": "",
        "تاريخ العملية": record.paidDate,
        "المبلغ": record.amount,
        "ملاحظات": record.notes || "",
        "الحالة": record.voided ? "ملغى" : "فعال",
        "سبب الإلغاء": record.voidReason || "",
      })),
      ...timeline.filter((event) => event.eventType === "product" && inScope(event.eventDate)).map((event) => ({
        "النوع": "أخذ منتج",
        "اسم المنتج": event.productName || "",
        "تاريخ أخذ المنتج": event.eventDate,
        "الكمية": event.quantity ?? "",
        "سعر الشراء": event.purchaseTotal ?? "",
        "سعر البيع": event.saleTotal ?? "",
        "الربح": event.profitAmount ?? "",
        "نسبة الربح على التكلفة": profitOnCostPercentage(Number(event.purchaseTotal ?? 0), Number(event.profitAmount ?? 0)).toFixed(2) + "%",
        "تاريخ العملية": event.eventDate,
        "المبلغ": "",
        "ملاحظات": event.notes || "",
        "الحالة": event.voided ? "ملغى" : "فعال",
        "سبب الإلغاء": event.voidReason || "",
      })),
    ].sort((a, b) => String(b["تاريخ العملية"]).localeCompare(String(a["تاريخ العملية"])));
    const worksheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ "البيان": "لا توجد تعاملات في الفترة المحددة" }]);
    worksheet["!cols"] = [{ wch: 16 }, { wch: 24 }, { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 34 }, { wch: 14 }, { wch: 26 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "سجل الدفتر الورقي");
    XLSX.writeFile(workbook, `سجل_دفتر_ورقي_${getCustomerCode(selectedCustomer)}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const printReport = async (asPdf = false) => {
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    const esc = (value: unknown) => String(value ?? "").replace(/[&<>\"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[char] ?? char));
    const scopedKeys = new Set(chartData.monthly.map((month) => month.key));
    const inScope = (date: string) => period === "all" || scopedKeys.has(String(date).slice(0, 7));
    const reportRows = [
      ...chartData.scopedRecords.map((record) => ({ type: "سداد ورقي", product: "—", date: record.paidDate, quantity: "—", sale: "—", profit: "—", status: record.voided ? "ملغى" : "فعال", notes: record.voidReason || record.notes || "—" })),
      ...timeline.filter((event) => event.eventType === "product" && inScope(event.eventDate)).map((event) => ({ type: "أخذ منتج", product: event.productName || "—", date: event.eventDate, quantity: event.quantity ?? "—", sale: `${fmt(event.saleTotal)} ج.م`, profit: `${fmt(event.profitAmount)} ج.م · ${profitOnCostPercentage(Number(event.purchaseTotal ?? 0), Number(event.profitAmount ?? 0)).toFixed(2)}%`, status: event.voided ? "ملغى" : "فعال", notes: event.voidReason || event.notes || "—" })),
    ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const rows = reportRows.map((row, index) => `<tr><td>${index + 1}</td><td>${esc(row.type)}</td><td>${esc(row.product)}</td><td>${esc(row.date)}</td><td>${esc(row.quantity)}</td><td>${esc(row.sale)}</td><td>${esc(row.profit)}</td><td>${esc(row.status)}</td><td>${esc(row.notes)}</td></tr>`).join("");
    const title = asPdf ? "كشف سداد الدفتر الورقي — حفظ PDF" : "كشف سداد الدفتر الورقي";
    const report = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Tahoma,"Segoe UI",sans-serif;color:#17202a;background:#fff;margin:0;padding:28px}.head{display:flex;justify-content:space-between;border-bottom:2px solid #0f766e;padding-bottom:14px}.muted{color:#64748b;font-size:12px}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}.box{border:1px solid #dbe4e8;border-radius:10px;padding:12px}.label{font-size:11px;color:#64748b}.value{font-size:19px;font-weight:800;margin-top:5px}table{width:100%;border-collapse:collapse;margin-top:18px;font-size:11px}th,td{border:1px solid #dbe4e8;padding:7px;text-align:right}th{background:#ecfdf5;color:#065f46}@media print{body{padding:0}button{display:none}}</style></head><body><div class="head"><div><h1>كشف سجل تعاملات الدفتر الورقي</h1><div class="muted">العميل: ${esc(selectedCustomer.name)} · كود: ${esc(getCustomerCode(selectedCustomer))}</div></div><div class="muted">تاريخ الإصدار: ${esc(new Date().toLocaleDateString("ar-EG"))}</div></div><div class="summary"><div class="box"><div class="label">عدد الشهور المسددة</div><div class="value">${esc(chartData.paidMonths)} شهر</div></div><div class="box"><div class="label">إجمالي السداد</div><div class="value">${esc(fmt(chartData.total))} ج.م</div></div><div class="box"><div class="label">عدد التعاملات في الفترة</div><div class="value">${esc(reportRows.length)}</div></div></div><table><thead><tr><th>م</th><th>نوع العملية</th><th>المنتج</th><th>التاريخ</th><th>الكمية</th><th>البيع</th><th>الربح</th><th>الحالة</th><th>ملاحظات</th></tr></thead><tbody>${rows || `<tr><td colspan="9">لا توجد تعاملات في الفترة المحددة</td></tr>`}</tbody></table></body></html>`;
    if (asPdf) {
      const bodyMarkup = report.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? "";
      const styleMarkup = report.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] ?? "";
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-100000px;top:0;width:794px;background:#fff;z-index:-1";
      host.innerHTML = `<style>${styleMarkup}.paper-ledger-pdf-page{box-sizing:border-box;width:794px;min-height:1123px;padding:28px;background:#fff;color:#17202a;direction:rtl;overflow:hidden}</style><div class="paper-ledger-pdf-page">${bodyMarkup}</div>`;
      document.body.appendChild(host);
      try {
        if ("fonts" in document) await (document as Document & { fonts: FontFaceSet }).fonts.ready;
        const page = host.querySelector<HTMLElement>(".paper-ledger-pdf-page");
        if (!page) throw new Error("تعذر تجهيز ملف PDF");
        const image = await toPng(page, { width: 794, height: 1123, pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true });
        const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
        pdf.addImage(image, "PNG", 0, 0, 210, 297, undefined, "FAST");
        pdf.save(`سجل_دفتر_ورقي_${getCustomerCode(selectedCustomer)}_${today()}.pdf`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "تعذر إنشاء ملف PDF");
      } finally {
        host.remove();
      }
      return;
    }
    const popup = window.open("", "_blank", "noopener,noreferrer,width=1000,height=760");
    if (!popup) return toast.error("اسمح بفتح النوافذ المنبثقة للطباعة");
    popup.document.write(report);
    popup.document.close();
  };

  const save = async () => {
    const hasPaymentAmount = amount.trim() !== "";
    const numericAmount = hasPaymentAmount ? Number(amount) : 0;
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    if (!paidDate) return toast.error("حدد تاريخ التسجيل");
    if (hasPaymentAmount && (!Number.isFinite(numericAmount) || numericAmount <= 0)) return toast.error("أدخل مبلغ سداد صحيحًا أو اتركه فارغًا لتسجيل منتج فقط");
    if (!hasPaymentAmount && productRows.length === 0) return toast.error("أدخل مبلغ سداد أو أضف منتجًا واحدًا على الأقل");
    if (productRows.some((row) => !row.productName.trim() || !row.quantity.trim() || !row.purchaseUnitAmount.trim() || !row.saleUnitAmount.trim() || Number(row.quantity) <= 0 || Number(row.purchaseUnitAmount) < 0 || Number(row.saleUnitAmount) < 0)) {
      return toast.error("أكمل بيانات كل منتج أو احذفه قبل الحفظ");
    }
    const operationDates = [
      ...(hasPaymentAmount ? [paidDate] : []),
      ...productRows.map((row) => row.acquiredDate).filter(Boolean),
    ].sort();
    const lastOperationDate = operationDates.at(-1) || paidDate;
    try {
      setSubmitting(true);
      const currentOperationId = operationId ?? crypto.randomUUID();
      setOperationId(currentOperationId);
      const items = productRows.map((row) => ({
        productName: row.productName.trim(),
        acquiredDate: row.acquiredDate,
        quantity: Number(row.quantity),
        purchaseUnitAmount: Number(row.purchaseUnitAmount),
        saleUnitAmount: Number(row.saleUnitAmount),
      }));
      if (editingPaymentId) {
        await db.updateCustomerLegacyPaperPayment(editingPaymentId, paidDate, numericAmount, notes.trim() || null, items);
        toast.success("تم تعديل تعامل الدفتر الورقي");
      } else {
        await db.recordCustomerLegacyPaperPayment(selectedCustomer.id, paidDate, numericAmount, notes.trim() || null, currentOperationId, items);
        toast.success("تم حفظ السداد في سجل الدفتر الورقي فقط");
      }
      setPaidDate(lastOperationDate);
      window.localStorage.setItem(LAST_PAPER_LEDGER_OPERATION_DATE_KEY, lastOperationDate);
      setAmount("");
      setNotes("");
      setProductRows([]);
      setOperationId(null);
      setEditingPaymentId(null);
      await loadRecords(selectedCustomer);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ السداد");
    } finally {
      setSubmitting(false);
    }
  };

  const nextFormStep = () => {
    if (formStep === 1 && !selectedCustomer) return toast.error("اختر العميل أولًا");
    if (formStep === 2 && productRows.some((row) => !row.productName.trim() || !row.quantity.trim() || !row.purchaseUnitAmount.trim() || !row.saleUnitAmount.trim())) return toast.error("أكمل بيانات المنتج أو احذفه قبل المتابعة");
    if (formStep === 3 && amount.trim() && (!Number.isFinite(Number(amount)) || Number(amount) <= 0)) return toast.error("أدخل مبلغ سداد صحيحًا أو اتركه فارغًا");
    setFormStep((step) => Math.min(step + 1, 4) as 1 | 2 | 3 | 4);
  };

  if (data.loading) return <AppShell><PageLoadingSkeleton /></AppShell>;

  return <AppShell><PageTransition><main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <PageHeader title="سداد الدفتر الورقي" subtitle="أدخل السدادات القديمة كمرجع تاريخي فقط — بدون إضافة إلى خزينة البرنامج أو تحصيلاته." icon={<BookOpen className="h-6 w-6" />} action={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => navigate("/customers")}><ArrowRight className="me-2 h-4 w-4" />العودة للعملاء</Button><Button variant="outline" onClick={openShareDialog} disabled={!selectedCustomer}><Share2 className="me-2 h-4 w-4" />مشاركة الحساب</Button><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" disabled={!selectedCustomer}><FileDown className="me-2 h-4 w-4" />تصدير</Button></DropdownMenuTrigger><DropdownMenuContent align="end" dir="rtl" className="w-44 rounded-2xl p-2"><DropdownMenuItem onClick={() => printReport(true)} className="gap-2 rounded-xl"><FileDown className="h-4 w-4" />تصدير PDF</DropdownMenuItem><DropdownMenuItem onClick={exportExcel} className="gap-2 rounded-xl"><FileSpreadsheet className="h-4 w-4" />تصدير Excel</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>} />

    <section className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div id="paper-ledger-entry" className="bezel-shell"><div className="bezel-core space-y-5 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3"><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/25"><WalletCards className="h-5 w-5" /></span><div><h2 className="text-lg font-black">{editingPaymentId ? "تعديل تعامل ورقي" : "تسجيل تعامل ورقي"}</h2><p className="mt-1 text-sm text-muted-foreground">سجّل السداد والمنتجات القديمة كمرجع تاريخي فقط.</p></div></div>{editingPaymentId && <Button type="button" size="sm" variant="ghost" onClick={cancelEdit} disabled={submitting}>إلغاء التعديل</Button>}</div>
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-foreground/[0.04] p-1" role="tablist" aria-label="خطوات تسجيل التعامل الورقي">{[[1, "العميل"], [2, "المنتجات"], [3, "السداد"], [4, "المراجعة"]].map(([step, label]) => <button key={step} type="button" role="tab" aria-selected={formStep === step} onClick={() => setFormStep(step as 1 | 2 | 3 | 4)} className={`rounded-xl px-2 py-2 text-xs font-bold transition ${formStep === step ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"}`}>{label}</button>)}</div>
        {formStep === 1 && <div className="space-y-3"><div className="space-y-2"><label className="text-sm font-bold">العميل</label><div className="relative"><Search className="absolute right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => { setQuery(event.target.value); if (selectedCustomerId && event.target.value !== selectedCustomer?.name) setSelectedCustomerId(null); }} placeholder="ابحث بالاسم أو كود العميل أو الهاتف..." className="pe-10" /></div>{!selectedCustomer && <div className="max-h-56 overflow-y-auto border-b border-foreground/10 pb-2">{filteredCustomers.map((customer) => <button key={customer.id} type="button" onClick={() => selectCustomer(customer)} className="flex w-full items-center justify-between px-2 py-3 text-right transition hover:bg-primary/10"><span className="flex items-center gap-2"><UserRound className="h-4 w-4 text-primary" /><span><b>{customer.name}</b><span className="block text-xs text-muted-foreground">كود {getCustomerCode(customer)}{customer.phone ? ` · ${customer.phone}` : ""}</span></span></span><span className="text-xs text-muted-foreground">اختيار</span></button>)}{filteredCustomers.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">لا يوجد عميل مطابق.</p>}</div>}{selectedCustomer && <div className="flex items-center justify-between border-b border-primary/20 pb-3"><span><b>{selectedCustomer.name}</b><span className="ms-2 text-xs text-muted-foreground">كود {getCustomerCode(selectedCustomer)}</span></span><Button type="button" size="sm" variant="ghost" onClick={() => { setSelectedCustomerId(null); setQuery(""); }}>تغيير</Button></div>}</div><p className="text-xs text-muted-foreground">بعد اختيار العميل يمكنك الانتقال للمنتجات أو السداد، أو تخطي أي قسم غير مطلوب.</p></div>}
        {formStep === 2 && <div className="space-y-4"><div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-black">المنتجات القديمة</h3><p className="mt-1 text-xs text-muted-foreground">بيانات تاريخية فقط ولا تؤثر على المخزون أو أرباح البرنامج.</p></div><Button type="button" size="sm" variant="outline" onClick={() => setProductRows((rows) => [...rows, { id: crypto.randomUUID(), productName: "", acquiredDate: paidDate, quantity: "1", purchaseUnitAmount: "", saleUnitAmount: "" }])} disabled={submitting}><Plus className="me-1 h-4 w-4" />إضافة منتج</Button></div>{productRows.length === 0 ? <div className="border-b border-dashed border-foreground/20 px-2 py-6 text-center text-xs text-muted-foreground">يمكنك تخطي هذه الخطوة إذا كنت تسجل سدادًا فقط.</div> : <div className="space-y-4">{productRows.map((row, index) => { const quantity = Number(row.quantity) || 0; const purchaseTotal = quantity * (Number(row.purchaseUnitAmount) || 0); const saleTotal = quantity * (Number(row.saleUnitAmount) || 0); const profit = saleTotal - purchaseTotal; const percentage = profitOnCostPercentage(purchaseTotal, profit); const update = (field: keyof PaperProductDraft, value: string) => { setProductRows((rows) => rows.map((item) => item.id === row.id ? { ...item, [field]: value } : item)); setOperationId(null); }; return <div key={row.id} className="space-y-3 border-b border-foreground/10 pb-4"><div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-muted-foreground">منتج {index + 1}</span><Button type="button" size="icon" variant="ghost" onClick={() => { setProductRows((rows) => rows.filter((item) => item.id !== row.id)); setOperationId(null); }} disabled={submitting} aria-label="حذف المنتج"><Trash2 className="h-4 w-4 text-danger" /></Button></div><label className="block space-y-1 text-xs font-bold"><span>اسم المنتج</span><Input value={row.productName} onChange={(event) => update("productName", event.target.value)} placeholder="اكتب اسم المنتج" disabled={submitting} /></label><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs font-bold"><span>تاريخ أخذ المنتج</span><DatePickerField value={row.acquiredDate} onChange={(value) => update("acquiredDate", value)} placeholder="تاريخ أخذ المنتج" disabled={submitting} /></label><label className="space-y-1 text-xs font-bold"><span>الكمية</span><Input type="number" min="0.001" step="0.001" value={row.quantity} onChange={(event) => update("quantity", event.target.value)} placeholder="مثال: 1" disabled={submitting} /></label></div><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs font-bold"><span>سعر الشراء للوحدة</span><Input type="number" min="0" step="0.01" value={row.purchaseUnitAmount} onChange={(event) => update("purchaseUnitAmount", event.target.value)} placeholder="مثال: 690" disabled={submitting} /></label><label className="space-y-1 text-xs font-bold"><span>سعر البيع للوحدة</span><Input type="number" min="0" step="0.01" value={row.saleUnitAmount} onChange={(event) => update("saleUnitAmount", event.target.value)} placeholder="مثال: 1100" disabled={submitting} /></label></div><div className="flex flex-wrap gap-x-4 gap-y-1 text-xs"><span>الشراء: <b>{fmt(purchaseTotal)} ج.م</b></span><span>البيع: <b>{fmt(saleTotal)} ج.م</b></span><span className={profit >= 0 ? "text-success" : "text-danger"}>الربح: <b>{fmt(profit)} ج.م ({percentage.toFixed(2)}%)</b></span></div></div>; })}</div>} {productRows.length > 0 && <div className="flex flex-wrap justify-between gap-2 border-t border-foreground/10 pt-3 text-xs"><span>إجمالي الشراء: <b>{fmt(productSummary.purchaseTotal)} ج.م</b></span><span>إجمالي البيع: <b>{fmt(productSummary.saleTotal)} ج.م</b></span><span className={productProfit >= 0 ? "text-success" : "text-danger"}>إجمالي الربح: <b>{fmt(productProfit)} ج.م · {productProfitPercentage.toFixed(2)}%</b></span></div>}</div>}
        {formStep === 3 && <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-2 text-sm font-bold">تاريخ السداد<DatePickerField value={paidDate} onChange={(value) => { setPaidDate(value); setOperationId(null); }} placeholder="اختر تاريخ السداد" disabled={submitting} /></label><label className="space-y-2 text-sm font-bold">المبلغ <span className="text-xs font-normal text-muted-foreground">(اختياري إذا أضفت منتجًا)</span><Input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setOperationId(null); }} placeholder="مثال: 500" disabled={submitting} /></label></div><label className="block space-y-2 text-sm font-bold">ملاحظات اختيارية<Input value={notes} onChange={(event) => { setNotes(event.target.value); setOperationId(null); }} placeholder="مثال: مثبت في الدفتر الورقي" disabled={submitting} /></label></div>}
        {formStep === 4 && <div className="space-y-4"><div><h3 className="text-sm font-black">المراجعة النهائية</h3><p className="mt-1 text-xs text-muted-foreground">راجع البيانات قبل حفظها في سجل الدفتر الورقي.</p></div><div className="divide-y divide-foreground/10 text-sm"><div className="flex justify-between gap-3 py-3"><span className="text-muted-foreground">العميل</span><b>{selectedCustomer?.name || "غير محدد"}</b></div><div className="flex justify-between gap-3 py-3"><span className="text-muted-foreground">المنتجات</span><b>{productRows.length ? `${productRows.length} منتج · إجمالي البيع ${fmt(productSummary.saleTotal)} ج.م` : "بدون منتجات"}</b></div><div className="flex justify-between gap-3 py-3"><span className="text-muted-foreground">السداد</span><b>{amount.trim() ? `${fmt(Number(amount))} ج.م · ${paidDate}` : "بدون سداد مالي"}</b></div><div className="flex justify-between gap-3 py-3"><span className="text-muted-foreground">التأثير</span><b className="text-primary">مرجعي فقط، بدون خزينة أو مخزون</b></div></div><div className="border border-warning/25 bg-warning/8 p-3 text-sm leading-7 text-muted-foreground"><b className="text-warning">تنبيه:</b> البيانات تاريخية فقط ولا تغيّر مديونية العميل أو تحصيلات البرنامج.</div></div>}
        <div className="flex gap-2 border-t border-foreground/10 pt-4">{formStep > 1 && <Button type="button" variant="outline" className="flex-1" onClick={() => setFormStep((step) => Math.max(step - 1, 1) as 1 | 2 | 3 | 4)} disabled={submitting}>السابق</Button>}{formStep < 4 ? <Button type="button" className="flex-1" onClick={nextFormStep} disabled={submitting}>التالي</Button> : <Button className="flex-1" onClick={save} disabled={submitting || !selectedCustomer}>{submitting ? "جاري الحفظ..." : "حفظ في الدفتر الورقي"}<Check className="me-2 h-4 w-4" /></Button>}</div>
      </div></div>

      <div className="bezel-shell"><div className="bezel-core min-h-[28rem] p-5 sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-lg font-black">سجل تعاملات الدفتر الورقي</h2><p className="mt-1 text-sm text-muted-foreground">السدادات والمنتجات المسجلة للعميل، مع الاحتفاظ بالسجلات الملغاة للمراجعة.</p></div>{selectedCustomer && <Badge variant="outline" className="border-primary/30 text-primary">{records.length} سجلات</Badge>}</div>{!selectedCustomer ? <div className="grid min-h-[20rem] place-items-center rounded-2xl border border-dashed border-foreground/15 p-6 text-center"><BookOpen className="h-10 w-10 text-primary/60" /><div className="mt-3 font-bold">اختر عميلًا لعرض دفتره</div><p className="mt-1 max-w-sm text-sm text-muted-foreground">ابحث عن العميل من النموذج وستظهر هنا كل تعاملاته الورقية المسجلة.</p></div> : loadingRecords ? <div className="grid min-h-[20rem] place-items-center text-sm text-muted-foreground">جاري تحميل سجل الدفتر...</div> : records.length === 0 ? <div className="grid min-h-[20rem] place-items-center rounded-2xl border border-dashed border-foreground/15 p-6 text-center"><BookOpen className="h-10 w-10 text-muted-foreground/60" /><div className="mt-3 font-bold">لا توجد تعاملات ورقية بعد</div><p className="mt-1 text-sm text-muted-foreground">أول سداد أو منتج تسجله سيظهر هنا كمرجع تاريخي.</p></div> : <><PaperLedgerTimeline events={timeline} onEdit={editRecord} onVoid={voidRecord} onRestore={restoreRecord} voidingId={voidingId} /><div className="mt-4 flex justify-center">{timelineHasMore && <Button type="button" variant="outline" onClick={loadMoreTimeline} disabled={loadingMoreTimeline}>{loadingMoreTimeline ? "جاري تحميل المزيد..." : "تحميل المزيد"}</Button>}</div></>}
      </div></div>
    </section>

    {selectedCustomer && <section className="space-y-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><CalendarDays className="h-4 w-4" /></span><div><h2 className="font-black">إحصائيات الدفتر الورقي</h2><p className="mt-1 text-xs text-muted-foreground">اختر نطاق العرض لمراجعة السدادات بدون التأثير على أرقام البرنامج.</p></div></div></div><div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end"><span className="text-[11px] font-bold text-muted-foreground">نطاق الفترة</span><div className="flex flex-wrap items-center gap-2"><div className="inline-flex rounded-2xl border border-foreground/10 bg-background/50 p-1" role="group" aria-label="اختيار فترة الإحصائيات">{([['6', '6 أشهر'], ['12', '12 شهرًا'], ['year', 'سنة محددة'], ['all', 'كل السجل'], ['custom', 'من / إلى']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setPeriod(value)} className={`rounded-xl px-3 py-2 text-xs font-bold transition ${period === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"}`}>{label}</button>)}</div>{period === "year" && <label className="flex items-center gap-2 rounded-2xl border border-primary/25 bg-primary/[0.06] px-3 py-1.5 text-xs font-bold text-primary"><span>السنة</span><select className="h-8 rounded-lg border-0 bg-transparent px-1 text-sm font-black text-foreground outline-none" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} aria-label="السنة المحددة">{availableYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>}{period === "custom" && <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-primary/25 bg-primary/[0.06] p-2"><label className="flex items-center gap-2 text-xs font-bold text-primary"><span>من</span><DatePickerField value={customFrom} onChange={setCustomFrom} placeholder="من تاريخ" /></label><label className="flex items-center gap-2 text-xs font-bold text-primary"><span>إلى</span><DatePickerField value={customTo} onChange={setCustomTo} placeholder="إلى تاريخ" /></label></div>}</div></div></div>
      <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"><SummaryMetric label="شهور مسددة ورقيًا" value={`${chartData.paidMonths} شهر`} tone="text-primary" /><SummaryMetric label="إجمالي السداد الورقي" value={`${fmt(chartData.total)} ج.م`} tone="text-success" /><SummaryMetric label="شهور غير مسددة ورقيًا" value={`${chartData.paperMissedMonths} شهر`} tone="text-warning" /><SummaryMetric label="الأقساط القادمة" value={`${chartData.upcoming} شهر`} tone="text-info" /><SummaryMetric label="آخر سداد ورقي" value={chartData.latestAmount ? `${fmt(chartData.latestAmount)} ج.م` : "لا يوجد"} tone="text-success" /><SummaryMetric label="تاريخ آخر سداد" value={chartData.latestDate ? isoToDDMMYYYY(chartData.latestDate) : "لا يوجد"} tone="text-foreground" /></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><SummaryMetric label="إجمالي البيع الورقي" value={`${fmt(chartData.paperSalesTotal)} ج.م`} detail="قيمة المنتجات القديمة التي أدخلتها" tone="text-danger" /><SummaryMetric label="إجمالي الربح الورقي" value={`${fmt(chartData.paperProfitTotal)} ج.م`} detail="البيع ناقص الشراء" tone={chartData.paperProfitTotal >= 0 ? "text-success" : "text-danger"} /><SummaryMetric label="نسبة الربح على التكلفة" value={`${chartData.paperProfitPercentage.toFixed(2)}%`} detail="الربح ÷ إجمالي الشراء" tone={chartData.paperProfitPercentage >= 0 ? "text-primary" : "text-danger"} /><SummaryMetric label="التزام العميل" value={chartData.commitmentLabel} detail={`دفع ${chartData.paidMonths} شهر · فاته ${chartData.paperMissedMonths} · متوسط ${fmt(chartData.averageMonthlyPayment)} ج.م/شهر`} tone={chartData.paperMissedMonths === 0 ? "text-success" : "text-warning"} /></div></div>
      <div className="flex items-center justify-between rounded-2xl border border-primary/15 bg-primary/[0.035] px-4 py-3 text-sm"><span className="font-bold">الفترة المحسوبة</span><span className="text-muted-foreground">{chartData.periodLabel}</span></div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-info/15 bg-info/[0.035] px-4 py-3 text-sm"><span className="font-bold">القسط القادم</span><span className="text-info">{chartData.installmentScheduleCount === 0 ? "لم يتم إنشاء جدول أقساط لهذا العميل" : chartData.nextInstallment ? `${fmt(chartData.nextInstallment.remainingAmount)} ج.م · ${isoToDDMMYYYY(chartData.nextInstallment.dueDate)}` : "لا يوجد قسط مستحق قادم"}{chartData.installmentScheduleCount > 0 && ` · إجمالي المتبقي القادم ${fmt(chartData.upcomingAmount)} ج.م`}</span></div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]"><div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-black">حالة سداد الدفتر الورقي</h2><p className="mt-1 text-xs text-muted-foreground">السدادات الورقية فقط · لا تشمل جدول الأقساط</p></div><span className="text-xs text-muted-foreground">{chartData.paperTotalMonths} شهرًا في الفترة</span></div><div className="relative mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={chartData.donut} dataKey="value" nameKey="name" innerRadius={66} outerRadius={92} paddingAngle={3} stroke="none">{chartData.donut.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value: any, name: any) => [`${Number(value)} شهر`, name]} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-black tabular-nums">{chartData.paidMonths} <span className="text-base font-bold">من {chartData.paperTotalMonths}</span></span><span className="text-xs text-muted-foreground">شهور مسددة ورقيًا</span></div></div><div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">{chartData.donut.map((entry) => <span key={entry.name} className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />{entry.name}</span>)}</div></div></div><div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-black">دفعات الدفتر الورقي</h2><p className="mt-1 text-xs text-muted-foreground">السدادات الورقية فقط · {chartData.periodLabel}</p></div>{chartData.activeScopedCount === 1 && <Badge variant="outline" className="border-primary/30 text-primary">سداد واحد في الفترة</Badge>}</div>{chartData.activeScopedCount === 0 ? <div className="grid h-64 place-items-center text-center text-sm text-muted-foreground">لا توجد سدادات ورقية في الفترة المحددة</div> : <div className="mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData.monthly} margin={{ top: 12, right: 4, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="hsl(var(--border) / 0.35)" /><XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip content={<PaperMonthlyTooltip />} cursor={{ fill: "hsl(var(--foreground) / 0.04)" }} /><Bar dataKey="amount" fill="#6675ee" radius={[4, 4, 0, 0]} maxBarSize={18} /></BarChart></ResponsiveContainer></div>}<div className="mt-2 text-center text-xs text-muted-foreground">إجمالي السداد الورقي في الفترة: <b className="text-foreground">{fmt(chartData.total)} ج.م</b></div></div></div></div>
    </section>}

    <Dialog open={Boolean(voidDialogRecord)} onOpenChange={(open) => { if (!open && !voidingId) setVoidDialogRecord(null); }}>
      <DialogContent dir="rtl" className="max-w-md border-danger/20 bg-card/95">
        <DialogHeader>
          <DialogTitle>إلغاء تعامل الدفتر الورقي</DialogTitle>
          <DialogDescription>سيظل السجل محفوظًا للمراجعة، ولن يؤثر الإلغاء على الفواتير أو الخزينة أو المخزون.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <label htmlFor="paper-void-reason" className="text-sm font-bold">سبب الإلغاء</label>
          <Textarea id="paper-void-reason" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} placeholder="اكتب سبب الإلغاء" disabled={Boolean(voidingId)} autoFocus />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setVoidDialogRecord(null)} disabled={Boolean(voidingId)}>إلغاء</Button>
          <Button type="button" variant="destructive" onClick={confirmVoidRecord} disabled={Boolean(voidingId) || !voidReason.trim()}>{voidingId ? "جاري الإلغاء..." : "تأكيد الإلغاء"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(restoreDialogRecord)} onOpenChange={(open) => { if (!open && !voidingId) setRestoreDialogRecord(null); }}>
      <DialogContent dir="rtl" className="max-w-md border-success/20 bg-card/95">
        <DialogHeader>
          <DialogTitle>استرجاع تعامل الدفتر الورقي</DialogTitle>
          <DialogDescription>سيتم استرجاع السداد والمنتجات المرتبطة به إلى الحالة الفعالة داخل سجل الدفتر الورقي فقط.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setRestoreDialogRecord(null)} disabled={Boolean(voidingId)}>إلغاء</Button>
          <Button type="button" onClick={confirmRestoreRecord} disabled={Boolean(voidingId)}>{voidingId ? "جاري الاسترجاع..." : "تأكيد الاسترجاع"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={shareOpen} onOpenChange={(open) => { if (!shareBusy) setShareOpen(open); }}>
      <DialogContent dir="rtl" className="max-h-[calc(100dvh-1.5rem)] max-w-lg overflow-y-auto overscroll-contain border-primary/20 bg-card/95 sm:max-h-[calc(100dvh-3rem)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/12 text-primary"><Share2 className="h-4 w-4" /></span>مشاركة حساب الدفتر الورقي</DialogTitle>
          <DialogDescription>أنشئ رابطًا مؤقتًا يتيح للعميل رؤية السدادات والمنتجات والتواريخ فقط، بدون أسعار الشراء أو البيع أو الأرباح.</DialogDescription>
        </DialogHeader>

        <div className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-4">
          <div className="text-xs text-muted-foreground">العميل</div>
          <div className="mt-1 font-black">{selectedCustomer?.name ?? "—"}</div>
          <div className="mt-1 text-xs text-muted-foreground">كود {selectedCustomer ? getCustomerCode(selectedCustomer) : "—"}</div>
        </div>

        <div className="space-y-2">
          <label htmlFor="paper-share-slug" className="text-sm font-bold">اسم الرابط المخصص</label>
          <Input id="paper-share-slug" dir="ltr" value={shareSlugDraft} onChange={(event) => setShareSlugDraft(normalizeShareSlug(event.target.value))} placeholder="مثال: om-marjan" disabled={shareBusy || shareLoading || Boolean(shareToken && !shareEditingSettings)} />
          <p className="text-[11px] leading-5 text-muted-foreground">سيظهر كرابط مختصر مثل: `paper-ledger-share?share=om-marjan`، بينما يظل رمز الأمان الداخلي مخفيًا.</p>
        </div>

        <div className="space-y-2">
          <label htmlFor="paper-share-expiry" className="text-sm font-bold">مدة صلاحية الرابط</label>
          <Select value={shareExpiry} onValueChange={(value) => setShareExpiry(value as typeof shareExpiry)} disabled={shareBusy || shareLoading || Boolean(shareToken && !shareEditingSettings)}><SelectTrigger className="h-11 rounded-xl border-foreground/10 bg-background/60"><SelectValue placeholder="اختر مدة الرابط" /></SelectTrigger><SelectContent dir="rtl" className="rounded-2xl border-foreground/10 bg-card/95 p-1"><SelectItem value="quarter-hour" className="rounded-xl py-3">ربع ساعة <span className="block text-[11px] text-muted-foreground">ينتهي سريعًا بعد الإنشاء</span></SelectItem><SelectItem value="hour" className="rounded-xl py-3">ساعة <span className="block text-[11px] text-muted-foreground">مناسب للمراجعة السريعة</span></SelectItem><SelectItem value="day" className="rounded-xl py-3">يوم <span className="block text-[11px] text-muted-foreground">متاح حتى نهاية المدة</span></SelectItem><SelectItem value="two-days" className="rounded-xl py-3">يومان</SelectItem><SelectItem value="month" className="rounded-xl py-3">شهر</SelectItem><SelectItem value="six-months" className="rounded-xl py-3">6 أشهر</SelectItem><SelectItem value="year" className="rounded-xl py-3">سنة</SelectItem><SelectItem value="never" className="rounded-xl py-3">بدون انتهاء <span className="block text-[11px] text-muted-foreground">يظل فعالًا حتى إيقافه</span></SelectItem></SelectContent></Select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="paper-share-max-views" className="text-sm font-bold">الحد الأقصى لمرات الفتح</label>
            <Select value={shareMaxViews} onValueChange={(value) => setShareMaxViews(value as typeof shareMaxViews)} disabled={shareBusy || shareLoading || Boolean(shareToken && !shareEditingSettings)}><SelectTrigger className="h-11 rounded-xl border-foreground/10 bg-background/60"><SelectValue placeholder="اختر الحد" /></SelectTrigger><SelectContent dir="rtl" className="rounded-2xl border-foreground/10 bg-card/95 p-1"><SelectItem value="unlimited" className="rounded-xl py-3">بدون حد <span className="block text-[11px] text-muted-foreground">يسمح بالفتح بلا عدد محدد</span></SelectItem><SelectItem value="1" className="rounded-xl py-3">مرة واحدة</SelectItem><SelectItem value="5" className="rounded-xl py-3">5 مرات</SelectItem><SelectItem value="10" className="rounded-xl py-3">10 مرات</SelectItem></SelectContent></Select>
          </div>
          <div className="space-y-2">
            <label htmlFor="paper-share-pin" className="text-sm font-bold">رمز PIN</label>
            {shareToken && !sharePinEditing ? <div className="flex h-11 items-center justify-between rounded-xl border border-foreground/10 bg-background/50 px-3 text-xs"><span className={shareHasPin ? "text-primary" : "text-muted-foreground"}>{shareHasPin ? "محمي برمز PIN" : "غير محمي"}</span><Button type="button" variant="ghost" size="sm" onClick={() => { setSharePinEditing(true); setSharePin(""); setSharePinConfirm(""); }} disabled={shareBusy}>تغيير PIN</Button></div> : <><Input id="paper-share-pin" inputMode="numeric" maxLength={12} value={sharePin} onChange={(event) => setSharePin(event.target.value.replace(/\D/g, ""))} placeholder="4 أرقام على الأقل — اتركه فارغًا لإزالة PIN" disabled={shareBusy || shareLoading} /><Input inputMode="numeric" maxLength={12} value={sharePinConfirm} onChange={(event) => setSharePinConfirm(event.target.value.replace(/\D/g, ""))} placeholder="تأكيد رمز PIN" disabled={shareBusy || shareLoading} />{shareToken && <Button type="button" variant="outline" size="sm" onClick={updateSharePin} disabled={shareBusy || shareLoading}>حفظ تغيير PIN</Button>}</>}
          </div>
        </div>
        <p className="text-xs leading-6 text-muted-foreground">حد مرات الفتح يحسب مرات فتح الرابط، وليس عدد أشخاص فريدين. إنشاء رابط جديد يستبدل الإعدادات السابقة لهذا الرابط الجديد.</p>

        {shareLoading ? <div className="rounded-2xl border border-dashed border-foreground/15 p-5 text-center text-sm text-muted-foreground">جاري تحميل حالة الرابط...</div> : shareUrl ? <div className="space-y-3 rounded-2xl border border-success/20 bg-success/[0.04] p-4">
          <div className="flex items-center justify-between gap-3"><div><div className="text-sm font-bold text-success">الرابط فعال</div><div className="mt-1 text-xs text-muted-foreground">{shareExpiresAt ? `ينتهي في ${new Date(shareExpiresAt).toLocaleString("ar-EG")}` : "بدون انتهاء"}</div></div><div className="flex items-center gap-2"><Button type="button" variant="ghost" size="sm" onClick={() => setShareEditingSettings((editing) => !editing)} disabled={shareBusy}>{shareEditingSettings ? "إلغاء التعديل" : "تعديل الرابط"}</Button><Link2 className="h-5 w-5 text-success" /></div></div>
          <div className="flex flex-wrap gap-2 text-xs"><span className="inline-flex items-center gap-1 rounded-full border border-foreground/10 px-2.5 py-1"><Eye className="h-3.5 w-3.5" />{shareMaxViews === "unlimited" ? `تم فتحه ${shareViewCount} مرة` : `تم فتح الرابط ${shareViewCount} من ${shareMaxViews} مرات`}</span>{shareHasPin && <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 px-2.5 py-1 text-primary"><LockKeyhole className="h-3.5 w-3.5" />محمي بـ PIN</span>}</div>
          <div className="flex flex-col gap-2 sm:flex-row"><div className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/50 px-3 py-2 text-left text-xs text-muted-foreground" dir="ltr" title="سيتم نسخ الرابط كاملًا">{shareUrl.split("?")[0]}/…</div><Button type="button" onClick={copyShareLink} className="shrink-0"><Clipboard className="me-2 h-4 w-4" />{shareCopied ? "تم النسخ" : "نسخ الرابط"}</Button><Button type="button" variant="outline" onClick={openShareLink} className="shrink-0">فتح</Button></div>
          <p className="text-[11px] text-muted-foreground">زر النسخ ينسخ الرابط الكامل، حتى لو كان مختصرًا في العرض.</p>
          {shareExpiresAt && new Date(shareExpiresAt).getTime() - Date.now() < 86_400_000 && <p className="rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning">تنبيه: الرابط سينتهي خلال أقل من 24 ساعة.</p>}
          <Button type="button" variant="outline" className="sticky bottom-0 z-10 w-full border-danger/30 bg-card/95 py-2 text-danger hover:bg-danger/10" onClick={() => setShareRevokeConfirm(true)} disabled={shareBusy || shareLoading}><XCircle className="me-2 h-4 w-4" />إيقاف صلاحية الرابط</Button>
        </div> : <div className="rounded-2xl border border-dashed border-foreground/15 p-4 text-center text-sm text-muted-foreground">لا يوجد رابط فعال لهذا العميل حاليًا.</div>}

        {shareToken && <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4">
          <button type="button" className="flex w-full items-center justify-between gap-3 text-right" onClick={() => setShareAccessExpanded((expanded) => !expanded)}><div><div className="text-sm font-bold">سجل الوصول</div><div className="mt-1 text-xs text-muted-foreground">{shareAccessLog.length ? `آخر فتح: ${new Date(shareAccessLog[0].accessed_at).toLocaleString("ar-EG")}` : "لم يتم فتح الرابط حتى الآن"} · {shareAccessExpanded ? "إخفاء السجل" : "عرض كل السجل"}</div></div><Eye className="h-5 w-5 text-primary" /></button>
          {shareAccessExpanded && <div className="mt-3 space-y-2">{shareAccessLog.length === 0 ? <p className="text-xs text-muted-foreground">لا توجد جلسات مسجلة.</p> : <>{shareAccessLog.map((entry, index) => <div key={`${entry.accessed_at}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-foreground/10 px-3 py-2 text-xs"><span>{entry.user_agent_label || "جهاز غير معروف"}</span><span className="text-muted-foreground" dir="ltr">{new Date(entry.accessed_at).toLocaleString("ar-EG")}</span></div>)}</>}</div>}
        </div>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setShareOpen(false)} disabled={shareBusy}>إغلاق</Button>
          <Button type="button" onClick={shareToken && shareEditingSettings ? saveShareSettings : generateShareLink} disabled={shareBusy || shareLoading || !selectedCustomer}>{shareBusy ? "جاري الحفظ..." : shareToken && shareEditingSettings ? "حفظ تعديلات الرابط" : shareUrl ? "إنشاء رابط جديد" : "توليد الرابط"}<Share2 className="me-2 h-4 w-4" /></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={shareRevokeConfirm} onOpenChange={(open) => { if (!shareBusy) setShareRevokeConfirm(open); }}>
      <DialogContent dir="rtl" className="max-w-md border-danger/20 bg-card/95">
        <DialogHeader><DialogTitle>إيقاف رابط المشاركة؟</DialogTitle><DialogDescription>لن يتمكن العميل من فتح الرابط بعد الإيقاف، ويمكنك إنشاء رابط جديد لاحقًا.</DialogDescription></DialogHeader>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setShareRevokeConfirm(false)} disabled={shareBusy}>إلغاء</Button><Button type="button" variant="destructive" onClick={async () => { setShareRevokeConfirm(false); await revokeShareLink(); }} disabled={shareBusy}>تأكيد الإيقاف</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </main></PageTransition></AppShell>;
}

function SummaryMetric({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone: string }) {
  return <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4"><div className="text-xs text-muted-foreground">{label}</div><div className={`mt-2 text-xl font-black tabular-nums ${tone}`}>{value}</div>{detail && <div className="mt-1 text-[11px] leading-5 text-muted-foreground">{detail}</div>}</div>;
}

function PaperMonthlyTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload ?? {};
  return <div className="rounded-xl border border-foreground/10 bg-background/95 px-3 py-2 text-xs shadow-xl"><div className="font-bold">{label}</div><div className="mt-1 text-success">السداد: {fmt(Number(point.amount ?? 0))} ج.م</div><div className="text-muted-foreground">عدد السدادات: {point.count ?? 0}</div></div>;
}

function PaperLedgerTimeline({ events, onEdit, onVoid, onRestore, voidingId }: { events: any[]; onEdit: (event: any) => void; onVoid: (event: any) => void; onRestore: (event: any) => void; voidingId: string | null }) {
  const [filter, setFilter] = useState<"active" | "voided" | "all">("active");
  const visibleEvents = events.filter((event) => filter === "all" || (filter === "voided" ? event.voided : !event.voided));
  return <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-2"><span className="px-2 text-xs font-bold text-muted-foreground">عرض السجل</span><div className="flex items-center gap-1" role="group" aria-label="فلترة تعاملات الدفتر الورقي">{([['active', 'الفعالة'], ['voided', 'الملغاة'], ['all', 'الكل']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${filter === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"}`}>{label} <span className="ms-1 opacity-70">{value === "all" ? events.length : events.filter((event) => value === "voided" ? event.voided : !event.voided).length}</span></button>)}</div></div>{visibleEvents.length === 0 ? <div className="rounded-2xl border border-dashed border-foreground/15 p-8 text-center text-sm text-muted-foreground">لا توجد سجلات {filter === "voided" ? "ملغاة" : "فعالة"} لعرضها.</div> : visibleEvents.map((event) => {
    const isProduct = event.eventType === "product";
    return <div key={`${event.eventType}-${event.id}`} className={`flex items-start justify-between gap-4 rounded-2xl border p-4 ${isProduct ? "border-danger/25 bg-danger/[0.045]" : "border-primary/15 bg-primary/[0.035]"}`}>
      <div className="min-w-0">
        <div className={`font-bold ${isProduct ? "text-danger" : "text-foreground"}`}>{isProduct ? `أخذ منتج: ${event.productName}` : "سداد ورقي"}{event.voided && <Badge variant="outline" className="ms-2 border-danger/30 text-danger">العملية ملغاة</Badge>}</div>
        <div className="mt-1 text-xs text-muted-foreground">{isoToDDMMYYYY(event.eventDate)}{event.voidedAt ? ` · أُلغي في ${isoToDDMMYYYY(event.voidedAt)}` : ""}{event.notes ? ` · ${event.notes}` : ""}</div>
        {isProduct ? <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"><span>الكمية: <b>{event.quantity}</b></span><span>البيع: <b className="text-danger">{fmt(event.saleTotal)} ج.م</b></span><span className={event.profitAmount >= 0 ? "text-success" : "text-danger"}>الربح: <b>{fmt(event.profitAmount)} ج.م · {profitOnCostPercentage(Number(event.purchaseTotal ?? 0), Number(event.profitAmount ?? 0)).toFixed(2)}%</b></span>{event.voidReason && <span className="text-danger">سبب الإلغاء: <b>{event.voidReason}</b></span>}</div> : <div className="mt-2">{event.voided ? <Badge variant="outline" className="border-danger/30 text-danger">ملغى</Badge> : <Badge variant="outline" className="border-success/30 text-success">فعال</Badge>}{event.voidReason && <span className="ms-2 text-xs text-danger">سبب الإلغاء: {event.voidReason}</span>}</div>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">{isProduct ? <strong className="whitespace-nowrap text-danger">منتج ورقي</strong> : <strong className={`whitespace-nowrap text-lg ${event.voided ? "text-muted-foreground line-through" : "text-success"}`}>{fmt(event.amount)} ج.م</strong>}{!event.voided && <div className="flex items-center gap-1"><Button type="button" size="icon" variant="ghost" title="تعديل التعامل" aria-label="تعديل التعامل" disabled={voidingId === event.id} onClick={() => onEdit(event)}><Pencil className="h-4 w-4" /></Button><Button type="button" size="icon" variant="ghost" title="إلغاء السداد" aria-label="إلغاء السداد" disabled={voidingId === event.id} onClick={() => onVoid(event)}><Trash2 className="h-4 w-4 text-danger" /></Button></div>}{event.voided && <Button type="button" size="icon" variant="ghost" title="استرجاع السداد" aria-label="استرجاع السداد" disabled={voidingId === event.id} onClick={() => onRestore(event)}><Check className="h-4 w-4 text-success" /></Button>}</div>
    </div>;
  })}</div>;
}
