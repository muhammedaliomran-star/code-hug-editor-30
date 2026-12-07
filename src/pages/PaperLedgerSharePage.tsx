import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, Check, Copy, ExternalLink, Loader2, Share2 } from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useDB, db, fmt } from "@/lib/store";
import { useNavigate } from "@/lib/router-compat";
import { toast } from "sonner";

export default function PaperLedgerSharePage() {
  const data = useDB();
  const navigate = useNavigate();
  const [customerId] = useState(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("customerId"));
  const [token, setToken] = useState<string | null>(null);
  const [ledger, setLedger] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const shareUrl = token && typeof window !== "undefined" ? `${window.location.origin}/paper-ledger-share/${token}` : "";
  const customer = data.customers.find((item) => item.id === customerId);

  useEffect(() => {
    if (!customerId) { setLoading(false); return; }
    void Promise.all([db.getCustomerPaperLedger(customerId), db.createPaperLedgerShareToken(customerId)])
      .then(([details, nextToken]) => { setLedger(details); setToken(nextToken); })
      .catch((error) => toast.error(error instanceof Error ? error.message : "تعذر تجهيز صفحة المشاركة"))
      .finally(() => setLoading(false));
  }, [customerId]);

  const totals = useMemo(() => ({
    sales: (ledger?.paperPayments ?? []).flatMap((payment: any) => payment.items ?? []).reduce((sum: number, item: any) => sum + Number(item.saleTotal ?? 0), 0),
    paid: (ledger?.paperPayments ?? []).filter((payment: any) => !payment.voided).reduce((sum: number, payment: any) => sum + Number(payment.amount ?? 0), 0),
  }), [ledger]);

  const copyLink = async () => { if (!shareUrl) return; await navigator.clipboard.writeText(shareUrl); toast.success("تم نسخ رابط مشاركة الدفتر الورقي"); };
  const shareLink = async () => { if (!shareUrl) return; if (navigator.share) await navigator.share({ title: `سجل الدفتر الورقي - ${customer?.name ?? "العميل"}`, url: shareUrl }); else await copyLink(); };

  if (loading) return <AppShell><main className="grid min-h-[70vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main></AppShell>;
  if (!customer || !ledger || !token) return <AppShell><PageTransition><main className="mx-auto max-w-2xl p-8 text-center" dir="rtl"><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-black">تعذر تجهيز مشاركة الدفتر</h1><Button className="mt-5" onClick={() => navigate("/paper-ledger")}>العودة للدفتر الورقي</Button></main></PageTransition></AppShell>;

  return <AppShell><PageTransition><main className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl"><div className="flex flex-wrap items-center justify-between gap-3"><div><Button variant="ghost" onClick={() => navigate(`/paper-ledger?customerId=${customer.id}`)}><ArrowRight className="me-2 h-4 w-4" />العودة للدفتر الورقي</Button><h1 className="mt-3 text-2xl font-black">مشاركة حساب الدفتر الورقي</h1><p className="mt-1 text-sm text-muted-foreground">جهّز رابطًا مستقلًا للعميل يعرض السدادات والمنتجات التاريخية فقط.</p></div><Share2 className="h-8 w-8 text-primary" /></div><section className="bezel-shell"><div className="bezel-core space-y-5 p-5 sm:p-7"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><BookOpen className="h-6 w-6" /></span><div><h2 className="text-lg font-black">معاينة المشاركة</h2><p className="text-sm text-muted-foreground">العميل: {customer.name}</p></div></div><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي المنتجات</span><strong className="mt-2 block text-xl">{fmt(totals.sales)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">إجمالي السداد</span><strong className="mt-2 block text-xl text-success">{fmt(totals.paid)} ج.م</strong></div><div className="rounded-2xl border border-foreground/10 p-4"><span className="text-xs text-muted-foreground">السجلات المشتركة</span><strong className="mt-2 block text-xl">{ledger.paperPayments.filter((payment: any) => !payment.voided).length}</strong></div></div><div className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-4"><label className="text-xs font-bold text-muted-foreground">رابط العميل</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input readOnly value={shareUrl} dir="ltr" className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/70 px-3 py-2 text-xs" /><Button onClick={copyLink}><Copy className="me-2 h-4 w-4" />نسخ الرابط</Button></div><p className="mt-2 text-xs text-muted-foreground">الرابط يعرض الدفتر الورقي فقط، ولا يعرض سعر الشراء أو الربح أو بيانات التطبيق.</p></div><div className="flex flex-wrap gap-2"><Button onClick={shareLink}><Share2 className="me-2 h-4 w-4" />مشاركة الرابط</Button><Button variant="outline" asChild><a href={shareUrl} target="_blank" rel="noreferrer"><ExternalLink className="me-2 h-4 w-4" />فتح صفحة العميل</a></Button><span className="inline-flex items-center gap-2 px-2 text-xs text-success"><Check className="h-4 w-4" />الرابط فعال</span></div></div></section></main></PageTransition></AppShell>;
}
