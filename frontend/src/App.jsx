import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { ProtectedRoute, RoleGuard } from "./auth/RoleGuard";
import { AppShell } from "./components/AppShell";
import { ToastProvider } from "./components/ToastProvider";
import { LoginPage } from "./pages/LoginPage";
import { SettingsPage } from "./pages/SettingsPage";

function PlaceholderPage({ title, description }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-2xs">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">{description}</p>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/shipments" replace />} />
        <Route
          path="/shipments"
          element={
            <PlaceholderPage
              title="Shipments"
              description="Shipment queue and dispatch management workspace."
            />
          }
        />
        <Route
          path="/shipments/new"
          element={
            <RoleGuard roles={["admin", "operator"]} fallback={<Navigate to="/shipments" replace />}>
              <PlaceholderPage
                title="Create Shipment"
                description="Multi-step shipment builder and carrier quote selector."
              />
            </RoleGuard>
          }
        />
        <Route
          path="/shipments/:id/edit"
          element={
            <RoleGuard roles={["admin", "operator"]} fallback={<Navigate to="/shipments" replace />}>
              <PlaceholderPage
                title="Edit Shipment"
                description="Update draft shipment details before label generation."
              />
            </RoleGuard>
          }
        />
        <Route
          path="/shipments/:id"
          element={
            <PlaceholderPage
              title="Shipment Detail"
              description="Label preview, tracking timeline, and lifecycle actions."
            />
          }
        />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/shipments" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
