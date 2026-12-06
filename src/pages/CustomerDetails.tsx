import { AppShell } from "@/components/AppShell";
import { PageTransition } from "@/components/PageTransition";
import { PageHeader } from "@/components/PageHeader";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DatePickerField } from "@/components/DatePickerField";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MetricCard } from "@/components/MetricCard";
import { CustomerDialog } from "@/components/customers/CustomerDialog";
import { QuickAddInvoice } from "@/components/customers/QuickAddInvoiceDialog";
import { QuickAddPayment } from "@/components/customers/QuickAddPaymentDialog";
import { InstallmentScheduleMatrix, calculateInstallmentSchedule } from "@/components/InstallmentScheduleMatrix";
import { buildTimeline, customerMetrics, exportStatementPDF, shareStatement } from "@/components/customers/customer-helpers";
import { useDB, db, fmt, invoiceNumber, type Customer } from "@/lib/store";
import { getCustomerCode } from "@/lib/customer-utils";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import { CustomerTypeBadge } from "@/components/CustomerTypeBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { StarRating } from "@/components/StarRating";
import { usePrivacy } from "@/lib/privacy";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { toast } from "sonner";
import { ArrowRight, Banknote, CalendarDays, ChevronLeft, ChevronRight, FileDown, Filter, History, Lock, Pencil, Phone, Receipt, RotateCcw, Share2, User, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { format, parseISO } from "date-fns";
import { ar } from "date-fns/locale";

type DetailsStatus = "all" | "paid" | "partial" | "overdue" | "cancelled";
const LEGACY_MONTHLY_INSTALLMENT = 500;

export default function CustomerDetailsPage({ customerId: customerIdProp }: { customerId?: string } = {}) {
  const data = useDB();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { privacy } = usePrivacy();
  const [tab, setTab] = useState("invoices");
  const [remoteDetails, setRemoteDetails] = useState<{ customer: Customer; invoices: any[]; payments: any[]; legacyInstallments: any[]; paperPayments: any[] } | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(Boolean(customerIdProp || pathname.match(/^\/customers\/([^/]+)$/)?.[1]));
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [detailsRefresh, setDetailsRefresh] = useState(0);
  const [legacyPaymentRow, setLegacyPaymentRow] = useState<any | null>(null);
  const [legacyPaymentDate, setLegacyPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [legacyPaymentAmount, setLegacyPaymentAmount] = useState("");
  const [legacyPaymentNotes, setLegacyPaymentNotes] = useState("");
  const [legacyPaymentSubmitting, setLegacyPaymentSubmitting] = useState(false);
  const [paperPaymentOpen, setPaperPaymentOpen] = useState(false);
  const [paperPaymentMonth, setPaperPaymentMonth] = useState(new Date().toISOString().slice(0, 7));
  const [paperPaymentDate, setPaperPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paperPaymentAmount, setPaperPaymentAmount] = useState(String(LEGACY_MONTHLY_INSTALLMENT));
  const [paperPaymentNotes, setPaperPaymentNotes] = useState("");
  const [paperPaymentSubmitting, setPaperPaymentSubmitting] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<DetailsStatus>("all");
  const customerId = customerIdProp ?? pathname.match(/^\/customers\/([^/]+)$/)?.[1];
  const customer = data.customers.find((item) => item.id === customerId);

  useEffect(() => {
    if (!customerId) return;
    setRemoteLoading(true);
    setRemoteError(null);
    void db.getCustomerAccountDetails(customerId)
      .then(async (details) => {
        if (details.customer.openingBalance > 0 && details.legacyInstallments.length === 0) {
          await db.ensureCustomerLegacyInstallmentSchedule(customerId, LEGACY_MONTHLY_INSTALLMENT);
          return db.getCustomerAccountDetails(customerId);
        }
        return details;
      })
      .then(setRemoteDetails)
      .catch((error) => setRemoteError(error instanceof Error ? error.message : "تعذر تحديث بيانات العميل"))
      .finally(() => setRemoteLoading(false));
  }, [customerId, detailsRefresh]);

  if (data.loading) return <AppShell><PageLoadingSkeleton /></AppShell>;
  if (remoteLoading && !customer && !remoteDetails) return <CustomerDetailsLoading />;
  if (!customer && !remoteDetails) return <AppShell><PageTransition><div className="mx-auto max-w-3xl p-8 text-center"><h1 className="text-xl font-black">العميل غير موجود</h1><Button className="mt-5" onClick={() => navigate("/customers")}>العودة إلى العملاء</Button></div></PageTransition></AppShell>;

  const c: Customer = remoteDetails?.customer ?? customer!;
  const invoices = (remoteDetails?.invoices ?? data.invoices.filter((invoice) => invoice.customerId === c.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const customerPayments = remoteDetails?.payments ?? data.payments.filter((payment) => invoices.some((invoice) => invoice.id === payment.invoiceId));
  const metrics = customerMetrics(invoices, c);
  const payments = customerPayments.filter((payment) => !payment.voided).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const matchesDate = (value: string) => {
    const date = value.slice(0, 10);
    return (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
  };
  const invoiceStatus = (invoice: any): DetailsStatus => {
    if (invoice.status === "cancelled") return "cancelled";
    const balance = Math.max(0, Number(invoice.total ?? 0) - Number(invoice.paid ?? 0));
    if (balance <= 0 && Number(invoice.total ?? 0) > 0) return "paid";
    if (Number(invoice.paid ?? 0) > 0) return "partial";
    if (invoice.firstDueDate && invoice.firstDueDate.slice(0, 10) < new Date().toISOString().slice(0, 10)) return "overdue";
    return "partial";
  };
  const filteredInvoices = invoices.filter((invoice) => matchesDate(invoice.createdAt) && (statusFilter === "all" || invoiceStatus(invoice) === statusFilter));
  const filteredInvoiceIds = new Set(filteredInvoices.map((invoice) => invoice.id));
  const filteredPayments = payments.filter((payment) => matchesDate(payment.paidAt) && (statusFilter === "all" || filteredInvoiceIds.has(payment.invoiceId)));
  const legacyInstallments = remoteDetails?.legacyInstallments ?? [];
  const paperPayments = remoteDetails?.paperPayments ?? [];
  const filteredLegacyInstallments = legacyInstallments.filter((row) => matchesDate(row.dueDate) && (statusFilter === "all" || statusFilter === row.status));
  const timeline = buildTimeline(c, filteredInvoices, filteredPayments);
  const installmentRows = invoices.flatMap((invoice) => calculateInstallmentSchedule(invoice, payments).map((row) => ({ invoice, row })));
  const nextInvoiceInstallment = installmentRows.filter(({ row }) => row.status !== "paid").sort((a, b) => a.row.dueDate.getTime() - b.row.dueDate.getTime())[0];
  const nextLegacyInstallment = legacyInstallments.filter((row) => row.remainingAmount > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const nextInstallment = nextLegacyInstallment || nextInvoiceInstallment;
  const lastPayment = payments[0];
  const initials = c.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("") || "؟";
  const paperStats = (() => {
    const paidMonths = new Set(paperPayments.map((payment) => String(payment.paperMonth).slice(0, 7)));
    const overdueCount = legacyInstallments.filter((row) => row.status === "overdue").length;
    const upcomingCount = legacyInstallments.filter((row) => row.status === "upcoming" || row.status === "partial").length;
    const monthly = Array.from({ length: 12 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - (11 - index));
      const key = date.toISOString().slice(0, 7);
      return {
        key,
        label: new Intl.DateTimeFormat("ar-EG", { month: "short" }).format(date),
        amount: paperPayments.filter((payment) => String(payment.paperMonth).slice(0, 7) === key).reduce((sum, payment) => sum + payment.amount, 0),
      };
    });
    return {
      paidMonths: paidMonths.size,
      paperTotal: paperPayments.reduce((sum, payment) => sum + payment.amount, 0),
      overdueCount,
      upcomingCount,
      donut: [
        { name: "مدفوع ورقي", value: paidMonths.size, color: "#6675ee" },
        { name: "فائت", value: overdueCount, color: "#f4b41a" },
        { name: "قادم", value: upcomingCount, color: "#54c92d" },
      ],
      monthly,
    };
  })();

  const toggleFreeze = async () => {
    try { await db.updateCustomer(c.id, { frozen: !c.frozen }); toast.success(c.frozen ? "تم إلغاء تجميد العميل" : "تم تجميد العميل ومنع البيع الآجل له"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "تعذر تغيير حالة العميل"); }
  };

  const openLegacyPayment = (row: any) => {
    setLegacyPaymentRow(row);
    setLegacyPaymentDate(new Date().toISOString().slice(0, 10));
    setLegacyPaymentAmount(String(row.remainingAmount));
    setLegacyPaymentNotes("");
  };

  const payLegacyInstallment = async () => {
    if (!legacyPaymentRow) return;
    const amount = Number(legacyPaymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > legacyPaymentRow.remainingAmount) {
      toast.error("أدخل مبلغًا صحيحًا لا يتجاوز المتبقي");
      return;
    }
    try {
      setLegacyPaymentSubmitting(true);
      await db.recordCustomerLegacyInstallmentPayment(legacyPaymentRow.id, amount, legacyPaymentDate, legacyPaymentNotes || null);
      toast.success(`تم تسجيل سداد القسط رقم ${legacyPaymentRow.installmentNumber}`);
      setLegacyPaymentRow(null);
      setDetailsRefresh((value) => value + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تسجيل سداد القسط");
    } finally {
      setLegacyPaymentSubmitting(false);
    }
  };

  const savePaperPayment = async () => {
    const amount = Number(paperPaymentAmount);
    if (!paperPaymentMonth || !paperPaymentDate || !Number.isFinite(amount) || amount <= 0) {
      toast.error("حدد الشهر والتاريخ وأدخل مبلغًا صحيحًا");
      return;
    }
    try {
      setPaperPaymentSubmitting(true);
      await db.recordCustomerLegacyPaperPayment(c.id, `${paperPaymentMonth}-01`, paperPaymentDate, amount, paperPaymentNotes || null);
      toast.success("تم حفظ السداد في سجل الدفتر الورقي فقط");
      setPaperPaymentOpen(false);
      setPaperPaymentNotes("");
      setDetailsRefresh((value) => value + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ سداد الدفتر الورقي");
    } finally {
      setPaperPaymentSubmitting(false);
    }
  };

  return <AppShell><PageTransition><main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <PageHeader title={c.name} subtitle={`ملف العميل · كود ${getCustomerCode(c)}`} icon={<User className="h-6 w-6" />} action={<Button variant="outline" onClick={() => navigate("/customers")}><ArrowRight className="me-2 h-4 w-4" />العودة للعملاء</Button>} />
    <section className="bezel-shell bezel-lift"><div className="bezel-core flex flex-col gap-5 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"><div className="flex min-w-0 items-center gap-3 sm:gap-4"><div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary/12 text-xl font-black text-primary ring-1 ring-primary/25 sm:h-16 sm:w-16">{initials}</div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-lg font-black sm:text-xl">{c.name}</h2><StatusBadge status={c.status} /><CustomerTypeBadge type={c.customerType} />{c.frozen && <Badge variant="outline">مجمد</Badge>}</div><div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground sm:gap-3 sm:text-sm"><span className="inline-flex items-center gap-1" dir="ltr"><Phone className="h-3.5 w-3.5" />{c.phone || "لا يوجد رقم هاتف"}</span><span>كود العميل: {getCustomerCode(c)}</span><StarRating value={c.rating} /></div></div></div><div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:w-auto"><QuickAddInvoice customerId={c.id} blocked={c.frozen || c.status === "defaulter"} /><QuickAddPayment invoices={invoices} /><CustomerDialog customer={c} trigger={<Button className="w-full" variant="outline"><Pencil className="me-2 h-4 w-4" />تعديل البيانات</Button>} /><Button className="w-full" variant="outline" onClick={toggleFreeze}><Lock className="me-2 h-4 w-4" />{c.frozen ? "إلغاء التجميد" : "تجميد العميل"}</Button></div></div></section>
    {remoteLoading && <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-2 text-xs text-muted-foreground"><RotateCcw className="h-4 w-4 animate-spin text-primary" />جاري تحديث بيانات العميل من قاعدة البيانات...</div>}
    {remoteError && customer && <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">تعذر تحديث البيانات الآن؛ يتم عرض آخر نسخة محفوظة محليًا.</div>}
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><MetricCard mini icon={Receipt} label="إجمالي المديونية" value={metrics.totalCharged} tone="info" format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={Banknote} label="إجمالي المسدد" value={metrics.totalPaid} tone="positive" format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={Receipt} label="المتبقي" value={metrics.balance} tone={metrics.balance > 0 ? "danger" : "positive"} format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={CalendarDays} label="أقصى تأخير" value={metrics.worstLate} tone={metrics.worstLate > 0 ? "warning" : "neutral"} format={(value) => value ? `${value} يوم` : "—"} /></section>
    <section className="grid gap-3 sm:grid-cols-2"><div className="rounded-2xl border border-success/20 bg-success/5 p-4"><div className="text-xs text-muted-foreground">آخر دفعة</div><div className="mt-1 text-lg font-black text-success">{lastPayment ? `${fmt(lastPayment.amount)} ج.م` : "لا توجد دفعات"}</div><div className="text-xs text-muted-foreground">{lastPayment ? isoToDDMMYYYY(lastPayment.paidAt.slice(0, 10)) : "سجّل أول دفعة للعميل"}</div></div><div className="rounded-2xl border border-warning/20 bg-warning/5 p-4"><div className="text-xs text-muted-foreground">القسط القادم</div><div className="mt-1 text-lg font-black text-warning">{nextInstallment ? `${fmt(nextLegacyInstallment ? nextLegacyInstallment.remainingAmount : nextInvoiceInstallment!.row.remainingAmount)} ج.م` : "لا يوجد قسط قادم"}</div><div className="text-xs text-muted-foreground">{nextInstallment ? `${isoToDDMMYYYY((nextLegacyInstallment ? nextLegacyInstallment.dueDate : nextInvoiceInstallment!.row.dueDate.toISOString()).slice(0, 10))} · ${nextLegacyInstallment ? "حساب قديم" : `فاتورة #${invoiceNumber(invoices, nextInvoiceInstallment!.invoice.id)}`}` : "الحساب مسدد أو لا توجد فاتورة تقسيط"}</div></div></section>
    <section className="grid gap-4 lg:grid-cols-[0.85fr_1.5fr]"><div className="bezel-shell"><div className="bezel-core p-4 sm:p-5"><div className="mb-2 flex items-center justify-between"><h2 className="font-black">حالة الشهور</h2><span className="text-xs text-muted-foreground">الدفتر والقسط القديم</span></div><div className="relative h-56"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={paperStats.donut} dataKey="value" nameKey="name" innerRadius={62} outerRadius={84} paddingAngle={3} stroke="none">{paperStats.donut.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value: any, name: any) => [`${Number(value)} شهر`, name]} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-black tabular-nums">{paperStats.paidMonths}</span><span className="text-xs text-muted-foreground">شهر مدفوع</span></div></div><div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">{paperStats.donut.map((entry) => <span key={entry.name} className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />{entry.name}</span>)}</div></div></div><div className="bezel-shell"><div className="bezel-core p-4 sm:p-5"><div className="mb-2 flex items-center justify-between"><h2 className="font-black">دفعات الدفتر الورقي</h2><span className="text-xs text-muted-foreground">آخر 12 شهرًا</span></div><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={paperStats.monthly} margin={{ top: 12, right: 4, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="hsl(var(--border) / 0.35)" /><XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value: any) => [`${fmt(Number(value))} ج.م`, "السداد"]} cursor={{ fill: "hsl(var(--foreground) / 0.04)" }} /><Bar dataKey="amount" fill="#6675ee" radius={[4, 4, 0, 0]} maxBarSize={16} /></BarChart></ResponsiveContainer></div><div className="mt-2 text-center text-xs text-muted-foreground">إجمالي السداد الورقي المسجل: <b className="text-foreground">{fmt(paperStats.paperTotal)} ج.م</b></div></div></div></section>
    <section className="bezel-shell"><div className="bezel-core space-y-3 p-4"><div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-black"><Filter className="h-4 w-4 text-primary" />تصفية كشف الحساب</h2>{(dateFrom || dateTo || statusFilter !== "all") && <Button variant="ghost" size="sm" onClick={() => { setDateFrom(""); setDateTo(""); setStatusFilter("all"); }}><X className="me-1 h-4 w-4" />مسح الفلاتر</Button>}</div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><label className="space-y-1 text-xs font-bold text-muted-foreground">من تاريخ<DatePickerField value={dateFrom} onChange={setDateFrom} placeholder="اختر تاريخ البداية" /></label><label className="space-y-1 text-xs font-bold text-muted-foreground">إلى تاريخ<DatePickerField value={dateTo} onChange={setDateTo} placeholder="اختر تاريخ النهاية" /></label><label className="space-y-1 text-xs font-bold text-muted-foreground">الحالة<select className="mt-1 flex h-11 w-full rounded-2xl bg-foreground/[0.035] px-4 text-sm ring-1 ring-inset ring-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-primary/45" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as DetailsStatus)}><option value="all">كل الحالات</option><option value="paid">مسدد</option><option value="partial">جزئي / مستحق</option><option value="overdue">متأخر</option><option value="cancelled">ملغى</option></select></label><div className="flex items-end text-xs text-muted-foreground sm:col-span-2 lg:col-span-2">عرض {filteredInvoices.length} فاتورة و{filteredPayments.length} دفعة من كشف العميل</div></div></div></section>
    <Tabs value={tab} onValueChange={setTab} className="space-y-4"><TabsList className="grid h-auto w-full grid-cols-2 gap-1 overflow-hidden rounded-2xl p-1 sm:grid-cols-4"><TabsTrigger value="invoices"><Receipt className="me-2 h-4 w-4" />الفواتير</TabsTrigger><TabsTrigger value="payments"><Banknote className="me-2 h-4 w-4" />الدفعات</TabsTrigger><TabsTrigger value="installments"><CalendarDays className="me-2 h-4 w-4" />الأقساط</TabsTrigger><TabsTrigger value="timeline"><History className="me-2 h-4 w-4" />سجل الحساب</TabsTrigger></TabsList>
      <TabsContent value="invoices" className="bezel-shell"><div className="bezel-core p-4 sm:p-5"><div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"><h2 className="font-black">فواتير العميل</h2><div className="grid grid-cols-2 gap-2"><Button size="sm" variant="outline" onClick={() => exportStatementPDF(c, metrics, invoices, payments, false)}><FileDown className="me-2 h-4 w-4" />تصدير كشف كامل</Button>{c.phone && <Button size="sm" variant="outline" onClick={() => shareStatement(c, metrics, filteredInvoices, filteredPayments)}><Share2 className="me-2 h-4 w-4" />واتساب</Button>}</div></div>{filteredInvoices.length === 0 ? <EmptyMessage title="لا توجد فواتير مطابقة للفلاتر" /> : <div className="space-y-3">{filteredInvoices.map((invoice) => <div key={invoice.id} className="rounded-xl border border-foreground/10 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-bold">فاتورة #{invoiceNumber(invoices, invoice.id)}</span><span className="text-xs text-muted-foreground">{isoToDDMMYYYY(invoice.createdAt.slice(0, 10))}</span></div><div className="mt-3 grid grid-cols-3 gap-2 text-sm"><span>الإجمالي<br /><b>{fmt(invoice.total)} ج.م</b></span><span className="text-success">المسدد<br /><b>{fmt(invoice.paid)} ج.م</b></span><span className="text-danger">المتبقي<br /><b>{fmt(Math.max(0, invoice.total - invoice.paid))} ج.م</b></span></div></div>)}</div>}</div></TabsContent>
      <TabsContent value="payments" className="bezel-shell"><div className="bezel-core p-4 sm:p-5"><h2 className="mb-4 font-black">دفعات العميل</h2>{filteredPayments.length === 0 ? <EmptyMessage title="لا توجد دفعات فعالة مطابقة للفلاتر" /> : <div className="space-y-2">{filteredPayments.map((payment) => <div key={payment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/20 bg-success/5 p-4"><div><div className="font-bold">دفعة على فاتورة #{invoiceNumber(invoices, payment.invoiceId)}</div><div className="text-xs text-muted-foreground">{isoToDDMMYYYY(payment.paidAt.slice(0, 10))} · {payment.paymentMethod || "نقدي"}</div></div><strong className="text-success">{fmt(payment.amount)} ج.م</strong></div>)}</div>}</div></TabsContent>
      <TabsContent value="installments" className="bezel-shell"><div className="bezel-core space-y-4 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-black">جدول الأقساط</h2><Button variant="outline" size="sm" onClick={() => setPaperPaymentOpen(true)}>إضافة سداد من الدفتر الورقي</Button></div>{paperPayments.length > 0 && <PaperLedgerTable rows={paperPayments} />}{filteredLegacyInstallments.length > 0 && <LegacyInstallmentTable rows={filteredLegacyInstallments} onPay={openLegacyPayment} />}{filteredInvoices.filter((invoice) => invoice.monthlyInstallment > 0).length === 0 && filteredLegacyInstallments.length === 0 && paperPayments.length === 0 ? <EmptyMessage title="لا توجد أقساط أو سجلات ورقية" /> : filteredInvoices.filter((invoice) => invoice.monthlyInstallment > 0).map((invoice) => <div key={invoice.id} className="rounded-xl border border-foreground/10 p-3"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="font-bold">فاتورة #{invoiceNumber(invoices, invoice.id)}</span><span className="text-xs text-muted-foreground">{fmt(invoice.monthlyInstallment)} ج.م شهريًا</span></div><InstallmentScheduleMatrix inv={invoice} customer={c} payments={filteredPayments} /></div>)}</div></TabsContent>
      <TabsContent value="timeline" className="bezel-shell"><div className="bezel-core p-5"><h2 className="mb-4 flex items-center gap-2 font-black"><History className="h-5 w-5 text-primary" />الخط الزمني للحساب</h2>{timeline.length === 0 ? <EmptyMessage title="لا توجد حركات مالية لهذا العميل" /> : <div className="relative space-y-3 border-e-2 border-border/60 pe-5">{timeline.map((entry) => <div key={entry.id} className="relative rounded-xl border border-foreground/10 p-4"><span className="absolute -end-[27px] top-5 h-3 w-3 rounded-full border-2 border-background bg-primary" /><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-bold">{entry.kind === "purchase" ? "فاتورة بيع" : entry.kind === "opening" ? "رصيد افتتاحي" : "دفعة"}</span><span className="text-xs text-muted-foreground">{isoToDDMMYYYY(entry.date.slice(0, 10))}</span></div><div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-muted-foreground">{entry.description}</span><strong className={entry.kind === "payment" ? "text-success" : "text-danger"}>{entry.kind === "payment" ? "−" : "+"} {fmt(entry.amount)} ج.م</strong></div><div className="mt-2 border-t border-foreground/10 pt-2 text-xs text-muted-foreground">الرصيد بعد الحركة: <b className="text-foreground">{fmt(entry.runningBalance)} ج.م</b></div></div>)}</div>}</div></TabsContent>
    </Tabs>
    <Dialog open={Boolean(legacyPaymentRow)} onOpenChange={(open) => !open && !legacyPaymentSubmitting && setLegacyPaymentRow(null)}><DialogContent dir="rtl"><DialogHeader><DialogTitle>تسجيل سداد قسط قديم</DialogTitle><DialogDescription>حدد تاريخ السداد الحقيقي والمبلغ المدفوع للقسط رقم {legacyPaymentRow?.installmentNumber}.</DialogDescription></DialogHeader><div className="space-y-4"><label className="block text-sm font-bold">تاريخ السداد<DatePickerField value={legacyPaymentDate} onChange={setLegacyPaymentDate} placeholder="اختر تاريخ السداد" disabled={legacyPaymentSubmitting} /></label><label className="block text-sm font-bold">المبلغ المدفوع<Input type="number" min="0.01" step="0.01" max={legacyPaymentRow?.remainingAmount ?? undefined} value={legacyPaymentAmount} onChange={(event) => setLegacyPaymentAmount(event.target.value)} disabled={legacyPaymentSubmitting} /></label><label className="block text-sm font-bold">ملاحظات اختيارية<Input value={legacyPaymentNotes} onChange={(event) => setLegacyPaymentNotes(event.target.value)} disabled={legacyPaymentSubmitting} placeholder="مثال: تم السداد من الدفتر الورقي" /></label><div className="rounded-xl bg-foreground/[0.04] p-3 text-sm">المتبقي قبل السداد: <b>{fmt(legacyPaymentRow?.remainingAmount ?? 0)} ج.م</b></div></div><DialogFooter><Button variant="outline" onClick={() => setLegacyPaymentRow(null)} disabled={legacyPaymentSubmitting}>إلغاء</Button><Button onClick={payLegacyInstallment} disabled={legacyPaymentSubmitting}>{legacyPaymentSubmitting ? "جاري التسجيل..." : "تأكيد السداد"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={paperPaymentOpen} onOpenChange={(open) => !open && !paperPaymentSubmitting && setPaperPaymentOpen(false)}><DialogContent dir="rtl"><DialogHeader><DialogTitle>إضافة سداد من الدفتر الورقي</DialogTitle><DialogDescription>هذا السجل للمرجعية فقط ولن يغير مديونية البرنامج أو الخزينة.</DialogDescription></DialogHeader><div className="space-y-4"><label className="block text-sm font-bold">الشهر المسدد<MonthPickerField value={paperPaymentMonth} onChange={setPaperPaymentMonth} disabled={paperPaymentSubmitting} /></label><label className="block text-sm font-bold">يوم السداد الفعلي<DatePickerField value={paperPaymentDate} onChange={setPaperPaymentDate} placeholder="اختر يوم السداد" disabled={paperPaymentSubmitting} /></label><label className="block text-sm font-bold">المبلغ<Input type="number" min="0.01" step="0.01" value={paperPaymentAmount} onChange={(event) => setPaperPaymentAmount(event.target.value)} disabled={paperPaymentSubmitting} /></label><label className="block text-sm font-bold">ملاحظات اختيارية<Input value={paperPaymentNotes} onChange={(event) => setPaperPaymentNotes(event.target.value)} disabled={paperPaymentSubmitting} placeholder="مثال: مثبت في الدفتر الورقي" /></label></div><DialogFooter><Button variant="outline" onClick={() => setPaperPaymentOpen(false)} disabled={paperPaymentSubmitting}>إلغاء</Button><Button onClick={savePaperPayment} disabled={paperPaymentSubmitting}>{paperPaymentSubmitting ? "جاري الحفظ..." : "حفظ في الدفتر الورقي"}</Button></DialogFooter></DialogContent></Dialog>
  </main></PageTransition></AppShell>;
}

function CustomerDetailsLoading() {
  return <AppShell><PageTransition><main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl"><div className="h-10 w-2/3 animate-pulse rounded-xl bg-foreground/10" /><div className="h-32 animate-pulse rounded-3xl bg-foreground/10" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="h-24 animate-pulse rounded-2xl bg-foreground/10" /><div className="h-24 animate-pulse rounded-2xl bg-foreground/10" /><div className="h-24 animate-pulse rounded-2xl bg-foreground/10" /><div className="h-24 animate-pulse rounded-2xl bg-foreground/10" /></div><div className="h-64 animate-pulse rounded-3xl bg-foreground/10" /></main></PageTransition></AppShell>;
}

function MonthPickerField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseISO(`${value}-01`) : undefined;
  const [year, setYear] = useState(selected?.getFullYear() ?? new Date().getFullYear());
  const months = Array.from({ length: 12 }, (_, month) => ({ month, label: format(new Date(year, month, 1), "MMMM", { locale: ar }) }));
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><Button type="button" variant="outline" disabled={disabled} className="group h-10 w-full justify-between rounded-xl border-border/60 bg-background/70 px-3 text-right font-medium"><span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-primary/80" /><span dir="ltr" className="text-xs">{selected ? format(selected, "MMMM yyyy", { locale: ar }) : "اختر الشهر"}</span></span><span className="text-[10px] font-bold text-muted-foreground">فتح</span></Button></PopoverTrigger><PopoverContent dir="rtl" align="start" className="w-[280px] rounded-2xl border-border/70 bg-card/95 p-3 shadow-[0_24px_70px_-28px_hsl(0_0%_0%/0.8)]"><div className="mb-3 flex items-center justify-between rounded-xl bg-foreground/[0.04] p-1"><Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => setYear((current) => current - 1)} aria-label="السنة السابقة"><ChevronRight className="h-4 w-4" /></Button><span className="text-sm font-black tabular-nums">{year}</span><Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => setYear((current) => current + 1)} aria-label="السنة التالية"><ChevronLeft className="h-4 w-4" /></Button></div><div className="grid grid-cols-3 gap-2">{months.map(({ month, label }) => { const monthValue = `${year}-${String(month + 1).padStart(2, "0")}`; const active = value === monthValue; return <button key={monthValue} type="button" onClick={() => { onChange(monthValue); setOpen(false); }} className={`rounded-xl px-2 py-3 text-xs font-bold transition-colors ${active ? "bg-primary text-primary-foreground shadow-sm" : "bg-foreground/[0.04] text-foreground hover:bg-primary/10 hover:text-primary"}`}>{label}</button>; })}</div></PopoverContent></Popover>;
}

function LegacyInstallmentTable({ rows, onPay }: { rows: any[]; onPay: (row: any) => void }) {
  const statusLabel: Record<string, string> = { paid: "مدفوع", partial: "جزئي", overdue: "فائت", upcoming: "قادم" };
  return <div className="rounded-2xl border border-warning/25 bg-warning/5 p-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black">جدول الأقساط القديمة</h3><p className="text-xs text-muted-foreground">رصيد قديم مقسم إلى 500 ج.م شهريًا، والقسط الأخير 100 ج.م</p></div><Badge variant="outline" className="border-warning/30 text-warning">{rows.length} أقساط</Badge></div><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead className="border-b border-border/60 text-muted-foreground"><tr><th className="p-2 text-right">القسط</th><th className="p-2 text-right">الاستحقاق</th><th className="p-2 text-right">القيمة</th><th className="p-2 text-right">المدفوع</th><th className="p-2 text-right">آخر سداد</th><th className="p-2 text-right">المتبقي</th><th className="p-2 text-right">الحالة</th><th className="p-2 text-right">إجراء</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-border/40 last:border-0"><td className="p-2 font-bold">#{row.installmentNumber}</td><td className="p-2" dir="ltr">{isoToDDMMYYYY(row.dueDate)}</td><td className="p-2 font-bold">{fmt(row.amount)} ج.م</td><td className="p-2 text-success">{fmt(row.paidAmount)} ج.م</td><td className="p-2 text-xs">{row.payments?.length ? isoToDDMMYYYY(row.payments[row.payments.length - 1].paidAt) : "—"}</td><td className="p-2 text-danger">{fmt(row.remainingAmount)} ج.م</td><td className="p-2"><Badge variant="outline">{statusLabel[row.status] ?? row.status}</Badge></td><td className="p-2">{row.remainingAmount > 0 ? <Button size="sm" variant="outline" onClick={() => onPay(row)}>تسجيل سداد</Button> : <span className="text-xs font-bold text-success">تم السداد</span>}</td></tr>)}</tbody></table></div></div>;
}

function PaperLedgerTable({ rows }: { rows: any[] }) {
  return <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black">سجل الدفتر الورقي</h3><p className="text-xs text-muted-foreground">مرجعية تاريخية فقط — لا تدخل في أرقام البرنامج أو الخزينة</p></div><Badge variant="outline" className="border-primary/30 text-primary">{rows.length} سجلات</Badge></div><div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm"><thead className="border-b border-border/60 text-muted-foreground"><tr><th className="p-2 text-right">الشهر المسدد</th><th className="p-2 text-right">تاريخ السداد</th><th className="p-2 text-right">المبلغ</th><th className="p-2 text-right">ملاحظات</th><th className="p-2 text-right">المصدر</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-border/40 last:border-0"><td className="p-2 font-bold" dir="ltr">{isoToDDMMYYYY(row.paperMonth).slice(3)}</td><td className="p-2" dir="ltr">{isoToDDMMYYYY(row.paidDate)}</td><td className="p-2 font-bold text-success">{fmt(row.amount)} ج.م</td><td className="p-2 text-muted-foreground">{row.notes || "—"}</td><td className="p-2"><Badge variant="outline">دفتر ورقي</Badge></td></tr>)}</tbody></table></div></div>;
}

function EmptyMessage({ title }: { title: string }) { return <div className="rounded-2xl border border-dashed p-8 text-center"><Receipt className="mx-auto h-8 w-8 text-primary/70" /><p className="mt-3 font-bold">{title}</p><p className="mt-1 text-sm text-muted-foreground">ستظهر البيانات هنا تلقائيًا بعد تسجيل أول حركة للعميل.</p></div>; }
