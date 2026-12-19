import { useState, useMemo, useEffect } from "react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Banknote,
  CreditCard,
  CheckCircle,
  MessageCircle,
  Receipt,
  Sparkles,
  ArrowDownLeft,
  CalendarDays,
  Clock3,
} from "lucide-react";
import { db, fmt, type Customer, type Invoice, type DBState } from "@/lib/store";
import { getCustomerCode } from "@/lib/customer-utils";
import { toArabicDigits } from "@/lib/arabic-digits";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { DatePickerField } from "@/components/DatePickerField";

const localDateValue = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const LEGACY_MONTHLY_INSTALLMENT = 500;

interface QuickPayCustomerDialogProps {
  customer: Customer | null;
  invoices: Invoice[];
  balance: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function QuickPayCustomerDialog({
  customer,
  invoices,
  balance,
  open,
  onOpenChange,
}: QuickPayCustomerDialogProps) {
  const confirm = useConfirm();
  const customerId = customer?.id;

  const openInvoices = useMemo(
    () =>
      !customerId
        ? []
        : invoices
            .filter((i) => i.customerId === customerId && (i.paid || 0) < i.total)
            .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [invoices, customerId],
  );

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>("auto");
  const [amount, setAmount] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>("cash");
  const [notes, setNotes] = useState<string>("");
  const [paymentDate, setPaymentDate] = useState(() => localDateValue(new Date()));
  const [paymentTime, setPaymentTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [legacyInstallments, setLegacyInstallments] = useState<any[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const now = new Date();
    setPaymentDate(localDateValue(now));
    setPaymentTime(now.toTimeString().slice(0, 5));
    setSelectedInvoiceId("auto");
  }, [open]);

  useEffect(() => {
    if (!open || !customerId) {
      setLegacyInstallments([]);
      return;
    }
    let cancelled = false;
    db.getCustomerAccountDetails(customerId)
      .then(async (details) => {
        let rows = details.legacyInstallments ?? [];
        if (details.customer.openingBalance > 0 && rows.length === 0) {
          await db.ensureCustomerLegacyInstallmentSchedule(customerId, LEGACY_MONTHLY_INSTALLMENT);
          rows = (await db.getCustomerAccountDetails(customerId)).legacyInstallments ?? [];
        }
        if (!cancelled) setLegacyInstallments(rows.filter((row: any) => row.remainingAmount > 0));
      })
      .catch(() => { if (!cancelled) setLegacyInstallments([]); });
    return () => { cancelled = true; };
  }, [open, customerId]);

  // Derive suggested installment amount if available
  const suggestedMonthly = useMemo(() => {
    const activeInv = openInvoices.find((i) => i.monthlyInstallment > 0);
    return activeInv ? activeInv.monthlyInstallment : 0;
  }, [openInvoices]);

  const paidAt = useMemo(() => {
    const localDate = new Date(`${paymentDate}T${paymentTime}:00`);
    return Number.isNaN(localDate.getTime()) ? new Date().toISOString() : localDate.toISOString();
  }, [paymentDate, paymentTime]);

  if (!customer) return null;

  const numAmount = Number(amount) || 0;
  const newBalance = Math.max(0, balance - numAmount);

  const handleQuickAmount = (val: number) => {
    setAmount(String(Math.round(val)));
  };

  const voucherPaymentMethod = paymentMethod === "cash"
    ? "cash"
    : paymentMethod === "vodafone"
      ? "vodafone_cash"
      : paymentMethod === "instapay"
        ? "bank_transfer"
        : "bank_transfer";

  const handleSubmit = async () => {
    if (!numAmount || numAmount <= 0) {
      toast.error("يرجى إدخال مبلغ دفع صحيح");
      return;
    }
    if (numAmount > balance + 0.01) {
      toast.error("مبلغ الدفعة أكبر من الرصيد المستحق على العميل");
      return;
    }

    setIsSubmitting(true);
    try {
      let remainingToAllocate = numAmount;
      let recordedAmount = 0;

      if (selectedInvoiceId !== "auto") {
        const target = openInvoices.find((i) => i.id === selectedInvoiceId);
        if (target) {
          const invRem = Math.max(0, target.total - target.paid);
          const payAmt = Math.min(remainingToAllocate, invRem);
          await db.recordInvoicePaymentWithVoucher({
            invoiceId: target.id,
            customerId: customer.id,
            amount: payAmt,
            paidAt,
            paymentMethod: voucherPaymentMethod,
            description: notes || `تحصيل دفعة - كود العميل ${getCustomerCode(customer)}`,
          });
          recordedAmount += payAmt;
        } else if (selectedInvoiceId.startsWith("legacy:")) {
          const installmentId = selectedInvoiceId.slice("legacy:".length);
          const installment = legacyInstallments.find((row) => row.id === installmentId);
          if (!installment) throw new Error("القسط القديم غير موجود أو تم سداده");
          const payAmt = Math.min(remainingToAllocate, installment.remainingAmount);
          await db.recordLegacyInstallmentPaymentWithVoucher({
            installmentId,
            customerId: customer.id,
            amount: payAmt,
            paidDate: paymentDate,
            paymentMethod: voucherPaymentMethod,
            notes: notes || `سداد قسط قديم · وقت السداد ${paymentTime}`,
          });
          recordedAmount += payAmt;
        }
      } else if (openInvoices.length > 0) {
        // Auto distribute across oldest unpaid invoices
        for (const inv of openInvoices) {
          if (remainingToAllocate <= 0) break;
          const invRem = Math.max(0, inv.total - inv.paid);
          if (invRem > 0) {
            const payAmt = Math.min(remainingToAllocate, invRem);
            await db.recordInvoicePaymentWithVoucher({
              invoiceId: inv.id,
              customerId: customer.id,
              amount: payAmt,
              paidAt,
              paymentMethod: voucherPaymentMethod,
              description: notes || `تحصيل دفعة - كود العميل ${getCustomerCode(customer)}`,
            });
            remainingToAllocate -= payAmt;
            recordedAmount += payAmt;
          }
        }
        if (remainingToAllocate > 0) {
          for (const installment of legacyInstallments) {
            if (remainingToAllocate <= 0) break;
            const payAmt = Math.min(remainingToAllocate, installment.remainingAmount);
            if (payAmt <= 0) continue;
            await db.recordLegacyInstallmentPaymentWithVoucher({
              installmentId: installment.id,
              customerId: customer.id,
              amount: payAmt,
              paidDate: paymentDate,
              paymentMethod: voucherPaymentMethod,
              notes: notes || `سداد قسط قديم · وقت السداد ${paymentTime}`,
            });
            remainingToAllocate -= payAmt;
            recordedAmount += payAmt;
          }
        }
      } else if (legacyInstallments.length > 0) {
        for (const installment of legacyInstallments) {
          if (remainingToAllocate <= 0) break;
          const payAmt = Math.min(remainingToAllocate, installment.remainingAmount);
          if (payAmt <= 0) continue;
          await db.recordLegacyInstallmentPaymentWithVoucher({
            installmentId: installment.id,
            customerId: customer.id,
            amount: payAmt,
            paidDate: paymentDate,
            paymentMethod: voucherPaymentMethod,
            notes: notes || `سداد قسط قديم · وقت السداد ${paymentTime}`,
          });
          remainingToAllocate -= payAmt;
          recordedAmount += payAmt;
        }
      }

      if (recordedAmount <= 0 && selectedInvoiceId === "auto" && balance > 0) {
        // A customer may have an opening/legacy balance without an invoice or
        // generated legacy-installment rows. In that case record a standalone
        // customer receipt so the balance and treasury both update correctly.
        await db.addPaymentVoucher({
          customerId: customer.id,
          supplierId: null,
          paymentId: null,
          amount: numAmount,
          type: "receipt",
          paymentMethod: voucherPaymentMethod,
          accountId: null,
          description: notes || `تحصيل من الرصيد القديم - كود العميل ${getCustomerCode(customer)}`,
          voucherDate: paymentDate,
        });
        recordedAmount = numAmount;
      }

      if (recordedAmount <= 0) {
        throw new Error("لا توجد فاتورة أو أقساط قديمة مفتوحة لتسجيل الدفعة عليها");
      }

      toast.success(`تم تسجيل دفعة بقيمة ${fmt(numAmount)} ج.م بنجاح`);

      // WhatsApp receipt generation helper
      const waPhone = customer.phone.replace(/^0/, "20");
      const waMessage = `تم استلام دفعة مالية بقيمة ${fmt(numAmount)} ج.م.
شكراً لك يا ${customer.name} على التزامك، متبقي على حسابك: ${fmt(newBalance)} ج.م.
— تحياتنا وتمنياتنا لك بالتوفيق`;

      const shouldSendWa = await confirm({
        title: "تم حفظ الدفعة",
        description: `الرصيد المتبقي: ${fmt(newBalance)} ج.م. هل ترغب في فتح واتساب لإرسال إيصال وتأكيد الاستلام للعميل؟`,
        confirmLabel: "فتح واتساب",
      });

      if (shouldSendWa) {
        window.open(
          `https://wa.me/${waPhone}?text=${encodeURIComponent(toArabicDigits(waMessage))}`,
          "_blank",
          "noopener,noreferrer",
        );
      }

      setAmount("");
      setNotes("");
      onOpenChange(false);
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "حدث خطأ أثناء تسجيل الدفعة");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center justify-end gap-2 text-xl font-bold">
            تسجيل دفعة سريعة
            <CreditCard className="w-5 h-5 text-success" />
          </DialogTitle>
          <DialogDescription className="text-right">
            تحصيل قسط أو دفعة من حساب العميل مع التحديث الفوري للرصيد.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-right my-2">
          {/* Customer Summary Card */}
          <div className="py-1 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-primary/10 text-primary border border-primary/20">
                {getCustomerCode(customer)}
              </span>
              <div className="font-bold text-base">{customer.name}</div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/30">
              <div className="px-1">
                <div className="text-[11px] text-muted-foreground">المديونية الحالية</div>
                <div className="text-base font-extrabold text-danger mt-0.5">
                  {fmt(balance)} ج.م
                </div>
              </div>
              <div className="px-1">
                <div className="text-[11px] text-muted-foreground">الرصيد بعد السداد</div>
                <div
                  className={cn(
                    "text-base font-extrabold mt-0.5",
                    newBalance <= 0 ? "text-success" : "text-foreground",
                  )}
                >
                  {fmt(newBalance)} ج.م
                </div>
              </div>
            </div>
          </div>

          {/* Amount input & quick buttons */}
          <div className="space-y-2">
            <Label className="text-sm font-bold">المبلغ المحصل (ج.م) *</Label>
            <div className="relative">
              <Input
                type="number"
                min={1}
                max={balance > 0 ? balance * 2 : 999999}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="أدخل المبلغ..."
                className="text-lg font-bold pr-4 h-12"
                dir="ltr"
                autoFocus
              />
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                ج.م
              </span>
            </div>

            {/* Quick chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {suggestedMonthly > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-full bg-primary/5 hover:bg-primary/15 text-primary border-primary/30"
                  onClick={() => handleQuickAmount(suggestedMonthly)}
                >
                  قسط شهري ({fmt(suggestedMonthly)})
                </Button>
              )}
              {balance > 0 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs rounded-full hover:bg-foreground/[0.05]"
                    onClick={() => handleQuickAmount(Math.round(balance / 2))}
                  >
                    نصف المتبقي ({fmt(Math.round(balance / 2))})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs rounded-full bg-success/10 hover:bg-success/20 text-success border-success/30 font-bold"
                    onClick={() => handleQuickAmount(balance)}
                  >
                    كامل المتبقي ({fmt(balance)})
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Payment date and time */}
          <div className="space-y-2 rounded-2xl border border-primary/15 bg-primary/[0.035] p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="flex items-center gap-2 text-sm font-bold">
                <CalendarDays className="h-4 w-4 text-primary" />
                تاريخ ووقت السداد
              </Label>
              <span className="text-[10px] font-bold text-muted-foreground">تلقائي وقابل للتعديل</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <DatePickerField
                value={paymentDate}
                onChange={setPaymentDate}
                className="h-11 rounded-xl bg-background/60 text-sm font-bold"
                aria-label="تاريخ السداد"
              />
              <label className="relative flex h-11 items-center gap-2 rounded-xl border border-foreground/10 bg-background/60 px-3 focus-within:border-primary/50">
                <Clock3 className="h-4 w-4 shrink-0 text-primary" />
                <span className="sr-only">وقت السداد</span>
                <input
                  type="time"
                  value={paymentTime}
                  onChange={(event) => setPaymentTime(event.target.value)}
                  className="w-full bg-transparent text-center text-sm font-bold outline-none"
                  aria-label="وقت السداد"
                />
              </label>
            </div>
          </div>

          {/* Invoice allocation */}
          {(openInvoices.length > 0 || legacyInstallments.length > 0) && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">توزيع الدفعة على</Label>
              <Select value={selectedInvoiceId} onValueChange={setSelectedInvoiceId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="auto">توزيع تلقائي على أقدم الأقساط والفواتير</SelectItem>
                  {openInvoices.map((inv) => (
                    <SelectItem key={inv.id} value={inv.id}>
                      {inv.notes || "فاتورة تقسيط"} — متبقي {fmt(inv.total - inv.paid)} ج.م
                    </SelectItem>
                  ))}
                  {legacyInstallments.map((installment) => (
                    <SelectItem key={`legacy:${installment.id}`} value={`legacy:${installment.id}`}>
                      حساب قديم · قسط #{installment.installmentNumber} — متبقي {fmt(installment.remainingAmount)} ج.م
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Payment Method */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">طريقة الدفع</Label>
            <Select value={paymentMethod} onValueChange={setPaymentMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="cash">نقدي (كاش بالخزينة)</SelectItem>
                <SelectItem value="vodafone">فودافون كاش / محفظة إلكترونية</SelectItem>
                <SelectItem value="instapay">إنستاباي (InstaPay)</SelectItem>
                <SelectItem value="bank">تحويل بنكي مباشر</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">ملاحظات (اختياري)</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: سداد قسط شهر مارس..."
              maxLength={150}
            />
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between gap-2 border-t border-border/30 pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            إلغاء
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!numAmount || numAmount <= 0 || isSubmitting}
            className="gap-2 bg-success hover:bg-success/90 text-white font-bold"
          >
            <CheckCircle className="w-4 h-4" />
            {isSubmitting ? "جاري التسجيل..." : `تأكيد استلام ${fmt(numAmount || 0)} ج.م`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
