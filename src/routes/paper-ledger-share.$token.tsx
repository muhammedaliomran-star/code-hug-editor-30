import { createFileRoute } from "@tanstack/react-router";
import PublicPaperLedgerShare from "@/pages/PublicPaperLedgerShare";

export const Route = createFileRoute("/paper-ledger-share/$token")({
  component: PublicPaperLedgerShare,
  head: () => ({ meta: [{ title: "سجل الدفتر الورقي" }, { name: "robots", content: "noindex, nofollow" }] }),
});
