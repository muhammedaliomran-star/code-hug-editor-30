import { createFileRoute } from "@tanstack/react-router";
import PaperLedgerSharePage from "@/pages/PaperLedgerShareV3Page";
import PublicPaperLedgerShare from "@/pages/PublicPaperLedgerShare";

function PaperLedgerShareEntry() {
  const token = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("token") : null;
  return token ? <PublicPaperLedgerShare token={token} /> : <PaperLedgerSharePage />;
}

export const Route = createFileRoute("/paper-ledger-share")({ component: PaperLedgerShareEntry });
