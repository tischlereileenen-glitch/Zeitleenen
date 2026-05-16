/**
 * Aggressiver Versions-Check:
 *  - Pollt alle 30 Sek. /version.json (NetworkOnly im SW → kein Cache).
 *  - Erkennt eine neue Version, sobald sich `buildId` vom initial geladenen
 *    Wert unterscheidet.
 *  - Bei neuer Version: löscht alle Caches, deregistriert SW und macht harten
 *    Reload mit Cache-Busting-Query — auf allen Geräten innerhalb 1 Minute.
 *
 * Funktioniert UNABHÄNGIG vom Service-Worker-Update-Mechanismus, sodass auch
 * Geräte ohne aktiven SW (z.B. Inkognito, Samsung-Browser-Eigenheiten) das
 * Update bekommen.
 */

declare const __BUILD_ID__: string;

const CHECK_INTERVAL_MS = 30_000;
const VERSION_URL = "/version.json";

let initialBuildId: string | null = null;
let started = false;
let reloading = false;

async function fetchRemoteBuildId(): Promise<string | null> {
  try {
    // Cache-Busting-Query stellt sicher, dass kein Proxy/Browser-Cache greift.
    const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, {
      cache: "no-store",
      headers: { "cache-control": "no-cache" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { buildId?: string };
    return data?.buildId ?? null;
  } catch {
    return null;
  }
}

async function hardReload() {
  if (reloading) return;
  reloading = true;
  try {
    // 1) Alle Caches löschen (SW-Cache + jegliche http-Caches)
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    // 2) Service-Worker deregistrieren, damit nichts Altes mehr serviert wird
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // egal — wir laden trotzdem
  }
  // 3) Harter Reload mit Cache-Busting-Query
  const url = new URL(window.location.href);
  url.searchParams.set("v", Date.now().toString());
  window.location.replace(url.toString());
}

async function check() {
  const remote = await fetchRemoteBuildId();
  if (!remote) return;
  if (initialBuildId === null) {
    initialBuildId = remote;
    return;
  }
  if (remote !== initialBuildId) {
    // Neue Version live → harter Reload
    await hardReload();
  }
}

export function initVersionCheck() {
  if (started) return;
  started = true;

  // Im Editor-Preview / Iframe nicht aktiv — würde dort nur stören.
  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();
  const isPreviewHost =
    window.location.hostname.includes("id-preview--") ||
    window.location.hostname.includes("lovableproject.com") ||
    window.location.hostname === "localhost";
  if (isInIframe || isPreviewHost) return;

  // Initial: aktuelle BuildId vom Build-Stempel übernehmen, dann sofort prüfen
  initialBuildId = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : null;

  // Sofort einmal prüfen
  check();

  // Periodisch alle 30 Sek.
  setInterval(check, CHECK_INTERVAL_MS);

  // Bei jedem Tab-Fokus / Online-Wechsel ebenfalls prüfen
  const onWake = () => {
    if (document.visibilityState === "visible") check();
  };
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  window.addEventListener("online", onWake);
}
