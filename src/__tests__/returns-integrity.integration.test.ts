import { beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const env = process.env;
const ready = Boolean(
  env.SUPABASE_TEST_URL &&
  env.SUPABASE_TEST_ANON_KEY &&
  env.SUPABASE_TEST_EMAIL &&
  env.SUPABASE_TEST_PASSWORD &&
  env.SUPABASE_TEST_PURCHASE_ID,
);

describe.skipIf(!ready)("returns integrity against Supabase", () => {
  let client: SupabaseClient;
  const purchaseId = env.SUPABASE_TEST_PURCHASE_ID!;

  beforeAll(async () => {
    client = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_ANON_KEY!);
    const { error } = await client.auth.signInWithPassword({
      email: env.SUPABASE_TEST_EMAIL!,
      password: env.SUPABASE_TEST_PASSWORD!,
    });
    if (error) throw error;
  });

  it("creates a supplier return idempotently and reverses it without deleting the record", async () => {
    const { data: purchaseItems, error: itemsError } = await client
      .from("purchase_items")
      .select("name,unit_cost,quantity")
      .eq("purchase_id", purchaseId)
      .limit(1);
    if (itemsError) throw itemsError;
    const item = purchaseItems?.[0];
    if (!item) return;

    const before = await client.from("stock_items").select("quantity").eq("name", item.name).single();
    if (before.error) throw before.error;
    if ((before.data.quantity ?? 0) < 1) return;

    const returnId = crypto.randomUUID();
    const referenceNumber = `TEST-RETURN-${returnId.slice(0, 8)}`;
    const args = {
      p_purchase_id: purchaseId,
      p_reason: "integration-test",
      p_items: [{ name: item.name, unit_cost: item.unit_cost, quantity: 1 }],
      p_return_id: returnId,
      p_payment_method: "cash",
      p_account_id: "acc-cash-main",
      p_reference_number: referenceNumber,
      p_settlement_notes: "integration settlement metadata",
    } as never;

    const first = await client.rpc("create_supplier_return" as never, args);
    const second = await client.rpc("create_supplier_return" as never, args);
    if (first.error) throw first.error;
    if (second.error) throw second.error;
    expect(first.data).toBe(returnId);
    expect(second.data).toBe(returnId);

    const afterCreate = await client.from("stock_items").select("quantity").eq("name", item.name).single();
    if (afterCreate.error) throw afterCreate.error;
    expect(afterCreate.data.quantity).toBe(before.data.quantity - 1);

    const saved = await client
      .from("return_records")
      .select("payment_method,account_id,reference_number,settlement_notes")
      .eq("id", returnId)
      .single();
    if (saved.error) throw saved.error;
    expect(saved.data).toMatchObject({
      payment_method: "cash",
      account_id: "acc-cash-main",
      reference_number: referenceNumber,
      settlement_notes: "integration settlement metadata",
    });

    const voided = await client.rpc("void_supplier_return_with_reversal" as never, {
      p_return_id: returnId,
      p_reason: "integration-test-reversal",
    } as never);
    if (voided.error) throw voided.error;
    const replay = await client.rpc("void_supplier_return_with_reversal" as never, {
      p_return_id: returnId,
      p_reason: "integration-test-reversal",
    } as never);
    if (replay.error) throw replay.error;

    const afterVoid = await client.from("stock_items").select("quantity").eq("name", item.name).single();
    if (afterVoid.error) throw afterVoid.error;
    expect(afterVoid.data.quantity).toBe(before.data.quantity);

    const record = await client.from("return_records").select("status").eq("id", returnId).single();
    if (record.error) throw record.error;
    expect(record.data.status).toBe("voided");
  });
});
