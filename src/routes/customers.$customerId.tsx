import { createFileRoute } from "@tanstack/react-router";
import CustomerDetailsPage from "@/pages/CustomerDetails";
import { requireAuth } from "@/lib/route-guards";

export const Route = createFileRoute("/customers/$customerId")({
  ssr: false,
  beforeLoad: requireAuth,
  component: CustomerDetailsPage,
  head: () => ({ meta: [{ title: "تفاصيل العميل — سِجلّي" }, { name: "robots", content: "noindex, nofollow" }] }),
});
