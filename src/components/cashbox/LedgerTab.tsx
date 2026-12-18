import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useCashbox } from "./context";
import { fmt } from "@/lib/store";
import { cn } from "@/lib/utils";
import { deleteManualTransaction } from "@/lib/cashbox-system";
import {
  Search,
  Filter,
  Printer,
  Trash2,
  Pencil,
  Calendar,
  Info,
  ChevronDown,
  ChevronUp,
  Layers,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function LedgerTab() {
  const confirm = useConfirm();
  const {
    cur,
    accounts,
    invoices,
    customers,
    paymentVouchers,
    periodStats,
    filteredLedger,
    searchQuery,
    setSearchQuery,
    dateRangeFilter,
    setDateRangeFilter,
    typeFilter,
    setTypeFilter,
    sourceFilter,
    setSourceFilter,
    operatorFilter,
    setOperatorFilter,
    openEditManualTx,
    handlePrintStatement,
    refreshAll,
  } = useCashbox();

  const operators = Array.from(new Set(filteredLedger.map((tx) => tx.performedBy || "النظام")));
  const [selectedTransaction, setSelectedTransaction] = useState<(typeof filteredLedger)[number] | null>(null);
  const [groupedView, setGroupedView] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const dateGroups = useMemo(() => {
    const groups = new Map<string, { label: string; in: number; out: number; count: number }>();
    filteredLedger.forEach((tx) => {
      const date = new Date(tx.date);
      const key = date.toISOString().slice(0, 10);
      const current = groups.get(key) || { label: date.toLocaleDateString("ar-EG", { day: "numeric", month: "long" }), in: 0, out: 0, count: 0 };
      if (tx.source.startsWith("transfer")) return;
      if (tx.type === "in") current.in += tx.amount;
      else current.out += tx.amount;
      current.count += 1;
      groups.set(key, current);
    });
    return Array.from(groups.values());
  }, [filteredLedger]);

  const transactionDetails = (tx: (typeof filteredLedger)[number]) => {
    const invoice = tx.referenceId ? invoices.find((item: any) => item.id === tx.referenceId) : undefined;
    const voucher = tx.source === "payment_voucher" && tx.referenceId
      ? paymentVouchers.find((item: any) => item.id === tx.referenceId)
      : undefined;
    const customerId = invoice?.customerId || voucher?.customerId;
    const customer = customerId ? customers.find((item: any) => item.id === customerId) : undefined;
    return { invoice, voucher, customer };
  };

  const transactionTitle = (tx: (typeof filteredLedger)[number]) => {
    const { invoice, voucher, customer } = transactionDetails(tx);
    if (tx.source === "payment_installment") {
      return `تحصيل قسط${customer?.name ? ` من ${customer.name}` : ""}${invoice?.invoiceNumber ? ` — فاتورة #${invoice.invoiceNumber}` : ""}`;
    }
    if (tx.source === "invoice_downpayment") {
      return `مقدم فاتورة${customer?.name ? ` من ${customer.name}` : ""}${invoice?.invoiceNumber ? ` — فاتورة #${invoice.invoiceNumber}` : ""}`;
    }
    if (tx.source === "payment_voucher" && (voucher?.partyName || customer?.name)) {
      return `سند قبض من ${voucher?.partyName || customer?.name}`;
    }
    return tx.title;
  };

  const transactionCustomerName = (tx: (typeof filteredLedger)[number]) => {
    const { voucher, customer } = transactionDetails(tx);
    return customer?.name || voucher?.partyName || "";
  };

  const customerGroups = useMemo(() => {
    const groups = new Map<string, { key: string; customer: string; date: string; latestDate: string; entries: (typeof filteredLedger)[number][]; inflow: number; outflow: number }>();
    const orderedLedger = [...filteredLedger].sort((a, b) => {
      const timeDifference = new Date(b.date).getTime() - new Date(a.date).getTime();
      return timeDifference || b.id.localeCompare(a.id);
    });

    orderedLedger.forEach((tx) => {
      const customer = transactionCustomerName(tx) || "حركات عامة";
      const date = new Date(tx.date);
      const dateKey = date.toISOString().slice(0, 10);
      const dateLabel = date.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
      const key = `${customer}|${dateKey}`;
      const group = groups.get(key) || { key, customer, date: dateLabel, latestDate: tx.date, entries: [], inflow: 0, outflow: 0 };
      group.entries.push(tx);
      if (new Date(tx.date).getTime() > new Date(group.latestDate).getTime()) group.latestDate = tx.date;
      if (tx.type === "in") group.inflow += tx.amount;
      else group.outflow += tx.amount;
      groups.set(key, group);
    });
    return Array.from(groups.values()).sort((a, b) => {
      const timeDifference = new Date(b.latestDate).getTime() - new Date(a.latestDate).getTime();
      return timeDifference || a.customer.localeCompare(b.customer, "ar");
    });
  }, [filteredLedger]);

  const sourceMeta = (source: string) => {
    if (source === "invoice_downpayment") return { label: "فاتورة نقدية", className: "border-sky-500/20 text-sky-600 bg-sky-500/10" };
    if (source === "payment_installment") return { label: "تحصيل قسط", className: "border-cyan-500/20 text-cyan-600 bg-cyan-500/10" };
    if (source === "payment_voucher") return { label: "سند قبض", className: "border-emerald-500/20 text-emerald-600 bg-emerald-500/10" };
    if (source === "expense") return { label: "مصروف", className: "border-rose-500/20 text-rose-600 bg-rose-500/10" };
    if (source === "manual") return { label: "حركة يدوية", className: "border-violet-500/20 text-violet-600 bg-violet-500/10" };
    return { label: "تحويل داخلي", className: "border-amber-500/20 text-amber-600 bg-amber-500/10" };
  };

  const showDetails = (tx: (typeof filteredLedger)[number]) => {
    setSelectedTransaction(tx);
  };

  const handleDeleteManual = async (id: string) => {
    if (!(await confirm({ description: "هل أنت متأكد من حذف هذه الحركة اليدوية؟", tone: "danger", confirmLabel: "حذف" }))) return;
    deleteManualTransaction(id.replace("man-", ""));
    toast.success("تم حذف المعاملة اليدوية");
    refreshAll();
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Controls and filters */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-card p-4 rounded-2xl border border-foreground/10">
        <div className="relative flex-1 w-full max-w-sm">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="البحث في الحركات أو البيان أو المبلغ..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 pr-9 text-xs rounded-xl"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
          <Select value={dateRangeFilter} onValueChange={(v: any) => setDateRangeFilter(v)}>
            <SelectTrigger className="h-9 w-32 rounded-xl text-xs font-semibold">
              <Calendar className="h-3.5 w-3.5 ml-1 opacity-60" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today" className="text-xs">اليوم</SelectItem>
              <SelectItem value="week" className="text-xs">آخر 7 أيام</SelectItem>
              <SelectItem value="month" className="text-xs">آخر 30 يوماً</SelectItem>
              <SelectItem value="all" className="text-xs">كافة الحركات</SelectItem>
            </SelectContent>
          </Select>

          <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
            <SelectTrigger className="h-9 w-32 rounded-xl text-xs font-semibold">
              <Filter className="h-3.5 w-3.5 ml-1 opacity-60" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">كافة الأنواع</SelectItem>
              <SelectItem value="in" className="text-xs text-success">وارد (مقبوضات)</SelectItem>
              <SelectItem value="out" className="text-xs text-danger">منصرف (مدفوعات)</SelectItem>
              <SelectItem value="transfer" className="text-xs text-warning">تحويلات خزن</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={(v: any) => setSourceFilter(v)}>
            <SelectTrigger className="h-9 w-36 rounded-xl text-xs font-semibold">
              <SelectValue placeholder="مصدر الحركة" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">كل المصادر</SelectItem>
              <SelectItem value="invoice_downpayment" className="text-xs">فواتير نقدية</SelectItem>
              <SelectItem value="payment_installment" className="text-xs">تحصيلات الأقساط</SelectItem>
              <SelectItem value="payment_voucher" className="text-xs">سندات القبض</SelectItem>
              <SelectItem value="expense" className="text-xs">المصروفات</SelectItem>
              <SelectItem value="manual" className="text-xs">الحركات اليدوية</SelectItem>
              <SelectItem value="transfer" className="text-xs">التحويلات الداخلية</SelectItem>
            </SelectContent>
          </Select>

          <Select value={operatorFilter} onValueChange={setOperatorFilter}>
            <SelectTrigger className="h-9 w-32 rounded-xl text-xs font-semibold">
              <SelectValue placeholder="منفذ العملية" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">كل المستخدمين</SelectItem>
              {operators.map((operator) => (
                <SelectItem key={operator} value={operator} className="text-xs">{operator}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant={groupedView ? "secondary" : "outline"}
            size="sm"
            onClick={() => setGroupedView((value) => !value)}
            className="h-9 rounded-xl text-xs font-semibold gap-1.5"
          >
            <Layers className="h-3.5 w-3.5" />
            {groupedView ? "عرض مفصل" : "تجميع حسب العميل"}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrintStatement}
            className="h-9 rounded-xl text-xs font-semibold gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            تصدير PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-foreground/10 bg-card p-4">
          <span className="block text-[10px] text-muted-foreground">عدد العمليات</span>
          <strong className="text-xl tabular-nums">{filteredLedger.length}</strong>
        </div>
        <div className="rounded-2xl border border-success/20 bg-success/5 p-4">
          <span className="block text-[10px] text-muted-foreground">إجمالي الداخل</span>
          <strong className="text-xl text-success tabular-nums">+{fmt(periodStats.inflow)} {cur}</strong>
        </div>
        <div className="rounded-2xl border border-danger/20 bg-danger/5 p-4">
          <span className="block text-[10px] text-muted-foreground">إجمالي الخارج</span>
          <strong className="text-xl text-danger tabular-nums">-{fmt(periodStats.outflow)} {cur}</strong>
        </div>
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <span className="block text-[10px] text-muted-foreground">صافي الحركة</span>
          <strong className={cn("text-xl tabular-nums", periodStats.net >= 0 ? "text-success" : "text-danger")}>
            {periodStats.net >= 0 ? "+" : ""}{fmt(periodStats.net)} {cur}
          </strong>
        </div>
      </div>

      {dateGroups.length > 1 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {dateGroups.map((group) => (
            <div key={group.label} className="min-w-[170px] rounded-xl border border-foreground/10 bg-card/70 px-4 py-3">
              <strong className="block text-xs">{group.label}</strong>
              <span className="text-[10px] text-muted-foreground">{group.count} عملية</span>
              <div className="mt-1 flex gap-3 text-[10px] tabular-nums">
                <span className="text-success">+{fmt(group.in)}</span>
                <span className="text-danger">-{fmt(group.out)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {groupedView && (
        <div className="space-y-3">
          {customerGroups.map((group) => {
            const expanded = expandedGroups.has(group.key);
            return (
              <section key={group.key} className="overflow-hidden rounded-2xl border border-foreground/10 bg-card">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="flex w-full items-center justify-between gap-4 p-4 text-right transition-colors hover:bg-primary/5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-foreground">{group.customer}</div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {group.date} • {group.entries.length} عملية
                      <span className="mr-2 text-primary">آخر حركة {new Date(group.latestDate).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-4">
                    <span className="hidden text-left text-[11px] sm:block">
                      <span className="block text-success">داخل +{fmt(group.inflow)} {cur}</span>
                      <span className="block text-danger">خارج -{fmt(group.outflow)} {cur}</span>
                    </span>
                    <span className={cn("text-base font-black tabular-nums", group.inflow - group.outflow >= 0 ? "text-success" : "text-danger")}>
                      {group.inflow - group.outflow >= 0 ? "+" : ""}{fmt(group.inflow - group.outflow)} {cur}
                    </span>
                    {expanded ? <ChevronUp className="h-4 w-4 text-primary" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                  </div>
                </button>
                {expanded && (
                  <div className="border-t border-foreground/10 divide-y divide-foreground/10">
                    {group.entries.map((tx) => {
                      const isPositive = tx.type === "in";
                      return (
                        <div key={tx.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="font-bold">{transactionTitle(tx)}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span>{new Date(tx.date).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })}</span>
                              <span>•</span>
                              <span>{accounts.find((a) => a.id === tx.accountId)?.name || "الدرج الرئيسي"}</span>
                              <Badge variant="outline" className={cn("text-[10px]", sourceMeta(tx.source).className)}>{sourceMeta(tx.source).label}</Badge>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-3 sm:justify-end">
                            <div className="text-left">
                              <div className={cn("text-lg font-black tabular-nums", isPositive ? "text-success" : "text-danger")}>
                                {isPositive ? "+" : "-"}{fmt(tx.amount)} {cur}
                              </div>
                              <div className="text-[10px] text-muted-foreground">الرصيد: {fmt(tx.runningBalance || 0)} {cur}</div>
                            </div>
                            <Button variant="outline" size="sm" className="h-9 rounded-xl text-xs" onClick={() => showDetails(tx)}>
                              تفاصيل
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
          {customerGroups.length === 0 && (
            <p className="rounded-2xl border border-foreground/10 bg-card py-12 text-center text-xs text-muted-foreground">
              لا توجد حركات مسجلة تطابق محددات البحث الحالية.
            </p>
          )}
        </div>
      )}

      {!groupedView && <>
      {/* Mobile cards (Phase 4) */}
      <div className="flex flex-col gap-2 md:hidden">
        {filteredLedger.map((tx) => {
          const isPositive = tx.type === "in";
          const acc = accounts.find((a) => a.id === tx.accountId);
          return (
            <div key={tx.id} className="rounded-2xl border border-foreground/10 bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground">{transactionTitle(tx)}</p>
                  {transactionCustomerName(tx) && (
                    <p className="mt-1 truncate text-xs font-bold text-primary">العميل: {transactionCustomerName(tx)}</p>
                  )}
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {new Date(tx.date).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })} • {acc?.name || "الدرج الرئيسي"}
                  </p>
                </div>
                <span
                  className={cn(
                    "whitespace-nowrap text-sm font-black tabular-nums",
                    isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {isPositive ? "+" : "-"}{fmt(tx.amount)} {cur}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge variant="outline" className={cn("text-[10px] font-semibold", sourceMeta(tx.source).className)}>
                    {sourceMeta(tx.source).label}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">{tx.category}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    الرصيد: {fmt(tx.runningBalance || 0)} {cur}
                  </span>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 rounded-xl text-muted-foreground hover:bg-muted"
                    onClick={() => showDetails(tx)}
                    title="تفاصيل الحركة"
                  >
                    <Info className="h-4 w-4" />
                  </Button>
                  {tx.source === "manual" && (
                    <>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 rounded-xl text-primary hover:bg-primary/10"
                      onClick={() => openEditManualTx(tx.id.replace("man-", ""))}
                      title="تعديل الحركة اليدوية"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 rounded-xl text-danger hover:bg-danger/10"
                      onClick={() => handleDeleteManual(tx.id)}
                      title="حذف"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {filteredLedger.length === 0 && (
          <p className="rounded-2xl border border-foreground/10 bg-card py-12 text-center text-xs text-muted-foreground">
            لا توجد حركات مسجلة تطابق محددات البحث الحالية.
          </p>
        )}
      </div>

      {/* Transactions Ledger Table (desktop) */}
      <div className="hidden rounded-2xl border border-foreground/10 bg-card overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-[var(--hairline)] bg-muted/40 text-muted-foreground font-bold">
                <th className="p-3.5 w-24">التاريخ والوقت</th>
                <th className="p-4">نوع العملية والبيان</th>
                <th className="p-3.5">التصنيف والمصدر</th>
                <th className="p-3.5">الحساب / الخزينة</th>
                <th className="p-3.5 text-left">المبلغ</th>
                <th className="p-4 text-left">الرصيد بعد العملية</th>
                <th className="p-3.5 text-center w-16">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {filteredLedger.map((tx) => {
                const isPositive = tx.type === "in";
                const acc = accounts.find((a) => a.id === tx.accountId);

                return (
                  <tr key={tx.id} className="hover:bg-muted/20 transition-colors">
                    <td className="p-4 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      {new Date(tx.date).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="p-4">
                      <div className="font-bold text-foreground">{transactionTitle(tx)}</div>
                      {transactionCustomerName(tx) && (
                        <div className="mt-1 text-xs font-bold text-primary">العميل: {transactionCustomerName(tx)}</div>
                      )}
                    </td>
                    <td className="p-4">
                      <Badge variant="outline" className={cn("text-[10px] font-semibold", sourceMeta(tx.source).className)}>
                        {sourceMeta(tx.source).label}
                      </Badge>
                      <div className="text-[10px] text-muted-foreground mt-1">{tx.category}</div>
                    </td>
                    <td className="p-4">
                      <span className="font-semibold text-[11px] flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                        {acc?.name || "الدرج الرئيسي"}
                      </span>
                    </td>
                    <td className="p-4 text-left whitespace-nowrap">
                      <span
                        className={cn(
                          "text-sm font-black tabular-nums",
                          isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {isPositive ? "+" : "-"}{fmt(tx.amount)} {cur}
                      </span>
                    </td>
                    <td className="p-4 text-left whitespace-nowrap font-bold font-mono text-foreground">
                      <span className="block text-sm">{fmt(tx.runningBalance || 0)} {cur}</span>
                      <span className="text-[10px] text-muted-foreground">الرصيد بعد العملية</span>
                    </td>
                    <td className="p-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 rounded-lg text-muted-foreground hover:bg-muted"
                          onClick={() => showDetails(tx)}
                          title="تفاصيل الحركة"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </Button>
                        {tx.source === "manual" && <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-lg text-primary hover:bg-primary/10"
                            onClick={() => openEditManualTx(tx.id.replace("man-", ""))}
                            title="تعديل الحركة اليدوية"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-lg text-danger hover:bg-danger/10"
                            onClick={() => handleDeleteManual(tx.id)}
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredLedger.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground text-xs">
                    لا توجد حركات مسجلة تطابق محددات البحث الحالية.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>}

      <Dialog open={!!selectedTransaction} onOpenChange={(open) => !open && setSelectedTransaction(null)}>
        <DialogContent dir="rtl" className="max-w-md">
          {selectedTransaction && (() => {
            const details = transactionDetails(selectedTransaction);
            return (
              <>
                <DialogHeader>
                  <DialogTitle>تفاصيل الحركة</DialogTitle>
                  <DialogDescription>{transactionTitle(selectedTransaction)}</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="col-span-2 rounded-xl border border-foreground/10 bg-muted/30 p-4">
                    <span className="block text-[10px] text-muted-foreground">المبلغ</span>
                    <strong className={cn("text-2xl", selectedTransaction.type === "in" ? "text-success" : "text-danger")}>
                      {selectedTransaction.type === "in" ? "+" : "-"}{fmt(selectedTransaction.amount)} {cur}
                    </strong>
                  </div>
                  <div><span className="block text-[10px] text-muted-foreground">المصدر</span><strong>{sourceMeta(selectedTransaction.source).label}</strong></div>
                  <div><span className="block text-[10px] text-muted-foreground">الحساب</span><strong>{accounts.find((a) => a.id === selectedTransaction.accountId)?.name || "الدرج الرئيسي"}</strong></div>
                  <div><span className="block text-[10px] text-muted-foreground">التاريخ والوقت</span><strong>{new Date(selectedTransaction.date).toLocaleString("ar-EG")}</strong></div>
                  <div><span className="block text-[10px] text-muted-foreground">منفذ العملية</span><strong>{selectedTransaction.performedBy || "النظام"}</strong></div>
                  {details.customer && <div><span className="block text-[10px] text-muted-foreground">العميل</span><strong>{details.customer.name}</strong></div>}
                  {details.invoice && <div><span className="block text-[10px] text-muted-foreground">رقم الفاتورة</span><strong>#{details.invoice.invoiceNumber || selectedTransaction.referenceId?.slice(0, 8)}</strong></div>}
                  {selectedTransaction.referenceId && <div><span className="block text-[10px] text-muted-foreground">رقم المرجع</span><strong className="font-mono text-xs">{selectedTransaction.referenceId}</strong></div>}
                  {(details.voucher?.description || details.invoice?.internalNote || details.invoice?.notes) && (
                    <div className="col-span-2"><span className="block text-[10px] text-muted-foreground">الملاحظات</span><p className="mt-1 text-xs">{details.voucher?.description || details.invoice?.internalNote || details.invoice?.notes}</p></div>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
