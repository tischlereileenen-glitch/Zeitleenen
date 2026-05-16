import { supabase } from "@/integrations/supabase/client";

export type MaterialUnit = {
  value: string;
  label: string;
};

export const MATERIAL_UNITS_SETTING_KEY = "material_units";

export const DEFAULT_MATERIAL_UNITS: MaterialUnit[] = [
  { value: "Stk", label: "Stück" },
  { value: "mm", label: "Millimeter" },
  { value: "m", label: "Meter" },
  { value: "lfm", label: "Laufmeter" },
  { value: "m²", label: "Quadratmeter" },
  { value: "m³", label: "Kubikmeter" },
  { value: "l", label: "Liter" },
  { value: "kg", label: "Kilogramm" },
  { value: "Pkt", label: "Paket" },
  { value: "Pak", label: "pro Paket" },
  { value: "Krt", label: "pro Kartusche" },
];

export const DEFAULT_MATERIAL_UNIT = DEFAULT_MATERIAL_UNITS[0].value;

function cleanText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function firstUnitToken(value: string): string {
  return cleanText(value).split(/[\s-]+/)[0]?.trim() || "";
}

export function cleanMaterialUnitValue(
  value: string | null | undefined,
  units: MaterialUnit[] = DEFAULT_MATERIAL_UNITS,
): string {
  const raw = cleanText(value);
  if (!raw) return DEFAULT_MATERIAL_UNIT;

  const knownUnits = [...DEFAULT_MATERIAL_UNITS, ...(units.length ? units : [])];
  const rawLower = raw.toLowerCase();

  const prefixedValue = knownUnits.find((u) => {
    const unitValue = firstUnitToken(u.value);
    if (!unitValue) return false;
    const lower = unitValue.toLowerCase();
    return rawLower === lower || rawLower.startsWith(`${lower} `) || rawLower.startsWith(`${lower}-`);
  });
  if (prefixedValue) return firstUnitToken(prefixedValue.value);

  const exactLabel = knownUnits.find((u) => cleanText(u.label).toLowerCase() === rawLower);
  if (exactLabel) return firstUnitToken(exactLabel.value);

  return firstUnitToken(raw) || DEFAULT_MATERIAL_UNIT;
}

export function normalizeMaterialUnits(units: MaterialUnit[]): MaterialUnit[] {
  const seen = new Set<string>();
  const clean = units
    .map((u) => {
      const value = cleanMaterialUnitValue(cleanText(u.value), units);
      const label = cleanText(u.label) || value;
      return { value, label };
    })
    .filter((u) => {
      const key = u.value.toLowerCase();
      return u.value && !seen.has(key) && (seen.add(key), true);
    });

  const hasDefault = clean.some((u) => u.value === DEFAULT_MATERIAL_UNIT);
  if (!hasDefault) {
    return [{ value: DEFAULT_MATERIAL_UNIT, label: "Stück" }, ...clean];
  }
  return clean;
}

export function parseMaterialUnits(value: string | null | undefined): MaterialUnit[] {
  if (!value) return DEFAULT_MATERIAL_UNITS;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_MATERIAL_UNITS;
    const units = parsed.map((u) => ({
      value: String(u?.value ?? ""),
      label: String(u?.label ?? u?.value ?? ""),
    }));
    const normalized = normalizeMaterialUnits(units);
    return normalized.length > 0 ? normalized : DEFAULT_MATERIAL_UNITS;
  } catch {
    return DEFAULT_MATERIAL_UNITS;
  }
}

export async function loadMaterialUnits(): Promise<MaterialUnit[]> {
  const { data, error } = await supabase
    .from("settings")
    .select("value")
    .eq("key", MATERIAL_UNITS_SETTING_KEY)
    .maybeSingle();

  if (error) return DEFAULT_MATERIAL_UNITS;
  return parseMaterialUnits(data?.value);
}

export async function saveMaterialUnits(units: MaterialUnit[]) {
  const normalized = normalizeMaterialUnits(units);
  const { error } = await supabase
    .from("settings")
    .upsert(
      { key: MATERIAL_UNITS_SETTING_KEY, value: JSON.stringify(normalized) },
      { onConflict: "key" },
    );
  if (error) throw error;
  window.dispatchEvent(new CustomEvent("material-units-changed", { detail: normalized }));
  return normalized;
}

export function materialUnitTitle(units: MaterialUnit[], value: string): string {
  const cleanValue = cleanMaterialUnitValue(value, units);
  return units.find((u) => u.value === cleanValue)?.label ?? cleanValue;
}

export function materialUnitOptionText(unit: MaterialUnit): string {
  return cleanMaterialUnitValue(unit.value);
}
