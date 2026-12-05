import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { RoleGuard } from "../auth/RoleGuard";

const ROLE_STYLES = {
  ADMIN: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  MANAGER: "bg-violet-50 text-violet-700 ring-violet-200",
  DISPATCHER: "bg-sky-50 text-sky-700 ring-sky-200",
  DRIVER: "bg-amber-50 text-amber-800 ring-amber-200",
  VIEWER: "bg-slate-100 text-slate-700 ring-slate-200",
};

function navLinkClass({ isActive }) {
  return `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive
      ? "bg-slate-900 text-white"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;
}

export function AppShell({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-slate-900"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white shadow-xs">
                SP
              </span>
              <span>Shipment Portal</span>
            </Link>

            <nav aria-label="Main navigation" className="flex items-center gap-1.5">
              <NavLink to="/" end className={navLinkClass}>
                Dashboard
              </NavLink>
              <NavLink to="/shipments" end className={navLinkClass}>
                Shipments
              </NavLink>
              <NavLink to="/tracking" className={navLinkClass}>
                Tracking
              </NavLink>
              <RoleGuard permission="shipments:write">
                <NavLink
                  to="/shipments/new"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-indigo-700 text-white"
                        : "bg-indigo-600 text-white hover:bg-indigo-700"
                    }`
                  }
                >
                  + New Shipment
                </NavLink>
              </RoleGuard>
              <NavLink to="/settings" className={navLinkClass}>
                Settings
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                <div className="text-right leading-tight">
                  <div className="text-xs font-semibold text-slate-900">{user.full_name}</div>
                  <div className="text-[11px] text-slate-500">{user.email}</div>
                </div>
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${
                    ROLE_STYLES[user.role] || ROLE_STYLES.VIEWER
                  }`}
                >
                  {user.role}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {children ?? <Outlet />}
      </main>
    </div>
  );
}

export default AppShell;
