import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Hammer, Clock, CalendarDays, BarChart3, Settings, LogOut, Menu, X, CalendarRange, Plane, Table, TrendingUp, Ruler, MoreHorizontal, ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import SyncStatusBadge from "@/components/SyncStatusBadge";
import { getReadableTextColor } from "@/lib/colorContrast";

export default function AppLayout() {
  const { current, logout } = useAuth();
  const nav = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!current) return <Outlet />;

  const items = [
    { to: "/", label: "Zeiterfassung", icon: Clock, end: true },
    { to: "/kalender", label: "Kalender", icon: CalendarRange },
    { to: "/jahrestabelle", label: "Jahrestabelle", icon: Table },
    { to: "/monat", label: "Monat", icon: CalendarDays },
    { to: "/urlaub", label: "Urlaub", icon: Plane },
    { to: "/ueberstunden", label: "Überstunden", icon: TrendingUp },
    { to: "/auswertung", label: "Auswertung", icon: BarChart3 },
    { to: "/holzlisten", label: "Holzlisten", icon: Ruler },
    { to: "/stammdaten", label: "Stammdaten", icon: Settings },
    { to: "/datentransfer", label: "Datentransfer", icon: ArrowLeftRight },
  ];

  // Wichtigste 4 Routen für die mobile Bottom-Bar (Baustellen-Workflow)
  const bottomItems = [
    { to: "/", label: "Zeit", icon: Clock, end: true },
    { to: "/kalender", label: "Kalender", icon: CalendarRange },
    { to: "/monat", label: "Monat", icon: CalendarDays },
    { to: "/urlaub", label: "Urlaub", icon: Plane },
  ];

  const handleLogout = () => {
    logout();
    nav("/login");
  };

  return (
    <div className="notranslate min-h-screen bg-warm" translate="no">
      {/* Top bar */}
      <header className="sticky top-0 z-40 glass-strong">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 md:px-6 md:py-3">
          <Link to="/" className="group flex min-w-0 items-center gap-2.5 md:gap-3">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-wood shadow-wood transition-transform duration-300 group-hover:scale-[1.04] md:h-10 md:w-10">
              <Hammer className="h-5 w-5 text-primary-foreground" />
              <span className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-white/30" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[14px] font-bold tracking-tight text-foreground md:text-[15px]">Tischlerei Leenen</div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground md:text-[11px]">Zeiterfassung</div>
            </div>
          </Link>

          <div className="flex items-center gap-1.5 md:gap-2">
            <SyncStatusBadge />
            <div className="hidden items-center gap-2 rounded-full border border-border/60 bg-card/70 px-2 py-1 pr-3 shadow-soft md:flex">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ring-2 ring-white/60"
                style={{ backgroundColor: `#${current.color}`, color: getReadableTextColor(current.color) }}
              >
                {current.name[0]}
              </span>
              <span className="text-sm font-semibold text-foreground">{current.name}</span>
            </div>
            {/* Mobile: Mitarbeiter-Avatar als kompakter Indikator */}
            <span
              className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ring-2 ring-white/70 shadow-soft md:hidden"
              style={{ backgroundColor: `#${current.color}`, color: getReadableTextColor(current.color) }}
              aria-label={current.name}
            >
              {current.name[0]}
            </span>
            <Button variant="ghost" size="icon" onClick={handleLogout} aria-label="Abmelden" className="hidden md:inline-flex">
              <LogOut className="h-5 w-5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-10 w-10 md:hidden" onClick={() => setMobileOpen((v) => !v)} aria-label="Menü">
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {/* Desktop nav */}
        <nav className="hidden border-t border-border/50 md:block">
          <div className="flex flex-wrap gap-1 overflow-x-auto px-3 py-2">
            {items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    "group inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-all duration-200",
                    "text-muted-foreground hover:text-foreground hover:bg-secondary/70",
                    isActive && "bg-primary text-primary-foreground shadow-wood hover:bg-primary hover:text-primary-foreground",
                  )
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      {/* Mobile Slide-Down Drawer (alle Routen + Logout) */}
      {mobileOpen && (
        <>
          <div
            className="fixed inset-0 top-0 z-30 bg-foreground/30 backdrop-blur-sm md:hidden animate-fade-in-up"
            onClick={() => setMobileOpen(false)}
          />
          <nav className="fixed inset-x-0 top-[60px] z-40 max-h-[calc(100vh-60px)] overflow-y-auto border-t border-border bg-card shadow-elevated md:hidden animate-fade-in-up">
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full text-base font-bold ring-2 ring-white/70"
                style={{ backgroundColor: `#${current.color}`, color: getReadableTextColor(current.color) }}
              >
                {current.name[0]}
              </span>
              <span className="flex-1 text-sm font-bold">{current.name}</span>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="mr-1 h-4 w-4" /> Abmelden
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-3">
              {items.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-14 items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold transition-colors",
                      "bg-secondary/50 hover:bg-secondary text-foreground",
                      isActive && "bg-primary text-primary-foreground shadow-wood",
                    )
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          </nav>
        </>
      )}

      <main className="w-full max-w-full px-3 pb-24 pt-4 sm:px-4 sm:py-6 lg:px-6 lg:py-8 lg:pb-8 animate-fade-in-up">
        <Outlet />
      </main>

      {/* Mobile Bottom Tab Bar — Daumen-freundlich, immer erreichbar */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border/60 glass-strong md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Hauptnavigation"
      >
        <div className="grid grid-cols-5">
          {bottomItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-bold transition-colors",
                  "text-muted-foreground active:bg-secondary/60",
                  isActive && "text-primary",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={cn("h-5 w-5", isActive && "scale-110")} />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
          <button
            onClick={() => setMobileOpen(true)}
            className={cn(
              "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-bold transition-colors",
              "text-muted-foreground active:bg-secondary/60",
              mobileOpen && "text-primary",
            )}
            aria-label="Mehr"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>Mehr</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
