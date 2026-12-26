import { AppShell } from "@/components/AppShell";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { PageHeader } from "@/components/PageHeader";
import { PageTransition } from "@/components/PageTransition";
import { Banknote, Plus, Search, Filter, ArrowUpRight, ArrowDownLeft, Calendar, User, Truck, Receipt, Trash2, Wallet, Eye, EyeOff, Pencil, Download, FileText, WifiOff, RefreshCw, History, MoreHorizontal, ChevronDown, X, RotateCcw } from "lucide-react";
import { db, useDB, PaymentVoucher, fmt, invoiceNumber } from "@/lib/store";
import { Reveal } from "@/components/Reveal";
import { EmptyState } from "@/components/EmptyState";
import { PageLoadingSkeleton } from "@/components/LoadingScreen";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/MetricCard";
import { StatTabs } from "@/components/StatTabs";
import { ActionButton } from "@/components/ActionButton";
import { useState, useMemo, useEffect, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, isWithinInterval } from "date-fns";
import { ar } from "date-fns/locale";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { usePrivacy } from "@/lib/privacy";
import { DatePickerField } from "@/components/DatePickerField";
import { getTreasuryAccounts } from "@/lib/cashbox-system";
import { downloadPaymentVouchersReportPdf, exportPaymentsToExcel, printPaymentVoucherA4 } from "@/lib/payment-docs";
import { getOfflineQueue, retryOfflineQueueItem, drainOfflineQueue, formatOfflineError, type OfflineQueueItem } from "@/lib/offline-queue";
import { useShopSettings } from "@/lib/store";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

const LEGACY_MONTHLY_INSTALLMENT = 500;

type DisplayPaymentVoucher = PaymentVoucher & {
  isInstantSale?: boolean;
  sourceInvoiceId?: string;
  isHistoricalInvoicePayment?: boolean;
};

const normalizePaymentMethod = (method?: string | null) => {
  const value = (method || "").trim().toLowerCase();
  if (["cash", "كاش", "نقدي", "نقدى", "نقدي (كاش)"].includes(value)) return "cash";
  if (["bank_transfer", "bank", "electronic", "تحويل", "تحويل بنكي", "إنستاباي", "instapay"].includes(value)) return "bank_transfer";
  if (["check", "cheque", "شيك", "شيك بنكي"].includes(value)) return "check";
  if (["vodafone_cash", "vodafone", "فودافون كاش"].includes(value)) return "vodafone_cash";
  return "other";
};

