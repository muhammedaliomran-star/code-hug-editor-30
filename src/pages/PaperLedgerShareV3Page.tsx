import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, Check, Copy, Download, Eye, Loader2, RefreshCw, Share2, ShieldCheck, XCircle } from "lucide-react";
import qrcode from "qrcode-generator";
import { PageTransition } from "@/components/PageTransition";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDB, db, fmt } from "@/lib/store";
import { useNavigate } from "@/lib/router-compat";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { createPaperLedgerShareDirect } from "@/lib/paper-ledger-share-admin.functions";

const daysFromNow = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

const endOfDay = (date: string) => `${date}T23:59:59.000Z`;
const errorText = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "");
    if (message) return message;
  }
  return fallback;
};

const usable = (link: any) => Boolean(
  link?.token &&
  !link.revoked_at &&
  !link.is_paused &&
  (!link.expires_at || new Date(link.expires_at).getTime() > Date.now()) &&
  (!link.max_views || Number(link.view_count ?? 0) < Number(link.max_views)),
);

export default function PaperLedgerShareV3Page() {
  const data = useDB();
  const navigate = useNavigate();
  const customerId = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("customerId");
  const customer = data.customers.find((item) => item.id === customerId);
  const [ledger, setLedger] = useState<any | null>(null);
  const [link, setLink] = useState<any | null>(null);
  const [expiresDate, setExpiresDate] = useState(daysFromNow(30));
  const [maxViews, setMaxViews] = useState("unlimited");
  const [pin, setPin] = useState("");
  const [label, setLabel] = useState("رابط الدفتر الورقي");
  const [paused, setPaused] = useState(false);
  const [showPayments, setShowPayments] = useState(true);
  const [showProducts, setShowProducts] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const createDirect = useServerFn(createPaperLedgerShareDirect);

  const shareUrl = link?.token && typeof window !== "undefined"
    ? `${window.location.origin}/paper-ledger-share?token=${encodeURIComponent(link.token)}`
    : "";
  const active = usable(link);
  const totals = useMemo(() => ({
    sales: (ledger?.paperPayments ?? []).flatMap((item: any) => item.items ?? []).reduce((sum: number, item: any) => sum + Number(item.saleTotal ?? item.sale_total ?? 0), 0),
    paid: (ledger?.paperPayments ?? []).filter((item: any) => !item.voided).reduce((sum: number, item: any) => sum + Number(item.amount ?? 0), 0),
    entries: (ledger?.paperPayments ?? []).length,
  }), [ledger]);

  const applyLink = (next: any) => {
    if (!next) return;
    setLink(next);
    setExpiresDate(String(next.expires_at ?? daysFromNow(30)).slice(0, 10));
    setMaxViews(next.max_views ? String(next.max_views) : "unlimited");
    setLabel(next.label || "رابط الدفتر الورقي");
    setPaused(Boolean(next.is_paused));
    setShowPayments(next.show_payments !== false);
    setShowProducts(next.show_products !== false);
  };

  const refresh = async () => {
    if (!customerId) return;
    const links = await db.getPaperLedgerShareLinksV3(customerId);
    const next = links.find((item: any) => item.is_default && usable(item)) ?? links.find(usable);
    if (next) applyLink(next);
  };

  useEffect(() => {
    if (!customerId) { setLoading(false); return; }
    void (async () => {
      try {
        const details = await db.getCustomerPaperLedger(customerId);
        setLedger(details);
      } catch (error) {
        toast.error(errorText(error, "تعذر تحميل بيانات الدفتر الورقي"));
        setLoading(false);
        return;
      }

      let links: any[] = [];
      try {
        links = await db.getPaperLedgerShareLinksV3(customerId);
      } catch (error) {
        // القائمة اختيارية؛ لا تمنع إنشاء أول رابط صالح.
        const message = errorText(error, "تعذر تحميل روابط المشاركة");
        setLinkError(message);
      }

      try {
        const next = links.find((item: any) => item.is_default && usable(item)) ?? links.find(usable);
        if (next) applyLink(next);
        else {
          const created = await createDirect({ data: { customerId, expiresAt: endOfDay(expiresDate), maxViews: null, pin: null, label, showPayments: true, showProducts: true } });
          applyLink(created);
          setLinkError(null);
          toast.success("تم إنشاء رابط مشاركة جديد");
        }
      } catch (error) {
        const message = errorText(error, "تعذر إنشاء رابط مشاركة جديد");
        setLinkError(message);
        toast.error(message);
      } finally {
        setLoading(false);
      }
    })();
  }, [customerId]);

  const qr = useMemo(() => {
    if (!shareUrl) return null;
    const code = qrcode(0, "M");
    code.addData(shareUrl);
    code.make();
    return code.createDataURL(5, 0);
  }, [shareUrl]);

  const save = async () => {
    if (!link?.token) return;
    setSaving(true);
    try {
      const updated = await db.updatePaperLedgerShareV3({
        customerId: customer.id,
        token: link.token,
        expiresAt: endOfDay(expiresDate),
        maxViews: maxViews === "unlimited" ? null : Number(maxViews),
        pin: pin || null,
        label,
        isPaused: paused,
        isDefault: true,
        showPayments,
        showProducts,
      });
      applyLink(updated);
      toast.success("تم حفظ إعدادات الرابط");
    } catch (error) {
      toast.error(errorText(error, "تعذر حفظ إعدادات الرابط"));
    } finally {
      setSaving(false);
    }
  };

  const createNew = async () => {
    if (!customerId) return;
    setBusy(true);
    try {
      const created = await createDirect({ data: { customerId, expiresAt: endOfDay(daysFromNow(30)), maxViews: null, pin: null, label: "رابط الدفتر الورقي", showPayments: true, showProducts: true } });
      applyLink(created);
      toast.success("تم إنشاء رابط جديد");
    } catch (error) {
      toast.error(errorText(error, "تعذر إنشاء الرابط"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!active) { toast.error("الرابط غير صالح حاليًا"); return; }
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
    toast.success("تم نسخ الرابط");
  };

  const share = async () => {
    if (!active) { toast.error("الرابط غير صالح حاليًا"); return; }
    if (navigator.share) await navigator.share({ title: `حساب الدفتر الورقي - ${customer?.name ?? "العميل"}`, url: shareUrl });
    else await copy();
  };

  if (loading) return <AppShell hideMobileNavigation><main className="grid min-h-[70vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main></AppShell>;
  if (!customer || !ledger) return <AppShell hideMobileNavigation><main className="grid min-h-[70vh] place-items-center p-6 text-center" dir="rtl"><div><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-black">تعذر تجهيز مشاركة الدفتر</h1><Button className="mt-4" onClick={() => navigate("/paper-ledger")}>العودة للدفتر الورقي</Button></div></main></AppShell>;

  return <AppShell hideMobileNavigation><PageTransition><main className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><Button variant="ghost" onClick={() => navigate(`/paper-ledger?customerId=${customer.id}`)}><ArrowRight className="me-2 h-4 w-4" />العودة للدفتر الورقي</Button><h1 className="mt-3 text-3xl font-black tracking-tight">مشاركة حساب الدفتر الورقي</h1><p className="mt-2 text-sm text-muted-foreground">رابط مستقل يعرض للعميل السدادات والمنتجات التي تختارها فقط.</p></div><div className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-bold ${active ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive/10 text-destructive"}`}>{active ? <ShieldCheck className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}{active ? "الرابط فعال" : "الرابط غير فعال"}</div></header>
    <section className="bezel-shell"><div className="bezel-core space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black">حساب {customer.name}</h2><p className="mt-1 text-sm text-muted-foreground">{label}</p></div><Button variant="outline" onClick={() => setPreviewOpen(true)}><Eye className="me-2 h-4 w-4" />معاينة</Button></div>
      <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-2xl">{fmt(totals.sales)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-2xl text-success">{fmt(totals.paid)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">السجلات الورقية</span><strong className="mt-2 block text-2xl">{totals.entries}</strong></div></div>
      <div className="grid gap-5 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4 md:grid-cols-[1fr_auto] md:items-center"><div><label className="text-xs font-bold text-muted-foreground">رابط العميل</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><div dir="ltr" title={shareUrl} className="min-w-0 flex-1 truncate rounded-xl border border-foreground/10 bg-background/70 px-3 py-3 text-xs text-muted-foreground">{shareUrl || "لا يوجد رابط فعال بعد"}</div><Button onClick={copy} disabled={!active}>{copied ? <Check className="me-2 h-4 w-4" /> : <Copy className="me-2 h-4 w-4" />}{copied ? "تم النسخ" : "نسخ الرابط"}</Button></div><p className="mt-2 text-xs text-muted-foreground">الانتهاء: {link?.expires_at ? isoToDDMMYYYY(String(link.expires_at).slice(0, 10)) : "—"} · الفتح: {link?.view_count ?? 0}{link?.max_views ? ` من ${link.max_views}` : " بدون حد"}</p>{linkError && <p className="mt-2 text-xs font-bold text-destructive">{linkError}</p>}</div>{qr && <div className="rounded-2xl border border-foreground/10 bg-background/50 p-3 text-center"><img src={qr} alt="QR رابط الدفتر الورقي" className="mx-auto h-28 w-28" /><p className="mt-2 text-xs font-bold text-muted-foreground">امسح لمشاركة الرابط</p></div>}</div>
      <section className="space-y-4"><div><h3 className="text-lg font-black">إعدادات الرابط</h3><p className="mt-1 text-xs text-muted-foreground">غيّر الصلاحية وما يظهر للعميل ثم احفظ.</p></div><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-2 text-sm font-bold">اسم الرابط<input value={label} onChange={(event) => setLabel(event.target.value)} className="h-11 w-full rounded-xl border bg-background px-3 font-normal" maxLength={80} /></label><label className="space-y-2 text-sm font-bold">صالح حتى<input type="date" value={expiresDate} onChange={(event) => setExpiresDate(event.target.value)} className="h-11 w-full rounded-xl border bg-background px-3 font-normal" /></label><label className="space-y-2 text-sm font-bold">الحد الأقصى للفتح<select value={maxViews} onChange={(event) => setMaxViews(event.target.value)} className="h-11 w-full rounded-xl border bg-background px-3 font-normal"><option value="unlimited">بدون حد</option><option value="1">مرة واحدة</option><option value="5">5 مرات</option><option value="10">10 مرات</option></select></label><label className="space-y-2 text-sm font-bold">رمز PIN اختياري<input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" placeholder="4 أرقام على الأقل" className="h-11 w-full rounded-xl border bg-background px-3 font-normal" /></label></div><div className="flex flex-wrap gap-5 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={!paused} onChange={(event) => setPaused(!event.target.checked)} />الرابط فعال</label><label className="flex items-center gap-2"><input type="checkbox" checked={showPayments} onChange={(event) => setShowPayments(event.target.checked)} />إظهار السدادات</label><label className="flex items-center gap-2"><input type="checkbox" checked={showProducts} onChange={(event) => setShowProducts(event.target.checked)} />إظهار المنتجات</label></div><div className="flex flex-wrap gap-2"><Button onClick={save} disabled={saving || !link}>{saving ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : null}{saving ? "جاري الحفظ..." : "حفظ الإعدادات"}</Button><Button variant="outline" onClick={share} disabled={!active}><Share2 className="me-2 h-4 w-4" />مشاركة</Button><Button variant="outline" onClick={createNew} disabled={busy}><RefreshCw className="me-2 h-4 w-4" />إنشاء رابط جديد</Button></div></section>
    </div></section>
    {active && <div className="fixed inset-x-4 bottom-4 z-30 sm:hidden"><Button className="w-full shadow-xl" onClick={share}><Share2 className="me-2 h-4 w-4" />مشاركة الرابط</Button></div>}
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}><DialogContent dir="rtl"><DialogHeader><DialogTitle>معاينة ما سيراه العميل</DialogTitle><DialogDescription>هذه المعاينة تستخدم نفس إعدادات الرابط الحالية.</DialogDescription></DialogHeader><div className="space-y-3 rounded-2xl bg-muted/30 p-4"><div className="rounded-2xl bg-foreground p-4 text-background"><p className="text-xs opacity-70">{label}</p><h3 className="mt-2 text-xl font-black">{customer.name}</h3></div><div className="grid gap-3 sm:grid-cols-2">{showProducts && <div className="rounded-xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block">{fmt(totals.sales)} ج.م</strong></div>}{showPayments && <div className="rounded-xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-success">{fmt(totals.paid)} ج.م</strong></div>}</div></div></DialogContent></Dialog>
  </main></PageTransition></AppShell>;
}
