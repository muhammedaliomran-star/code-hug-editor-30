import { BezelCard } from "@/components/BezelCard";
import { EmptyState } from "@/components/EmptyState";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Users } from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { Reveal } from "@/components/Reveal";

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { useLocation } from "@/lib/router-compat";
import CustomerDetailsPage from "@/pages/CustomerDetails";
import * as XLSX from "xlsx";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { CustomerImportDialog } from "@/components/CustomerImportDialog";
import { QuickPayCustomerDialog } from "@/components/QuickPayCustomerDialog";
import { CustomerCardModal } from "@/components/CustomerCardModal";
import { getCustomerCode } from "@/lib/customer-utils";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import {
  useDB,
  db,
  fmt,
  aiScript,
  isDueDay,
  type Customer,
} from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Plus,
  Search,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  FilePlus2,
  Upload,
  AlertTriangle,
  Banknote,
  QrCode,
  CalendarClock,
  Lock,
  MessageCircle,
  Pencil,
  Trash2,
  Info,
  Wallet,
  TrendingUp,
  BadgeCheck,
  BookOpen,
  MoreHorizontal,
  MoreVertical,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import { FilterChips } from "@/components/FilterChips";
import { ActionButton } from "@/components/ActionButton";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { pdfDocument, openPdfDocument } from "@/lib/pdf-doc";
import { usePrivacy } from "@/lib/privacy";
import { StarRating } from "@/components/StarRating";
import { StatusBadge } from "@/components/StatusBadge";
import { CustomerTypeBadge } from "@/components/CustomerTypeBadge";
import { recordAuditLog } from "@/lib/audit";
import { CustomerDebtSettlementDialog } from "@/components/customers/CustomerDebtSettlementDialog";

// Extracted components
import { CustomerDialog } from "@/components/customers/CustomerDialog";
import { PaymentHistoryDialog } from "@/components/customers/PaymentHistoryDialog";
import { AiScriptDialog } from "@/components/customers/AiScriptDialog";
import {
  SortChip,
  customerMetrics,
  WhatsAppIcon,
  escapeHtml,
  type SortKey,
  type SortDir,
  type FilterTab,
} from "@/components/customers/customer-helpers";

export default function Page() {
  const { pathname } = useLocation();
  const customerId = pathname.match(/^\/customers\/([^/]+)$/)?.[1];
  if (customerId) return <CustomerDetailsPage customerId={customerId} />;
  return (
    <AppShell>
      <PageTransition>
        <CustomersPage />
      </PageTransition>
    </AppShell>
  );
}

const FILTERS: { value: FilterTab; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "installment", label: "عملاء قسط" },
  { value: "dueToday", label: "مستحق اليوم" },
  { value: "overdue", label: "المتأخرون" },
  { value: "cash", label: "عملاء فوري" },
  { value: "active", label: "نشط" },
  { value: "frozen", label: "المجمدون" },
  { value: "bajah", label: "عملاء بجحين" },
  { value: "debtors", label: "عليهم مديونية" },
  { value: "outsideBook", label: "خارج الدفتر" },
  { value: "settled", label: "الخالصون" },
  { value: "archived", label: "المؤرشفون" },
];

// ===== حفظ/استرجاع حالة قائمة العملاء عند الدخول لبروفايل عميل والعودة =====
const CUSTOMERS_LIST_STATE_KEY = "segilly_customers_list_state";

type CustomersListState = {
  anchorId?: string;
  scrollTop?: number;
  pageY?: number;
  q?: string;
  customerBookNumber?: string;
  filter?: FilterTab;
  dueDayFilter?: string;
  sortKey?: SortKey;
  sortDir?: SortDir;
};

const readCustomersListState = (): CustomersListState | null => {
  try {
    const raw = sessionStorage.getItem(CUSTOMERS_LIST_STATE_KEY);
    return raw ? (JSON.parse(raw) as CustomersListState) : null;
  } catch {
    return null;
  }
};

