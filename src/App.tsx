import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import AppLayout from "@/components/AppLayout";
import ProtectedRoute from "@/components/ProtectedRoute";
import ConfirmProvider from "@/components/ConfirmProvider";
import ErrorBoundary from "@/components/ErrorBoundary";
import RouteFallback from "@/components/RouteFallback";
// Login wird NICHT lazy geladen — es ist die erste Seite, die jeder unangemeldete
// Nutzer sieht. Ein eigener Chunk würde nur einen zusätzlichen Netzwerk-Roundtrip
// nach dem Hauptbundle erzwingen und den Speed Index verschlechtern.
import Login from "./pages/Login";

// Aus dem Initial-Bundle ausgelagert — werden erst nach dem ersten Paint benötigt.
// Spart ~25–30 KB ungenutztes JS beim ersten Render (Lighthouse-Audit).
const Toaster = lazy(() =>
  import("@/components/ui/toaster").then((m) => ({ default: m.Toaster })),
);
const UpdatePrompt = lazy(() => import("@/components/UpdatePrompt"));

// Code-split route components to reduce initial JS bundle size.
// Each page becomes its own chunk and loads only when its route is visited.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Monat = lazy(() => import("./pages/Monat"));
const Kalender = lazy(() => import("./pages/Kalender"));
const Urlaub = lazy(() => import("./pages/Urlaub"));
const Auswertung = lazy(() => import("./pages/Auswertung"));
const Stammdaten = lazy(() => import("./pages/Stammdaten"));
const Jahrestabelle = lazy(() => import("./pages/Jahrestabelle"));
const Ueberstunden = lazy(() => import("./pages/Ueberstunden"));
const Holzlisten = lazy(() => import("./pages/Holzlisten"));
const Datentransfer = lazy(() => import("./pages/Datentransfer"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Suspense fallback={null}>
          <Toaster />
        </Suspense>
        <Sonner />
        <Suspense fallback={null}>
          <UpdatePrompt />
        </Suspense>
        <BrowserRouter>
          <AuthProvider>
            <ConfirmProvider>
              <ErrorBoundary>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                      <Route path="/" element={<Dashboard />} />
                      <Route path="/kalender" element={<Kalender />} />
                      <Route path="/jahrestabelle" element={<Jahrestabelle />} />
                      <Route path="/monat" element={<Monat />} />
                      <Route path="/urlaub" element={<Urlaub />} />
                      <Route path="/ueberstunden" element={<Ueberstunden />} />
                      <Route path="/auswertung" element={<Auswertung />} />
                      <Route path="/holzlisten" element={<Holzlisten />} />
                      <Route path="/stammdaten" element={<Stammdaten />} />
                      <Route path="/datentransfer" element={<Datentransfer />} />
                    </Route>
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </ConfirmProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
