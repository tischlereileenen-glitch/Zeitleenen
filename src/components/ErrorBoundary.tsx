import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  fallback?: ReactNode;
};

type State = {
  hasError: boolean;
  error: Error | null;
};

/**
 * Globaler Error-Boundary.
 * Fängt Render-Fehler in Children, damit nicht der ganze Bildschirm weiß wird.
 * Zeigt eine einfache Meldung mit "Neu laden"-Button an und loggt den Fehler
 * in die Console (für den Browser-Inspektor).
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Sauberes Logging für den Browser-Inspektor
    console.error("[ErrorBoundary] Unbehandelter Fehler:", error);
    console.error("[ErrorBoundary] Component Stack:", info.componentStack);
  }

  handleReload = () => {
    try {
      // Caches & SW vorsichtshalber löschen, dann harter Reload
      if ("caches" in window) {
        caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => regs.forEach((r) => r.unregister()))
          .finally(() => window.location.reload());
        return;
      }
    } catch (e) {
      console.error("[ErrorBoundary] Reload-Cleanup fehlgeschlagen:", e);
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
          background: "#f5ede0",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: "28rem",
            width: "100%",
            background: "#ffffff",
            border: "1px solid #e5d6bd",
            borderRadius: "0.75rem",
            padding: "1.5rem",
            boxShadow: "0 4px 16px rgba(122, 77, 31, 0.08)",
            textAlign: "center",
          }}
        >
          <h1
            style={{
              fontSize: "1.25rem",
              fontWeight: 700,
              color: "#7a4d1f",
              margin: "0 0 0.5rem",
            }}
          >
            Etwas ist schiefgelaufen
          </h1>
          <p
            style={{
              fontSize: "0.9rem",
              color: "#8a6a3a",
              margin: "0 0 1.25rem",
              lineHeight: 1.5,
            }}
          >
            Die App ist auf einen unerwarteten Fehler gestoßen. Bitte lade die
            Seite neu — deine offline gespeicherten Eingaben bleiben erhalten.
          </p>
          {this.state.error?.message && (
            <pre
              style={{
                fontSize: "0.75rem",
                color: "#a06a36",
                background: "#faf3e6",
                padding: "0.5rem 0.75rem",
                borderRadius: "0.375rem",
                margin: "0 0 1.25rem",
                textAlign: "left",
                overflow: "auto",
                maxHeight: "8rem",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {this.state.error.message}
            </pre>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              display: "inline-block",
              padding: "0.625rem 1.25rem",
              background: "#7a4d1f",
              color: "#ffffff",
              border: "none",
              borderRadius: "0.5rem",
              fontSize: "0.95rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Neu laden
          </button>
        </div>
      </div>
    );
  }
}
