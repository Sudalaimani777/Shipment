import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAuth } from "./auth/RoleGuard";
import { AppShell } from "./components/AppShell";
import { ToastProvider } from "./components/ToastProvider";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShipmentCreatePage } from "./pages/ShipmentCreatePage";
import { ShipmentDetailPage } from "./pages/ShipmentDetailPage";
import { ShipmentListPage } from "./pages/ShipmentListPage";
import { TrackingPage } from "./pages/TrackingPage";

function ShipmentEditRoute() {
  const { id } = useParams();
  return <ShipmentCreatePage key={id || "edit"} />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/shipments" element={<ShipmentListPage />} />
        <Route path="/tracking" element={<TrackingPage />} />
        <Route
          path="/shipments/new"
          element={
            <RequireAuth permission="shipments:write" fallback={<Navigate to="/shipments" replace />}>
              <ShipmentCreatePage key="create" />
            </RequireAuth>
          }
        />
        <Route
          path="/shipments/:id/edit"
          element={
            <RequireAuth permission="shipments:write" fallback={<Navigate to="/shipments" replace />}>
              <ShipmentEditRoute />
            </RequireAuth>
          }
        />
        <Route path="/shipments/:id" element={<ShipmentDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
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
