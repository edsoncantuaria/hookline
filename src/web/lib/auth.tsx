import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";

export interface User {
  id: number;
  name: string;
  email: string;
  createdAt: string;
}
export interface Organization {
  id: number;
  name: string;
  slug: string;
}
export interface Membership {
  role: string;
}

interface AuthState {
  user: User | null;
  organization: Organization | null;
  membership: Membership | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: User | null; organization: Organization | null; membership: Membership | null }>(
        "/api/auth/me",
      );
      setUser(data.user);
      setOrganization(data.organization);
      setMembership(data.membership);
    } catch {
      setUser(null);
      setOrganization(null);
      setMembership(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
    } catch {
      /* ignore */
    }
    setUser(null);
    setOrganization(null);
    setMembership(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, organization, membership, loading, refresh, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth");
  return ctx;
}
