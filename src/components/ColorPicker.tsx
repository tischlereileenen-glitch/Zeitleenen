import { useMemo, useState } from "react";
import { RAL_COLORS, findRalByHex } from "@/lib/ralColors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { Check, Palette, Search } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** 6-stelliger HEX OHNE führendes # (so wird er in der DB gespeichert) */
  value: string;
  onChange: (hex: string) => void;
  label?: string;
  /** Verfügbare Mitarbeiterfarben — werden im Picker als „bereits vergeben" markiert */
  usedHexes?: string[];
};

export default function ColorPicker({ value, onChange, label = "Farbe", usedHexes = [] }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const usedSet = useMemo(
    () => new Set(usedHexes.map((h) => h.replace(/^#/, "").toUpperCase())),
    [usedHexes],
  );

  const currentRal = findRalByHex(value);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return RAL_COLORS;
    return RAL_COLORS.filter(
      (c) =>
        c.ral.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.hex.toLowerCase().includes(q),
    );
  }, [search]);

  const normalizedHex = value.replace(/^#/, "").toUpperCase();
  const isValidHex = /^[0-9A-F]{6}$/.test(normalizedHex);

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-10 gap-2"
            >
              <span
                className="inline-block h-6 w-6 rounded border border-border"
                style={{ backgroundColor: `#${isValidHex ? normalizedHex : "ccc"}` }}
              />
              <Palette className="h-4 w-4" />
              <span className="text-sm">
                {currentRal ? `${currentRal.ral} – ${currentRal.name}` : "Farbe wählen…"}
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[min(92vw,420px)] p-3" align="start">
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="RAL-Nr. oder Name suchen…"
                className="pl-9"
                autoFocus
              />
            </div>
            <div className="grid max-h-[55vh] grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-7">
              {filtered.map((c) => {
                const isSelected = c.hex.toUpperCase() === normalizedHex;
                const isUsed = usedSet.has(c.hex.toUpperCase()) && !isSelected;
                return (
                  <button
                    key={c.ral}
                    type="button"
                    onClick={() => {
                      onChange(c.hex.toUpperCase());
                      setOpen(false);
                    }}
                    title={`${c.ral} – ${c.name}${isUsed ? " (bereits vergeben)" : ""}`}
                    className={cn(
                      "relative aspect-square w-full rounded border transition-all",
                      "hover:scale-110 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-ring",
                      isSelected ? "border-foreground ring-2 ring-ring" : "border-border/60",
                    )}
                    style={{ backgroundColor: `#${c.hex}` }}
                  >
                    {isSelected && (
                      <Check className="absolute inset-0 m-auto h-4 w-4 drop-shadow text-foreground" strokeWidth={3} />
                    )}
                    {isUsed && (
                      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-background bg-warning" />
                    )}
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="col-span-full py-6 text-center text-sm text-muted-foreground">
                  Keine Treffer
                </div>
              )}
            </div>
            <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
              <Label htmlFor="hex-input" className="text-xs">Eigener HEX:</Label>
              <Input
                id="hex-input"
                value={normalizedHex}
                maxLength={6}
                onChange={(e) =>
                  onChange(e.target.value.replace(/^#/, "").toUpperCase().replace(/[^0-9A-F]/g, ""))
                }
                className="h-8 w-28 font-mono text-xs"
              />
              <span className="ml-auto text-xs text-muted-foreground">
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-warning align-middle" />
                vergeben
              </span>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
