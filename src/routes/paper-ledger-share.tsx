import { createFileRoute } from "@tanstack/react-router";
import PaperLedgerSharePage from "@/pages/PaperLedgerSharePage";

export const Route = createFileRoute("/paper-ledger-share")({ component: PaperLedgerSharePage });
