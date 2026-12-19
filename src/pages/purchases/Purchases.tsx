import { useMemo, useState, useRef, useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageHeader";
import { PageTransition } from "@/components/PageTransition";
import { Reveal } from "@/components/Reveal";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter 
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDB, db, fmt, type Purchase, type PurchasePaymentType } from "@/lib/store";
import { usePrivacy } from "@/lib/privacy";
import { 
  Truck, Search, Plus, Wallet, Banknote, CalendarDays, Eye, EyeOff, 
  Pencil, Trash2, Printer, FileText, X, ArrowUpDown, Filter, Package,
  Info, CheckCircle2, DollarSign, Receipt, Clock, Sparkles, Archive, RotateCcw,
  Download, ExternalLink, FileImage, Loader2
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useNavigate } from "@/lib/router-compat";
import { MetricCard } from "@/components/MetricCard";
import { StatTabs } from "@/components/StatTabs";
import { ActionButton } from "@/components/ActionButton";
import { DatePickerField } from "@/components/DatePickerField";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { pdfDocument, openPdfDocument, esc } from "@/lib/pdf-doc";

type FilterTab = "all" | "month" | "week" | "today" | "cash" | "credit" | "paid" | "partial" | "overdue" | "archived" | "deleted";

export function PurchasesPage() {
  const data = useDB();
  const navigate = useNavigate();
  const { privacy, toggle } = usePrivacy();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("all");

  // Dialog states
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [editPurchase, setEditPurchase] = useState<Purchase | null>(null);
  const [deletePurchaseId, setDeletePurchaseId] = useState<string | null>(null);
  const [permanentDeletePurchaseId, setPermanentDeletePurchaseId] = useState<string | null>(null);
  const [permanentDeletePurchasePin, setPermanentDeletePurchasePin] = useState("");
  const [permanentDeletePurchaseBusy, setPermanentDeletePurchaseBusy] = useState(false);
  const [paymentPurchaseId, setPaymentPurchaseId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [archivePurchaseId, setArchivePurchaseId] = useState<string | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [printPurchase, setPrintPurchase] = useState<Purchase | null>(null);

  const suppliersMap = useMemo(() => 
    new Map(data.suppliers.map(s => [s.id, s.name])),
    [data.suppliers]
  );

  // Group purchase items by purchaseId
  const itemsByPurchase = useMemo(() => {
    const map = new Map<string, typeof data.purchaseItems>();
    data.purchaseItems.forEach(it => {
      const arr = map.get(it.purchaseId) || [];
      arr.push(it);
      map.set(it.purchaseId, arr);
    });
    return map;
  }, [data.purchaseItems]);

  // Top Statistics calculations
  const stats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let totalAll = 0;
    let monthTotal = 0;
    let cashMonth = 0;
    let creditMonth = 0;
    let totalPaid = 0;
    let totalRemaining = 0;

    data.purchases.filter(p => !p.archived && !p.deleted).forEach(p => {
      totalAll += p.total;
      totalPaid += p.paidAmount ?? (p.paymentType === "cash" ? p.total : 0);
      totalRemaining += Math.max(0, p.total - (p.paidAmount ?? (p.paymentType === "cash" ? p.total : 0)));
      const d = new Date(p.purchaseDate);
      const isThisMonth = d.getMonth() === currentMonth && d.getFullYear() === currentYear;

      if (isThisMonth) {
        monthTotal += p.total;
        if (p.paymentType === "cash") {
          cashMonth += p.total;
        } else {
          creditMonth += p.total;
        }
      }
    });

    return {
      totalInvoicesCount: data.purchases.filter(p => !p.archived && !p.deleted).length,
      monthTotal,
      cashMonth,
      creditMonth,
      totalAll,
      totalPaid,
      totalRemaining,
    };
  }, [data.purchases]);

  // Filtered list
  const filteredPurchases = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const query = q.trim().toLowerCase();

    return data.purchases
      .filter((p) => {
        if (tab === "deleted" && !p.deleted) return false;
        if (tab === "archived" && (!p.archived || p.deleted)) return false;
        if (tab !== "deleted" && tab !== "archived" && (p.archived || p.deleted)) return false;
        const remaining = Math.max(0, p.total - (p.paidAmount ?? (p.paymentType === "cash" ? p.total : 0)));
        const today = new Date();
        const purchaseDate = new Date(p.purchaseDate);
        // Tab filter
        if (tab === "month") {
          const d = new Date(p.purchaseDate);
          if (d.getMonth() !== currentMonth || d.getFullYear() !== currentYear) return false;
        } else if (tab === "cash") {
          if (p.paymentType !== "cash") return false;
        } else if (tab === "credit") {
          if (p.paymentType !== "credit") return false;
        } else if (tab === "paid") {
          if (remaining > 0.005) return false;
        } else if (tab === "partial") {
          if (remaining <= 0.005 || remaining >= p.total) return false;
        } else if (tab === "overdue") {
          if (remaining <= 0.005 || !p.dueDate || new Date(p.dueDate) >= today) return false;
        } else if (tab === "today") {
          if (p.purchaseDate !== today.toISOString().slice(0, 10)) return false;
        } else if (tab === "week") {
          const weekAgo = new Date(today);
          weekAgo.setDate(today.getDate() - 7);
          if (purchaseDate < weekAgo || purchaseDate > today) return false;
        }

        // Supplier filter
        if (selectedSupplierId !== "all" && p.supplierId !== selectedSupplierId) {
          return false;
        }

        // Search filter (supplier name, notes, or item name)
        if (query) {
          const supplierName = (suppliersMap.get(p.supplierId) || "").toLowerCase();
          const notesText = (p.notes || "").toLowerCase();
          const items = itemsByPurchase.get(p.id) || [];
          const hasMatchingItem = items.some(it => it.name.toLowerCase().includes(query));

          return supplierName.includes(query) || notesText.includes(query) || hasMatchingItem;
        }

        return true;
      })
      .sort((a, b) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime());
  }, [data.purchases, q, tab, selectedSupplierId, suppliersMap, itemsByPurchase]);

  const formatExportDate = (value: string) => {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
  };

  const purchaseExportRows = () => filteredPurchases.map((p) => {
    const paid = p.paidAmount ?? (p.paymentType === "cash" ? p.total : 0);
    return { purchase: p, supplier: suppliersMap.get(p.supplierId) ?? "مورد غير معروف", date: formatExportDate(p.purchaseDate), paid, remaining: Math.max(0, p.total - paid), status: p.deleted ? "محذوفة" : p.archived ? "مؤرشفة" : p.paymentType === "cash" ? "نقدي" : "آجل" };
  });

  const exportFilteredPurchases = () => {
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["كود الفاتورة", "رقم فاتورة المورد", "المورد", "التاريخ", "الإجمالي", "المدفوع", "المتبقي", "الحالة"],
      ...purchaseExportRows().map(({ purchase: p, supplier, date, paid, remaining, status }) => [p.purchaseNumber ?? "", p.supplierInvoiceNumber ?? "", supplier, `'${date}`, p.total, paid, remaining, status]),
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `فواتير-المشتريات-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportFilteredPurchasesPdf = () => {
    const rows = purchaseExportRows();
    const body = `<h2 class="sec">فواتير المشتريات المفلترة</h2><div class="t-wrap"><table><thead><tr><th>الكود</th><th>رقم فاتورة المورد</th><th>المورد</th><th>التاريخ</th><th class="num">الإجمالي</th><th class="num">المدفوع</th><th class="num">المتبقي</th><th>الحالة</th></tr></thead><tbody>${rows.map(({ purchase: p, supplier, date, paid, remaining, status }) => `<tr><td class="num">${esc(p.purchaseNumber ?? "—")}</td><td>${esc(p.supplierInvoiceNumber ?? "—")}</td><td>${esc(supplier)}</td><td dir="ltr">${esc(date)}</td><td class="num">${esc(fmt(p.total))} ج.م</td><td class="num ok">${esc(fmt(paid))} ج.م</td><td class="num ${remaining > 0 ? "due" : "ok"}">${esc(fmt(remaining))} ج.م</td><td>${esc(status)}</td></tr>`).join("")}</tbody></table></div>`;
    const html = pdfDocument({
      docTitle: "تقرير فواتير المشتريات", badge: "تقرير مشتريات", title: "فواتير المشتريات",
      lede: `نتائج الفلترة الحالية — ${rows.length} فاتورة`,
      meta: [{ label: "تاريخ الإصدار", value: formatExportDate(new Date().toISOString().slice(0, 10)) }],
      kpis: [{ label: "عدد الفواتير", value: String(rows.length) }, { label: "الإجمالي", value: `${fmt(rows.reduce((sum, row) => sum + row.purchase.total, 0))} ج.م`, tone: "brand" }],
      body, page: "A4 landscape",
    });
    if (!openPdfDocument(html, { autoPrint: true })) toast.error("اسمح بفتح النوافذ المنبثقة لتصدير PDF");
  };

  return (
    <AppShell>
      <PageTransition>
        <div className="space-y-6">
          <PageHeader
            title="فواتير المشتريات"
            subtitle="سجل فواتير توريد البضاعة من الموردين، تفاصيل التكلفة والمخزون."
            icon={<Truck className="w-7 h-7 text-primary" />}
            action={
              <div className="flex items-center gap-2">
                <ActionButton
                  tone="surface"
                  onClick={toggle}
                  title="خصوصية الأرقام"
                  icon={privacy ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                />
                <ActionButton onClick={() => navigate("/purchases/new")} icon={<Plus className="h-4 w-4" />}>
                  فاتورة شراء جديدة
                </ActionButton>
              </div>
            }
          />

          {/* Top Statistics Bar */}
          <div className="grid auto-rows-fr grid-cols-2 gap-4 xl:grid-cols-6">
            <MetricCard
            className="h-full"
              icon={Receipt}
              label="مشتريات الشهر الحالي"
              value={stats.monthTotal}
              format={(n) => `${fmt(n)} ج.م`}
              masked={privacy}
              sub="إجمالي البضاعة الموردة هذا الشهر"
            />
            <MetricCard
            className="h-full"
              icon={Banknote}
              label="مشتريات نقدية (خزينة)"
              value={stats.cashMonth}
              tone="positive"
              format={(n) => `${fmt(n)} ج.م`}
              masked={privacy}
              sub="سُددت نقداً من الخزينة هذا الشهر"
            />
            <MetricCard
            className="h-full"
              icon={Wallet}
              label="مشتريات آجلة (مديونية)"
              value={stats.creditMonth}
              format={(n) => `${fmt(n)} ج.م`}
              masked={privacy}
              sub="أضيفت لحسابات الموردين هذا الشهر"
            />
            <MetricCard
            className="h-full"
              icon={Package}
              label="إجمالي عدد الفواتير"
              value={stats.totalInvoicesCount}
              format={(n) => String(Math.round(n))}
              sub="كل فواتير الشراء المسجلة"
            />
            <MetricCard
              className="h-full"
              icon={CheckCircle2}
              label="إجمالي المدفوع"
              value={stats.totalPaid}
              tone="positive"
              format={(n) => `${fmt(n)} ج.م`}
              masked={privacy}
              sub="المدفوع فعلياً للموردين"
            />
            <MetricCard
              className="h-full"
              icon={Clock}
              label="المتبقي للموردين"
              value={stats.totalRemaining}
              tone="warning"
              format={(n) => `${fmt(n)} ج.م`}
              masked={privacy}
              sub="إجمالي المديونية الحالية"
            />
          </div>

          {/* Filter, Search & Supplier selector bar */}
          <Reveal>
            <div className="rounded-2xl border border-border/40 bg-card p-4 space-y-3 shadow-sm">
              <div className="flex flex-col md:flex-row items-center gap-3">
                {/* Search */}
                <div className="relative flex-1 w-full">
                  <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input 
                    value={q} 
                    onChange={(e) => setQ(e.target.value)} 
                    placeholder="ابحث باسم المورد، الصنف، أو ملاحظات الفاتورة..." 
                    className="pr-10 rounded-xl h-11 bg-background text-right" 
                  />
                  {q && (
                    <button 
                      onClick={() => setQ("")}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Supplier Filter Select */}
                <div className="w-full md:w-60">
                  <Select value={selectedSupplierId} onValueChange={setSelectedSupplierId}>
                    <SelectTrigger className="h-11 rounded-xl bg-background text-right">
                      <SelectValue placeholder="كل الموردين" />
                    </SelectTrigger>
                    <SelectContent dir="rtl">
                      <SelectItem value="all">كل الموردين ({data.suppliers.length})</SelectItem>
                      {data.suppliers.map(s => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Quick Tab Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/30">
                <StatTabs
                  value={tab}
                  onChange={(v) => setTab(v as FilterTab)}
                  options={[
                    { value: "all", label: "الكل", count: data.purchases.filter(p => !p.archived && !p.deleted).length },
                    { value: "month", label: "هذا الشهر" },
                    { value: "week", label: "هذا الأسبوع" },
                    { value: "today", label: "اليوم" },
                    { value: "cash", label: "نقدي", icon: <Banknote className="w-3.5 h-3.5 text-success" /> },
                    { value: "credit", label: "آجل", icon: <Wallet className="w-3.5 h-3.5 text-warning" /> },
                    { value: "paid", label: "مدفوعة", icon: <CheckCircle2 className="w-3.5 h-3.5 text-success" /> },
                    { value: "partial", label: "جزئية", icon: <Clock className="w-3.5 h-3.5 text-warning" /> },
                    { value: "overdue", label: "متأخرة", icon: <Info className="w-3.5 h-3.5 text-danger" /> },
                    { value: "archived", label: "مؤرشفة", count: data.purchases.filter(p => p.archived && !p.deleted).length, icon: <Archive className="w-3.5 h-3.5 text-muted-foreground" /> },
                    { value: "deleted", label: "سلة المحذوفات", count: data.purchases.filter(p => p.deleted).length, icon: <Trash2 className="w-3.5 h-3.5 text-danger" /> },
                  ]}
                />

                <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium">
                  <span>عرض <span className="font-bold text-foreground">{filteredPurchases.length}</span> فاتورة</span>
                  <Button type="button" variant="outline" size="sm" onClick={exportFilteredPurchases} disabled={filteredPurchases.length === 0} className="h-8 rounded-full text-xs">
                    <Download className="me-1 h-3.5 w-3.5" /> Excel / CSV
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={exportFilteredPurchasesPdf} disabled={filteredPurchases.length === 0} className="h-8 rounded-full text-xs">
                    <FileText className="me-1 h-3.5 w-3.5" /> PDF
                  </Button>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Purchases List */}
          <Reveal delay={100}>
            <div className="space-y-3">
              {filteredPurchases.length === 0 ? (
                <div className="rounded-2xl border border-border/40 bg-card/60 px-6 py-16 text-center shadow-sm">
                  <EmptyState
                    icon={Truck}
                    title="لا توجد فواتير مطابقة للبحث أو الفلتر."
                    hint={q || tab !== "all" || selectedSupplierId !== "all" 
                      ? "جرّب تغيير خيارات البحث أو الفلترة." 
                      : "سجل أول فاتورة شراء لتبدأ بمتابعة المخزون ومديونيات الموردين."}
                  />
                  {(q || tab !== "all" || selectedSupplierId !== "all") && (
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => { setQ(""); setTab("all"); setSelectedSupplierId("all"); }}
                      className="mt-4 rounded-full"
                    >
                      إلغاء الفلترة
                    </Button>
                  )}
                </div>
              ) : (
                filteredPurchases.map((p, idx) => {
                  const items = itemsByPurchase.get(p.id) || [];
                  const supplierName = suppliersMap.get(p.supplierId) || "مورد غير معروف";
                  const totalUnits = items.reduce((s, it) => s + (it.quantity || 0), 0);

                  return (
                    <motion.div
                      key={p.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.3) }}
                      className="group rounded-2xl border border-border/50 bg-card hover:border-primary/40 hover:shadow-md transition-all duration-200 p-4 sm:p-5"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_1fr_auto] items-center gap-4 text-right">
                        {/* Supplier and Date */}
                        <div 
                          className="flex items-center gap-3.5 cursor-pointer min-w-0"
                          onClick={() => setDetailPurchase(p)}
                        >
                          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary border border-primary/20 group-hover:scale-105 transition-transform">
                            <Truck className="h-6 w-6" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-base text-foreground group-hover:text-primary transition-colors truncate">
                              {supplierName}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground">
                              {p.purchaseNumber && <span className="font-mono font-bold text-info">كود #{p.purchaseNumber}</span>}
                              {p.supplierInvoiceNumber && <span className="font-mono">فاتورة المورد: {p.supplierInvoiceNumber}</span>}
                              <span className="text-border">•</span>
                              <span className="inline-flex items-center gap-1">
                                <CalendarDays className="w-3.5 h-3.5" />
                                <span dir="ltr">{p.purchaseDate}</span>
                              </span>
                              <span className="text-border">•</span>
                              <span className="text-primary/90 font-medium">
                                {items.length} أصناف ({totalUnits} قطعة)
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Invoice Total */}
                        <div 
                          className="cursor-pointer min-w-0"
                          onClick={() => setDetailPurchase(p)}
                        >
                          <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wider mb-0.5">
                            إجمالي الفاتورة
                          </div>
                          <div className={cn("text-xl font-extrabold text-foreground tabular-nums", blurCls)}>
                            {fmt(p.total)} <span className="text-xs font-bold text-muted-foreground">ج.م</span>
                          </div>
                          {p.paymentType === "credit" && <div className="mt-1 text-xs font-bold text-warning">متبقي: {fmt(Math.max(0, (p.total || 0) - (p.paidAmount || 0)))} ج.م</div>}
                        </div>

                        {/* Payment Type & Notes snippet */}
                        <div 
                          className="cursor-pointer min-w-0"
                          onClick={() => setDetailPurchase(p)}
                        >
                          <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wider mb-0.5">
                            طريقة السداد
                          </div>
                          <div className="flex items-center gap-2">
                            {p.deleted && <Badge variant="outline" className="rounded-xl border-danger/30 bg-danger/10 text-danger px-2.5 py-1 text-xs font-bold">محذوفة</Badge>}
                            {p.archived && !p.deleted && <Badge variant="outline" className="rounded-xl border-muted-foreground/30 bg-muted/30 text-muted-foreground px-2.5 py-1 text-xs font-bold">مؤرشفة</Badge>}
                            {p.status === "draft" && <Badge variant="outline" className="rounded-xl border-info/30 bg-info/10 text-info px-2.5 py-1 text-xs font-bold">مسودة</Badge>}
                            {p.paymentType === "cash" ? (
                              <Badge variant="outline" className="gap-1 rounded-xl bg-success/10 text-success border-success/30 px-2.5 py-1 text-xs font-bold">
                                <Banknote className="w-3.5 h-3.5" /> نقدي (خزينة)
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="gap-1 rounded-xl bg-warning/10 text-warning border-warning/30 px-2.5 py-1 text-xs font-bold">
                                <Wallet className="w-3.5 h-3.5" /> آجل (مديونية)
                              </Badge>
                            )}
                          </div>
                          {p.paymentType === "credit" && p.dueDate && (
                            <div className={cn("mt-1 text-xs font-semibold", new Date(p.dueDate) < new Date() && (p.total - (p.paidAmount || 0)) > 0 ? "text-danger" : "text-muted-foreground")}>
                              الاستحقاق: <span dir="ltr">{p.dueDate}</span>
                            </div>
                          )}
                          {p.notes && (
                            <div className="text-xs text-muted-foreground truncate mt-1 max-w-[200px]" title={p.notes}>
                              «{p.notes}»
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-1.5 pt-2 md:pt-0 border-t md:border-t-0 border-border/30">
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  className="h-9 w-9 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10"
                                  onClick={() => setDetailPurchase(p)}
                                >
                                  <Eye className="w-4 h-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>عرض الأصناف والتفاصيل</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>

                          {p.status === "draft" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 rounded-full border-primary/30 text-primary hover:bg-primary/10"
                              onClick={async () => {
                                try {
                                  await db.postPurchaseDraft(p.id);
                                  toast.success("تم ترحيل المسودة وتحديث المخزون");
                                } catch (e: any) {
                                  toast.error(e.message || "تعذر ترحيل المسودة");
                                }
                              }}
                            >
                              ترحيل للمخزون
                            </Button>
                          )}

                          {!p.deleted && p.paymentType === "credit" && Math.max(0, p.total - (p.paidAmount || 0)) > 0.005 && (
                            <Button size="sm" variant="outline" className="h-9 rounded-full border-success/30 text-success hover:bg-success/10" onClick={() => { setPaymentPurchaseId(p.id); setPaymentAmount(String(Math.max(0, p.total - (p.paidAmount || 0)))); }}>
                              <DollarSign className="me-1 h-3.5 w-3.5" /> تسجيل دفعة
                            </Button>
                          )}

                          {p.deleted ? (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-primary hover:bg-primary/10" onClick={async () => {
                                    try { await db.restorePurchase(p.id); toast.success("تمت استعادة الفاتورة وإعادة تأثيرها على المخزون"); }
                                    catch (e: any) { toast.error(e.message || "تعذرت استعادة الفاتورة"); }
                                  }}><RotateCcw className="w-4 h-4" /></Button>
                                </TooltipTrigger>
                                <TooltipContent>استعادة من سلة المحذوفات</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : p.archived ? (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-primary hover:bg-primary/10" onClick={async () => {
                                    try { await db.unarchivePurchase(p.id); toast.success("تمت استعادة الفاتورة من الأرشيف"); }
                                    catch (e: any) { toast.error(e.message || "تعذرت استعادة الفاتورة"); }
                                  }}><RotateCcw className="w-4 h-4" /></Button>
                                </TooltipTrigger>
                                <TooltipContent>استعادة من الأرشيف</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10" onClick={() => { setArchivePurchaseId(p.id); setArchiveReason(""); }}><Archive className="w-4 h-4" /></Button>
                                </TooltipTrigger>
                                <TooltipContent>أرشفة الفاتورة</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}

                          {p.archived && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-danger hover:bg-danger/10" onClick={() => { setPermanentDeletePurchasePin(""); setPermanentDeletePurchaseId(p.id); }}>
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>حذف نهائي</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}

                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  className="h-9 w-9 rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/10"
                                  onClick={() => setPrintPurchase(p)}
                                >
                                  <Printer className="w-4 h-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>طباعة إيصال الفاتورة</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>

                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  className="h-9 w-9 rounded-full text-muted-foreground hover:text-warning hover:bg-warning/10"
                                  onClick={() => setEditPurchase(p)}
                                >
                                  <Pencil className="w-4 h-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>تعديل الفاتورة</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>

                          {!p.deleted ? (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-muted-foreground hover:text-danger hover:bg-danger/10" onClick={() => setDeletePurchaseId(p.id)}>
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>نقل إلى سلة المحذوفات</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-danger hover:bg-danger/10" onClick={() => setPermanentDeletePurchaseId(p.id)}>
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>حذف نهائي</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </Reveal>
        </div>

        {/* Purchase Details Modal */}
        <PurchaseDetailModal
          purchase={detailPurchase}
          supplierName={detailPurchase ? (suppliersMap.get(detailPurchase.supplierId) || "مورد غير معروف") : ""}
          items={detailPurchase ? (itemsByPurchase.get(detailPurchase.id) || []) : []}
          onClose={() => setDetailPurchase(null)}
          onEdit={(p) => { setDetailPurchase(null); setEditPurchase(p); }}
          onPrint={(p) => setPrintPurchase(p)}
          onDelete={(id) => { setDetailPurchase(null); setDeletePurchaseId(id); }}
          privacy={privacy}
        />

        {/* Edit Purchase Dialog */}
        <EditPurchaseDialog
          purchase={editPurchase}
          open={!!editPurchase}
          onClose={() => setEditPurchase(null)}
        />

        {/* Print / Export Receipt Modal */}
        <PrintPurchaseModal
          purchase={printPurchase}
          supplierName={printPurchase ? (suppliersMap.get(printPurchase.supplierId) || "مورد غير معروف") : ""}
          items={printPurchase ? (itemsByPurchase.get(printPurchase.id) || []) : []}
          onClose={() => setPrintPurchase(null)}
        />

        {/* Delete Confirmation Alert Dialog */}
        <AlertDialog open={!!deletePurchaseId} onOpenChange={(v) => { if (!v) { setDeletePurchaseId(null); setDeleteReason(""); } }}>
          <AlertDialogContent dir="rtl">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-right">حذف فاتورة الشراء؟</AlertDialogTitle>
              <AlertDialogDescription className="text-right leading-relaxed">
                سيتم عكس الكميات ونقل الفاتورة إلى سلة المحذوفات إذا كان المخزون يسمح بذلك. إذا تم بيع جزء من الأصناف، ستتم أرشفة الفاتورة بدلًا من تغيير المخزون الحالي.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-2 py-2 text-right">
              <Label>سبب الحذف (اختياري)</Label>
              <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="مثال: فاتورة مكررة" className="rounded-xl" />
            </div>
            <AlertDialogFooter className="flex-row-reverse gap-2">
              <AlertDialogCancel>إلغاء</AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  if (!deletePurchaseId) return;
                  try {
                    const result = await db.removePurchase(deletePurchaseId, deleteReason);
                    toast.success(result?.archived
                      ? "تمت أرشفة الفاتورة لأن جزءًا من مخزونها تم بيعه؛ لم يتم تغيير الكمية الحالية"
                      : "تم نقل الفاتورة إلى سلة المحذوفات وتحديث المخزون");
                  } catch (e: any) {
                    toast.error(e.message || "حدث خطأ أثناء حذف الفاتورة");
                  }
                  setDeletePurchaseId(null);
                  setDeleteReason("");
                }}
                className="bg-danger text-danger-foreground hover:bg-danger/90 font-bold"
              >
                حذف الفاتورة
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={!!permanentDeletePurchaseId} onOpenChange={(open) => { if (!open && !permanentDeletePurchaseBusy) { setPermanentDeletePurchaseId(null); setPermanentDeletePurchasePin(""); } }}>
          <AlertDialogContent dir="rtl">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-right text-danger">حذف نهائي للفواتير؟</AlertDialogTitle>
              <AlertDialogDescription className="text-right leading-relaxed">
                سيتم حذف الفاتورة ومرفقاتها وبياناتها نهائيًا من الأرشيف أو سلة المحذوفات. لا يمكن استعادتها بعد ذلك، ولن يتم الحذف إذا كانت مرتبطة بسجل يمنع ذلك.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-2 text-right">
              <Label htmlFor="permanent-purchase-delete-pin">الرقم السري للتأكيد</Label>
              <Input id="permanent-purchase-delete-pin" type="password" inputMode="numeric" autoComplete="off" value={permanentDeletePurchasePin} onChange={(event) => setPermanentDeletePurchasePin(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="أدخل الرقم السري" className="text-right tracking-[0.35em]" disabled={permanentDeletePurchaseBusy} />
            </div>
            <AlertDialogFooter className="flex-row-reverse gap-2">
              <AlertDialogCancel disabled={permanentDeletePurchaseBusy}>إلغاء</AlertDialogCancel>
              <AlertDialogAction disabled={permanentDeletePurchaseBusy || permanentDeletePurchasePin.length !== 6} onClick={async (event) => {
                event.preventDefault();
                if (!permanentDeletePurchaseId) return;
                if (permanentDeletePurchasePin !== "101099") { toast.error("الرقم السري غير صحيح"); return; }
                setPermanentDeletePurchaseBusy(true);
                try { await db.permanentlyDeletePurchase(permanentDeletePurchaseId, permanentDeletePurchasePin); toast.success("تم حذف الفاتورة نهائيًا"); setPermanentDeletePurchaseId(null); setPermanentDeletePurchasePin(""); }
                catch (e: any) { toast.error(e.message || "تعذر الحذف النهائي"); }
                finally { setPermanentDeletePurchaseBusy(false); }
              }} className="bg-danger text-danger-foreground hover:bg-danger/90 font-bold">حذف نهائي</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Dialog open={!!paymentPurchaseId} onOpenChange={(open) => { if (!open) { setPaymentPurchaseId(null); setPaymentAmount(""); } }}>
          <DialogContent dir="rtl" className="sm:max-w-sm">
            <DialogHeader className="text-right"><DialogTitle>تسجيل دفعة للمورد</DialogTitle><DialogDescription>لن يسمح النظام بدفعة أكبر من المتبقي على الفاتورة.</DialogDescription></DialogHeader>
            <div className="space-y-2 py-2 text-right"><Label>مبلغ الدفعة (ج.م)</Label><Input type="number" min="0" step="any" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} className="rounded-xl font-mono" /></div>
            <DialogFooter className="flex-row-reverse gap-2"><Button variant="outline" onClick={() => { setPaymentPurchaseId(null); setPaymentAmount(""); }}>إلغاء</Button><Button className="bg-success text-success-foreground" onClick={async () => { if (!paymentPurchaseId) return; try { await db.recordPurchasePayment(paymentPurchaseId, Number(paymentAmount)); toast.success("تم تسجيل الدفعة وتحديث المتبقي"); setPaymentPurchaseId(null); setPaymentAmount(""); } catch (e: any) { toast.error(e.message || "تعذر تسجيل الدفعة"); } }}>حفظ الدفعة</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!archivePurchaseId} onOpenChange={(open) => { if (!open) { setArchivePurchaseId(null); setArchiveReason(""); } }}>
          <DialogContent dir="rtl" className="sm:max-w-md">
            <DialogHeader className="text-right">
              <DialogTitle>أرشفة فاتورة الشراء؟</DialogTitle>
              <DialogDescription>ستختفي الفاتورة من العرض التشغيلي، لكنها ستبقى محفوظة في التقارير ويمكن استعادتها لاحقًا.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              <Label>سبب الأرشفة (اختياري)</Label>
              <Input value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} placeholder="مثال: فاتورة قديمة أو مكررة" className="rounded-xl" />
            </div>
            <DialogFooter className="flex-row-reverse gap-2">
              <Button variant="outline" onClick={() => { setArchivePurchaseId(null); setArchiveReason(""); }}>إلغاء</Button>
              <Button className="gap-2 bg-primary text-primary-foreground" onClick={async () => {
                if (!archivePurchaseId) return;
                try { await db.archivePurchase(archivePurchaseId, archiveReason); toast.success("تمت أرشفة الفاتورة ويمكن استعادتها من تبويب المؤرشفة"); setArchivePurchaseId(null); setArchiveReason(""); }
                catch (e: any) { toast.error(e.message || "تعذرت أرشفة الفاتورة"); }
              }}><Archive className="h-4 w-4" /> أرشفة الفاتورة</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </PageTransition>
    </AppShell>
  );
}

/* Detailed modal for viewing invoice items and costs */
function PurchaseDetailModal({
  purchase, supplierName, items, onClose, onEdit, onPrint, onDelete, privacy
}: {
  purchase: Purchase | null;
  supplierName: string;
  items: Array<{ id: string; name: string; unitCost: number; quantity: number }>;
  onClose: () => void;
  onEdit: (p: Purchase) => void;
  onPrint: (p: Purchase) => void;
  onDelete: (id: string) => void;
  privacy: boolean;
}) {
  if (!purchase) return null;
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const totalUnits = items.reduce((s, it) => s + it.quantity, 0);

  return (
    <Dialog open={!!purchase} onOpenChange={(v) => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-right">
          <div className="flex items-center justify-between">
            <Badge variant="outline" className={cn(
              "px-3 py-1 text-xs font-bold rounded-xl",
              purchase.paymentType === "cash" 
                ? "bg-success/10 text-success border-success/30" 
                : "bg-warning/10 text-warning border-warning/30"
            )}>
              {purchase.paymentType === "cash" ? "مسددة نقداً (خزينة)" : "آجلة (مديونية مورد)"}
            </Badge>
            <DialogTitle className="text-lg font-bold text-foreground">
              فاتورة شراء بضاعة {purchase.purchaseNumber ? `#${purchase.purchaseNumber}` : ""}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            المورد: <span className="font-bold text-foreground">{supplierName}</span> — تاريخ الفاتورة: <span dir="ltr" className="font-mono">{purchase.purchaseDate}</span>
            {purchase.supplierInvoiceNumber && <> — رقم المورد: <span className="font-mono font-bold">{purchase.supplierInvoiceNumber}</span></>}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-right mt-2">
          {/* Summary Box */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 py-1 text-center divide-x divide-x-reverse divide-border/40">
            <div>
              <div className="text-[11px] text-muted-foreground font-semibold">إجمالي الفاتورة</div>
              <div className={cn("text-lg font-black text-primary mt-0.5", blurCls)}>
                {fmt(purchase.total)} ج.م
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground font-semibold">عدد الأصناف</div>
              <div className="text-lg font-black text-foreground mt-0.5">
                {items.length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground font-semibold">إجمالي القطع</div>
              <div className="text-lg font-black text-foreground mt-0.5">
                {totalUnits}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground font-semibold">المتبقي</div>
              <div className={cn("text-lg font-black text-warning mt-0.5", blurCls)}>
                {fmt(Math.max(0, purchase.total - (purchase.paidAmount ?? (purchase.paymentType === "cash" ? purchase.total : 0))))} ج.م
              </div>
            </div>
          </div>

          {/* Items Table */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              بيان الأصناف المشتراة وتكلفة الوحدة
            </Label>
            <div className="rounded-xl border border-border/50 overflow-hidden">
              <table className="w-full text-xs text-right">
                <thead className="bg-foreground/[0.04] text-muted-foreground font-bold border-b border-border/40">
                  <tr>
                    <th className="p-3">#</th>
                    <th className="p-3">اسم الصنف</th>
                    <th className="p-3 text-center">سعر التكلفة</th>
                    <th className="p-3 text-center">الكمية</th>
                    <th className="p-3 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">
                        لا توجد تفاصيل أصناف محفوظة لهذه الفاتورة
                      </td>
                    </tr>
                  ) : (
                    items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-foreground/[0.02]">
                        <td className="p-3 text-muted-foreground">{idx + 1}</td>
                        <td className="p-3 font-semibold text-foreground">{it.name}</td>
                        <td className={cn("p-3 text-center font-mono tabular-nums", blurCls)}>
                          {fmt(it.unitCost)} ج.م
                        </td>
                        <td className="p-3 text-center font-mono font-bold">
                          {it.quantity}
                        </td>
                        <td className={cn("p-3 text-left font-bold font-mono tabular-nums text-foreground", blurCls)}>
                          {fmt(it.unitCost * it.quantity)} ج.م
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-foreground/[0.03] border-t border-border/40 font-bold">
                  <tr>
                    <td colSpan={4} className="p-3 text-left">الإجمالي الكلي:</td>
                    <td className={cn("p-3 text-left font-mono font-black text-sm text-primary", blurCls)}>
                      {fmt(purchase.total)} ج.م
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Notes if any */}
          {purchase.notes && (
            <div className="py-1 text-xs border-t border-border/40">
              <span className="font-bold text-foreground">ملاحظات / مرجع: </span>
              <span className="text-muted-foreground">{purchase.notes}</span>
            </div>
          )}

          <PurchaseAttachments attachmentPath={purchase.attachmentPath} attachments={purchase.attachments} />
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 pt-3 border-t border-border/40 mt-3">
          <div className="flex items-center gap-2">
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => onPrint(purchase)}
              className="rounded-xl gap-1 text-xs"
            >
              <Printer className="w-3.5 h-3.5" /> طباعة إيصال
            </Button>
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => onEdit(purchase)}
              className="rounded-xl gap-1 text-xs text-warning hover:bg-warning/10 hover:text-warning"
            >
              <Pencil className="w-3.5 h-3.5" /> تعديل
            </Button>
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => onDelete(purchase.id)}
              className="rounded-xl gap-1 text-xs text-danger hover:bg-danger/10 hover:text-danger"
            >
              <Trash2 className="w-3.5 h-3.5" /> حذف
            </Button>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose} className="rounded-xl text-xs">
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PurchaseAttachments({ attachmentPath, attachments }: { attachmentPath?: string | null; attachments?: Purchase["attachments"] }) {
  const [urls, setUrls] = useState<Array<{ path: string; url: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const normalizedPaths = (attachments ?? []).map((attachment) => attachment.storagePath).filter(Boolean);
    const paths = normalizedPaths.length ? normalizedPaths : (attachmentPath || "").split("|").map((path) => path.trim()).filter(Boolean);
    setUrls([]);
    setError(false);
    if (!paths.length) return () => { active = false; };
    setLoading(true);
    Promise.all(paths.map(async (path) => {
      const result = await supabase.storage.from("purchase-invoices").createSignedUrl(path, 60 * 60);
      if (result.error || !result.data?.signedUrl) throw result.error || new Error("تعذر إنشاء رابط المرفق");
      return { path, url: result.data.signedUrl };
    })).then((next) => {
      if (active) setUrls(next);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attachmentPath, attachments]);

  if (!attachmentPath && !(attachments?.length)) return null;
  const isPdf = (path: string) => /\.pdf$/i.test(path);

  return (
    <div className="space-y-3 border-t border-border/40 pt-3 text-right">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold inline-flex items-center gap-2"><FileImage className="h-4 w-4 text-info" /> صورة / ملف الفاتورة الورقية</span>
        <span className="text-[11px] text-muted-foreground">{urls.length || attachments?.length || attachmentPath?.split("|").filter(Boolean).length || 0} مرفق</span>
      </div>
      {loading && <div className="flex items-center justify-center gap-2 rounded-xl border border-info/20 bg-info/5 px-3 py-5 text-xs text-info"><Loader2 className="h-4 w-4 animate-spin" /> جارٍ تجهيز المعاينة...</div>}
      {error && <div className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-3 text-xs text-danger">تعذر فتح المرفق. تأكد من تطبيق سياسات Storage الخاصة بفواتير الشراء.</div>}
      {urls.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
        {urls.map(({ path, url }) => (
          <div key={path} className="overflow-hidden rounded-xl border border-border/50 bg-background/40">
            {isPdf(path) ? (
              <div className="flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground"><FileText className="h-10 w-10 text-info" /><span className="max-w-full truncate px-3 text-xs">{path.split("/").pop()}</span></div>
            ) : (
              <img src={url} alt="صورة الفاتورة الورقية" className="h-40 w-full object-contain bg-black/10" />
            )}
            <div className="flex items-center justify-between border-t border-border/40 px-2 py-2">
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" /> فتح</a>
              <a href={url} download className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground"><Download className="h-3.5 w-3.5" /> تحميل</a>
            </div>
          </div>
        ))}
      </div>}
    </div>
  );
}

/* Edit Purchase Dialog */
function EditPurchaseDialog({
  purchase, open, onClose
}: {
  purchase: Purchase | null;
  open: boolean;
  onClose: () => void;
}) {
  const data = useDB();
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState("");
  const [paymentType, setPaymentType] = useState<PurchasePaymentType>("cash");
  const [notes, setNotes] = useState("");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [taxAmount, setTaxAmount] = useState("");
  const [shippingAmount, setShippingAmount] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState<Array<{ id: string; name: string; unitCost: string; quantity: string; unit: string; batchNumber: string; expiryDate: string }>>([]);
  const [busy, setBusy] = useState(false);

  // Initialize form on open
  useMemo(() => {
    if (purchase && open) {
      setSupplierId(purchase.supplierId);
      setDate(purchase.purchaseDate);
      setPaymentType(purchase.paymentType);
      setNotes(purchase.notes || "");
      setSupplierInvoiceNumber(purchase.supplierInvoiceNumber || "");
      setDiscountAmount(String(purchase.discountAmount ?? 0));
      setTaxAmount(String(purchase.taxAmount ?? 0));
      setShippingAmount(String(purchase.shippingAmount ?? 0));
      setPaidAmount(String(purchase.paidAmount ?? (purchase.paymentType === "cash" ? purchase.total : 0)));
      setDueDate(purchase.dueDate || "");

      const existingItems = data.purchaseItems
        .filter(it => it.purchaseId === purchase.id)
        .map(it => ({
          id: crypto.randomUUID(),
          name: it.name,
          unitCost: String(it.unitCost),
          quantity: String(it.quantity),
          unit: it.unit || "قطعة",
          batchNumber: it.batchNumber || "",
          expiryDate: it.expiryDate || "",
        }));

      setItems(existingItems.length > 0 ? existingItems : [{
        id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1", unit: "قطعة", batchNumber: "", expiryDate: ""
      }]);
    }
  }, [purchase, open, data.purchaseItems]);

  const subtotal = useMemo(() =>
    items.reduce((sum, it) => sum + (Number(it.unitCost) || 0) * (Number(it.quantity) || 0), 0),
    [items]
  );
  const total = Math.max(0, subtotal - (Number(discountAmount) || 0) + (Number(taxAmount) || 0) + (Number(shippingAmount) || 0));

  const addItem = () => {
    setItems([...items, { id: crypto.randomUUID(), name: "", unitCost: "", quantity: "1", unit: "قطعة", batchNumber: "", expiryDate: "" }]);
  };

  const removeItem = (id: string) => {
    if (items.length === 1) return;
    setItems(items.filter(it => it.id !== id));
  };

  const updateItem = (id: string, patch: Partial<{ name: string; unitCost: string; quantity: string; unit: string; batchNumber: string; expiryDate: string }>) => {
    setItems(items.map(it => it.id === id ? { ...it, ...patch } : it));
  };

  const handleSave = async () => {
    if (!purchase) return;
    if (!supplierId) {
      toast.error("يرجى اختيار المورد");
      return;
    }
    const validItems = items.filter(it => it.name.trim() && Number(it.unitCost) > 0 && Number(it.quantity) > 0);
    if (validItems.length === 0) {
      toast.error("أضف صنفاً واحداً على الأقل بسعر وكمية صحيحة");
      return;
    }
    if ((Number(discountAmount) || 0) > subtotal) {
      toast.error("الخصم لا يمكن أن يتجاوز إجمالي الأصناف");
      return;
    }
    const paid = paymentType === "cash" ? total : (Number(paidAmount) || 0);
    if (paid > total) {
      toast.error("المبلغ المدفوع لا يمكن أن يتجاوز إجمالي الفاتورة");
      return;
    }
    if (paymentType === "credit" && paid < total && !dueDate) {
      toast.error("حدد تاريخ الاستحقاق للفواتير الآجلة");
      return;
    }

    setBusy(true);
    try {
      await db.updatePurchase(purchase.id, {
        supplierId,
        total,
        paymentType,
        purchaseDate: date,
        notes: notes.trim() || null,
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || null,
        dueDate: dueDate || null,
        paidAmount: paid,
        subtotal,
        discountAmount: Number(discountAmount) || 0,
        taxAmount: Number(taxAmount) || 0,
        shippingAmount: Number(shippingAmount) || 0,
        items: validItems.map(it => ({
          name: it.name.trim(),
          unitCost: Number(it.unitCost),
          quantity: Number(it.quantity),
          unit: it.unit || "قطعة",
          batchNumber: it.batchNumber.trim() || null,
          expiryDate: it.expiryDate || null,
        }))
      });

      toast.success("تم تحديث فاتورة الشراء والمخزون بنجاح");
      onClose();
    } catch (e: any) {
      toast.error(e.message || "حدث خطأ أثناء تعديل الفاتورة");
    } finally {
      setBusy(false);
    }
  };

  if (!purchase) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-right">
          <DialogTitle className="text-lg font-bold">تعديل فاتورة الشراء</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            تعديل الأصناف يحدّث أرصدة المخزون تلقائياً ويضبط التكلفة.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-right">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold">المورد</Label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger className="h-10 rounded-xl">
                  <SelectValue placeholder="اختر المورد..." />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {data.suppliers.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">تاريخ الفاتورة</Label>
              <DatePickerField value={date} onChange={setDate} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold">رقم فاتورة المورد</Label>
              <Input value={supplierInvoiceNumber} onChange={(e) => setSupplierInvoiceNumber(e.target.value)} className="h-10 rounded-xl" placeholder="اختياري" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">تاريخ الاستحقاق</Label>
              <DatePickerField value={dueDate} onChange={setDueDate} disabled={paymentType === "cash"} />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold">طريقة الدفع</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentType("cash")}
                className={cn(
                  "py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5",
                  paymentType === "cash" 
                    ? "border-success bg-success/10 text-success" 
                    : "border-border text-muted-foreground hover:bg-foreground/[0.04]"
                )}
              >
                <Banknote className="w-3.5 h-3.5" /> نقدي (خزينة)
              </button>
              <button
                type="button"
                onClick={() => setPaymentType("credit")}
                className={cn(
                  "py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5",
                  paymentType === "credit" 
                    ? "border-warning bg-warning/10 text-warning" 
                    : "border-border text-muted-foreground hover:bg-foreground/[0.04]"
                )}
              >
                <Wallet className="w-3.5 h-3.5" /> آجل (مديونية)
              </button>
            </div>
          </div>

          {/* Line items */}
          <div className="space-y-2 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between">
              <Button type="button" size="sm" variant="outline" onClick={addItem} className="h-8 rounded-full text-xs">
                <Plus className="w-3.5 h-3.5 me-1" /> إضافة صنف
              </Button>
              <Label className="text-xs font-bold">الأصناف ({items.length})</Label>
            </div>

            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={it.id} className="p-3 rounded-xl border border-border/50 bg-foreground/[0.02] space-y-2">
                  <div className="flex items-center justify-between">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      onClick={() => removeItem(it.id)}
                      disabled={items.length === 1}
                      className="h-6 w-6 text-muted-foreground hover:text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                    <span className="text-[11px] font-bold text-muted-foreground">صنف #{idx + 1}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-1">
                      <Label className="text-[11px] text-muted-foreground">اسم الصنف</Label>
                      <Input 
                        value={it.name} 
                        onChange={(e) => updateItem(it.id, { name: e.target.value })} 
                        className="h-9 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] text-muted-foreground">سعر التكلفة</Label>
                      <Input 
                        type="number" 
                        value={it.unitCost} 
                        onChange={(e) => updateItem(it.id, { unitCost: e.target.value })} 
                        className="h-9 rounded-lg text-xs font-mono text-right"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] text-muted-foreground">الكمية</Label>
                      <Input 
                        type="number" 
                        value={it.quantity} 
                        onChange={(e) => updateItem(it.id, { quantity: e.target.value })} 
                        className="h-9 rounded-lg text-xs font-mono text-right"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div><Label className="text-[11px] text-muted-foreground">الوحدة</Label><Input value={it.unit} onChange={(e) => updateItem(it.id, { unit: e.target.value })} className="h-9 rounded-lg text-xs" /></div>
                    <div><Label className="text-[11px] text-muted-foreground">رقم التشغيلة</Label><Input value={it.batchNumber} onChange={(e) => updateItem(it.id, { batchNumber: e.target.value })} className="h-9 rounded-lg text-xs" /></div>
                    <div><Label className="text-[11px] text-muted-foreground">تاريخ الانتهاء</Label><DatePickerField value={it.expiryDate} onChange={(value) => updateItem(it.id, { expiryDate: value })} /></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-border/40 pt-3">
            <div><Label className="text-[11px] text-muted-foreground">الخصم</Label><Input type="number" min="0" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} className="h-9 rounded-lg text-xs" /></div>
            <div><Label className="text-[11px] text-muted-foreground">الضريبة</Label><Input type="number" min="0" value={taxAmount} onChange={(e) => setTaxAmount(e.target.value)} className="h-9 rounded-lg text-xs" /></div>
            <div><Label className="text-[11px] text-muted-foreground">الشحن</Label><Input type="number" min="0" value={shippingAmount} onChange={(e) => setShippingAmount(e.target.value)} className="h-9 rounded-lg text-xs" /></div>
            <div><Label className="text-[11px] text-muted-foreground">المدفوع</Label><Input type="number" min="0" value={paymentType === "cash" ? total : paidAmount} onChange={(e) => setPaidAmount(e.target.value)} disabled={paymentType === "cash"} className="h-9 rounded-lg text-xs" /></div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold">ملاحظات</Label>
            <Input 
              value={notes} 
              onChange={(e) => setNotes(e.target.value)} 
              className="h-9 rounded-xl text-xs"
            />
          </div>

          <div className="p-3 rounded-xl bg-foreground/[0.04] flex items-center justify-between text-xs font-bold">
            <span className="text-primary text-base font-black font-mono">{fmt(total)} ج.م</span>
            <span>إجمالي الفاتورة الجديد:</span>
          </div>
        </div>

        <DialogFooter className="pt-3 border-t border-border/40">
          <Button onClick={handleSave} disabled={busy} className="w-full rounded-xl font-bold bg-primary">
            حفظ التعديلات
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* Printable Purchase Invoice Voucher Modal */
function PrintPurchaseModal({
  purchase, supplierName, items, onClose
}: {
  purchase: Purchase | null;
  supplierName: string;
  items: Array<{ id: string; name: string; unitCost: number; quantity: number }>;
  onClose: () => void;
}) {
  if (!purchase) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={!!purchase} onOpenChange={(v) => !v && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="text-right">
          <DialogTitle className="text-lg font-bold">معاينة وطباعة إيصال الشراء</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            إيصال رسمي لاستلام بضاعة ومطابقة الفاتورة الورقية للمورد.
          </DialogDescription>
        </DialogHeader>

        {/* Printable Area */}
        <div id="printable-purchase-voucher" className="p-6 rounded-2xl border border-border/80 bg-card text-foreground space-y-4 text-right print:m-0 print:border-none print:shadow-none">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border/60 pb-3">
            <div>
              <div className="text-xl font-black tracking-tight text-primary">سِجلّي</div>
              <div className="text-[11px] text-muted-foreground font-medium">سند توريد واستلام بضاعة</div>
            </div>
            <div className="text-left text-xs font-mono">
              <div className="font-bold">رقم الفاتورة: #{purchase.id.slice(0, 8)}</div>
              <div className="text-muted-foreground">{purchase.purchaseDate}</div>
            </div>
          </div>

          {/* Supplier Info */}
          <div className="grid grid-cols-2 gap-3 text-xs py-1 border-t border-border/40">
            <div>
              <span className="text-muted-foreground">المورد: </span>
              <span className="font-bold text-foreground">{supplierName}</span>
            </div>
            <div>
              <span className="text-muted-foreground">طريقة السداد: </span>
              <span className="font-bold text-foreground">
                {purchase.paymentType === "cash" ? "نقدي (من الخزينة)" : "آجل (حساب مديونية)"}
              </span>
            </div>
          </div>

          {/* Table */}
          <table className="w-full text-xs text-right border border-border/60 rounded-xl overflow-hidden">
            <thead className="bg-foreground/[0.05] font-bold text-muted-foreground">
              <tr>
                <th className="p-2 border-b border-border/40">#</th>
                <th className="p-2 border-b border-border/40">الصنف</th>
                <th className="p-2 border-b border-border/40 text-center">سعر الوحدة</th>
                <th className="p-2 border-b border-border/40 text-center">الكمية</th>
                <th className="p-2 border-b border-border/40 text-left">الإجمالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {items.map((it, i) => (
                <tr key={it.id || i}>
                  <td className="p-2 text-muted-foreground">{i + 1}</td>
                  <td className="p-2 font-semibold">{it.name}</td>
                  <td className="p-2 text-center font-mono">{fmt(it.unitCost)} ج.م</td>
                  <td className="p-2 text-center font-mono font-bold">{it.quantity}</td>
                  <td className="p-2 text-left font-mono font-bold">{fmt(it.unitCost * it.quantity)} ج.م</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-foreground/[0.04] border-t-2 border-border font-bold">
              <tr>
                <td colSpan={4} className="p-2.5 text-left">الإجمالي المستحق:</td>
                <td className="p-2.5 text-left font-mono text-sm text-primary">{fmt(purchase.total)} ج.م</td>
              </tr>
            </tfoot>
          </table>

          {purchase.notes && (
            <div className="text-xs text-muted-foreground pt-1">
              <span className="font-semibold text-foreground">ملاحظات: </span>
              {purchase.notes}
            </div>
          )}

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-6 pt-6 border-t border-border/40 text-xs text-center">
            <div className="space-y-6">
              <div className="text-muted-foreground font-semibold">توقيع المستلم (المحل)</div>
              <div className="border-b border-dashed border-border/80 w-3/4 mx-auto" />
            </div>
            <div className="space-y-6">
              <div className="text-muted-foreground font-semibold">توقيع المورد / المندوب</div>
              <div className="border-b border-dashed border-border/80 w-3/4 mx-auto" />
            </div>
          </div>
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 pt-3 border-t border-border/40">
          <Button onClick={handlePrint} className="rounded-xl font-bold gap-2 bg-primary text-primary-foreground">
            <Printer className="w-4 h-4" /> طباعة الآن
          </Button>
          <Button variant="outline" onClick={onClose} className="rounded-xl">
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default PurchasesPage;
