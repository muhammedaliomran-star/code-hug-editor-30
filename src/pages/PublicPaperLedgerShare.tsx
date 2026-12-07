import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen, CalendarDays, Eye, Loader2, LockKeyhole, Package, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/store";

type SharePayload = {
  customer?: { name?: string; customer_code?: number | string };
  shop?: { name?: string; logo_url?: string | null; currency?: string };
  share?: { expires_at?: string | null; view_count?: number; max_views?: number | null };
  payments?: Array<{ paid_date: string; amount: number; notes?: string | null }>;
  products?: Array<{ product_name: string; acquired_date: string; quantity: number }>;
  requires_pin?: boolean;
};

const dateLabel = (value?: string | null) => value
  ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("ar-EG", { day: "2-digit", month: "long", year: "numeric" })
  : "—";

export default function PublicPaperLedgerShare() {
  const token = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("token"), []);
  const [payload, setPayload] = useState<SharePayload | null | undefined>();
  const [pin, setPin] = useState("");
  const [pinRequired, setPinRequired] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadShare = async (enteredPin = "") => {
    if (!token) { setPayload(null); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase.rpc as any)("get_public_paper_ledger_share_v4", {
        p_token: token,
        p_pin: enteredPin.trim() || null,
        p_user_agent: typeof navigator === "undefined" ? null : navigator.userAgent,
      });
      if (error) throw error;
      if (data?.requires_pin) {
        setPinRequired(true);
        setPayload(undefined);
      } else {
        setPinRequired(false);
        setPayload(data ?? null);
      }
    } catch {
      setPayload(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadShare(); }, [token]);

  if (payload === undefined && !pinRequired) return <main className="grid min-h-screen place-items-center bg-background px-6" dir="rtl"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;

  if (pinRequired) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-5 py-10" dir="rtl">
    <div className="pointer-events-none absolute -top-40 right-1/4 h-96 w-96 rounded-full bg-primary/10 blur-[120px]" />
    <section className="relative w-full max-w-md rounded-[2rem] border border-foreground/10 bg-card/80 p-7 text-center shadow-2xl backdrop-blur-xl">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><LockKeyhole className="h-6 w-6" /></span>
      <h1 className="mt-5 text-xl font-black">الرابط محمي برمز PIN</h1>
      <p className="mt-2 text-sm text-muted-foreground">أدخل الرمز لعرض حساب الدفتر الورقي.</p>
      <form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void loadShare(pin); }}>
        <Input autoFocus inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value)} placeholder="أدخل رمز PIN" className="text-center tracking-[0.35em]" />
        <Button type="submit" className="w-full" disabled={loading || pin.trim().length < 4}>{loading ? "جاري التحقق..." : "عرض الحساب"}</Button>
      </form>
    </section>
  </main>;

  if (!payload) return <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-6 text-center" dir="rtl">
    <div className="pointer-events-none absolute -bottom-40 left-1/4 h-96 w-96 rounded-full bg-danger/10 blur-[120px]" />
    <div className="relative"><BookOpen className="mx-auto h-12 w-12 text-muted-foreground" /><h1 className="mt-5 text-2xl font-black">الرابط غير متاح</h1><p className="mt-2 text-sm text-muted-foreground">انتهت صلاحية الرابط أو تم إيقافه. اطلب رابطًا جديدًا من المتجر.</p></div>
  </main>;

  const customerName = payload.customer?.name || "العميل";
  const currency = payload.shop?.currency || "ج.م";
  const payments = payload.payments ?? [];
  const products = payload.products ?? [];

  return <main className="relative min-h-screen overflow-hidden bg-background px-4 py-6 sm:px-6 sm:py-10" dir="rtl">
    <div className="pointer-events-none absolute -top-48 left-1/4 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-[140px]" />
    <div className="relative mx-auto w-full max-w-3xl space-y-5">
      <header className="rounded-[2rem] border border-primary/15 bg-card/80 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><p className="text-xs text-muted-foreground">{payload.shop?.name || "سِجلّي"} · حساب الدفتر الورقي</p><h1 className="mt-1 text-2xl font-black sm:text-3xl">{customerName}</h1></div></div><span className="rounded-full border border-success/25 bg-success/10 px-3 py-1 text-xs font-bold text-success">رابط فعال</span></div>
        <p className="mt-5 text-sm leading-7 text-muted-foreground">هذا كشف تاريخي للسدادات والمنتجات المسجلة في الدفتر الورقي فقط.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3"><ShareMetric icon={<Package className="h-4 w-4" />} label="المنتجات" value={`${products.length}`} /><ShareMetric icon={<WalletCards className="h-4 w-4" />} label="إجمالي السداد" value={`${fmt(payments.reduce((sum, row) => sum + Number(row.amount || 0), 0))} ${currency}`} /><ShareMetric icon={<Eye className="h-4 w-4" />} label="مرات فتح الرابط" value={`${payload.share?.view_count ?? 1}`} /></div>
      </header>

      <section className="rounded-[2rem] border border-foreground/10 bg-card/70 p-5 shadow-xl backdrop-blur-xl sm:p-7"><div className="flex items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-black"><Package className="h-5 w-5 text-primary" />المنتجات</h2><p className="mt-1 text-xs text-muted-foreground">المنتجات المسجلة وتواريخ أخذها</p></div><span className="text-sm font-bold text-primary">{products.length} منتج</span></div>{products.length === 0 ? <Empty text="لا توجد منتجات مسجلة." /> : <div className="mt-5 space-y-3">{products.map((product, index) => <article key={`${product.product_name}-${product.acquired_date}-${index}`} className="flex items-center justify-between gap-4 rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4"><div className="min-w-0"><h3 className="truncate font-bold">{product.product_name || "منتج ورقي"}</h3><p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" />{dateLabel(product.acquired_date)}</p></div><span className="shrink-0 rounded-xl bg-primary/10 px-3 py-2 text-sm font-black text-primary">الكمية: {product.quantity}</span></article>)}</div>}</section>

      <section className="rounded-[2rem] border border-foreground/10 bg-card/70 p-5 shadow-xl backdrop-blur-xl sm:p-7"><div className="flex items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-black"><WalletCards className="h-5 w-5 text-primary" />السدادات الورقية</h2><p className="mt-1 text-xs text-muted-foreground">السداد المسجل وتاريخ كل عملية</p></div><span className="text-sm font-bold text-primary">{payments.length} سداد</span></div>{payments.length === 0 ? <Empty text="لا توجد سدادات مسجلة." /> : <div className="mt-5 space-y-3">{payments.map((payment, index) => <article key={`${payment.paid_date}-${index}`} className="flex items-center justify-between gap-4 rounded-2xl border border-primary/15 bg-primary/[0.035] p-4"><div><h3 className="font-bold">سداد ورقي</h3><p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" />{dateLabel(payment.paid_date)}</p>{payment.notes && <p className="mt-2 text-xs text-muted-foreground">{payment.notes}</p>}</div><strong className="shrink-0 text-lg font-black text-success">{fmt(Number(payment.amount || 0))} {currency}</strong></article>)}</div>}</section>

      <footer className="pb-4 text-center text-xs text-muted-foreground">هذا العرض خاص بسجل الدفتر الورقي فقط ولا يعرض أرباحًا أو أسعار شراء وبيع.</footer>
    </div>
  </main>;
}

function ShareMetric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.025] p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div><div className="mt-2 text-lg font-black text-foreground">{value}</div></div>;
}

function Empty({ text }: { text: string }) {
  return <div className="mt-5 rounded-2xl border border-dashed border-foreground/15 p-8 text-center text-sm text-muted-foreground">{text}</div>;
}
