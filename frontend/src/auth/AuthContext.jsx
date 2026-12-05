import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiFetch, getStoredToken, setStoredToken } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    apiFetch("/auth/me")
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        if (active) {
          setStoredToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setStoredToken(null);
      setUser(null);
      setLoading(false);
    };

    window.addEventListener("sp:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("sp:unauthorized", handleUnauthorized);
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await apiFetch("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (perm) => {
      if (!user || !Array.isArray(user.permissions) || typeof perm !== "string" || !perm) {
        return false;
      }
      if (user.permissions.includes("*")) return true;
      return user.permissions.includes(perm);
    },
    [user]
  );

  const hasAnyPermission = useCallback(
    (perms) => {
      if (!user || !Array.isArray(user.permissions) || !Array.isArray(perms)) return false;
      const validPerms = perms.filter((perm) => typeof perm === "string" && perm.length > 0);
      if (validPerms.length === 0) return false;
      if (user.permissions.includes("*")) return true;
      return validPerms.some((perm) => user.permissions.includes(perm));
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      logout,
      hasPermission,
      hasAnyPermission,
      isAuthenticated: Boolean(user),
    }),
    [user, loading, login, logout, hasPermission, hasAnyPermission]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
