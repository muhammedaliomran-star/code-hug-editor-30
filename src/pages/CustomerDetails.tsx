import { AppShell } from "@/components/AppShell";
import { PageTransition } from "@/components/PageTransition";
import { PageHeader } from "@/components/PageHeader";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MetricCard } from "@/components/MetricCard";
import { useDB, fmt, type Customer } from "@/lib/store";
import { customerMetrics, exportStatementPDF, shareStatement } from "@/components/customers/customer-helpers";
import { getCustomerCode } from "@/lib/customer-utils";
import { isoToDDMMYYYY } from "@/lib/date-utils";
import { CustomerTypeBadge } from "@/components/CustomerTypeBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { StarRating } from "@/components/StarRating";
import { QuickAddInvoice } from "@/components/customers/QuickAddInvoiceDialog";
import { QuickAddPayment } from "@/components/customers/QuickAddPaymentDialog";
import { usePrivacy } from "@/lib/privacy";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { ArrowRight, Banknote, CalendarDays, FileDown, History, Phone, Receipt, Share2, User } from "lucide-react";

export default function CustomerDetailsPage({ customerId: customerIdProp }: { customerId?: string } = {}) {
  const data = useDB();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { privacy } = usePrivacy();
  const customerId = customerIdProp ?? pathname.match(/^\/customers\/([^/]+)$/)?.[1];
  const customer = data.customers.find((item) => item.id === customerId);

  if (data.loading) return <AppShell><PageLoadingSkeleton /></AppShell>;
  if (!customer) return <AppShell><PageTransition><div className="mx-auto max-w-3xl p-8 text-center"><h1 className="text-xl font-black">العميل غير موجود</h1><Button className="mt-5" onClick={() => navigate("/customers")}>العودة إلى العملاء</Button></div></PageTransition></AppShell>;

  const c: Customer = customer;
  const metrics = customerMetrics(data.invoices, c);
  const invoices = data.invoices.filter((invoice) => invoice.customerId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const payments = data.payments.filter((payment) => invoices.some((invoice) => invoice.id === payment.invoiceId) && !payment.voided).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const initials = c.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("") || "؟";

  return <AppShell><PageTransition><main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8" dir="rtl">
    <PageHeader title={c.name} subtitle={`ملف العميل · كود ${getCustomerCode(c)}`} icon={<User className="h-6 w-6" />} action={<Button variant="outline" onClick={() => navigate("/customers")}><ArrowRight className="me-2 h-4 w-4" />العودة للعملاء</Button>} />
    <section className="bezel-shell bezel-lift"><div className="bezel-core flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-4"><div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-primary/12 text-xl font-black text-primary ring-1 ring-primary/25">{initials}</div><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-black">{c.name}</h2><StatusBadge status={c.status} /><CustomerTypeBadge type={c.customerType} />{c.frozen && <Badge variant="outline">مجمد</Badge>}</div><div className="mt-2 flex flex-wrap gap-3 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1" dir="ltr"><Phone className="h-3.5 w-3.5" />{c.phone || "لا يوجد رقم هاتف"}</span><span>كود العميل: {getCustomerCode(c)}</span><StarRating value={c.rating} /></div></div></div><div className="flex flex-wrap gap-2"><QuickAddInvoice customerId={c.id} blocked={c.frozen || c.status === "defaulter"} /><QuickAddPayment invoices={invoices} /></div></div></section>
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><MetricCard mini icon={Receipt} label="إجمالي المديونية" value={metrics.totalCharged} tone="info" format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={Banknote} label="إجمالي المسدد" value={metrics.totalPaid} tone="positive" format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={Receipt} label="المتبقي" value={metrics.balance} tone={metrics.balance > 0 ? "danger" : "positive"} format={(value) => `${fmt(value)} ج.م`} masked={privacy} /><MetricCard mini icon={CalendarDays} label="أقصى تأخير" value={metrics.worstLate} tone={metrics.worstLate > 0 ? "warning" : "neutral"} format={(value) => value ? `${value} يوم` : "—"} /></section>
    <section className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]"><div className="bezel-shell"><div className="bezel-core p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-black"><History className="h-5 w-5 text-primary" />الفواتير والدفعات</h2><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => exportStatementPDF(c, metrics, invoices, payments, false)}><FileDown className="me-2 h-4 w-4" />تصدير كشف</Button><Button size="sm" variant="outline" onClick={() => shareStatement(c, metrics, invoices, payments)}><Share2 className="me-2 h-4 w-4" />واتساب</Button></div></div><div className="space-y-3">{invoices.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">لا توجد فواتير لهذا العميل</p> : invoices.map((invoice) => <div key={invoice.id} className="rounded-xl border border-foreground/10 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-bold">فاتورة #{invoice.invoiceNumber || invoice.id.slice(0, 8)}</span><span className="text-xs text-muted-foreground">{isoToDDMMYYYY(invoice.createdAt.slice(0, 10))}</span></div><div className="mt-3 grid grid-cols-3 gap-2 text-sm"><span>الإجمالي<br /><b>{fmt(invoice.total)} ج.م</b></span><span className="text-success">المسدد<br /><b>{fmt(invoice.paid)} ج.م</b></span><span className="text-danger">المتبقي<br /><b>{fmt(Math.max(0, invoice.total - invoice.paid))} ج.م</b></span></div></div>)}</div></div></div><div className="bezel-shell"><div className="bezel-core p-5"><h2 className="mb-4 font-black">بيانات العميل</h2><dl className="space-y-3 text-sm"><div className="flex justify-between gap-4"><dt className="text-muted-foreground">العنوان</dt><dd>{c.address || "غير مسجل"}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted-foreground">تاريخ الانضمام</dt><dd dir="ltr">{isoToDDMMYYYY(c.joiningDate)}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted-foreground">يوم القسط</dt><dd>يوم {c.dueDay}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted-foreground">سقف المديونية</dt><dd>{c.creditLimit ? `${fmt(c.creditLimit)} ج.م` : "بدون حد"}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted-foreground">آخر دفعة</dt><dd>{payments[0] ? isoToDDMMYYYY(payments[0].paidAt.slice(0, 10)) : "لا توجد"}</dd></div></dl></div></div></section>
  </main></PageTransition></AppShell>;
}
