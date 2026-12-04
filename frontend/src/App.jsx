import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { ProtectedRoute, RoleGuard } from "./auth/RoleGuard";
import { AppShell } from "./components/AppShell";
import { ToastProvider } from "./components/ToastProvider";
import { LoginPage } from "./pages/LoginPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShipmentCreatePage } from "./pages/ShipmentCreatePage";
import { ShipmentDetailPage } from "./pages/ShipmentDetailPage";
import { ShipmentListPage } from "./pages/ShipmentListPage";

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
        <Route path="/shipments" element={<ShipmentListPage />} />
        <Route
          path="/shipments/new"
          element={
            <RoleGuard roles={["admin", "operator"]} fallback={<Navigate to="/shipments" replace />}>
              <ShipmentCreatePage />
            </RoleGuard>
          }
        />
        <Route
          path="/shipments/:id/edit"
          element={
            <RoleGuard roles={["admin", "operator"]} fallback={<Navigate to="/shipments" replace />}>
              <ShipmentCreatePage />
            </RoleGuard>
          }
        />
        <Route path="/shipments/:id" element={<ShipmentDetailPage />} />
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
