import { EmptyState } from "@/components/EmptyState";
import { PageTransition } from "@/components/PageTransition";
import { Reveal } from "@/components/Reveal";
import { BezelCard } from "@/components/BezelCard";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MetricCard } from "@/components/MetricCard";
import { StatTabs } from "@/components/StatTabs";
import { ActionButton } from "@/components/ActionButton";
import { DatePickerField } from "@/components/DatePickerField";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  db, useDB, fmt, supplierBalance, findStockByBarcode,
  type Supplier, type Purchase, type PurchasePaymentType, type SupplierPayment,
} from "@/lib/store";
import {
  Plus, Search, Truck, Eye, EyeOff, Pencil, Trash2, Wallet, Banknote,
  History, Phone, Receipt, X, ShoppingCart, ScanLine, Info, CreditCard,
  CalendarDays, MoreHorizontal, Download, Copy, Printer, CheckCircle2, Clock3, CircleDollarSign,
  Mail, MapPin, Tag, Building2, FileText, ChevronDown, ChevronUp, ShieldCheck, ArchiveRestore,
} from "lucide-react";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePrivacy } from "@/lib/privacy";
import { useNavigate } from "@tanstack/react-router";

export default function Page() {
  return (
    <AppShell>
        <PageTransition>
          <SuppliersPage />
        </PageTransition>
      </AppShell>
  );
}

type Tab = "all" | "owing" | "settled" | "purchases" | "archived";
type PurchaseStatus = "paid" | "credit" | "partial" | "cancelled";

