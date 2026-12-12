import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, clearTokens, loadTokens, saveTokens, setSignedOutHandler } from './api';
import { applyLanguage } from '@/i18n';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'MASTER_ADMIN' | 'BRANCH_ADMIN' | 'MANAGER' | 'SALESMAN';
  language?: string;
  branchId: string | null;
  branch?: { id: string; name: string; symbol?: string } | null;
}

interface SessionValue {
  user: User | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    const refreshToken = (await loadTokens()).refreshToken;
    if (refreshToken) api('/auth/logout', { body: { refreshToken } }).catch(() => {});
    await clearTokens();
    setUser(null);
  }, []);

  useEffect(() => {
    setSignedOutHandler(() => setUser(null));
    (async () => {
      try {
        const { accessToken } = await loadTokens();
        if (accessToken) {
          const me = await api<User>('/auth/me');
          applyLanguage(me.language);
          setUser(me);
        }
      } catch {
        // Offline at launch: keep tokens, show sign-in only if they are gone
        const { accessToken } = await loadTokens();
        if (!accessToken) setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const data = await api<{ user: User; accessToken: string; refreshToken: string }>('/auth/login', { body: { email, password } });
    if (data.user.role === 'MASTER_ADMIN') throw new Error('The app is for pharmacy staff. Master admins: use pharmasmart.online');
    await saveTokens(data.accessToken, data.refreshToken);
    applyLanguage(data.user.language);
    setUser(data.user);
  }, []);

  return <SessionContext.Provider value={{ user, isLoading, signIn, signOut }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}

export const isAdmin = (u?: User | null) => u?.role === 'BRANCH_ADMIN';
export const isManager = (u?: User | null) => u?.role === 'BRANCH_ADMIN' || u?.role === 'MANAGER';
