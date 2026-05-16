import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Hammer, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function Login() {
  const { activeEmployees: employees, login, current, refresh } = useAuth();
  const nav = useNavigate();
  const [showSetup, setShowSetup] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  if (current) {
    return <Navigate to="/" replace />;
  }

  const handleSelect = async (id: string) => {
    const ok = await login(id);
    if (ok) {
      toast.success("Willkommen!");
      nav("/", { replace: true });
    } else {
      toast.error("Anmeldung fehlgeschlagen");
    }
  };

  const handleCreateFirst = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Bitte einen Namen eingeben");
      return;
    }
    setCreating(true);
    const { data, error } = await supabase
      .from("employees")
      .insert({
        name: trimmed,
        color: "9DC3E6",
        pin_hash: "",
        is_admin: true,
        weekly_hours: 40,
        monthly_hours: 0,
        salary_type: "vollzeit",
        sort_order: 0,
        active: true,
      })
      .select("id")
      .single();
    setCreating(false);
    if (error || !data) {
      toast.error("Anlegen fehlgeschlagen: " + (error?.message ?? ""));
      return;
    }
    await refresh();
    const ok = await login(data.id);
    if (ok) {
      toast.success(`Willkommen, ${trimmed}!`);
      nav("/", { replace: true });
    }
  };

  const isEmpty = employees.length === 0;

  return (
    <div className="relative min-h-screen overflow-hidden bg-warm">
      {/* Ambient Glow Layer */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-40 -left-32 h-[420px] w-[420px] rounded-full bg-[hsl(28_80%_60%/0.20)] blur-3xl" />
        <div className="absolute top-1/3 -right-32 h-[460px] w-[460px] rounded-full bg-[hsl(25_60%_40%/0.18)] blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-[320px] w-[320px] rounded-full bg-[hsl(35_85%_60%/0.14)] blur-3xl" />
      </div>

      <div className="mx-auto flex min-h-screen max-w-md flex-col px-5 py-10 sm:py-14">
        <div className="mb-10 flex flex-col items-center text-center animate-fade-in-up">
          <div className="relative mb-5 flex h-20 w-20 items-center justify-center rounded-2xl bg-wood shadow-wood animate-float-soft">
            <Hammer className="h-9 w-9 text-primary-foreground" />
            <span className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-white/30" />
            <span className="pointer-events-none absolute -inset-2 rounded-3xl bg-[hsl(28_80%_55%/0.18)] blur-xl -z-10" />
          </div>
          <h1 className="text-3xl leading-tight tracking-tight text-foreground sm:text-2xl font-bold">Tischlerei Leenen</h1>
          <p className="mt-1 text-[13px] uppercase tracking-[0.22em] text-muted-foreground">Zeiterfassung</p>
        </div>

        {isEmpty ? (
          <div className="card-premium p-7 animate-fade-in-up">
            <h2 className="mb-1 text-center text-xl font-bold text-foreground">
              Willkommen
            </h2>
            <p className="mb-5 text-center text-sm text-muted-foreground">
              Lege den ersten Mitarbeiter (Admin) an, um zu starten. Weitere kannst du danach in den Stammdaten ergänzen.
            </p>
            {!showSetup ? (
              <Button onClick={() => setShowSetup(true)} className="h-12 w-full">
                <UserPlus className="mr-2 h-5 w-5" />
                Ersten Mitarbeiter anlegen
              </Button>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="firstname">Name</Label>
                  <Input
                    id="firstname"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="z. B. Andreas Leenen"
                    className="h-12"
                    autoFocus
                  />
                </div>
                <Button
                  onClick={handleCreateFirst}
                  disabled={creating}
                  className="h-12 w-full"
                >
                  {creating ? "Wird angelegt…" : "Anlegen & anmelden"}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <>
            <h2 className="mb-5 text-center text-base font-semibold text-muted-foreground">
              Wer bist du?
            </h2>
            <div className="grid grid-cols-2 gap-3.5 animate-fade-in-up">
              {employees.map((e, i) => (
                <button
                  key={e.id}
                  onClick={() => handleSelect(e.id)}
                  style={{ animationDelay: `${i * 40}ms` }}
                  className="card-premium group relative flex flex-col items-center gap-3 p-5 transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.98] animate-fade-in-up"
                >
                  <span
                    className="flex h-16 w-16 items-center justify-center rounded-full text-2xl leading-tight tracking-tight text-foreground sm:text-2xl font-bold ring-2 ring-white/70 shadow-soft transition-transform duration-300 group-hover:scale-105"
                    style={{ backgroundColor: `#${e.color}` }}
                  >
                    {e.name[0]}
                  </span>
                  <span className="text-base font-bold tracking-tight">{e.name}</span>
                  <span className="pointer-events-none absolute inset-x-6 bottom-0 h-px bg-gradient-to-r from-transparent via-[hsl(28_60%_50%/0.5)] to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
