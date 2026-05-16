import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initSync } from "./lib/sync";
import { initVersionCheck } from "./lib/versionCheck";

const rootElement = document.getElementById("root")!;

// Übersetzungs-Schutz einmalig setzen (HTML-Attribute reichen, kein Observer
// nötig — der würde sonst seine eigenen Änderungen wieder triggern).
document.documentElement.lang = "de";
document.documentElement.classList.add("notranslate");
document.documentElement.setAttribute("translate", "no");
document.body.classList.add("notranslate");
document.body.setAttribute("translate", "no");
rootElement.classList.add("notranslate");
rootElement.setAttribute("translate", "no");
if (!document.head.querySelector('meta[name="google"][content="notranslate"]')) {
  const noTranslateMeta = document.createElement("meta");
  noTranslateMeta.name = "google";
  noTranslateMeta.content = "notranslate";
  document.head.appendChild(noTranslateMeta);
}

// Service-Worker NICHT im Editor-Iframe / auf Preview-Hosts registrieren
const isInIframe = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();
const isPreviewHost =
  window.location.hostname.includes("id-preview--") ||
  window.location.hostname.includes("lovableproject.com");

if (isPreviewHost || isInIframe) {
  // Etwaige zuvor registrierte SWs entfernen, damit Editor-Preview frisch lädt
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    });
  }
}

// Offline-Sync immer initialisieren (funktioniert auch ohne SW dank IndexedDB)
initSync();

// Aggressiver Versions-Check: pollt /version.json alle 30 Sek. und macht
// einen harten Reload, sobald eine neue Version live ist (max. ~1 Min. Lag).
initVersionCheck();

createRoot(rootElement).render(<App />);

// Watchdog informieren, dass React erfolgreich gemountet hat,
// und Reload-Marker zurücksetzen, damit zukünftige Probleme wieder
// einen automatischen Reload auslösen dürfen.
declare global {
  interface Window {
    __APP_MOUNTED__?: boolean;
  }
}
window.__APP_MOUNTED__ = true;
try {
  sessionStorage.removeItem("leenen_initial_reload_done");
} catch {
  /* ignore */
}
