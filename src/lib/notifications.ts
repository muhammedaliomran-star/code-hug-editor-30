import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";

const NOTIFICATION_KEY = "segilly_notifications_enabled";

/**
 * Hook to manage push notification permission.
 * Uses the Notifications API + Service Worker for display.
 */
export function useNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    if (!("Notification" in window)) {
      setSupported(false);
      return;
    }
    setSupported(true);
    setPermission(Notification.permission);
  }, []);

  const requestPermission = useCallback(async () => {
    if (!("Notification" in window)) return "denied" as NotificationPermission;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") {
      localStorage.setItem(NOTIFICATION_KEY, "true");
      toast.success("تم تفعيل الإشعارات");
    }
    return result;
  }, []);

  const disable = useCallback(() => {
    localStorage.removeItem(NOTIFICATION_KEY);
    setPermission("default");
  }, []);

  const isEnabled = permission === "granted" && localStorage.getItem(NOTIFICATION_KEY) === "true";

  return { permission, supported, isEnabled, requestPermission, disable };
}

/**
 * Send a local notification via the Service Worker.
 * Falls back to a toast if notifications are not available.
 */
export function sendNotification(title: string, body: string, options?: NotificationOptions) {
  if (Notification.permission === "granted" && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(title, {
        body,
        icon: "/segilly-app-icon-192-v2.png",
        badge: "/segilly-app-icon-192-v2.png",
        dir: "rtl",
        lang: "ar",
        tag: options?.tag ?? "segilly-notification",
        renotify: true,
        ...options,
      } as NotificationOptions);
    });
  } else if (Notification.permission === "granted") {
    new Notification(title, { body, icon: "/segilly-app-icon-192-v2.png", dir: "rtl", lang: "ar" });
  } else {
    toast.info(title, { description: body });
  }
}

/**
 * Check for late shipments and send notifications.
 * Called from the Shipping page or background sync.
 */
export function notifyLateShipments(lateCount: number) {
  if (lateCount <= 0) return;
  const key = `segilly_late_notified_${new Date().toDateString()}`;
  if (localStorage.getItem(key)) return;

  sendNotification(
    `${lateCount} شحن${lateCount > 1 ? "ات" : "ة"} متأخر${lateCount > 1 ? "ة" : ""}`,
    `في ${lateCount} شحن${lateCount > 1 ? "ات" : "ة"} تجاوز${lateCount > 1 ? "ت" : ""} موعد التسليم المتوقع. افتح صفحة الشحن للمراجعة.`,
    { tag: "late-shipments", data: { count: lateCount } }
  );
  localStorage.setItem(key, "true");
}

const OVERDUE_NOTIFIED_KEY = "segilly_overdue_notified_ids";

/**
 * تنبيه المالك بأي عميل تجاوز يوم استحقاق قسطه (دورة 15 ← 15).
 * يُنبَّه على كل عميل جديد في القائمة مرة واحدة فقط، وتُمحى قائمته تلقائيًا
 * بمجرد أن يُسدَّد — أي أن من يخرج منها ويتأخر مرة أخرى يُنبَّه عليه مجددًا.
 * لو الإشعارات المتصفحية غير مفعّلة يرجع تنبيه toast (انظر sendNotification).
 */
export function notifyOverdueCustomers(entries: Array<{ id: string; name: string; daysLate: number }>) {
  if (entries.length === 0) {
    // الكل اتسدّد → امسح القائمة حتى يُنبَّه على من يتأخر مرة أخرى
    if (localStorage.getItem(OVERDUE_NOTIFIED_KEY)) {
      localStorage.setItem(OVERDUE_NOTIFIED_KEY, "[]");
    }
    return;
  }

  let prev: string[] = [];
  try {
    prev = JSON.parse(localStorage.getItem(OVERDUE_NOTIFIED_KEY) || "[]");
  } catch {
    prev = [];
  }

  const fresh = entries.filter((entry) => !prev.includes(entry.id));
  if (fresh.length > 0) {
    const top = fresh
      .slice(0, 3)
      .map((entry) => `${entry.name} — متأخر ${entry.daysLate} يوم`)
      .join("، ");
    const rest = fresh.length > 3 ? ` و${fresh.length - 3} آخرين` : "";
    sendNotification(
      fresh.length === 1 ? "عميل تجاوز موعد قسطه" : `${fresh.length} عملاء تجاوزوا مواعيد أقساطهم`,
      `${top}${rest} — افتح صفحة التنبيهات للمراجعة.`,
      { tag: "overdue-customers", data: { count: fresh.length } }
    );
  }

  const currentIds = entries.map((entry) => entry.id);
  const changed =
    fresh.length > 0 ||
    prev.length !== currentIds.length ||
    prev.some((id) => !currentIds.includes(id));
  if (changed) {
    localStorage.setItem(OVERDUE_NOTIFIED_KEY, JSON.stringify(currentIds));
  }
}
