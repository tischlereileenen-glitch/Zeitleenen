import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";

export default function AdminRoute({ children }: { children: ReactNode }) {
  const { current, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-warm">
        <div className="text-muted-foreground">Lädt…</div>
      </div>
    );
  }

  if (!current) return <Navigate to="/login" replace />;
  if (current.is_admin !== true) return <Navigate to="/" replace />;

  return <>{children}</>;
}