import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";

function hasAccess({ user, hasPermission, hasAnyPermission, roles, permission, anyPermission }) {
  if (!user) return false;
  if (roles !== undefined && roles !== null && (!Array.isArray(roles) || !roles.includes(user.role))) {
    return false;
  }
  if (permission !== undefined && permission !== null) {
    const allowed = Array.isArray(permission)
      ? permission.length > 0 && permission.every((perm) => hasPermission(perm))
      : hasPermission(permission);
    if (!allowed) return false;
  }
  if (anyPermission !== undefined && anyPermission !== null && !hasAnyPermission(anyPermission)) {
    return false;
  }
  return true;
}

export function RequireAuth({ permission, anyPermission, roles, children, fallback = null }) {
  const { user, isAuthenticated, loading, hasPermission, hasAnyPermission } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600"
      >
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-xs">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <span className="text-sm font-medium">Loading session...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!hasAccess({ user, hasPermission, hasAnyPermission, roles, permission, anyPermission })) {
    return fallback;
  }

  return children ?? <Outlet />;
}

export function ProtectedRoute({ children }) {
  return <RequireAuth>{children}</RequireAuth>;
}

export function RoleGuard({ permission, anyPermission, roles, children, fallback = null }) {
  const { user, hasPermission, hasAnyPermission } = useAuth();

  if (!hasAccess({ user, hasPermission, hasAnyPermission, roles, permission, anyPermission })) {
    return fallback;
  }

  return children ?? <Outlet />;
}
