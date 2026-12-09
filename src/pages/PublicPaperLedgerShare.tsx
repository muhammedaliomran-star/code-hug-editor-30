import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen, CalendarDays, Clock3, Eye, Filter, Loader2, LockKeyhole, Package, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/store";

type SharePayload = { customer?: { name?: string; customer_code?: number | string }; shop?: { name?: string; logo_url?: string | null; currency?: string }; share?: { expires_at?: string | null; view_count?: number; max_views?: number | null }; payments?: Array<{ paid_date: string; amount: number; notes?: string | null }>; products?: Array<{ product_name: string; acquired_date: string; quantity: number }> };
type TimelineEvent = { type: "payment" | "product"; date: string; name: string; amount?: number; quantity?: number; notes?: string | null };

const dateLabel = (value?: string | null) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("ar-EG", { day: "2-digit", month: "long", year: "numeric" }) : "—";
const dateTimeLabel = (value?: string | null) => value ? new Date(value).toLocaleString("ar-EG") : "—";

export default function PublicPaperLedgerShare() {
  const token = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("token"), []);
  const shareSlug = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("share") || window.location.pathname.match(/\/paper-ledger-share\/([^/]+)/)?.[1] || null, []);
  const [payload, setPayload] = useState<SharePayload | null | undefined>();
  const [pin, setPin] = useState("");
  const [pinRequired, setPinRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "products" | "payments">("all");
  const [period, setPeriod] = useState<"all" | "30" | "90" | "180">("all");

  const loadShare = async (enteredPin = "") => {
    if (!token && !shareSlug) { setPayload(null); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase.rpc as any)(shareSlug ? "get_public_paper_ledger_share_by_slug_v4" : "get_public_paper_ledger_share_v4", shareSlug ? { p_slug: shareSlug, p_pin: enteredPin.trim() || null, p_user_agent: typeof navigator === "undefined" ? null : navigator.userAgent } : { p_token: token, p_pin: enteredPin.trim() || null, p_user_agent: typeof navigator === "undefined" ? null : navigator.userAgent });
      if (error) throw error;
      if (data?.requires_pin) { setPinRequired(true); setPayload(undefined); } else { setPinRequired(false); setPayload(data ?? null); }
    } catch { setPayload(null); } finally { setLoading(false); }
  };

  useEffect(() => { void loadShare(); }, [token, shareSlug]);
  const paymentsForTimeline = payload?.payments ?? [];
  const productsForTimeline = payload?.products ?? [];
  const timeline = useMemo<TimelineEvent[]>(() => [...paymentsForTimeline.map((payment) => ({ type: "payment" as const, date: payment.paid_date, name: "سداد ورقي", amount: Number(payment.amount || 0), notes: payment.notes })), ...productsForTimeline.map((product) => ({ type: "product" as const, date: product.acquired_date, name: product.product_name || "منتج ورقي", quantity: Number(product.quantity || 0) }))].sort((a, b) => String(b.date).localeCompare(String(a.date))), [paymentsForTimeline, productsForTimeline]);
  const filteredTimeline = useMemo(() => { const cutoff = period === "all" ? null : Date.now() - Number(period) * 86_400_000; return timeline.filter((event) => (filter === "all" || event.type === (filter === "products" ? "product" : "payment")) && (!cutoff || new Date(`${event.date.slice(0, 10)}T12:00:00`).getTime() >= cutoff)); }, [filter, period, timeline]);
  if (payload === undefined && !pinRequired) return <main className="grid min-h-screen place-items-center bg-background px-6" dir="rtl"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;
  if (pinRequired) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-5 py-10" dir="rtl"><Glow /><section className="relative w-full max-w-md rounded-[2rem] border border-foreground/10 bg-card/80 p-7 text-center shadow-2xl backdrop-blur-xl"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><LockKeyhole className="h-6 w-6" /></span><h1 className="mt-5 text-xl font-black">الرابط محمي برمز PIN</h1><p className="mt-2 text-sm text-muted-foreground">أدخل الرمز لعرض حساب الدفتر الورقي.</p><form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void loadShare(pin); }}><Input autoFocus inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} placeholder="أدخل رمز PIN" className="text-center tracking-[0.35em]" /><Button type="submit" className="w-full" disabled={loading || pin.trim().length < 4}>{loading ? "جاري التحقق..." : "عرض الحساب"}</Button></form></section></main>;
  if (!payload) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-6 text-center" dir="rtl"><Glow /><div className="relative"><BookOpen className="mx-auto h-12 w-12 text-muted-foreground" /><h1 className="mt-5 text-2xl font-black">الرابط غير متاح</h1><p className="mt-2 text-sm text-muted-foreground">انتهت صلاحية الرابط أو تم إيقافه. اطلب رابطًا جديدًا من المتجر.</p></div></main>;

  const customerName = payload.customer?.name || "العميل";
  const currency = payload.shop?.currency || "ج.م";
  const payments = payload.payments ?? [];
  const products = payload.products ?? [];
  const totalPaid = payments.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const latestPayment = payments.slice().sort((a, b) => String(b.paid_date).localeCompare(String(a.paid_date)))[0];
  const latestOperation = timeline[0];
  const expiryText = payload.share?.expires_at ? `صالح حتى ${dateTimeLabel(payload.share.expires_at)}` : "بدون تاريخ انتهاء";

  return <main className="relative min-h-screen overflow-hidden bg-background px-4 py-5 sm:px-6 sm:py-8 print:bg-white print:px-0" dir="rtl"><Glow /><div className="relative mx-auto w-full max-w-4xl space-y-4 sm:space-y-5">
    <header className="rounded-[1.75rem] border border-primary/15 bg-card/80 p-5 shadow-2xl backdrop-blur-xl sm:p-7 print:border-b print:border-foreground/20 print:bg-white print:p-0 print:shadow-none"><div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-center gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><p className="text-xs text-muted-foreground">{payload.shop?.name || "سِجلّي"} · حساب الدفتر الورقي</p><h1 className="mt-1 text-2xl font-black sm:text-3xl">{customerName}</h1><p className="mt-1 text-xs text-muted-foreground">كشف تاريخي للسدادات والمنتجات فقط</p></div></div><span className="self-start rounded-full border border-success/25 bg-success/10 px-3 py-1.5 text-xs font-bold text-success">الرابط فعال</span></div><div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-foreground/10 pt-4 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{expiryText}</span><span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />تم فتحه {payload.share?.view_count ?? 1} مرة{payload.share?.max_views ? ` من ${payload.share.max_views}` : ""}</span></div><div className="mt-5 grid gap-3 sm:grid-cols-4"><ShareMetric icon={<Package className="h-4 w-4" />} label="إجمالي المنتجات" value={products.length ? `${products.length}` : "لا يوجد"} /><ShareMetric icon={<WalletCards className="h-4 w-4" />} label="إجمالي السداد" value={payments.length ? `${fmt(totalPaid)} ${currency}` : "لا يوجد"} /><ShareMetric icon={<CalendarDays className="h-4 w-4" />} label="آخر سداد" value={latestPayment ? `${fmt(Number(latestPayment.amount))} ${currency}` : "لا يوجد"} /><ShareMetric icon={<Clock3 className="h-4 w-4" />} label="آخر عملية" value={latestOperation ? dateLabel(latestOperation.date) : "لا يوجد"} /></div></header>

    <section className="rounded-[1.75rem] border border-foreground/10 bg-card/70 p-5 shadow-xl backdrop-blur-xl sm:p-7 print:border-foreground/20 print:bg-white print:p-0 print:shadow-none"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="flex items-center gap-2 text-lg font-black"><Filter className="h-5 w-5 text-primary" />سجل التعاملات</h2><p className="mt-1 text-xs text-muted-foreground">كل العمليات مرتبة من الأحدث إلى الأقدم</p></div><div className="flex flex-wrap gap-2 print:hidden"><select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="h-10 rounded-xl border border-foreground/10 bg-background/60 px-3 text-xs font-bold outline-none focus:border-primary"><option value="all">كل التعاملات</option><option value="products">المنتجات فقط</option><option value="payments">السدادات فقط</option></select><select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="h-10 rounded-xl border border-foreground/10 bg-background/60 px-3 text-xs font-bold outline-none focus:border-primary"><option value="all">كل الفترة</option><option value="30">آخر 30 يومًا</option><option value="90">آخر 3 أشهر</option><option value="180">آخر 6 أشهر</option></select></div></div>{filteredTimeline.length === 0 ? <Empty text={filter === "products" ? "لا توجد منتجات مسجلة حتى الآن." : filter === "payments" ? "لا توجد سدادات مسجلة حتى الآن." : "لا توجد تعاملات مسجلة حتى الآن."} /> : <div className="relative mt-6 space-y-3 before:absolute before:bottom-3 before:right-[1.1rem] before:top-3 before:w-px before:bg-primary/20">{filteredTimeline.map((event, index) => <article key={`${event.type}-${event.date}-${index}`} className="relative flex gap-3"><span className={`z-10 mt-4 grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-4 ring-card ${event.type === "product" ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>{event.type === "product" ? <Package className="h-4 w-4" /> : <WalletCards className="h-4 w-4" />}</span><div className={`min-w-0 flex-1 rounded-2xl border p-4 ${event.type === "product" ? "border-danger/20 bg-danger/[0.035]" : "border-success/20 bg-success/[0.035]"}`}><div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-bold">{event.type === "product" ? `أخذ منتج: ${event.name}` : event.name}</h3><p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" />{dateLabel(event.date)}</p>{event.notes && <p className="mt-2 text-xs text-muted-foreground">{event.notes}</p>}</div>{event.type === "product" ? <span className="shrink-0 rounded-xl bg-danger/10 px-3 py-2 text-sm font-black text-danger">الكمية: {event.quantity}</span> : <strong className="shrink-0 text-lg font-black text-success">{fmt(Number(event.amount || 0))} {currency}</strong>}</div></div></article>)}</div>}</section>
    <footer className="pb-4 text-center text-xs text-muted-foreground">هذا العرض خاص بسجل الدفتر الورقي فقط — لا يعرض PIN أو أسعار الشراء والبيع أو الأرباح.</footer>
  </div></main>;
}

function Glow() { return <div className="pointer-events-none absolute -top-48 left-1/4 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-[140px]" />; }
function ShareMetric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) { return <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-3.5 print:border-foreground/20 print:bg-white"><div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div><div className="mt-2 text-lg font-black text-foreground">{value}</div></div>; }
function Empty({ text }: { text: string }) { return <div className="mt-5 rounded-2xl border border-dashed border-foreground/15 p-8 text-center text-sm text-muted-foreground">{text}</div>; }
