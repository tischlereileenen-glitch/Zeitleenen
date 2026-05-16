import { ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { ShieldAlert } from "lucide-react";

export default function AdminGuard({ children }: { children: ReactNode }) {
  const { current } = useAuth();
  if (current?.is_admin === true) return <>{children}</>;
  return (
    <Card className="shadow-soft">
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <ShieldAlert className="h-10 w-10 text-muted-foreground" />
        <div className="text-lg font-semibold">Nur für Admins</div>
        <div className="max-w-md text-sm text-muted-foreground">
          Diesen Bereich dürfen nur Administratoren bearbeiten. Bitte wende dich an
          einen Admin, wenn du hier Änderungen brauchst.
        </div>
      </CardContent>
    </Card>
  );
}
