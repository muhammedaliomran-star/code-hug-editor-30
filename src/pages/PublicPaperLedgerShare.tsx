import { FormEvent, useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarDays, Eye, KeyRound, Loader2, LockKeyhole } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { getPublicPaperLedgerShare } from "@/lib/public-paper-ledger.functions";
import { fmt } from "@/lib/store";
import { isoToDDMMYYYY } from "@/lib/date-utils";

export default function PublicPaperLedgerShare({ token: providedToken }: { token?: string } = {}) {
  const pathParts = typeof window !== "undefined" ? window.location.pathname.split("/").filter(Boolean) : [];
  const token = providedToken ?? (pathParts.length > 0 ? pathParts[pathParts.length - 1] : "");
  const fetchLedger = useServerFn(getPublicPaperLedgerShare);
  const [ledger, setLedger] = useState<any | undefined>();
  const [requiresPin, setRequiresPin] = useState(false);
  const [pin, setPin] = useState("");
  const [checkingPin, setCheckingPin] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async (nextPin?: string) => {
    const result = await fetchLedger({ data: { token, pin: nextPin, userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined } });
    if (result?.requires_pin) { setRequiresPin(true); setLedger(null); return; }
    if (!result) { setLoadError("الرابط منتهي أو ملغى أو متوقف مؤقتًا."); setLedger(null); return; }
    setLoadError(null);
    setRequiresPin(false); setLedger(result);
  };

  useEffect(() => { void load().catch((error) => { setLoadError(error instanceof Error ? error.message : "تعذر فتح رابط المشاركة."); setLedger(null); }); }, [fetchLedger, token]);

  const submitPin = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length < 4) return;
    setCheckingPin(true);
    try { await load(pin); } catch (error) { setLoadError(error instanceof Error ? error.message : "تعذر التحقق من الرابط."); setLedger(null); }
    finally { setCheckingPin(false); }
  };

  const totalSales = useMemo(() => (ledger?.products ?? []).reduce((sum: number, item: any) => sum + Number(item.sale_total ?? 0) / 100, 0), [ledger]);
  const totalPaid = useMemo(() => (ledger?.payments ?? []).reduce((sum: number, item: any) => sum + Number(item.amount ?? 0) / 100, 0), [ledger]);
  if (ledger === undefined) return <main className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;
  if (requiresPin) return <main className="grid min-h-screen place-items-center bg-background px-5" dir="rtl"><form onSubmit={submitPin} className="w-full max-w-sm rounded-3xl border bg-card p-6 text-center shadow-xl"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><LockKeyhole className="h-7 w-7" /></span><h1 className="mt-4 text-xl font-black">الرابط محمي برمز PIN</h1><p className="mt-2 text-sm text-muted-foreground">أدخل الرمز الذي استلمته من المتجر لعرض حساب الدفتر الورقي.</p><div className="relative mt-5"><KeyRound className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" /><input autoFocus value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" className="h-11 w-full rounded-xl border bg-background px-10 text-center tracking-[0.3em]" placeholder="••••" /></div><button disabled={checkingPin || pin.length < 4} className="mt-4 h-11 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{checkingPin ? "جاري التحقق..." : "فتح الحساب"}</button></form></main>;
  if (!ledger) return <main className="grid min-h-screen place-items-center bg-background px-6 text-center" dir="rtl"><div><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-black">تعذر فتح مشاركة الدفتر</h1><p className="mt-2 text-sm text-muted-foreground">{loadError ?? "الرابط غير متاح حاليًا."}</p><p className="mt-1 text-xs text-muted-foreground">اطلب من المتجر نسخ رابط فعال جديد.</p></div></main>;
  const showPayments = ledger.share?.show_payments !== false;
  const showProducts = ledger.share?.show_products !== false;
  return <main className="min-h-screen bg-muted/30 px-4 py-8" dir="rtl"><div className="mx-auto max-w-3xl space-y-5"><header className="rounded-3xl bg-foreground p-6 text-background shadow-xl"><p className="text-sm opacity-70">{ledger.share?.label || "سجل الدفتر الورقي"}</p><h1 className="mt-2 text-2xl font-black">{ledger.shop.name}</h1><p className="mt-2 text-sm opacity-80">العميل: {ledger.customer.name}</p></header><section className="grid gap-3 sm:grid-cols-3">{showProducts && <div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-xl">{fmt(totalSales)} ج.م</strong></div>}{showPayments && <div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-xl text-success">{fmt(totalPaid)} ج.م</strong></div>}<div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">فتح الرابط</span><strong className="mt-2 flex items-center gap-2 text-xl"><Eye className="h-5 w-5 text-primary" />{ledger.share?.view_count ?? 1}{ledger.share?.max_views ? ` من ${ledger.share.max_views}` : " مرة"}</strong></div></section>{showProducts && <section className="rounded-3xl border bg-card p-5"><h2 className="flex items-center gap-2 font-black"><CalendarDays className="h-5 w-5 text-primary" />المنتجات</h2><div className="mt-4 space-y-3">{ledger.products.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد منتجات مسجلة.</p> : ledger.products.map((item: any, index: number) => <div key={`${item.product_name}-${index}`} className="flex items-center justify-between gap-3 rounded-2xl border p-4"><div><b>{item.product_name}</b><p className="mt-1 text-xs text-muted-foreground">{isoToDDMMYYYY(item.acquired_date)} · الكمية {item.quantity}</p></div><strong>{fmt(Number(item.sale_total) / 100)} ج.م</strong></div>)}</div></section>}{showPayments && <section className="rounded-3xl border bg-card p-5"><h2 className="font-black">السدادات الورقية</h2><div className="mt-4 space-y-3">{ledger.payments.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد سدادات مسجلة.</p> : ledger.payments.map((item: any, index: number) => <div key={`${item.paid_date}-${index}`} className="flex items-center justify-between gap-3 rounded-2xl border p-4"><div><b>سداد ورقي</b><p className="mt-1 text-xs text-muted-foreground">{isoToDDMMYYYY(item.paid_date)}</p></div><strong className="text-success">{fmt(Number(item.amount) / 100)} ج.م</strong></div>)}</div></section>}<p className="text-center text-xs text-muted-foreground">هذا العرض خاص بسجل الدفتر الورقي فقط.</p></div></main>;
}
