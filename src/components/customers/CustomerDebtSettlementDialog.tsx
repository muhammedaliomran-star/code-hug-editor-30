import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WalletCards } from "lucide-react";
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
      setAmount(balance.toFixed(2));
      setReason("إعفاء من مديونية العميل");
      setNotes("");
      if (customer) void db.listCustomerBalanceAdjustments(customer.id).then(setAdjustments).catch(() => setAdjustments([]));
    }
  }, [open, balance]);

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
    if (!window.confirm("تأكيد إلغاء هذه التسوية؟ سيتم إعادة المبلغ إلى مديونية العميل.")) return;
    setBusy(true);
    try {
      await db.voidCustomerBalanceAdjustment(adjustmentId);
      toast.success("تم إلغاء التسوية وإعادة المبلغ إلى الحساب");
      if (customer) setAdjustments(await db.listCustomerBalanceAdjustments(customer.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر إلغاء التسوية");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !busy && onOpenChange(value)}>
      <DialogContent dir="rtl" className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><WalletCards className="h-5 w-5 text-warning" /> تسوية حساب العميل</DialogTitle>
          <DialogDescription>هذه العملية تخفض مديونية العميل ولا تسجل أي مبلغ داخل الخزينة.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-right">
          <div className="rounded-xl border border-warning/25 bg-warning/10 p-3">
            <div className="text-xs text-muted-foreground">العميل</div>
            <div className="font-black">{customer?.name}</div>
            <div className="mt-2 flex justify-between text-sm"><span>المديونية الحالية</span><b>{fmt(balance)} ج.م</b></div>
            <div className="mt-1 flex justify-between text-sm"><span>المتبقي بعد الخصم</span><b className={isFull ? "text-success" : "text-foreground"}>{fmt(Math.max(0, balance - numericAmount))} ج.م</b></div>
          </div>
          <div className="grid gap-2"><Label>نوع العملية</Label><Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="write_off">إعفاء من المديونية</SelectItem><SelectItem value="discount">خصم على الحساب</SelectItem></SelectContent></Select></div>
          <div className="grid gap-2"><Label htmlFor="settlement-amount">المبلغ</Label><Input id="settlement-amount" type="number" min="0.01" max={balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="grid gap-2"><Label htmlFor="settlement-reason">السبب</Label><Input id="settlement-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <div className="grid gap-2"><Label htmlFor="settlement-notes">ملاحظات</Label><Textarea id="settlement-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات اختيارية" /></div>
          <div className="rounded-lg bg-muted/40 p-2 text-xs text-muted-foreground">لن تظهر العملية كتحصيل أو دفعة، ولن تزيد رصيد الخزينة. ستظهر في حساب العميل وسجل المراجعة.</div>
          {adjustments.length > 0 && <div className="space-y-2"><div className="text-sm font-bold">تسويات الحساب السابقة</div>{adjustments.map((adjustment) => <div key={adjustment.id} className="flex items-center justify-between gap-3 rounded-lg border p-2 text-xs"><div><div className="font-bold">{adjustment.kind === "write_off" ? "إعفاء" : "خصم"} — {fmt(adjustment.amount)} ج.م</div><div className="text-muted-foreground">{adjustment.reason}</div><div className={adjustment.status === "active" ? "text-warning" : "text-muted-foreground"}>{adjustment.status === "active" ? "نشطة" : "ملغاة"}</div></div>{adjustment.status === "active" && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void voidAdjustment(adjustment.id)}>إلغاء التسوية</Button>}</div>)}</div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>إلغاء</Button><Button onClick={submit} disabled={busy}>{busy ? "جاري التسجيل…" : isFull ? "تأكيد الإعفاء الكامل" : "تسجيل التسوية"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
