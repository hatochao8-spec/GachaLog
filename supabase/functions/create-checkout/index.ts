// GachaLog Premium: create Stripe Checkout Session
// Required Edge Function secrets: STRIPE_SECRET_KEY, STRIPE_PRICE_ID, APP_URL
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const priceId = Deno.env.get("STRIPE_PRICE_ID");
    const appUrl = Deno.env.get("APP_URL");
    if (!stripeKey || !priceId || !appUrl) return json({ error: "Billing is not configured" }, 500);
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const supabase = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const { data: existing } = await supabase.from("gachalog_subscriptions")
      .select("provider_customer_id,status,current_period_end").eq("user_id", user.id).maybeSingle();
    if (existing?.status === "active" && existing.current_period_end && new Date(existing.current_period_end) > new Date()) {
      return json({ error: "Already subscribed" }, 409);
    }

    const form = new URLSearchParams();
    form.set("mode", "subscription");
    form.set("line_items[0][price]", priceId);
    form.set("line_items[0][quantity]", "1");
    form.set("client_reference_id", user.id);
    form.set("metadata[user_id]", user.id);
    form.set("subscription_data[metadata][user_id]", user.id);
    form.set("success_url", appUrl.replace(/\/$/, "") + "/?premium=success");
    form.set("cancel_url", appUrl.replace(/\/$/, "") + "/?premium=cancel");
    if (existing?.provider_customer_id) form.set("customer", existing.provider_customer_id);
    else if (user.email) form.set("customer_email", user.email);

    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: "Bearer " + stripeKey, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const session = await response.json();
    if (!response.ok) return json({ error: session.error?.message || "Stripe Checkout error" }, 502);
    return json({ url: session.url });
  } catch (error) {
    console.error(error);
    return json({ error: "Unable to create checkout session" }, 500);
  }
});
