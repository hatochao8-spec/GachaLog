// GachaLog Premium: Stripe webhook
// Required Edge Function secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Deploy this function with JWT verification disabled. Stripe signature verification is performed below.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function hex(bytes: Uint8Array) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function verifyStripeSignature(rawBody: string, header: string, secret: string) {
  const parts = header.split(",").map((v) => v.split("="));
  const timestamp = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!timestamp || !signatures.length || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + rawBody)));
  const expected = hex(digest);
  return signatures.some((candidate) => {
    if (candidate.length !== expected.length) return false;
    let mismatch = 0;
    for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ candidate.charCodeAt(i);
    return mismatch === 0;
  });
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = await req.text();
  const signature = req.headers.get("Stripe-Signature") || "";
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
  if (!webhookSecret || !await verifyStripeSignature(rawBody, signature, webhookSecret)) {
    return new Response("Invalid signature", { status: 400 });
  }
  try {
    const event = JSON.parse(rawBody);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: seenEvent, error: lookupError } = await supabase.from("gachalog_stripe_webhook_events")
      .select("event_id").eq("event_id", event.id).maybeSingle();
    if (lookupError) throw lookupError;
    if (seenEvent) return new Response("Already processed", { status: 200 });

    const object = event.data.object;
    const supported = ["checkout.session.completed", "customer.subscription.created",
      "customer.subscription.updated", "customer.subscription.deleted",
      "invoice.paid", "invoice.payment_failed"];
    if (!supported.includes(event.type)) {
      await supabase.from("gachalog_stripe_webhook_events").insert({ event_id: event.id, event_type: event.type });
      return new Response("Ignored", { status: 200 });
    }

    let userId = object.metadata?.user_id || object.client_reference_id || null;
    const customerId = typeof object.customer === "string" ? object.customer : object.customer?.id;
    let subscriptionId = object.subscription || object.id;
    if (typeof subscriptionId === "object") subscriptionId = subscriptionId.id;

    if (!userId && customerId) {
      const { data } = await supabase.from("gachalog_subscriptions").select("user_id")
        .eq("provider_customer_id", customerId).maybeSingle();
      userId = data?.user_id || null;
    }
    if (!userId && subscriptionId && event.type.startsWith("customer.subscription.")) {
      userId = object.metadata?.user_id || null;
    }
    if (!userId) return new Response("No linked user", { status: 200 });

    let status = "inactive";
    let periodEnd: string | null = null;
    if (event.type === "checkout.session.completed") {
      if (object.mode !== "subscription" || object.payment_status !== "paid" && object.payment_status !== "no_payment_required") {
        return new Response("Checkout not paid", { status: 200 });
      }
      status = "active";
      if (subscriptionId) {
        const stripeResponse = await fetch("https://api.stripe.com/v1/subscriptions/" + subscriptionId, {
          headers: { Authorization: "Bearer " + Deno.env.get("STRIPE_SECRET_KEY") },
        });
        const sub = await stripeResponse.json();
        if (!stripeResponse.ok) throw new Error("Unable to retrieve Stripe subscription");
        status = sub.status === "trialing" ? "trialing" : sub.status === "active" ? "active" : "past_due";
        periodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
      }
    } else if (event.type.startsWith("customer.subscription.")) {
      status = object.status === "trialing" ? "trialing" :
        object.status === "active" ? "active" :
        object.status === "past_due" ? "past_due" : "canceled";
      periodEnd = object.current_period_end ? new Date(object.current_period_end * 1000).toISOString() : null;
      subscriptionId = object.id;
    } else if (event.type === "invoice.payment_failed" || event.type === "invoice.paid") {
      const invoiceSubscription = object.subscription ||
        object.parent?.subscription_details?.subscription || null;
      if (!invoiceSubscription) {
        if (event.type === "invoice.payment_failed") status = "past_due";
      } else {
        const stripeResponse = await fetch("https://api.stripe.com/v1/subscriptions/" + invoiceSubscription, {
          headers: { Authorization: "Bearer " + Deno.env.get("STRIPE_SECRET_KEY") },
        });
        const sub = await stripeResponse.json();
        if (!stripeResponse.ok) throw new Error("Unable to retrieve subscription for invoice event");
        status = sub.status === "trialing" ? "trialing" :
          sub.status === "active" ? "active" :
          sub.status === "past_due" ? "past_due" : "canceled";
        periodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
        subscriptionId = sub.id;
      }
    }
    const row = {
      user_id: userId,
      status,
      current_period_end: periodEnd,
      provider_customer_id: customerId,
      provider_subscription_id: subscriptionId,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from("gachalog_subscriptions").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    const { error: eventInsertError } = await supabase.from("gachalog_stripe_webhook_events")
      .insert({ event_id: event.id, event_type: event.type });
    if (eventInsertError && eventInsertError.code !== "23505") throw eventInsertError;
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error(error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
