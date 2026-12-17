import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { db, fmt, PRODUCT_TYPES, PRODUCT_SEASONS, saveShopSettings, useShopSettings } from "@/lib/store";
import {
  AlertTriangle, Boxes, Wallet, ScanLine, Plus, Sparkles, Scale, Loader2,
  Check, Wand2, Tag, Calculator, ChevronDown, ChevronUp,
} from "lucide-react";
import { CountUp } from "@/components/CountUp";
import { motion, AnimatePresence } from "framer-motion";
import { openPdfDocument, esc } from "@/lib/pdf-doc";
import { toast } from "sonner";
import { recordAuditLog } from "@/lib/audit";
import { cn } from "@/lib/utils";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { generateBarcode } from "@/lib/barcode";
import { safeGetItem, safeSetItem } from "@/lib/safe-storage";

/** رقم موجب فقط — يمنع السالب والحروف قبل ما توصل للـ state. */
export const posNum = (v: string) => v.replace(/[^\d.]/g, "");

export const NUM_CLS =
  "text-numeric text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

const PRODUCT_FORM_DRAFT_KEY = "inventory:add-product-draft";
type ProductFormDraft = {
  name?: string; size?: string; itemType?: string; category?: string; season?: string;
  qty?: string; cost?: string; transportCost?: string; rentCost?: string; wastePct?: string;
  price?: string; barcode?: string; mode?: "auto" | "manual"; prefix?: string; minStock?: string;
  imageUrl?: string; supplierId?: string;
};

function readProductFormDraft(): ProductFormDraft {
  try {
    const raw = safeGetItem(PRODUCT_FORM_DRAFT_KEY);
    return raw ? JSON.parse(raw) as ProductFormDraft : {};
  } catch {
    return {};
  }
}

/** eyebrow tag صغير لفصل مجموعات الفورم. */
export function GroupLabel({ icon: Icon, children }: { icon: typeof Tag; children: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{children}</span>
      <span className="h-px flex-1 bg-[var(--hairline)]" />
    </div>
  );
}