function SuppliersPage() {
  const data = useDB();
  const navigate = useNavigate();
  const { privacy, toggle } = usePrivacy();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [permanentDeleteSupplier, setPermanentDeleteSupplier] = useState<Supplier | null>(null);
  const [permanentDeleteSupplierPin, setPermanentDeleteSupplierPin] = useState("");
  const [permanentDeleteSupplierBusy, setPermanentDeleteSupplierBusy] = useState(false);
  const [profileFor, setProfileFor] = useState<Supplier | null>(null);
  const [openSupplier, setOpenSupplier] = useState(false);

  const enriched = useMemo(
    () => data.suppliers.map((s) => ({
      s,
      balance: supplierBalance(data.purchases, data.supplierPayments, s.id, s.openingBalance),
    })),
    [data.suppliers, data.purchases, data.supplierPayments],
  );

  const totals = useMemo(() => {
    const activeEnriched = enriched.filter(({ s }) => !s.archived);
    const totalDebt = activeEnriched.reduce((sum, x) => sum + Math.max(0, x.balance), 0);
    const activePurchases = data.purchases.filter((p) => !p.deleted && !p.archived);
    const totalPurchases = activePurchases.reduce((sum, p) => sum + p.total, 0);
    const cashPurchases = activePurchases.filter((p) => p.paymentType === "cash").reduce((sum, p) => sum + p.total, 0);
    const activePurchaseIds = new Set(activePurchases.map((p) => p.id));
    const supplierPayments = data.supplierPayments.filter((p) => !p.voided && (!p.purchaseId || activePurchaseIds.has(p.purchaseId))).reduce((sum, p) => sum + p.amount, 0);
    const totalPaid = cashPurchases + supplierPayments;
    const creditPurchases = activePurchases.filter((p) => p.paymentType === "credit").reduce((sum, p) => sum + p.total, 0);
    const owing = activeEnriched.filter((x) => x.balance > 0).length;
    return { totalDebt, owing, totalPurchases, totalPaid, creditPurchases, cashPurchases };
  }, [enriched, data.purchases, data.supplierPayments]);

  const list = useMemo(() => {
    return enriched
      .filter(({ s, balance }) => {
        if (tab === "archived") return Boolean(s.archived);
        if (s.archived) return false;
        if (tab === "owing") return balance > 0;
        if (tab === "settled") return balance <= 0;
        return true;
      })
      .filter(({ s }) => (q ? s.name.includes(q) || s.contact.includes(q) : true))
      .sort((a, b) => b.balance - a.balance);
  }, [enriched, q, tab]);

  return (
    <>
      <PageHeader
        title="الموردين والمشتريات"
        subtitle="إدارة الموردين، فواتير الشراء، ومديونية المحل."
        icon={<Truck className="w-7 h-7" />}
        action={
          <div className="flex items-center gap-2">
            <ActionButton
              tone={privacy ? "primary" : "surface"}
              onClick={toggle}
              title="إخفاء الأرقام"
              icon={privacy ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            >
            </ActionButton>
            <NewPurchaseDialog
              trigger={<ActionButton tone="surface" icon={<ShoppingCart className="h-4 w-4" />}>فاتورة شراء</ActionButton>}
            />
            <ActionButton onClick={() => { setEditing(null); setOpenSupplier(true); }} icon={<Plus className="h-4 w-4" />}>
              إضافة مورد
            </ActionButton>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid auto-rows-fr grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6 mb-14">
        <MetricCard
          className="h-full"
          icon={Receipt}
          label="إجمالي المشتريات"
          value={totals.totalPurchases}
          format={(n) => `${fmt(n)} ج.م`}
          masked={privacy}
          tone="info"
          sub={`${data.purchases.length} فاتورة مسجلة`}
        />
        <MetricCard
          className="h-full"
          icon={CircleDollarSign}
          label="إجمالي المدفوع"
          value={totals.totalPaid}
          format={(n) => `${fmt(n)} ج.م`}
          masked={privacy}
          tone="positive"
          sub="نقدي + دفعات الموردين"
        />
        <MetricCard
          className="h-full"
          icon={Clock3}
          label="مشتريات آجلة"
          value={totals.creditPurchases}
          format={(n) => `${fmt(n)} ج.م`}
          masked={privacy}
          tone="warning"
          sub={`${totals.owing} مورد عليه مديونية`}
        />
        <MetricCard
          className="h-full"
          icon={Banknote}
          label="مشتريات نقدية"
          value={totals.cashPurchases}
          format={(n) => `${fmt(n)} ج.م`}
          masked={privacy}
          tone="danger"
          sub="مصروف فعلي من الخزينة"
        />
        <MetricCard
          className="h-full"
          icon={Truck}
          label="عدد الفواتير"
          value={data.purchases.length}
          format={(n) => String(Math.round(n))}
          tone="neutral"
          isMoney={false}
          sub={`${data.suppliers.length} مورد مسجل`}
        />
        <MetricCard
          className="h-full"
          icon={Wallet}
          label="المتبقي للموردين"
          value={totals.totalDebt}
          format={(n) => `${fmt(n)} ج.م`}
          masked={privacy}
          tone="danger"
          sub="مديونية مستحقة"
        />
      </div>

      <div className="sticky-search-bar">
        <StatTabs
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          className="mb-4"
          options={[
            { value: "all", label: "الكل", count: enriched.filter((x) => !x.s.archived).length },
            { value: "owing", label: "عليهم مديونية", count: enriched.filter((x) => !x.s.archived && x.balance > 0).length },
            { value: "settled", label: "مسدد", count: enriched.filter((x) => !x.s.archived && x.balance <= 0).length },
            { value: "purchases", label: "كل المشتريات", count: data.purchases.length },
            { value: "archived", label: "المؤرشفون", count: enriched.filter((x) => x.s.archived).length },
          ]}
        />

      {tab !== "purchases" && (
        <div className="mb-5">
          <div className="relative">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم المورد أو رقم الهاتف..." className="pr-10" />
          </div>
        </div>
      )}
    </div>

      {tab === "purchases" ? (
        <PurchasesTable privacy={privacy} />
      ) : (
      <Reveal delay={140}>
        <div className="flex flex-col gap-3">
          {list.length === 0 ? (
            <BezelCard variant="flat" className="px-6 py-10">
              <EmptyState
                icon={Truck}
                title="لا يوجد موردين."
                hint="أضف مورد وابدأ تسجيل فواتير الشراء ومتابعة المستحق عليه."
              />
            </BezelCard>
          ) : (
            list.map(({ s, balance }, idx) => (
              <BezelCard
                variant="flat"
                className="group animate-[fade-in_0.5s_cubic-bezier(0.32,0.72,0,1)]"
                style={{ animationDelay: `${Math.min(idx, 12) * 45}ms` }}
                innerClassName="grid grid-cols-1 items-center gap-5 p-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] md:gap-6"
              >
                  {/* الهوية */}
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="text-display grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-foreground/[0.06] text-muted-foreground ring-1 ring-border">
                      <Truck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-bold">
                        {s.name}
                        {s.archived && <Badge variant="outline" className="text-xs text-muted-foreground">مؤرشف</Badge>}
                      </div>
                      <div className="text-numeric text-xs text-muted-foreground mt-0.5" dir="ltr">{s.contact || "لا يوجد رقم"}</div>
                    </div>
                  </div>

                  {/* المديونية */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-4">
                      <div className="flex flex-col">
                        <div className="text-xs text-muted-foreground mb-0.5">المديونية</div>
                        <div className={cn("text-numeric text-xl font-extrabold", balance > 0 ? "text-danger" : "text-success", blurCls)}>
                          {fmt(Math.abs(balance))} <span className="text-xs font-bold text-muted-foreground">ج.م</span>
                        </div>
                      </div>
                      <div className="flex flex-col">
                        <div className="text-xs text-muted-foreground mb-0.5">الحالة</div>
                        <div className="mt-0.5">
                          {balance > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-xl text-xs font-bold border border-border/30 bg-foreground/[0.06] text-muted-foreground">عليه مديونية</span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-xl text-xs font-bold border border-border/30 bg-foreground/[0.06] text-muted-foreground">مسدد</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {s.notes && <div className="mt-2 text-xs text-muted-foreground truncate max-w-[300px]">{s.notes}</div>}
                  </div>

                  {/* الإجراءات */}
                  <div className="flex items-center justify-end gap-1.5 md:opacity-70 md:transition-opacity md:group-hover:opacity-100">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="icon" variant="ghost" className="action-btn rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10" onClick={() => setProfileFor(s)}>
                            <History className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>السجل</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    {s.archived && <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="icon" variant="ghost" className="action-btn rounded-full text-success hover:bg-success/10" onClick={async () => {
                            try { await db.restoreSupplier(s.id); toast.success("تمت استعادة المورد"); }
                            catch (e: any) { toast.error(e.message || "تعذر استعادة المورد"); }
                          }}>
                            <ArchiveRestore className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>استعادة المورد</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>}
                    {s.archived && <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="icon" variant="ghost" className="action-btn rounded-full text-danger hover:bg-danger/10" onClick={() => { setPermanentDeleteSupplierPin(""); setPermanentDeleteSupplier(s); }}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>حذف نهائي</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>}
                    {!s.archived && <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="inline-block">
                            <PaymentDialog supplier={s} balance={balance} />
                          </div>
                        </TooltipTrigger>
                        <TooltipContent>إضافة دفعة</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>}
                    {!s.archived && <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="icon" variant="ghost" className="action-btn rounded-full text-muted-foreground hover:text-warning hover:bg-warning/10" onClick={() => { setEditing(s); setOpenSupplier(true); }}>
                            <Pencil className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>تعديل</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>}
                    {!s.archived && <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="icon" variant="ghost" className="action-btn danger rounded-full text-danger hover:bg-danger/10" onClick={() => setDeleteId(s.id)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>حذف</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>}
                  </div>
              </BezelCard>
            ))
          )}
        </div>
      </Reveal>
      )}

      <SupplierFormDialog
        open={openSupplier}
        onOpenChange={(v) => { setOpenSupplier(v); if (!v) setEditing(null); }}
        editing={editing}
        onSaved={() => navigate({ to: "/suppliers" })}
      />

      <SupplierProfileDialog
        supplier={profileFor}
        onClose={() => setProfileFor(null)}
        privacy={privacy}
      />

      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right">حذف المورد؟</AlertDialogTitle>
            <AlertDialogDescription className="text-right">
              إذا كان المورد مرتبطًا بفواتير أو دفعات، سيتم أرشفته بدل حذفه للحفاظ على الفواتير والسجل المالي. المورد المؤرشف يختفي من القائمة العادية ويمكن استعادته من تبويب «المؤرشفون».
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleteId) return;
                try {
                  const result = await db.removeSupplier(deleteId);
                  toast.success(result?.archived ? "تمت أرشفة المورد للحفاظ على الفواتير" : "تم حذف المورد");
                }
                catch (e: any) { toast.error(e.message || "خطأ"); }
                setDeleteId(null);
              }}
              className="bg-danger text-danger-foreground hover:bg-danger/90"
            >متابعة</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!permanentDeleteSupplier} onOpenChange={(open) => { if (!open && !permanentDeleteSupplierBusy) { setPermanentDeleteSupplier(null); setPermanentDeleteSupplierPin(""); } }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right text-danger">حذف المورد نهائيًا؟</AlertDialogTitle>
            <AlertDialogDescription className="text-right">سيتم حذف المورد «{permanentDeleteSupplier?.name ?? ""}» نهائيًا. لا يمكن الحذف إذا كان مرتبطًا بفواتير شراء أو دفعات أو أي سجل مالي.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2 text-right">
            <Label htmlFor="permanent-supplier-delete-pin">الرقم السري للتأكيد</Label>
            <Input id="permanent-supplier-delete-pin" type="password" inputMode="numeric" autoComplete="off" value={permanentDeleteSupplierPin} onChange={(event) => setPermanentDeleteSupplierPin(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="أدخل الرقم السري" className="text-right tracking-[0.35em]" disabled={permanentDeleteSupplierBusy} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={permanentDeleteSupplierBusy}>إلغاء</AlertDialogCancel>
            <AlertDialogAction disabled={permanentDeleteSupplierBusy || permanentDeleteSupplierPin.length !== 6} className="bg-danger text-danger-foreground hover:bg-danger/90" onClick={async (event) => {
              event.preventDefault();
              if (!permanentDeleteSupplier) return;
              if (permanentDeleteSupplierPin !== "101099") { toast.error("الرقم السري غير صحيح"); return; }
              setPermanentDeleteSupplierBusy(true);
              try { await db.deleteArchivedSupplierWithPin(permanentDeleteSupplier.id, permanentDeleteSupplierPin); toast.success("تم حذف المورد نهائيًا"); setPermanentDeleteSupplier(null); setPermanentDeleteSupplierPin(""); }
              catch (e: any) { toast.error(e.message || "تعذر الحذف النهائي؛ قد يكون المورد مرتبطًا بفواتير أو دفعات"); }
              finally { setPermanentDeleteSupplierBusy(false); }
            }}>{permanentDeleteSupplierBusy ? "جاري الحذف…" : "حذف نهائي"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function SupplierFormSection({
  title, icon: Icon, open, onToggle, children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border/40 bg-foreground/[0.025]">
      <button type="button" onClick={onToggle} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-right transition-[background-color,color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-primary/[0.04]">
        <span className="flex items-center gap-2 font-bold"><Icon className="h-4 w-4 text-primary" />{title}</span>
        {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>
      {open && <div className="border-t border-border/30 p-4">{children}</div>}
    </section>
  );
}

function SupplierFormDialog({
  open, onOpenChange, editing, onSaved,
}: { open: boolean; onOpenChange: (v: boolean) => void; editing: Supplier | null; onSaved?: () => void }) {
  const data = useDB();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [category, setCategory] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [commercialRegister, setCommercialRegister] = useState("");
  const [preferredContactMethod, setPreferredContactMethod] = useState<Supplier["preferredContactMethod"]>("phone");
  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState<Supplier["preferredPaymentMethod"]>("cash");
  const [paymentTermDays, setPaymentTermDays] = useState("0");
  const [creditLimit, setCreditLimit] = useState("0");
  const [status, setStatus] = useState<"active" | "paused">("active");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [opening, setOpening] = useState("");
  const [joinDate, setJoinDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [sections, setSections] = useState({ basic: true, contact: false, finance: false, extra: false });
  const supplierCategories = ["محلي", "مستورد", "جملة", "مصنع", "وكيل"];
  const supplierTags = ["أساسي", "VIP", "مفضل", "محلي", "مستورد", "يحتاج متابعة"];

  const supplierCode = useMemo(() => {
    if (editing) {
      return String(editing.code ?? ((data.suppliers ?? []).findIndex((s) => s.id === editing.id) + 1));
    }
    const maxCode = Math.max(0, ...(data.suppliers ?? []).map((supplier) => supplier.code ?? 0));
    return String(maxCode + 1);
  }, [data.suppliers, editing]);

  // Reset on open
  useMemoOnOpen(open, () => {
    setName(editing?.name ?? "");
    setContact(editing?.contact ?? "");
    setEmail(editing?.email ?? "");
    setAddress(editing?.address ?? "");
    setCategory(editing?.category ?? "");
    setTagsText((editing?.tags ?? []).join(", "));
    setTaxNumber(editing?.taxNumber ?? "");
    setCommercialRegister(editing?.commercialRegister ?? "");
    setPreferredContactMethod(editing?.preferredContactMethod ?? "phone");
    setPreferredPaymentMethod(editing?.preferredPaymentMethod ?? "cash");
    setPaymentTermDays(String(editing?.paymentTermDays ?? 0));
    setCreditLimit(String(editing?.creditLimit ?? 0));
    setStatus(editing?.status ?? "active");
    setAttachmentUrl(editing?.attachmentUrl ?? "");
    setNotes(editing?.notes ?? "");
    setOpening(String(editing?.openingBalance ?? 0));
    setJoinDate((editing?.joinedAt ?? editing?.createdAt ?? new Date().toISOString()).slice(0, 10));
    setSubmitted(false);
    setSections({ basic: true, contact: false, finance: false, extra: false });
  });

  const submit = async (keepOpen = false) => {
    setSubmitted(true);
    if (!name.trim()) { toast.error("اكتب اسم المورد"); return; }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) { toast.error("اكتب بريدًا إلكترونيًا صحيحًا"); return; }
    if (Number(paymentTermDays) < 0 || Number(creditLimit) < 0 || Number(opening) < 0) { toast.error("القيم المالية لا يمكن أن تكون سالبة"); return; }
    setBusy(true);
    try {
      const payload = {
        code: Number(supplierCode), name: name.trim(), contact: contact.trim(), email: email.trim() || null, address: address.trim() || null,
        category: category.trim() || null, tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 8),
        taxNumber: taxNumber.trim() || null, commercialRegister: commercialRegister.trim() || null,
        preferredContactMethod: preferredContactMethod || null, preferredPaymentMethod: preferredPaymentMethod || null,
        paymentTermDays: Number(paymentTermDays) || 0, creditLimit: Number(creditLimit) || 0, status,
        joinedAt: joinDate || null, attachmentUrl: attachmentUrl.trim() || null,
        notes: notes.trim() || null, openingBalance: Number(opening) || 0,
      };
      if (editing) {
        await db.updateSupplier(editing.id, payload);
        toast.success("تم تحديث المورد");
      } else {
        await db.addSupplier(payload);
        toast.success("تمت إضافة المورد");
      }
      if (keepOpen && !editing) {
        setName(""); setContact(""); setEmail(""); setAddress(""); setCategory(""); setTagsText("");
        setTaxNumber(""); setCommercialRegister(""); setPreferredContactMethod("phone"); setPreferredPaymentMethod("cash");
        setPaymentTermDays("0"); setCreditLimit("0"); setStatus("active"); setAttachmentUrl(""); setNotes(""); setOpening("0");
        setJoinDate(new Date().toISOString().slice(0, 10)); setSubmitted(false); setSections({ basic: true, contact: false, finance: false, extra: false });
      } else {
        onOpenChange(false);
        onSaved?.();
      }
    } catch (e: any) { toast.error(e.message || "خطأ"); }
    finally { setBusy(false); }
  };

  const firstOfMonth = () => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
  };

  const toggleSection = (key: keyof typeof sections) => setSections((current) => ({ ...current, [key]: !current[key] }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir="rtl"
        className="max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-xl overflow-y-auto overscroll-contain p-4 sm:max-h-[calc(100dvh-2rem)] sm:p-7"
      >
        <DialogHeader>
          <DialogTitle className="text-right">{editing ? "تعديل المورد" : "إضافة مورد جديد"}</DialogTitle>
          <DialogDescription className="text-right">بيانات المورد ومديونيته الافتتاحية.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-right">
          <SupplierFormSection title="البيانات الأساسية" icon={Building2} open={sections.basic} onToggle={() => toggleSection("basic")}>
            <div className="space-y-3">
              <div><div className="mb-1 flex items-center justify-between"><Label>كود المورد</Label><span className="rounded-full bg-info/10 px-2 py-0.5 text-[10px] font-bold text-info">تلقائي</span></div><Input value={supplierCode} readOnly dir="ltr" className="font-mono tracking-wider text-muted-foreground" /></div>
              <div><Label>الاسم <span className="text-danger">*</span></Label><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="مثال: شركة النور" aria-required="true" aria-invalid={submitted && !name.trim()} />{submitted && !name.trim() && <p className="mt-1 text-xs font-medium text-danger">اسم المورد مطلوب</p>}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><Label>تصنيف المورد</Label><Select value={category || "none"} onValueChange={(value) => setCategory(value === "none" ? "" : value)}><SelectTrigger><SelectValue placeholder="اختر التصنيف" /></SelectTrigger><SelectContent><SelectItem value="none">بدون تصنيف</SelectItem>{supplierCategories.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
                <div><Label>وسوم المورد</Label><div className="flex min-h-10 flex-wrap gap-2 rounded-xl border border-border/60 bg-background/70 p-2">{supplierTags.map((tag) => { const selected = tagsText.split(",").map((item) => item.trim()).filter(Boolean).includes(tag); return <button key={tag} type="button" onClick={() => { const current = tagsText.split(",").map((item) => item.trim()).filter(Boolean); const next = selected ? current.filter((item) => item !== tag) : [...current, tag]; setTagsText(next.join(", ")); }} className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold transition-[background-color,color,transform] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98]", selected ? "bg-primary/15 text-primary ring-1 ring-primary/30" : "bg-foreground/[0.05] text-muted-foreground hover:bg-primary/10 hover:text-primary")}><Tag className="ml-1 inline h-3 w-3" />{tag}</button>; })}</div><div className="mt-1 text-[11px] text-muted-foreground">يمكن اختيار أكثر من وسم</div></div>
              </div>
              <div><Label>حالة المورد</Label><Select value={status} onValueChange={(v) => setStatus(v as "active" | "paused")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active"><span className="text-success">● نشط</span></SelectItem><SelectItem value="paused"><span className="text-muted-foreground">● متوقف</span></SelectItem></SelectContent></Select></div>
            </div>
          </SupplierFormSection>
          <SupplierFormSection title="بيانات التواصل" icon={Mail} open={sections.contact} onToggle={() => toggleSection("contact")}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div><Label>رقم الهاتف</Label><Input value={contact} onChange={(e) => setContact(e.target.value)} dir="ltr" maxLength={30} placeholder="01xxxxxxxxx" /></div>
              <div><Label>البريد الإلكتروني</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" dir="ltr" placeholder="supplier@example.com" aria-invalid={submitted && !!email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())} />{submitted && email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim()) && <p className="mt-1 text-xs font-medium text-danger">البريد الإلكتروني غير صحيح</p>}</div>
              <div className="sm:col-span-2"><Label>العنوان</Label><div className="relative"><MapPin className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={address} onChange={(e) => setAddress(e.target.value)} className="pr-10" placeholder="المحافظة، المنطقة، العنوان" /></div></div>
              <div><Label>وسيلة التواصل المفضلة</Label><Select value={preferredContactMethod ?? "phone"} onValueChange={(v) => setPreferredContactMethod(v as Supplier["preferredContactMethod"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="phone">هاتف</SelectItem><SelectItem value="whatsapp">واتساب</SelectItem><SelectItem value="email">بريد إلكتروني</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent></Select></div>
              <div><Label>الرقم الضريبي</Label><Input value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} dir="ltr" placeholder="اختياري" /></div>
              <div className="sm:col-span-2"><Label>السجل التجاري</Label><Input value={commercialRegister} onChange={(e) => setCommercialRegister(e.target.value)} dir="ltr" placeholder="اختياري" /></div>
            </div>
          </SupplierFormSection>
          <SupplierFormSection title="الإعدادات المالية" icon={ShieldCheck} open={sections.finance} onToggle={() => toggleSection("finance")}>
            <div className="space-y-3">
              <div><Label>تاريخ انضمام المورد</Label><DatePickerField value={joinDate} onChange={setJoinDate} /><div className="mt-2 flex justify-end gap-2"><Button type="button" variant="outline" size="sm" className="h-9 px-3 text-xs" onClick={() => setJoinDate(firstOfMonth())}>أول الشهر</Button><Button type="button" variant="outline" size="sm" className="h-9 px-3 text-xs" onClick={() => setJoinDate(new Date().toISOString().slice(0, 10))}>النهارده</Button></div></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><Label>وسيلة الدفع المفضلة</Label><Select value={preferredPaymentMethod ?? "cash"} onValueChange={(v) => setPreferredPaymentMethod(v as Supplier["preferredPaymentMethod"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="cash">نقدي</SelectItem><SelectItem value="bank">تحويل بنكي</SelectItem><SelectItem value="transfer">تحويل آخر</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent></Select></div><div><Label>مدة السداد (يوم)</Label><Input type="number" min="0" value={paymentTermDays} onChange={(e) => setPaymentTermDays(e.target.value)} /></div><div><Label>الحد الائتماني (ج.م)</Label><Input type="number" min="0" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} /></div><div><Label>مديونية افتتاحية (ج.م)</Label><Input type="number" min="0" value={opening} onChange={(e) => setOpening(e.target.value)} /></div></div>
              <div className="text-xs text-muted-foreground">سيظهر تنبيه عند الاقتراب من الحد الائتماني أو موعد السداد.</div>
            </div>
          </SupplierFormSection>
          <SupplierFormSection title="الملاحظات والمرفقات" icon={FileText} open={sections.extra} onToggle={() => toggleSection("extra")}>
            <div className="space-y-3"><div><Label>رابط صورة أو ملف المورد</Label><Input value={attachmentUrl} onChange={(e) => setAttachmentUrl(e.target.value)} type="url" dir="ltr" placeholder="https://..." /></div><div><Label>ملاحظات</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={500} placeholder="أضف أي تفاصيل مهمة..." /></div></div>
          </SupplierFormSection>
        </div>
        <DialogFooter className="sticky bottom-0 -mx-4 -mb-4 border-t border-border/40 bg-card/95 px-4 pb-1 pt-3 sm:-mx-7 sm:-mb-7 sm:px-7 sm:pb-1">
          <Button onClick={submit} disabled={busy || !name.trim()} className="w-full">{editing ? "حفظ التعديلات" : "حفظ المورد"}</Button>
          {!editing && <Button type="button" variant="outline" disabled={busy || !name.trim()} onClick={() => { void submit(true); }} className="w-full sm:w-auto">حفظ وإضافة مورد آخر</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


// Tiny helper: run effect when dialog transitions to open.
function useMemoOnOpen(open: boolean, fn: () => void) {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useMemo(() => { if (open) fn(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
}

type ItemRow = { id: string; name: string; unitCost: string; quantity: string; barcode?: string };

export function NewPurchaseDialog({
  trigger, defaultOpen, editing, open: openProp, onOpenChange,
}: {
  trigger?: React.ReactNode;
  defaultOpen?: boolean;
  /** When set, the dialog edits this purchase instead of creating a new one. */
  editing?: Purchase | null;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const data = useDB();
  const { privacy } = usePrivacy();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const [uncontrolledOpen, setUncontrolledOpen] = useState(!!defaultOpen);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = (v: boolean) => { onOpenChange ? onOpenChange(v) : setUncontrolledOpen(v); };
  const isEdit = !!editing;
  const [supplierId, setSupplierId] = useState("");
  const [paymentType, setPaymentType] = useState<PurchasePaymentType>("credit");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ItemRow[]>([
    { id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1" },
  ]);
  const [busy, setBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  // Prefill when opening in edit mode.
  useEffect(() => {
    if (!editing || !open) return;
    setSupplierId(editing.supplierId);
    setPaymentType(editing.paymentType);
    setDate(editing.purchaseDate);
    setNotes(editing.notes ?? "");
    const rows = data.purchaseItems
      .filter((i) => i.purchaseId === editing.id)
      .map((i) => ({
        id: crypto.randomUUID(), name: i.name,
        unitCost: String(i.unitCost), quantity: String(i.quantity),
      }));
    setItems(rows.length ? rows : [{ id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1" }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, open]);


  const handleScan = (code: string) => {
    setScanOpen(false);
    const found = findStockByBarcode(data.stockItems, code);
    setItems((prev) => {
      // If row with same barcode/stock name exists, bump qty
      const idx = prev.findIndex((r) => (found && r.name === found.name) || r.barcode === code);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: String((Number(next[idx].quantity) || 0) + 1) };
        return next;
      }
      const newRow: ItemRow = found
        ? { id: crypto.randomUUID(), name: found.name, unitCost: String(found.lastUnitCost || 0), quantity: "1", barcode: code }
        : { id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1", barcode: code };
      // Replace first empty row if exists
      const empty = prev.findIndex((r) => !r.name && !r.unitCost && !r.barcode);
      if (empty >= 0) {
        const next = [...prev];
        next[empty] = { ...newRow, id: prev[empty].id };
        return next;
      }
      return [...prev, newRow];
    });
    if (found) toast.success(`تمت زيادة كمية: ${found.name}`);
    else toast.info(`صنف جديد بالكود: ${code} — أكمل بياناته`);
  };

  // Suggestions: union of past purchase items + sales invoice items
  const suggestions = useMemo(() => {
    const set = new Map<string, number>();
    for (const pi of data.purchaseItems) {
      const k = pi.name.trim();
      if (k) set.set(k, pi.unitCost);
    }
    for (const ii of data.invoiceItems) {
      const k = ii.name.trim();
      if (k && !set.has(k)) set.set(k, ii.cost);
    }
    return Array.from(set.entries()).map(([name, cost]) => ({ name, cost }));
  }, [data.purchaseItems, data.invoiceItems]);

  const total = items.reduce((s, it) => s + (Number(it.unitCost) || 0) * (Number(it.quantity) || 0), 0);

  const addItem = () => setItems((p) => [...p, { id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1" }]);
  const removeItem = (id: string) => setItems((p) => p.length > 1 ? p.filter((x) => x.id !== id) : p);
  const updateItem = (id: string, patch: Partial<ItemRow>) =>
    setItems((p) => p.map((x) => x.id === id ? { ...x, ...patch } : x));

  const reset = () => {
    setSupplierId(""); setPaymentType("credit"); setDate(new Date().toISOString().slice(0, 10));
    setNotes(""); setItems([{ id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1" }]);
  };

  const submit = async () => {
    if (!supplierId) { toast.error("اختر المورد"); return; }
    const valid = items.filter((it) => it.name.trim() && Number(it.unitCost) > 0 && Number(it.quantity) > 0);
    if (valid.length === 0) { toast.error("أضف صنف واحد على الأقل"); return; }
    setBusy(true);
    try {
      const validItems = valid.map((it) => ({
        name: it.name.trim(),
        unitCost: Number(it.unitCost),
        quantity: Number(it.quantity),
        barcode: it.barcode?.trim() || null,
      }));
      const plainItems = validItems.map(({ barcode: _b, ...rest }) => rest);
      if (isEdit && editing) {
        await db.updatePurchase(editing.id, {
          supplierId, total, paymentType, purchaseDate: date,
          notes: notes.trim() || null, items: plainItems,
        });
        toast.success("تم تعديل فاتورة الشراء");
        setOpen(false);
        reset();
      } else {
        await db.addPurchase({
          supplierId, total, paymentType, purchaseDate: date,
          notes: notes.trim() || null,
          items: plainItems,
        });
        toast.success(paymentType === "cash"
          ? "تم تسجيل الفاتورة وخصم المبلغ من الخزينة"
          : "تم تسجيل الفاتورة وإضافتها لمديونية المورد");
        setOpen(false);
        reset();
      }
    } catch (e: any) { toast.error(e.message || "خطأ"); }
    finally { setBusy(false); }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-right">{isEdit ? "تعديل فاتورة الشراء" : "فاتورة شراء جديدة"}</DialogTitle>
          <DialogDescription className="text-right">
            {isEdit ? "التعديل بيغيّر بيانات الفاتورة والأصناف ويحدّث المخزون تلقائيًا." : "تسجيل عملية شراء من مورد وتحديث المخزون تلقائيًا."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-right">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>المورد</Label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger><SelectValue placeholder="اختر..." /></SelectTrigger>
                <SelectContent>
                  {data.suppliers.length === 0 && (
                    <div className="px-3 py-2 text-xs text-muted-foreground">أضف مورد أولاً</div>
                  )}
                  {data.suppliers.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>تاريخ الفاتورة</Label>
              <DatePickerField value={date} onChange={setDate} />
            </div>
          </div>

          {/* Payment type toggle */}
          <div>
            <Label>طريقة الدفع</Label>
            <div className="grid grid-cols-2 gap-2 mt-1.5">
              <button
                type="button"
                onClick={() => setPaymentType("cash")}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-sm font-bold transition-[transform,background-color,color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
                  paymentType === "cash"
                    ? "border-danger/40 bg-danger/10 text-danger"
                    : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
                )}
              >
                <Banknote className="w-4 h-4" /> نقدي (خصم من الخزينة)
              </button>
              <button
                type="button"
                onClick={() => setPaymentType("credit")}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-sm font-bold transition-[transform,background-color,color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
                  paymentType === "credit"
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
                )}
              >
                <Wallet className="w-4 h-4" /> آجل (يضاف للمديونية)
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={addItem} className="gap-1.5 rounded-full border border-border/30 bg-foreground/[0.06] px-4 py-2 text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground">
                  <Plus className="w-4 h-4" /> إضافة صنف
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setScanOpen(true)} className="gap-1.5 rounded-full border border-border/30 bg-foreground/[0.06] px-4 py-2 text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground">
                  <ScanLine className="w-4 w-4" /> مسح باركود
                </Button>
              </div>
              <Label className="text-base font-bold">الأصناف ({items.length})</Label>
            </div>
            <AnimatePresence initial={false}>
              {items.map((p, idx) => (
                <motion.div
                  key={p.id}
                  initial={{ opacity: 0, scale: 0.98, y: -8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98, y: -8 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                  style={{ overflow: "hidden" }}
                  className="origin-top"
                >
                  <div className="rounded-2xl border border-foreground/10 bg-card/50/[0.03] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(p.id)} disabled={items.length === 1} className="h-10 w-10 text-muted-foreground hover:text-danger hover:bg-danger/10" title="حذف">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                      <span className="text-xs text-muted-foreground font-bold">صنف #{idx + 1}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <div className="sm:col-span-2">
                        <Label className="text-xs">اسم الصنف</Label>
                        <Input
                          list="purchase-item-suggestions"
                          value={p.name}
                          onChange={(e) => {
                            const v = e.target.value;
                            const match = suggestions.find((s) => s.name === v);
                            updateItem(p.id, match
                              ? { name: v, unitCost: String(match.cost) }
                              : { name: v });
                          }}
                          maxLength={100}
                          placeholder="ابحث أو أضف صنف..."
                        />
                      </div>
                      <div>
                        <Label className="text-xs">سعر الوحدة</Label>
                        <Input type="number" value={p.unitCost} onChange={(e) => updateItem(p.id, { unitCost: e.target.value })} className={blurCls} />
                      </div>
                      <div>
                        <Label className="text-xs">الكمية</Label>
                        <Input type="number" value={p.quantity} onChange={(e) => updateItem(p.id, { quantity: e.target.value })} />
                      </div>
                    </div>
                    {p.barcode && (
                      <div className="text-xs text-muted-foreground font-mono inline-flex items-center gap-1">
                        <ScanLine className="w-3 h-3" /> {p.barcode}
                      </div>
                    )}
                    <div className={cn("text-xs text-muted-foreground text-left", blurCls)}>
                      الإجمالي: <span className="font-bold text-foreground">{fmt((Number(p.unitCost) || 0) * (Number(p.quantity) || 0))} ج.م</span>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
            <datalist id="purchase-item-suggestions">
              {suggestions.map((s) => <option key={s.name} value={s.name} />)}
            </datalist>
          </div>

          <div><Label>ملاحظات</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} /></div>

          <div className={cn(
            "rounded-2xl border p-3 flex items-center justify-between text-sm",
            paymentType === "cash" ? "border-success/40 bg-success/5" : "border-warning/40 bg-warning/5",
          )}>
            <span className={cn("font-extrabold text-base", blurCls, paymentType === "cash" ? "text-success" : "text-warning")}>
              {fmt(total)} ج.م
            </span>
            <span className="text-muted-foreground">إجمالي الفاتورة:</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={busy} className="w-full">حفظ الفاتورة</Button>
        </DialogFooter>
        <BarcodeScanner
          open={scanOpen}
          onClose={() => setScanOpen(false)}
          onDetected={handleScan}
          title="مسح باركود — فاتورة شراء"
        />
      </DialogContent>
    </Dialog>

    </>
  );
}

function PaymentDialog({ supplier, balance, compact = true }: { supplier: Supplier; balance: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const submit = async () => {
    const n = Number(amount);
    if (!n || n <= 0) { toast.error("أدخل مبلغ صحيح"); return; }
    if (balance <= 0) { toast.error("لا توجد مديونية مستحقة على هذه الفاتورة"); return; }
    if (n > balance) { toast.error(`المبلغ لا يمكن أن يتجاوز ${fmt(balance)} ج.م`); return; }
    try {
      await db.recordSupplierPayment(supplier.id, n);
      toast.success("تم تسجيل الدفعة");
      setOpen(false);
      setAmount("");
    } catch (e: any) { toast.error(e.message || "خطأ"); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size={compact ? "icon" : "sm"} variant={compact ? "ghost" : "default"} className={cn(compact ? "h-10 w-10 text-muted-foreground hover:text-success hover:bg-success/10" : "h-10 gap-1.5 rounded-full bg-success px-3 text-success-foreground hover:bg-success/90")} title="تسجيل دفعة">
          <Wallet className="h-4 w-4" />{!compact && "تسجيل دفعة"}
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle className="text-right">دفعة للمورد {supplier.name}</DialogTitle>
          <DialogDescription className="text-right">المديونية الحالية: {fmt(Math.max(0, balance))} ج.م</DialogDescription>
        </DialogHeader>
        <div><Label>المبلغ المدفوع (ج.م)</Label><Input type="number" min="0.01" max={balance} value={amount} onChange={(e) => setAmount(e.target.value)} /><div className="mt-1 text-xs text-muted-foreground">المتبقي: {fmt(balance)} ج.م</div></div>
        <DialogFooter>
          <Button onClick={submit} className="w-full">تسجيل الدفعة</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SupplierProfileDialog({
  supplier, onClose, privacy,
}: { supplier: Supplier | null; onClose: () => void; privacy: boolean }) {
  const data = useDB();
  if (!supplier) return null;
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const purchases = data.purchases.filter((p) => p.supplierId === supplier.id);
  const payments = data.supplierPayments.filter((p) => p.supplierId === supplier.id);
  const items = data.purchaseItems;
  const balance = supplierBalance(data.purchases, data.supplierPayments, supplier.id, supplier.openingBalance);

  return (
    <Dialog open={!!supplier} onOpenChange={(v) => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-right flex items-center gap-2 justify-end">
            <span>{supplier.name}</span>
            <Truck className="w-5 h-5 text-primary" />
          </DialogTitle>
          <DialogDescription className="text-right flex items-center gap-2 justify-end">
            {supplier.contact && (<><span dir="ltr">{supplier.contact}</span><Phone className="w-3.5 h-3.5" /></>)}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div className="rounded-2xl border border-border/30 bg-foreground/[0.06] p-3">
            <div className="text-xs text-muted-foreground">المديونية الحالية</div>
            <div className={cn("text-xl font-extrabold text-primary mt-1", blurCls)}>{fmt(Math.max(0, balance))} ج.م</div>
          </div>
          <div className="rounded-2xl border border-border/30 bg-foreground/[0.06] p-3">
            <div className="text-xs text-muted-foreground">عدد فواتير الشراء</div>
            <div className="text-xl font-extrabold mt-1">{purchases.length}</div>
          </div>
          <div className="rounded-2xl border border-border/30 bg-foreground/[0.06] p-3">
            <div className="text-xs text-muted-foreground">إجمالي المدفوعات</div>
            <div className={cn("text-xl font-extrabold text-success mt-1", blurCls)}>
              {fmt(payments.reduce((s, p) => s + p.amount, 0))} ج.م
            </div>
          </div>
        </div>

<Tabs defaultValue="purchases">
          <TabsList className="grid grid-cols-2 w-full h-auto">
            <TabsTrigger value="purchases" className="gap-1.5 data-[state=active]:bg-foreground/[0.06] data-[state=active]:text-foreground"><Receipt className="w-4 h-4" /> فواتير الشراء</TabsTrigger>
            <TabsTrigger value="payments" className="gap-1.5 data-[state=active]:bg-foreground/[0.06] data-[state=active]:text-foreground"><Wallet className="w-4 w-4" /> المدفوعات</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="mt-4 space-y-3">
          {purchases.length === 0 && payments.length === 0 && (
            <div className="text-center py-8 text-muted-foreground text-sm">لا توجد سجلات بعد</div>
          )}

          {purchases.map((p) => {
            const its = items.filter((i) => i.purchaseId === p.id);
            return (
              <div key={p.id} className="rounded-2xl border border-border/30 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={cn("font-bold tabular-nums", blurCls)}>{fmt(p.total)} ج.م</span>
                    <Badge variant="outline" className={cn(
                      "text-xs",
                      p.paymentType === "cash"
                        ? "bg-foreground/[0.06] text-muted-foreground ring-border"
                        : "bg-foreground/[0.06] text-muted-foreground ring-border",
                    )}>
                      {p.paymentType === "cash" ? "نقدي" : "آجل"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground" dir="ltr">{p.purchaseDate}</div>
                </div>
                {its.length > 0 && (
                  <div className="mt-2 text-xs text-muted-foreground space-y-1">
                    {its.map((it) => (
                      <div key={it.id} className="flex items-center justify-between border-t border-[var(--hairline)] pt-1">
                        <span className={blurCls}>{fmt(it.unitCost)} × {it.quantity}</span>
                        <span className="font-medium text-foreground">{it.name}</span>
                      </div>
                    ))}
                  </div>
                )}
                {p.notes && <div className="text-xs text-muted-foreground mt-1.5">{p.notes}</div>}
              </div>
            );
          })}

          {payments.map((p) => (
            <SupplierPaymentRow key={p.id} payment={p} blurCls={blurCls} />
          ))}

        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="w-full"><X className="w-4 h-4 ml-1" /> إغلاق</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PurchaseRow = Purchase & { paid: number; remaining: number; status: PurchaseStatus; itemCount: number };

function buildPurchaseRows(purchases: Purchase[], payments: SupplierPayment[], itemCounts: Map<string, number>): PurchaseRow[] {
  const paidBySupplier = new Map<string, number>();
  payments.filter((payment) => !payment.voided).forEach((payment) => paidBySupplier.set(payment.supplierId, (paidBySupplier.get(payment.supplierId) ?? 0) + payment.amount));
  const allocations = new Map<string, number>();
  const bySupplier = new Map<string, Purchase[]>();
  purchases.filter((p) => p.paymentType === "credit" && !p.deleted && !p.archived).forEach((p) => {
    const group = bySupplier.get(p.supplierId) ?? [];
    group.push(p);
    bySupplier.set(p.supplierId, group);
  });
  bySupplier.forEach((group, supplierId) => {
    let available = paidBySupplier.get(supplierId) ?? 0;
    [...group].sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate)).forEach((purchase) => {
      const paid = Math.min(purchase.total, Math.max(0, available));
      allocations.set(purchase.id, paid);
      available -= paid;
    });
  });
  return purchases.filter((p) => !p.deleted && !p.archived).map((p) => {
    const paid = p.paymentType === "cash" ? p.total : allocations.get(p.id) ?? 0;
    const remaining = Math.max(0, p.total - paid);
    const status: PurchaseStatus = p.paymentType === "cash" || remaining <= 0.005 ? "paid" : paid > 0 ? "partial" : "credit";
    return { ...p, paid, remaining, status, itemCount: itemCounts.get(p.id) ?? 0 };
  });
}

function purchaseStatusMeta(status: PurchaseStatus) {
  return status === "paid"
    ? { label: "مدفوعة", className: "bg-success/10 text-success border-success/30", icon: CheckCircle2 }
    : status === "partial"
      ? { label: "جزئية", className: "bg-warning/10 text-warning border-warning/30", icon: CircleDollarSign }
      : status === "cancelled"
        ? { label: "ملغاة", className: "bg-danger/10 text-danger border-danger/30", icon: X }
        : { label: "آجلة", className: "bg-warning/10 text-warning border-warning/30", icon: Clock3 };
}

function PurchasesTable({ privacy }: { privacy: boolean }) {
  const data = useDB();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const [detailFor, setDetailFor] = useState<PurchaseRow | null>(null);
  const [editFor, setEditFor] = useState<Purchase | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PurchaseStatus | "all">("all");
  const [datePreset, setDatePreset] = useState("all");
  const [supplierId, setSupplierId] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const itemCounts = useMemo(() => {
    const map = new Map<string, number>();
    data.purchaseItems.forEach((item) => map.set(item.purchaseId, (map.get(item.purchaseId) ?? 0) + 1));
    return map;
  }, [data.purchaseItems]);
  const rows = useMemo(() => buildPurchaseRows(data.purchases, data.supplierPayments, itemCounts), [data.purchases, data.supplierPayments, itemCounts]);
  const supplierName = (id: string) => data.suppliers.find((s) => s.id === id)?.name ?? "مورد غير معروف";

  const filteredRows = useMemo(() => {
    const now = new Date();
    const start = datePreset === "today" ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
      : datePreset === "week" ? new Date(now.getTime() - 6 * 86400000)
        : datePreset === "month" ? new Date(now.getFullYear(), now.getMonth(), 1) : null;
    const customStart = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const customEnd = toDate ? new Date(`${toDate}T23:59:59`) : null;
    return rows
      .filter((p) => status === "all" || p.status === status)
      .filter((p) => supplierId === "all" || p.supplierId === supplierId)
      .filter((p) => !start || new Date(`${p.purchaseDate}T00:00:00`) >= start)
      .filter((p) => !customStart || new Date(`${p.purchaseDate}T00:00:00`) >= customStart)
      .filter((p) => !customEnd || new Date(`${p.purchaseDate}T00:00:00`) <= customEnd)
      .filter((p) => !q || supplierName(p.supplierId).includes(q) || p.id.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  }, [rows, status, supplierId, datePreset, fromDate, toDate, q, data.suppliers]);

  const exportRows = () => {
    const csv = ["رقم الفاتورة,المورد,التاريخ,الإجمالي,المدفوع,المتبقي,الحالة,عدد الأصناف", ...filteredRows.map((p) =>
      [p.id, supplierName(p.supplierId), p.purchaseDate, p.total, p.paid, p.remaining, purchaseStatusMeta(p.status).label, p.itemCount].join(","),
    )].join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "فواتير-المشتريات.csv"; link.click(); URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث برقم الفاتورة أو اسم المورد..." className="h-11 pr-10" />
          </div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            <Select value={status} onValueChange={(v) => setStatus(v as PurchaseStatus | "all")}>
              <SelectTrigger className="h-11 min-w-[145px] shrink-0"><SelectValue placeholder="حالة الفاتورة" /></SelectTrigger>
              <SelectContent><SelectItem value="all">كل الحالات ({rows.length})</SelectItem><SelectItem value="paid">مدفوعة ({rows.filter((p) => p.status === "paid").length})</SelectItem><SelectItem value="credit">آجلة ({rows.filter((p) => p.status === "credit").length})</SelectItem><SelectItem value="partial">جزئية ({rows.filter((p) => p.status === "partial").length})</SelectItem><SelectItem value="cancelled">ملغاة (0)</SelectItem></SelectContent>
            </Select>
            <Select value={datePreset} onValueChange={setDatePreset}>
              <SelectTrigger className="h-11 min-w-[140px] shrink-0"><SelectValue placeholder="التاريخ" /></SelectTrigger>
              <SelectContent><SelectItem value="all">كل التواريخ</SelectItem><SelectItem value="today">اليوم</SelectItem><SelectItem value="week">هذا الأسبوع</SelectItem><SelectItem value="month">هذا الشهر</SelectItem><SelectItem value="custom">نطاق مخصص</SelectItem></SelectContent>
            </Select>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="h-11 min-w-[150px] shrink-0"><SelectValue placeholder="كل الموردين" /></SelectTrigger>
              <SelectContent><SelectItem value="all">كل الموردين</SelectItem>{data.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
            <Button type="button" variant="outline" className="h-11 shrink-0 gap-2" onClick={exportRows}><Download className="h-4 w-4" /> تصدير</Button>
          </div>
        </div>
        {datePreset === "custom" && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div><Label>من تاريخ</Label><DatePickerField value={fromDate} onChange={setFromDate} /></div><div><Label>إلى تاريخ</Label><DatePickerField value={toDate} onChange={setToDate} /></div></div>}
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>عرض {filteredRows.length} من {rows.length} فاتورة</span>
          {(q || status !== "all" || datePreset !== "all" || supplierId !== "all" || fromDate || toDate) && <Button type="button" variant="ghost" size="sm" onClick={() => { setQ(""); setStatus("all"); setDatePreset("all"); setSupplierId("all"); setFromDate(""); setToDate(""); }}>مسح الفلاتر</Button>}
        </div>
      </div>

      <BezelCard variant="flat" className="animate-[fade-in_0.4s_cubic-bezier(0.32,0.72,0,1)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-foreground/[0.04] text-muted-foreground"><tr>
              <th className="p-4 text-right font-medium">الفاتورة / التاريخ</th><th className="p-4 text-right font-medium">المورد</th><th className="p-4 text-right font-medium">الإجمالي</th><th className="p-4 text-right font-medium">المدفوع</th><th className="p-4 text-right font-medium">المتبقي</th><th className="p-4 text-right font-medium">الحالة</th><th className="p-4 text-right font-medium">الأصناف</th><th className="p-4 text-right font-medium">إجراءات</th>
            </tr></thead>
            <tbody>
              {filteredRows.length === 0 && <tr><td colSpan={8} className="py-16 text-center text-muted-foreground"><Receipt className="mx-auto mb-2 h-10 w-10 opacity-40" />لا توجد فواتير مطابقة للفلاتر</td></tr>}
              <AnimatePresence initial={false}>
                {filteredRows.map((p, idx) => {
                  const meta = purchaseStatusMeta(p.status); const StatusIcon = meta.icon; const supplier = data.suppliers.find((s) => s.id === p.supplierId);
                  return <motion.tr key={p.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, delay: idx * 0.02 }} className="cursor-pointer border-t border-[var(--hairline)] transition-colors duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-foreground/[0.035]" onClick={() => setDetailFor(p)}>
                    <td className="p-4"><div className="font-bold" dir="ltr">#{p.id.slice(0, 8)}</div><div className="mt-1 text-xs text-muted-foreground" dir="ltr">{p.purchaseDate}</div></td>
                    <td className="p-4 font-medium">{supplierName(p.supplierId)}</td>
                    <td className={cn("p-4 font-bold tabular-nums", blurCls)}>{fmt(p.total)} ج.م</td>
                    <td className={cn("p-4 font-bold tabular-nums text-success", blurCls)}>{fmt(p.paid)} ج.م</td>
                    <td className={cn("p-4 font-bold tabular-nums", p.remaining > 0 ? "text-danger" : "text-muted-foreground", blurCls)}>{fmt(p.remaining)} ج.م</td>
                    <td className="p-4"><Badge variant="outline" className={cn("gap-1", meta.className)}><StatusIcon className="h-3.5 w-3.5" />{meta.label}</Badge></td>
                    <td className="p-4 tabular-nums text-muted-foreground">{p.itemCount}</td>
                    <td className="p-4" onClick={(e) => e.stopPropagation()}><div className="flex items-center gap-1">
                      {(p.status === "credit" || p.status === "partial") && supplier && <PaymentDialog supplier={supplier} balance={Math.max(0, p.remaining)} compact={false} />}
                      <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-10 w-10" title="المزيد"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="text-right">
                        <DropdownMenuItem onClick={() => setDetailFor(p)}><Eye className="h-4 w-4" /> عرض التفاصيل</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setEditFor(p)}><Pencil className="h-4 w-4" /> تعديل الفاتورة</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { void navigator.clipboard?.writeText(p.id); toast.success("تم نسخ رقم الفاتورة"); }}><Copy className="h-4 w-4" /> نسخ رقم الفاتورة</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => window.print()}><Printer className="h-4 w-4" /> طباعة</DropdownMenuItem>
                        <DropdownMenuSeparator /><DropdownMenuItem className="text-danger focus:text-danger" onClick={() => setDeleteId(p.id)}><Trash2 className="h-4 w-4" /> حذف الفاتورة</DropdownMenuItem>
                      </DropdownMenuContent></DropdownMenu>
                    </div></td>
                  </motion.tr>;
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      </BezelCard>

      <Dialog open={!!detailFor} onOpenChange={(v) => !v && setDetailFor(null)}><DialogContent dir="rtl" className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle className="text-right">تفاصيل فاتورة الشراء</DialogTitle><DialogDescription className="text-right">{detailFor && `${supplierName(detailFor.supplierId)} — ${detailFor.purchaseDate}`}</DialogDescription></DialogHeader>
        {detailFor && <div className="space-y-4 text-right"><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["الإجمالي", detailFor.total, "text-foreground"], ["المدفوع", detailFor.paid, "text-success"], ["المتبقي", detailFor.remaining, detailFor.remaining ? "text-danger" : "text-muted-foreground"], ["عدد الأصناف", detailFor.itemCount, "text-info"]].map(([label, value, color]) => <div key={String(label)} className="rounded-2xl border border-border/30 bg-foreground/[0.04] p-3"><div className="text-xs text-muted-foreground">{label}</div><div className={cn("mt-1 font-extrabold tabular-nums", color, blurCls)}>{label === "عدد الأصناف" ? value : `${fmt(Number(value))} ج.م`}</div></div>)}</div><div className="flex items-center justify-between"><Badge variant="outline" className={purchaseStatusMeta(detailFor.status).className}>{purchaseStatusMeta(detailFor.status).label}</Badge><span className="text-xs text-muted-foreground">#{detailFor.id.slice(0, 8)}</span></div><div className="border-t border-border/30 pt-4"><div className="mb-2 text-xs text-muted-foreground">الأصناف ({detailFor.itemCount})</div><div className="space-y-1.5">{data.purchaseItems.filter((i) => i.purchaseId === detailFor.id).map((it) => <div key={it.id} className="flex items-center justify-between border-t border-[var(--hairline)] pt-1.5 text-sm"><span className={cn("text-muted-foreground tabular-nums", blurCls)}>{fmt(it.unitCost)} × {it.quantity} = {fmt(it.unitCost * it.quantity)} ج.م</span><span className="font-medium">{it.name}</span></div>)}</div></div>{detailFor.notes && <div className="border-t border-border/40 py-1 text-sm"><div className="mb-1 text-xs text-muted-foreground">ملاحظات</div>{detailFor.notes}</div>}</div>}
        <DialogFooter><Button variant="outline" onClick={() => setDetailFor(null)} className="w-full"><X className="ml-1 h-4 w-4" /> إغلاق</Button></DialogFooter>
      </DialogContent></Dialog>
      <NewPurchaseDialog editing={editFor} open={!!editFor} onOpenChange={(v) => { if (!v) setEditFor(null); }} />
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}><AlertDialogContent dir="rtl"><AlertDialogHeader><AlertDialogTitle className="text-right">حذف فاتورة الشراء؟</AlertDialogTitle><AlertDialogDescription className="text-right">سيتم حذف الفاتورة إذا كان مخزونها كاملًا. إذا تم بيع جزء من الأصناف، ستتم أرشفتها تلقائيًا للحفاظ على صحة المخزون.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>إلغاء</AlertDialogCancel><AlertDialogAction onClick={async () => { if (!deleteId) return; try { const result = await db.removePurchase(deleteId); toast.success(result?.archived ? "تمت أرشفة الفاتورة لأن جزءًا من مخزونها تم بيعه" : "تم حذف الفاتورة"); } catch (e: any) { toast.error(e.message || "خطأ"); } setDeleteId(null); }} className="bg-danger text-danger-foreground hover:bg-danger/90">حذف</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </>
  );
}

/** One supplier payment with inline edit + delete. */
function SupplierPaymentRow({ payment, blurCls }: { payment: SupplierPayment; blurCls: string }) {
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [amount, setAmount] = useState(String(payment.amount));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const n = Number(amount);
    if (!n || n <= 0) { toast.error("أدخل مبلغ صحيح"); return; }
    setBusy(true);
    try {
      await db.updateSupplierPayment(payment.id, n);
      toast.success("تم تعديل الدفعة");
      setEditOpen(false);
    } catch (e: any) { toast.error(e.message || "خطأ"); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="py-2 flex items-center justify-between border-b border-border/40">
        <div className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-muted-foreground" />
          <span className={cn("font-bold text-foreground tabular-nums", blurCls)}>{fmt(payment.amount)} ج.م</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon" variant="ghost" title="تعديل الدفعة"
            className="h-10 w-10 text-muted-foreground hover:text-foreground hover:bg-foreground/[0.08]"
            onClick={() => { setAmount(String(payment.amount)); setEditOpen(true); }}
          >
            <Pencil className="w-4 h-4" />
          </Button>
          <Button
            size="icon" variant="ghost" title="حذف الدفعة"
            className="h-10 w-10 text-muted-foreground hover:text-danger hover:bg-danger/10"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
          <span className="text-xs text-muted-foreground mr-1" dir="ltr">
            {new Date(payment.paidAt).toLocaleDateString("en-GB")}
          </span>
        </div>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-right">تعديل الدفعة</DialogTitle>
            <DialogDescription className="text-right">
              تعديل المبلغ بيعدّل مديونية المورد على طول.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label>المبلغ (ج.م)</Label>
            <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={busy} className="w-full">حفظ التعديل</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right">حذف الدفعة؟</AlertDialogTitle>
            <AlertDialogDescription className="text-right">
              هيترجع المبلغ لمديونية المورد. لا يمكن التراجع.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-danger-foreground hover:bg-danger/90"
              onClick={async () => {
                try { await db.removeSupplierPayment(payment.id); toast.success("تم حذف الدفعة"); }
                catch (e: any) { toast.error(e.message || "خطأ"); }
                setConfirmDelete(false);
              }}
            >حذف</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
