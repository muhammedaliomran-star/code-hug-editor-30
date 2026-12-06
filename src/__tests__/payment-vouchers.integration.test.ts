import { beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const env = process.env;
const ready = Boolean(
  env.SUPABASE_TEST_URL && env.SUPABASE_TEST_ANON_KEY && env.SUPABASE_TEST_EMAIL
  && env.SUPABASE_TEST_PASSWORD && env.SUPABASE_TEST_CUSTOMER_ID,
);

describe.skipIf(!ready)("payment vouchers and treasury integrity", () => {
  let client: SupabaseClient;
  const customerId = env.SUPABASE_TEST_CUSTOMER_ID!;

  beforeAll(async () => {
    client = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_ANON_KEY!);
    const { error } = await client.auth.signInWithPassword({
      email: env.SUPABASE_TEST_EMAIL!,
      password: env.SUPABASE_TEST_PASSWORD!,
    });
    if (error) throw error;
  });

  it("creates one voucher and one atomic treasury movement", async () => {
    const voucherId = crypto.randomUUID();
    const { error } = await client.rpc("create_payment_voucher" as never, {
      p_voucher_id: voucherId,
      p_customer_id: customerId,
      p_amount: 1250,
      p_type: "receipt",
      p_payment_method: "نقدي",
      p_account_id: "acc-cash-main",
      p_description: "integration-test",
      p_voucher_date: "2030-01-01",
    } as never);
    if (error) throw error;

    const tx = await client.from("treasury_transactions").select("id,amount,type,reference_number").eq("id", voucherId).single();
    if (tx.error) throw tx.error;
    expect(Number(tx.data.amount)).toBe(12.5);
    expect(tx.data.type).toBe("manual_in");
    expect(tx.data.reference_number).toBe(`payment-voucher:${voucherId}`);

    const repeated = await client.rpc("create_payment_voucher" as never, {
      p_voucher_id: voucherId,
      p_customer_id: customerId,
      p_amount: 1250,
      p_type: "receipt",
      p_payment_method: "cash",
      p_account_id: "acc-cash-main",
    } as never);
    if (repeated.error) throw repeated.error;
    const count = await client.from("treasury_transactions").select("id", { count: "exact", head: true }).eq("id", voucherId);
    if (count.error) throw count.error;
    expect(count.count).toBe(1);

    const voided = await client.rpc("void_payment_voucher" as never, { p_voucher_id: voucherId, p_reason: "integration-test" } as never);
    if (voided.error) throw voided.error;
    const afterVoid = await client.from("treasury_transactions").select("id,type,reference_number").eq("id", voucherId);
    if (afterVoid.error) throw afterVoid.error;
    expect(afterVoid.data).toHaveLength(1);
    expect(afterVoid.data[0].type).toBe("manual_in");

    const reversal = await client
      .from("treasury_transactions")
      .select("id,type,reference_number,amount")
      .eq("reference_number", `payment-voucher:void:${voucherId}`)
      .single();
    if (reversal.error) throw reversal.error;
    expect(reversal.data.type).toBe("manual_out");
    expect(Number(reversal.data.amount)).toBe(12.5);

    const repeatedVoid = await client.rpc("void_payment_voucher" as never, {
      p_voucher_id: voucherId,
      p_reason: "integration-test-retry",
    } as never);
    if (repeatedVoid.error) throw repeatedVoid.error;
    expect((repeatedVoid.data as { status: string; idempotent_replay?: boolean }).status).toBe("voided");
    expect((repeatedVoid.data as { status: string; idempotent_replay?: boolean }).idempotent_replay).toBe(true);

    const reversalCount = await client
      .from("treasury_transactions")
      .select("id", { count: "exact", head: true })
      .eq("reference_number", `payment-voucher:void:${voucherId}`);
    if (reversalCount.error) throw reversalCount.error;
    expect(reversalCount.count).toBe(1);

    const voucher = await client.from("payment_vouchers").select("status").eq("id", voucherId).single();
    if (voucher.error) throw voucher.error;
    expect(voucher.data.status).toBe("voided");

    const audit = await client.from("audit_events").select("operation,record_type,before_data,after_data").eq("record_id", voucherId).order("created_at", { ascending: false });
    if (audit.error) throw audit.error;
    expect(audit.data?.some((event) => event.record_type === "payment_vouchers" && event.operation === "update")).toBe(true);
  });
});
