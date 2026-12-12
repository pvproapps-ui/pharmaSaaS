import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '@/api/auth.api';
import { toast } from '@/hooks/use-toast';

/** Public page opened from the emailed reset link */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await authApi.resetPassword(token, password);
      toast({ title: 'Password updated — please sign in', variant: 'success' });
      navigate('/login');
    } catch (err) {
      toast({ title: (err as { response?: { data?: { message?: string } } }).response?.data?.message || 'Could not reset password', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50 dark:bg-background p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white dark:bg-card rounded-2xl shadow-lg p-6 space-y-4">
        <img src="/pharmasmart-logo.png" alt="PharmaSmart" className="w-40 mx-auto" />
        <h1 className="text-xl font-bold text-center">Set a new password</h1>
        {!token ? (
          <p className="text-sm text-center text-red-600">This link is incomplete. Request a new one from the sign-in page.</p>
        ) : (
          <>
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password (min 8 characters)"
              className="w-full h-11 px-4 rounded-xl border border-input bg-background text-sm" />
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm new password"
              className="w-full h-11 px-4 rounded-xl border border-input bg-background text-sm" />
            {mismatch && <p className="text-xs text-red-600">Passwords do not match</p>}
            <button type="submit" disabled={busy || password.length < 8 || password !== confirm}
              className="w-full h-11 rounded-xl bg-indigo-600 text-white font-semibold disabled:opacity-50">
              {busy ? 'Saving…' : 'Update password'}
            </button>
          </>
        )}
        <p className="text-center text-sm"><Link to="/login" className="text-indigo-600 hover:underline">Back to sign in</Link></p>
      </form>
    </div>
  );
}
