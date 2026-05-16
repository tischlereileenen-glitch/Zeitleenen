import { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";

/**
 * Zeigt einen deutlich sichtbaren Update-Banner unten am Bildschirm,
 * sobald eine neue Version verfügbar ist. Der Mitarbeiter muss bewusst
 * auf "Jetzt aktualisieren" klicken — so weiß jeder sicher, dass die
 * neueste Version aktiv ist.
 *
 * Prüfintervall: alle 60 Sekunden + bei jedem Tab-Fokus / Online-Wechsel.
 * Auf Tablets dauert es daher meistens 1–2 Minuten, bis das Update
 * angezeigt wird (max. 60 Sek. + ein paar Sekunden Download).
 *
 * Funktioniert nur in der veröffentlichten App (nicht im Editor-Preview),
 * da dort kein Service Worker registriert ist.
 */
export default function UpdatePrompt() {
  const installingRef = useRef(false);
  const [installing, setInstalling] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      // 1) Sofort nach dem Laden einmal nach Update suchen
      registration.update().catch(() => {});

      // 2) Alle 20 Sek. proaktiv nach Update suchen (war: 60 Sek.)
      setInterval(() => {
        registration.update().catch(() => {});
      }, 20 * 1000);

      // 3) Tab wieder sichtbar / Online → sofort prüfen
      const checkOnFocus = () => {
        if (document.visibilityState === "visible") {
          registration.update().catch(() => {});
        }
      };
      document.addEventListener("visibilitychange", checkOnFocus);
      window.addEventListener("focus", checkOnFocus);
      window.addEventListener("online", checkOnFocus);
    },
  });

  const handleInstall = () => {
    if (installingRef.current) return;
    installingRef.current = true;
    setInstalling(true);
    updateServiceWorker(true).catch(() => {
      window.location.reload();
    });
  };

  // Nichts rendern, wenn kein Update bereitsteht
  useEffect(() => {
    if (!needRefresh) {
      installingRef.current = false;
      setInstalling(false);
    }
  }, [needRefresh]);

  // Auto-Install: Wenn ein Update da ist und der Tab aktiv ist, nach 5 Sek.
  // automatisch installieren — der Mitarbeiter muss nichts tun.
  useEffect(() => {
    if (!needRefresh) return;
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible") {
        handleInstall();
      }
    }, 5000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needRefresh]);

  if (!needRefresh) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-4 pointer-events-none">
      <div className="pointer-events-auto mx-auto flex max-w-2xl flex-col items-stretch gap-3 rounded-lg border border-primary/30 bg-card p-4 shadow-wood sm:flex-row sm:items-center sm:gap-4">
        <div className="flex items-center gap-3 flex-1">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
            <RefreshCw className={`h-5 w-5 ${installing ? "animate-spin" : ""}`} />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-foreground">
              Neue Version verfügbar
            </div>
            <div className="text-xs text-muted-foreground">
              Bitte jetzt aktualisieren, damit alle die neueste Version nutzen.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setNeedRefresh(false)}
            disabled={installing}
            className="hidden sm:inline-flex"
          >
            Später
          </Button>
          <Button
            onClick={handleInstall}
            disabled={installing}
            className="h-12 flex-1 px-5 text-base font-semibold sm:flex-initial"
          >
            {installing ? "Wird installiert…" : "Jetzt aktualisieren"}
          </Button>
        </div>
      </div>
    </div>
  );
}
