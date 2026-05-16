// Server-side PIN setting / employee creation with PIN.
// Required because the pin_hash column is no longer writable by anon/authenticated.
// Admin enforcement is done via PIN of an existing admin (admin_id + admin_pin),
// matching the project's existing PIN-based auth model (no Supabase Auth in use).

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
    const action = body?.action as "change_pin" | "create_employee";
    const admin_id = body?.admin_id;
    const admin_pin = body?.admin_pin;
    const admin_pin_hash = body?.admin_pin_hash;

    if (
      typeof admin_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(admin_id) ||
      (typeof admin_pin !== "string" && typeof admin_pin_hash !== "string")
    ) {
      return new Response(
        JSON.stringify({ ok: false, error: "invalid_admin" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (typeof admin_pin === "string" && !/^\d{4}$/.test(admin_pin)) {
      return new Response(
        JSON.stringify({ ok: false, error: "invalid_admin" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (typeof admin_pin_hash === "string" && !/^[0-9a-f]{64}$/i.test(admin_pin_hash)) {
      return new Response(
        JSON.stringify({ ok: false, error: "invalid_admin" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Verify the caller is a real admin with the right PIN
    const { data: admin } = await supabase
      .from("employees")
      .select("id, pin_hash, is_admin, active")
      .eq("id", admin_id)
      .maybeSingle();

    const adminHash = typeof admin_pin === "string" ? await sha256(admin_pin) : admin_pin_hash;
    if (
      !admin ||
      admin.active === false ||
      admin.is_admin !== true ||
      admin.pin_hash !== adminHash
    ) {
      return new Response(
        JSON.stringify({ ok: false, error: "not_admin" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (action === "change_pin") {
      const target_id = body?.target_id;
      const new_pin = body?.new_pin;
      if (
        typeof target_id !== "string" ||
        typeof new_pin !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(target_id) ||
        !/^\d{4}$/.test(new_pin)
      ) {
        return new Response(
          JSON.stringify({ ok: false, error: "invalid_input" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const newHash = await sha256(new_pin);
      const { error } = await supabase
        .from("employees")
        .update({ pin_hash: newHash })
        .eq("id", target_id);
      if (error) {
        return new Response(
          JSON.stringify({ ok: false, error: error.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (action === "create_employee") {
      const name = body?.name;
      const color = body?.color;
      const pin = body?.pin;
      const weekly_hours = body?.weekly_hours;
      const is_admin = body?.is_admin;
      const sort_order = body?.sort_order;
      const salary_type = body?.salary_type === "monatlich" ? "monatlich" : "vollzeit";
      const monthly_hours_raw = body?.monthly_hours;
      const monthly_hours = typeof monthly_hours_raw === "number" && Number.isFinite(monthly_hours_raw) && monthly_hours_raw >= 0
        ? monthly_hours_raw
        : 0;

      if (
        typeof name !== "string" ||
        name.trim().length === 0 ||
        typeof color !== "string" ||
        !/^[0-9A-F]{6}$/i.test(color) ||
        typeof pin !== "string" ||
        !/^\d{4}$/.test(pin) ||
        typeof weekly_hours !== "number" ||
        typeof is_admin !== "boolean" ||
        typeof sort_order !== "number"
      ) {
        return new Response(
          JSON.stringify({ ok: false, error: "invalid_input" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const newHash = await sha256(pin);
      const { error } = await supabase.from("employees").insert({
        name: name.trim(),
        color: color.toUpperCase(),
        pin_hash: newHash,
        weekly_hours,
        is_admin,
        sort_order,
        salary_type,
        monthly_hours,
      });
      if (error) {
        return new Response(
          JSON.stringify({ ok: false, error: error.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ ok: false, error: "unknown_action" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: "server_error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
