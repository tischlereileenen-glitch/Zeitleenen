import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Search, Archive } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";

export type PickerProject = {
  id: string;
  projektnummer: string;
  kunde: string;
  projektname: string;
  archived?: boolean;
};

type Props = {
  value: string;
  onChange: (id: string) => void;
  /** Aktive Projekte (immer wählbar). */
  projects: PickerProject[];
  /** Optional: alle Projekte inkl. archivierter — wenn übergeben, kann der Nutzer das Archiv per Toggle einbeziehen. */
  allProjects?: PickerProject[];
  placeholder?: string;
  className?: string;
  triggerClassName?: string;
  disabled?: boolean;
};

/**
 * Such-Combobox für Projekte mit optionalem Archiv-Toggle.
 * - Volltextsuche über Nummer, Kunde, Projektname.
 * - Toggle "Archivierte einbeziehen", wenn allProjects übergeben wurde.
 * - Trigger zeigt das gewählte Projekt formatiert an.
 */
export default function ProjectPicker({
  value, onChange, projects, allProjects, placeholder = "Projekt wählen…",
  className, triggerClassName, disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);

  const archivedAvailable = !!allProjects && allProjects.some((p) => p.archived);

  const pool = useMemo(() => {
    if (includeArchived && allProjects) return allProjects;
    return projects;
  }, [includeArchived, allProjects, projects]);

  // Falls der gewählte Eintrag (z.B. archiviert) nicht im aktuellen Pool steckt,
  // ergänzen wir ihn aus allProjects, damit er im Trigger korrekt angezeigt wird.
  const selected = useMemo(() => {
    const inPool = pool.find((p) => p.id === value);
    if (inPool) return inPool;
    return allProjects?.find((p) => p.id === value);
  }, [pool, allProjects, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((p) =>
      p.projektnummer.toLowerCase().includes(q) ||
      (p.kunde ?? "").toLowerCase().includes(q) ||
      (p.projektname ?? "").toLowerCase().includes(q),
    );
  }, [pool, query]);

  return (
    <div className={className}>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              "h-12 w-full justify-between text-left font-normal",
              !selected && "text-muted-foreground",
              triggerClassName,
            )}
          >
            {selected ? (
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-mono text-sm font-semibold">{selected.projektnummer}</span>
                {selected.kunde && <span className="truncate text-sm text-muted-foreground">– {selected.kunde}</span>}
                {selected.archived && (
                  <span className="ml-1 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                    <Archive className="h-3 w-3" /> Archiv
                  </span>
                )}
              </span>
            ) : (
              <span>{placeholder}</span>
            )}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[--radix-popover-trigger-width] p-0"
          onOpenAutoFocus={(e) => {
            // Fokus aufs Suchfeld lenken
            e.preventDefault();
            const input = (e.currentTarget as HTMLElement).querySelector("input");
            (input as HTMLInputElement | null)?.focus();
          }}
        >
          <div className="flex items-center gap-2 border-b border-border p-2">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Suchen (Nr., Kunde, Name)…"
              className="h-9 border-0 px-0 shadow-none focus-visible:ring-0"
            />
          </div>

          {archivedAvailable && (
            <button
              type="button"
              onClick={() => setIncludeArchived((v) => !v)}
              className={cn(
                "flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs",
                includeArchived ? "bg-muted/60 text-foreground" : "text-muted-foreground hover:bg-muted/40",
              )}
            >
              <span className="flex items-center gap-1.5">
                <Archive className="h-3.5 w-3.5" />
                Archivierte Projekte einbeziehen
              </span>
              <span className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                includeArchived ? "bg-primary text-primary-foreground" : "bg-muted",
              )}>
                {includeArchived ? "AN" : "AUS"}
              </span>
            </button>
          )}

          <div
            className="max-h-72 overflow-y-auto overscroll-contain p-1"
            style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                Keine Treffer
                {!includeArchived && archivedAvailable && (
                  <div className="mt-1 text-xs">
                    Tipp: Archiv einbeziehen oben einschalten.
                  </div>
                )}
              </div>
            ) : (
              filtered.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { onChange(p.id); setOpen(false); }}
                  className={cn(
                    "flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground",
                    p.id === value && "bg-accent/60",
                    p.archived && "opacity-70",
                  )}
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", p.id === value ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-sm font-semibold">{p.projektnummer}</span>
                      {p.kunde && <span className="text-sm text-muted-foreground">{p.kunde}</span>}
                      {p.archived && (
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                          <Archive className="h-3 w-3" /> Archiv
                        </span>
                      )}
                    </span>
                    {p.projektname && (
                      <span className="block truncate text-xs text-muted-foreground">{p.projektname}</span>
                    )}
                  </span>
                </button>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
