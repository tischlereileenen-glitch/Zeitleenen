import { Loader2 } from "lucide-react";

/**
 * Einheitlicher Lade-Fallback für Suspense-Boundaries.
 * Zeigt einen dezenten Spinner statt eines weißen Bildschirms.
 */
export default function RouteFallback({ label = "Wird geladen…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[40vh] w-full flex-col items-center justify-center gap-3 py-10 text-muted-foreground"
    >
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <span className="text-sm">{label}</span>
    </div>
  );
}
