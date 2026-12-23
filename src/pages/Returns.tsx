import { PageTransition } from "@/components/PageTransition";
import { Reveal } from "@/components/Reveal";
import { BezelCard } from "@/components/BezelCard";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { useDB, db, fmt, invoiceNumber } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/EmptyState";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Plus, History, TrendingUp, X, Check, Receipt, Package, Undo2, Search, Eye, EyeOff, Loader2, MoreHorizontal, FileSpreadsheet, FileText } from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import { ActionButton } from "@/components/ActionButton";
import { motion, AnimatePresence } from "framer-motion";
import { usePrivacy } from "@/lib/privacy";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function Page() {
  return (
    <AppShell>
      <PageTransition>
        <ReturnsPage />
      </PageTransition>
    </AppShell>
  );
}

function ReturnsPage() {
  const data = useDB();
  const { privacy, toggle } = usePrivacy();
  const confirm = useConfirm();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  
  const [returnType, setReturnType] = useState<"sale" | "supplier">("sale");
  const [sourceId, setSourceId] = useState("");
  const [reason, setReason] = useState("");
  const [refundPaymentMethod, setRefundPaymentMethod] = useState("cash");
  const [refundAccountId, setRefundAccountId] = useState("acc-cash-main");
  const [refundReferenceNumber, setRefundReferenceNumber] = useState("");
  const [newItemId, setNewItemId] = useState("");
  const [newQuantity, setNewQuantity] = useState(1);
  const [items, setItems] = useState<Array<{ id: string; name: string; unitPrice: number; quantity: number; maxQuantity: number }>>([]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceSearch, setSourceSearch] = useState("");
  const [sourceOptions, setSourceOptions] = useState<Array<any>>([]);
  const [treasuryAccounts, setTreasuryAccounts] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [returnFilterType, setReturnFilterType] = useState<"all" | "sale" | "supplier">("all");
  const [returnFilterStatus, setReturnFilterStatus] = useState<"all" | "active" | "voided">("active");
  const [returnPartyId, setReturnPartyId] = useState("all");
  const [returnActorId, setReturnActorId] = useState("all");
  const [returnActors, setReturnActors] = useState<Array<{ id: string; name: string }>>([]);
  const [returnDateFrom, setReturnDateFrom] = useState("");
  const [returnDateTo, setReturnDateTo] = useState("");
  const [returnSummary, setReturnSummary] = useState({ totalAmount: 0, salesAmount: 0, supplierAmount: 0, operationCount: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reasonTouched, setReasonTouched] = useState(false);
  const [detailsReturn, setDetailsReturn] = useState<any | null>(null);
  const [returnRows, setReturnRows] = useState<Array<any>>([]);
  const [returnRefreshKey, setReturnRefreshKey] = useState(0);
  const [returnTotal, setReturnTotal] = useState(0);
  const [returnPage, setReturnPage] = useState(1);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const RETURN_PAGE_SIZE = 20;

  const selectedSource = sourceOptions.find((source) => source.id === sourceId)
    ?? (returnType === "sale" ? data.invoices : data.purchases).find((source) => source.id === sourceId)
    ?? null;
  const sourceItems = returnType === "sale"
    ? data.invoiceItems.filter((item) => item.invoiceId === sourceId)
    : data.purchaseItems.filter((item) => item.purchaseId === sourceId);

  const availableItems = useMemo(() => sourceItems.map((sourceItem: any) => {
    const alreadyReturned = data.returnItems
      .filter((item: any) => item.name === sourceItem.name)
      .filter((item: any) => data.returns.some((record: any) => record.id === item.returnId && record.status !== "voided" && record.type === returnType && (returnType === "sale" ? record.invoiceId === sourceId : record.purchaseId === sourceId)))
      .reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);
    const originalQuantity = Number(sourceItem.quantity || 0);
    return {
      id: sourceItem.id,
      name: sourceItem.name,
      unitPrice: Number(returnType === "sale" ? sourceItem.price : sourceItem.unitCost || 0),
      maxQuantity: Math.max(0, originalQuantity - alreadyReturned),
    };
  }).filter((item) => item.maxQuantity > 0), [data.invoiceItems, data.purchaseItems, data.returnItems, data.returns, returnType, sourceId, sourceItems]);

  // Keep every hook above unconditional. Returning the loading state before
  // useMemo caused React error #310 when the initial fetch completed.
  useEffect(() => {
    let cancelled = false;
    setReturnsLoading(true);
    const filters = {
      search: searchQuery,
      type: returnFilterType,
      status: returnFilterStatus,
      dateFrom: returnDateFrom || undefined,
      dateTo: returnDateTo || undefined,
      partyId: returnPartyId === "all" ? undefined : returnPartyId,
      actorId: returnActorId === "all" ? undefined : returnActorId,
    } as const;
    Promise.all([db.listReturnsPage(returnPage, RETURN_PAGE_SIZE, filters), db.getReturnsSummary(filters)])
      .then(([result, summary]) => {
        if (cancelled) return;
        setReturnRows(result.rows);
        setReturnTotal(result.total);
        setReturnSummary(summary);
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "تعذر تحميل سجل المرتجعات");
      })
      .finally(() => { if (!cancelled) setReturnsLoading(false); });
    return () => { cancelled = true; };
  }, [returnPage, searchQuery, returnFilterType, returnFilterStatus, returnPartyId, returnActorId, returnDateFrom, returnDateTo, returnRefreshKey]);

  useEffect(() => {
    db.listReturnActors().then(setReturnActors).catch(() => setReturnActors([]));
  }, []);

  useEffect(() => {
    if (!isDialogOpen) return;
    let cancelled = false;
    Promise.all([
      db.listTreasuryAccounts(),
      db.listReturnSources(returnType, sourceSearch, 50),
    ]).then(([accounts, sources]) => {
      if (cancelled) return;
      setTreasuryAccounts(accounts.filter((account) => account.active));
      setSourceOptions(sources);
    }).catch((error) => {
      if (!cancelled) toast.error(error instanceof Error ? error.message : "تعذر تحميل المستندات");
    });
    return () => { cancelled = true; };
  }, [isDialogOpen, returnType, sourceSearch]);

  if (data.loading) return <PageLoadingSkeleton type="table" />;

  const total = items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0);

  const handleAddReturn = async () => {
    setReasonTouched(true);
    if (!sourceId || !reason.trim() || items.length === 0 || isSubmitting) {
      toast.error("اختر المستند وأضف السبب والصنف المرتجع أولاً");
      return;
    }
    const approved = await confirm({
      title: "تأكيد تسجيل المرتجع",
      description: `سيتم ${returnType === "sale" ? "إضافة الأصناف للمخزون ورد مبلغ" : "خصم الأصناف من المخزون وتسوية مبلغ"} ${fmt(total)} ج.م. هل تريد المتابعة؟`,
      tone: returnType === "sale" ? "danger" : "warning",
      confirmLabel: "تأكيد التسجيل",
    });
    if (!approved) return;
    setIsSubmitting(true);
    try {
      await db.addReturn({
        invoiceId: returnType === "sale" ? sourceId : null,
        purchaseId: returnType === "supplier" ? sourceId : null,
        type: returnType,
        totalAmount: total,
        reason,
        notes: null,
        items,
        refundPaymentMethod,
        refundAccountId,
        refundReferenceNumber: refundReferenceNumber.trim() || null,
      });
      setSourceId("");
      setReason("");
      setRefundReferenceNumber("");
      setReasonTouched(false);
      setItems([]);
      setNewItemId("");
      setNewQuantity(1);
      setIsDialogOpen(false);
      setReturnRefreshKey((value) => value + 1);
      toast.success("تم تسجيل المرتجع بنجاح");
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message || "")
        : error instanceof Error ? error.message : "";
      toast.error(message || "تعذر تسجيل المرتجع");
    } finally {
      setIsSubmitting(false);
    }
  };

  const addItem = () => {
    const sourceItem = availableItems.find((item) => item.id === newItemId);
    if (!sourceItem || newQuantity < 1) return;
    const existing = items.find((item) => item.id === sourceItem.id);
    const nextQuantity = (existing?.quantity || 0) + newQuantity;
    if (nextQuantity > sourceItem.maxQuantity) {
      toast.error(`الكمية المتاحة للمرتجع: ${sourceItem.maxQuantity}`);
      return;
    }
    setItems(existing
      ? items.map((item) => item.id === sourceItem.id ? { ...item, quantity: nextQuantity } : item)
      : [...items, { ...sourceItem, quantity: newQuantity }]);
    setNewItemId("");
    setNewQuantity(1);
  };

  const filteredReturns = returnRows;
  const returnPageCount = Math.max(1, Math.ceil(returnTotal / RETURN_PAGE_SIZE));
  const periodLabel = returnDateFrom || returnDateTo
    ? `من ${returnDateFrom || "البداية"} إلى ${returnDateTo || "اليوم"}`
    : "كل الفترات";
  const selectedSupplier = returnType === "supplier" && selectedSource
    ? data.suppliers.find((supplier) => supplier.id === (selectedSource as any).supplierId)
    : null;
  const selectedQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const selectedNewItem = availableItems.find((item) => item.id === newItemId);
  const existingNewItemQuantity = items.find((item) => item.id === newItemId)?.quantity ?? 0;
  const remainingNewItemQuantity = selectedNewItem ? Math.max(0, selectedNewItem.maxQuantity - existingNewItemQuantity) : 0;
  const quantityExceeded = Boolean(selectedNewItem && newQuantity > remainingNewItemQuantity);
  const isReady = Boolean(sourceId && reason.trim() && items.length > 0);

  const exportReturnsCsv = async () => {
    const filters = {
      search: searchQuery,
      type: returnFilterType,
      status: returnFilterStatus,
      dateFrom: returnDateFrom || undefined,
      dateTo: returnDateTo || undefined,
      partyId: returnPartyId === "all" ? undefined : returnPartyId,
      actorId: returnActorId === "all" ? undefined : returnActorId,
    } as const;
    const allRows: any[] = [];
    for (let page = 1; ; page += 1) {
      const result = await db.listReturnsPage(page, 250, filters);
      allRows.push(...result.rows);
      if (allRows.length >= result.total || result.rows.length === 0) break;
    }
    const rows = allRows.map((item: any) => [
      item.id,
      item.type === "sale" ? "مرتجع بيع" : "مرتجع مورد",
      item.status === "voided" ? "ملغى" : "فعال",
      item.invoiceNumber ?? item.purchaseNumber ?? item.invoiceId ?? item.purchaseId ?? "—",
      item.partyName ?? "—",
      item.totalAmount,
      item.reason ?? "—",
      new Date(item.createdAt).toLocaleString("ar-EG"),
    ]);
    const csv = "\uFEFF" + [["رقم المرتجع", "النوع", "الحالة", "المستند", "الطرف", "القيمة", "السبب", "التاريخ"], ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `returns-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("تم تصدير المرتجعات المطابقة للفلاتر");
  };

  return (
    <>
      <PageHeader
        title="المرتجعات"
        subtitle={`إدارة مرتجعات المبيعات والمشتريات والربط مع المخازن • ${periodLabel}`}
        icon={<Undo2 className="w-8 h-8" />}
        action={
          <div className="flex items-center gap-2">
            <ActionButton
              tone={privacy ? "primary" : "surface"}
              onClick={toggle}
              title={privacy ? "إظهار الأرقام" : "إخفاء الأرقام"}
              icon={privacy ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            />
            <Dialog open={isDialogOpen} onOpenChange={(open) => { if (!open && isSubmitting) return; setIsDialogOpen(open); }}>
              <DialogTrigger asChild>
                <ActionButton icon={<Plus className="h-4 w-4" />}>
                  تسجيل مرتجع جديد
                </ActionButton>
              </DialogTrigger>
            <DialogContent className="flex h-[min(680px,calc(100dvh-1rem))] w-[min(94vw,680px)] max-w-none flex-col overflow-hidden border-border/50 bg-card/95 p-0">
              <DialogHeader className="shrink-0 border-b border-[var(--hairline)] bg-card/95 p-5 sm:p-6">
                <DialogTitle className="text-right text-xl font-black">تسجيل مرتجع جديد</DialogTitle>
                <p className="mt-1 text-right text-xs font-bold text-muted-foreground">اربط المرتجع بالمستند الأصلي لمراجعة المخزون والخزينة قبل التسجيل.</p>
              </DialogHeader>

              <ScrollArea className="min-h-0 flex-1">
                <div className="space-y-4 p-4 text-right sm:p-5" dir="rtl">
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-2">
                      <h3 className="select-none text-sm font-black">بيانات المرتجع</h3>
                      <div className="flex items-center gap-2 text-[11px] font-bold" aria-label="خطوات تسجيل المرتجع">
                        <span className={cn("rounded-full px-2 py-1", "bg-foreground text-background")}>1 البيانات</span>
                        <span className="text-muted-foreground">2 الأصناف</span>
                        <span className="text-muted-foreground">3 المراجعة</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/20 p-1 ring-1 ring-inset ring-[var(--hairline)]">
                      <Button type="button" variant="ghost" disabled={isSubmitting} className={cn("h-10 rounded-lg font-black", returnType === "sale" && "bg-danger text-danger-foreground hover:bg-danger/90")} onClick={() => { setReturnType("sale"); setRefundPaymentMethod("cash"); setSourceId(""); setItems([]); }}>
                      مرتجع بيع
                    </Button>
                    <Button type="button" variant="ghost" disabled={isSubmitting} className={cn("h-10 rounded-lg font-black", returnType === "supplier" && "bg-warning text-warning-foreground hover:bg-warning/90")} onClick={() => { setReturnType("supplier"); setRefundPaymentMethod("supplier_credit"); setSourceId(""); setItems([]); }}>
                      مرتجع مورد
                    </Button>
                  </div>

                  <div className="space-y-2 pt-1">
                    <Label className="text-xs font-black">{returnType === "sale" ? "الفاتورة الأصلية" : "المشتريات الأصلية"}</Label>
                    <Input value={sourceSearch} disabled={isSubmitting} onChange={(event) => setSourceSearch(event.target.value)} placeholder={returnType === "sale" ? "ابحث باسم العميل أو رقم الفاتورة..." : "ابحث برقم الشراء أو فاتورة المورد..."} className="h-10 bg-background/30 text-right text-sm" />
                    <Select value={sourceId} disabled={isSubmitting} onValueChange={(value) => { setSourceId(value); setItems([]); }}>
                      <SelectTrigger className="h-12 bg-background/50 text-right font-bold"><SelectValue placeholder={returnType === "sale" ? "اختر فاتورة" : "اختر عملية شراء"} /></SelectTrigger>
                      <SelectContent>
                        {sourceOptions.map((source: any) => (
                          <SelectItem key={source.id} value={source.id}>
                            {returnType === "sale"
                              ? `فاتورة ${source.invoiceNumber ?? invoiceNumber(data.invoices, source.id)}`
                              : `شراء #${source.purchaseNumber ?? source.supplierInvoiceNumber ?? source.id.slice(0, 8)}`}
                            {returnType === "sale" && (source.customerName || data.customers.find((customer) => customer.id === source.customerId)?.name)
                              ? ` — ${source.customerName || data.customers.find((customer) => customer.id === source.customerId)?.name}`
                              : ""}
                            {returnType === "supplier" && data.suppliers.find((supplier) => supplier.id === source.supplierId)?.name
                              ? ` — ${data.suppliers.find((supplier) => supplier.id === source.supplierId)?.name}`
                              : ""} — {format(new Date(source.purchaseDate ?? source.date ?? source.createdAt), "yyyy/MM/dd")} — {fmt(Number(source.total || 0))} ج.م
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedSource && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-muted-foreground"><span>{returnType === "sale" ? `فاتورة ${(selectedSource as any).invoiceNumber ?? invoiceNumber(data.invoices, selectedSource.id)}` : `شراء #${(selectedSource as any).purchaseNumber ?? (selectedSource as any).supplierInvoiceNumber ?? selectedSource.id.slice(0, 8)}`}</span>{selectedSupplier && <span>{selectedSupplier.name}</span>}<span>{fmt(Number(selectedSource.total || 0))} ج.م</span></div>}
                  </div>
                  </section>

                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-2">
                      <h3 className="text-sm font-black">الأصناف</h3>
                      <span className={cn("text-xs font-bold", returnType === "sale" ? "text-danger" : "text-warning")}>{returnType === "sale" ? "تُضاف للمخزون" : "تُخصم من المخزون"}</span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_100px_auto]">
                      <Select value={newItemId} onValueChange={setNewItemId} disabled={isSubmitting || !sourceId || availableItems.length === 0}>
                        <SelectTrigger className="h-11 text-right font-bold"><SelectValue placeholder={sourceId ? (availableItems.length ? "اختر الصنف" : "لا توجد أصناف متاحة للإرجاع") : "اختر المستند أولاً"} /></SelectTrigger>
                        <SelectContent>{availableItems.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} — متاح {item.maxQuantity}</SelectItem>)}</SelectContent>
                      </Select>
                      <Input type="number" min={1} max={remainingNewItemQuantity || undefined} disabled={isSubmitting} value={newQuantity} onChange={(event) => setNewQuantity(Math.max(1, Number(event.target.value) || 1))} className={cn("h-11 text-right font-black", quantityExceeded && "border-danger focus-visible:ring-danger")} aria-label="الكمية" aria-invalid={quantityExceeded} />
                      <Button type="button" onClick={addItem} disabled={isSubmitting || !newItemId || quantityExceeded} className="h-11 gap-2 rounded-xl font-black"><Plus className="h-4 w-4" />إضافة</Button>
                    </div>
                    {selectedNewItem && <p className={cn("text-xs font-bold", quantityExceeded ? "text-danger" : "text-muted-foreground")}>{quantityExceeded ? `الكمية المطلوبة تتجاوز المتاح. الحد الأقصى: ${remainingNewItemQuantity}` : `المتاح للإرجاع: ${remainingNewItemQuantity} — الكمية المختارة: ${newQuantity}`}</p>}
                    {items.length > 0 && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-muted/15 px-3 py-2 text-xs font-black"><span>{items.length} أصناف محددة</span><span className="text-muted-foreground">إجمالي الكمية: {selectedQuantity}</span></div>}
                    {!sourceId && <p className="text-xs font-bold text-muted-foreground">اختر الفاتورة أولًا لعرض الأصناف المتاحة للإرجاع.</p>}
                    {sourceId && availableItems.length === 0 && <p className="text-xs font-bold text-muted-foreground">لا توجد أصناف متاحة للإرجاع من هذا المستند.</p>}
                    <AnimatePresence initial={false}>
                      {items.length > 0 && <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
                        {items.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                          <button type="button" disabled={isSubmitting} onClick={() => setItems(items.filter((current) => current.id !== item.id))} className="rounded-xl p-2 text-danger hover:bg-danger/10 disabled:opacity-50" aria-label={`حذف ${item.name}`}><X className="h-4 w-4" /></button>
                          <div className="min-w-0 flex-1"><div className="truncate font-black">{item.name}</div><div className="text-xs font-bold text-muted-foreground">{item.quantity} × {fmt(item.unitPrice)} ج.م</div><div className="text-[11px] font-bold text-muted-foreground">المتاح للإرجاع: {item.maxQuantity} — الكمية المختارة: {item.quantity}</div></div>
                          <div className={cn("shrink-0 font-black", returnType === "sale" ? "text-danger" : "text-warning", blurCls)}>{fmt(item.unitPrice * item.quantity)} ج.م</div>
                        </div>)}
                      </motion.div>}
                    </AnimatePresence>
                  </section>

                  <section className="space-y-2.5">
                    <div className="border-b border-[var(--hairline)] pb-2"><h3 className="text-sm font-black">السبب والمراجعة</h3></div>
                    <div className="space-y-2">
                      <Label className="text-xs font-black">السبب / ملاحظات <span className="text-danger">*</span></Label>
                      <Input value={reason} disabled={isSubmitting} onChange={(event) => { setReason(event.target.value); setReasonTouched(true); }} placeholder="مثال: تلف في المنتج أو خطأ في المقاس..." className={cn("h-12 text-right font-bold", reasonTouched && !reason.trim() && "border-danger focus-visible:ring-danger")} aria-invalid={reasonTouched && !reason.trim()} />
                      {reasonTouched && !reason.trim() && <p className="text-xs font-bold text-danger">سبب المرتجع مطلوب</p>}
                    </div>
                    <div className="select-none overflow-hidden rounded-xl border border-[var(--hairline)] bg-muted/10 text-xs font-bold" role="table" aria-label="ملخص المرتجع">
                      <div className="flex items-center justify-between gap-4 border-b border-[var(--hairline)] px-3 py-2.5" role="row"><span className="text-muted-foreground" role="cell">نوع العملية</span><span role="cell">{returnType === "sale" ? "مرتجع بيع" : "مرتجع مورد"}</span></div>
                      <div className="flex items-center justify-between gap-4 border-b border-[var(--hairline)] px-3 py-2.5" role="row"><span className="text-muted-foreground" role="cell">تأثير المخزون</span><span role="cell">{returnType === "sale" ? "إضافة للمخزون" : "خصم من المخزون"}</span></div>
                      <div className="flex items-center justify-between gap-4 border-b border-[var(--hairline)] px-3 py-2.5" role="row"><span className="text-muted-foreground" role="cell">تأثير الخزينة</span><span role="cell">{isReady && refundPaymentMethod !== "none" && refundPaymentMethod !== "supplier_credit" ? (returnType === "sale" ? "رد مبلغ للعميل" : "استرداد من المورد") : refundPaymentMethod === "supplier_credit" ? "رصيد دائن للمورد" : "بدون رد مالي"}</span></div>
                      <div className="flex items-center justify-between gap-4 px-3 py-2.5" role="row"><span className="text-muted-foreground" role="cell">الإجمالي</span><span className={cn("font-black", returnType === "sale" ? "text-danger" : "text-warning", blurCls)} role="cell">{fmt(total)} ج.م</span></div>
                    </div>
                    <div className="grid gap-3 border-t border-[var(--hairline)] pt-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-black">طريقة رد المبلغ</Label>
                          <Select value={refundPaymentMethod} disabled={isSubmitting} onValueChange={(value) => { setRefundPaymentMethod(value); if (value === "none" || value === "supplier_credit") { setRefundReferenceNumber(""); } }}>
                          <SelectTrigger className="h-10 text-right text-sm font-bold"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {returnType === "supplier" ? <>
                              <SelectItem value="cash">رد نقدي</SelectItem>
                              <SelectItem value="bank">تحويل بنكي</SelectItem>
                              <SelectItem value="supplier_credit">رصيد دائن للمورد</SelectItem>
                              <SelectItem value="none">بدون رد مالي</SelectItem>
                            </> : <>
                              <SelectItem value="cash">نقدي</SelectItem>
                              <SelectItem value="bank">تحويل بنكي</SelectItem>
                              <SelectItem value="transfer">تحويل إلكتروني</SelectItem>
                              <SelectItem value="none">بدون رد مالي</SelectItem>
                            </>}
                          </SelectContent>
                        </Select>
                      </div>
                      {refundPaymentMethod !== "none" && refundPaymentMethod !== "supplier_credit" && <>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-black">الخزينة / الحساب</Label>
                          <Select value={refundAccountId} disabled={isSubmitting} onValueChange={setRefundAccountId}>
                            <SelectTrigger className="h-10 text-right text-sm font-bold"><SelectValue placeholder="اختر الخزينة" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="acc-cash-main">الخزينة الرئيسية</SelectItem>
                              {treasuryAccounts.filter((account) => account.id !== "acc-cash-main").map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5 sm:col-span-2">
                          <Label className="text-xs font-black">رقم مرجع العملية <span className="font-normal text-muted-foreground">(اختياري)</span></Label>
                          <Input value={refundReferenceNumber} disabled={isSubmitting} onChange={(event) => setRefundReferenceNumber(event.target.value)} placeholder="مثال: رقم التحويل أو الإيصال" className="h-10 text-right text-sm font-bold" />
                        </div>
                      </>}
                      {(refundPaymentMethod === "none" || refundPaymentMethod === "supplier_credit") && <p className="text-xs font-bold text-muted-foreground sm:col-span-2">{refundPaymentMethod === "supplier_credit" ? "سيتم تسجيل المبلغ كرصد دائن للمورد بدون حركة خزينة." : "لن يتم إنشاء حركة خزينة أو تسجيل رقم مرجع لهذه العملية."}</p>}
                    </div>
                  </section>
                </div>
              </ScrollArea>

              <div className="shrink-0 border-t border-[var(--hairline)] bg-card/95 p-4 sm:p-6">
                <div className="mb-3 flex items-center justify-between gap-3"><span className="text-xs font-black text-muted-foreground">الإجمالي النهائي</span><span className={cn("text-xl font-black", isReady ? (returnType === "sale" ? "text-danger" : "text-warning") : "text-muted-foreground", blurCls)}>{fmt(total)} ج.م</span></div>
                <Button type="button" className={cn("w-full gap-2 rounded-2xl py-5 text-base font-black transition-colors", isReady ? (returnType === "sale" ? "bg-danger text-danger-foreground hover:bg-danger/90" : "bg-warning text-warning-foreground hover:bg-warning/90") : "bg-muted text-muted-foreground")} disabled={!isReady || isSubmitting} onClick={handleAddReturn}>
                  {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} {isSubmitting ? "جاري تسجيل المرتجع..." : "تأكيد وتسجيل المرتجع"}
                </Button>
                {!isReady && !isSubmitting && <p className="mt-2 text-center text-[11px] font-bold text-muted-foreground">اختر فاتورة، صنفًا، وأدخل سبب المرتجع لتفعيل التسجيل</p>}
              </div>
            </DialogContent>
          </Dialog>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <ActionButton tone="surface" title="المزيد" icon={<MoreHorizontal className="h-4 w-4" />} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="text-right">
                <DropdownMenuItem onClick={exportReturnsCsv}>
                  <FileSpreadsheet className="me-2 h-4 w-4" /> تصدير Excel / CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => window.print()}>
                  <FileText className="me-2 h-4 w-4" /> طباعة / PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      <Dialog open={Boolean(detailsReturn)} onOpenChange={(open) => { if (!open) setDetailsReturn(null); }}>
        <DialogContent className="max-w-lg border-border/50 bg-card/95" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-right">تفاصيل المرتجع</DialogTitle>
          </DialogHeader>
          {detailsReturn && (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3">
                <div>
                  <p className="font-black">{detailsReturn.type === "sale" ? "مرتجع مبيعات" : "مرتجع موردين"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{format(new Date(detailsReturn.createdAt), "yyyy/MM/dd - hh:mm a")}</p>
                </div>
                <Badge variant={detailsReturn.status === "voided" ? "destructive" : "secondary"}>{detailsReturn.status === "voided" ? "ملغى" : "فعال"}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs font-bold">
                <div><span className="text-muted-foreground">المستند</span><p>{detailsReturn.invoiceNumber ?? detailsReturn.purchaseNumber ?? "—"}</p></div>
                <div><span className="text-muted-foreground">العميل / المورد</span><p>{detailsReturn.partyName ?? "—"}</p></div>
                <div><span className="text-muted-foreground">القيمة</span><p className={detailsReturn.type === "sale" ? "text-danger" : "text-warning"}>{fmt(detailsReturn.totalAmount)} ج.م</p></div>
                <div><span className="text-muted-foreground">سجل بواسطة</span><p>{detailsReturn.createdByName ?? "—"}</p></div>
              </div>
              <div className="space-y-2 border-t border-[var(--hairline)] pt-3">
                <p className="text-xs font-black">الأصناف</p>
                {detailsReturn.items?.length ? detailsReturn.items.map((item: any) => <div key={item.id} className="flex justify-between border-b border-[var(--hairline)]/60 py-2 text-xs"><span>{item.name} × {item.quantity}</span><span>{fmt(item.unitPrice * item.quantity)} ج.م</span></div>) : <p className="text-xs text-muted-foreground">لا توجد أصناف</p>}
              </div>
              {detailsReturn.status === "voided" && <div className="rounded-xl border border-danger/20 bg-danger/10 p-3 text-xs"><p className="font-black text-danger">هذا المرتجع ملغى</p><p className="mt-1">تاريخ الإلغاء: {detailsReturn.voidedAt ? format(new Date(detailsReturn.voidedAt), "yyyy/MM/dd - hh:mm a") : "—"}</p><p>منفذ الإلغاء: {detailsReturn.voidedByName ?? "—"}</p><p>سبب الإلغاء: {detailsReturn.voidReason ?? "—"}</p><p className="mt-2 font-bold text-danger">تم إنشاء حركة عكسية للمخزون، وحركة عكسية للخزينة عند وجود تسوية مالية.</p></div>}
              <div className="rounded-xl bg-muted/20 p-3 text-xs font-bold text-muted-foreground">لا يمكن تعديل المرتجع بعد تسجيله. استخدم الإلغاء ثم أنشئ مرتجعًا جديدًا.</div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Metrics Row */}
      <div className="grid auto-rows-fr grid-cols-2 gap-4 lg:grid-cols-4 mb-14">
        <MetricCard
        className="h-full"
          mini
          icon={Undo2}
          label="إجمالي المرتجعات"
          value={returnSummary.totalAmount}
          format={(n) => `${fmt(n)} ج.م`}
          tone="positive"
          masked={privacy}
          sub="مبيعات + موردين"
        />
        <MetricCard
        className="h-full"
          mini
          icon={TrendingUp}
          label="مرتجعات مبيعات"
          value={returnSummary.salesAmount}
          format={(n) => `${fmt(n)} ج.م`}
          tone="danger"
          masked={privacy}
          sub="مرتجعات من العملاء"
        />
        <MetricCard
        className="h-full"
          mini
          icon={Package}
          label="مرتجعات موردين"
          value={returnSummary.supplierAmount}
          format={(n) => `${fmt(n)} ج.م`}
          tone="warning"
          masked={privacy}
          sub="مرتجعات للموردين"
        />
        <MetricCard
        className="h-full"
          mini
          icon={History}
          label="عدد العمليات"
          value={returnSummary.operationCount}
          format={(n) => String(Math.round(n))}
          tone="neutral"
          masked={privacy}
          sub="إجمالي عمليات الإرجاع"
        />
      </div>

      {/* Full Width History Table/List */}
      <div className="space-y-4">
        <div className="sticky-search-bar mb-4">
          <div className="bg-card/50 rounded-2xl border border-foreground/10 bg-card/70 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row gap-5 items-center justify-between">
            <div className="flex items-center gap-4 order-2 lg:order-1 w-full lg:w-auto">
              <div className="relative flex-1 lg:w-80">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input 
                  placeholder="بحث في المرتجعات (رقم الفاتورة، السبب...)" 
                  className="pr-10 h-11 glass border-none"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setReturnPage(1); }}
                />
              </div>
              <Badge variant="secondary" className="px-4 py-2 rounded-xl font-black text-xs tracking-[0.12em] uppercase bg-muted/50 hidden md:flex shrink-0">
                {returnTotal} عملية
              </Badge>
            </div>
            <h3 className="text-sm font-black flex items-center gap-3 text-right order-1 lg:order-2 w-full lg:w-auto justify-end uppercase tracking-tighter">
              سجل المرتجعات الشامل
              <div className="p-2 rounded-xl bg-foreground/[0.06] ring-1 ring-foreground/10">
                <History className="w-5 h-5 text-foreground" />
              </div>
            </h3>
            </div>
            <div className="grid gap-2 border-t border-[var(--hairline)] pt-4 sm:grid-cols-2 lg:grid-cols-6">
              <Select value={returnFilterType} onValueChange={(value) => { setReturnFilterType(value as typeof returnFilterType); setReturnPage(1); }}>
                <SelectTrigger className="h-10 text-right text-xs font-bold"><SelectValue placeholder="نوع المرتجع" /></SelectTrigger>
                <SelectContent><SelectItem value="all">كل الأنواع</SelectItem><SelectItem value="sale">مرتجعات البيع</SelectItem><SelectItem value="supplier">مرتجعات الموردين</SelectItem></SelectContent>
              </Select>
              <Select value={returnFilterStatus} onValueChange={(value) => { setReturnFilterStatus(value as typeof returnFilterStatus); setReturnPage(1); }}>
                <SelectTrigger className="h-10 text-right text-xs font-bold"><SelectValue placeholder="الحالة" /></SelectTrigger>
                <SelectContent><SelectItem value="all">كل الحالات</SelectItem><SelectItem value="active">فعال</SelectItem><SelectItem value="voided">ملغى</SelectItem></SelectContent>
              </Select>
              <Select value={returnPartyId} onValueChange={(value) => { setReturnPartyId(value); setReturnPage(1); }}>
                <SelectTrigger className="h-10 text-right text-xs font-bold"><SelectValue placeholder="العميل / المورد" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل العملاء والموردين</SelectItem>
                  {data.customers.map((customer) => <SelectItem key={`customer-${customer.id}`} value={customer.id}>عميل: {customer.name}</SelectItem>)}
                  {data.suppliers.map((supplier) => <SelectItem key={`supplier-${supplier.id}`} value={supplier.id}>مورد: {supplier.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={returnActorId} onValueChange={(value) => { setReturnActorId(value); setReturnPage(1); }}>
                <SelectTrigger className="h-10 text-right text-xs font-bold"><SelectValue placeholder="المستخدم" /></SelectTrigger>
                <SelectContent><SelectItem value="all">كل المستخدمين</SelectItem>{returnActors.map((actor) => <SelectItem key={actor.id} value={actor.id}>{actor.name}</SelectItem>)}</SelectContent>
              </Select>
              <Input type="date" value={returnDateFrom} onChange={(event) => { setReturnDateFrom(event.target.value); setReturnPage(1); }} className="h-10 text-right text-xs font-bold" aria-label="من تاريخ" />
              <Input type="date" value={returnDateTo} onChange={(event) => { setReturnDateTo(event.target.value); setReturnPage(1); }} className="h-10 text-right text-xs font-bold" aria-label="إلى تاريخ" />
            </div>
          </div>
        </div>

        <Reveal delay={100}>
          <div className="flex flex-col gap-3">
            {returnsLoading ? (
              <div className="rounded-2xl border border-foreground/10 bg-card/70 px-6 py-10 text-center text-sm text-muted-foreground">جاري تحميل سجل المرتجعات...</div>
            ) : filteredReturns.length === 0 ? (
              <div className="rounded-2xl border border-foreground/10 bg-card/70">
                <div className=" px-6 py-10">
                  <EmptyState
                    icon={History}
                    title="لا توجد مرتجعات خلال الفترة المحددة"
                    hint="ابدأ بتسجيل أول مرتجع بيع أو مرتجع مورد، أو غيّر الفلاتر لعرض نتائج أخرى."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button type="button" size="sm" className="rounded-xl bg-danger text-danger-foreground hover:bg-danger/90" onClick={() => { setReturnType("sale"); setSourceId(""); setItems([]); setIsDialogOpen(true); }}>
                          <Plus className="me-1.5 h-4 w-4" /> مرتجع بيع
                        </Button>
                        <Button type="button" size="sm" className="rounded-xl bg-warning text-warning-foreground hover:bg-warning/90" onClick={() => { setReturnType("supplier"); setSourceId(""); setItems([]); setIsDialogOpen(true); }}>
                          <Plus className="me-1.5 h-4 w-4" /> مرتجع مورد
                        </Button>
                      </div>
                    }
                  />
                </div>
              </div>
            ) : (
              filteredReturns.map((r: any, idx) => (
                <div
                  key={r.id}
                  className="group rounded-2xl border border-foreground/10 bg-card/70  animate-[fade-in_0.5s_cubic-bezier(0.32,0.72,0,1)] both"
                  style={{ animationDelay: `${Math.min(idx, 12) * 45}ms` }}
                >
                  <div className=" grid grid-cols-1 items-center gap-5 p-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] md:gap-6">
                    {/* الهوية */}
                    <div className="flex min-w-0 items-center gap-3">
                      <div className={cn(
                        "grid h-11 w-11 shrink-0 place-items-center rounded-2xl ring-1",
                        r.type === "sale" ? "bg-danger/12 text-danger ring-danger/25" : "bg-warning/12 text-warning ring-warning/25"
                      )}>
                        {r.type === "sale" ? <TrendingUp className="h-5 w-5" /> : <Package className="h-5 w-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{r.type === "sale" ? "مرتجع مبيعات" : "مرتجع موردين"}</span>
                          {(r.invoiceNumber || r.purchaseNumber) && (
                            <Badge variant="secondary" className="text-xs font-bold bg-muted/50 ring-1 ring-inset ring-[var(--hairline)]">{r.invoiceNumber ?? `شراء #${r.purchaseNumber}`}</Badge>
                          )}
                          {r.status === "voided" && (
                            <Badge variant="destructive" className="text-xs">ملغى</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                          {format(new Date(r.createdAt), "yyyy/MM/dd - hh:mm a")}
                          {r.partyName && <span>• {r.partyName}</span>}
                        </div>
                      </div>
                    </div>

                    {/* القيمة والتفاصيل */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-4">
                        <div className="flex flex-col">
                          <div className="text-xs text-muted-foreground mb-0.5">قيمة المرتجع</div>
                          <div className={cn("text-numeric text-xl font-extrabold", r.type === "sale" ? "text-danger" : "text-warning", blurCls)}>
                            {fmt(r.totalAmount)} <span className="text-xs font-bold text-muted-foreground">ج.م</span>
                          </div>
                        </div>
                        {r.items && r.items.length > 0 && (
                          <div className="flex flex-col">
                            <div className="text-xs text-muted-foreground mb-0.5">الأصناف</div>
                            <div className="mt-0.5 flex flex-wrap gap-1.5">
                              {r.items.slice(0, 3).map((item: any, i: number) => (
                                <Badge key={i} variant="outline" className="text-xs py-0 px-2 bg-muted/20 border-none font-bold">
                                  {item.name} ({item.quantity})
                                </Badge>
                              ))}
                              {r.items.length > 3 && (
                                <Badge variant="outline" className="text-xs py-0 px-2 bg-muted/20 border-none font-bold">
                                  +{r.items.length - 3}
                                </Badge>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      {r.reason && <div className="mt-2 max-w-[300px] truncate text-xs text-muted-foreground">{r.reason}</div>}
                    </div>

                    {/* الإجراءات */}
                    <div className="flex items-center justify-end gap-1.5 md:opacity-70 md:transition-opacity md:group-hover:opacity-100">
                      <Button size="icon" variant="ghost" className="action-btn rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10" title="عرض التفاصيل" aria-label="عرض التفاصيل" onClick={() => setDetailsReturn(r)}>
                        <Receipt className="w-4 h-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="action-btn rounded-full text-muted-foreground hover:text-danger hover:bg-danger/10"
                        disabled={r.status === "voided"}
                        title={r.status === "voided" ? "المرتجع ملغى بالفعل" : "إلغاء المرتجع وعكس أثره"}
                        aria-label={r.status === "voided" ? "المرتجع ملغى بالفعل" : "إلغاء المرتجع وعكس أثره"}
                        onClick={async () => {
                          if (r.status === "voided") return;
                          const approved = await confirm({
                            title: "إلغاء المرتجع؟",
                            description: "سيتم عكس المخزون وحركة الخزينة المرتبطة بالمرتجع مع الاحتفاظ بسجله. هل تريد المتابعة؟",
                            confirmLabel: "إلغاء المرتجع",
                            tone: "danger",
                          });
                          if (!approved) return;
                          try {
                            await db.removeReturn(r.id);
                            setReturnRefreshKey((value) => value + 1);
                            toast.success("تم إلغاء المرتجع وعكس آثاره");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "تعذر إلغاء المرتجع");
                          }
                        }}
                      >
                        <Undo2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          {returnTotal > 0 && (
            <div className="flex items-center justify-between rounded-2xl border border-foreground/10 bg-card/50 px-4 py-3 text-sm">
              <span className="text-muted-foreground">صفحة {returnPage} من {returnPageCount}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={returnPage <= 1} onClick={() => setReturnPage((page) => page - 1)}>السابق</Button>
                <Button variant="outline" size="sm" disabled={returnPage >= returnPageCount} onClick={() => setReturnPage((page) => page + 1)}>التالي</Button>
              </div>
            </div>
          )}
        </Reveal>

      </div>
    </>
  );
}