/** ملصق باركود للطباعة المباشرة بعد الحفظ. */
export function printBarcodeLabel(opts: { name: string; code: string; price: number; size?: string }) {
  const bars = Array.from(opts.code)
    .map((d) => {
      const w = 1 + (Number(d) % 4);
      return `<i style="width:${w}px"></i><b style="width:${1 + ((Number(d) + 2) % 3)}px"></b>`;
    })
    .join("");
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"/>
<title>ملصق باركود — ${esc(opts.name)}</title>
<style>
@page { size: 50mm 30mm; margin: 2mm; }
body { margin:0; font-family: 'Tahoma', sans-serif; color:#0b1220; }
.label { width:46mm; text-align:center; }
.name { font-size:9pt; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.price { font-size:11pt; font-weight:800; margin-top:1mm; }
.bars { height:11mm; display:flex; align-items:stretch; justify-content:center; gap:1px; margin:1.5mm 0 0.5mm; }
.bars i { background:#0b1220; display:block; }
.bars b { background:#fff; display:block; }
.code { font-family: ui-monospace, monospace; font-size:8pt; letter-spacing:1px; direction:ltr; }
</style></head><body>
<div class="label">
  <div class="name">${esc(opts.name)}${opts.size ? ` — ${esc(opts.size)}` : ""}</div>
  <div class="price">${esc(opts.price)} ج.م</div>
  <div class="bars">${bars}</div>
  <div class="code">${esc(opts.code)}</div>
</div></body></html>`;
  if (!openPdfDocument(html, { autoPrint: true })) toast.error("المتصفح منع فتح نافذة الطباعة");
}

/**
 * فورم إضافة منتج مشترك بين الديالوج/الشيت والصفحة الكاملة.
 * الحقول في منطقة قابلة للتمرير، والحساب + أزرار الحفظ في شريط sticky أسفل.
 */
export function ProductForm({
  existingBarcodes,
  productCode,
  previousCostDefaults,
  suppliers = [],
  prefillBarcode,
  onSaved,
  onCancel,
  cancelLabel = "إلغاء",
}: {
  existingBarcodes: Array<string | null>;
  productCode?: number;
  previousCostDefaults?: { transportCost?: number; rentCost?: number; wastePct?: number };
  suppliers?: Array<{ id: string; name: string }>;
  prefillBarcode?: string;
  onSaved?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const { settings: shopSettings } = useShopSettings();
  const defaultPrefix = shopSettings.productBarcodePrefix || "";
  const [lastSavedCosts] = useState(() => {
    try {
      const raw = safeGetItem("inventory:last-cost-defaults");
      return raw ? JSON.parse(raw) as { transportCost?: number; rentCost?: number; wastePct?: number } : {};
    } catch {
      return {};
    }
  });
  const previousHasCostData = Boolean(previousCostDefaults && [
    previousCostDefaults.transportCost,
    previousCostDefaults.rentCost,
    previousCostDefaults.wastePct,
  ].some((value) => Number(value) > 0));
  const costDefaults = previousHasCostData ? previousCostDefaults : lastSavedCosts;
  const defaultTransport = costDefaults?.transportCost ?? 0;
  const defaultRent = costDefaults?.rentCost ?? 0;
  const defaultWaste = costDefaults?.wastePct ?? 0;
  const [draft] = useState<ProductFormDraft>(() => readProductFormDraft());
  const [name, setName] = useState(draft.name ?? "");
  const [size, setSize] = useState(draft.size ?? "");
  const [itemType, setItemType] = useState<string>(draft.itemType ?? "ملابس");
  const [category, setCategory] = useState(draft.category ?? "رجالي عادي");
  const [season, setSeason] = useState<string>(draft.season ?? "winter");
  const [qty, setQty] = useState(draft.qty ?? "1");
  const [cost, setCost] = useState(draft.cost ?? "");
  const [transportCost, setTransportCost] = useState(draft.transportCost ?? String(defaultTransport || ""));
  const [rentCost, setRentCost] = useState(draft.rentCost ?? String(defaultRent || ""));
  const [wastePct, setWastePct] = useState(draft.wastePct ?? String(defaultWaste || ""));
  const [price, setPrice] = useState(draft.price ?? "");
  const [barcode, setBarcode] = useState(draft.barcode ?? "");
  const [mode, setMode] = useState<"auto" | "manual">(draft.mode ?? "auto");
  const [prefix, setPrefix] = useState(draft.prefix ?? defaultPrefix);
  const [minStock, setMinStock] = useState(draft.minStock ?? "");
  const [scanOpen, setScanOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmZeroPrice, setConfirmZeroPrice] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [openSections, setOpenSections] = useState({ identity: true, pricing: true, stock: true });
  const [imageUrl, setImageUrl] = useState(draft.imageUrl ?? "");
  const [supplierId, setSupplierId] = useState(draft.supplierId ?? "");

  const reset = () => {
    setName(""); setSize(""); setItemType("ملابس");
    setCategory("رجالي عادي"); setSeason("winter");
    setImageUrl(""); setSupplierId("");
    setQty("1"); setCost(""); setTransportCost(String(defaultTransport || "")); setRentCost(String(defaultRent || "")); setWastePct(String(defaultWaste || "")); setPrice("");
    setPrefix(defaultPrefix); setMinStock(""); setConfirmZeroPrice(false);
    setBarcode("");
    setNameTouched(false);
    setOpenSections({ identity: true, pricing: true, stock: true });
  };

  useEffect(() => {
    if (prefillBarcode) { setMode("manual"); setBarcode(prefillBarcode); }
  }, [prefillBarcode]);

  useEffect(() => {
    safeSetItem(PRODUCT_FORM_DRAFT_KEY, JSON.stringify({
      name, size, itemType, category, season, qty, cost, transportCost, rentCost,
      wastePct, price, barcode, mode, prefix, minStock, imageUrl, supplierId,
    } satisfies ProductFormDraft));
  }, [name, size, itemType, category, season, qty, cost, transportCost, rentCost, wastePct, price, barcode, mode, prefix, minStock, imageUrl, supplierId]);

  const nQty = Math.max(0, Number(qty) || 0);
  const nCost = Math.max(0, Number(cost) || 0);
  const nTransportCost = Math.max(0, Number(transportCost) || 0);
  const nRentCost = Math.max(0, Number(rentCost) || 0);
  const nWastePct = Math.min(99.99, Math.max(0, Number(wastePct) || 0));
  const extraCost = nTransportCost + nRentCost;
  const effectiveUnitCost = Math.round(((nCost + extraCost) / Math.max(0.0001, 1 - nWastePct / 100)) * 100) / 100;
  const extraCostPct = nCost > 0 ? ((effectiveUnitCost - nCost) / nCost) * 100 : 0;
  const nPrice = Math.round(Math.max(0, Number(price) || 0) * 100) / 100;
  const totalCost = nQty * effectiveUnitCost;
  const totalSale = nQty * nPrice;
  const hasPrice = nPrice > 0;
  const netProfit = totalSale - totalCost;
  const marginPct = totalCost > 0 ? (netProfit / totalCost) * 100 : 0;
  const lossy = hasPrice && nPrice < effectiveUnitCost;
  const nameError = nameTouched && !name.trim();
  const stockState = nQty <= 0 ? "نافد" : nQty < (Number(minStock) || 0) ? "منخفض" : "متوفر";
  const stockTone = stockState === "نافد" ? "text-danger bg-danger/10 ring-danger/20" : stockState === "منخفض" ? "text-warning bg-warning/10 ring-warning/20" : "text-success bg-success/10 ring-success/20";

  const taken = useMemo(
    () => new Set(existingBarcodes.filter(Boolean).map((b) => String(b).trim())),
    [existingBarcodes],
  );

  // الكود التلقائي = البادئة + ضعف سعر الشراء (+ لاحقة لو متكرر)
  const autoCode = useMemo(() => {
    const head = prefix.trim().replace(/\D/g, "");
    const base = `${head}${Math.round(nCost * 2)}`;
    if (!head && nCost <= 0) return "";
    if (!taken.has(base)) return base;
    for (let i = 1; i < 1000; i++) {
      const candidate = `${base}${String(i).padStart(2, "0")}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${base}${Date.now().toString().slice(-4)}`;
  }, [prefix, nCost, taken]);

  useEffect(() => {
    if (mode === "auto") setBarcode(autoCode);
  }, [mode, autoCode]);

  const code = barcode.trim();
  const codeLen = code.replace(/\D/g, "").length;
  const codeDuplicate = !!code && taken.has(code);
  const codeStandard = codeLen === 13 || codeLen === 8;

  const submit = async (keepOpen = false) => {
    if (!name.trim()) { toast.error("اكتب اسم المنتج"); return; }
    if (codeDuplicate) { toast.error("الباركود مستخدم بالفعل مع منتج آخر"); return; }
    if (!hasPrice && !confirmZeroPrice) {
      setConfirmZeroPrice(true);
      toast.warning("سعر البيع فاضي — اضغط «إضافة» مرة أخرى للتأكيد بدون سعر");
      return;
    }
    setBusy(true);
    try {
      await db.addStockItem({
        productCode,
        name: name.trim(),
        quantity: nQty,
        lastUnitCost: nCost,
        baseCost: nCost,
        transportCost: nTransportCost,
        rentCost: nRentCost,
        wastePct: nWastePct,
        effectiveUnitCost,
        salePrice: nPrice,
        barcode: code || null,
        size: size.trim() || null,
        itemType,
        season,
        minStock: Math.max(0, Number(minStock) || 0),
        category: category.trim() || null,
        supplierId: supplierId || null,
        imageUrl: imageUrl.trim() || null,
        variants: [],
      });
      safeSetItem("inventory:last-cost-defaults", JSON.stringify({
        transportCost: nTransportCost,
        rentCost: nRentCost,
        wastePct: nWastePct,
      }));
      void recordAuditLog({
        action: "STOCK_CREATE",
        module: "inventory",
        title: `إضافة صنف: ${name.trim()}`,
        entityName: name.trim(),
        newValue: `${nQty} وحدة × ${nCost} شراء / ${nPrice} بيع`,
      });
      const savedName = name.trim();
      const savedSize = size.trim();
      const savedCode = code;
      const savedPrice = nPrice;
      toast.success("تمت إضافة المنتج", {
        action: savedCode
          ? {
              label: "طباعة ملصق",
              onClick: () => printBarcodeLabel({ name: savedName, code: savedCode, price: savedPrice, size: savedSize || undefined }),
            }
          : undefined,
      });
      if (keepOpen) { reset(); setMode("auto"); }
      else onSaved?.();
    } catch (e: any) {
      toast.error(e?.message ?? "تعذر الحفظ");
    } finally { setBusy(false); }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(false); }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-28 sm:pb-4">
        {/* ١ — هوية المنتج */}
        <div className="space-y-4">
          <SectionHeader number="١" icon={Tag} label="بيانات المنتج" open={openSections.identity} onToggle={() => setOpenSections((s) => ({ ...s, identity: !s.identity }))} />
          {openSections.identity && <div className="space-y-4">
          <div className="grid gap-1.5">
            <Label>رقم المنتج</Label>
            <Input value={String(productCode ?? 1)} readOnly aria-readonly="true" dir="ltr" className="h-10 rounded-xl bg-muted/30 font-mono font-bold text-muted-foreground" />
            <span className="text-xs text-muted-foreground">رقم تسلسلي تلقائي يزداد مع كل منتج جديد.</span>
          </div>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label className="text-[13px] font-bold">
                اسم المنتج <span className="text-danger">*</span>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setNameTouched(true)} maxLength={100} placeholder="مثال: قميص رجالي قطن..." className={cn("h-12 rounded-xl text-right text-base font-semibold", nameError && "border-danger focus-visible:ring-danger")} autoFocus />
              {nameError && <span className="text-xs font-medium text-danger">اسم المنتج مطلوب.</span>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>المقاس (اختياري)</Label>
                <Input value={size} onChange={(e) => setSize(e.target.value)} maxLength={30} placeholder="مثال: L / ٤٢ / XXL" className="rounded-xl text-right" />
              </div>
              <div className="grid gap-1.5">
                <Label className="flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-muted-foreground" /> نوع المنتج
                </Label>
                <Select value={itemType} onValueChange={setItemType}>
                  <SelectTrigger className="rounded-xl text-right"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRODUCT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>الموسم</Label>
                <Select value={season} onValueChange={setSeason}>
                  <SelectTrigger className="rounded-xl text-right"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRODUCT_SEASONS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>التصنيف</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="rounded-xl text-right"><SelectValue placeholder="اختر التصنيف" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="رجالي عادي">رجالي عادي</SelectItem>
                    <SelectItem value="رجالي خاص">رجالي خاص</SelectItem>
                    <SelectItem value="حريمي عادي">حريمي عادي</SelectItem>
                    <SelectItem value="حريمي خاص">حريمي خاص</SelectItem>
                    <SelectItem value="أولادي">أولادي</SelectItem>
                    <SelectItem value="بناتي">بناتي</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="h-px bg-[var(--hairline)]" />
          </div>}
        </div>

        {/* ٢ — التسعير والكمية */}
        <div className="space-y-4">
          <SectionHeader number="٢" icon={Wallet} label="الأسعار والكمية" open={openSections.pricing} onToggle={() => setOpenSections((s) => ({ ...s, pricing: !s.pricing }))} />
          {openSections.pricing && <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label>الكمية</Label>
              <div className="relative"><Input inputMode="decimal" value={qty} onChange={(e) => setQty(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">وحدة</span></div>
            </div>
            <div className="grid gap-1.5">
              <Label>سعر الشراء</Label>
              <div className="relative"><Input inputMode="decimal" value={cost} onChange={(e) => setCost(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} placeholder="مثال: 100" className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">ج.م</span></div>
            </div>
            <div className="grid gap-1.5">
              <Label>سعر البيع</Label>
              <div className="relative"><Input inputMode="decimal" value={price} onChange={(e) => { setPrice(posNum(e.target.value)); setConfirmZeroPrice(false); }} onFocus={(e) => e.currentTarget.select()} placeholder="مثال: 150" className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">ج.م</span></div>
            </div>
          </div>

          {nCost > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => { setPrice(String(Math.round(effectiveUnitCost * 2))); setConfirmZeroPrice(false); }}
              >
                <Wand2 className="me-1.5 h-3.5 w-3.5 text-muted-foreground" />
                اقترح سعر بيع = ضعف التكلفة ({fmt(Math.round(effectiveUnitCost * 2))})
              </Button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {lossy && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
                className="mt-3 flex items-center gap-1.5 text-xs text-danger"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> سعر البيع أقل من سعر الشراء — الربح سالب.
              </motion.div>
            )}
          </AnimatePresence>
          <div className="h-px bg-[var(--hairline)]" />
          <div className="rounded-2xl border border-primary/15 bg-primary/[0.035] p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold">التكاليف الإضافية</div>
                <div className="text-xs text-muted-foreground">تُحسب على المنتج وتدخل في التكلفة الفعلية.</div>
              </div>
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">{fmt(Number(extraCostPct.toFixed(1)))}%</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label>مواصلات</Label>
                <div className="relative"><Input inputMode="decimal" value={transportCost} onChange={(e) => setTransportCost(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} placeholder="0" className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">ج.م</span></div>
              </div>
              <div className="grid gap-1.5">
                <Label>إيجار / تشغيل</Label>
                <div className="relative"><Input inputMode="decimal" value={rentCost} onChange={(e) => setRentCost(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} placeholder="0" className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">ج.م</span></div>
              </div>
              <div className="grid gap-1.5">
                <Label>الهالك</Label>
                <div className="relative"><Input inputMode="decimal" value={wastePct} onChange={(e) => setWastePct(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} placeholder="0" className={cn("rounded-xl pl-10", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span></div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>التكلفة الفعلية للوحدة: <strong className="text-foreground">{fmt(Number(effectiveUnitCost.toFixed(2)))} ج.م</strong></span>
              <span>الزيادة على الشراء: <strong className="text-primary">{fmt(Number(extraCostPct.toFixed(1)))}%</strong></span>
            </div>
          </div>
          </div>}
        </div>

        {/* ٣ — الباركود والمخزون */}
        <div className="space-y-4">
          <SectionHeader number="٣" icon={ScanLine} label="الباركود والمخزون" open={openSections.stock} onToggle={() => setOpenSections((s) => ({ ...s, stock: !s.stock }))} />
          {openSections.stock && <div className="space-y-4">

          <div className="mb-3 flex w-max items-center gap-1">
            {([
              { value: "auto", label: "توليد تلقائي" },
              { value: "manual", label: "مسح / كتابة" },
            ] as const).map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => { setMode(m.value); if (m.value === "manual") setBarcode(""); }}
                className={cn(
                  "press rounded-full border px-4 py-1.5 text-xs transition-[background-color,color,border-color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
                  mode === m.value
                    ? "border-foreground bg-transparent font-semibold text-foreground"
                    : "border-transparent text-muted-foreground hover:border-foreground/20 hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mode === "auto" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label>بادئة الكود (اختياري)</Label>
                  <button
                    type="button"
                    className="text-[11px] font-bold text-primary hover:underline"
                    onClick={async () => {
                      try {
                        await saveShopSettings({ ...shopSettings, productBarcodePrefix: prefix.trim().replace(/\D/g, "").slice(0, 8) });
                        toast.success("تم حفظ بادئة الكود الافتراضية");
                      } catch (error: any) {
                        toast.error(error?.message ?? "تعذر حفظ البادئة");
                      }
                    }}
                  >
                    حفظ كافتراضية
                  </button>
                </div>
                <Input
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value.replace(/\D/g, "").slice(0, 8))}
                  dir="ltr"
                  data-latin-digits=""
                  className="rounded-xl font-mono tabular-nums"
                  placeholder="040770"
                />
                {defaultPrefix && <span className="text-[11px] text-muted-foreground">تُملأ تلقائيًا بالبادئة الافتراضية: {defaultPrefix}</span>}
              </div>
              <div className="grid gap-1.5">
                <Label>الكود الناتج</Label>
                <div
                  dir="ltr"
                  data-latin-digits=""
                  className="flex h-10 items-center rounded-xl border border-border/60 bg-muted/30 px-3 font-mono text-sm tabular-nums"
                >
                  {code || "—"}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="امسح أو اكتب الكود..."
                dir="ltr"
                data-latin-digits=""
                className="rounded-xl font-mono tabular-nums"
                maxLength={64}
              />
                  <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0 rounded-full"
                onClick={() => { setBarcode(generateBarcode(existingBarcodes)); toast.success("تم توليد كود فريد"); }}
                title="توليد كود فريد ١٣ رقمًا"
              >
                <Sparkles className="w-4 h-4 text-muted-foreground" />
              </Button>
              <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-full" onClick={() => setScanOpen(true)} title="مسح بالكاميرا">
                <ScanLine className="w-4 h-4 text-muted-foreground" />
              </Button>
            </div>
          )}

          <div className="mt-2 text-xs">
            {codeDuplicate ? (
              <span className="flex items-center gap-1.5 text-danger">
                <AlertTriangle className="w-3.5 h-3.5" /> الكود ده مستخدم مع منتج آخر.
              </span>
            ) : code ? (
              <span className={cn("flex items-center gap-1.5", codeStandard ? "text-success" : "text-muted-foreground")}>
                {codeStandard ? <Check className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                {fmt(codeLen)} رقم — {codeStandard ? "طول قياسي (EAN)" : "كود داخلي، مش بطول EAN‑8/13 القياسي"}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {mode === "auto"
                  ? "الكود = البادئة + ضعف سعر الشراء، ويتحدّث تلقائيًا."
                  : "امسح كود المنتج أو ولّد كودًا فريدًا للطباعة واللصق."}
              </span>
            )}
          </div>

          <div className="mt-4 grid gap-1.5">
            <Label>الحد الأدنى للمخزون</Label>
            <div className="relative"><Input inputMode="decimal" value={minStock} onChange={(e) => setMinStock(posNum(e.target.value))} onFocus={(e) => e.currentTarget.select()} placeholder="5" className={cn("rounded-xl pl-14", NUM_CLS)} /><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">وحدة</span></div>
            <div className="text-xs text-muted-foreground">يعتبر المنتج منخفضًا إذا كانت الكمية أقل من هذا الرقم.</div>
          </div>
          <div className={cn("flex items-center justify-between rounded-xl px-3 py-2 text-sm font-bold ring-1", stockTone)}><span>معاينة حالة المخزون</span><span>{stockState}</span></div>
           <div className="rounded-2xl border border-border/60 bg-foreground/[0.025] p-3">
             <div className="grid gap-3 sm:grid-cols-2">
               <div className="grid gap-1.5">
                 <Label>المورد</Label>
                 <Select value={supplierId || "none"} onValueChange={(v) => setSupplierId(v === "none" ? "" : v)}>
                   <SelectTrigger className="h-11 rounded-xl text-right"><SelectValue placeholder="اختر المورد" /></SelectTrigger>
                   <SelectContent dir="rtl">
                     <SelectItem value="none">بدون مورد</SelectItem>
                     {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                   </SelectContent>
                 </Select>
               </div>
               <div className="grid gap-1.5">
                 <Label>التصنيف</Label>
                 <Select value={category} onValueChange={setCategory}>
                   <SelectTrigger className="h-11 rounded-xl text-right"><SelectValue /></SelectTrigger>
                   <SelectContent>
                     <SelectItem value="رجالي عادي">رجالي عادي</SelectItem>
                     <SelectItem value="رجالي خاص">رجالي خاص</SelectItem>
                     <SelectItem value="حريمي عادي">حريمي عادي</SelectItem>
                     <SelectItem value="حريمي خاص">حريمي خاص</SelectItem>
                     <SelectItem value="أولادي">أولادي</SelectItem>
                     <SelectItem value="بناتي">بناتي</SelectItem>
                   </SelectContent>
                 </Select>
               </div>
             </div>
             <div className="mt-3 grid gap-1.5">
               <Label>رابط الصورة (اختياري)</Label>
               <Input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." className="h-11 rounded-xl text-right" />
             </div>
           </div>
          </div>}
        </div>
      </div>

      {/* شريط sticky: الحساب + أزرار الحفظ — ظاهر دائمًا بدون تمرير */}
      <div className="sticky bottom-0 z-10 -mx-1 mt-auto border-t border-[var(--hairline)] bg-background/95 px-1 pb-2 pt-3 backdrop-blur-sm supports-[padding:env(safe-area-inset-bottom)]:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center gap-2 px-1">
          <Calculator className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">حساب الصفقة</span>
          <span className="h-px flex-1 bg-[var(--hairline)]" />
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <CalcCell label="إجمالي التكلفة">
            <CountUp value={totalCost} duration={700} format={(n) => fmt(Math.round(n))} /> ج.م
          </CalcCell>
          <CalcCell label="إجمالي سعر البيع">
            {hasPrice ? <><CountUp value={totalSale} duration={700} format={(n) => fmt(Math.round(n))} /> ج.م</> : <span className="text-muted-foreground">—</span>}
          </CalcCell>
          <CalcCell label="صافي الربح" className={netProfit >= 0 ? "text-success" : "text-danger"}>
            {hasPrice ? <><CountUp value={netProfit} duration={700} format={(n) => fmt(Math.round(n))} /> ج.م</> : <span className="text-muted-foreground">—</span>}
          </CalcCell>
          <CalcCell label="نسبة الربح" className={marginPct >= 0 ? "text-success" : "text-danger"}>
            {hasPrice && totalCost > 0 ? `${fmt(Number(marginPct.toFixed(1)))}%` : <span className="text-muted-foreground">—</span>}
          </CalcCell>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            disabled={busy || !name.trim() || codeDuplicate}
            className="group rounded-full ps-5 pe-1.5"
          >
            {confirmZeroPrice && !hasPrice ? "حفظ بدون سعر" : "حفظ المنتج"}
            <span className="ms-3 grid h-8 w-8 place-items-center rounded-full bg-foreground/10 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:scale-105">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={busy || !name.trim() || codeDuplicate}
            onClick={() => void submit(true)}
          >
            <Boxes className="me-1.5 h-4 w-4" />
            حفظ وإضافة منتج آخر
          </Button>
          {onCancel && (
            <Button type="button" variant="ghost" className="rounded-full" onClick={onCancel}>{cancelLabel}</Button>
          )}
        </div>
      </div>

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={(c) => { setMode("manual"); setBarcode(c); setScanOpen(false); toast.success("تم التقاط الكود"); }}
        title="مسح باركود المنتج الجديد"
      />
    </form>
  );
}

function SectionHeader({ number, icon: Icon, label, open, onToggle }: { number: string; icon: typeof Tag; label: string; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="group flex w-full items-center gap-2 rounded-xl px-1 py-1 text-right transition-[color,background-color] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-foreground/[0.04]">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-black text-primary">{number}</span>
      <Icon className="h-4 w-4 text-primary" />
      <span className="text-sm font-black">{label}</span>
      <span className="h-px flex-1 bg-[var(--hairline)]" />
      {open ? <ChevronUp className="h-5 w-5 text-muted-foreground transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]" /> : <ChevronDown className="h-5 w-5 text-muted-foreground transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]" />}
    </button>
  );
}

function CalcCell({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="px-3 py-2 text-center">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-numeric mt-0.5 text-base font-extrabold", className)}>{children}</div>
    </div>
  );
}
