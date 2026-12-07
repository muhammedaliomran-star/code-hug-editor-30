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
    if (response.error || !response.data) {
      // Fallback مباشر للعرض العام عندما يكون PostgREST Schema Cache قديمًا.
      const { data: share, error: shareError } = await supabaseAdmin
        .from("paper_ledger_share_tokens")
        .select("token,user_id,customer_id,expires_at,max_views,view_count,revoked_at")
        .eq("token", data.token)
        .is("revoked_at", null)
        .maybeSingle();

      if (shareError) throw shareError;
      if (!share || (share.expires_at && new Date(share.expires_at).getTime() <= Date.now()) || (share.max_views && Number(share.view_count ?? 0) >= Number(share.max_views))) {
        return null;
      }

      const { data: customer, error: customerError } = await supabaseAdmin
        .from("customers")
        .select("id,name,customer_code,user_id")
        .eq("id", share.customer_id)
        .eq("user_id", share.user_id)
        .maybeSingle();
      if (customerError) throw customerError;
      if (!customer) return null;

      await supabaseAdmin
        .from("paper_ledger_share_tokens")
        .update({ view_count: Number(share.view_count ?? 0) + 1 })
        .eq("token", data.token);

      const [{ data: settings }, { data: payments }] = await Promise.all([
        supabaseAdmin.from("shop_settings").select("shop_name,logo_url,phone,currency").eq("user_id", share.user_id).maybeSingle(),
        supabaseAdmin.from("customer_legacy_paper_payments").select("id,paid_date,amount,notes").eq("customer_id", share.customer_id).eq("user_id", share.user_id).eq("voided", false).order("paid_date", { ascending: false }),
      ]);
      const paymentIds = (payments ?? []).map((item: any) => item.id);
      const { data: products } = paymentIds.length
        ? await supabaseAdmin.from("customer_legacy_paper_payment_items").select("product_name,acquired_date,quantity,sale_total,payment_id").in("payment_id", paymentIds).order("acquired_date", { ascending: false })
        : { data: [] as any[] };

      return {
        customer: { name: customer.name, customer_code: customer.customer_code },
        shop: { name: settings?.shop_name || "سِجلّي", logo_url: settings?.logo_url ?? null, phone: settings?.phone ?? null, currency: settings?.currency || "ج.م" },
        share: { label: "رابط الدفتر الورقي", expires_at: share.expires_at, view_count: Number(share.view_count ?? 0) + 1, max_views: share.max_views, show_payments: true, show_products: true },
        payments: (payments ?? []).filter((item: any) => !item.voided),
        products: products ?? [],
      };
    }
    const ledger = response.data;
    return ledger as { customer: { name: string; customer_code?: number }; shop: { name: string; logo_url?: string | null; phone?: string | null; currency: string }; payments: Array<{ paid_date: string; amount: number; notes?: string | null }>; products: Array<{ product_name: string; acquired_date: string; quantity: number; sale_total: number }> } | null;
  });
