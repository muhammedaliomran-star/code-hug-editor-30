import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import PaperLedger from "@/pages/PaperLedger";
import { requireAuth } from "@/lib/route-guards";

const paperLedgerSearchSchema = z.object({
  customerId: z.string().optional(),
});

export const Route = createFileRoute("/paper-ledger")({
  ssr: false,
  beforeLoad: requireAuth,
  validateSearch: paperLedgerSearchSchema,
  component: PaperLedger,
  head: () => ({
    meta: [
      { title: "سداد الدفتر الورقي — سِجلّي" },
      { name: "description", content: "تسجيل ومراجعة السدادات التاريخية من الدفتر الورقي دون التأثير على حسابات البرنامج." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
