import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User } from '@/types';
import { queryClient } from '@/main';
import { adoptUserLanguage } from '@/i18n';

interface AuthStore {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setAccessToken: (token: string) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  updateUser: (user: User) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
  isMasterAdmin: () => boolean;
  isBranchAdmin: () => boolean;
  canManage: () => boolean;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,

      setAuth: (user, accessToken, refreshToken) => {
        queryClient.clear(); // clear previous branch's cached data
        adoptUserLanguage(user.language);
        set({ user, accessToken, refreshToken });
      },
      setAccessToken: (token) => set({ accessToken: token }),
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      updateUser: (user) => { adoptUserLanguage(user.language); set({ user }); }, // update user without clearing cache
      logout: () => {
        queryClient.clear(); // clear all cached data on logout
        set({ user: null, accessToken: null, refreshToken: null });
      },

      isAuthenticated: () => !!get().accessToken && !!get().user,
      isMasterAdmin: () => get().user?.role === 'MASTER_ADMIN',
      isBranchAdmin: () => get().user?.role === 'BRANCH_ADMIN',
      canManage: () => ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'].includes(get().user?.role || ''),
    }),
    {
      name: 'pharma-auth',
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
      }),
    },
  ),
);
