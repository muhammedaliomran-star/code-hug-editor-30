import { useState, useMemo } from "react";
import { format } from "date-fns";
import { type Invoice, type Customer, type InvoiceItem, type ShopSettings, fmt, invoiceNumber } from "@/lib/store";
import { getCustomerCode } from "@/lib/customer-utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Printer, FileText, QrCode, Check, Store } from "lucide-react";
import { pdfDocument, openPdfDocument, esc, pdfCss } from "@/lib/pdf-doc";
import { toArabicDigits } from "@/lib/arabic-digits";
import { useDB } from "@/lib/store";
import { getInvoiceBranchId, getBranchProfile } from "@/lib/branch-system";

export function InvoicePrintCustomizerDialog({
  inv,
  customer,
  items,
  allInvoices,
  shopSettings,
  onClose,
}: {
  inv: Invoice | null;
  customer: Customer | null;
  items: InvoiceItem[];
  payments: { invoiceId: string; amount: number; paidAt: string }[];
  allInvoices: Invoice[];
  shopSettings: ShopSettings;
  onClose: () => void;
}) {
  const { branches } = useDB();
  const [paperFormat, setPaperFormat] = useState<"thermal" | "a4">("thermal");
  const [showBranchInfo, setShowBranchInfo] = useState(true);
  const [showQr, setShowQr] = useState(true);
  const [showShopInfo, setShowShopInfo] = useState(true);
  const [showSignatures, setShowSignatures] = useState(true);

  const invItems = useMemo(() => {
    if (!inv) return [];
    return items.filter((it) => it.invoiceId === inv.id);
  }, [inv, items]);

  const invoiceBranch = useMemo(() => {
    if (!inv) return null;
    const bid = getInvoiceBranchId(inv.id);
    if (bid) return branches.find((b) => b.id === bid) || null;
    return branches.find((b) => b.isMain) || null;
  }, [inv, branches]);

  const branchProfile = invoiceBranch ? getBranchProfile(invoiceBranch.id) : {};

  if (!inv || !customer) return null;

  const handlePrint = () => {
    const cur = shopSettings.currency || "ج.م";
    const invNo = invoiceNumber(allInvoices, inv.id, shopSettings.invoicePrefix);
    const remaining = Math.max(0, inv.total - inv.paid);
    const customerInvoices = allInvoices.filter((item) =>
      item.customerId === customer.id &&
      !item.deleted &&
      !item.archived &&
      item.status !== "cancelled",
    );
    const customerAccountDue = customer.customerType === "installment"
      ? Math.max(
        0,
        (customer.openingBalance || 0) + customerInvoices.reduce((sum, item) => sum + Math.max(0, (item.total || 0) - (item.paid || 0)), 0),
      )
      : remaining;
    const invoiceCreatedAt = new Date(inv.createdAt).getTime();
    const previousCustomerBalance = Math.max(
      0,
      (customer.openingBalance || 0) + customerInvoices
        .filter((item) => item.id !== inv.id && new Date(item.createdAt).getTime() < invoiceCreatedAt)
        .reduce((sum, item) => sum + Math.max(0, (item.total || 0) - (item.paid || 0)), 0),
    );
    const showPreviousBalance = customer.customerType === "installment" && previousCustomerBalance > 0;
    const issuedAtLabel = format(new Date(inv.createdAt), "dd/MM/yyyy HH:mm");
    const isThermal = paperFormat === "thermal";

    // Build QR Code link or payload
    const receiptUrl = inv.receiptToken ? `${window.location.origin}/receipt/${inv.receiptToken}` : `${window.location.origin}/invoices`;
    const qrPayload = encodeURIComponent(receiptUrl);
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${qrPayload}&margin=4`;

    const itemsHtml = invItems.length > 0
      ? `
      <h2 class="sec">الأصناف المشتراة (${invItems.length})</h2>
      <div class="t-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:40%">الصنف</th>
              <th style="text-align:center">الكمية</th>
              <th>السعر</th>
              <th>الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            ${invItems.map((it) => {
              const q = it.quantity || 1;
              const lineTotal = it.lineTotal || it.price * q;
              return `
              <tr>
                <td><b>${esc(it.name)}</b>${!isThermal && it.serialNumbers.length ? `<div style="font-size:9px;color:#64748b" dir="ltr">IMEI/SN: ${esc(it.serialNumbers.join(" • "))}</div>` : ""}${!isThermal && (it.discountPct || it.taxPct) ? `<div style="font-size:9px;color:#64748b">خصم ${fmt(it.discountPct)}% • ضريبة ${fmt(it.taxPct)}%</div>` : ""}</td>
                <td style="text-align:center" class="num">${q}</td>
                <td class="num">${fmt(it.price)} ${esc(cur)}</td>
                <td class="num font-bold">${fmt(lineTotal)} ${esc(cur)}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`
      : `<div class="info"><div class="box" style="grid-column:1/-1"><b>السلعة</b> ${esc(inv.notes || "مشتريات")}</div></div>`;

    // For thermal receipts the QR is placed beside "إيصال مبيعات" in the header.
    // Keep the larger QR block for A4/other formats only, so the thermal receipt
    // does not show the same verification code twice.
    const qrHtml = showQr && !isThermal
      ? `
      <div style="margin-top:16px; text-align:center; padding:10px; background:#fff; border-radius:12px; border:1px dashed #cbd5e1; display:inline-block; width:100%;">
        <img src="${qrImgUrl}" alt="QR Verification" style="width:${isThermal ? 62 : 85}px; height:${isThermal ? 62 : 85}px; display:block; margin:0 auto;" />
        <div style="font-size:${isThermal ? 8.5 : 9.5}px; color:#64748b; margin-top:4px;">امسح الكود لفتح الإيصال الرقمي</div>
      </div>`
      : "";

    const receiptFooterHtml = isThermal && (shopSettings.address || shopSettings.footerNote)
      ? `<div style="margin-top:10px; padding-top:7px; border-top:1px solid #e2e8f0; text-align:center; font-size:9px; color:#64748b; line-height:1.5;">
          ${shopSettings.address ? `<div><b style="display:block; color:#334155;">العنوان الجغرافي</b>${esc(shopSettings.address)}</div>` : ""}
          ${shopSettings.footerNote ? `<div style="margin-top:5px;"><b style="display:block; color:#334155;">ملاحظة أسفل الفاتورة</b>${esc(shopSettings.footerNote)}</div>` : ""}
        </div>`
      : "";

    const signaturesHtml = showSignatures && !isThermal
      ? `<div class="sig" style="margin-top:24px; display:flex; justify-content:space-between; text-align:center; font-size:11px; color:#475569;">
          <div style="border-top:1px dashed #94a3b8; width:130px; padding-top:6px;">توقيع واستلام العميل</div>
          <div style="border-top:1px dashed #94a3b8; width:130px; padding-top:6px;">ختم وتوقيع المحل</div>
        </div>`
      : "";

    const branchBar = (!isThermal && showBranchInfo && invoiceBranch)
      ? `<div style="margin-bottom:10px; padding:8px 10px; border-radius:10px; background:#f1f5f9; border:1px solid #e2e8f0; font-size:11px; color:#0f172a; text-align:center;">
          <b>${esc(invoiceBranch.name)}</b>${invoiceBranch.location ? ` — ${esc(invoiceBranch.location)}` : ""}
          ${invoiceBranch.phone ? `<div dir="ltr" style="color:#475569;">${esc(invoiceBranch.phone)}</div>` : ""}
          ${branchProfile.taxNumber ? `<div style="color:#475569;">س.ض: ${esc(branchProfile.taxNumber)}</div>` : ""}
          ${branchProfile.commercialRecord ? `<div style="color:#475569;">س.ت: ${esc(branchProfile.commercialRecord)}</div>` : ""}
        </div>`
      : "";

    const body = `
      ${branchBar}
      <div class="info" style="display:grid; grid-template-columns:${isThermal ? "1fr 1fr" : "1fr 1fr"}; gap:${isThermal ? 5 : 8}px; margin-bottom:${isThermal ? 8 : 14}px;">
        <div class="box" style="border:1px solid #e2e8f0; border-radius:10px; padding:8px 10px; background:#fff;"><b>اسم العميل</b> ${esc(customer.name)}</div>
        <div class="box" style="border:1px solid #e2e8f0; border-radius:10px; padding:8px 10px; background:#fff;"><b>كود العميل</b> ${esc(getCustomerCode(customer))}</div>
        ${!isThermal && customer.phone ? `<div class="box" style="border:1px solid #e2e8f0; border-radius:10px; padding:8px 10px; background:#fff;"><b>الهاتف</b> <span dir="ltr">${esc(customer.phone)}</span></div>` : ""}
        ${!isThermal && customer.address ? `<div class="box" style="grid-column:1/-1; border:1px solid #e2e8f0; border-radius:10px; padding:8px 10px; background:#fff;"><b>العنوان</b> ${esc(customer.address)}</div>` : ""}
      </div>

      ${itemsHtml}

      <h2 class="sec">${isThermal ? "ملخص الحساب" : "الملخص المالي للدفع"}</h2>
      <div class="t-wrap">
        <table>
          <tbody>
            ${isThermal ? `<tr><th>الإجمالي</th><td class="num font-bold">${fmt(inv.total)} ${esc(cur)}</td><th>المدفوع</th><td class="num ok">${fmt(inv.paid)} ${esc(cur)}</td></tr>` : `<tr><th>إجمالي الفاتورة</th><td class="num font-bold">${fmt(inv.total)} ${esc(cur)}</td><th>المدفوع / المقدم</th><td class="num ok">${fmt(inv.downPayment || inv.paid)} ${esc(cur)}</td></tr>`}
            ${!isThermal ? `<tr><th>المسدد حتى الآن</th><td class="num ok">${fmt(inv.paid)} ${esc(cur)}</td><th>المتبقي المستحق</th><td class="num ${remaining > 0 ? "due" : "ok"} font-bold">${fmt(remaining)} ${esc(cur)}</td></tr>` : `<tr><th>المتبقي</th><td colspan="3" class="num ${remaining > 0 ? "due" : "ok"} font-bold">${fmt(remaining)} ${esc(cur)}</td></tr>`}
            ${showPreviousBalance ? `<tr><th colspan="2">حساب قديم قبل الفاتورة</th><td colspan="2" class="num due font-bold">${fmt(previousCustomerBalance)} ${esc(cur)}</td></tr>` : ""}
            <tr><th colspan="2">إجمالي المستحق على العميل بعد الفاتورة</th><td colspan="2" class="num ${customerAccountDue > 0 ? "due" : "ok"} font-bold">${fmt(customerAccountDue)} ${esc(cur)}</td></tr>
          </tbody>
        </table>
      </div>

      ${!isThermal ? `<div class="total-bar" style="margin-top:14px; background:#0f172a; color:#fff; padding:10px 14px; border-radius:12px; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-weight:700;">المبلغ المطلوب / المتبقي</span>
        <span class="v" style="font-size:18px; font-weight:800; color:#34d399;">${fmt(remaining)} ${esc(cur)}</span>
      </div>` : ""}

      ${qrHtml}
      ${receiptFooterHtml}
      ${signaturesHtml}
    `;

    const html = pdfDocument({
      docTitle: `إيصال فاتورة ${invNo} — ${shopSettings.shopName || "سِجلّي"}`,
      badge: isThermal ? undefined : "فاتورة بيع معتمدة",
      title: isThermal ? "" : "فاتورة بيع رسمية",
      lede: isThermal ? undefined : "نسخة العميل المعتمدة متضمنة بيانات الشراء والأقساط.",
      brandName: shopSettings.logoUrl ? "" : undefined,
      brandLogoUrl: shopSettings.logoUrl || undefined,
      brandSub: "إيصال مبيعات",
      brandQrUrl: isThermal && showQr ? qrImgUrl : undefined,
      paper: paperFormat,
      meta: [
        { label: "رقم الفاتورة", value: esc(invNo) },
        { label: "التاريخ والوقت", value: issuedAtLabel },
        ...(!isThermal && showShopInfo && shopSettings.phone ? [{ label: "هاتف المحل", value: esc(shopSettings.phone) }] : []),
        ...(!isThermal && showShopInfo && shopSettings.address ? [{ label: "العنوان", value: esc(shopSettings.address) }] : []),
        ...(!isThermal && showShopInfo && shopSettings.taxNumber ? [{ label: "الرقم الضريبي", value: esc(shopSettings.taxNumber) }] : []),
        ...(!isThermal && showBranchInfo && invoiceBranch ? [{ label: "الفرع", value: esc(invoiceBranch.name) }] : []),
        ...(!isThermal && showBranchInfo && invoiceBranch?.location ? [{ label: "عنوان الفرع", value: esc(invoiceBranch.location) }] : []),
        ...(!isThermal && showBranchInfo && invoiceBranch?.phone ? [{ label: "هاتف الفرع", value: esc(invoiceBranch.phone) }] : []),
        ...(!isThermal && showBranchInfo && branchProfile.taxNumber ? [{ label: "السجل الضريبي للفرع", value: esc(branchProfile.taxNumber) }] : []),
        ...(!isThermal && showBranchInfo && branchProfile.commercialRecord ? [{ label: "السجل التجاري للفرع", value: esc(branchProfile.commercialRecord) }] : []),
      ],
      kpis: isThermal ? undefined : [
        { label: "إجمالي الفاتورة", value: `${fmt(inv.total)} ${cur}`, tone: "brand" },
        { label: "المدفوع", value: `${fmt(inv.paid)} ${cur}` },
        { label: "المتبقي", value: `${fmt(remaining)} ${cur}`, tone: remaining > 0 ? "danger" : "brand" },
      ],
      body,
      footerNote: isThermal ? undefined : (shopSettings.footerNote || undefined),
      hideFooter: isThermal,
    });

    openPdfDocument(html, { autoPrint: true });
    onClose();
  };

  return (
    <Dialog open={!!inv} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 justify-end text-right">
            تخصيص وطباعة الفاتورة #{invoiceNumber(allInvoices, inv.id, shopSettings.invoicePrefix)}
            <Printer className="w-5 h-5 text-primary" />
          </DialogTitle>
          <DialogDescription className="text-right">
            اختر قالب الطباعة والمكونات المراد تضمينها في الإيصال.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 text-right">
          {/* اختيار نمط الطباعة */}
          <div className="space-y-2">
            <Label className="text-xs font-bold text-muted-foreground">نوع وحجم الإيصال</Label>
            <RadioGroup
              value={paperFormat}
              onValueChange={(val: any) => setPaperFormat(val)}
              className="grid grid-cols-2 gap-2.5"
            >
              <label
                htmlFor="fmt-thermal"
                className={`flex flex-col items-center justify-center p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                  paperFormat === "thermal"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border/60 hover:bg-foreground/[0.02]"
                }`}
              >
                <RadioGroupItem value="thermal" id="fmt-thermal" className="sr-only" />
                <Store className="w-6 h-6 mb-1" />
                <span className="font-bold text-xs">إيصال حراري (80mm)</span>
                <span className="text-[10px] text-muted-foreground mt-0.5">طابعات الكاشير والـ POS</span>
              </label>

              <label
                htmlFor="fmt-a4"
                className={`flex flex-col items-center justify-center p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                  paperFormat === "a4"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border/60 hover:bg-foreground/[0.02]"
                }`}
              >
                <RadioGroupItem value="a4" id="fmt-a4" className="sr-only" />
                <FileText className="w-6 h-6 mb-1" />
                <span className="font-bold text-xs">فاتورة كاملة (A4)</span>
                <span className="text-[10px] text-muted-foreground mt-0.5">مستند رسمي مفصل</span>
              </label>
            </RadioGroup>
          </div>

          {/* خيارات المحتوى */}
          <div className="space-y-3 py-1">
            <Label className="text-xs font-bold text-muted-foreground">خيارات وتخصيص المحتوى</Label>

            <div className="flex items-center justify-between py-1">
              <Switch checked={showQr} onCheckedChange={setShowQr} id="sw-qr" />
              <Label htmlFor="sw-qr" className="cursor-pointer text-xs flex items-center gap-2">
                <QrCode className="w-3.5 h-3.5 text-primary" />
                تضمين باركود QR للتحقق السريع
              </Label>
            </div>

            <div className="flex items-center justify-between py-1">
              <Switch checked={showShopInfo} onCheckedChange={setShowShopInfo} id="sw-shp" />
              <Label htmlFor="sw-shp" className="cursor-pointer text-xs flex items-center gap-2">
                بيانات المتجر (العنوان، الهاتف، السجل)
              </Label>
            </div>

            <div className="flex items-center justify-between py-1">
              <Switch checked={showBranchInfo} onCheckedChange={setShowBranchInfo} id="sw-brn" />
              <Label htmlFor="sw-brn" className="cursor-pointer text-xs flex items-center gap-2">
                <Store className="w-3.5 h-3.5 text-primary" />
                بيانات الفرع (الاسم، العنوان، الهاتف، السجل الضريبي)
              </Label>
            </div>

            <div className="flex items-center justify-between py-1">
              <Switch checked={showSignatures} onCheckedChange={setShowSignatures} id="sw-sig" />
              <Label htmlFor="sw-sig" className="cursor-pointer text-xs flex items-center gap-2">
                خانة توقيع واستلام العميل
              </Label>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            إلغاء
          </Button>
          <Button onClick={handlePrint} className="gap-1.5 bg-primary text-primary-foreground font-bold">
            <Printer className="w-4 h-4" /> فتح الطباعة الآن
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
