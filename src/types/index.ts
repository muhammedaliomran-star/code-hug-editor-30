import type { ColorPalette } from "@/lib/theme";

export type { ColorPalette };

// Re-export types from constants (single source of truth, avoids circular deps)
import type {
  ExpenseCategory,
  WarehouseSeason,
  NumeralsFormat,
  AutoBackupFrequency,
  ThemeMode,
  PrintPaper,
  ShopSettings,
} from "./constants";

export type {
  ExpenseCategory,
  WarehouseSeason,
  NumeralsFormat,
  AutoBackupFrequency,
  ThemeMode,
  PrintPaper,
  ShopSettings,
} from "./constants";

// ─── Core Types ───────────────────────────────────────────

export type CustomerStatus = "committed" | "neutral" | "defaulter";
export type CustomerType = "installment" | "cash";
export type CustomerSegment = "regular" | "vip" | "wholesale" | "retail" | "new";
export type CustomerContactPreference = "whatsapp" | "phone" | "sms" | "none";
export type CustomerPaymentPreference = "cash" | "card" | "bank_transfer" | "other";
export type InvoiceStatus = "draft" | "held" | "paid" | "pending" | "cancelled" | "returned_partial" | "returned_full";
export type InvoicePaymentStatus = "unpaid" | "partial" | "paid" | "overdue";
export type PurchasePaymentType = "cash" | "credit";
export type PurchaseStatus = "draft" | "posted" | "cancelled";
export type ShipmentStatus = "pending" | "processing" | "shipped" | "delivered" | "returned" | "cancelled";
export type ShipmentCollectionStatus = "uncollected" | "collected" | "settled";
export type AuthProvider = "google" | "email" | "unknown";

// ─── Invoice form row ─────────────────────────────────────

export type ProductRow = {
  id: string;
  name: string;
  cost: string;
  price: string;
  stockId?: string;
  variantId?: string;
  size?: string;
  quantity: string;
  discount?: string;
  taxPct?: string;
  serialNumbers?: string;
  notes?: string;
  unit?: string;
};

// ─── Interfaces ───────────────────────────────────────────


export interface Branch {
  id: string;
  name: string;
  location: string | null;
  phone: string | null;
  managerName: string | null;
  isMain: boolean;
  createdAt: string;
}

export interface PaymentVoucher {
  id: string;
  customerId: string | null;
  supplierId: string | null;
  amount: number;
  type: "receipt" | "payment";
  paymentMethod: string;
  description: string | null;
  voucherDate: string;
  partyName?: string;
  partyPhone?: string;
  createdAt: string;
  createdBy?: string | null;
  createdByName?: string | null;
  paymentId?: string | null;
  invoiceNumber?: string | number | null;
  voucherNumber?: number | null;
  accountId?: string | null;
  status?: "active" | "voided";
  voidedAt?: string | null;
  voidReason?: string | null;
}

export interface Customer {
  id: string;
  customerCode?: number;
  name: string;
  phone: string;
  rating: number;
  status: CustomerStatus;
  customerType: CustomerType;
  notes: string | null;
  frozen: boolean;
  address: string | null;
  joiningDate: string;
  creditLimit: number;
  dueDay: number;
  openingBalance: number;
  /** Cumulative approved customer-level discounts/write-offs, in display currency. */
  balanceAdjustment?: number;
  nationalId?: string;
  paperLedgerNumber?: string;
  segment?: CustomerSegment;
  assignedStaffId?: string | null;
  preferredContact?: CustomerContactPreference;
  preferredPaymentMethod?: CustomerPaymentPreference;
  debtAlertThreshold?: number;
  dueNotifications?: boolean;
  tags?: string[];
  createdAt: string;
  archived?: boolean;
  archivedAt?: string | null;
}

export interface Invoice {
  id: string;
  customerId: string;
  total: number;
  downPayment: number;
  monthlyInstallment: number;
  firstDueDate: string;
  paid: number;
  notes: string | null;
  internalNote?: string | null;
  createdAt: string;
  discountPct?: number;
  discountAmount?: number;
  taxPct?: number;
  taxAmount?: number;
  status?: InvoiceStatus;
  archived?: boolean;
  archivedAt?: string | null;
  archiveReason?: string | null;
  deleted?: boolean;
  deletedAt?: string | null;
  deleteReason?: string | null;
  branchId?: string | null;
  cashierId?: string | null;
  source?: "pos" | "online" | "return" | "other" | string | null;
  invoiceNumber?: string;
  date?: string;
  receiptToken?: string;
  downPaymentMethod?: string;
  downPaymentAccountId?: string | null;
  downPaymentReference?: string | null;
  splitCashAmount?: number;
  splitElectronicAmount?: number;
  splitElectronicMethod?: string | null;
  externalOrderNumber?: string | null;
  attachmentPath?: string | null;
  internalNote?: string | null;
}