function CustomersPage() {
  const data = useDB();
  const navigate = useNavigate();
  const location = useLocation();
  // استرجاع حالة القائمة (بحث/فلتر/ترتيب) عند العودة من بروفايل عميل
  const savedListState = useMemo(readCustomersListState, []);
  const [q, setQ] = useState(savedListState?.q ?? "");
  const [customerBookNumber, setCustomerBookNumber] = useState(savedListState?.customerBookNumber ?? "");
  const [filter, setFilter] = useState<FilterTab>(savedListState?.filter ?? "debtors");
  const [dueDayFilter, setDueDayFilter] = useState<string>(savedListState?.dueDayFilter ?? "all");
  const [scriptFor, setScriptFor] = useState<Customer | null>(null);
  const [historyFor, setHistoryFor] = useState<Customer | null>(null);
  const [quickPayFor, setQuickPayFor] = useState<{ customer: Customer; balance: number } | null>(null);
  const [cardFor, setCardFor] = useState<{ customer: Customer; balance: number } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const { privacy, toggle } = usePrivacy();
  const [sortKey, setSortKey] = useState<SortKey>(savedListState?.sortKey ?? "bookNumber");
  const [sortDir, setSortDir] = useState<SortDir>(savedListState?.sortDir ?? "asc");
  const [permanentDeleteCustomer, setPermanentDeleteCustomer] = useState<Customer | null>(null);
  const [permanentDeletePin, setPermanentDeletePin] = useState("");
  const [permanentDeleteBusy, setPermanentDeleteBusy] = useState(false);
  const [settlementFor, setSettlementFor] = useState<{ customer: Customer; balance: number } | null>(null);
  const [markPaidBusyId, setMarkPaidBusyId] = useState<string | null>(null);

  // الرجوع في تسوية سابقة: يُعاد المبلغ إلى مديونية العميل بدون حركة خزينة.
  async function undoSettlement(adjustmentId: string) {
    if (markPaidBusyId) return;
    setMarkPaidBusyId(adjustmentId);
    try {
      await db.voidCustomerBalanceAdjustment(adjustmentId);
      toast.success("تم الرجوع في التسوية وإعادة المبلغ إلى مديونية العميل");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر الرجوع في التسوية");
    } finally {
      setMarkPaidBusyId(null);
    }
  }

  // تعليم العميل كـ «مسدّد» بإعفاء من المديونية بدون أي حركة في الخزينة.
  async function markCustomerPaid(customerId: string, balance: number) {
    if (markPaidBusyId || balance <= 0) return;
    setMarkPaidBusyId(customerId);
    try {
      const result = await db.applyCustomerBalanceAdjustment({
        customerId,
        amount: balance,
        kind: "write_off",
        reason: "سداد يدوي من قبل المستخدم",
        notes: "تم السداد من خارج النظام",
      });
      toast.success("تم تسوية مديونية العميل بدون تأثير على الخزينة", {
        duration: 12000,
        action: result.adjustmentId
          ? { label: "تراجع", onClick: () => void undoSettlement(result.adjustmentId) }
          : undefined,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تسوية مديونية العميل");
    } finally {
      setMarkPaidBusyId(null);
    }
  }

  // العملاء المتأخرون فعليًا حسب جدول الأقساط (RPC get_overdue_customers).
  // لو الـ RPC مش متاح (migration لسه مش مطبّق) بنرجع للمعيار القديم worstLate.
  // قبلها بنولّد جدول أقساط للأرصدة الافتتاحية الناقصة مرة واحدة لكل جلسة (idempotent).
  const [overdueMap, setOverdueMap] = useState<Record<string, { daysLate: number; amount: number }>>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!sessionStorage.getItem("segilly_legacy_schedules_done")) {
          await db.generateMissingLegacySchedules();
          sessionStorage.setItem("segilly_legacy_schedules_done", "1");
        }
      } catch { /* الـ RPC لسه مش مطبّق — نتجاهل ونكمل */ }
      try {
        const map = await db.getOverdueCustomers();
        if (alive) setOverdueMap(map);
      } catch { /* نكمل بالمعيار القديم بهدوء */ }
    })();
    return () => { alive = false; };
  }, [data.invoices, data.customers]);

  useEffect(() => {
    const requestedFilter = new URLSearchParams(location.search).get("filter");
    if (FILTERS.some(({ value }) => value === requestedFilter)) {
      setFilter(requestedFilter as FilterTab);
    }
  }, [location.search]);

  // مرجع كارت القائمة عشان نلاقي الـ viewport بتاعها بس (مفيش داعي نعدّي على ScrollAreas تانية في السايدبار)
  const listScrollRef = useRef<HTMLDivElement>(null);
  const getListViewport = () =>
    listScrollRef.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]") ?? null;

  // حفظ موضع التمرير وحالة القائمة قبل فتح بروفايل عميل
  const persistListState = (anchorId: string) => {
    try {
      const viewport = getListViewport();
      const state: CustomersListState = {
        anchorId,
        scrollTop: viewport?.scrollTop ?? 0,
        pageY: window.scrollY,
        q,
        customerBookNumber,
        filter,
        dueDayFilter,
        sortKey,
        sortDir,
      };
      sessionStorage.setItem(CUSTOMERS_LIST_STATE_KEY, JSON.stringify(state));
    } catch {
      // التخزين غير متاح — نتجاهل بهدوء
    }
  };

  const enriched = useMemo(() => data.customers.map((c) => {
    const standaloneReceipts = data.paymentVouchers
      .filter((voucher) => voucher.customerId === c.id && voucher.type === "receipt")
      // سند المقدم مستبعد لأن مبلغه داخل invoices.paid بالفعل (يمنع احتسابه مرتين).
      .filter((voucher) => (voucher.status ?? "active") === "active" && !voucher.paymentId && !voucher.invoiceId)
      .reduce((sum, voucher) => sum + voucher.amount, 0);
    return { c, m: customerMetrics(data.invoices, c, standaloneReceipts) };
  }), [data.customers, data.invoices, data.paymentVouchers]);

  // معيار «المتأخر»: من جدول الأقساط (فواتير + أرصدة افتتاحية)،
  // واحتياطيًا المعيار القديم worstLate لو الـ RPC لسه مش متاح.
  const overdueById = useMemo(() => {
    const map = new Map<string, { daysLate: number; amount: number }>();
    for (const { c, m } of enriched) {
      const od = overdueMap[c.id] ?? (m.worstLate > 1 ? { daysLate: m.worstLate, amount: 0 } : null);
      if (od) map.set(c.id, od);
    }
    return map;
  }, [enriched, overdueMap]);

  const counts = useMemo(() => {
    let overdue = 0,
      overdueAmount = 0,
      bajah = 0,
      settled = 0,
      installment = 0,
      cash = 0,
      active = 0,
      frozen = 0,
      debtors = 0,
      outsideBook = 0,
      dueToday = 0;
    for (const { c, m } of enriched) {
      if (c.archived) continue;
      const od = overdueById.get(c.id);
      if (od) {
        overdue++;
        overdueAmount += od.amount || 0;
      }
      if (c.status === "defaulter" || Math.max(m.worstLate, od?.daysLate ?? 0) > 30) bajah++;
      if (m.balance <= 0) settled++;
      if (m.balance > 0) debtors++;
      if (!String(c.paperLedgerNumber ?? "").trim()) outsideBook++;
      if (c.frozen) frozen++;
      else active++;
      if (c.customerType === "cash") cash++;
      else {
        installment++;
        if (isDueDay(c.dueDay) && m.balance > 0) dueToday++;
      }
    }
    return { all: enriched.filter(({ c }) => !c.archived).length, installment, cash, active, frozen, overdue, overdueAmount, dueToday, bajah, debtors, outsideBook, settled, archived: enriched.filter(({ c }) => c.archived).length };
  }, [enriched, overdueById]);

  const debtStats = useMemo(() => {
    const totalDebt = enriched.reduce((s, x) => s + Math.max(0, x.m.balance), 0);
    const now = Date.now();
    const week = 7 * 86400000;
    let thisWeek = 0,
      prevWeek = 0,
      thisMonth = 0,
      dueTodayAmount = 0;
    const nowDate = new Date();
    const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();
    for (const p of data.payments) {
      if (p.voided) continue;
      const t = new Date(p.paidAt).getTime();
      if (now - t <= week) thisWeek += p.amount;
      else if (now - t <= 2 * week) prevWeek += p.amount;
      if (t >= monthStart && t <= now) thisMonth += p.amount;
    }
    for (const voucher of data.paymentVouchers) {
      if (voucher.type !== "receipt" || voucher.paymentId || (voucher.status ?? "active") !== "active") continue;
      const t = new Date(`${voucher.voucherDate}T12:00:00`).getTime();
      if (now - t <= week) thisWeek += voucher.amount;
      else if (now - t <= 2 * week) prevWeek += voucher.amount;
      if (t >= monthStart && t <= now) thisMonth += voucher.amount;
    }
    const debtors = enriched.filter((x) => x.m.balance > 0).length;
    dueTodayAmount = enriched
      .filter(({ c, m }) => c.customerType !== "cash" && isDueDay(c.dueDay) && m.balance > 0)
      .reduce((sum, { m }) => sum + m.balance, 0);
    const trendPct =
      prevWeek > 0 ? Math.round(((thisWeek - prevWeek) / prevWeek) * 100) : thisWeek > 0 ? 100 : 0;
    return { totalDebt, thisWeek, thisMonth, dueTodayAmount, trendPct, debtors };
  }, [enriched, data.payments]);

  const list = useMemo(() => {
    const filtered = enriched
      .filter(({ c, m }) => {
        if (filter === "archived") return !!c.archived;
        if (c.archived) return false;
        if (filter === "installment") return c.customerType !== "cash";
        if (filter === "dueToday") return c.customerType !== "cash" && isDueDay(c.dueDay);
        if (filter === "cash") return c.customerType === "cash";
        if (filter === "active") return !c.frozen;
        if (filter === "debtors") return m.balance > 0;
        if (filter === "outsideBook") return !String(c.paperLedgerNumber ?? "").trim();
        if (filter === "overdue") return overdueById.has(c.id);
        if (filter === "frozen") return !!c.frozen;
        if (filter === "bajah") return c.status === "defaulter" || Math.max(m.worstLate, overdueById.get(c.id)?.daysLate ?? 0) > 30;
        if (filter === "settled") return m.balance <= 0;
        return true;
      })
      .filter(({ c }) => {
        if (dueDayFilter === "all") return true;
        return c.customerType !== "cash" && String(c.dueDay) === dueDayFilter;
      })
      .filter(({ c }) => {
        if (!q) return true;
        const qClean = q.trim().toLowerCase();
        const code = getCustomerCode(c).toLowerCase();
        return (
          c.name.toLowerCase().includes(qClean) ||
          c.phone.includes(qClean) ||
          (c.address && c.address.toLowerCase().includes(qClean)) ||
          code.includes(qClean)
        );
      })
      .filter(({ c }) => {
        const bookNumber = customerBookNumber.trim().toLowerCase();
        return !bookNumber || String(c.paperLedgerNumber ?? "").trim().toLowerCase().includes(bookNumber);
      });
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "balance") return (a.m.balance - b.m.balance) * dir;
      if (sortKey === "bookNumber") {
        const aBookNumber = String(a.c.paperLedgerNumber ?? "").trim();
        const bBookNumber = String(b.c.paperLedgerNumber ?? "").trim();
        const aNumber = Number(aBookNumber);
        const bNumber = Number(bBookNumber);
        const aHasNumber = aBookNumber.length > 0 && Number.isFinite(aNumber);
        const bHasNumber = bBookNumber.length > 0 && Number.isFinite(bNumber);
        if (aHasNumber && bHasNumber && aNumber !== bNumber) return (aNumber - bNumber) * dir;
        if (aHasNumber !== bHasNumber) return aHasNumber ? -1 : 1;
        return aBookNumber.localeCompare(bBookNumber, "ar") * dir;
      }
      return a.c.name.localeCompare(b.c.name, "ar") * dir;
    });
  }, [enriched, q, customerBookNumber, filter, dueDayFilter, sortKey, sortDir, overdueById]);

  const hasActiveFilters = q.trim().length > 0 || customerBookNumber.trim().length > 0 || filter !== "debtors" || dueDayFilter !== "all";
  const clearFilters = () => {
    setQ("");
    setCustomerBookNumber("");
    setFilter("debtors");
    setDueDayFilter("all");
  };

  // إرجاع القائمة لنفس العميل (بطاقة العميل في منتصف الرف + الصفحة في مكانها)
  const listRestoredRef = useRef(false);
  useEffect(() => {
    if (listRestoredRef.current || data.loading || list.length === 0 || !savedListState?.anchorId) return;
    const viewport = getListViewport();
    if (!viewport) return;
    listRestoredRef.current = true;
    const anchorId = savedListState.anchorId;
    const card = viewport.querySelector<HTMLElement>(`[data-customer-card="${anchorId}"]`);
    const targetTop = Math.max(0, Number(savedListState.scrollTop ?? 0));
    const savedPageY = savedListState.pageY;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (card) {
          // وقّف بطاقة العميل في منتصف الرف مهما تغيّر طول القائمة
          const delta =
            card.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            (viewport.clientHeight - card.offsetHeight) / 2;
          viewport.scrollTop += delta;
        } else {
          viewport.scrollTop = targetTop;
        }
        if (typeof savedPageY === "number") {
          window.scrollTo({ top: Math.max(0, savedPageY) });
        } else {
          // مفيش موضع صفحة محفوظ — وقّف القائمة نفسها فوق الشاشة
          const root = listScrollRef.current;
          if (root) {
            window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + window.scrollY - 32) });
          }
        }
      });
    });
  }, [data.loading, list.length, savedListState]);

  if (data.loading) return <PageLoadingSkeleton type="table" />;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "balance" ? "desc" : "asc");
    }
  };

  const exportExcel = () => {
    if (list.length === 0) {
      toast.error("لا توجد بيانات عملاء لتصديرها");
      return;
    }

    const exportData = list.map(({ c, m }, idx) => ({
      "م": idx + 1,
      "كود العميل": getCustomerCode(c),
      "اسم العميل": c.name,
      "رقم الهاتف": c.phone,
      "العنوان": c.address || "—",
      "نوع العميل": c.customerType === "cash" ? "فوري (نقدي)" : "أقساط",
      "حالة الالتزام": c.status === "committed" ? "ملتزم" : c.status === "defaulter" ? "مماطل" : "عادي",
      "التقييم (من 5)": c.rating,
      "إجمالي المعاملات (ج.م)": m.totalCharged,
      "إجمالي المسدد (ج.م)": m.totalPaid,
      "المديونية المتبقية (ج.م)": m.balance,
      "يوم القسط الشهري": c.customerType === "installment" ? `يوم ${c.dueDay}` : "—",
      "سقف المديونية (ج.م)": c.creditLimit > 0 ? c.creditLimit : "بدون حد",
      "أقصى تأخير (أيام)": Math.max(m.worstLate, overdueById.get(c.id)?.daysLate ?? 0),
      "حالة الحساب": c.frozen ? "مجمد" : "نشط",
      "تاريخ الانضمام": isoToDDMMYYYY(c.joiningDate),
      "ملاحظات": c.notes || "—",
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    ws["!cols"] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 24 },
      { wch: 16 },
      { wch: 24 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 20 },
      { wch: 18 },
      { wch: 20 },
      { wch: 16 },
      { wch: 18 },
      { wch: 16 },
      { wch: 14 },
      { wch: 16 },
      { wch: 30 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "كشف العملاء");
    const todayStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `كشف_العملاء_${todayStr}.xlsx`);
    toast.success("تم تصدير كشف العملاء بصيغة Excel بنجاح");
  };

  const exportPDF = () => {
    const tabLabel: Record<FilterTab, string> = {
      all: "كل العملاء",
      installment: "عملاء الأقساط",
      dueToday: "مستحقات اليوم",
      cash: "العملاء الفوريون",
      overdue: "العملاء المتأخرون",
      frozen: "العملاء المجمدون",
      bajah: "العملاء البجحون",
      debtors: "العملاء عليهم مديونية",
      outsideBook: "العملاء خارج الدفتر",
      settled: "العملاء الخالصون",
      archived: "العملاء المؤرشفون",
    };
    const today = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const rows = list
      .map(({ c, m }, i) => {
        const late = Math.max(m.worstLate, overdueById.get(c.id)?.daysLate ?? 0);
        return `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(c.name)}</td>
        <td dir="ltr">${escapeHtml(c.phone)}</td>
        <td>${escapeHtml(c.address || "—")}</td>
        <td class="num">${fmt(m.totalCharged)}</td>
        <td class="num ok">${fmt(m.totalPaid)}</td>
        <td class="num ${m.balance > 0 ? "due" : ""}">${fmt(m.balance)}</td>
        <td>${late > 0 ? `<span class="tag purchase">${late} يوم</span>` : "—"}</td>
      </tr>`;
      })
      .join("");
    const totalDue = list.reduce((s, x) => s + Math.max(0, x.m.balance), 0);
    const totalCharged = list.reduce((s, x) => s + x.m.totalCharged, 0);
    const totalPaid = list.reduce((s, x) => s + x.m.totalPaid, 0);
    const body = `
<h2 class="sec">بيانات العملاء</h2>
<div class="t-wrap"><table>
  <thead><tr>
    <th>م</th><th>اسم العميل</th><th>الهاتف</th><th>العنوان</th>
    <th class="num">إجمالي المعاملات</th><th class="num">إجمالي المسدد</th><th class="num">المتبقي</th><th>أقصى تأخير</th>
  </tr></thead>
  <tbody>${rows || `<tr><td colspan="8" class="empty">لا توجد بيانات</td></tr>`}</tbody>
  <tfoot><tr>
    <td colspan="4">الإجماليات</td>
    <td class="num">${fmt(totalCharged)}</td>
    <td class="num">${fmt(totalPaid)}</td>
    <td class="num">${fmt(totalDue)}</td>
    <td>—</td>
  </tr></tfoot>
</table></div>
<div class="sig"><div>توقيع المسؤول</div><div>الختم الرسمي</div></div>`;
    const html = pdfDocument({
      docTitle: "كشف حساب العملاء — سِجلّي",
      badge: "كشف حساب عملاء",
      title: "كشف حساب العملاء",
      lede: `تقرير رسمي يوضّح أرصدة العملاء والمتأخرات — ${tabLabel[filter]}.`,
      meta: [
        { label: "تاريخ التقرير", value: today },
        { label: "التصنيف", value: tabLabel[filter] },
        { label: "عدد العملاء", value: String(list.length) },
      ],
      kpis: [
        { label: "عدد العملاء", value: String(list.length) },
        { label: "إجمالي المعاملات", value: `${fmt(totalCharged)} ج.م`, tone: "brand" },
        { label: "إجمالي المسدد", value: `${fmt(totalPaid)} ج.م` },
        { label: "الديون بالخارج", value: `${fmt(totalDue)} ج.م`, tone: "danger" },
      ],
      body,
      page: "A4 landscape",
    });
    if (!openPdfDocument(html, { autoPrint: true, features: "width=980,height=760" })) {
      toast.error("الرجاء السماح بفتح النوافذ المنبثقة لتصدير PDF");
      return;
    }
    toast.success("جاري تجهيز كشف الحساب...");
  };

  return (
    <>
      <PageHeader
        title="العملاء"
        subtitle="إدارة بيانات العملاء، تقييم الائتمان، ومتابعة الأقساط والمديونيات"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ActionButton
                    tone={privacy ? "primary" : "surface"}
                    onClick={toggle}
                    aria-pressed={privacy}
                    icon={privacy ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                   />
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  يطمس كل المبالغ المالية في الجدول لإخفائها عن أعين المتطفلين.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <DropdownMenu dir="rtl">
              <DropdownMenuTrigger asChild>
                <ActionButton tone="surface" title="المزيد" icon={<MoreHorizontal className="h-4 w-4" />} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48 text-right">
                <DropdownMenuItem onClick={() => setImportOpen(true)}>
                  <Upload className="me-2 h-4 w-4" /> استيراد من Excel
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportExcel} disabled={list.length === 0}>
                  <FileSpreadsheet className="me-2 h-4 w-4" /> تصدير Excel
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportPDF} disabled={list.length === 0}>
                  <FileDown className="me-2 h-4 w-4" /> تصدير PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <CustomerDialog
              trigger={
                <ActionButton icon={<Plus className="h-4 w-4" />}>
                  إضافة عميل
                </ActionButton>
              }
            />
          </div>
        }
      />

      {/* ===== Bento: KPI + بحث + فلاتر ===== */}
      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Reveal className="col-span-full h-full">
          <MetricCard
            hero
            className="h-full"
            icon={Wallet}
            label="إجمالي الديون بالخارج"
            value={debtStats.totalDebt}
            format={(n) => `${fmt(n)} ج.م`}
            masked={privacy}
            sub={
              <>
                موزعة على {debtStats.debtors} عميل من إجمالي {counts.all}
                {" · "}
                {debtStats.trendPct >= 0 ? "تحصيل" : "تراجع"} {Math.abs(debtStats.trendPct)}٪
              </>
            }
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={TrendingUp}
            label="محصّل هذا الأسبوع"
            value={debtStats.thisWeek}
            tone="positive"
            format={(n) => `${fmt(n)} ج.م`}
            masked={privacy}
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={AlertTriangle}
            label="متأخرون"
            value={counts.overdue}
            tone="danger"
            format={(n) => String(Math.round(n))}
            sub={counts.overdueAmount > 0 ? `${fmt(counts.overdueAmount)} ج.م متأخر` : "أقساط متجاوزة الموعد"}
            masked={privacy}
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={BadgeCheck}
            label="خالصون"
            value={counts.settled}
            tone="positive"
            format={(n) => String(Math.round(n))}
            masked={privacy}
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={Users}
            label="إجمالي العملاء"
            value={counts.all}
            tone="info"
            format={(n) => String(Math.round(n))}
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={CalendarClock}
            label="مستحق اليوم"
            value={counts.dueToday}
            tone="warning"
            format={(n) => String(Math.round(n))}
            sub={`${fmt(debtStats.dueTodayAmount)} ج.م`}
            masked={privacy}
          />
        </Reveal>
        <Reveal className="h-full">
          <MetricCard
            mini
            className="h-full"
            icon={Wallet}
            label="تحصيلات هذا الشهر"
            value={debtStats.thisMonth}
            tone="positive"
            format={(n) => `${fmt(n)} ج.م`}
            masked={privacy}
          />
        </Reveal>
      </div>

      {/* شريط التحكّم: فلاتر + بحث + يوم القسط */}
      <Reveal delay={80} className="sticky-search-bar mb-8">
        <BezelCard
          variant="flat"
          className="flex flex-col gap-3.5 p-3.5"
        >
          <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_minmax(16rem,0.42fr)]">
            <div className="relative min-w-0">
                <Search className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="ابحث بالاسم أو الهاتف..."
                  className="h-11 rounded-full border-0 bg-background/40 pr-11 shadow-[inset_0_0_0_1px_hsl(0_0%_100%/0.06)] focus-visible:ring-1 focus-visible:ring-primary/40 text-sm"
                />
            </div>
            <div className="relative min-w-0">
                <Search className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
                <Input
                  value={customerBookNumber}
                  onChange={(e) => setCustomerBookNumber(e.target.value)}
                  placeholder="رقم العميل في الدفتر..."
                  inputMode="numeric"
                  aria-label="رقم العميل في الدفتر"
                  className="h-11 rounded-full border-primary/15 bg-primary/[0.04] pr-11 shadow-[inset_0_0_0_1px_hsl(0_0%_100%/0.06)] focus-visible:ring-1 focus-visible:ring-primary/40 text-sm"
                />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/20 pt-3">
            <div className="flex items-center gap-2">
              <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">عرض أقساط يوم:</span>
              <Select value={dueDayFilter} onValueChange={setDueDayFilter}>
                <SelectTrigger className="h-9 w-[130px] rounded-full border-border/60 bg-background/60 text-xs">
                  <SelectValue placeholder="كل الأيام" />
                </SelectTrigger>
                <SelectContent dir="rtl" className="max-h-60">
                  <SelectItem value="all">كل الأيام</SelectItem>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <SelectItem key={d} value={String(d)}>يوم {d} من الشهر</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters} className="h-9 gap-1.5 rounded-full px-3 text-xs font-bold text-muted-foreground hover:text-danger">
                <Trash2 className="h-3.5 w-3.5" /> مسح الفلاتر
              </Button>
            )}
          </div>

          <div className="border-t border-border/20 pt-1">
            <FilterChips
              value={filter}
              onChange={setFilter}
              options={FILTERS.filter((item) => item.value === "all" || item.value === "overdue" || counts[item.value] > 0 || filter === item.value).map((item) => ({ value: item.value, label: item.label, count: counts[item.value] }))}
              className="flex-wrap"
            />
          </div>
        </BezelCard>
      </Reveal>

      {/* ===== قائمة العملاء: صفوف-بطاقات ===== */}
      <Reveal delay={140}>
        <div className="mb-3 flex items-center justify-between gap-3 px-2">
          <div className="flex items-center gap-1.5">
            <SortChip
              label="الاسم"
              active={sortKey === "name"}
              dir={sortDir}
              onClick={() => toggleSort("name")}
            />
            <SortChip
              label="الديون"
              active={sortKey === "balance"}
              dir={sortDir}
              onClick={() => toggleSort("balance")}
            />
            <SortChip
              label="رقم الدفتر"
              active={sortKey === "bookNumber"}
              dir={sortDir}
              onClick={() => toggleSort("bookNumber")}
            />
          </div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
            {list.length} / {counts.all}
          </div>
        </div>

        {list.length === 0 ? (
          <BezelCard variant="flat" className="px-6 py-10">
            <EmptyState
              icon={Users}
              title="لا يوجد عملاء بعد."
              hint="أضف أول عميل وابدأ تسجيل فواتيره وأقساطه من مكان واحد."
              action={
                <CustomerDialog
                  trigger={
                    <ActionButton icon={<Plus className="h-4 w-4" />}>
                      إضافة أول عميل
                    </ActionButton>
                  }
                />
              }
            />
          </BezelCard>
        ) : (
          <ScrollArea
            ref={listScrollRef}
            className="h-[60vh] min-h-[18rem] max-h-[44rem] overscroll-contain sm:h-[64vh]"
            aria-label="قائمة العملاء"
          >
            <div className="flex flex-col gap-3 pl-1">
              {list.map(({ c, m }, idx) => {
                const od = overdueById.get(c.id);
                const lateDays = Math.max(m.worstLate, od?.daysLate ?? 0);
                const overdue7 = lateDays > 7;
                const lateLabel = lateDays > 0 ? `متأخر ${lateDays} يوم` : null;
                const message = aiScript(c, m.balance, lateDays);
                const waPhone = c.phone.replace(/^0/, "20");
                const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
                const overLimit = c.creditLimit > 0 && m.balance >= c.creditLimit;
                const initial = c.name.trim().slice(0, 1) || "؟";
                const nextInstallment = c.customerType === "installment"
                  ? data.invoices
                      .filter((invoice) => invoice.customerId === c.id && invoice.status !== "cancelled" && invoice.paid < invoice.total)
                      .sort((a, b) => a.firstDueDate.localeCompare(b.firstDueDate))[0]
                  : undefined;
                return (
                  <div
                    key={c.id}
                    data-customer-card={c.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`عرض تفاصيل العميل ${c.name}`}
                    onClick={(event) => {
                      const target = event.target as HTMLElement;
                      if (target.closest("button, a, [role=menuitem]")) return;
                      persistListState(c.id);
                      navigate({ to: "/customers/$customerId", params: { customerId: c.id } });
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        persistListState(c.id);
                        navigate({ to: "/customers/$customerId", params: { customerId: c.id } });
                      }
                    }}
                    className="group bezel-shell bezel-lift cursor-pointer animate-[fade-in_0.5s_cubic-bezier(0.32,0.72,0,1)_both]"
                    style={{ animationDelay: `${Math.min(idx, 12) * 45}ms` }}
                  >
                    <div dir="ltr" className="bezel-core grid grid-cols-1 items-center gap-5 p-4 sm:p-5 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.1fr)] md:gap-6">
                      {/* الهوية */}
                      <div dir="rtl" className="flex min-w-0 items-center gap-3 md:order-3 md:justify-self-end">
                        <span
                          className={cn(
                            "text-display grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg font-bold",
                            c.status === "defaulter"
                              ? "bg-danger/12 text-danger ring-1 ring-danger/25"
                              : c.status === "committed"
                                ? "bg-success/12 text-success ring-1 ring-success/25"
                                : "bg-primary/12 text-primary ring-1 ring-primary/25",
                          )}
                        >
                          {initial}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-base font-black leading-tight">{c.name}</span>
                             <button
                              type="button"
                              onClick={() => setCardFor({ customer: c, balance: m.balance })}
                               className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-mono font-black text-primary ring-1 ring-primary/20 transition-[background-color,transform] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-primary/15 active:scale-[0.98] shrink-0"
                              title="عرض بطاقة و QR العميل"
                            >
                              <QrCode className="h-3 w-3" />
                              {getCustomerCode(c)}
                            </button>
                            {c.paperLedgerNumber && (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono font-black text-amber-300 ring-1 ring-amber-500/20"
                                title="رقم العميل في الدفتر الورقي"
                              >
                                <BookOpen className="h-3 w-3" />
                                دفتر {c.paperLedgerNumber}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-numeric mt-0.5 truncate text-xs text-muted-foreground"
                            dir="ltr"
                          >
                            {c.phone}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {c.frozen && (
                              <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/30 text-[10px] font-bold gap-1">
                                <Lock className="w-3 h-3" />
                                مجمد
                              </Badge>
                            )}
                            {c.status === "defaulter" && c.notes ? (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="cursor-help">
                                      <StatusBadge status={c.status} />
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="max-w-xs text-right">
                                    <div className="mb-1 font-bold">ملاحظات سابقة:</div>
                                    <div className="whitespace-pre-wrap text-xs">{c.notes}</div>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            ) : (
                              <StatusBadge status={c.status} />
                            )}
                             <CustomerTypeBadge type={c.customerType} />
                             {c.customerType === "installment" && (
                               <Badge variant="outline" className="bg-foreground/[0.04] text-muted-foreground text-[10px] gap-1 font-medium">
                                 <CalendarClock className="w-3 h-3" />
                                 {nextInstallment ? `القسط القادم ${isoToDDMMYYYY(nextInstallment.firstDueDate)}` : "لا يوجد قسط مجدول"}
                               </Badge>
                             )}
                            <StarRating value={c.rating} />
                          </div>
                        </div>
                      </div>

                      {/* المديونية */}
                      <div dir="rtl" className="min-w-0 md:order-2">
                        <div className="flex items-center gap-2">
                          <div
                            className={cn(
                              "text-numeric text-xl font-extrabold leading-none",
                              overdue7 ? "text-danger" : "text-foreground",
                              privacy && "privacy-blur",
                            )}
                          >
                            {fmt(m.balance)}{" "}
                            <span className="text-xs font-bold text-muted-foreground">ج.م</span>
                          </div>
                          {lateLabel && (
                            <span className="rounded-full bg-danger/12 px-2 py-0.5 text-[10px] font-bold text-danger ring-1 ring-danger/25">
                              {lateLabel}
                            </span>
                          )}
                          {/* زر «تم السداد»: إعفاء من المديونية بدون حركة خزينة */}
                          {m.balance > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              title="تعليم كمسدّد بدون تأثير على الخزينة"
                              aria-label="تعليم كمسدّد بدون تأثير على الخزينة"
                              disabled={markPaidBusyId !== null}
                              onClick={(e) => {
                                e.stopPropagation();
                                void markCustomerPaid(c.id, m.balance);
                              }}
                              className="h-6 gap-1 rounded-full border-success/30 bg-success/10 px-2 text-[10px] font-bold text-success hover:bg-success/20"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              تم السداد
                            </Button>
                          )}
                          {m.balance <= 0.01 && (c.balanceAdjustment ?? 0) > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              title="عرض التسويات السابقة والرجوع فيها"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSettlementFor({ customer: c, balance: m.balance });
                              }}
                              className="h-6 gap-1 rounded-full border-warning/30 bg-warning/10 px-2 text-[10px] font-bold text-warning hover:bg-warning/20"
                            >
                              <RotateCcw className="h-3 w-3" />
                              تراجع عن التسوية
                            </Button>
                          )}
                          {overLimit && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span
                                    className="grid h-6 w-6 shrink-0 cursor-help place-items-center rounded-full bg-danger/15 text-danger ring-1 ring-danger/40"
                                    aria-label="تجاوز سقف المديونية"
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs text-right">
                                  <div className="mb-0.5 font-bold text-danger">
                                    ⚠ تجاوز سقف المديونية
                                  </div>
                                  <div className="text-xs">
                                    المديونية ({fmt(m.balance)} ج.م) وصلت لسقف الائتمان (
                                    {fmt(c.creditLimit)} ج.م). يُمنع البيع الآجل لهذا العميل.
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                         <div className="mt-3 grid grid-cols-3 gap-2 text-[10px] font-bold text-muted-foreground">
                           <span className={cn(privacy && "privacy-blur")}>إجمالي<br /><b className="text-foreground">{fmt(m.totalCharged)} ج.م</b></span>
                           <span className={cn(privacy && "privacy-blur")}>المدفوع<br /><b className="text-success">{fmt(m.totalPaid)} ج.م</b></span>
                           <span className={cn(privacy && "privacy-blur")}>متبقي<br /><b className={overdue7 ? "text-danger" : "text-foreground"}>{fmt(Math.max(0, m.balance))} ج.م</b></span>
                         </div>
                         {(c.balanceAdjustment ?? 0) > 0 && (
                           <div className="mt-2 rounded-lg bg-warning/10 px-2 py-1 text-center text-[10px] font-bold text-warning">
                             تسوية حساب: {fmt(c.balanceAdjustment ?? 0)} ج.م
                           </div>
                         )}
                         <Progress value={m.paidPct} className="mt-2.5 h-1" />
                      </div>

                      {/* الإجراءات */}
                      <div dir="rtl" className="flex items-center justify-end gap-2 md:order-1 md:justify-self-start md:opacity-80 md:transition-opacity md:duration-500 md:ease-[cubic-bezier(0.32,0.72,0,1)] md:group-hover:opacity-100 md:focus-within:opacity-100">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1.5 rounded-full border-success/40 bg-success/10 px-3 text-xs font-black text-success hover:bg-success/20"
                          onClick={() => setQuickPayFor({ customer: c, balance: m.balance })}
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          تسجيل دفعة
                        </Button>
                        <DropdownMenu dir="rtl">
                          <DropdownMenuTrigger asChild>
                            <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary" aria-label="إجراءات العميل">
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-48 text-right">
                            <DropdownMenuItem onClick={() => setHistoryFor(c)}>
                              <Eye className="me-2 h-4 w-4 text-primary" /> سجل المدفوعات
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                window.location.assign(`/invoices/new?customer=${encodeURIComponent(c.id)}`)
                              }
                            >
                              <FilePlus2 className="me-2 h-4 w-4 text-primary" /> إنشاء فاتورة
                            </DropdownMenuItem>
                            {!c.archived && (
                              <DropdownMenuItem onClick={() => setSettlementFor({ customer: c, balance: m.balance })}>
                                <Wallet className="me-2 h-4 w-4 text-warning" />
                                {m.balance > 0.01 ? "تسوية/خصم من الحساب" : "التسويات السابقة / الرجوع فيها"}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem asChild>
                              <Link
                                to="/customers/$customerId"
                                params={{ customerId: c.id }}
                                onClick={() => persistListState(c.id)}
                              >
                                <Info className="me-2 h-4 w-4" /> تفاصيل العميل
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={async () => {
                                try {
                                  await db.updateCustomer(c.id, { frozen: !c.frozen });
                                  toast.success(c.frozen ? "تم إلغاء تجميد العميل" : "تم تجميد العميل ومنع البيع الآجل له");
                                } catch (error) {
                                  toast.error(error instanceof Error ? error.message : "تعذر تغيير حالة تجميد العميل");
                                }
                              }}
                            >
                              <Lock className={cn("me-2 h-4 w-4", c.frozen ? "text-success" : "text-warning")} />
                              {c.frozen ? "إلغاء تجميد العميل" : "تجميد العميل"}
                            </DropdownMenuItem>
                            <CustomerDialog
                              customer={c}
                              trigger={
                                <DropdownMenuItem onSelect={(event) => event.preventDefault()}>
                                  <Pencil className="me-2 h-4 w-4" /> تعديل بيانات العميل
                                </DropdownMenuItem>
                              }
                            />
                            <DropdownMenuItem asChild>
                              <a href={waUrl} target="_blank" rel="noopener noreferrer">
                                <WhatsAppIcon className="me-2 h-4 w-4 text-success" /> إرسال واتساب
                              </a>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setScriptFor(c)}>
                              <MessageCircle className="me-2 h-4 w-4 text-primary" /> اقتراح رسالة
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setCardFor({ customer: c, balance: m.balance })}>
                              <QrCode className="me-2 h-4 w-4" /> بطاقة العميل وQR
                            </DropdownMenuItem>
                            {c.archived && <DropdownMenuItem onSelect={async () => { try { await db.restoreCustomer(c.id); toast.success("تمت استعادة العميل"); } catch (error) { toast.error(error instanceof Error ? error.message : "تعذر استعادة العميل"); } }}>
                              <RotateCcw className="me-2 h-4 w-4" /> استعادة العميل
                            </DropdownMenuItem>}
                            {c.archived && <DropdownMenuItem className="text-danger focus:bg-danger/10 focus:text-danger" onSelect={() => { setPermanentDeletePin(""); setPermanentDeleteCustomer(c); }}>
                              <Trash2 className="me-2 h-4 w-4" /> حذف نهائي
                            </DropdownMenuItem>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <div className="border-s border-border/50 ps-1">
                        {!c.archived && <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="action-btn danger rounded-full text-danger hover:bg-danger/10 hover:text-danger"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>حذف العميل</AlertDialogTitle>
                              <AlertDialogDescription>
                                سيتم نقل العميل «{c.name}» إلى الأرشيف، مع الاحتفاظ بكل الفواتير والدفعات والسجل المالي. يمكنك استعادته لاحقًا من تبويب المؤرشفين.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>إلغاء</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={async () => {
                                  try {
                                    await db.archiveCustomer(c.id);
                                    void recordAuditLog({ action: "CUSTOMER_ARCHIVE", module: "customers", title: "أرشفة عميل", entityId: c.id, entityName: c.name });
                                    toast.success("تمت أرشفة العميل");
                                  } catch (error) {
                                    toast.error(error instanceof Error ? error.message : "تعذر حذف العميل");
                                  }
                                }}
                              >
                                حذف
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </Reveal>

      <AlertDialog open={!!permanentDeleteCustomer} onOpenChange={(open) => { if (!open && !permanentDeleteBusy) { setPermanentDeleteCustomer(null); setPermanentDeletePin(""); } }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right text-danger">حذف العميل نهائيًا؟</AlertDialogTitle>
            <AlertDialogDescription className="text-right">
              سيتم حذف «{permanentDeleteCustomer?.name ?? "العميل"}» من قاعدة البيانات نهائيًا. لا يمكن التراجع، وسيُمنع الحذف إذا كان العميل مرتبطًا بفواتير أو دفعات أو سجلات مالية.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2 text-right">
            <Label htmlFor="permanent-customer-delete-pin">الرقم السري للتأكيد</Label>
            <Input
              id="permanent-customer-delete-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={permanentDeletePin}
              onChange={(event) => setPermanentDeletePin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="أدخل الرقم السري"
              className="text-right tracking-[0.35em]"
              disabled={permanentDeleteBusy}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={permanentDeleteBusy}>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              disabled={permanentDeleteBusy || permanentDeletePin.length !== 6}
              className="bg-danger text-danger-foreground hover:bg-danger/90"
              onClick={async (event) => {
                event.preventDefault();
                if (!permanentDeleteCustomer || permanentDeletePin !== "101099") {
                  toast.error("الرقم السري غير صحيح");
                  return;
                }
                setPermanentDeleteBusy(true);
                try {
                  await db.deleteArchivedCustomerWithPin(permanentDeleteCustomer.id, permanentDeletePin);
                  void recordAuditLog({ action: "CUSTOMER_DELETE_PERMANENT", module: "customers", title: "حذف عميل مؤرشف نهائيًا", entityId: permanentDeleteCustomer.id, entityName: permanentDeleteCustomer.name });
                  toast.success("تم حذف العميل نهائيًا");
                  setPermanentDeleteCustomer(null);
                  setPermanentDeletePin("");
                } catch (error: any) {
                  const message = error?.message || "تعذر الحذف النهائي";
                  toast.error(message.includes("foreign key") || message.includes("customers") ? "لا يمكن حذف العميل لأنه مرتبط بسجلات مالية" : message);
                } finally {
                  setPermanentDeleteBusy(false);
                }
              }}
            >
              {permanentDeleteBusy ? "جاري الحذف…" : "حذف نهائي"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PaymentHistoryDialog
        customer={historyFor}
        open={!!historyFor}
        onOpenChange={(o) => !o && setHistoryFor(null)}
        invoices={data.invoices}
        payments={data.payments}
        privacy={privacy}
      />

      <AiScriptDialog
        customer={scriptFor}
        open={!!scriptFor}
        onOpenChange={(o) => !o && setScriptFor(null)}
        invoices={data.invoices}
      />

      {/* نافذة استيراد العملاء من Excel */}
      <CustomerImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        existingPhones={new Set(data.customers.map((c) => c.phone))}
      />

      {/* نافذة السداد السريع للعميل مع وصل واتساب */}
      <QuickPayCustomerDialog
        customer={quickPayFor?.customer ?? null}
        balance={quickPayFor?.balance ?? 0}
        invoices={data.invoices}
        open={!!quickPayFor}
        onOpenChange={(o) => !o && setQuickPayFor(null)}
      />

      {/* نافذة بطاقة العميل ورمز QR */}
      <CustomerCardModal
        customer={cardFor?.customer ?? null}
        balance={cardFor?.balance ?? 0}
        open={!!cardFor}
        onOpenChange={(o) => !o && setCardFor(null)}
      />
      <CustomerDebtSettlementDialog
        customer={settlementFor?.customer ?? null}
        balance={settlementFor?.balance ?? 0}
        open={!!settlementFor}
        onOpenChange={(open) => !open && setSettlementFor(null)}
      />
    </>
  );
}