export default function PaymentsPage() {
  const confirm = useConfirm();
  const location = useLocation();
  const navigate = useNavigate();
  const { paymentVouchers, payments, customers, suppliers, invoices, addPaymentVoucher, removePaymentVoucher, loading } = useDB();
  const { privacy, toggle } = usePrivacy();
  const { settings: shopSettings } = useShopSettings();
  const blurCls = privacy ? "privacy-blur" : "privacy-clear";
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [dialogType, setDialogType] = useState<"receipt" | "payment">("receipt");
  const [dialogPaymentMethod, setDialogPaymentMethod] = useState("cash");
  const [dialogPartyId, setDialogPartyId] = useState("");
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [dialogInvoiceId, setDialogInvoiceId] = useState("independent");
  const [dialogLegacyInstallments, setDialogLegacyInstallments] = useState<any[]>([]);
  const [dialogAccountId, setDialogAccountId] = useState("acc-cash-main");
  const [dialogAmount, setDialogAmount] = useState("");
  const [dialogDescription, setDialogDescription] = useState("");
  const [editingVoucher, setEditingVoucher] = useState<PaymentVoucher | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "receipt" | "payment">("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "voided">("active");
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<{ from: string; to: string }>({
    from: format(new Date(), "yyyy-MM-dd"),
    to: format(new Date(), "yyyy-MM-dd")
  });
  const [voucherDate, setVoucherDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const [treasuryAccounts, setTreasuryAccounts] = useState(() => getTreasuryAccounts().filter((account) => account.active));
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>([]);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditEvents, setAuditEvents] = useState<Array<{
    id: string;
    recordType?: string;
    operation: string;
    recordId: string | null;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
    reason: string | null;
    actorUserId: string | null;
    actorName?: string | null;
    invoiceNumber?: string | number | null;
    createdAt: string;
  }>>([]);
  const [auditRecordType, setAuditRecordType] = useState<"all" | "payment_vouchers" | "payments" | "treasury_transactions">("all");
  const [auditOperation, setAuditOperation] = useState<"all" | "insert" | "update" | "delete">("all");
  const [auditActorUserId, setAuditActorUserId] = useState("all");
  const [auditDateFilter, setAuditDateFilter] = useState({ from: dateFilter.from, to: dateFilter.to });
  const [auditCustomerId, setAuditCustomerId] = useState<string | null>(null);

  // الفاتورة الفورية المدفوعة هي حركة قبض فعلية في الخزينة، حتى لو لم تُنشأ لها
  // payment_voucher منفصلة. نعرضها هنا افتراضيًا فقط حتى لا نسجل المبلغ مرتين.
  const instantSaleVouchers = useMemo<DisplayPaymentVoucher[]>(() => {
    const normalizeInvoiceNo = (value: string | number | null | undefined) =>
      value == null ? "" : String(value).trim().replace(/^#/, "");

    const linkedInvoiceIds = new Set<string>();
    const linkedInvoiceNumbers = new Set<string>();
    const paymentById = new Map(payments.map((payment) => [payment.id, payment]));

    for (const voucher of paymentVouchers) {
      if (voucher.status === "voided") continue;
      if (voucher.invoiceId) linkedInvoiceIds.add(voucher.invoiceId);
      if (voucher.paymentId) {
        const linkedPayment = paymentById.get(voucher.paymentId);
        if (linkedPayment?.invoiceId) linkedInvoiceIds.add(linkedPayment.invoiceId);
      }
      const normalizedNo = normalizeInvoiceNo(voucher.invoiceNumber);
      if (normalizedNo) linkedInvoiceNumbers.add(normalizedNo);
    }

    for (const payment of payments) {
      if (!payment.voided && payment.invoiceId) {
        linkedInvoiceIds.add(payment.invoiceId);
      }
    }

    return invoices
      .filter((invoice) => {
        const invoiceDate = invoice.date || invoice.createdAt;
        const isActive = !invoice.deleted && !invoice.archived && invoice.status !== "cancelled";
        const isInstant = invoice.monthlyInstallment <= 0 && invoice.total > 0 && invoice.paid >= invoice.total - 0.01;
        const invoiceNo = String(invoiceNumber(invoices, invoice.id));
        const alreadyDisplayed =
          linkedInvoiceIds.has(invoice.id) ||
          linkedInvoiceNumbers.has(normalizeInvoiceNo(invoiceNo));
        if (!isActive || !isInstant || alreadyDisplayed) return false;

        const customer = customers.find((item) => item.id === invoice.customerId);
        const method = normalizePaymentMethod(invoice.downPaymentMethod || "cash");
        const accountId = invoice.downPaymentAccountId || "acc-cash-main";
        const query = search.trim().toLowerCase();
        const matchesSearch = !query || [
          customer?.name || "",
          customer?.phone || "",
          invoiceNo,
          "تحصيل فاتورة فورية",
        ].some((value) => value.toLowerCase().includes(query.replace(/^#/, "")));
        const date = new Date(`${invoiceDate.slice(0, 10)}T00:00:00`);
        const from = new Date(`${dateFilter.from}T00:00:00`);
        const to = new Date(`${dateFilter.to}T23:59:59.999`);
        const matchesDate = date >= from && date <= to;
        const matchesType = typeFilter === "all" || typeFilter === "receipt";
        const matchesMethod = paymentMethodFilter === "all" || method === paymentMethodFilter;
        const matchesAccount = accountFilter === "all" || accountId === accountFilter;
        const matchesStatus = statusFilter === "all" || statusFilter === "active";
        return matchesSearch && matchesDate && matchesType && matchesMethod && matchesAccount && matchesStatus;
      })
      .map((invoice) => {
        const invoiceDate = invoice.date || invoice.createdAt;
        const invoiceNo = invoiceNumber(invoices, invoice.id);
        return {
          id: `instant-sale:${invoice.id}`,
          customerId: invoice.customerId,
          supplierId: null,
          amount: invoice.total,
          type: "receipt",
          paymentMethod: normalizePaymentMethod(invoice.downPaymentMethod || "cash"),
          description: "تحصيل فاتورة فورية",
          voucherDate: invoiceDate.slice(0, 10),
          createdAt: invoiceDate,
          paymentId: null,
          invoiceNumber: invoiceNo,
          voucherNumber: null,
          accountId: invoice.downPaymentAccountId || "acc-cash-main",
          status: "active",
          isInstantSale: true,
          sourceInvoiceId: invoice.id,
        };
      });
  }, [invoices, paymentVouchers, payments, customers, search, typeFilter, paymentMethodFilter, accountFilter, statusFilter, dateFilter]);

  // Older invoice payments were written to `payments` without a linked
  // payment voucher. Include them as read-only receipt rows until they are
  // repaired, while excluding any payment that already has a voucher.
  const historicalInvoicePayments = useMemo<DisplayPaymentVoucher[]>(() => {
    const linkedPaymentIds = new Set(paymentVouchers.map((voucher) => voucher.paymentId).filter(Boolean));
    return payments
      .filter((payment) => !payment.voided && !linkedPaymentIds.has(payment.id))
      .map((payment) => {
        const invoice = invoices.find((item) => item.id === payment.invoiceId);
        if (!invoice || invoice.deleted || invoice.archived || invoice.status === "cancelled") return null;
        return {
          id: `historical-invoice-payment:${payment.id}`,
          customerId: invoice.customerId,
          supplierId: null,
          amount: payment.amount,
          type: "receipt" as const,
          paymentMethod: payment.paymentMethod || "cash",
          description: "دفعة فاتورة",
          voucherDate: payment.paidAt.slice(0, 10),
          createdAt: payment.paidAt,
          paymentId: payment.id,
          invoiceNumber: invoiceNumber(invoices, invoice.id),
          voucherNumber: null,
          accountId: payment.accountId || "acc-cash-main",
          status: "active" as const,
          isHistoricalInvoicePayment: true,
        };
      })
      .filter((voucher): voucher is DisplayPaymentVoucher => voucher !== null);
  }, [payments, paymentVouchers, invoices]);

  const allPaymentVouchers = useMemo(
    () => [...paymentVouchers, ...historicalInvoicePayments],
    [paymentVouchers, historicalInvoicePayments],
  );

  const dialogInvoices = useMemo(
    () => invoices
      .filter((invoice) => invoice.customerId === dialogPartyId && invoice.status !== "cancelled" && invoice.paid < invoice.total)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices, dialogPartyId],
  );

  const selectedPaymentRemaining = useMemo(() => {
    if (dialogType !== "receipt" || editingVoucher || dialogInvoiceId === "independent") return null;
    if (dialogInvoiceId.startsWith("legacy:")) {
      return dialogLegacyInstallments.find((item) => `legacy:${item.id}` === dialogInvoiceId)?.remainingAmount ?? null;
    }
    const invoice = dialogInvoices.find((item) => item.id === dialogInvoiceId);
    return invoice ? Math.max(0, invoice.total - invoice.paid) : null;
  }, [dialogType, editingVoucher, dialogInvoiceId, dialogLegacyInstallments, dialogInvoices]);

  useEffect(() => {
    if (dialogType !== "receipt" || !dialogPartyId || editingVoucher) {
      setDialogLegacyInstallments([]);
      return;
    }
    let cancelled = false;
    db.getCustomerAccountDetails(dialogPartyId)
      .then(async (details) => {
        let legacyInstallments = details.legacyInstallments ?? [];
        if (details.customer.openingBalance > 0 && legacyInstallments.length === 0) {
          await db.ensureCustomerLegacyInstallmentSchedule(dialogPartyId, LEGACY_MONTHLY_INSTALLMENT);
          const refreshed = await db.getCustomerAccountDetails(dialogPartyId);
          legacyInstallments = refreshed.legacyInstallments ?? [];
        }
        if (!cancelled) setDialogLegacyInstallments(legacyInstallments);
      })
      .catch(() => { if (!cancelled) setDialogLegacyInstallments([]); });
    return () => { cancelled = true; };
  }, [dialogPartyId, dialogType, editingVoucher]);

  useEffect(() => {
    if (dialogType !== "receipt" || !dialogPartyId || editingVoucher) return;
    setDialogInvoiceId((current) => (current.startsWith("legacy:") && dialogLegacyInstallments.some((row) => `legacy:${row.id}` === current)) || (current !== "independent" && dialogInvoices.some((invoice) => invoice.id === current))
      ? current
      : dialogInvoices[0]?.id ?? (dialogLegacyInstallments.find((row) => row.remainingAmount > 0)?.id ? `legacy:${dialogLegacyInstallments.find((row) => row.remainingAmount > 0).id}` : "independent"));
  }, [dialogInvoices, dialogLegacyInstallments, dialogPartyId, dialogType, editingVoucher]);

  useEffect(() => {
    if (dialogType !== "receipt" || editingVoucher) return;
    setDialogAmount(selectedPaymentRemaining === null ? "" : String(selectedPaymentRemaining));
  }, [dialogType, editingVoucher, selectedPaymentRemaining]);

  const refreshOfflineQueue = () => setOfflineQueue(getOfflineQueue());
  const openAudit = () => {
    setAuditCustomerId(null);
    setAuditDateFilter({ from: dateFilter.from, to: dateFilter.to });
    setAuditOpen(true);
  };

  const loadFinancialAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const rows = await db.listPaymentFinancialAudit({
        recordType: auditRecordType,
        operation: auditOperation,
        actorUserId: auditActorUserId === "all" ? undefined : auditActorUserId,
        dateFrom: auditDateFilter.from,
        dateTo: auditDateFilter.to,
      });
      if (!auditCustomerId) {
        setAuditEvents(rows);
      } else {
        setAuditEvents(rows.filter((event) => {
          const before = event.beforeData || {};
          const after = event.afterData || {};
          const eventCustomerId = before.customer_id || before.customerId || after.customer_id || after.customerId;
          return String(eventCustomerId || "") === auditCustomerId;
        }));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تحميل سجل التدقيق المالي");
    } finally {
      setAuditLoading(false);
    }
  }, [auditRecordType, auditOperation, auditActorUserId, auditDateFilter.from, auditDateFilter.to, auditCustomerId]);

  useEffect(() => {
    if (auditOpen) void loadFinancialAudit();
  }, [auditOpen, loadFinancialAudit]);

  useEffect(() => {
    db.listTreasuryAccounts()
      .then((accounts) => { if (accounts.length) setTreasuryAccounts(accounts as typeof treasuryAccounts); })
      .catch(() => { /* keep local accounts while offline */ });
  }, [isDialogOpen]);

  useEffect(() => {
    refreshOfflineQueue();
    const onQueueChange = () => refreshOfflineQueue();
    window.addEventListener("online", onQueueChange);
    const timer = window.setInterval(onQueueChange, 5000);
    return () => {
      window.removeEventListener("online", onQueueChange);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const create = new URLSearchParams(location.search).get("create");
    if (create !== "receipt" && create !== "payment") return;
    setTypeFilter(create);
    setDialogType(create);
    setIsDialogOpen(true);
  }, [location.search]);


  const filteredVouchers = useMemo(() => {
    return allPaymentVouchers.filter(v => {
      const customer = customers.find(c => c.id === v.customerId)?.name || "";
      const supplier = suppliers.find(s => s.id === v.supplierId)?.name || "";
      const matchesSearch = 
        customer.toLowerCase().includes(search.toLowerCase()) || 
        supplier.toLowerCase().includes(search.toLowerCase()) ||
        v.description?.toLowerCase().includes(search.toLowerCase()) ||
        String(v.invoiceNumber ?? "").includes(search.replace(/^#/, "")) ||
        String(v.voucherNumber ?? "").includes(search.replace(/^#/, ""));
      const matchesType = typeFilter === "all" || v.type === typeFilter;
      
      const vDate = new Date(v.voucherDate);
      const matchesDate = isWithinInterval(vDate, {
        start: new Date(dateFilter.from),
        end: new Date(dateFilter.to)
      });

      const matchesMethod = paymentMethodFilter === "all" || v.paymentMethod === paymentMethodFilter;
      const matchesAccount = accountFilter === "all" || (v.accountId || "acc-cash-main") === accountFilter;
      const matchesStatus = statusFilter === "all" || (v.status ?? "active") === statusFilter;
      return matchesSearch && matchesType && matchesDate && matchesMethod && matchesAccount && matchesStatus;
    });
  }, [allPaymentVouchers, search, typeFilter, dateFilter, customers, suppliers, paymentMethodFilter, accountFilter, statusFilter]);


  const stats = useMemo(() => {
    const from = dateFilter.from ? new Date(`${dateFilter.from}T00:00:00`) : null;
    const to = dateFilter.to ? new Date(`${dateFilter.to}T23:59:59.999`) : null;
    const inRange = allPaymentVouchers.filter((v) => {
      const date = new Date(v.voucherDate);
      return (!from || date >= from) && (!to || date <= to)
        && (typeFilter === "all" || v.type === typeFilter)
        && (paymentMethodFilter === "all" || v.paymentMethod === paymentMethodFilter)
        && (accountFilter === "all" || (v.accountId || "acc-cash-main") === accountFilter)
        && (statusFilter === "all" ? true : (v.status ?? "active") === statusFilter);
    });
    const receipts = inRange.filter(v => v.type === "receipt").reduce((s, v) => s + v.amount, 0);
    const payments = inRange.filter(v => v.type === "payment").reduce((s, v) => s + v.amount, 0);
    const instantReceipts = instantSaleVouchers.reduce((sum, voucher) => sum + voucher.amount, 0);
    return { receipts: receipts + instantReceipts, payments, balance: receipts + instantReceipts - payments };
  }, [allPaymentVouchers, instantSaleVouchers, dateFilter, typeFilter, paymentMethodFilter, accountFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, paymentMethodFilter, accountFilter, statusFilter, dateFilter.from, dateFilter.to]);

  const mergedVouchers = useMemo<DisplayPaymentVoucher[]>(() => (
    [...filteredVouchers, ...instantSaleVouchers]
      .sort((a, b) => new Date(b.voucherDate).getTime() - new Date(a.voucherDate).getTime())
  ), [filteredVouchers, instantSaleVouchers]);
  const displayVouchers: DisplayPaymentVoucher[] = mergedVouchers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(mergedVouchers.length / PAGE_SIZE));
  const displayedStats = stats;

  if (loading) return <PageLoadingSkeleton type="table" />;

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const partyId = dialogPartyId;
    const type = dialogType;
    const amount = Number(dialogAmount);
    const voucherDateValue = voucherDate;

    if (!partyId) {
      toast.error(type === "receipt" ? "اختر العميل أولاً" : "اختر المورد أولاً");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("أدخل مبلغاً أكبر من صفر");
      return;
    }
    if (selectedPaymentRemaining !== null && amount > selectedPaymentRemaining) {
      toast.error(`المبلغ أكبر من المتبقي (${fmt(selectedPaymentRemaining)} ج.م)`);
      return;
    }
    if (!voucherDateValue) {
      toast.error("اختر تاريخ السند");
      return;
    }
    
    const data = {
      amount,
      type,
      paymentMethod: dialogPaymentMethod,
      description: dialogDescription,
      voucherDate: voucherDateValue,
      customerId: type === "receipt" ? partyId : null,
      supplierId: type === "payment" ? partyId : null,
      accountId: dialogAccountId,
    };

    setIsSaving(true);
    try {
      if (editingVoucher) {
        await db.updatePaymentVoucher(editingVoucher.id, data);
        toast.success("تم تعديل السند بنجاح");
      } else if (type === "receipt" && dialogInvoiceId.startsWith("legacy:")) {
        const installmentId = dialogInvoiceId.slice("legacy:".length);
        const installment = dialogLegacyInstallments.find((item) => item.id === installmentId);
        if (!installment) throw new Error("اختر قسطًا صحيحًا من الحساب القديم");
        if (amount > installment.remainingAmount) throw new Error(`المبلغ أكبر من المتبقي على القسط (${fmt(installment.remainingAmount)} ج.م)`);
        await db.recordLegacyInstallmentPaymentWithVoucher({
          installmentId,
          customerId: partyId,
          amount,
          paidDate: voucherDateValue,
          paymentMethod: dialogPaymentMethod,
          accountId: dialogAccountId,
          description: dialogDescription,
        });
        toast.success("تم تسجيل السداد وخصمه من الحساب القديم");
      } else if (type === "receipt" && dialogInvoiceId !== "independent") {
        const invoice = dialogInvoices.find((item) => item.id === dialogInvoiceId);
        if (!invoice) throw new Error("اختر فاتورة صحيحة لربط الدفعة بها");
        const remaining = Math.max(0, invoice.total - invoice.paid);
        if (amount > remaining) throw new Error(`المبلغ أكبر من المتبقي على الفاتورة (${fmt(remaining)} ج.م)`);
        await db.recordInvoicePaymentWithVoucher({
          invoiceId: invoice.id,
          customerId: partyId,
          amount,
          paidAt: `${voucherDateValue}T12:00:00+02:00`,
          paymentMethod: dialogPaymentMethod,
          accountId: dialogAccountId,
          description: dialogDescription,
        });
        toast.success("تم تسجيل الدفعة وربطها بحساب العميل والفاتورة");
      } else {
        await addPaymentVoucher(data);
        toast.success("تم تسجيل السند بنجاح");
      }
      setIsDialogOpen(false);
      setEditingVoucher(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "حدث خطأ أثناء التسجيل");
    } finally {
      setIsSaving(false);
    }
  };

  const openNewVoucher = (initialType: "receipt" | "payment" = "receipt") => {
    setEditingVoucher(null);
    setDialogType(initialType);
    setDialogPartyId("");
    setCustomerPickerOpen(false);
    setDialogInvoiceId("independent");
    setDialogAccountId("acc-cash-main");
    setDialogPaymentMethod("cash");
    setDialogAmount("");
    setDialogDescription("");
    setVoucherDate(format(new Date(), "yyyy-MM-dd"));
    setIsDialogOpen(true);
  };

  const openEditVoucher = (voucher: PaymentVoucher) => {
    if (voucher.status === "voided") return;
    if (voucher.paymentId) {
      toast.error("لا يمكن تعديل سند مرتبط بدفعة فاتورة؛ عدّل الدفعة من شاشة الفاتورة");
      return;
    }
    setEditingVoucher(voucher);
    setDialogType(voucher.type);
    setDialogPartyId(voucher.customerId || voucher.supplierId || "");
    setDialogInvoiceId("independent");
    setDialogAccountId(voucher.accountId || "acc-cash-main");
    setDialogPaymentMethod(canonicalPaymentMethod(voucher.paymentMethod));
    setDialogAmount(String(voucher.amount));
    setDialogDescription(voucher.description || "");
    setVoucherDate(voucher.voucherDate);
    setIsDialogOpen(true);
  };

  const paymentMethodLabel = (method?: string | null) => ({
    cash: "نقدي (كاش)",
    bank_transfer: "تحويل بنكي",
    check: "شيك بنكي",
    vodafone_cash: "فودافون كاش",
    other: "وسيلة أخرى",
  }[method || ""] || method || "نقدي");

  const canonicalPaymentMethod = (method?: string | null) => {
    return normalizePaymentMethod(method);
  };

  const reportFilters = {
    search,
    type: typeFilter,
    paymentMethod: paymentMethodFilter,
    accountId: accountFilter,
    status: statusFilter,
    dateFrom: dateFilter.from,
    dateTo: dateFilter.to,
  };

  const exportExcel = async () => {
    const rows = await db.listAllPaymentVouchers(reportFilters);
    exportPaymentsToExcel(rows.map((voucher) => ({
      ...voucher,
      accountName: treasuryAccounts.find((account) => account.id === (voucher.accountId || "acc-cash-main"))?.name,
      createdByName: voucher.createdByName,
    })), {
      customers: new Map(customers.map((customer) => [customer.id, customer])),
      suppliers: new Map(suppliers.map((supplier) => [supplier.id, supplier])),
      carriers: new Map(),
    }, `كشف-الدفعات-${dateFilter.from}-${dateFilter.to}.xlsx`);
  };

  const printVoucher = (voucher: PaymentVoucher) => {
    const customer = customers.find((item) => item.id === voucher.customerId);
    const supplier = suppliers.find((item) => item.id === voucher.supplierId);
    printPaymentVoucherA4({
      voucherNo: String(voucher.voucherNumber || voucher.id.slice(0, 8)),
      type: voucher.type,
      category: voucher.customerId ? "customer" : "supplier",
      partyName: customer?.name || supplier?.name || "جهة غير محددة",
      partyPhone: customer?.phone || supplier?.phone || null,
      amount: voucher.amount,
      paymentMethod: paymentMethodLabel(voucher.paymentMethod),
      voucherDate: voucher.voucherDate,
      description: voucher.description,
      invoiceNumber: voucher.invoiceNumber,
      accountName: treasuryAccounts.find((account) => account.id === (voucher.accountId || "acc-cash-main"))?.name || "الخزينة الرئيسية",
      status: voucher.status,
      voidReason: voucher.voidReason,
      createdByName: voucher.createdByName,
      createdAt: voucher.createdAt,
    });
  };

  type DatePreset = "today" | "yesterday" | "week" | "month";

  const setDatePreset = (preset: DatePreset) => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const from = preset === "today" ? now : preset === "yesterday" ? yesterday : preset === "week" ? startOfWeek(now, { weekStartsOn: 6 }) : startOfMonth(now);
    const to = preset === "today" ? now : preset === "yesterday" ? yesterday : preset === "week" ? endOfWeek(now, { weekStartsOn: 6 }) : endOfMonth(now);
    setDateFilter({ from: format(from, "yyyy-MM-dd"), to: format(to, "yyyy-MM-dd") });
  };

  const clearFilters = () => {
    const now = new Date();
    setSearch("");
    setTypeFilter("all");
    setPaymentMethodFilter("all");
    setAccountFilter("all");
    setStatusFilter("active");
    setDateFilter({ from: format(now, "yyyy-MM-dd"), to: format(now, "yyyy-MM-dd") });
  };

  const isDatePresetActive = (preset: DatePreset) => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const from = preset === "today" ? now : preset === "yesterday" ? yesterday : preset === "week" ? startOfWeek(now, { weekStartsOn: 6 }) : startOfMonth(now);
    const to = preset === "today" ? now : preset === "yesterday" ? yesterday : preset === "week" ? endOfWeek(now, { weekStartsOn: 6 }) : endOfMonth(now);
    return dateFilter.from === format(from, "yyyy-MM-dd") && dateFilter.to === format(to, "yyyy-MM-dd");
  };

  const activeFilterCount = [
    paymentMethodFilter !== "all",
    accountFilter !== "all",
    statusFilter !== "active",
    typeFilter !== "all",
  ].filter(Boolean).length;
  const periodLabel = `${format(new Date(`${dateFilter.from}T00:00:00`), "dd MMMM", { locale: ar })} إلى ${format(new Date(`${dateFilter.to}T00:00:00`), "dd MMMM yyyy", { locale: ar })}`;
  const isSingleDay = dateFilter.from === dateFilter.to;
  const hasAnyMovement = displayedStats.receipts > 0 || displayedStats.payments > 0;

  return (
    <AppShell>
      <PageTransition>
        <div className="flex flex-col gap-8">
          <PageHeader 
            title="الدفعات" 
            icon={<Banknote className="h-7 w-7" />} 
            subtitle={`إدارة سندات القبض والصرف • ${periodLabel}`}
            className="mb-4 gap-4 md:mb-6"
            action={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <ActionButton
                onClick={openNewVoucher}
                className="min-h-11 px-4"
                icon={<Plus className="h-4 w-4" />}
              >
                إضافة سند جديد
              </ActionButton>
              <ActionButton
                tone={privacy ? "primary" : "surface"}
                onClick={toggle}
                title={privacy ? "إظهار الأرقام" : "إخفاء الأرقام"}
                aria-label={privacy ? "إظهار الأرقام" : "إخفاء الأرقام"}
                icon={privacy ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              />
              <ActionButton
                onClick={openAudit}
                title="سجل تعديلات السندات"
                aria-label="سجل تعديلات السندات"
                tone="surface"
                icon={<History className="h-4 w-4" />}
              />
              <ActionButton
                onClick={() => { refreshOfflineQueue(); setOfflineOpen(true); }}
                title="طابور العمليات غير المتصلة"
                aria-label="طابور العمليات غير المتصلة"
                tone={offlineQueue.length ? "primary" : "surface"}
                icon={<WifiOff className="h-4 w-4" />}
              >
                {offlineQueue.length > 0 ? offlineQueue.length : undefined}
              </ActionButton>
              <DropdownMenu dir="rtl">
                <DropdownMenuTrigger asChild>
                  <ActionButton tone="surface" title="المزيد من الإجراءات" aria-label="المزيد من الإجراءات" icon={<MoreHorizontal className="h-4 w-4" />} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 rounded-2xl p-1.5">
                  <DropdownMenuItem onClick={exportExcel} className="gap-2 rounded-xl py-2.5"><Download className="h-4 w-4 text-primary" />تصدير Excel</DropdownMenuItem>
                  <DropdownMenuItem onClick={async () => {
                    const rows = await db.listAllPaymentVouchers(reportFilters);
                    await downloadPaymentVouchersReportPdf(rows.map((voucher) => ({
                      ...voucher,
                      voucherNo: String(voucher.voucherNumber || voucher.id.slice(0, 8)),
                      partyName: customers.find((item) => item.id === voucher.customerId)?.name || suppliers.find((item) => item.id === voucher.supplierId)?.name || "جهة غير محددة",
                      paymentMethod: paymentMethodLabel(voucher.paymentMethod),
                      accountName: treasuryAccounts.find((account) => account.id === (voucher.accountId || "acc-cash-main"))?.name || "الخزينة الرئيسية",
                    })), { from: dateFilter.from, to: dateFilter.to, receipts: displayedStats.receipts, payments: displayedStats.payments, balance: displayedStats.balance, shopName: shopSettings.shopName, logoUrl: shopSettings.logoUrl }, `كشف-الدفعات-${dateFilter.from}-${dateFilter.to}.pdf`);
                  }} className="gap-2 rounded-xl py-2.5"><FileText className="h-4 w-4 text-primary" />تصدير PDF</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          } />

          {/* Metrics Grid */}
          <Reveal className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-3">
            <MetricCard mini className="h-full min-h-[122px]" icon={ArrowDownLeft} label="إجمالي المقبوضات" sub={hasAnyMovement ? "خلال الفترة المحددة" : "لا توجد حركة في الفترة"} value={displayedStats.receipts} tone="positive" format={(n) => `${n.toLocaleString()} ج.م`} masked={privacy} />
            <MetricCard mini className="h-full min-h-[122px]" icon={ArrowUpRight} label="إجمالي المدفوعات" sub={hasAnyMovement ? "خلال الفترة المحددة" : "لا توجد حركة في الفترة"} value={displayedStats.payments} tone="danger" format={(n) => `${n.toLocaleString()} ج.م`} masked={privacy} />
            <MetricCard mini className={cn("h-full min-h-[122px]", displayedStats.balance !== 0 && "ring-1 ring-primary/20")} icon={Banknote} label="صافي الرصيد" sub={displayedStats.balance === 0 ? "لا توجد حركة في الفترة" : "المقبوضات ناقص المدفوعات"} value={displayedStats.balance} tone={displayedStats.balance === 0 ? "neutral" : displayedStats.balance > 0 ? "positive" : "danger"} format={(n) => `${n.toLocaleString()} ج.م`} masked={privacy} />
          </Reveal>

          {/* Filters Bar */}
          <div className="sticky-search-bar rounded-2xl p-2.5">
            <div className="relative">
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="البحث في السندات"
                placeholder="ابحث برقم السند أو الفاتورة أو اسم العميل..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-12 rounded-2xl border-none bg-background/50 pe-11 ps-11 shadow-none focus-visible:ring-1 focus-visible:ring-primary/20"
              />
              {search && <button type="button" aria-label="مسح البحث" onClick={() => setSearch("")} className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"><X className="h-4 w-4" /></button>}
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_auto] md:items-center">
              <div className="flex min-h-11 items-center gap-3 rounded-xl bg-background/35 px-3 ring-1 ring-foreground/5">
                <Calendar className="h-4 w-4 shrink-0 text-primary" />
                <span className="shrink-0 text-[11px] font-bold text-muted-foreground">الفترة</span>
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <DatePickerField
                    value={dateFilter.from}
                    onChange={(value) => setDateFilter(prev => ({ ...prev, from: value, to: isSingleDay ? value : prev.to }))}
                    className="h-8 min-w-0 flex-1 border-none bg-transparent p-0 text-xs font-bold"
                  />
                  {!isSingleDay && <><span className="text-[10px] font-bold text-muted-foreground">إلى</span><DatePickerField value={dateFilter.to} onChange={(value) => setDateFilter(prev => ({ ...prev, to: value }))} className="h-8 min-w-0 flex-1 border-none bg-transparent p-0 text-xs font-bold" /></>}
                  {isSingleDay && <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">يوم واحد</span>}
                </div>
              </div>
              <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-background/35 px-2 ring-1 ring-foreground/5">
                <span className="flex items-center gap-1.5 px-2 text-[11px] font-bold text-muted-foreground"><Filter className="h-3.5 w-3.5 text-primary" />نوع الحركة</span>
                <StatTabs
                  value={typeFilter}
                  onChange={setTypeFilter}
                  options={[
                    { value: "all", label: "الكل" },
                    { value: "receipt", label: "قبض", icon: <ArrowDownLeft className="h-3 w-3 text-success" /> },
                    { value: "payment", label: "صرف", icon: <ArrowUpRight className="h-3 w-3 text-danger" /> },
                  ]}
                />
              </div>
              <Button type="button" variant="outline" onClick={() => setAdvancedFiltersOpen((open) => !open)} className="h-11 rounded-xl border-foreground/10 bg-transparent text-xs font-bold">
                <Filter className="ms-2 h-3.5 w-3.5 text-primary" /> فلاتر متقدمة {activeFilterCount > 0 && <span className="ms-1 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">{activeFilterCount}</span>} <ChevronDown className={cn("ms-1 h-3.5 w-3.5 transition-transform", advancedFiltersOpen && "rotate-180")} />
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 px-1 text-xs">
              <span className="text-muted-foreground">فترة سريعة:</span>
              {[['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'هذا الأسبوع'], ['month', 'هذا الشهر']].map(([value, label]) => (
                <button key={value} type="button" aria-pressed={isDatePresetActive(value as DatePreset)} onClick={() => setDatePreset(value as DatePreset)} className={cn("rounded-full px-3 py-1.5 ring-1 transition-colors", isDatePresetActive(value as DatePreset) ? "bg-primary/15 text-primary ring-primary/30" : "text-muted-foreground ring-foreground/10 hover:bg-primary/10 hover:text-primary")}>{label}</button>
              ))}
            </div>
            {advancedFiltersOpen && (
              <div className="mt-2 grid grid-cols-1 gap-2 border-t border-foreground/5 pt-2 sm:grid-cols-3">
                <Select value={paymentMethodFilter} onValueChange={setPaymentMethodFilter}>
                  <SelectTrigger className="h-11 rounded-xl border-foreground/5 bg-transparent text-xs font-bold"><SelectValue placeholder="طريقة الدفع" /></SelectTrigger>
                  <SelectContent><SelectItem value="all">كل طرق الدفع</SelectItem><SelectItem value="cash">نقدي (كاش)</SelectItem><SelectItem value="bank_transfer">تحويل بنكي</SelectItem><SelectItem value="check">شيك بنكي</SelectItem><SelectItem value="vodafone_cash">فودافون كاش</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent>
                </Select>
                <Select value={accountFilter} onValueChange={setAccountFilter}>
                  <SelectTrigger className="h-11 rounded-xl border-foreground/5 bg-transparent text-xs font-bold"><SelectValue placeholder="الخزينة / الحساب" /></SelectTrigger>
                  <SelectContent><SelectItem value="all">كل الخزائن</SelectItem>{treasuryAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                  <SelectTrigger className="h-11 rounded-xl border-foreground/5 bg-transparent text-xs font-bold"><SelectValue placeholder="حالة السند" /></SelectTrigger>
                  <SelectContent><SelectItem value="active">السندات الفعالة</SelectItem><SelectItem value="voided">السندات الملغاة</SelectItem><SelectItem value="all">كل الحالات</SelectItem></SelectContent>
                </Select>
              </div>
            )}
            {(activeFilterCount > 0 || !isDatePresetActive("month")) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-foreground/5 px-1 pt-2">
                <span className="text-[11px] font-bold text-muted-foreground">الفلاتر النشطة:</span>
                {!isDatePresetActive("month") && <button type="button" onClick={() => setDatePreset("month")} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary ring-1 ring-primary/20">{isSingleDay ? "يوم واحد" : periodLabel}<X className="h-3 w-3" /></button>}
                {typeFilter !== "all" && <button type="button" onClick={() => setTypeFilter("all")} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary ring-1 ring-primary/20">{typeFilter === "receipt" ? "قبض" : "صرف"}<X className="h-3 w-3" /></button>}
                {paymentMethodFilter !== "all" && <button type="button" onClick={() => setPaymentMethodFilter("all")} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary ring-1 ring-primary/20">{paymentMethodLabel(paymentMethodFilter)}<X className="h-3 w-3" /></button>}
                {accountFilter !== "all" && <button type="button" onClick={() => setAccountFilter("all")} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary ring-1 ring-primary/20">{treasuryAccounts.find((a) => a.id === accountFilter)?.name || "الخزينة"}<X className="h-3 w-3" /></button>}
                {statusFilter !== "active" && <button type="button" onClick={() => setStatusFilter("active")} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary ring-1 ring-primary/20">{statusFilter === "voided" ? "ملغاة" : "كل الحالات"}<X className="h-3 w-3" /></button>}
                <button type="button" onClick={clearFilters} className="ms-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-muted-foreground underline-offset-4 hover:text-primary hover:underline"><X className="h-3 w-3" />مسح الكل</button>
              </div>
            )}
          </div>


          {/* Vouchers List */}
          <div className="flex flex-col gap-3">
            {displayVouchers.length === 0 ? (
              <EmptyState
                icon={Banknote}
                title="لا توجد حركات مالية في الفترة المحددة"
                hint="جرّب تغيير الفترة أو الفلاتر، أو ابدأ بتسجيل أول سند قبض أو صرف."
                action={<div className="flex flex-wrap justify-center gap-2"><Button type="button" onClick={() => openNewVoucher("receipt")} className="rounded-xl">إضافة سند قبض</Button><Button type="button" variant="outline" onClick={() => openNewVoucher("payment")} className="rounded-xl">إضافة سند صرف</Button></div>}
              />
            ) : displayVouchers.map((voucher, idx) => {
              const isInstantSale = Boolean(voucher.isInstantSale);
              const customer = customers.find(c => c.id === voucher.customerId);
              const supplier = suppliers.find(s => s.id === voucher.supplierId);
              const partyName = customer?.name || supplier?.name || "جهة غير محددة";
              
              return (
                <Reveal key={voucher.id} delay={idx * 0.05}>
                  <div className="group relative flex flex-col items-stretch gap-4 rounded-2xl border border-foreground/10 bg-card/70 p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-5">
                    {/* Status Stripe */}
                    <div className={cn(
                      "absolute right-0 top-0 bottom-0 w-1.5 rounded-r-full",
                      voucher.type === "receipt" ? "bg-success" : "bg-danger"
                    )} />
                    
                    {/* Identity Column */}
                    <div className="flex flex-1 items-center gap-4 min-w-0">
                      <div className={cn(
                        "h-12 w-12 shrink-0 rounded-2xl flex items-center justify-center ring-1",
                        voucher.type === "receipt" ? "bg-success/10 ring-success/20 text-success" : "bg-danger/10 ring-danger/20 text-danger"
                      )}>
                        {voucher.type === "receipt" ? <ArrowDownLeft className="h-6 w-6" /> : <ArrowUpRight className="h-6 w-6" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="font-bold text-lg truncate">{partyName}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted font-bold text-muted-foreground uppercase">
                            {isInstantSale ? "تحصيل فاتورة فورية" : voucher.type === "receipt" ? "سند قبض" : "سند صرف"}
                          </span>
                          <span className="text-[10px] font-bold text-muted-foreground">#{voucher.voucherNumber || voucher.id.slice(0, 8)}</span>
                          <span className={cn("text-[10px] px-2 py-0.5 rounded-full font-bold", voucher.status === "voided" ? "bg-danger/10 text-danger" : "bg-success/10 text-success")}>
                            {voucher.status === "voided" ? "ملغى" : "فعال"}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {format(new Date(voucher.voucherDate), "dd MMMM yyyy", { locale: ar })}
                          </span>
                          <span className="text-[11px]">إنشاء: {format(new Date(voucher.createdAt), "dd/MM/yyyy hh:mm a", { locale: ar })}</span>
                          <span className={cn("text-[10px] font-bold", voucher.paymentId || voucher.invoiceId || isInstantSale ? "text-primary" : "text-muted-foreground")}>
                            {(() => {
                              const linkedInvId =
                                voucher.invoiceId ||
                                (voucher.paymentId ? payments.find((p) => p.id === voucher.paymentId)?.invoiceId ?? null : null);
                              const resolvedNo =
                                voucher.invoiceNumber != null && String(voucher.invoiceNumber).trim() !== ""
                                  ? String(voucher.invoiceNumber).replace(/^#/, "")
                                  : linkedInvId
                                    ? String(invoiceNumber(invoices, linkedInvId)).replace(/^#/, "")
                                    : null;
                              return voucher.paymentId || voucher.invoiceId || isInstantSale
                                ? `فاتورة #${resolvedNo || "غير محدد"}`
                                : "سند مستقل";
                            })()}
                          </span>
                          <span className="flex items-center gap-1 truncate max-w-[200px]">
                            <Receipt className="h-3 w-3" />
                            {voucher.description || "بدون وصف"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Value Column */}
                    <div className="flex flex-row items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3 sm:flex-col sm:items-end sm:justify-start sm:border-t-0 sm:border-x sm:px-8 sm:pt-0">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-[0.12em]">المبلغ</span>
                      <span className={cn(
                        "text-2xl font-black tabular-nums",
                        voucher.type === "receipt" ? "text-success" : "text-danger",
                         blurCls
                      )} dir="ltr">
                        {voucher.type === "receipt" ? "+" : "-"}{voucher.amount.toLocaleString()}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-medium">{paymentMethodLabel(voucher.paymentMethod)}</span>
                      <span className="text-[10px] text-muted-foreground">{treasuryAccounts.find((account) => account.id === (voucher.accountId || "acc-cash-main"))?.name || voucher.accountId || "الخزينة الرئيسية"}</span>
                    </div>

                    {/* Actions Column */}
                    <div className="flex gap-2">
                      {voucher.status === "voided" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            if (!(await confirm({ description: "سيتم استعادة السند إلى السندات الفعالة. إذا كانت الدفعة المرتبطة ملغاة فلن تتم الاستعادة.", tone: "default", confirmLabel: "استعادة السند" }))) return;
                            try {
                              await db.restorePaymentVoucher(voucher.id);
                              toast.success("تمت استعادة السند إلى البرنامج");
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "تعذر استعادة السند");
                            }
                          }}
                          className="h-10 w-10 rounded-full text-success opacity-100 transition-opacity hover:bg-success/10 sm:opacity-0 sm:group-hover:opacity-100"
                          title="استعادة السند"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      )}
                      {voucher.paymentId && !voucher.isHistoricalInvoicePayment && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            if (!(await confirm({ description: "سيتم إلغاء السند والدفعة المرتبطة به، وإعادة حساب المتبقي على الفاتورة ورصيد العميل وعكس حركة الخزينة. هل تريد المتابعة؟", tone: "danger", confirmLabel: "إلغاء الدفعة" }))) return;
                            try {
                              await db.voidPaymentVoucherWithPayment(voucher.id);
                              toast.success("تم إلغاء الدفعة وتحديث الفاتورة والعميل");
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "تعذر إلغاء الدفعة المرتبطة");
                            }
                          }}
                          className="h-10 w-10 rounded-full text-danger opacity-100 transition-opacity hover:bg-danger/10 sm:opacity-0 sm:group-hover:opacity-100"
                          title="إلغاء الدفعة والفاتورة المرتبطة"
                        >
                          <Wallet className="h-4 w-4" />
                        </Button>
                      )}
                      {!isInstantSale && !voucher.isHistoricalInvoicePayment && <Button
                        variant="ghost"
                        size="icon"
                        disabled={voucher.status === "voided" || Boolean(voucher.paymentId)}
                        onClick={() => openEditVoucher(voucher)}
                        className="h-10 w-10 rounded-full text-primary opacity-100 transition-opacity hover:bg-primary/10 sm:opacity-0 sm:group-hover:opacity-100"
                        title={voucher.paymentId ? "عدّل الدفعة من شاشة الفاتورة" : "تعديل السند"}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>}
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!customer}
                        onClick={() => customer && navigate({ to: "/customers/$customerId", params: { customerId: customer.id } })}
                        className="h-10 w-10 rounded-full text-success opacity-100 transition-opacity hover:bg-success/10 sm:opacity-0 sm:group-hover:opacity-100"
                        title="فتح حساب العميل"
                      >
                        <User className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => printVoucher(voucher)}
                        className="h-10 w-10 rounded-full text-muted-foreground opacity-100 transition-opacity hover:bg-muted sm:opacity-0 sm:group-hover:opacity-100"
                        title="طباعة السند"
                      >
                        <FileText className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          setAuditCustomerId(voucher.customerId || null);
                          setAuditDateFilter({ from: "2000-01-01", to: format(new Date(), "yyyy-MM-dd") });
                          setAuditOpen(true);
                        }}
                        className="h-10 w-10 rounded-full text-muted-foreground opacity-100 transition-opacity hover:bg-muted sm:opacity-0 sm:group-hover:opacity-100"
                        title="سجل تعديلات العميل المرتبط بالسند"
                      >
                        <History className="h-4 w-4" />
                      </Button>
                      {!isInstantSale && !voucher.isHistoricalInvoicePayment && <Button
                        variant="ghost" 
                        size="icon" 
                        onClick={async () => {
                          if (!(await confirm({ description: "سيتم إلغاء السند مع الاحتفاظ بسجله وعدم حذفه نهائيًا. هل تريد المتابعة؟", tone: "danger", confirmLabel: "إلغاء السند" }))) return;
                          try {
                            await removePaymentVoucher(voucher.id);
                            toast.success("تم إلغاء السند بنجاح");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "حدث خطأ أثناء الحذف");
                          }
                        }}
                        className="h-10 w-10 rounded-full text-danger opacity-100 transition-opacity hover:bg-danger/10 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>}
                    </div>
                  </div>
                </Reveal>
              );
            })}

            {pageCount > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <Button variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>السابق</Button>
                <span className="text-sm font-bold text-muted-foreground">صفحة {page} من {pageCount}</span>
                <Button variant="outline" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>التالي</Button>
              </div>
            )}
          </div>
        </div>
      </PageTransition>

      <Dialog open={offlineOpen} onOpenChange={setOfflineOpen}>
        <DialogContent dir="rtl" className="max-w-xl rounded-[2rem]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><WifiOff className="h-5 w-5 text-warning" />طابور العمليات غير المتصلة</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl bg-muted/50 p-3 text-sm">
              <span>{offlineQueue.length ? `يوجد ${offlineQueue.length} عملية بانتظار المزامنة` : "لا توجد عمليات معلقة"}</span>
              <Button variant="outline" size="sm" onClick={async () => {
                const before = offlineQueue.length;
                const synced = await drainOfflineQueue();
                refreshOfflineQueue();
                const remaining = getOfflineQueue().length;
                if (remaining === 0) toast.success(`تمت مزامنة ${synced || before} عملية بنجاح`);
                else if (synced > 0) toast.warning(`تمت مزامنة ${synced} عملية، وما زالت ${remaining} تحتاج معالجة`);
                else {
                  const failed = getOfflineQueue().filter((entry) => entry.lastError).slice(0, 2);
                  toast.error("تعذرت مزامنة العمليات", {
                    description: failed.map((entry) => formatOfflineError(entry.lastError)).join(" • ") || "افتح تفاصيل كل عملية لمعرفة السبب.",
                  });
                }
              }} disabled={!offlineQueue.length}>
                <RefreshCw className="ms-2 h-4 w-4" />مزامنة الكل
              </Button>
            </div>
            {offlineQueue.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-2xl border border-foreground/10 p-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{String((item.payload as { name?: string })?.name || item.tableName)}</div>
                  <div className="text-xs text-muted-foreground">محاولات: {item.retries} · {format(new Date(item.createdAt), "dd/MM/yyyy hh:mm a", { locale: ar })}</div>
                  {item.lastError && <div className="mt-1 truncate text-[11px] text-danger" title={item.lastError}>آخر خطأ: {item.lastError}</div>}
                </div>
                <Button variant="outline" size="sm" onClick={async () => { try { await retryOfflineQueueItem(item.id); toast.success("تمت المزامنة"); } catch (error) { toast.error(error instanceof Error ? error.message : "تعذرت المزامنة، راجع آخر خطأ أسفل العملية"); } refreshOfflineQueue(); }}>
                  إعادة المحاولة
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={auditOpen} onOpenChange={setAuditOpen}>
        <DialogContent dir="rtl" className="max-h-[min(820px,calc(100dvh-2rem))] max-w-4xl overflow-y-auto rounded-[2rem]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" />{auditCustomerId ? "سجل تعديلات العميل" : "سجل التدقيق المالي"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2 rounded-2xl bg-muted/40 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select value={auditRecordType} onValueChange={(value) => setAuditRecordType(value as typeof auditRecordType)}>
              <SelectTrigger className="h-10 rounded-xl bg-background text-xs font-bold"><SelectValue placeholder="نوع السجل" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل العمليات المالية</SelectItem>
                <SelectItem value="payment_vouchers">سندات القبض والصرف</SelectItem>
                <SelectItem value="payments">دفعات الفواتير</SelectItem>
                <SelectItem value="treasury_transactions">حركات الخزينة</SelectItem>
              </SelectContent>
            </Select>
            <Select value={auditOperation} onValueChange={(value) => setAuditOperation(value as typeof auditOperation)}>
              <SelectTrigger className="h-10 rounded-xl bg-background text-xs font-bold"><SelectValue placeholder="نوع العملية" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل العمليات</SelectItem>
                <SelectItem value="insert">إنشاء</SelectItem>
                <SelectItem value="update">تعديل</SelectItem>
                <SelectItem value="delete">حذف</SelectItem>
              </SelectContent>
            </Select>
            <Select value={auditActorUserId} onValueChange={setAuditActorUserId}>
              <SelectTrigger className="h-10 rounded-xl bg-background text-xs font-bold"><SelectValue placeholder="المستخدم" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل المستخدمين</SelectItem>
                {Array.from(new Map(auditEvents.filter((event) => event.actorUserId).map((event) => [event.actorUserId, event.actorName || "مستخدم بدون اسم"])).entries()).map(([id, name]) => (
                  <SelectItem key={id} value={id!}>{name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1 rounded-xl bg-background px-2">
              <DatePickerField value={auditDateFilter.from} onChange={(value) => setAuditDateFilter((current) => ({ ...current, from: value }))} className="h-9 min-w-0 flex-1 border-none bg-transparent p-0 text-[11px]" />
              <span className="text-[10px] text-muted-foreground">إلى</span>
              <DatePickerField value={auditDateFilter.to} onChange={(value) => setAuditDateFilter((current) => ({ ...current, to: value }))} className="h-9 min-w-0 flex-1 border-none bg-transparent p-0 text-[11px]" />
            </div>
          </div>
          {auditLoading ? <div className="py-12 text-center text-muted-foreground">جاري تحميل السجل...</div> : auditEvents.length === 0 ? (
            <EmptyState icon={History} title="لا توجد حركات تدقيق" hint="جرّب تغيير الفترة أو الفلاتر لعرض عمليات الدفعات والخزينة." />
          ) : (
            <div className="space-y-3">
              {(auditRecordType === "all"
                ? auditEvents.filter((candidate) => {
                    if (candidate.recordType !== "treasury_transactions") return true;
                    const candidateAfter = candidate.afterData ?? {};
                    const candidateBefore = candidate.beforeData ?? {};
                    const candidateReference = String(candidateAfter.reference_number ?? candidateBefore.reference_number ?? "");
                    return !candidateReference.startsWith("invoice-payment:");
                  })
                : auditEvents
              ).map((event) => {
                const after = event.afterData ?? {};
                const before = event.beforeData ?? {};
                const referenceNumber = String(after.reference_number ?? before.reference_number ?? "");
                const relatedTreasury = event.recordType === "payments"
                  ? auditEvents.find((candidate) => {
                      if (candidate.recordType !== "treasury_transactions") return false;
                      const candidateAfter = candidate.afterData ?? {};
                      const candidateBefore = candidate.beforeData ?? {};
                      const candidateReference = String(candidateAfter.reference_number ?? candidateBefore.reference_number ?? "");
                      return candidateReference === `invoice-payment:${event.recordId ?? ""}`;
                    })
                  : null;
                const linkedPaymentId = event.recordType === "treasury_transactions" && referenceNumber.startsWith("invoice-payment:")
                  ? referenceNumber.slice("invoice-payment:".length)
                  : null;
                const linkedPayment = linkedPaymentId
                  ? auditEvents.find((candidate) => candidate.recordType === "payments" && candidate.recordId === linkedPaymentId)
                  : null;
                const invoiceId = String(after.invoice_id ?? before.invoice_id ?? linkedPayment?.afterData?.invoice_id ?? linkedPayment?.beforeData?.invoice_id ?? "");
                const linkedInvoice = invoiceId ? invoices.find((invoice) => invoice.id === invoiceId) : null;
                const invoiceDisplayNumber = event.invoiceNumber
                  ?? linkedPayment?.invoiceNumber
                  ?? (linkedInvoice ? invoiceNumber(invoices, linkedInvoice.id) : null);
                const voucherNumber = after.voucher_number ?? before.voucher_number;
                const operationLabel = event.operation === "insert" ? "إنشاء" : event.operation === "update" ? "تعديل" : "حذف";
                const recordLabel = event.recordType === "payments" ? "دفعة فاتورة" : event.recordType === "treasury_transactions" ? "حركة خزينة" : "سند قبض/صرف";
                const title = event.recordType === "payments"
                  ? `دفعة فاتورة${invoiceDisplayNumber ? ` #${invoiceDisplayNumber}` : ""}`
                  : event.recordType === "treasury_transactions" && invoiceDisplayNumber
                    ? `حركة خزينة مرتبطة بفاتورة #${invoiceDisplayNumber}`
                    : voucherNumber
                      ? `${recordLabel} #${String(voucherNumber)}`
                      : recordLabel;
                const amountValue = after.amount ?? before.amount;
                const amountScale = event.recordType === "treasury_transactions" ? 1 : 100;
                const displayAmount = amountValue == null
                  ? "—"
                  : `${fmt(Number(amountValue) / amountScale)} ج.م`;
                return (
                  <div key={event.id} className="rounded-2xl border border-foreground/10 bg-card/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-bold"><span className="rounded-full bg-primary/10 px-2 py-1 text-primary">{operationLabel}</span><span>{title}</span>{relatedTreasury && <span className="rounded-full bg-success/10 px-2 py-1 text-[10px] font-bold text-success">حركة خزينة تلقائية</span>}</div>
                      <span className="text-xs text-muted-foreground">{format(new Date(event.createdAt), "dd/MM/yyyy hh:mm:ss a", { locale: ar })}</span>
                    </div>
                    <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <span>المستخدم: {event.actorName || (event.actorUserId ? "مستخدم بدون اسم" : "النظام")}</span>
                      <span>السبب: {event.reason || "—"}</span>
                      <span>الحالة: {String(after.status ?? before.status ?? "—")}</span>
                      <span>المبلغ: {displayAmount}</span>
                      {relatedTreasury && <span>الخزينة: تم تسجيل حركة مرتبطة تلقائيًا</span>}
                      <span>القيمة القديمة: {before.amount == null ? "—" : `${fmt(Number(before.amount) / amountScale)} ج.م`}</span>
                      <span>القيمة الجديدة: {after.amount == null ? "—" : `${fmt(Number(after.amount) / amountScale)} ج.م`}</span>
                    </div>
                    <details className="mt-3 text-[10px] text-muted-foreground">
                      <summary className="cursor-pointer select-none">تفاصيل تقنية</summary>
                      <div className="mt-1 break-all">معرف العملية الداخلي: {event.recordId || "—"}</div>
                      {linkedPaymentId && <div className="break-all">مرتبطة بالدفعة: {linkedPaymentId}</div>}
                    </details>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent dir="rtl" className="flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-xl flex-col overflow-hidden rounded-[1.5rem] border-none bg-card p-0 shadow-2xl sm:w-[calc(100vw-2rem)]">
          <div className="shrink-0 border-b border-[var(--hairline)] bg-card px-5 py-4 sm:px-7 sm:py-5">
            <DialogTitle className="text-xl font-bold sm:text-2xl">{editingVoucher ? "تعديل السند" : "تسجيل سند جديد"}</DialogTitle>
            <p className="mt-1 text-xs text-muted-foreground">{editingVoucher ? "تعديل بيانات السند الفعال" : "سجّل حركة القبض أو الصرف في الخزينة"}</p>
          </div>
          <form id="payment-voucher-form" onSubmit={handleSave} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 custom-scrollbar sm:px-7 sm:py-6">
            <div className="space-y-6">
              <section className="space-y-3">
                <h3 className="text-sm font-bold text-foreground">نوع السند والجهة</h3>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                <Button 
                  type="button" 
                  variant="ghost" 
                  className={cn("rounded-xl gap-2 h-11 transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-300", dialogType === "receipt" && "bg-background shadow-sm text-success")}
                  onClick={() => { setDialogType("receipt"); if (!editingVoucher) { setDialogPartyId(""); setDialogInvoiceId("independent"); } }}
                >
                  <ArrowDownLeft className="h-4 w-4" />
                  سند قبض
                </Button>
                <Button 
                  type="button" 
                  variant="ghost"
                  className={cn("rounded-xl gap-2 h-11 transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-300", dialogType === "payment" && "bg-background shadow-sm text-danger")}
                  onClick={() => { setDialogType("payment"); if (!editingVoucher) { setDialogPartyId(""); setDialogInvoiceId("independent"); } }}
                >
                  <ArrowUpRight className="h-4 w-4" />
                  سند صرف
                </Button>
                <input type="hidden" name="type" value={dialogType} />
                </div>

                <div className="space-y-2">
                  <Label className="pr-1 text-xs font-bold text-muted-foreground">
                   {dialogType === "payment" ? "جهة الصرف (المورد)" : "جهة القبض (العميل)"}
                  </Label>
                  {dialogType === "payment" ? (
                    <Select key={dialogType} name="partyId" value={dialogPartyId} onValueChange={(value) => { setDialogPartyId(value); if (dialogType !== "receipt") setDialogInvoiceId("independent"); }} required>
                      <SelectTrigger className="h-12 rounded-2xl bg-foreground/[0.02] border-foreground/5 pe-4 focus:bg-background transition-[background-color,border-color,color,box-shadow,transform,opacity]">
                        <SelectValue placeholder="اختر المورد..." />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {suppliers.map(s => <SelectItem key={s.id} value={s.id} className="font-bold">{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Popover open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          aria-haspopup="listbox"
                          aria-expanded={customerPickerOpen}
                          className="h-12 w-full justify-between rounded-2xl border-foreground/5 bg-foreground/[0.02] px-4 text-right font-bold hover:bg-background"
                        >
                          <span className={cn("truncate", !dialogPartyId && "text-muted-foreground")}>
                            {dialogPartyId ? customers.find((customer) => customer.id === dialogPartyId)?.name || "عميل غير موجود" : "اختر العميل..."}
                          </span>
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent dir="rtl" align="start" className="w-[--radix-popover-trigger-width] min-w-[18rem] overflow-hidden rounded-2xl border-border/70 bg-card/95 p-0 shadow-[0_24px_70px_-28px_hsl(0_0%_0%/0.8)] backdrop-blur-xl">
                        <Command>
                          <CommandInput placeholder="ابحث باسم العميل أو الهاتف..." />
                          <CommandList>
                            <CommandEmpty>لا يوجد عميل مطابق</CommandEmpty>
                            <CommandGroup>
                              {customers.map((customer) => (
                                <CommandItem
                                  key={customer.id}
                                  value={`${customer.name} ${customer.phone || ""}`}
                                  onSelect={() => {
                                    setDialogPartyId(customer.id);
                                    setDialogLegacyInstallments([]);
                                    setDialogInvoiceId("independent");
                                    setCustomerPickerOpen(false);
                                  }}
                                  className="gap-3 rounded-xl px-3 py-3 font-bold"
                                >
                                  <User className="h-4 w-4 shrink-0 text-primary" />
                                  <span className="min-w-0 flex-1 truncate">{customer.name}</span>
                                  {customer.phone && <span className="text-[11px] font-medium text-muted-foreground" dir="ltr">{customer.phone}</span>}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>

                {dialogType === "receipt" && dialogPartyId && !editingVoucher && (
                  <div className="space-y-2">
                    <Label className="pr-1 text-xs font-bold text-muted-foreground">ربط السند بحساب العميل</Label>
                    <Select value={dialogInvoiceId} onValueChange={setDialogInvoiceId}>
                      <SelectTrigger className="h-12 rounded-2xl pr-4 bg-success/[0.04] border-success/20">
                        <SelectValue placeholder="اختر الفاتورة أو اتركه كسند مستقل" />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        <SelectItem value="independent" className="font-bold">سند مستقل — لا يغيّر مديونية الفواتير</SelectItem>
                        {dialogInvoices.map((invoice) => (
                          <SelectItem key={invoice.id} value={invoice.id} className="font-bold">
                            فاتورة #{invoiceNumber(invoices, invoice.id)} — المتبقي {fmt(Math.max(0, invoice.total - invoice.paid))} ج.م
                          </SelectItem>
                        ))}
                        {dialogLegacyInstallments.filter((row) => row.remainingAmount > 0).map((row) => (
                          <SelectItem key={`legacy:${row.id}`} value={`legacy:${row.id}`} className="font-bold">
                            حساب قديم · قسط #{row.installmentNumber} — المتبقي {fmt(row.remainingAmount)} ج.م
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      عند اختيار فاتورة أو قسط من الحساب القديم، سيظهر المبلغ في حساب العميل ويُحدَّث المتبقي تلقائيًا. أما «سند مستقل» فيسجل حركة خزينة فقط.
                    </p>
                  </div>
                )}
              </section>

              <section className="space-y-3 border-t border-foreground/10 pt-5">
                <h3 className="text-sm font-bold text-foreground">البيانات المالية</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="pr-1 text-xs font-bold text-muted-foreground">المبلغ</Label>
                    {selectedPaymentRemaining !== null && <span className="text-[11px] font-bold text-success">متبقي القسط: {fmt(selectedPaymentRemaining)} ج.م</span>}
                  </div>
                  <div className="relative">
                    <Banknote className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-foreground" />
                    <Input 
                      id="amount" 
                      name="amount" 
                       type="number" min="0.01" max={selectedPaymentRemaining ?? undefined} step="0.01" inputMode="decimal"
                      required 
                      placeholder="0.00"
                      value={dialogAmount}
                      onChange={(event) => setDialogAmount(event.target.value)}
                      className="h-14 rounded-xl border-primary/20 bg-primary/[0.04] pe-11 text-center text-2xl font-black focus:bg-background"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="pr-1 text-xs font-bold text-muted-foreground">تاريخ السند</Label>
                  <DatePickerField
                    value={voucherDate}
                    onChange={setVoucherDate}
                    id="voucherDate"
                    name="voucherDate"
                    className="h-14 rounded-xl bg-foreground/[0.02] border-foreground/10 text-sm font-bold"
                  />
                </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                  <Label className="pr-1 text-xs font-bold text-muted-foreground">طريقة الدفع</Label>
                 <Select name="paymentMethod" value={dialogPaymentMethod} onValueChange={setDialogPaymentMethod}>
                  <SelectTrigger className="h-12 rounded-2xl pr-4 bg-foreground/[0.02] border-foreground/5 focus:bg-background transition-[background-color,border-color,color,box-shadow,transform,opacity]">
                    <div className="flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-foreground" />
                      <SelectValue />
                    </div>
                  </SelectTrigger>
                  <SelectContent dir="rtl" className="max-h-[min(18rem,calc(100dvh-12rem))]">
                    <SelectItem value="cash" className="font-bold">نقدي (كاش)</SelectItem>
                    <SelectItem value="bank_transfer" className="font-bold">تحويل بنكي</SelectItem>
                    <SelectItem value="check" className="font-bold">شيك بنكي</SelectItem>
                    <SelectItem value="vodafone_cash" className="font-bold">فودافون كاش</SelectItem>
                    <SelectItem value="other" className="font-bold">وسيلة أخرى</SelectItem>
                  </SelectContent>
                </Select>
                  </div>

                  <div className="space-y-2">
                <Label className="pr-1 text-xs font-bold text-muted-foreground">الخزينة / الحساب</Label>
                <Select value={dialogAccountId} onValueChange={setDialogAccountId}>
                  <SelectTrigger className="h-12 rounded-2xl pr-4 bg-foreground/[0.02] border-foreground/5">
                    <SelectValue placeholder="اختر الحساب..." />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {treasuryAccounts.map((account) => (
                      <SelectItem key={account.id} value={account.id} className="font-bold">
                        {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                  </div>
                </div>
              </section>

              <section className="space-y-3 border-t border-foreground/10 pt-5">
                <h3 className="text-sm font-bold text-foreground">ملاحظات</h3>
                <div className="space-y-2">
                <Label className="pr-1 text-xs font-bold text-muted-foreground">الوصف أو سبب الحركة</Label>
                <div className="relative">
                  <Receipt className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input 
                    id="description" 
                    name="description" 
                    placeholder="اكتب تفاصيل إضافية هنا..."
                    value={dialogDescription}
                    onChange={(event) => setDialogDescription(event.target.value)}
                    className="h-12 rounded-xl bg-foreground/[0.02] border-foreground/10 focus:bg-background pe-11 text-sm"
                  />
                </div>
                </div>
              </section>
            </div>

          </form>
          <div className="shrink-0 border-t border-[var(--hairline)] bg-card p-4 sm:px-7 sm:py-5">
            <div className="mb-3 flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>{dialogType === "receipt" ? "سند قبض" : "سند صرف"}</span>
              <span>{paymentMethodLabel(dialogPaymentMethod)}</span>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} className="h-11 rounded-xl border-foreground/10 hover:bg-foreground/5 sm:w-28">إلغاء</Button>
              <Button form="payment-voucher-form" type="submit" disabled={isSaving || !dialogPartyId || !(Number(dialogAmount) > 0) || !voucherDate} className={cn("h-11 flex-1 rounded-xl font-black shadow-sm transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-300", dialogType === "payment" && "bg-danger text-white hover:bg-danger/90")}>
                {isSaving ? "جاري التسجيل..." : "تسجيل السند"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

    </AppShell>
  );
}
