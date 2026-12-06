import { AppShell } from "@/components/AppShell";
import { PageTransition } from "@/components/PageTransition";
import { PageHeader } from "@/components/PageHeader";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DatePickerField } from "@/components/DatePickerField";
import { useDB, db, fmt, type Customer } from "@/lib/store";
import { getCustomerCode } from "@/lib/customer-utils";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import { useNavigate } from "@/lib/router-compat";
import { toast } from "sonner";
import { ArrowRight, BookOpen, Check, Search, UserRound, WalletCards } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const today = () => new Date().toISOString().slice(0, 10);
type LedgerPeriod = "6" | "12" | "year" | "all";

export default function PaperLedgerPage() {
  const data = useDB();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("customerId");
  });
  const [paidDate, setPaidDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [records, setRecords] = useState<any[]>([]);
  const [legacyInstallments, setLegacyInstallments] = useState<any[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [period, setPeriod] = useState<LedgerPeriod>("12");
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));

  const selectedCustomer = data.customers.find((customer) => customer.id === selectedCustomerId) ?? null;
  const filteredCustomers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return data.customers.slice(0, 8);
    return data.customers.filter((customer) => [customer.name, customer.phone, getCustomerCode(customer)].some((value) => String(value ?? "").toLowerCase().includes(needle))).slice(0, 12);
  }, [data.customers, query]);

  const loadRecords = async (customer: Customer | null) => {
    if (!customer) { setRecords([]); setLegacyInstallments([]); return; }
    setLoadingRecords(true);
    try {
      const details = await db.getCustomerAccountDetails(customer.id);
      setRecords(details.paperPayments ?? []);
      setLegacyInstallments(details.legacyInstallments ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تحميل سجل الدفتر الورقي");
    } finally {
      setLoadingRecords(false);
    }
  };

  useEffect(() => { void loadRecords(selectedCustomer); }, [selectedCustomerId, selectedCustomer?.id]);

  const selectCustomer = (customer: Customer) => {
    setSelectedCustomerId(customer.id);
    setQuery(customer.name);
    setAmount("");
  };

  const availableYears = useMemo(() => {
    const years = new Set(records.map((record) => String(record.paperMonth).slice(0, 4)));
    years.add(String(new Date().getFullYear()));
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [records]);

  const chartData = useMemo(() => {
    const monthKey = (date: Date) => date.toISOString().slice(0, 7);
    const current = new Date();
    current.setDate(1);
    let monthKeys: string[] = [];

    if (period === "year") {
      monthKeys = Array.from({ length: 12 }, (_, index) => `${selectedYear}-${String(index + 1).padStart(2, "0")}`);
    } else if (period === "all") {
      const keys = records.map((record) => String(record.paperMonth).slice(0, 7)).sort();
      if (keys.length > 0) {
        const start = new Date(`${keys[0]}-01T12:00:00`);
        const end = new Date(`${keys[keys.length - 1]}-01T12:00:00`);
        for (const date = new Date(start); date <= end; date.setMonth(date.getMonth() + 1)) monthKeys.push(monthKey(date));
      }
    } else {
      const count = Number(period);
      monthKeys = Array.from({ length: count }, (_, index) => {
        const date = new Date(current);
        date.setMonth(current.getMonth() - (count - 1 - index));
        return monthKey(date);
      });
    }

    const recordsByMonth = new Map<string, number>();
    records.forEach((record) => {
      const key = String(record.paperMonth).slice(0, 7);
      recordsByMonth.set(key, (recordsByMonth.get(key) ?? 0) + Number(record.amount ?? 0));
    });
    const scopedRecords = period === "year"
      ? records.filter((record) => String(record.paperMonth).startsWith(`${selectedYear}-`))
      : period === "all"
        ? records
        : records.filter((record) => monthKeys.includes(String(record.paperMonth).slice(0, 7)));
    const scopedInstallments = period === "year"
      ? legacyInstallments.filter((row) => String(row.dueDate).startsWith(`${selectedYear}-`))
      : period === "all"
        ? legacyInstallments
        : legacyInstallments.filter((row) => monthKeys.includes(String(row.dueDate).slice(0, 7)));
    const paidMonths = new Set(scopedRecords.map((record) => String(record.paperMonth).slice(0, 7)));
    const paidInstallments = scopedInstallments.filter((row) => row.status === "paid").length;
    const overdue = scopedInstallments.filter((row) => row.status === "overdue").length;
    const upcoming = scopedInstallments.filter((row) => row.status === "upcoming" || row.status === "partial").length;
    const latestRecord = [...scopedRecords].sort((a, b) => String(b.paidDate).localeCompare(String(a.paidDate)))[0];
    const monthly = monthKeys.map((key) => {
      const date = new Date(`${key}-01T12:00:00`);
      return { key, label: new Intl.DateTimeFormat("ar-EG", { month: "short", year: period === "all" ? "2-digit" : undefined }).format(date), amount: recordsByMonth.get(key) ?? 0 };
    });
    return {
      paidMonths: paidMonths.size,
      total: scopedRecords.reduce((sum, record) => sum + Number(record.amount ?? 0), 0),
      latestAmount: Number(latestRecord?.amount ?? 0),
      latestDate: latestRecord?.paidDate ?? null,
      donut: [
        { name: "مسدد", value: paidInstallments, color: "#54c92d" },
        { name: "فائت", value: overdue, color: "#f4b41a" },
        { name: "قادم", value: upcoming, color: "#6675ee" },
      ],
      monthly,
    };
  }, [legacyInstallments, period, records, selectedYear]);

  const save = async () => {
    const numericAmount = Number(amount);
    if (!selectedCustomer) return toast.error("اختر العميل أولًا");
    if (!paidDate || !Number.isFinite(numericAmount) || numericAmount <= 0) return toast.error("حدد تاريخ السداد وأدخل مبلغًا صحيحًا");
    try {
      setSubmitting(true);
      await db.recordCustomerLegacyPaperPayment(selectedCustomer.id, paidDate, numericAmount, notes.trim() || null);
      toast.success("تم حفظ السداد في سجل الدفتر الورقي فقط");
      setAmount("");
      setNotes("");
      await loadRecords(selectedCustomer);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ السداد");
    } finally {
      setSubmitting(false);
    }
  };

  if (data.loading) return <AppShell><PageLoadingSkeleton /></AppShell>;

  return <AppShell><PageTransition><main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <PageHeader title="سداد الدفتر الورقي" subtitle="أدخل السدادات القديمة كمرجع تاريخي فقط — بدون إضافة إلى خزينة البرنامج أو تحصيلاته." icon={<BookOpen className="h-6 w-6" />} action={<Button variant="outline" onClick={() => navigate("/customers")}><ArrowRight className="me-2 h-4 w-4" />العودة للعملاء</Button>} />

    <section className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="bezel-shell"><div className="bezel-core space-y-5 p-5 sm:p-6">
        <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/25"><WalletCards className="h-5 w-5" /></span><div><h2 className="text-lg font-black">تسجيل سداد قديم</h2><p className="mt-1 text-sm text-muted-foreground">اختر العميل ثم سجّل تاريخ اليوم الذي تم فيه السداد فعلًا.</p></div></div>
        <div className="space-y-2"><label className="text-sm font-bold">العميل</label><div className="relative"><Search className="absolute right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => { setQuery(event.target.value); if (selectedCustomerId && event.target.value !== selectedCustomer?.name) setSelectedCustomerId(null); }} placeholder="ابحث بالاسم أو كود العميل أو الهاتف..." className="pe-10" /></div>{!selectedCustomer && <div className="max-h-56 overflow-y-auto rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-1">{filteredCustomers.map((customer) => <button key={customer.id} type="button" onClick={() => selectCustomer(customer)} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-right transition hover:bg-primary/10"><span className="flex items-center gap-2"><UserRound className="h-4 w-4 text-primary" /><span><b>{customer.name}</b><span className="block text-xs text-muted-foreground">كود {getCustomerCode(customer)}{customer.phone ? ` · ${customer.phone}` : ""}</span></span></span><span className="text-xs text-muted-foreground">اختيار</span></button>)}{filteredCustomers.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">لا يوجد عميل مطابق.</p>}</div>}{selectedCustomer && <div className="flex items-center justify-between rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3"><span><b>{selectedCustomer.name}</b><span className="ms-2 text-xs text-muted-foreground">كود {getCustomerCode(selectedCustomer)}</span></span><Button type="button" size="sm" variant="ghost" onClick={() => { setSelectedCustomerId(null); setQuery(""); }}>تغيير</Button></div>}</div>
        <div className="grid gap-4 sm:grid-cols-2"><label className="space-y-2 text-sm font-bold">تاريخ السداد<DatePickerField value={paidDate} onChange={setPaidDate} placeholder="اختر تاريخ السداد" disabled={submitting} /></label><label className="space-y-2 text-sm font-bold">المبلغ<Input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="مثال: 500" disabled={submitting} /></label></div>
        <label className="block space-y-2 text-sm font-bold">ملاحظات اختيارية<Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="مثال: مثبت في الدفتر الورقي" disabled={submitting} /></label>
        <div className="rounded-2xl border border-warning/25 bg-warning/8 p-4 text-sm leading-7 text-muted-foreground"><b className="text-warning">مرجعية فقط:</b> هذا السداد لا يغيّر المديونية الحالية، ولا يظهر في تحصيلات اليوم أو الشهر، ولا ينشئ حركة خزينة.</div>
        <Button className="w-full" onClick={save} disabled={submitting || !selectedCustomer}>{submitting ? "جاري الحفظ..." : "حفظ في الدفتر الورقي"}<Check className="me-2 h-4 w-4" /></Button>
      </div></div>

      <div className="bezel-shell"><div className="bezel-core min-h-[28rem] p-5 sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-lg font-black">السدادات السابقة</h2><p className="mt-1 text-sm text-muted-foreground">تظهر للعميل المحدد فقط.</p></div>{selectedCustomer && <Badge variant="outline" className="border-primary/30 text-primary">{records.length} سجلات</Badge>}</div>{!selectedCustomer ? <div className="grid min-h-[20rem] place-items-center rounded-2xl border border-dashed border-foreground/15 p-6 text-center"><BookOpen className="h-10 w-10 text-primary/60" /><div className="mt-3 font-bold">اختر عميلًا لعرض دفتره</div><p className="mt-1 max-w-sm text-sm text-muted-foreground">ابحث عن العميل من النموذج وستظهر هنا كل السدادات الورقية المسجلة له.</p></div> : loadingRecords ? <div className="grid min-h-[20rem] place-items-center text-sm text-muted-foreground">جاري تحميل سجل الدفتر...</div> : records.length === 0 ? <div className="grid min-h-[20rem] place-items-center rounded-2xl border border-dashed border-foreground/15 p-6 text-center"><BookOpen className="h-10 w-10 text-muted-foreground/60" /><div className="mt-3 font-bold">لا توجد سدادات ورقية بعد</div><p className="mt-1 text-sm text-muted-foreground">أول سداد تسجله سيظهر هنا كمرجع تاريخي.</p></div> : <div className="space-y-3">{records.map((record) => <div key={record.id} className="flex items-center justify-between gap-4 rounded-2xl border border-primary/15 bg-primary/[0.035] p-4"><div><div className="font-bold">سداد شهر {new Intl.DateTimeFormat("ar-EG", { month: "long", year: "numeric" }).format(new Date(`${record.paperMonth}T12:00:00`))}</div><div className="mt-1 text-xs text-muted-foreground">تم السداد في {isoToDDMMYYYY(record.paidDate)}{record.notes ? ` · ${record.notes}` : ""}</div></div><strong className="whitespace-nowrap text-lg text-success">{fmt(record.amount)} ج.م</strong></div>)}</div>}</div></div>
    </section>

    {selectedCustomer && <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-3"><div><h2 className="font-black">إحصائيات الدفتر الورقي</h2><p className="mt-1 text-xs text-muted-foreground">اختر الفترة التي تريد مراجعتها بدون التأثير على أرقام البرنامج.</p></div><div className="flex flex-wrap items-center gap-2"><label className="text-xs font-bold text-muted-foreground">الفترة<select className="ms-2 h-10 rounded-xl border border-foreground/10 bg-background px-3 text-sm text-foreground" value={period} onChange={(event) => setPeriod(event.target.value as LedgerPeriod)}><option value="6">آخر 6 أشهر</option><option value="12">آخر 12 شهرًا</option><option value="year">سنة محددة</option><option value="all">كل السجل</option></select></label>{period === "year" && <label className="text-xs font-bold text-muted-foreground">السنة<select className="ms-2 h-10 rounded-xl border border-foreground/10 bg-background px-3 text-sm text-foreground" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)}>{availableYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>}</div></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><SummaryMetric label="شهور مسددة ورقيًا" value={`${chartData.paidMonths} شهر`} tone="text-primary" /><SummaryMetric label="إجمالي السداد الورقي" value={`${fmt(chartData.total)} ج.م`} tone="text-success" /><SummaryMetric label="الشهور الفائتة" value={`${chartData.donut[1].value} شهر`} tone="text-warning" /><SummaryMetric label="آخر سداد ورقي" value={chartData.latestAmount ? `${fmt(chartData.latestAmount)} ج.م` : "لا يوجد"} tone="text-success" /><SummaryMetric label="تاريخ آخر سداد" value={chartData.latestDate ? isoToDDMMYYYY(chartData.latestDate) : "لا يوجد"} tone="text-foreground" /></div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]"><div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="font-black">حالة الأقساط القديمة</h2><span className="text-xs text-muted-foreground">مصدرها جدول الأقساط فقط</span></div><div className="relative mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={chartData.donut} dataKey="value" nameKey="name" innerRadius={66} outerRadius={92} paddingAngle={3} stroke="none">{chartData.donut.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value: any, name: any) => [`${Number(value)} شهر`, name]} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-black tabular-nums">{chartData.donut[0].value}</span><span className="text-xs text-muted-foreground">شهر مسدد</span></div></div><div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">{chartData.donut.map((entry) => <span key={entry.name} className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />{entry.name}</span>)}</div></div></div><div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="font-black">دفعات الدفتر الورقي</h2><span className="text-xs text-muted-foreground">الفترة المحددة</span></div><div className="mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData.monthly} margin={{ top: 12, right: 4, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="hsl(var(--border) / 0.35)" /><XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value: any) => [`${fmt(Number(value))} ج.م`, "السداد"]} cursor={{ fill: "hsl(var(--foreground) / 0.04)" }} /><Bar dataKey="amount" fill="#6675ee" radius={[4, 4, 0, 0]} maxBarSize={18} /></BarChart></ResponsiveContainer></div><div className="mt-2 text-center text-xs text-muted-foreground">إجمالي السداد الورقي في الفترة: <b className="text-foreground">{fmt(chartData.total)} ج.م</b></div></div></div></div>
    </section>}
  </main></PageTransition></AppShell>;
}

function SummaryMetric({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4"><div className="text-xs text-muted-foreground">{label}</div><div className={`mt-2 text-lg font-black ${tone}`}>{value}</div></div>;
}
