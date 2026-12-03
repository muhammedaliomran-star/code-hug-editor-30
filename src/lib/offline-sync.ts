import { useState, useEffect, useCallback } from "react";
import { enqueueOffline, drainOfflineQueue, getOfflineQueue as getUnifiedQueue } from "@/lib/offline-queue";
import { toast } from "sonner";

export interface PendingOfflinePayment {
  id: string;
  invoiceId: string;
  amount: number;
  paidAt: string;
  createdAt: string;
  customerName?: string;
}

export function getOfflineQueue(): PendingOfflinePayment[] {
  return getUnifiedQueue()
    .filter((item) => item.operation === "rpc" && (item.payload as any)?.name === "record_invoice_payment")
    .map((item) => {
      const args = ((item.payload as any)?.args ?? {}) as Record<string, any>;
      return {
        id: String(args.p_payment_id ?? item.id),
        invoiceId: String(args.p_invoice_id ?? ""),
        amount: Number(args.p_amount ?? 0) / 100,
        paidAt: String(args.p_paid_at ?? item.createdAt),
        createdAt: item.createdAt,
      };
    });
}

export function saveOfflineQueue(queue: PendingOfflinePayment[]) {
  void queue;
}

/**
 * تسجيل دفعة أوفلاين في الطابور المحلي
 */
export function enqueueOfflinePayment(payment: {
  invoiceId: string;
  amount: number;
  paidAt?: string;
  customerName?: string;
}): PendingOfflinePayment {
  const newPayment: PendingOfflinePayment = {
    id: crypto.randomUUID(),
    invoiceId: payment.invoiceId,
    amount: payment.amount,
    paidAt: payment.paidAt || new Date().toISOString(),
    createdAt: new Date().toISOString(),
    customerName: payment.customerName,
  };

  enqueueOffline({
    tableName: "__rpc__",
    operation: "rpc",
    payload: {
      name: "record_invoice_payment",
      args: {
        p_invoice_id: payment.invoiceId,
        p_amount: Math.round(payment.amount * 100),
        p_payment_id: newPayment.id,
        p_paid_at: newPayment.paidAt,
      },
    },
  });
  return newPayment;
}

/**
 * مزامنة الدفعات العالقة عند عودة الاتصال
 */
export async function syncOfflinePayments(onSynced?: (count: number) => void): Promise<number> {
  const successCount = await drainOfflineQueue();

  if (successCount > 0) {
    toast.success(`النت رجع وتمت مزامنة ${successCount} دفعة مسجلة أوفلاين بنجاح ✓`);
    if (onSynced) onSynced(successCount);
  }

  return successCount;
}

/**
 * Hook لمتابعة حالة الشبكة والمزامنة التلقائية
 */
export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState<number>(() => getUnifiedQueue().length);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const refreshPendingCount = useCallback(() => {
    setPendingCount(getUnifiedQueue().length);
  }, []);

  const triggerSync = useCallback(async () => {
    if (!navigator.onLine || isSyncing) return;
    setIsSyncing(true);
    try {
      await syncOfflinePayments(() => {
        refreshPendingCount();
      });
    } finally {
      setIsSyncing(false);
      refreshPendingCount();
    }
  }, [isSyncing, refreshPendingCount]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      // Replay failed writes first (offline-queue.ts), then pending payments.
      void drainOfflineQueue()
        .catch(() => 0)
        .then(() => triggerSync());
    };

    const handleOffline = () => {
      setIsOnline(false);
      toast.warning("انقطع اتصال الإنترنت — تقدر تسجل دفعات وهيتم حفظها ومزامنتها تلقائيًا أول ما النت يرجع.");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [triggerSync]);

  return {
    isOnline,
    pendingCount,
    isSyncing,
    triggerSync,
    refreshPendingCount,
  };
}
