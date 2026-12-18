import React, { useState } from 'react';
import { 
  Mail, 
  Lock, 
  User as UserIcon, 
  ShieldCheck, 
  ArrowRight,
  Loader2
} from 'lucide-react';
import { useAuth } from '../authContext';
import { User } from '../types';
import cortexLogo from '../assets/cortex-logo-clean.png';

interface AuthPageProps {
  onSuccess?: (pendingReportIds?: string[], role?: User['role']) => void;
  onAdminPanel?: () => void;
  adminAccessRequired?: boolean;
  authRequiredNotice?: string;
  initialMode?: 'login' | 'signup';
}

export const AuthPage: React.FC<AuthPageProps> = ({ 
  onSuccess, 
  onAdminPanel,
  adminAccessRequired = false,
  authRequiredNotice,
  initialMode = 'login',
}) => {
  const [isLogin, setIsLogin] = useState(initialMode === 'login');
  const [loginMode, setLoginMode] = useState<'user' | 'admin'>(adminAccessRequired ? 'admin' : 'user');
  const [email, setEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { login, signup } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!password || (isLogin && loginMode === 'admin' ? !adminName.trim() : !email)) {
      setError(loginMode === 'admin'
        ? 'Enter your administrator name and password.'
        : 'Please fill in all required fields.');
      return;
    }

    if (!isLogin) {
      if (!name.trim()) {
        setError('Please provide your full name.');
        return;
      }
      if (password.length < 6 || password.length > 128) {
        setError('Use a password between 6 and 128 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isLogin) {
        const result = loginMode === 'admin'
          ? await login({ loginMode: 'admin', adminName: adminName.trim(), password })
          : await login({ loginMode: 'user', email, password });
        if (!result.user) throw new Error('The authentication service did not return an account.');
        onSuccess?.(result.pendingReportIds, result.user.role);
      } else {
        const result = await signup({ name: name.trim(), email, password, confirmPassword });
        if (result.pendingReportIds.length > 0) {
          if (!result.user) throw new Error('The authentication service did not return an account.');
          onSuccess?.(result.pendingReportIds, result.user.role);
        } else {
          setIsLogin(true);
          setPassword('');
          setConfirmPassword('');
          setNotice('Your account has been created. Sign in to continue.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please verify your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 relative overflow-hidden transition-all">
        
        {/* Background glow effects */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-cyan-500/10 dark:bg-cyan-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-blue-500/10 dark:bg-blue-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10">
          {/* Header Branding */}
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center p-2 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 mb-3 shadow-inner">
              <img src={cortexLogo} alt="Cortex Vision" className="h-8 w-auto object-contain" />
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              {isLogin ? 'Welcome Back' : 'Create Clinical Account'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Cortex Vision Neuro-Imaging AI Platform
            </p>
          </div>

          {authRequiredNotice && (
            <div className="mb-4 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-start space-x-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authRequiredNotice}</span>
            </div>
          )}

          {notice && (
            <div className="mb-4 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs">
              {notice}
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isLogin && !adminAccessRequired && (
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
                {(['user', 'admin'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setLoginMode(mode);
                      setError('');
                      setNotice('');
                      setPassword('');
                    }}
                    aria-pressed={loginMode === mode}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      loginMode === mode
                        ? 'bg-white text-cyan-700 shadow-sm dark:bg-slate-800 dark:text-cyan-300'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode === 'admin' ? 'Admin Login' : 'User Login'}
                  </button>
                ))}
              </div>
            )}

            {!isLogin && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 uppercase tracking-wider font-mono">
                  Full Name
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <UserIcon className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Dr. Alex Vance"
                    autoComplete="name"
                    required
                    className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 uppercase tracking-wider font-mono">
                {isLogin && loginMode === 'admin' ? 'Administrator Name' : 'Email Address'}
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  {isLogin && loginMode === 'admin'
                    ? <UserIcon className="w-4 h-4" />
                    : <Mail className="w-4 h-4" />}
                </span>
                <input
                  type={isLogin && loginMode === 'admin' ? 'text' : 'email'}
                  value={isLogin && loginMode === 'admin' ? adminName : email}
                  onChange={(e) => (
                    isLogin && loginMode === 'admin'
                      ? setAdminName(e.target.value)
                      : setEmail(e.target.value)
                  )}
                  placeholder={isLogin && loginMode === 'admin' ? 'Administrator name' : 'name@hospital.org'}
                  autoComplete={isLogin && loginMode === 'admin' ? 'username' : 'email'}
                  required
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 uppercase tracking-wider font-mono">
                Password
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isLogin ? 'Enter your password' : 'At least 6 characters'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  required
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>
            </div>

            {!isLogin && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 uppercase tracking-wider font-mono">
                  Confirm Password
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    autoComplete="new-password"
                    required
                    className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 transition-colors"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-400 dark:hover:bg-cyan-300 text-white dark:text-slate-950 text-xs sm:text-sm font-bold shadow-lg shadow-cyan-500/20 transition-all cursor-pointer flex items-center justify-center space-x-2 mt-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              <span>{submitting ? 'Please wait...' : isLogin ? 'Sign In' : 'Create Account'}</span>
            </button>
          </form>

          {!adminAccessRequired && loginMode === 'user' && (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => {
                  setIsLogin(!isLogin);
                  setError('');
                  setNotice('');
                }}
                className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline font-medium cursor-pointer"
              >
                {isLogin ? "Don't have an account? Sign up" : 'Already have an account? Sign in'}
              </button>
            </div>
          )}

          {isLogin && (
            <button
              type="button"
              onClick={onAdminPanel}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:border-cyan-500 hover:text-cyan-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-cyan-300"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Admin Panel</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthPage;