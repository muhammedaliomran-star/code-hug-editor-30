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
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";

export function LedgerTab() {
  const confirm = useConfirm();
  const {
    cur,
    accounts,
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

  const sourceMeta = (source: string) => {
    if (source === "invoice_downpayment") return { label: "فاتورة نقدية", className: "border-sky-500/20 text-sky-600 bg-sky-500/10" };
    if (source === "payment_installment") return { label: "تحصيل قسط", className: "border-cyan-500/20 text-cyan-600 bg-cyan-500/10" };
    if (source === "payment_voucher") return { label: "سند قبض", className: "border-emerald-500/20 text-emerald-600 bg-emerald-500/10" };
    if (source === "expense") return { label: "مصروف", className: "border-rose-500/20 text-rose-600 bg-rose-500/10" };
    if (source === "manual") return { label: "حركة يدوية", className: "border-violet-500/20 text-violet-600 bg-violet-500/10" };
    return { label: "تحويل داخلي", className: "border-amber-500/20 text-amber-600 bg-amber-500/10" };
  };

  const showDetails = (tx: (typeof filteredLedger)[number]) => {
    toast.info(`${tx.category} — ${tx.title}`, {
      description: `المبلغ: ${fmt(tx.amount)} ${cur}${tx.referenceId ? ` • المرجع: ${tx.referenceId.slice(0, 8)}` : ""}`,
    });
  };

  const handleDeleteManual = async (id: string) => {
    if (!(await confirm({ description: "هل أنت متأكد من حذف هذه الحركة اليدوية؟", tone: "danger", confirmLabel: "حذف" }))) return;
    deleteManualTransaction(id.replace("man-", ""));
    toast.success("تم حذف المعاملة اليدوية");
    refreshAll();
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

      {/* Mobile cards (Phase 4) */}
      <div className="flex flex-col gap-2 md:hidden">
        {filteredLedger.map((tx) => {
          const isPositive = tx.type === "in";
          const acc = accounts.find((a) => a.id === tx.accountId);
          return (
            <div key={tx.id} className="rounded-2xl border border-foreground/10 bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground">{tx.title}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {new Date(tx.date).toLocaleDateString("ar-EG")} • {acc?.name || "الدرج الرئيسي"}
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
                <th className="p-3.5">البيان / المعاملة</th>
                <th className="p-3.5">التصنيف والمصدر</th>
                <th className="p-3.5">الحساب / الخزينة</th>
                <th className="p-3.5 text-left">المبلغ</th>
                <th className="p-3.5 text-left">الرصيد التراكمي</th>
                <th className="p-3.5 text-center w-16">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {filteredLedger.map((tx) => {
                const isPositive = tx.type === "in";
                const acc = accounts.find((a) => a.id === tx.accountId);

                return (
                  <tr key={tx.id} className="hover:bg-muted/20 transition-colors">
                    <td className="p-3.5 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      {new Date(tx.date).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="p-3.5">
                      <div className="font-bold text-foreground">{tx.title}</div>
                    </td>
                    <td className="p-3.5">
                      <Badge variant="outline" className={cn("text-[10px] font-semibold", sourceMeta(tx.source).className)}>
                        {sourceMeta(tx.source).label}
                      </Badge>
                      <div className="text-[10px] text-muted-foreground mt-1">{tx.category}</div>
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold text-[11px] flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                        {acc?.name || "الدرج الرئيسي"}
                      </span>
                    </td>
                    <td className="p-3.5 text-left whitespace-nowrap">
                      <span
                        className={cn(
                          "text-sm font-black tabular-nums",
                          isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {isPositive ? "+" : "-"}{fmt(tx.amount)} {cur}
                      </span>
                    </td>
                    <td className="p-3.5 text-left whitespace-nowrap font-bold font-mono text-foreground">
                      {fmt(tx.runningBalance || 0)} {cur}
                    </td>
                    <td className="p-3.5 text-center">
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
    </div>
  );
}