export interface Payment {
  id: string;
  invoiceId: string;
  amount: number;
  paidAt: string;
  paymentMethod?: string;
  accountId?: string | null;
  referenceNumber?: string | null;
  installmentDueDate?: string | null;
  voided?: boolean;
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  name: string;
  cost: number;
  price: number;
  quantity: number;
  discountPct: number;
  discountAmount: number;
  taxPct: number;
  taxAmount: number;
  lineTotal: number;
  serialNumbers: string[];
  stockItemId?: string | null;
  createdAt: string;
}

export interface ShipmentCarrier {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  baseCost: number;
  active: boolean;
  createdAt: string;
  /** Phase 2 (security review): per-carrier portal secret. Owner eyes only. */
  courierToken?: string | null;
}

export interface ShippingZone {
  id: string;
  name: string;
  carrierId: string;
  deliveryCost: number;
  estimatedDays: number;
  createdAt: string;
}

export interface Shipment {
  id: string;
  invoiceId: string | null;
  carrierId: string | null;
  zoneId: string | null;
  trackingNumber: string | null;
  status: ShipmentStatus;
  recipientName: string | null;
  recipientPhone: string | null;
  deliveryAddress: string | null;
  actualDeliveryDate: string | null;
  processingAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  returnedAt: string | null;
  statusUpdatedBy: string | null;
  shippingCost: number;
  codAmount: number;
  collectionStatus: ShipmentCollectionStatus;
  collectedAt: string | null;
  settledAt: string | null;
  weightKg: number;
  pieces: number;
  expectedDeliveryDate: string | null;
  notes: string | null;
  createdAt: string;
}

export interface Expense {
  id: string;
  amount: number;
  category: ExpenseCategory;
  expenseDate: string;
  notes: string | null;
  createdAt: string;
  /** Treasury account the expense was deducted from (DB column `expenses.account_id`). */
  accountId?: string | null;
  /** Branch the expense belongs to (DB column `expenses.branch_id`). */
  branchId?: string | null;
}

export interface Supplier {
  id: string;
  code?: number;
  name: string;
  contact: string;
  email?: string | null;
  address?: string | null;
  category?: string | null;
  tags?: string[];
  taxNumber?: string | null;
  commercialRegister?: string | null;
  preferredContactMethod?: "phone" | "whatsapp" | "email" | "other" | null;
  preferredPaymentMethod?: "cash" | "bank" | "transfer" | "other" | null;
  paymentTermDays?: number;
  creditLimit?: number;
  status?: "active" | "paused";
  /** Soft-deleted suppliers remain available for historical purchases. */
  archived?: boolean;
  archivedAt?: string | null;
  joinedAt?: string | null;
  attachmentUrl?: string | null;
  notes: string | null;
  openingBalance: number;
  nationalId?: string;
  createdAt: string;
}

export interface Purchase {
  id: string;
  supplierId: string;
  purchaseNumber?: number;
  supplierInvoiceNumber?: string | null;
  total: number;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  shippingAmount?: number;
  paidAmount?: number;
  dueDate?: string | null;
  status?: PurchaseStatus;
  archived?: boolean;
  archivedAt?: string | null;
  archiveReason?: string | null;
  deleted?: boolean;
  deletedAt?: string | null;
  deleteReason?: string | null;
  paymentType: PurchasePaymentType;
  purchaseDate: string;
  notes: string | null;
  attachmentPath?: string | null;
  attachments?: PurchaseAttachment[];
  createdAt: string;
}

export interface PurchaseAttachment {
  id: string;
  purchaseId: string;
  storagePath: string;
  originalName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  createdAt: string;
}

export interface PurchaseItem {
  id: string;
  purchaseId: string;
  name: string;
  unitCost: number;
  quantity: number;
  unit?: string;
  batchNumber?: string | null;
  expiryDate?: string | null;
  createdAt: string;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  purchaseId?: string | null;
  amount: number;
  paidAt: string;
  paymentMethod?: string | null;
  notes?: string | null;
  voided?: boolean;
  voidedAt?: string | null;
  voidedReason?: string | null;
}

export interface ReturnRecord {
  id: string;
  invoiceId: string | null;
  purchaseId?: string | null;
  type: "sale" | "supplier";
  totalAmount: number;
  reason: string | null;
  notes: string | null;
  createdAt: string;
  status?: "active" | "voided";
  voidedAt?: string | null;
  voidReason?: string | null;
}

export interface ReturnItem {
  id: string;
  returnId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  createdAt: string;
}

