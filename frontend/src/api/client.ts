import axios from 'axios';
import { useAuthStore } from '@/store/auth.store';

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

// Attach access token
api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Let the browser set Content-Type for FormData (includes the required boundary)
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

// Auto-refresh on 401
// The server rotates refresh tokens, so concurrent 401s must share one refresh
// call and the new refresh token must be stored, or the next refresh fails.
let refreshing: Promise<string> | null = null;

const refreshAccessToken = () => {
  if (!refreshing) {
    const refreshToken = useAuthStore.getState().refreshToken;
    refreshing = axios.post('/api/auth/refresh', { refreshToken })
      .then(({ data }) => {
        useAuthStore.getState().setTokens(data.data.accessToken, data.data.refreshToken);
        return data.data.accessToken as string;
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
};

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const isAuthCall = /\/auth\/(login|refresh|forgot-password|reset-password)/.test(original?.url || '');
    if (error.response?.status === 401 && !original._retry && !isAuthCall) {
      original._retry = true;
      try {
        const token = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      } catch {
        useAuthStore.getState().logout();
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  },
);

export default api;
