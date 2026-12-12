import { useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Building2, BarChart3, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { authApi } from '@/api/auth.api';
import { toast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { Language, setLanguage } from '@/i18n';

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginForm = z.infer<typeof loginSchema>;

const features = [
  { icon: Building2, title: 'Multi-Branch', desc: 'Manage unlimited pharmacy branches from one platform' },
  { icon: BarChart3, title: 'Real-time Analytics', desc: 'Live sales, inventory and financial insights' },
  { icon: ShieldCheck, title: 'Secure & Reliable', desc: 'Role-based access with enterprise-grade security' },
];


export function LoginPage() {
  const { t } = useTranslation();
  const { isAuthenticated, setAuth, isMasterAdmin } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const pickedLang = useRef<Language | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const sendReset = async () => {
    setForgotBusy(true);
    try {
      await authApi.forgotPassword(forgotEmail);
      setForgotSent(true);
    } catch (err) {
      toast({ title: (err as { response?: { data?: { message?: string } } }).response?.data?.message || 'Could not send reset link', variant: 'destructive' });
    } finally {
      setForgotBusy(false);
    }
  };

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  if (isAuthenticated()) {
    return <Navigate to={isMasterAdmin() ? '/master-dashboard' : '/dashboard'} replace />;
  }

  const onSubmit = async (data: LoginForm) => {
    try {
      const res = await authApi.login(data.email, data.password);
      const { user, accessToken, refreshToken } = res.data.data;
      setAuth(user, accessToken, refreshToken);
      // A language picked on this screen wins over the account's saved one, and becomes the saved one
      if (pickedLang.current && pickedLang.current !== user.language) setLanguage(pickedLang.current);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Invalid credentials';
      toast({ title: 'Login failed', description: message, variant: 'destructive' });
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* ── Left Panel ─────────────────────────────────────────────────────── */}
      <div
        className="hidden lg:flex flex-col w-[55%] relative overflow-hidden"
        style={{
          background: 'linear-gradient(135deg, #1a1060 0%, #2d1fa3 35%, #4338ca 65%, #6d54e8 100%)',
        }}
      >
        {/* ── Cartoon: absolutely positioned on right side, behind text ── */}
        <img
          src="/pharmacy-cartoon.png"
          alt=""
          style={{
            position: 'absolute',
            right: '-80px',
            top: '50%',
            transform: 'translateY(-50%)',
            height: '88%',
            width: 'auto',
            objectFit: 'contain',
            zIndex: 1,
            opacity: 0.92,
            filter: 'drop-shadow(-12px 0 40px rgba(30,16,96,0.5))',
            pointerEvents: 'none',
          }}
        />

        {/* ── Left-to-right fade so text stays readable over the image ── */}
        <div style={{
          position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none',
          background: 'linear-gradient(to right, rgba(26,16,96,0.98) 0%, rgba(26,16,96,0.88) 40%, rgba(26,16,96,0.45) 70%, transparent 100%)',
        }} />

        {/* ── Logo ── */}
        <div style={{ position: 'relative', zIndex: 10, display: 'flex', alignItems: 'center', gap: 10, padding: '32px 40px 0' }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: 'rgba(255,255,255,0.15)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg viewBox="0 0 24 24" fill="white" style={{ width: 18, height: 18, opacity: 0.9 }}>
              <path d="M20 6h-2.18c.07-.44.18-.88.18-1.36C18 2.06 15.94 0 13.36 0c-1.4 0-2.72.6-3.64 1.55L8 3.24l-1.72-1.7A4.857 4.857 0 0 0 2.64 0C.06 0-2 2.06-2 4.64c0 .48.11.92.18 1.36H-4v14h24V6z" />
            </svg>
          </div>
          <span style={{ color: '#fff', fontWeight: 700, fontSize: 18, letterSpacing: '-0.3px' }}>PharmaSmart</span>
        </div>

        {/* ── Hero text + features (flex-1, vertically centered) ── */}
        <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '24px 40px' }}>
          <h1 style={{ color: '#fff', fontWeight: 800, fontSize: 36, lineHeight: 1.2, marginBottom: 12 }}>
            Modern Pharmacy<br />
            <span style={{ color: '#a78bfa' }}>Management Cloud</span>
          </h1>
          <p style={{ color: 'rgba(199,191,255,0.85)', fontSize: 14.5, lineHeight: 1.65, maxWidth: 300, marginBottom: 32 }}>
            Complete multi-branch pharmacy solution — from POS and inventory and analytics.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {features.map(({ icon: Icon, title, desc }) => (
              <div key={title} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.13)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Icon style={{ width: 16, height: 16, color: '#c4b5fd' }} />
                </div>
                <div>
                  <p style={{ color: '#fff', fontWeight: 600, fontSize: 13, marginBottom: 2 }}>{title}</p>
                  <p style={{ color: 'rgba(196,181,253,0.8)', fontSize: 12, lineHeight: 1.5 }}>{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Copyright ── */}
        <div style={{ position: 'relative', zIndex: 10, padding: '0 40px 24px' }}>
          <p style={{ color: 'rgba(167,139,250,0.55)', fontSize: 11 }}>
            &copy; {new Date().getFullYear()} PharmaSmart — Trusted by pharmacies worldwide
          </p>
        </div>
      </div>

      {/* ── Right Panel ────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-center px-8 py-10 bg-white dark:bg-background relative overflow-hidden">
        <LanguageSwitcher persist={false} onPick={(l) => { pickedLang.current = l; }} className="absolute top-4 right-4 z-10 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-input text-gray-600 dark:text-muted-foreground" />
        <div className="relative w-full flex flex-col items-center justify-center">

          {/* Logo */}
          <img
            src="/pharmasmart-logo.png"
            alt="PharmaSmart"
            className="w-full max-w-[280px] h-auto object-contain mb-8"
          />

          <div className="w-full max-w-[360px]">
            {/* Heading */}
            <div className="mb-7">
              <h2 className="text-3xl font-bold text-gray-900 dark:text-foreground tracking-tight">{t('login.welcome')}</h2>
              <p className="text-gray-500 dark:text-muted-foreground text-sm mt-1.5">{t('login.subtitle')}</p>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
              {/* Email */}
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-gray-700 dark:text-foreground">{t('login.email')}</label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  {...register('email')}
                  style={{
                    width: '100%', height: 48, padding: '0 16px', borderRadius: 12,
                    border: '1.5px solid #e5e7eb', background: '#fff', fontSize: 14,
                    outline: 'none', transition: 'border-color 0.15s',
                    color: '#111',
                    boxSizing: 'border-box',
                  }}
                  onFocus={(e) => e.currentTarget.style.borderColor = '#6366f1'}
                  onBlur={(e) => e.currentTarget.style.borderColor = '#e5e7eb'}
                  className="dark:bg-background dark:border-input dark:text-foreground dark:placeholder:text-muted-foreground"
                />
                {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email.message}</p>}
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-gray-700 dark:text-foreground">{t('login.password')}</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder={t('login.passwordPh')}
                    {...register('password')}
                    style={{
                      width: '100%', height: 48, padding: '0 44px 0 16px', borderRadius: 12,
                      border: '1.5px solid #e5e7eb', background: '#fff', fontSize: 14,
                      outline: 'none', transition: 'border-color 0.15s',
                      color: '#111',
                      boxSizing: 'border-box',
                    }}
                    onFocus={(e) => e.currentTarget.style.borderColor = '#6366f1'}
                    onBlur={(e) => e.currentTarget.style.borderColor = '#e5e7eb'}
                    className="dark:bg-background dark:border-input dark:text-foreground dark:placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:text-muted-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4.5 w-4.5" style={{ width: 18, height: 18 }} /> : <Eye style={{ width: 18, height: 18 }} />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-red-500 mt-1">{errors.password.message}</p>}
                <div className="text-right">
                  <button type="button" onClick={() => { setForgotOpen(true); setForgotSent(false); }} className="text-xs font-medium text-indigo-600 hover:underline">
                    {t('login.forgot')}
                  </button>
                </div>
              </div>

              {/* Submit button */}
              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  width: '100%', height: 50, borderRadius: 12, border: 'none', cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  background: isSubmitting ? '#a5b4fc' : 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                  color: '#fff', fontSize: 15, fontWeight: 700, letterSpacing: '0.01em',
                  transition: 'opacity 0.15s, transform 0.1s',
                  boxShadow: '0 4px 16px rgba(99,102,241,0.35)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}
                onMouseEnter={(e) => { if (!isSubmitting) e.currentTarget.style.opacity = '0.92'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
              >
                {isSubmitting ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <svg style={{ animation: 'spin 0.8s linear infinite', width: 18, height: 18 }} viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
                      <path d="M12 2a10 10 0 0 1 10 10" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                    Signing in...
                  </span>
                ) : t('login.signIn')}
              </button>
            </form>

          </div>
        </div>{/* end z-index wrapper */}
      </div>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      {forgotOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setForgotOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-card p-6 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 dark:text-foreground">Reset your password</h3>
            {forgotSent ? (
              <p className="text-sm text-gray-600 dark:text-muted-foreground">
                If <b>{forgotEmail}</b> is registered, a reset link is on its way. It works for 30 minutes.
                No email? Ask your branch admin to reset your password from the Employees page.
              </p>
            ) : (
              <>
                <p className="text-sm text-gray-600 dark:text-muted-foreground">Enter your account email and we'll send you a link to set a new password.</p>
                <input type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@example.com" autoFocus
                  className="w-full h-11 px-4 rounded-xl border border-gray-200 dark:border-input bg-white dark:bg-background text-sm" />
              </>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForgotOpen(false)} className="h-10 px-4 rounded-xl border border-gray-200 dark:border-input text-sm font-medium">Close</button>
              {!forgotSent && (
                <button type="button" disabled={forgotBusy || !/^\S+@\S+\.\S+$/.test(forgotEmail)} onClick={sendReset}
                  className="h-10 px-4 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">
                  {forgotBusy ? 'Sending…' : 'Send reset link'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
