import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const inputSchema = z.object({
  customerId: z.string().uuid(),
  expiresAt: z.string().datetime(),
  maxViews: z.number().int().positive().nullable(),
  pin: z.string().trim().min(4).max(8).nullable().optional(),
  label: z.string().trim().max(80).nullable().optional(),
  showPayments: z.boolean().default(true),
  showProducts: z.boolean().default(true),
});

export const createPaperLedgerShareDirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: customer, error: customerError } = await (context.supabase as any)
      .from("customers")
      .select("id")
      .eq("id", data.customerId)
      .maybeSingle();

    if (customerError) throw new Error(customerError.message);
    if (!customer) throw new Error("العميل غير موجود أو غير تابع للمستخدم الحالي");

    const { randomUUID, createHash } = await import("node:crypto");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const token = randomUUID();

    await supabaseAdmin
      .from("paper_ledger_share_tokens")
      .update({ is_default: false })
      .eq("customer_id", data.customerId)
      .eq("user_id", context.userId)
      .is("revoked_at", null);

    const { data: created, error: insertError } = await supabaseAdmin
      .from("paper_ledger_share_tokens")
      .insert({
        token,
        user_id: context.userId,
        customer_id: data.customerId,
        expires_at: data.expiresAt,
        max_views: data.maxViews,
        view_count: 0,
        pin_hash: data.pin ? createHash("sha256").update(data.pin).digest("hex") : null,
        label: data.label || "رابط الدفتر الورقي",
        is_paused: false,
        is_default: true,
        show_payments: data.showPayments,
        show_products: data.showProducts,
      })
      .select()
      .single();

    if (insertError) throw new Error(insertError.message);

    await supabaseAdmin.from("paper_ledger_share_token_events").insert({
      token,
      user_id: context.userId,
      customer_id: data.customerId,
      event_type: "created",
      metadata: { label: data.label || "رابط الدفتر الورقي", source: "direct-server-fallback" },
    });

    return {
      token: created.token,
      created_at: created.created_at,
      expires_at: created.expires_at,
      max_views: created.max_views,
      view_count: created.view_count,
      label: created.label,
      is_paused: created.is_paused,
      is_default: created.is_default,
      show_payments: created.show_payments,
      show_products: created.show_products,
      has_pin: Boolean(created.pin_hash),
    };
  });
