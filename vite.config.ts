import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

// Eindeutiger Build-Stempel für Cache-Busting & Versions-Vergleich.
// Wird in JS als __BUILD_ID__ injiziert UND als Query-String an die index.html
// gehängt, damit Browser/Proxies eine neue Version sicher als "neu" erkennen.
const BUILD_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),
    VitePWA({
      registerType: "autoUpdate",
      // SW nur in Production aktiv (nicht im Lovable-Editor-Preview)
      devOptions: { enabled: false },
      includeAssets: ["favicon.ico", "apple-touch-icon.png"],
      manifest: {
        name: "Tischlerei Leenen – Zeiterfassung",
        short_name: "Leenen Zeit",
        description:
          "Mobile Zeiterfassung für die Tischlerei Leenen: Projekte, Tätigkeiten, Überstunden und Auswertung.",
        theme_color: "#7a4d1f",
        background_color: "#f5ede0",
        display: "standalone",
        orientation: "portrait",
        scope: "/",
        start_url: "/",
        lang: "de",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/~oauth/, /^\/api/],
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // Neue SW-Version sofort übernehmen — wichtig für Firefox/Samsung-Browser,
        // die sonst alte gecachte Routen zeigen können.
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
        // index.html NIEMALS aus dem SW-Cache servieren ohne Netzwerk-Check.
        // NetworkFirst mit kurzem Timeout sorgt dafür, dass beim nächsten Aufruf
        // immer geprüft wird, ob eine neuere Version online ist.
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "html-cache",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname === "/" || url.pathname.endsWith("/index.html"),
            handler: "NetworkFirst",
            options: {
              cacheName: "html-cache",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname === "/version.json",
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "assets-cache",
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
    // Schreibt eine version.json mit dem Build-Stempel ins dist/-Verzeichnis.
    // Wird vom Client alle 30s gepollt → bei Änderung sofort harter Reload.
    {
      name: "leenen-version-json",
      apply: "build",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify({ buildId: BUILD_ID, builtAt: new Date().toISOString() }),
        });
      },
    } as Plugin,
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
