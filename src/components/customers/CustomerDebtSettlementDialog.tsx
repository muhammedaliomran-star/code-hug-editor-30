import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RotateCcw, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { db, fmt, type Customer } from "@/lib/store";

export function CustomerDebtSettlementDialog({
  customer, balance, open, onOpenChange,
}: { customer: Customer | null; balance: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [kind, setKind] = useState<"discount" | "write_off">("write_off");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("إعفاء من مديونية العميل");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [adjustments, setAdjustments] = useState<Array<{ id: string; amount: number; kind: "discount" | "write_off"; reason: string; notes: string | null; status: "active" | "voided"; createdAt: string }>>([]);

  useEffect(() => {
    if (open) {
      setKind("write_off");
      // Start with a practical partial-settlement amount while keeping the
      // field fully editable. If the balance is below 50, use the balance so
      // the default value is valid immediately.
      setAmount(Math.min(50, Math.max(0, balance)).toFixed(2));
      setReason("إعفاء من مديونية العميل");
      setNotes("");
    }
    if (open && customer) {
      void db.listCustomerBalanceAdjustments(customer.id).then(setAdjustments).catch(() => setAdjustments([]));
    }
  }, [open, balance, customer?.id]);

  const numericAmount = Math.round((Number(amount) || 0) * 100) / 100;
  const isFull = numericAmount >= balance - 0.01;

  async function submit() {
    if (!customer) return;
    if (numericAmount <= 0 || numericAmount > balance + 0.01) {
      toast.error("قيمة الخصم يجب أن تكون أكبر من صفر ولا تتجاوز المديونية");
      return;
    }
    if (!reason.trim()) {
      toast.error("سبب التسوية مطلوب");
      return;
    }
    setBusy(true);
    try {
      await db.applyCustomerBalanceAdjustment({
        customerId: customer.id,
        amount: numericAmount,
        kind,
        reason: reason.trim(),
        notes: notes.trim() || null,
      });
      toast.success(isFull ? "تم إعفاء العميل من كامل المديونية" : "تم تسجيل خصم من حساب العميل");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تسجيل التسوية");
    } finally {
      setBusy(false);
    }
  }

  async function voidAdjustment(adjustmentId: string) {
    if (!window.confirm("تأكيد الرجوع في هذه التسوية؟ سيتم إعادة المبلغ إلى مديونية العميل بدون حركة خزينة.")) return;
    setBusy(true);
    try {
      await db.voidCustomerBalanceAdjustment(adjustmentId);
      toast.success("تم الرجوع في التسوية وإعادة المبلغ إلى مديونية العميل");
      if (customer) setAdjustments(await db.listCustomerBalanceAdjustments(customer.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر الرجوع في التسوية");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !busy && onOpenChange(value)}>
      <DialogContent dir="rtl" className="max-h-[88vh] max-w-lg overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="pb-1">
          <DialogTitle className="flex items-center gap-2 text-lg"><WalletCards className="h-5 w-5 text-warning" /> تسوية حساب العميل</DialogTitle>
          <DialogDescription className="text-xs">خصم من المديونية بدون تسجيل تحصيل أو حركة خزينة.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-right">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-warning/25 bg-warning/10 p-3 text-sm">
            <div><div className="text-[11px] text-muted-foreground">العميل</div><b className="block truncate">{customer?.name}</b></div>
            <div><div className="text-[11px] text-muted-foreground">المديونية الحالية</div><b>{fmt(balance)} ج.م</b></div>
            <div><div className="text-[11px] text-muted-foreground">بعد الخصم</div><b className={isFull ? "text-success" : "text-foreground"}>{fmt(balance > 0 ? Math.max(0, balance - numericAmount) : balance)} ج.م</b></div>
          </div>
          {balance > 0 ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5"><Label>نوع العملية</Label><Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="write_off">إعفاء من المديونية</SelectItem><SelectItem value="discount">خصم على الحساب</SelectItem></SelectContent></Select></div>
                <div className="grid gap-1.5"><Label htmlFor="settlement-amount">المبلغ</Label><Input id="settlement-amount" type="number" min="0.01" max={balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              </div>
              <div className="grid gap-1.5"><Label htmlFor="settlement-reason">السبب</Label><Input id="settlement-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="settlement-notes">ملاحظات <span className="font-normal text-muted-foreground">(اختياري)</span></Label><Textarea id="settlement-notes" className="min-h-16 resize-none" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اكتب ملاحظة مختصرة" /></div>
              <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">تظهر العملية في حساب العميل وسجل المراجعة فقط، ولا تزيد رصيد الخزينة.</div>
            </>
          ) : (
            <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              لا توجد مديونية حالية. يمكنك الرجوع في أي تسوية نشطة من القائمة أدناه لإعادة المبلغ إلى حساب العميل بدون حركة خزينة.
            </div>
          )}
          <div className="rounded-xl border">
            <div className="border-b px-3 py-2 text-sm font-bold">التسويات السابقة ({adjustments.length})</div>
            {adjustments.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground">لا توجد تسويات مسجلة لهذا العميل.</div>
            ) : (
              <div className="space-y-2 p-3">
                {adjustments.map((adjustment) => (
                  <div key={adjustment.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/30 p-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold">{adjustment.kind === "write_off" ? "إعفاء" : "خصم"} — {fmt(adjustment.amount)} ج.م</div>
                      <div className="truncate text-muted-foreground">{adjustment.reason}</div>
                      <div className={adjustment.status === "active" ? "text-warning" : "text-muted-foreground"}>
                        {adjustment.status === "active" ? "نشطة" : "تم الرجوع فيها"}
                      </div>
                    </div>
                    {adjustment.status === "active" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void voidAdjustment(adjustment.id)}
                        className="shrink-0 gap-1"
                      >
                        <RotateCcw className="h-3 w-3" />
                        الرجوع في التسوية
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>إغلاق</Button>
          {balance > 0 && (
            <Button onClick={submit} disabled={busy}>
              {busy ? "جاري التسجيل…" : isFull ? "تأكيد الإعفاء الكامل" : "تسجيل التسوية"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
