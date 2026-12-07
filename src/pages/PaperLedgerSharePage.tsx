import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, CalendarClock, Check, Copy, Download, ExternalLink, Eye, KeyRound, Loader2, RefreshCw, Save, Share2, ShieldCheck, XCircle, History, Monitor } from "lucide-react";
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
const hoursFromNowIso = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
const readableError = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "");
    if (message) return message;
  }
  return fallback;
};
const isUsableShareToken = (item: any) => Boolean(
  item?.token &&
  !item.revoked_at &&
  !item.is_paused &&
  (!item.expires_at || new Date(item.expires_at).getTime() > Date.now()) &&
  (!item.max_views || Number(item.view_count ?? 0) < Number(item.max_views)),
);

export default function PaperLedgerSharePage() {
  const data = useDB();
  const navigate = useNavigate();
  const [customerId] = useState(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("customerId"));
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [maxViews, setMaxViews] = useState<number | null>(null);
  const [viewCount, setViewCount] = useState(0);
  const [expiryDate, setExpiryDate] = useState(daysFromNow(30));
  const [expiryAt, setExpiryAt] = useState<string | null>(null);
  const [maxViewsValue, setMaxViewsValue] = useState("unlimited");
  const [pin, setPin] = useState("");
  const [hasPin, setHasPin] = useState(false);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [accessLog, setAccessLog] = useState<any[]>([]);
  const [shareTokens, setShareTokens] = useState<any[]>([]);
  const [tokenEvents, setTokenEvents] = useState<any[]>([]);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [linkLabel, setLinkLabel] = useState("رابط الدفتر الورقي");
  const [isPaused, setIsPaused] = useState(false);
  const [isDefault, setIsDefault] = useState(true);
  const [showPayments, setShowPayments] = useState(true);
  const [showProducts, setShowProducts] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [expiryPreset, setExpiryPreset] = useState("custom");
  const [ledger, setLedger] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyAction, setBusyAction] = useState<"new" | "revoke" | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [copied, setCopied] = useState(false);
  const [shareLoadError, setShareLoadError] = useState<string | null>(null);
  const shareUrl = token && typeof window !== "undefined" ? `${window.location.origin}/paper-ledger-share?token=${encodeURIComponent(token)}` : "";
  const customer = data.customers.find((item) => item.id === customerId);

  const applySettings = (settings: any) => {
    setToken(settings?.token ? String(settings.token) : null);
    setExpiresAt(settings?.expires_at ?? null);
    setMaxViews(settings?.max_views ?? null);
    setViewCount(Number(settings?.view_count ?? 0));
    setHasPin(Boolean(settings?.has_pin));
    setCreatedAt(settings?.created_at ?? null);
    if (settings?.expires_at) {
      const nextDate = String(settings.expires_at).slice(0, 10);
      setExpiryDate(nextDate);
      setExpiryAt(String(settings.expires_at));
      setExpiryPreset(nextDate >= "2999-01-01" ? "never" : "custom");
    }
    setMaxViewsValue(settings?.max_views ? String(settings.max_views) : "unlimited");
  };

  const applyTokenSettings = (settings: any) => {
    applySettings(settings);
    setSelectedTokenId(settings?.token ? String(settings.token) : null);
    setLinkLabel(settings?.label ?? "رابط الدفتر الورقي");
    setIsPaused(Boolean(settings?.is_paused));
    setIsDefault(Boolean(settings?.is_default));
    setShowPayments(settings?.show_payments !== false);
    setShowProducts(settings?.show_products !== false);
  };

  const refreshShareManagement = async (preferredToken?: string | null) => {
    if (!customerId) return;
    let tokens: any[] = [];
    let events: any[] = [];
    try {
      [tokens, events] = await Promise.all([
        db.getPaperLedgerShareTokens(customerId),
        db.getPaperLedgerShareTokenEvents(customerId),
      ]);
    } catch {
      return;
    }
    setShareTokens(tokens);
    setTokenEvents(events);
    const selected = tokens.find((item: any) => item.token === preferredToken && isUsableShareToken(item))
      ?? tokens.find((item: any) => item.is_default && isUsableShareToken(item))
      ?? tokens.find(isUsableShareToken);
    if (selected) applyTokenSettings(selected);
  };

  const issueToken = async (date = expiryDate, limit = maxViewsValue === "unlimited" ? null : Number(maxViewsValue), makeDefault = true) => {
    if (!customerId) return;
    const created = await db.createPaperLedgerShareTokenV2({
      customerId,
      expiresAt: expiryAt ?? endOfDayIso(date),
      maxViews: limit,
      pin: pin || null,
      label: linkLabel,
      showPayments,
      showProducts,
      isDefault: makeDefault,
    });
    if (created?.token) {
      applyTokenSettings({ ...created, token: created.token });
      setShareLoadError(null);
    }
    await refreshShareManagement(created?.token ?? null);
  };

  useEffect(() => {
    if (!customerId) { setLoading(false); return; }
    void Promise.all([db.getCustomerPaperLedger(customerId)])
      .then(async ([details]) => {
        setLedger(details);
        let tokens: any[] = [];
        let events: any[] = [];
        try {
          [tokens, events] = await Promise.all([db.getPaperLedgerShareTokens(customerId), db.getPaperLedgerShareTokenEvents(customerId)]);
        } catch {
          // ميزات إدارة الروابط الجديدة لا تمنع فتح الصفحة إذا لم تُطبق migration بعد.
        }
        setShareTokens(tokens);
        setTokenEvents(events);
        try {
          setAccessLog(await db.getPaperLedgerShareAccessLog(customerId));
        } catch {
          // سجل الوصول إضافة اختيارية؛ لا يمنع فتح صفحة المشاركة قبل تطبيق migration الخاصة به.
          setAccessLog([]);
        }
        const selected = tokens.find((item: any) => item.is_default && isUsableShareToken(item))
          ?? tokens.find(isUsableShareToken);
        if (selected) applyTokenSettings(selected);
        else {
          // لا نعيد استخدام Token منتهي أو ملغى؛ لأن ذلك ينتج رابطًا يُنسخ بنجاح ثم يرفضه الرابط العام.
          await issueToken(expiryDate, maxViewsValue === "unlimited" ? null : Number(maxViewsValue), true);
        }
      })
      .catch((error) => {
        setShareLoadError(readableError(error, "تعذر إنشاء رابط مشاركة صالح"));
        toast.error(readableError(error, "تعذر تجهيز صفحة المشاركة"));
      })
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

  const copyLink = async () => { if (!linkActive) { toast.error("الرابط الحالي غير صالح. أنشئ رابطًا جديدًا أولًا."); return; } await navigator.clipboard.writeText(shareUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); toast.success("تم نسخ رابط مشاركة الدفتر الورقي"); };
  const shareLink = async () => { if (!linkActive) { toast.error("الرابط الحالي غير صالح. أنشئ رابطًا جديدًا أولًا."); return; } if (navigator.share) await navigator.share({ title: `سجل الدفتر الورقي - ${customer?.name ?? "العميل"}`, url: shareUrl }); else await copyLink(); };
  const downloadQr = () => { if (!qrDataUrl) return; const link = document.createElement("a"); link.href = qrDataUrl; link.download = `paper-ledger-${customer?.name ?? "share"}.png`; link.click(); };
  const shareQr = async () => { if (!qrDataUrl) return; try { const blob = await (await fetch(qrDataUrl)).blob(); const file = new File([blob], "paper-ledger-qr.png", { type: "image/png" }); if (navigator.canShare?.({ files: [file] }) && navigator.share) await navigator.share({ title: "QR الدفتر الورقي", files: [file] }); else await copyLink(); } catch { await copyLink(); } };

  const saveSettings = async () => {
    if (!customerId || !token) return;
    setSavingSettings(true);
    try {
      const result = await db.updatePaperLedgerShareTokenV2({
        customerId,
        token,
        expiresAt: expiryAt ?? endOfDayIso(expiryDate),
        maxViews: maxViewsValue === "unlimited" ? null : Number(maxViewsValue),
        pin: pin || null,
        label: linkLabel,
        isPaused,
        isDefault,
        showPayments,
        showProducts,
      });
      applyTokenSettings(result);
      await refreshShareManagement(token);
      toast.success("تم تحديث صلاحية رابط المشاركة");
    } catch (error) { toast.error(readableError(error, "تعذر حفظ إعدادات الرابط")); }
    finally { setSavingSettings(false); }
  };

  const chooseExpiryPreset = (value: string) => {
    setExpiryPreset(value);
    if (value === "half-hour") setExpiryAt(hoursFromNowIso(0.5));
    if (value === "hour") setExpiryAt(hoursFromNowIso(1));
    if (value === "two-hours") setExpiryAt(hoursFromNowIso(2));
    if (value === "half-day") setExpiryAt(hoursFromNowIso(12));
    if (value === "six-hours") setExpiryAt(hoursFromNowIso(6));
    if (value === "never") { setExpiryDate("2999-12-31"); setExpiryAt(endOfDayIso("2999-12-31")); }
    if (value === "day") { const nextDate = daysFromNow(1); setExpiryDate(nextDate); setExpiryAt(endOfDayIso(nextDate)); }
    if (value === "week") { const nextDate = daysFromNow(7); setExpiryDate(nextDate); setExpiryAt(endOfDayIso(nextDate)); }
    if (value === "month") { const nextDate = daysFromNow(30); setExpiryDate(nextDate); setExpiryAt(endOfDayIso(nextDate)); }
    if (value === "quarter") { const nextDate = daysFromNow(90); setExpiryDate(nextDate); setExpiryAt(endOfDayIso(nextDate)); }
  };

  const deviceLabel = (userAgent: string | null) => {
    if (!userAgent) return "جهاز غير معروف";
    if (/android/i.test(userAgent)) return "هاتف Android";
    if (/iphone|ipad/i.test(userAgent)) return "جهاز Apple";
    if (/windows/i.test(userAgent)) return "كمبيوتر Windows";
    if (/macintosh/i.test(userAgent)) return "كمبيوتر Mac";
    return "متصفح آخر";
  };

  const shareWhatsApp = () => {
    if (!linkActive) { toast.error("الرابط الحالي غير صالح. أنشئ رابطًا جديدًا أولًا."); return; }
    const message = `حساب الدفتر الورقي للعميل ${customer?.name ?? ""}: ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  const selectShareToken = (nextToken: any) => {
    applyTokenSettings(nextToken);
    setExpiryAt(nextToken.expires_at ?? null);
    setExpiryDate(String(nextToken.expires_at ?? daysFromNow(30)).slice(0, 10));
    setExpiryPreset(String(nextToken.expires_at ?? "").slice(0, 10) >= "2999-01-01" ? "never" : "custom");
  };

  const confirmAction = async () => {
    if (!customerId || !pendingAction) return;
    setBusyAction(pendingAction);
    try {
      if (pendingAction === "revoke") { if (token) await db.revokePaperLedgerShareToken(token); setToken(null); setExpiresAt(null); setMaxViews(null); setHasPin(false); await refreshShareManagement(); toast.success("تم إلغاء رابط المشاركة"); }
      else { await issueToken(); toast.success("تم إنشاء رابط مشاركة جديد"); }
    } catch (error) { toast.error(error instanceof Error ? error.message : "تعذر تحديث رابط المشاركة"); }
    finally { setBusyAction(null); setPendingAction(null); }
  };

  if (loading) return <AppShell hideMobileNavigation><main className="grid min-h-[70vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main></AppShell>;
  if (!customer || !ledger) return <AppShell hideMobileNavigation><PageTransition><main className="mx-auto max-w-2xl p-8 text-center" dir="rtl"><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-black">تعذر تجهيز مشاركة الدفتر</h1><Button className="mt-5" onClick={() => navigate("/paper-ledger")}>العودة للدفتر الورقي</Button></main></PageTransition></AppShell>;

  const expiryLabel = expiresAt && expiresAt.slice(0, 10) >= "2999-01-01"
    ? "بدون انتهاء"
    : expiresAt && new Date(expiresAt).getTime() - Date.now() <= 24 * 60 * 60 * 1000
      ? new Intl.DateTimeFormat("ar-EG", { dateStyle: "short", timeStyle: "short" }).format(new Date(expiresAt))
      : expiresAt
        ? isoToDDMMYYYY(expiresAt.slice(0, 10))
        : null;
  const usageLabel = maxViews ? `${viewCount} من ${maxViews} فتحة` : `${viewCount} فتحة`;
  const linkActive = Boolean(token && !isPaused && (!maxViews || viewCount < maxViews) && (!expiresAt || new Date(expiresAt).getTime() > Date.now()));
  const inactiveReason = isPaused ? "الرابط متوقف مؤقتًا" : maxViews && viewCount >= maxViews ? "اكتمل الحد الأقصى للفتح" : "انتهت صلاحية الرابط";
  return <AppShell hideMobileNavigation><PageTransition><main className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><Button variant="ghost" onClick={() => navigate(`/paper-ledger?customerId=${customer.id}`)}><ArrowRight className="me-2 h-4 w-4" />العودة للدفتر الورقي</Button><h1 className="mt-3 text-2xl font-black sm:text-3xl">مشاركة حساب الدفتر الورقي</h1><p className="mt-1 text-sm text-muted-foreground">تحكم في مدة الرابط وعدد مرات فتحه قبل إرساله للعميل.</p></div><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Share2 className="h-6 w-6" /></span></div>
    <section className="bezel-shell"><div className="share-management-core bezel-core flex flex-col gap-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><h2 className="text-lg font-black">معاينة المشاركة</h2><p className="text-sm text-muted-foreground">العميل: {customer.name}</p></div></div>{linkActive ? <div className="text-end"><span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-xs font-bold text-success"><ShieldCheck className="h-4 w-4" />الرابط فعال</span>{expiryLabel && <p className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground"><CalendarClock className="h-3.5 w-3.5" />صالح حتى {expiryLabel}</p>}</div> : <div className="text-end"><span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-bold text-destructive"><XCircle className="h-4 w-4" />{token ? inactiveReason : "الرابط ملغى"}</span>{expiryLabel && <p className="mt-1 text-xs text-muted-foreground">يمكن إعادة تفعيله بتعديل الإعدادات أو إنشاء رابط جديد</p>}</div>}</div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-xl">{fmt(totals.sales)} ج.م</strong><p className="mt-1 text-[11px] text-muted-foreground">القيمة الظاهرة للعميل</p></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-xl text-success">{fmt(totals.paid)} ج.م</strong><p className="mt-1 text-[11px] text-muted-foreground">السدادات الفعالة فقط</p></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">مرات فتح الرابط</span><strong className="mt-2 flex items-center gap-2 text-xl"><Eye className="h-5 w-5 text-primary" />{usageLabel}</strong><p className="mt-1 text-[11px] text-muted-foreground">ليست عدد أشخاص فريدين</p></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">حالة الرابط</span><strong className={`mt-2 block text-xl ${linkActive ? "text-success" : "text-destructive"}`}>{linkActive ? "فعال" : "غير فعال"}</strong><p className="mt-1 text-[11px] text-muted-foreground">{expiryLabel ? `ينتهي ${expiryLabel}` : "راجع إعدادات الوصول"}</p></div></div>
      <div className="grid gap-5 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4 md:grid-cols-[1fr_auto] md:items-center"><div><label className="text-xs font-bold text-muted-foreground">رابط العميل</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><div title={shareUrl} dir="ltr" className="min-w-0 flex-1 truncate rounded-xl border border-foreground/10 bg-background/70 px-3 py-2 text-xs text-muted-foreground">{shareUrl ? `${shareUrl.slice(0, 30)}…${shareUrl.slice(-12)}` : "لا يوجد رابط فعال"}</div><Button onClick={copyLink} disabled={!linkActive}>{copied ? <Check className="me-2 h-4 w-4" /> : <Copy className="me-2 h-4 w-4" />}{copied ? "تم النسخ" : "نسخ الرابط"}</Button></div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground"><span>تاريخ الإنشاء: {createdAt ? isoToDDMMYYYY(createdAt.slice(0, 10)) : "—"}</span><span>الانتهاء: {expiryLabel ?? "—"}</span></div><p className="mt-2 text-xs text-muted-foreground">الرابط لا يعرض سعر الشراء أو الربح أو بيانات التطبيق.</p>{shareLoadError && <p className="mt-2 text-xs font-bold text-destructive">{shareLoadError}</p>}</div>{qrDataUrl && <div className="rounded-2xl border border-foreground/10 bg-background/40 p-3 text-center"><img src={qrDataUrl} alt="رمز QR لمشاركة الدفتر الورقي" className="mx-auto h-28 w-28" /><p className="mt-2 text-[11px] font-bold text-muted-foreground">مسح QR</p><div className="mt-2 flex justify-center gap-1"><Button size="sm" variant="outline" onClick={downloadQr} title="تحميل QR"><Download className="h-4 w-4" /></Button><Button size="sm" variant="outline" onClick={shareQr} title="مشاركة QR"><Share2 className="h-4 w-4" /></Button></div></div>}</div>
      <section className="rounded-2xl border border-foreground/10 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-black">روابط المشاركة</h3><p className="mt-1 text-xs text-muted-foreground">يمكنك إنشاء أكثر من رابط للعميل وتحديد الرابط الافتراضي.</p></div>
          <Button size="sm" variant="outline" onClick={() => setPendingAction("new")}><RefreshCw className="me-2 h-4 w-4" />رابط جديد</Button>
        </div>
        <div className="mt-3 grid gap-2">
          {shareTokens.length === 0 ? <p className="rounded-xl border border-dashed border-foreground/15 p-3 text-sm text-muted-foreground">لا توجد روابط أخرى.</p> : shareTokens.map((item: any) => <button key={item.token} type="button" onClick={() => selectShareToken(item)} className={`flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-start transition ${item.token === token ? "border-primary/50 bg-primary/10" : "border-foreground/10 bg-background/30 hover:border-primary/30"}`}><span><strong className="block">{item.label || "رابط الدفتر الورقي"}{item.is_default && <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">افتراضي</span>}</strong><span className="mt-1 block text-[11px] text-muted-foreground">{item.is_paused ? "متوقف مؤقتًا" : item.revoked_at ? "ملغى" : "فعال"} · فتح {item.view_count ?? 0} مرة</span></span><span className="text-xs text-muted-foreground">{item.expires_at ? isoToDDMMYYYY(String(item.expires_at).slice(0, 10)) : "—"}</span></button>)}
        </div>
      </section>
      <details open className="group rounded-2xl border border-foreground/10 p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><span className="font-black">صلاحية الرابط</span></span>
          <span className="text-xs text-muted-foreground transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">القيود تُطبق داخل قاعدة البيانات على كل فتح للرابط، وليس في الواجهة فقط.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1.5 text-sm font-bold">مدة جاهزة للرابط
            <Select value={expiryPreset} onValueChange={chooseExpiryPreset} disabled={!token || savingSettings}>
              <SelectTrigger aria-label="مدة جاهزة للرابط"><SelectValue placeholder="اختر المدة" /></SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="half-hour"><div><p>نصف ساعة</p><span className="text-[11px] text-muted-foreground">ينتهي بعد 30 دقيقة</span></div></SelectItem>
                <SelectItem value="hour"><div><p>ساعة</p><span className="text-[11px] text-muted-foreground">ينتهي بعد 60 دقيقة</span></div></SelectItem>
                <SelectItem value="two-hours"><div><p>ساعتان</p><span className="text-[11px] text-muted-foreground">ينتهي بعد ساعتين</span></div></SelectItem>
                <SelectItem value="half-day"><div><p>نصف يوم</p><span className="text-[11px] text-muted-foreground">ينتهي بعد 12 ساعة</span></div></SelectItem>
                <SelectItem value="six-hours"><div><p>6 ساعات</p><span className="text-[11px] text-muted-foreground">ينتهي بعد 6 ساعات</span></div></SelectItem>
                <SelectItem value="day"><div><p>يوم واحد</p><span className="text-[11px] text-muted-foreground">ينتهي غدًا</span></div></SelectItem>
                <SelectItem value="week"><div><p>أسبوع</p><span className="text-[11px] text-muted-foreground">ينتهي خلال 7 أيام</span></div></SelectItem>
                <SelectItem value="month"><div><p>شهر</p><span className="text-[11px] text-muted-foreground">ينتهي خلال 30 يومًا</span></div></SelectItem>
                <SelectItem value="quarter"><div><p>3 أشهر</p><span className="text-[11px] text-muted-foreground">ينتهي خلال 90 يومًا</span></div></SelectItem>
                <SelectItem value="custom"><div><p>تاريخ مخصص</p><span className="text-[11px] text-muted-foreground">اختر تاريخًا بنفسك</span></div></SelectItem>
                <SelectItem value="never"><div><p>بدون انتهاء</p><span className="text-[11px] text-muted-foreground">يبقى الرابط فعالًا حتى الإلغاء</span></div></SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1.5 text-sm font-bold">تاريخ انتهاء الرابط
            <DatePickerField value={expiryDate} onChange={(value) => { setExpiryDate(value); setExpiryAt(null); setExpiryPreset("custom"); }} placeholder="اختر تاريخ الانتهاء" disabled={!token || savingSettings || expiryPreset === "never"} />
          </label>
          <label className="grid gap-1.5 text-sm font-bold">الحد الأقصى لمرات الفتح
            <Select value={maxViewsValue} onValueChange={setMaxViewsValue} disabled={!token || savingSettings}>
              <SelectTrigger aria-label="الحد الأقصى لمرات الفتح"><SelectValue placeholder="اختر الحد" /></SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="unlimited"><div><p>بدون حد</p><span className="text-[11px] text-muted-foreground">يفتحه العميل دون سقف</span></div></SelectItem>
                <SelectItem value="1"><div><p>مرة واحدة</p><span className="text-[11px] text-muted-foreground">جلسة واحدة فقط</span></div></SelectItem>
                <SelectItem value="5"><div><p>5 مرات</p><span className="text-[11px] text-muted-foreground">مناسب للمراجعة القصيرة</span></div></SelectItem>
                <SelectItem value="10"><div><p>10 مرات</p><span className="text-[11px] text-muted-foreground">حد متوسط للفتح</span></div></SelectItem>
                <SelectItem value="25">25 مرة</SelectItem><SelectItem value="50">50 مرة</SelectItem><SelectItem value="100">100 مرة</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1.5 text-sm font-bold">رمز PIN اختياري<div className="relative"><KeyRound className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary/70" /><input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" placeholder={hasPin ? "مفعل — أدخل رمزًا جديدًا" : "4 أرقام على الأقل"} disabled={!token || savingSettings} className="h-10 w-full rounded-xl border border-foreground/10 bg-background px-10 text-sm font-normal" /></div></label>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1.5 text-sm font-bold">اسم الرابط<input value={linkLabel} onChange={(event) => setLinkLabel(event.target.value.slice(0, 80))} placeholder="مثال: رابط العميل الرئيسي" disabled={!token || savingSettings} className="h-10 w-full rounded-xl border border-foreground/10 bg-background px-3 text-sm font-normal" /></label>
          <label className="flex items-center gap-2 rounded-xl border border-foreground/10 px-3 text-sm font-bold"><input type="checkbox" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} disabled={!token || savingSettings} /> الرابط الافتراضي</label>
          <label className="flex items-center gap-2 rounded-xl border border-foreground/10 px-3 text-sm font-bold"><input type="checkbox" checked={isPaused} onChange={(event) => setIsPaused(event.target.checked)} disabled={!token || savingSettings} /> إيقاف الرابط مؤقتًا</label>
          <div className="grid gap-2 rounded-xl border border-foreground/10 p-3 text-xs"><span className="font-bold">ما يظهر للعميل</span><label className="flex items-center gap-2"><input type="checkbox" checked={showPayments} onChange={(event) => setShowPayments(event.target.checked)} disabled={!token || savingSettings} /> السدادات</label><label className="flex items-center gap-2"><input type="checkbox" checked={showProducts} onChange={(event) => setShowProducts(event.target.checked)} disabled={!token || savingSettings} /> المنتجات</label></div>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">اترك PIN فارغًا للإبقاء عليه كما هو. إذا كان مفعّلًا، سيطلبه العميل قبل عرض الحساب.</p>
        <Button className="mt-4 w-full sm:w-auto" onClick={saveSettings} disabled={!token || savingSettings}>{savingSettings ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Save className="me-2 h-4 w-4" />}{savingSettings ? "جاري الحفظ..." : "حفظ إعدادات الرابط"}</Button>
      </details>
      <section className="rounded-2xl border border-foreground/10 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2"><History className="h-5 w-5 text-primary" /><h3 className="font-black">سجل الوصول</h3></div><p className="mt-1 text-xs text-muted-foreground">عدد مرات الفتح وليس عدد الأشخاص الفريدين.</p></div><Button variant="outline" size="sm" onClick={() => setPendingAction("revoke")} disabled={!token || busyAction !== null}><XCircle className="me-2 h-4 w-4" />إلغاء كل الجلسات</Button></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-background/40 p-3"><span className="text-xs text-muted-foreground">عدد مرات الفتح</span><strong className="mt-1 block text-lg">{viewCount}</strong></div><div className="rounded-xl bg-background/40 p-3"><span className="text-xs text-muted-foreground">آخر فتح</span><strong className="mt-1 block text-sm">{accessLog[0]?.accessed_at ? new Date(accessLog[0].accessed_at).toLocaleString("ar-EG") : "لم يُفتح بعد"}</strong></div><div className="rounded-xl bg-background/40 p-3"><span className="text-xs text-muted-foreground">الجهاز الأخير</span><strong className="mt-1 block text-sm">{deviceLabel(accessLog[0]?.user_agent ?? null)}</strong></div></div>{accessLog.length > 0 && <div className="mt-4 space-y-2">{accessLog.slice(0, 5).map((entry) => <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/10 px-3 py-2 text-xs"><span className="flex items-center gap-2"><Monitor className="h-4 w-4 text-primary" />{deviceLabel(entry.user_agent)}</span><time className="text-muted-foreground">{new Date(entry.accessed_at).toLocaleString("ar-EG")}</time></div>)}</div>}</section>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"><Button className="w-full sm:w-auto" onClick={shareLink} disabled={!linkActive}><Share2 className="me-2 h-4 w-4" />مشاركة الرابط</Button><Button className="w-full sm:w-auto" variant="outline" onClick={copyLink} disabled={!token}><Copy className="me-2 h-4 w-4" />نسخ الرابط</Button><Button className="w-full sm:w-auto" variant="outline" onClick={() => setPreviewOpen(true)} disabled={!shareUrl}><Eye className="me-2 h-4 w-4" />معاينة ما سيراه العميل</Button>{shareUrl && <Button className="w-full sm:w-auto" variant="outline" disabled={!linkActive} asChild><a href={shareUrl} target="_blank" rel="noreferrer"><ExternalLink className="me-2 h-4 w-4" />فتح صفحة العميل</a></Button>}<Button className="w-full sm:w-auto" variant="outline" onClick={() => setPendingAction("new")} disabled={busyAction !== null}><RefreshCw className="me-2 h-4 w-4" />إنشاء رابط جديد</Button></div><div className="border-t border-foreground/10 pt-3"><Button className="text-destructive hover:bg-destructive/10 hover:text-destructive" variant="ghost" onClick={() => setPendingAction("revoke")} disabled={!token || busyAction !== null}><XCircle className="me-2 h-4 w-4" />إلغاء الرابط وكل الجلسات</Button></div>
    </div></section>
    <section className="rounded-2xl border border-foreground/10 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-black">سجل تغييرات الرابط</h3><p className="mt-1 text-xs text-muted-foreground">يوضح إنشاء الرابط وتعديله وإيقافه وإلغائه.</p></div><Button variant="outline" onClick={shareWhatsApp} disabled={!linkActive}><Share2 className="me-2 h-4 w-4" />مشاركة عبر WhatsApp</Button></div>{tokenEvents.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">لا توجد تغييرات مسجلة بعد.</p> : <div className="mt-4 space-y-2">{tokenEvents.slice(0, 6).map((event: any) => <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/10 px-3 py-2 text-xs"><span className="font-bold">{event.event_type === "created" ? "إنشاء الرابط" : event.event_type === "paused" ? "إيقاف مؤقت" : event.event_type === "resumed" ? "إعادة تفعيل" : event.event_type === "revoked" ? "إلغاء الرابط" : "تعديل الإعدادات"}</span><time className="text-muted-foreground">{new Date(event.created_at).toLocaleString("ar-EG")}</time></div>)}</div>}</section>
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}><DialogContent dir="rtl" className="max-w-3xl overflow-hidden p-0"><DialogHeader className="border-b border-foreground/10 p-5 pb-3"><DialogTitle>معاينة ما سيراه العميل</DialogTitle><DialogDescription>هذه معاينة داخلية لنفس البيانات والصلاحيات التي سيرى بها العميل الرابط.</DialogDescription></DialogHeader>{shareUrl ? <div className="max-h-[72vh] overflow-y-auto bg-muted/30 p-4 sm:p-6"><div className="mx-auto max-w-2xl space-y-4"><header className="rounded-3xl bg-foreground p-5 text-background shadow-lg"><p className="text-xs opacity-70">{linkLabel || "سجل الدفتر الورقي"}</p><h3 className="mt-2 text-xl font-black">{customer.name}</h3><p className="mt-1 text-xs opacity-75">هذه هي الصفحة العامة التي سيصل إليها العميل</p></header><div className="grid gap-3 sm:grid-cols-3">{showProducts && <div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-lg">{fmt(totals.sales)} ج.م</strong></div>}{showPayments && <div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-lg text-success">{fmt(totals.paid)} ج.م</strong></div>}<div className="rounded-2xl border bg-card p-4"><span className="text-xs text-muted-foreground">حالة الرابط</span><strong className="mt-2 block text-lg text-success">{isPaused ? "متوقف" : "فعال"}</strong></div></div>{showProducts && <section className="rounded-3xl border bg-card p-5"><h4 className="font-black">المنتجات</h4><div className="mt-3 space-y-2">{(ledger.paperPayments ?? []).flatMap((payment: any) => payment.items ?? []).slice(0, 5).map((item: any, index: number) => <div key={`${item.productName ?? item.product_name}-${index}`} className="flex items-center justify-between rounded-xl border p-3 text-sm"><span>{item.productName ?? item.product_name}</span><strong>{fmt(Number(item.saleTotal ?? item.sale_total ?? 0))} ج.م</strong></div>)}{totals.sales === 0 && <p className="text-sm text-muted-foreground">لا توجد منتجات ظاهرة في هذا الرابط.</p>}</div></section>}{showPayments && <section className="rounded-3xl border bg-card p-5"><h4 className="font-black">السدادات الورقية</h4><div className="mt-3 space-y-2">{(ledger.paperPayments ?? []).filter((payment: any) => !payment.voided).slice(0, 5).map((payment: any, index: number) => <div key={`${payment.id ?? payment.paidDate}-${index}`} className="flex items-center justify-between rounded-xl border p-3 text-sm"><span>{payment.paidDate ?? payment.paid_date}</span><strong className="text-success">{fmt(Number(payment.amount ?? 0))} ج.م</strong></div>)}{totals.paid === 0 && <p className="text-sm text-muted-foreground">لا توجد سدادات ظاهرة في هذا الرابط.</p>}</div></section>}</div></div> : <p className="p-6 text-center text-muted-foreground">لا يوجد رابط فعال للمعاينة.</p>}</DialogContent></Dialog>
    <Dialog open={pendingAction !== null} onOpenChange={(open) => !open && busyAction === null && setPendingAction(null)}><DialogContent dir="rtl"><DialogHeader><DialogTitle>{pendingAction === "revoke" ? "إلغاء رابط المشاركة؟" : "إنشاء رابط جديد؟"}</DialogTitle><DialogDescription>{pendingAction === "revoke" ? "سيتم إلغاء الرابط الحالي وكل الجلسات المرتبطة به، ولن يستطيع العميل فتحه بعد ذلك." : "سيتم إلغاء الرابط الحالي وإنشاء رابط جديد بالإعدادات الحالية."}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setPendingAction(null)} disabled={busyAction !== null}>إلغاء</Button><Button variant={pendingAction === "revoke" ? "destructive" : "default"} onClick={confirmAction} disabled={busyAction !== null}>{busyAction ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : null}{busyAction ? "جاري التنفيذ..." : pendingAction === "revoke" ? "إلغاء الرابط" : "إنشاء رابط جديد"}</Button></DialogFooter></DialogContent></Dialog>
    {linkActive && <div className="fixed inset-x-4 bottom-4 z-30 sm:hidden"><Button className="w-full shadow-xl" onClick={shareLink}><Share2 className="me-2 h-4 w-4" />مشاركة الرابط</Button></div>}
  </main></PageTransition></AppShell>;
}
