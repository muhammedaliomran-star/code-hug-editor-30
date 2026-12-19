import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

const ALERTS_CHANGED_EVENT = "segilly_alert_read_state_changed";

export function invoiceAlertKey(invoiceId: string, remaining: number, dueDate?: string | null) {
  return `invoice:${invoiceId}:${Number(remaining || 0).toFixed(2)}:${dueDate || "none"}`;
}

export function stockAlertKey(stockId: string, quantity: number, threshold: number) {
  return `stock:${stockId}:${Number(quantity || 0).toFixed(2)}:${Number(threshold || 0).toFixed(2)}`;
}

async function loadReadKeys(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { data, error } = await (supabase as any)
    .from("alert_read_states")
    .select("alert_key")
    .in("alert_key", keys);
  if (error) {
    console.error("load alert read states", error);
    return new Set();
  }
  return new Set((data ?? []).map((row: { alert_key: string }) => row.alert_key));
}

export function useAlertReadState(keys: string[]) {
  const stableKeys = useMemo(() => [...new Set(keys)].sort(), [keys.join("|")]);
  const keySignature = stableKeys.join("|");
  const [readKeys, setReadKeys] = useState<Set<string>>(new Set());

  const reload = async () => {
    setReadKeys(await loadReadKeys(stableKeys));
  };

  useEffect(() => {
    reload();
    const handler = () => reload();
    window.addEventListener(ALERTS_CHANGED_EVENT, handler);
    return () => window.removeEventListener(ALERTS_CHANGED_EVENT, handler);
    // keySignature intentionally represents the complete sorted key set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySignature]);

  return { readKeys, reload };
}

function notifyChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ALERTS_CHANGED_EVENT));
}

export async function markAlertRead(alertKey: string) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("يجب تسجيل الدخول أولاً");
  const { error } = await (supabase as any).from("alert_read_states").upsert(
    { user_id: auth.user.id, alert_key: alertKey, read_at: new Date().toISOString() },
    { onConflict: "user_id,alert_key" }
  );
  if (error) throw error;
  notifyChanged();
}

export async function markAlertsRead(alertKeys: string[]) {
  const keys = [...new Set(alertKeys)].filter(Boolean);
  if (!keys.length) return;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("يجب تسجيل الدخول أولاً");
  const { error } = await (supabase as any).from("alert_read_states").upsert(
    keys.map((alertKey) => ({ user_id: auth.user!.id, alert_key: alertKey, read_at: new Date().toISOString() })),
    { onConflict: "user_id,alert_key" }
  );
  if (error) throw error;
  notifyChanged();
}
