import { Link, useNavigate, useLocation } from "@/lib/router-compat";
import type { ReactNode } from "react";
import { LogOut, MoreHorizontal, Search, ChevronDown, Crown, AlertTriangle, RefreshCw, PanelRightClose, PanelRightOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useDB, useShopSettings, isDueSoonOrOverdue, db, daysLate } from "@/lib/store";
import { notifyOverdueCustomers } from "@/lib/notifications";
import { UserChip } from "@/components/UserChip";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BranchSwitcher } from "@/components/BranchSwitcher";
import { applyTheme } from "@/lib/theme";
import { useEffect, useMemo, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useCurrentLicense } from "@/lib/licensing";
import { useStaffAndShifts } from "@/lib/staff";
import { useDeploymentHealth } from "@/lib/health";
import { invoiceAlertKey, stockAlertKey, useAlertReadState } from "@/lib/alert-read-state";
import {
  navGroups,
  isNavVisible,
  isItemActive,
  MOBILE_TAB_ROUTES,
  type NavGroup,
  type NavItem,
} from "@/lib/nav-groups";

// Phase 1 (mobile): 5 core tabs on the bottom bar — everything else lives in "المزيد".
function MobileBottomBar({
  items,
  groups,
  pathname,
  overdueCount,
}: {
  items: NavItem[];
  groups: NavGroup[];
  pathname: string;
  overdueCount: number;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const tabs = items.filter((n) => MOBILE_TAB_ROUTES.includes(n.to));
  const moreActive = items.some(
    (n) => !MOBILE_TAB_ROUTES.includes(n.to) && isItemActive(n, pathname),
  );
  return (
    <>
      <div className="glass no-scrollbar fixed inset-x-3 bottom-3 z-40 flex overflow-x-auto rounded-[1.5rem] pb-[env(safe-area-inset-bottom)] md:hidden">
        {tabs.map((n) => {
          const active = isItemActive(n, pathname);
          const Icon = n.icon;
          const showBadge = n.alertKey && overdueCount > 0;
          return (
            <Link key={n.to} to={n.to} className={cn("press flex min-w-[60px] flex-1 flex-col items-center gap-1.5 rounded-[1.25rem] py-3 text-xs font-medium", active ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground")}>
              <span className="relative">
                <Icon className="h-5 w-5" />
                {showBadge && (
                  <span className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold leading-none text-danger-foreground">
                    {overdueCount}
                  </span>
                )}
              </span>
              {n.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={cn("press flex min-w-[60px] flex-1 flex-col items-center gap-1.5 rounded-[1.25rem] py-3 text-xs font-medium", moreActive ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground")}
        >
          <span className="relative">
            <MoreHorizontal className="h-5 w-5" />
              {overdueCount > 0 && (
                <span className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold leading-none text-danger-foreground">
                {overdueCount}
              </span>
            )}
          </span>
          المزيد
        </button>
      </div>
      <MobileMoreSheet groups={groups} open={moreOpen} onOpenChange={setMoreOpen} pathname={pathname} overdueCount={overdueCount} />
    </>
  );
}

function MobileMoreSheet({
  groups,
  open,
  onOpenChange,
  pathname,
  overdueCount,
}: {
  groups: NavGroup[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pathname: string;
  overdueCount: number;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const filtered = useMemo(
    () => (q ? groups.flatMap((g) => g.items).filter((n) => n.label.includes(q)) : []),
    [groups, q],
  );
  const renderRow = (n: NavItem) => {
    const active = isItemActive(n, pathname);
    const Icon = n.icon;
    const showBadge = n.alertKey && overdueCount > 0;
    return (
      <Link
        key={n.to}
        to={n.to}
        onClick={() => onOpenChange(false)}
        className={cn(
          "flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm",
          active ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-sidebar-accent/70",
        )}
      >
        <span className="flex items-center gap-2">
          {n.label}
          {showBadge && (
            <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-none text-danger-foreground">
              {overdueCount}
            </span>
          )}
        </span>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </Link>
    );
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setQuery(""); }}>
      <SheetContent side="bottom" className="max-h-[75vh] overflow-y-auto rounded-t-[1.5rem] px-4 pb-8 pt-4">
        <SheetHeader className="mb-3 text-right">
          <SheetTitle>كل الأقسام</SheetTitle>
        </SheetHeader>
        <div className="relative mb-3">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="دوّر على قسم…"
            className="pr-9"
          />
        </div>
        {q ? (
          <div className="flex flex-col gap-1">
            {filtered.map(renderRow)}
            {filtered.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">مفيش قسم بالاسم ده.</p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((g) => (
              <div key={g.key}>
                <p className="mb-1 px-4 text-xs font-bold text-muted-foreground">{g.label}</p>
                <div className="flex flex-col gap-1">
                  {g.items.map(renderRow)}
                </div>
              </div>
            ))}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function AppShell({ children, hideMobileNavigation = false }: { children: ReactNode; hideMobileNavigation?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { invoices, stockItems, customers, fetchErrors } = useDB();
  const { settings } = useShopSettings();
  useEffect(() => { applyTheme(settings.theme); }, [settings.theme]);
  const activeCustomerIds = useMemo(
    () => new Set(customers.filter((customer) => !customer.archived).map((customer) => customer.id)),
    [customers]
  );
  const alertKeys = useMemo(
    () => [
      ...invoices
        .filter((invoice) => !invoice.archived && !invoice.deleted && invoice.status !== "cancelled")
        .filter((invoice) => activeCustomerIds.has(invoice.customerId))
        .filter((invoice) => invoice.total - invoice.paid > 0.01)
        .filter((invoice) => isDueSoonOrOverdue(invoice, settings.reminderDaysBefore))
        .map((invoice) => invoiceAlertKey(invoice.id, invoice.total - invoice.paid, invoice.firstDueDate)),
      ...stockItems
        .filter((item) => !item.archived && item.quantity < settings.lowStockThreshold)
        .map((item) => stockAlertKey(item.id, item.quantity, settings.lowStockThreshold)),
    ],
    [invoices, stockItems, activeCustomerIds, settings.reminderDaysBefore, settings.lowStockThreshold]
  );
  const { readKeys } = useAlertReadState(alertKeys);
  const overdueCount = settings.alertsEnabled
    ? alertKeys.filter((key) => !readKeys.has(key)).length
    : 0;

  // تنبيه المالك: أي عميل تجاوز يوم استحقاق قسطه (دورة 15 ← 15) يُنبَّه عنه
  // مرة واحدة فقط، ويُنسى من القائمة بمجرد أن يُسدَّد — راجع notifyOverdueCustomers.
  useEffect(() => {
    if (!settings.alertsEnabled || customers.length === 0) return;
    let alive = true;
    const run = async () => {
      const eligible = customers.filter((customer) => !customer.archived && customer.dueNotifications !== false);
      let overdue: Array<{ id: string; name: string; daysLate: number }> = [];
      try {
        const map = await db.getOverdueCustomers();
        overdue = eligible
          .filter((customer) => (map[customer.id]?.daysLate ?? 0) > 0)
          .map((customer) => ({ id: customer.id, name: customer.name, daysLate: map[customer.id].daysLate }));
      } catch {
        // احتياطي لو الـ RPC مش متاح: من الفواتير فقط (نفس تقريب يوم 15)
        const worst = new Map<string, number>();
        for (const invoice of invoices) {
          if (invoice.archived || invoice.deleted || invoice.status === "cancelled" || invoice.paid >= invoice.total) continue;
          const late = daysLate(invoice);
          if (late > (worst.get(invoice.customerId) ?? 0)) worst.set(invoice.customerId, late);
        }
        overdue = eligible
          .filter((customer) => (worst.get(customer.id) ?? 0) > 0)
          .map((customer) => ({ id: customer.id, name: customer.name, daysLate: worst.get(customer.id) ?? 0 }));
      }
      if (alive) notifyOverdueCustomers(overdue);
    };
    void run();
    return () => { alive = false; };
  }, [customers, invoices, settings.alertsEnabled]);
  // Phase 2: hide nav items the current license / staff role may not access.
  const { license } = useCurrentLicense();
  const { currentStaff } = useStaffAndShifts();

  // Groups are filtered item-by-item; a group whose items are all hidden disappears.
  const visibleGroups = useMemo(
    () =>
      navGroups
        .map((g) => ({
          ...g,
          items: g.items.filter((n) =>
            isNavVisible(n, license.modules, currentStaff.permissions, currentStaff.role),
          ),
        }))
        .filter((g) => g.items.length > 0),
    [license, currentStaff],
  );
  const visibleNav = useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);

  // Single-open accordion: whichever group owns the current route opens automatically.
  const activeGroupKey = useMemo(
    () => visibleGroups.find((g) => g.items.some((n) => isItemActive(n, location.pathname)))?.key ?? null,
    [visibleGroups, location.pathname],
  );
  const [openGroup, setOpenGroup] = useState<string | null>(activeGroupKey);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => {
    if (activeGroupKey) setOpenGroup(activeGroupKey);
  }, [activeGroupKey]);

  // The mobile sheet mirrors the same groups, minus the routes pinned to the bottom bar.
  const mobileSheetGroups = useMemo(
    () =>
      visibleGroups
        .map((g) => ({ ...g, items: g.items.filter((n) => !MOBILE_TAB_ROUTES.includes(n.to)) }))
        .filter((g) => g.items.length > 0),
    [visibleGroups],
  );

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate("/landing");
  };
  // Server-integration health: when the worker has no Supabase env, every
  // server function fails — show a guided banner instead of cryptic errors.
  const { linked: serverLinked, refresh: refreshHealth } = useDeploymentHealth();
  return (
    <div dir="rtl" className="relative min-h-screen text-foreground flex overflow-hidden selection:bg-primary selection:text-black">
      {/* Ambient background layer */}
      <div className="fixed inset-0 z-[-1] ambient-mesh opacity-80" />
      {/* Sidebar */}
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col gap-8 p-4 transition-[width] duration-300 md:flex", sidebarCollapsed ? "w-[5rem]" : "w-[17.5rem]")}>
        <div className={cn("glass flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-[1.75rem] transition-[padding] duration-300", sidebarCollapsed ? "p-2" : "p-4")}>
        <div className={cn("flex items-center gap-3", sidebarCollapsed ? "justify-center" : "justify-between")}>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 ring-1 ring-primary/20">
            <img src="/segilly-logo-mark.png" alt="شعار سِجلّي" width={28} height={28} className="h-7 w-7 object-contain" />
          </span>
          {!sidebarCollapsed && <div>
            <div className="text-display text-2xl font-bold leading-none text-foreground">سِجلّي</div>
            <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">Segilly</div>
          </div>}
          {!sidebarCollapsed && <button type="button" onClick={() => setSidebarCollapsed(true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground" title="تصغير القائمة الجانبية" aria-label="تصغير القائمة الجانبية"><PanelRightClose className="h-4 w-4" /></button>}
        </div>

        {sidebarCollapsed && <button type="button" onClick={() => setSidebarCollapsed(false)} className="mx-auto grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground" title="توسيع القائمة الجانبية" aria-label="توسيع القائمة الجانبية"><PanelRightOpen className="h-4 w-4" /></button>}

        {/* محدد الفرع العام */}
        {!sidebarCollapsed && <div className="px-1">
          <BranchSwitcher className="w-full justify-between" />
        </div>}

        {/* Pinned Executive Launcher: Owner Companion App — distributed single row */}
        <Link
          to="/owner"
          title={sidebarCollapsed ? "تطبيق المالك" : undefined}
          className={cn(
            "group flex w-full items-center justify-between gap-2 rounded-full px-3 py-2 text-[13px] transition-[background-color,color,transform] duration-300",
            sidebarCollapsed && "justify-center px-2",
            location.pathname.startsWith("/owner")
              ? "bg-amber-500/15 font-semibold text-amber-300"
              : "text-foreground hover:bg-card/80"
          )}
        >
            <span className={cn("flex min-w-0 items-center gap-2", sidebarCollapsed && "justify-center")}>
            <span className={cn(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors",
              location.pathname.startsWith("/owner")
                ? "bg-amber-500 text-black"
                : "bg-amber-500/10 text-amber-400 group-hover:bg-amber-500/20"
            )}>
              <Crown className="h-3.5 w-3.5" />
            </span>
            {!sidebarCollapsed && <span className="truncate font-bold">تطبيق المالك</span>}
          </span>
          {!sidebarCollapsed && <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[10px] font-extrabold text-amber-400">Boss</span>}
        </Link>

        <TooltipProvider delayDuration={250}>
        <nav className="stagger no-scrollbar -mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1">
          {visibleGroups.map((g, index) => {
            const GroupIcon = g.icon;
            const isOpen = openGroup === g.key;
            const isGroupActive = activeGroupKey === g.key;
            const groupBadge = g.items.some((n) => n.alertKey) ? overdueCount : 0;
            return (
              <Collapsible
                key={g.key}
                className={cn(index > 0 && "mt-2 border-t border-[var(--hairline)] pt-2")}
                open={!sidebarCollapsed && isOpen}
                onOpenChange={(next) => { if (sidebarCollapsed) setSidebarCollapsed(false); else setOpenGroup(next ? g.key : null); }}
              >
                <Tooltip>
                  <TooltipTrigger asChild>
                    <CollapsibleTrigger asChild>
                      <button
                    type="button"
                    aria-controls={`nav-group-${g.key}`}
                    title={sidebarCollapsed ? g.label : undefined}
                    className={cn(
                      "group relative flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2 text-sm transition-[transform,box-shadow,background-color,color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
                      sidebarCollapsed && "justify-center px-2",
                      sidebarCollapsed && isGroupActive && "bg-primary/12 text-primary ring-1 ring-primary/25",
                      isGroupActive
                        ? "bg-sidebar-accent/70 font-semibold text-sidebar-foreground"
                        : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground hover:translate-x-[-3px] hover:shadow-[inset_0_0_0_1px_var(--hairline)]",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <GroupIcon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isGroupActive ? "text-primary" : "text-muted-foreground",
                        )}
                      />
                      {!sidebarCollapsed && <span className="truncate">{g.label}</span>}
                      {!sidebarCollapsed && groupBadge > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-none text-danger-foreground">
                          {groupBadge}
                        </span>
                      )}
                    </span>
                    {!sidebarCollapsed && <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300",
                        isOpen && "rotate-180",
                      )}
                    />}
                        {sidebarCollapsed && isGroupActive && <span className="absolute -right-1 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-primary" />}
                      </button>
                    </CollapsibleTrigger>
                  </TooltipTrigger>
                  {sidebarCollapsed && <TooltipContent side="left" sideOffset={10}>{g.label}</TooltipContent>}
                </Tooltip>
                <CollapsibleContent
                  id={`nav-group-${g.key}`}
                  className={cn("overflow-hidden data-[state=open]:animate-accordion-down", sidebarCollapsed && "hidden")}
                >
                  <div className="mt-1 flex flex-col gap-1 border-s border-[var(--hairline)] ps-2">
                    {g.items.map((n) => {
                      const active = isItemActive(n, location.pathname);
                      const Icon = n.icon;
                      const showBadge = n.alertKey && overdueCount > 0;
                      return (
                        <Link
                          key={n.to}
                          to={n.to}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "group relative flex items-center justify-between gap-2 rounded-full px-3 py-1.5 text-[13px] transition-[transform,box-shadow,background-color,color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
                            active
                              ? "bg-primary font-semibold text-primary-foreground shadow-[0_4px_12px_-6px_hsl(0_0%_0%/0.45)]"
                              : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground hover:translate-x-[-2px] hover:shadow-[inset_0_0_0_1px_var(--hairline)]",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate">{n.label}</span>
                            {showBadge && (
                              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-none text-danger-foreground">
                                {overdueCount}
                              </span>
                            )}
                          </span>
                          <Icon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        </Link>
                      );
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </nav>
        </TooltipProvider>
        {/* Footer: single compact row — avatar + theme + logout (larger touch targets) */}
        <div className={cn("mt-0 flex shrink-0 items-center gap-1.5 border-t border-[var(--hairline)] pt-3", sidebarCollapsed ? "justify-center" : "") }>
          {!sidebarCollapsed && <div className="min-w-0 flex-1">
            <UserChip avatarSize={30} />
          </div>}
          <ThemeToggle className="h-9 w-9 shrink-0" />
          <button
            onClick={signOut}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="press grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-[background-color,color] duration-300 hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>

        </div>
      </aside>

      {/* Mobile bottom nav: 5 core tabs + More sheet */}
      {!hideMobileNavigation && <MobileBottomBar items={visibleNav} groups={mobileSheetGroups} pathname={location.pathname} overdueCount={overdueCount} />}

      {/* علامة القمر — ظاهرة دايماً على الموبايل */}
      {!hideMobileNavigation && <div className="fixed left-3 top-3 z-40 md:hidden">
        <ThemeToggle className="h-10 w-10 backdrop-blur-xl" />
      </div>}

      <main className="min-w-0 flex-1 px-4 pb-32 pt-10 text-right md:px-12 md:pb-16 md:pt-16">
        {serverLinked === false && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-right" role="alert">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground">ربط Supabase غير مكتمل على الخادم</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                عمليات الخادم (النسخ الاحتياطي، المسح، الدعوات) متوقفة حالياً. تحقق من ربط Supabase
                في لوحة تحكم الاستضافة ثم أعد النشر، أو اضغط إعادة الفحص.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-600 hover:bg-amber-500/30"
              >
                <RefreshCw className="h-3.5 w-3.5" /> إعادة الفحص
              </button>
            </div>
          </div>
        )}
        {fetchErrors.length > 0 && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-danger/40 bg-danger/10 p-4 text-right" role="alert">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground">تعذر تحميل بعض بيانات المبيعات</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">قد تظهر أرقام ناقصة أو قديمة. تحقق من اتصال Supabase ثم أعد تحميل الصفحة.</p>
              <p className="mt-1 max-w-full truncate font-mono text-[10px] text-muted-foreground" dir="ltr" title={fetchErrors.join(" • ")}>{fetchErrors.slice(0, 2).join(" • ")}</p>
            </div>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
