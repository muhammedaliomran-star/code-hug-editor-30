import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, CalendarClock, Check, Copy, ExternalLink, Eye, Loader2, RefreshCw, Save, Share2, ShieldCheck, XCircle } from "lucide-react";
import qrcode from "qrcode-generator";
import { PageTransition } from "@/components/PageTransition";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerField } from "@/components/DatePickerField";
import { useDB, db, fmt } from "@/lib/store";
import { useNavigate } from "@/lib/router-compat";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import { toast } from "sonner";

type PendingAction = "new" | "revoke" | null;
const daysFromNow = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return date.toISOString().slice(0, 10); };
const endOfDayIso = (date: string) => `${date}T23:59:59.000Z`;

export default function PaperLedgerSharePage() {
  const data = useDB();
  const navigate = useNavigate();
  const [customerId] = useState(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("customerId"));
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [maxViews, setMaxViews] = useState<number | null>(null);
  const [viewCount, setViewCount] = useState(0);
  const [expiryDate, setExpiryDate] = useState(daysFromNow(30));
  const [maxViewsValue, setMaxViewsValue] = useState("unlimited");
  const [ledger, setLedger] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyAction, setBusyAction] = useState<"new" | "revoke" | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [copied, setCopied] = useState(false);
  const shareUrl = token && typeof window !== "undefined" ? `${window.location.origin}/paper-ledger-share/${token}` : "";
  const customer = data.customers.find((item) => item.id === customerId);

  const applySettings = (settings: any) => {
    setToken(settings?.token ? String(settings.token) : null);
    setExpiresAt(settings?.expires_at ?? null);
    setMaxViews(settings?.max_views ?? null);
    setViewCount(Number(settings?.view_count ?? 0));
    if (settings?.expires_at) setExpiryDate(String(settings.expires_at).slice(0, 10));
    setMaxViewsValue(settings?.max_views ? String(settings.max_views) : "unlimited");
  };

  const issueToken = async (date = expiryDate, limit = maxViewsValue === "unlimited" ? null : Number(maxViewsValue)) => {
    if (!customerId) return;
    const nextToken = await db.createPaperLedgerShareToken(customerId, endOfDayIso(date), limit);
    setToken(nextToken);
    setExpiresAt(endOfDayIso(date));
    setMaxViews(limit);
    setViewCount(0);
  };

  useEffect(() => {
    if (!customerId) { setLoading(false); return; }
    void Promise.all([db.getCustomerPaperLedger(customerId), db.getPaperLedgerShareSettings(customerId)])
      .then(async ([details, settings]) => {
        setLedger(details);
        if (settings) applySettings(settings);
        else await issueToken();
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : "تعذر تجهيز صفحة المشاركة"))
      .finally(() => setLoading(false));
  }, [customerId]);

  const totals = useMemo(() => ({
    sales: (ledger?.paperPayments ?? []).flatMap((payment: any) => payment.items ?? []).reduce((sum: number, item: any) => sum + Number(item.saleTotal ?? 0), 0),
    paid: (ledger?.paperPayments ?? []).filter((payment: any) => !payment.voided).reduce((sum: number, payment: any) => sum + Number(payment.amount ?? 0), 0),
  }), [ledger]);

  const qrDataUrl = useMemo(() => {
    if (!shareUrl) return null;
    const qr = qrcode(0, "M"); qr.addData(shareUrl); qr.make(); return qr.createDataURL(5, 0);
  }, [shareUrl]);

  const copyLink = async () => { if (!shareUrl) return; await navigator.clipboard.writeText(shareUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); toast.success("تم نسخ رابط مشاركة الدفتر الورقي"); };
  const shareLink = async () => { if (!shareUrl) return; if (navigator.share) await navigator.share({ title: `سجل الدفتر الورقي - ${customer?.name ?? "العميل"}`, url: shareUrl }); else await copyLink(); };

  const saveSettings = async () => {
    if (!customerId || !token) return;
    setSavingSettings(true);
    try {
      const result = await db.updatePaperLedgerShareSettings(customerId, endOfDayIso(expiryDate), maxViewsValue === "unlimited" ? null : Number(maxViewsValue));
      applySettings(result);
      toast.success("تم تحديث صلاحية رابط المشاركة");
    } catch (error) { toast.error(error instanceof Error ? error.message : "تعذر حفظ إعدادات الرابط"); }
    finally { setSavingSettings(false); }
  };

  const confirmAction = async () => {
    if (!customerId || !pendingAction) return;
    setBusyAction(pendingAction);
    try {
      if (pendingAction === "revoke") { await db.revokePaperLedgerShareTokens(customerId); setToken(null); setExpiresAt(null); setMaxViews(null); toast.success("تم إلغاء رابط المشاركة"); }
      else { await issueToken(); toast.success("تم إنشاء رابط مشاركة جديد"); }
    } catch (error) { toast.error(error instanceof Error ? error.message : "تعذر تحديث رابط المشاركة"); }
    finally { setBusyAction(null); setPendingAction(null); }
  };

  if (loading) return <AppShell hideMobileNavigation><main className="grid min-h-[70vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main></AppShell>;
  if (!customer || !ledger) return <AppShell hideMobileNavigation><PageTransition><main className="mx-auto max-w-2xl p-8 text-center" dir="rtl"><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-black">تعذر تجهيز مشاركة الدفتر</h1><Button className="mt-5" onClick={() => navigate("/paper-ledger")}>العودة للدفتر الورقي</Button></main></PageTransition></AppShell>;

  const expiryLabel = expiresAt ? isoToDDMMYYYY(expiresAt.slice(0, 10)) : null;
  const usageLabel = maxViews ? `${viewCount} من ${maxViews} فتحة` : `${viewCount} فتحة`;
  const linkActive = Boolean(token && (!maxViews || viewCount < maxViews) && (!expiresAt || new Date(expiresAt).getTime() > Date.now()));
  const inactiveReason = maxViews && viewCount >= maxViews ? "اكتمل الحد الأقصى للفتح" : "انتهت صلاحية الرابط";
  return <AppShell hideMobileNavigation><PageTransition><main className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><Button variant="ghost" onClick={() => navigate(`/paper-ledger?customerId=${customer.id}`)}><ArrowRight className="me-2 h-4 w-4" />العودة للدفتر الورقي</Button><h1 className="mt-3 text-2xl font-black sm:text-3xl">مشاركة حساب الدفتر الورقي</h1><p className="mt-1 text-sm text-muted-foreground">تحكم في مدة الرابط وعدد مرات فتحه قبل إرساله للعميل.</p></div><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Share2 className="h-6 w-6" /></span></div>
    <section className="bezel-shell"><div className="bezel-core space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><h2 className="text-lg font-black">معاينة المشاركة</h2><p className="text-sm text-muted-foreground">العميل: {customer.name}</p></div></div>{linkActive ? <div className="text-end"><span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-xs font-bold text-success"><ShieldCheck className="h-4 w-4" />الرابط فعال</span>{expiryLabel && <p className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground"><CalendarClock className="h-3.5 w-3.5" />صالح حتى {expiryLabel}</p>}</div> : <div className="text-end"><span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-bold text-destructive"><XCircle className="h-4 w-4" />{token ? inactiveReason : "الرابط ملغى"}</span>{expiryLabel && <p className="mt-1 text-xs text-muted-foreground">يمكن إعادة تفعيله بتعديل الإعدادات أو إنشاء رابط جديد</p>}</div>}</div>
      <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-xl">{fmt(totals.sales)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-xl text-success">{fmt(totals.paid)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">مرات فتح الرابط</span><strong className="mt-2 flex items-center gap-2 text-xl"><Eye className="h-5 w-5 text-primary" />{usageLabel}</strong></div></div>
      <div className="grid gap-5 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4 md:grid-cols-[1fr_auto] md:items-center"><div><label className="text-xs font-bold text-muted-foreground">رابط العميل</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input readOnly value={shareUrl || "لا يوجد رابط فعال"} dir="ltr" className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/70 px-3 py-2 text-xs" /><Button onClick={copyLink} disabled={!token}>{copied ? <Check className="me-2 h-4 w-4" /> : <Copy className="me-2 h-4 w-4" />}{copied ? "تم النسخ" : "نسخ الرابط"}</Button></div><p className="mt-2 text-xs text-muted-foreground">الرابط لا يعرض سعر الشراء أو الربح أو بيانات التطبيق.</p></div>{qrDataUrl && <div className="mx-auto rounded-2xl bg-white p-3 shadow-sm"><img src={qrDataUrl} alt="رمز QR لمشاركة الدفتر الورقي" className="h-32 w-32" /></div>}</div>
      <div className="rounded-2xl border border-foreground/10 p-4"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h3 className="font-black">إعدادات الوصول</h3></div><p className="mt-1 text-xs text-muted-foreground">القيود تُطبق داخل قاعدة البيانات على كل فتح للرابط، وليس في الواجهة فقط.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="grid gap-1.5 text-sm font-bold">تاريخ انتهاء الرابط<DatePickerField value={expiryDate} onChange={setExpiryDate} placeholder="اختر تاريخ الانتهاء" disabled={!token || savingSettings} /></label><label className="grid gap-1.5 text-sm font-bold">الحد الأقصى لمرات الفتح<Select value={maxViewsValue} onValueChange={setMaxViewsValue} disabled={!token || savingSettings}><SelectTrigger aria-label="الحد الأقصى لمرات الفتح"><SelectValue placeholder="اختر الحد" /></SelectTrigger><SelectContent dir="rtl"><SelectItem value="unlimited">بدون حد</SelectItem><SelectItem value="1">مرة واحدة</SelectItem><SelectItem value="5">5 مرات</SelectItem><SelectItem value="10">10 مرات</SelectItem><SelectItem value="25">25 مرة</SelectItem><SelectItem value="50">50 مرة</SelectItem><SelectItem value="100">100 مرة</SelectItem></SelectContent></Select></label></div><Button className="mt-4" onClick={saveSettings} disabled={!token || savingSettings}>{savingSettings ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Save className="me-2 h-4 w-4" />}{savingSettings ? "جاري الحفظ..." : "حفظ إعدادات الرابط"}</Button></div>
      <div className="flex flex-wrap gap-2"><Button onClick={shareLink} disabled={!linkActive}><Share2 className="me-2 h-4 w-4" />مشاركة الرابط</Button>{shareUrl && <Button variant="outline" disabled={!linkActive} asChild><a href={shareUrl} target="_blank" rel="noreferrer"><ExternalLink className="me-2 h-4 w-4" />فتح صفحة العميل</a></Button>}<Button variant="outline" onClick={() => setPendingAction("new")} disabled={busyAction !== null}><RefreshCw className="me-2 h-4 w-4" />إنشاء رابط جديد</Button>{token && <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setPendingAction("revoke")} disabled={busyAction !== null}><XCircle className="me-2 h-4 w-4" />إلغاء الرابط</Button>}</div>
    </div></section>
    <Dialog open={pendingAction !== null} onOpenChange={(open) => !open && busyAction === null && setPendingAction(null)}><DialogContent dir="rtl"><DialogHeader><DialogTitle>{pendingAction === "revoke" ? "إلغاء رابط المشاركة؟" : "إنشاء رابط جديد؟"}</DialogTitle><DialogDescription>{pendingAction === "revoke" ? "لن يستطيع العميل فتح الرابط الحالي بعد الإلغاء." : "سيتم إلغاء الرابط الحالي وإنشاء رابط جديد بالإعدادات الحالية."}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setPendingAction(null)} disabled={busyAction !== null}>إلغاء</Button><Button variant={pendingAction === "revoke" ? "destructive" : "default"} onClick={confirmAction} disabled={busyAction !== null}>{busyAction ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : null}{busyAction ? "جاري التنفيذ..." : pendingAction === "revoke" ? "إلغاء الرابط" : "إنشاء رابط جديد"}</Button></DialogFooter></DialogContent></Dialog>
  </main></PageTransition></AppShell>;
}
