import { createFileRoute } from "@tanstack/react-router";
import PublicPaperLedgerShare from "@/pages/PublicPaperLedgerShare";

export const Route = createFileRoute("/paper-ledger-share/$slug")({
  ssr: false,
  component: PublicPaperLedgerShare,
  head: () => ({ meta: [
    { title: "مشاركة حساب الدفتر الورقي — سِجلّي" },
    { name: "description", content: "عرض السدادات والمنتجات التاريخية للعميل بأمان." },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
});