export interface WarehouseItem {
  id: string;
  name: string;
  quantity: number;
  unitCost: number;
  salePrice: number;
  season: WarehouseSeason;
  category: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVariant {
  id: string;
  name?: string;
  size?: string | null;
  color?: string | null;
  barcode?: string | null;
  quantity?: number;
  salePrice?: number;
  lastUnitCost?: number;
  costPrice?: number;
}

export interface SplitPaymentDetail {
  cash: number;
  electronic: number;
  method?: string;
  reference?: string;
}

export interface StockItem {
  id: string;
  productCode?: number;
  name: string;
  quantity: number;
  reservedQuantity?: number;
  lastUnitCost: number;
  baseCost?: number;
  transportCost?: number;
  rentCost?: number;
  wastePct?: number;
  salePrice: number;
  barcode: string | null;
  size: string | null;
  itemType: string | null;
  minStock: number;
  archived?: boolean;
  imageUrl?: string | null;
  supplierId?: string | null;
  category?: string | null;
  createdAt: string;
  updatedAt: string;
  variants?: ProductVariant[];
  lowStockAlert?: number;
  season?: string | null;
  notes?: string | null;
}

export interface SalesDraftItem {
  id: string;
  stockId?: string | null;
  name: string;
  cost: number;
  price: number;
  discountPct: number;
  taxPct: number;
  quantity: number;
}

export interface SalesDraft {
  id: string;
  draftNumber: number;
  customerId?: string | null;
  total: number;
  discountPct: number;
  discountAmount: number;
  taxPct: number;
  taxAmount: number;
  notes?: string | null;
  status: "draft" | "held" | "cancelled" | "expired" | "converted";
  depositTotal: number;
  depositMethod?: string;
  depositAccountId?: string | null;
  depositReference?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  items: SalesDraftItem[];
}

export interface StockHistoryEntry {
  id: string;
  date: string;
  type: "purchase" | "sale" | "adjustment";
  qty: number;
  reason?: string;
  notes?: string | null;
  ref?: string;
}

export interface AuthIdentity {
  id: string;
  email?: string;
  metaName: string | null;
  metaAvatar: string | null;
  provider: AuthProvider;
  providers: string[];
  hasPassword: boolean;
  emailConfirmed: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
}

export interface Profile {
  displayName: string;
  avatarUrl: string | null;
  phone: string;
}

// ─── DBState ──────────────────────────────────────────────

export interface DBState {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  invoiceItems: InvoiceItem[];
  suppliers: Supplier[];
  purchases: Purchase[];
  purchaseItems: PurchaseItem[];
  supplierPayments: SupplierPayment[];
  stockItems: StockItem[];
  warehouseItems: WarehouseItem[];
  returns: ReturnRecord[];
  returnItems: ReturnItem[];
  branches: Branch[];
  paymentVouchers: PaymentVoucher[];
  carriers: ShipmentCarrier[];
  zones: ShippingZone[];
  shipments: Shipment[];
  applyCustomerBalanceAdjustment: (input: { customerId: string; amount: number; kind?: "discount" | "write_off"; reason: string; notes?: string | null; operationId?: string }) => Promise<{ adjustmentId: string; appliedAmount: number; balanceAfter: number }>;
  voidCustomerBalanceAdjustment: (adjustmentId: string, reason?: string) => Promise<void>;
  listCustomerBalanceAdjustments: (customerId: string) => Promise<Array<{ id: string; amount: number; kind: "discount" | "write_off"; reason: string; notes: string | null; status: "active" | "voided"; createdAt: string; voidedAt: string | null; voidReason: string | null }>>;

  loading: boolean;
  fetchErrors: string[];
  addBranch: (b: Omit<Branch, "id" | "createdAt">) => Promise<{ id: string } | null>;
  updateBranch: (id: string, patch: Partial<Branch>) => Promise<void>;
  removeBranch: (id: string) => Promise<void>;
  addPaymentVoucher: (v: Omit<PaymentVoucher, "id" | "createdAt">) => Promise<void>;
  removePaymentVoucher: (id: string) => Promise<void>;
  addPurchase: (p: Omit<Purchase, "id" | "createdAt" | "user_id"> & { items: Omit<PurchaseItem, "id" | "purchase_id" | "user_id">[] }) => Promise<void>;
  removePurchase: (id: string) => Promise<void>;
  getFinancialReport: (start: Date, end: Date) => Promise<{
    sales: number;
    purchases: number;
    expenses: number;
    grossProfit: number;
    netProfit: number;
    tax: number;
    returns: number;
  }>;
  refresh: () => Promise<void>;
  addCarrier: (c: Omit<ShipmentCarrier, "id" | "createdAt">) => Promise<void>;
  updateCarrier: (id: string, patch: Partial<ShipmentCarrier>) => Promise<void>;
  addZone: (z: Omit<ShippingZone, "id" | "createdAt">) => Promise<void>;
  updateZone: (id: string, patch: Partial<ShippingZone>) => Promise<void>;
  removeZone: (id: string) => Promise<void>;
  addShipment: (s: Omit<Shipment, "id" | "createdAt">) => Promise<void>;
  updateShipment: (id: string, patch: Partial<Shipment>) => Promise<void>;
  updateShipmentStatus: (id: string, status: ShipmentStatus, reason?: string) => Promise<void>;
  settleCarrierCollections: (carrierId: string) => Promise<number>;
}
