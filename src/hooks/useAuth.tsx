import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cacheGet, cacheSet } from "@/lib/offlineDb";

// Auto-Logout nach Inaktivität — Dauer konfigurierbar in Stammdaten
const DEFAULT_INACTIVITY_MIN = 30;
const INACTIVITY_SETTING_KEY = "inactivity_timeout_min";
const LAST_ACTIVITY_KEY = "leenen_last_activity";
const INACTIVITY_CACHE_KEY = "inactivity_timeout_min";

export type Employee = {
  id: string;
  name: string;
  color: string;
  is_admin: boolean;
  weekly_hours: number;
  sort_order: number;
  active: boolean;
  salary_type: "vollzeit" | "monatlich";
  monthly_hours: number;
};

type AuthCtx = {
  current: Employee | null;
  employees: Employee[];
  activeEmployees: Employee[];
  loading: boolean;
  login: (employeeId: string, pin?: string) => Promise<boolean>;
  logout: () => void;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | undefined>(undefined);
const STORAGE_KEY = "leenen_current_employee_id";
// Cache of own-device PIN hashes for offline login. Only filled after a
// successful ONLINE login of that employee on this device. Each employee
// already knows their own PIN, so caching their own hash leaks nothing new.
const PIN_CACHE_KEY = "employee_pins";

async function sha256(input: string) {
  const bytes = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [current, setCurrent] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);

  const syncCurrentEmployee = (list: Employee[]) => {
    const id = localStorage.getItem(STORAGE_KEY);
    if (!id) {
      setCurrent(null);
      return;
    }

    const found = list.find((e) => e.id === id && e.active !== false);
    if (!found) {
      localStorage.removeItem(STORAGE_KEY);
      setCurrent(null);
      return;
    }

    setCurrent(found);
  };

  const loadEmployees = async (): Promise<Employee[]> => {
    if (navigator.onLine) {
      // pin_hash is no longer selectable by anon/authenticated — do NOT request it
      const { data } = await supabase
        .from("employees")
        .select("id,name,color,is_admin,weekly_hours,sort_order,active,salary_type,monthly_hours")
        .order("sort_order");
      if (data) {
        const list = (data as any[]).map((e) => ({
          id: e.id, name: e.name, color: e.color, is_admin: e.is_admin,
          weekly_hours: Number(e.weekly_hours), sort_order: e.sort_order,
          active: e.active ?? true,
          salary_type: (e.salary_type === "monatlich" ? "monatlich" : "vollzeit") as "vollzeit" | "monatlich",
          monthly_hours: Number(e.monthly_hours ?? 0),
        } as Employee));
        await cacheSet("employees_full", list);
        setEmployees(list);
        syncCurrentEmployee(list);
        return list;
      }
    }
    // Offline-Fallback
    const cached = (await cacheGet<Employee[]>("employees_full")) ?? [];
    setEmployees(cached);
    syncCurrentEmployee(cached);
    return cached;
  };

  useEffect(() => {
    (async () => {
      await loadEmployees();
      setLoading(false);
    })();

    // Realtime: Mitarbeiter-Änderungen (Farbe, Wochenstd., Admin, …) sofort
    // in alle offenen Tabs / Geräte übernehmen.
    const channel = supabase
      .channel("employees-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "employees" },
        () => { loadEmployees(); },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Inaktivitäts-Timeout (konfigurierbar via settings.inactivity_timeout_min)
  const [inactivityMin, setInactivityMin] = useState<number>(DEFAULT_INACTIVITY_MIN);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // sofort aus Cache (offline-fähig)
      const cached = await cacheGet<number>(INACTIVITY_CACHE_KEY);
      if (!cancelled && typeof cached === "number" && cached > 0) {
        setInactivityMin(cached);
      }
      if (navigator.onLine) {
        const { data } = await supabase
          .from("settings")
          .select("value")
          .eq("key", INACTIVITY_SETTING_KEY)
          .maybeSingle();
        const parsed = data?.value ? parseInt(data.value, 10) : NaN;
        if (!cancelled && Number.isFinite(parsed) && parsed > 0) {
          setInactivityMin(parsed);
          await cacheSet(INACTIVITY_CACHE_KEY, parsed);
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Inaktivitäts-Auto-Logout
  const inactivityTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!current) return;
    const timeoutMs = inactivityMin * 60 * 1000;

    const doLogout = () => {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      setCurrent(null);
    };

    const resetTimer = () => {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
      if (inactivityTimer.current) window.clearTimeout(inactivityTimer.current);
      inactivityTimer.current = window.setTimeout(doLogout, timeoutMs);
    };

    // Beim Mount prüfen, ob die letzte Aktivität schon zu lange her ist
    const last = Number(localStorage.getItem(LAST_ACTIVITY_KEY) ?? 0);
    if (last && Date.now() - last > timeoutMs) {
      doLogout();
      return;
    }

    resetTimer();

    const events: (keyof WindowEventMap)[] = [
      "mousedown", "keydown", "touchstart", "scroll", "click",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        const lastSeen = Number(localStorage.getItem(LAST_ACTIVITY_KEY) ?? 0);
        if (lastSeen && Date.now() - lastSeen > timeoutMs) {
          doLogout();
        } else {
          // Tab wieder sichtbar: Timer auf Restzeit neu setzen, OHNE
          // den Aktivitäts-Zeitstempel zu erneuern (sonst würde reines
          // Tab-Wechseln die Session unbegrenzt verlängern).
          if (inactivityTimer.current) window.clearTimeout(inactivityTimer.current);
          const remaining = Math.max(0, timeoutMs - (Date.now() - lastSeen));
          inactivityTimer.current = window.setTimeout(doLogout, remaining);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (inactivityTimer.current) window.clearTimeout(inactivityTimer.current);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [current, inactivityMin]);

  const login = async (employeeId: string, _pin?: string) => {
    // PIN-Login deaktiviert: Anmeldung erfolgt ausschließlich über Auswahl des Mitarbeiters.
    const list = (await cacheGet<Employee[]>("employees_full")) ?? employees;
    const emp = list.find((e) => e.id === employeeId);
    if (!emp || emp.active === false) return false;
    localStorage.setItem(STORAGE_KEY, emp.id);
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    setCurrent(emp);
    return true;
  };

  const logout = () => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    setCurrent(null);
  };

  const refresh = async () => {
    await loadEmployees();
  };

  const activeEmployees = employees.filter((e) => e.active !== false);

  return (
    <Ctx.Provider value={{ current, employees, activeEmployees, loading, login, logout, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export { sha256 };
