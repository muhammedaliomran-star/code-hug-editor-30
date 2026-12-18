import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen, CalendarDays, ChevronDown, ChevronUp, Clock3, Eye, Filter, Loader2, LockKeyhole, Package, RefreshCw, Search, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/store";

type SharePayload = { customer?: { name?: string; customer_code?: number | string }; shop?: { name?: string; logo_url?: string | null; currency?: string }; share?: { expires_at?: string | null; view_count?: number; max_views?: number | null }; payments?: Array<{ id?: string; paid_date: string; amount: number; notes?: string | null }>; products?: Array<{ id?: string; payment_id?: string; product_name: string; acquired_date: string; quantity: number; sale_total?: number | null }>; summary?: { total_debt?: number; total_paid?: number } };
type TimelineEvent = { id: string; type: "payment" | "product"; date: string; name: string; amount?: number; quantity?: number; saleTotal?: number; notes?: string | null; balanceAfter?: number };

const dateLabel = (value?: string | null) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("ar-EG", { day: "2-digit", month: "long", year: "numeric" }) : "—";
const dateTimeLabel = (value?: string | null) => value ? new Date(value).toLocaleString("ar-EG") : "—";

export default function PublicPaperLedgerShare() {
  const token = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("token"), []);
  const shareSlug = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("share") || window.location.pathname.match(/\/paper-ledger-share\/([^/]+)/)?.[1] || null, []);
  const [payload, setPayload] = useState<SharePayload | null | undefined>();
  const [pin, setPin] = useState("");
  const [pinRequired, setPinRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [filter, setFilter] = useState<"all" | "products" | "payments">("all");
  const [period, setPeriod] = useState<"all" | "30" | "90" | "180">("all");
  const [query, setQuery] = useState("");
  const [expandedEvents, setExpandedEvents] = useState<Set<string>>(new Set());

  const loadShare = async (enteredPin = "") => {
    if (!token && !shareSlug) { setPayload(null); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase.rpc as any)(shareSlug ? "get_public_paper_ledger_share_by_slug_v4" : "get_public_paper_ledger_share_v4", shareSlug ? { p_slug: shareSlug, p_pin: enteredPin.trim() || null, p_user_agent: typeof navigator === "undefined" ? null : navigator.userAgent } : { p_token: token, p_pin: enteredPin.trim() || null, p_user_agent: typeof navigator === "undefined" ? null : navigator.userAgent });
      if (error) throw error;
      if (data?.requires_pin) { setPinRequired(true); setPayload(undefined); } else { setPinRequired(false); setPayload(data ?? null); setLastUpdated(new Date()); }
    } catch { setPayload(null); } finally { setLoading(false); }
  };

  useEffect(() => { void loadShare(); }, [token, shareSlug]);
  const paymentsForTimeline = payload?.payments ?? [];
  const productsForTimeline = payload?.products ?? [];
  const timeline = useMemo<TimelineEvent[]>(() => [...paymentsForTimeline.map((payment, index) => ({ id: `payment-${payment.id || index}`, type: "payment" as const, date: payment.paid_date, name: "سداد ورقي", amount: Number(payment.amount || 0), notes: payment.notes })), ...productsForTimeline.map((product, index) => ({ id: `product-${product.id || `${product.payment_id || "entry"}-${index}`}`, type: "product" as const, date: product.acquired_date, name: product.product_name || "منتج ورقي", quantity: Number(product.quantity || 0), saleTotal: product.sale_total == null ? undefined : Number(product.sale_total) }))].sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.id.localeCompare(b.id)), [paymentsForTimeline, productsForTimeline]);
  const timelineWithBalance = useMemo(() => {
    const balances = new Map<string, number>();
    let balance = 0;
    [...timeline].sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id)).forEach((event) => {
      balance += event.type === "product" ? Number(event.saleTotal || 0) : -Number(event.amount || 0);
      balances.set(event.id, Math.max(0, balance));
    });
    return timeline.map((event) => ({ ...event, balanceAfter: balances.get(event.id) ?? 0 }));
  }, [timeline]);
  const filteredTimeline = useMemo(() => {
    const cutoff = period === "all" ? null : Date.now() - Number(period) * 86_400_000;
    const normalizedQuery = query.trim().toLocaleLowerCase("ar");
    return timelineWithBalance.filter((event) => {
      const matchesType = filter === "all" || event.type === (filter === "products" ? "product" : "payment");
      const matchesPeriod = !cutoff || new Date(`${event.date.slice(0, 10)}T12:00:00`).getTime() >= cutoff;
      const searchable = `${event.name} ${event.notes || ""} ${event.date} ${event.type === "product" ? "فاتورة منتج" : "سداد دفعة سند قبض"}`.toLocaleLowerCase("ar");
      return matchesType && matchesPeriod && (!normalizedQuery || searchable.includes(normalizedQuery));
    });
  }, [filter, period, query, timelineWithBalance]);
  const timelineGroups = useMemo(() => {
    const groups = new Map<string, { label: string; events: typeof filteredTimeline; productsTotal: number; paymentsTotal: number }>();
    filteredTimeline.forEach((event) => {
      const key = event.date.slice(0, 10);
      const current = groups.get(key) || { label: dateLabel(event.date), events: [], productsTotal: 0, paymentsTotal: 0 };
      current.events.push(event);
      if (event.type === "product") current.productsTotal += Number(event.saleTotal || 0);
      else current.paymentsTotal += Number(event.amount || 0);
      groups.set(key, current);
    });
    return Array.from(groups.values());
  }, [filteredTimeline]);
  if (payload === undefined && !pinRequired) return <main className="grid min-h-screen place-items-center bg-background px-6" dir="rtl"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;
  if (pinRequired) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-5 py-10" dir="rtl"><Glow /><section className="relative w-full max-w-md rounded-[2rem] border border-foreground/10 bg-card/80 p-7 text-center shadow-2xl backdrop-blur-xl"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><LockKeyhole className="h-6 w-6" /></span><h1 className="mt-5 text-xl font-black">الرابط محمي برمز PIN</h1><p className="mt-2 text-sm text-muted-foreground">أدخل الرمز لعرض حساب الدفتر الورقي.</p><form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void loadShare(pin); }}><Input autoFocus inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} placeholder="أدخل رمز PIN" className="text-center tracking-[0.35em]" /><Button type="submit" className="w-full" disabled={loading || pin.trim().length < 4}>{loading ? "جاري التحقق..." : "عرض الحساب"}</Button></form></section></main>;
  if (!payload) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-6 text-center" dir="rtl"><Glow /><div className="relative"><BookOpen className="mx-auto h-12 w-12 text-muted-foreground" /><h1 className="mt-5 text-2xl font-black">الرابط غير متاح</h1><p className="mt-2 text-sm text-muted-foreground">انتهت صلاحية الرابط أو تم إيقافه. اطلب رابطًا جديدًا من المتجر.</p></div></main>;

  const customerName = payload.customer?.name || "العميل";
  const currency = payload.shop?.currency || "ج.م";
  const payments = payload.payments ?? [];
  const products = payload.products ?? [];
  const totalPaid = payload.summary?.total_paid ?? payments.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const totalDebt = payload.summary?.total_debt ?? products.reduce((sum, row) => sum + Number(row.sale_total || 0), 0);
  const remaining = Math.max(0, totalDebt - totalPaid);
  const latestPayment = payments.slice().sort((a, b) => String(b.paid_date).localeCompare(String(a.paid_date)))[0];
  const latestOperation = timeline[0];
  const expiryText = payload.share?.expires_at ? `صالح حتى ${dateTimeLabel(payload.share.expires_at)}` : "بدون تاريخ انتهاء";
  const toggleEvent = (id: string) => setExpandedEvents((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return <main className="relative min-h-screen overflow-hidden bg-background px-4 py-5 sm:px-6 sm:py-8 print:bg-white print:px-0" dir="rtl"><Glow /><div className="relative mx-auto w-full max-w-4xl space-y-4 sm:space-y-5">
    <header className="rounded-[1.75rem] border border-primary/15 bg-card/80 p-5 shadow-2xl backdrop-blur-xl sm:p-7 print:border-b print:border-foreground/20 print:bg-white print:p-0 print:shadow-none">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-center gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><p className="text-xs text-muted-foreground">{payload.shop?.name || "سِجلّي"} · حساب الدفتر الورقي</p><h1 className="mt-1 text-2xl font-black sm:text-3xl">{customerName}</h1><p className="mt-1 text-xs text-muted-foreground">كشف واضح للمديونية والسدادات والمنتجات</p></div></div><span className="self-start rounded-full border border-success/25 bg-success/10 px-3 py-1.5 text-xs font-bold text-success">الرابط فعال</span></div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-foreground/10 pt-4 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{expiryText}</span><span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />تم فتحه {payload.share?.view_count ?? 1} مرة{payload.share?.max_views ? ` من ${payload.share.max_views}` : ""}</span><span className="inline-flex items-center gap-1">آخر تحديث: {lastUpdated ? lastUpdated.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }) : "—"}</span><Button type="button" variant="outline" size="sm" className="h-8 rounded-xl text-xs print:hidden" onClick={() => void loadShare(pin)} disabled={loading}><RefreshCw className={`ml-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />تحديث البيانات</Button></div>
      <div className="mt-5 grid gap-3 sm:grid-cols-4"><ShareMetric icon={<WalletCards className="h-4 w-4" />} label="إجمالي المديونية" value={`${fmt(totalDebt)} ${currency}`} /><ShareMetric icon={<WalletCards className="h-4 w-4" />} label="إجمالي المدفوع" value={`${fmt(totalPaid)} ${currency}`} /><ShareMetric icon={<WalletCards className="h-4 w-4" />} label="المتبقي" value={`${fmt(remaining)} ${currency}`} /><ShareMetric icon={<CalendarDays className="h-4 w-4" />} label="آخر دفعة" value={latestPayment ? `${fmt(Number(latestPayment.amount))} ${currency}` : `0 ${currency}`} /></div>
    </header>

    <section className="rounded-[1.75rem] border border-foreground/10 bg-card/70 p-5 shadow-xl backdrop-blur-xl sm:p-7 print:border-foreground/20 print:bg-white print:p-0 print:shadow-none">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="flex items-center gap-2 text-lg font-black"><Filter className="h-5 w-5 text-primary" />سجل التعاملات</h2><p className="mt-1 text-xs text-muted-foreground">{filteredTimeline.length} حركة مرتبة من الأحدث إلى الأقدم</p></div><div className="flex flex-wrap gap-2 print:hidden"><select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="h-10 rounded-xl border border-foreground/10 bg-background/60 px-3 text-xs font-bold outline-none focus:border-primary"><option value="all">كل التعاملات</option><option value="products">الفواتير والمنتجات</option><option value="payments">الدفعات والسندات</option></select><select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="h-10 rounded-xl border border-foreground/10 bg-background/60 px-3 text-xs font-bold outline-none focus:border-primary"><option value="all">كل الفترة</option><option value="30">آخر 30 يومًا</option><option value="90">آخر 3 أشهر</option><option value="180">آخر 6 أشهر</option></select></div></div>
      <div className="relative mt-4 print:hidden"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم المنتج أو الملاحظة أو التاريخ..." className="h-10 w-full rounded-xl border border-foreground/10 bg-background/60 pr-9 pl-3 text-xs font-bold outline-none focus:border-primary" /></div>
      {filteredTimeline.length === 0 ? <Empty text={filter === "products" ? "لا توجد فواتير أو منتجات مسجلة." : filter === "payments" ? "لا توجد دفعات أو سندات مسجلة." : "لا توجد تعاملات مطابقة."} /> : <div className="mt-6 space-y-5">{timelineGroups.map((group) => <div key={group.label}><div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-foreground/10 pb-2"><strong className="text-sm">{group.label}</strong><span className="text-[11px] text-muted-foreground">منتجات {fmt(group.productsTotal)} {currency} · دفعات {fmt(group.paymentsTotal)} {currency}</span></div><div className="relative space-y-3 before:absolute before:bottom-3 before:right-[1.1rem] before:top-3 before:w-px before:bg-primary/20">{group.events.map((event) => { const expanded = expandedEvents.has(event.id); const product = event.type === "product"; return <article key={event.id} className="relative flex gap-3"><span className={`z-10 mt-4 grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-4 ring-card ${product ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>{product ? <Package className="h-4 w-4" /> : <WalletCards className="h-4 w-4" />}</span><div className={`min-w-0 flex-1 rounded-2xl border p-4 ${product ? "border-danger/20 bg-danger/[0.035]" : "border-success/20 bg-success/[0.035]"}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="mb-2 flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${product ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>{product ? "فاتورة / منتج" : "دفعة / سند قبض"}</span><span className="text-[11px] text-muted-foreground">{dateTimeLabel(event.date)}</span></div><h3 className="font-bold">{product ? `أخذ منتج: ${event.name}` : event.name}</h3><p className="mt-1 text-xs text-muted-foreground">{product ? `الكمية: ${event.quantity ?? 0}` : "دفعة مرتبطة بالحساب"}</p></div><div className="flex shrink-0 items-center gap-3"><div className="text-left"><strong className={`block text-lg font-black ${product ? "text-danger" : "text-success"}`}>{product ? `-${fmt(Number(event.saleTotal || 0))}` : `+${fmt(Number(event.amount || 0))}`} {currency}</strong><span className="text-[10px] text-muted-foreground">الرصيد بعد الحركة: {fmt(Number(event.balanceAfter || 0))} {currency}</span></div><Button type="button" variant="outline" size="sm" className="h-9 rounded-xl text-xs" onClick={() => toggleEvent(event.id)}>{expanded ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}تفاصيل</Button></div></div>{expanded && <div className="mt-3 grid gap-2 border-t border-foreground/10 pt-3 text-xs text-muted-foreground sm:grid-cols-2"><span>نوع العملية: {product ? "إضافة مديونية بمنتج" : "سداد ورقي"}</span><span>التاريخ والوقت: {dateTimeLabel(event.date)}</span><span>الكمية: {product ? event.quantity ?? 0 : "—"}</span><span>المبلغ: {product ? fmt(Number(event.saleTotal || 0)) : fmt(Number(event.amount || 0))} {currency}</span>{event.notes && <span className="sm:col-span-2">الملاحظات: {event.notes}</span>}</div>}</div></article>; })}</div></div>)}</div>}
    </section>
    <footer className="pb-4 text-center text-xs text-muted-foreground">هذا العرض خاص بسجل الدفتر الورقي فقط — لا يعرض رقم الهاتف أو PIN أو أسعار الشراء والبيع أو الأرباح.</footer>
  </div></main>;
}

function Glow() { return <div className="pointer-events-none absolute -top-48 left-1/4 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-[140px]" />; }
function ShareMetric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) { return <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-3.5 print:border-foreground/20 print:bg-white"><div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div><div className="mt-2 text-lg font-black text-foreground">{value}</div></div>; }
function Empty({ text }: { text: string }) { return <div className="mt-5 rounded-2xl border border-dashed border-foreground/15 p-8 text-center text-sm text-muted-foreground">{text}</div>; }
