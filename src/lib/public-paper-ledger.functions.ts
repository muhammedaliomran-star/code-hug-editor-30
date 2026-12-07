import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getPublicPaperLedgerShare = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ token: z.string().uuid(), pin: z.string().optional(), userAgent: z.string().optional() }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let response = await supabaseAdmin.rpc("get_public_paper_ledger_share_v3", { p_token: data.token, p_pin: data.pin ?? null, p_user_agent: data.userAgent ?? null });
    if (response.error) {
      response = await supabaseAdmin.rpc("get_public_paper_ledger_share_v3", { p_token: data.token, p_pin: data.pin ?? null });
    }
    if (response.error && (/get_public_paper_ledger_share_v3/i.test(String(response.error.message ?? "")) || response.error.code === "PGRST202")) {
      response = await supabaseAdmin.rpc("get_public_paper_ledger_share", { p_token: data.token, p_pin: data.pin ?? null, p_user_agent: data.userAgent ?? null });
    }
    if (response.error && response.error.code === "PGRST202") {
      response = await supabaseAdmin.rpc("get_public_paper_ledger_share", { p_token: data.token, p_pin: data.pin ?? null });
    }
    if (response.error) throw response.error;
    const ledger = response.data;
    return ledger as { customer: { name: string; customer_code?: number }; shop: { name: string; logo_url?: string | null; phone?: string | null; currency: string }; payments: Array<{ paid_date: string; amount: number; notes?: string | null }>; products: Array<{ product_name: string; acquired_date: string; quantity: number; sale_total: number }> } | null;
  });
