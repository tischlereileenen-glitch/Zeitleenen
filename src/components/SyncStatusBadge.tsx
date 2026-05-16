import { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { onSyncStatus, type SyncStatus } from "@/lib/sync";
import { syncNow } from "@/lib/offlineMutate";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export default function SyncStatusBadge() {
  const [status, setStatus] = useState<SyncStatus>({
    online: true,
    syncing: false,
    pending: 0,
  });

  useEffect(() => {
    return onSyncStatus(setStatus);
  }, []);

  const handleSync = async () => {
    if (!navigator.onLine) {
      toast.error("Keine Verbindung");
      return;
    }
    const r = await syncNow();
    if (r.ok === 0 && r.failed === 0 && r.dropped === 0) toast.info("Alles aktuell");
  };

  const offline = !status.online;
  const hasPending = status.pending > 0;
  const hasError = !!status.lastError;

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleSync}
      className={cn(
        "h-9 gap-1.5 px-2 text-xs font-medium",
        offline && "text-destructive",
        !offline && hasError && "text-destructive",
        !offline && !hasError && hasPending && "text-warning",
        !offline && !hasError && !hasPending && "text-muted-foreground",
      )}
      title={
        offline
          ? "Offline – Änderungen werden gespeichert und später synchronisiert"
          : hasError
            ? `Sync-Fehler – tippen für erneuten Versuch: ${status.lastError}`
          : hasPending
            ? `${status.pending} ausstehende Änderung(en) – tippen für Sync`
            : "Online · alles synchronisiert"
      }
    >
      {status.syncing ? (
        <RefreshCw className="h-4 w-4 animate-spin" />
      ) : offline ? (
        <CloudOff className="h-4 w-4" />
      ) : hasError || hasPending ? (
        <Cloud className="h-4 w-4" />
      ) : (
        <CheckCircle2 className="h-4 w-4 text-success" />
      )}
      <span className="hidden sm:inline">
        {offline ? "Offline" : hasError ? "Fehler" : hasPending ? `${status.pending} offen` : "Synchron"}
      </span>
      {hasPending && <span className="sm:hidden">{status.pending}</span>}
    </Button>
  );
}
