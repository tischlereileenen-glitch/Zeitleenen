// Server-side PIN verification. Public endpoint (no JWT) — verifies PIN
// against the protected pin_hash column using the service role.
// Returns the hash on success so the client can cache it for offline login
// of THAT employee only (the employee already knows their own PIN, so
// caching their own hash on their own device leaks nothing new).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => null);
    const employee_id = body?.employee_id;
    const pin = body?.pin;

    if (
      typeof employee_id !== "string" ||
      typeof pin !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(employee_id) ||
      !/^\d{4}$/.test(pin)
    ) {
      return new Response(
        JSON.stringify({ ok: false, error: "invalid_input" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data, error } = await supabase
      .from("employees")
      .select("id, pin_hash, active")
      .eq("id", employee_id)
      .maybeSingle();

    if (error || !data || data.active === false) {
      // Constant-ish response; do not leak which case failed
      return new Response(
        JSON.stringify({ ok: false }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const hash = await sha256(pin);
    if (hash !== data.pin_hash) {
      return new Response(
        JSON.stringify({ ok: false }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Success: return the hash so the client can cache it for offline login
    // of THIS employee only.
    return new Response(
      JSON.stringify({ ok: true, pin_hash: hash }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, error: "server_error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
