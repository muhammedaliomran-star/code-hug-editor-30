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

  const chartData = useMemo(() => {
    const paidMonths = new Set(records.map((record) => String(record.paperMonth).slice(0, 7)));
    const overdue = legacyInstallments.filter((row) => row.status === "overdue").length;
    const upcoming = legacyInstallments.filter((row) => row.status === "upcoming" || row.status === "partial").length;
    const monthly = Array.from({ length: 12 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - (11 - index));
      const key = date.toISOString().slice(0, 7);
      return {
        key,
        label: new Intl.DateTimeFormat("ar-EG", { month: "short" }).format(date),
        amount: records.filter((record) => String(record.paperMonth).slice(0, 7) === key).reduce((sum, record) => sum + Number(record.amount ?? 0), 0),
      };
    });
    return {
      paidMonths: paidMonths.size,
      total: records.reduce((sum, record) => sum + Number(record.amount ?? 0), 0),
      donut: [
        { name: "مدفوع ورقي", value: paidMonths.size, color: "#6675ee" },
        { name: "فائت", value: overdue, color: "#f4b41a" },
        { name: "قادم", value: upcoming, color: "#54c92d" },
      ],
      monthly,
    };
  }, [legacyInstallments, records]);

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

    {selectedCustomer && <section className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="font-black">حالة الشهور</h2><span className="text-xs text-muted-foreground">الدفتر والقسط القديم</span></div><div className="relative mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={chartData.donut} dataKey="value" nameKey="name" innerRadius={66} outerRadius={92} paddingAngle={3} stroke="none">{chartData.donut.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value: any, name: any) => [`${Number(value)} شهر`, name]} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-black tabular-nums">{chartData.paidMonths}</span><span className="text-xs text-muted-foreground">شهر مدفوع</span></div></div><div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">{chartData.donut.map((entry) => <span key={entry.name} className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />{entry.name}</span>)}</div></div></div>
      <div className="bezel-shell"><div className="bezel-core p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="font-black">دفعات الدفتر الورقي</h2><span className="text-xs text-muted-foreground">آخر 12 شهرًا</span></div><div className="mt-2 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData.monthly} margin={{ top: 12, right: 4, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="hsl(var(--border) / 0.35)" /><XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value: any) => [`${fmt(Number(value))} ج.م`, "السداد"]} cursor={{ fill: "hsl(var(--foreground) / 0.04)" }} /><Bar dataKey="amount" fill="#6675ee" radius={[4, 4, 0, 0]} maxBarSize={18} /></BarChart></ResponsiveContainer></div><div className="mt-2 text-center text-xs text-muted-foreground">إجمالي السداد الورقي المسجل: <b className="text-foreground">{fmt(chartData.total)} ج.م</b></div></div></div>
    </section>}
  </main></PageTransition></AppShell>;
}
