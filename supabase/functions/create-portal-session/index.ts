// GachaLog Premium: create Stripe Customer Portal session
// Required Edge Function secrets: STRIPE_SECRET_KEY, APP_URL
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
    const appUrl = Deno.env.get("APP_URL");
    if (!stripeKey || !appUrl) return json({ error: "Billing is not configured" }, 500);
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const supabase = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);
    const { data: sub, error } = await supabase.from("gachalog_subscriptions")
      .select("provider_customer_id").eq("user_id", user.id).maybeSingle();
    if (error || !sub?.provider_customer_id) return json({ error: "No Stripe customer is linked" }, 404);
    const form = new URLSearchParams();
    form.set("customer", sub.provider_customer_id);
    form.set("return_url", appUrl.replace(/\/$/, "") + "/");
    const response = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: { Authorization: "Bearer " + stripeKey, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const session = await response.json();
    if (!response.ok) return json({ error: session.error?.message || "Stripe Portal error" }, 502);
    return json({ url: session.url });
  } catch (error) {
    console.error(error);
    return json({ error: "Unable to create billing portal session" }, 500);
  }
});
