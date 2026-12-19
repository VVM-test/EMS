import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import { ENV } from '../config/env';
import { useAuth } from '../contexts/AuthContext';
import { GasApiError } from '../services/gasClient';
import { Banner } from './ui/Feedback';

export const LoginView: React.FC = () => {
  const { studentLogin, adminLogin, authNotice, clearAuthNotice, backend, refreshBackendStatus } =
    useAuth();
  const [mode, setMode] = useState<'student' | 'admin'>('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError(
        mode === 'student'
          ? 'Enter both your roll number and password.'
          : 'Enter both your administrator username and password.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'student') {
        await studentLogin(identifier, password);
      } else {
        await adminLogin(identifier, password);
      }
    } catch (err) {
      if (err instanceof GasApiError) {
        if (err.code === 'NOT_CONFIGURED') {
          setError(
            `${err.message} Run setupInfrastructure(), initializeSystem(), and installTriggers() in the Google Apps Script editor before signing in.`,
          );
        } else {
          setError(err.message);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryPing = async () => {
    setChecking(true);
    await refreshBackendStatus();
    setChecking(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <span className="font-display text-base font-bold tracking-tight text-[#0c192c] whitespace-nowrap shrink-0">
            {ENV.APP_NAME}
          </span>
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 sm:flex">
            <button
              type="button"
              onClick={() => {
                setMode('student');
                setError(null);
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'student' ? 'text-[#1e3a5f] underline underline-offset-8 decoration-2' : 'hover:text-slate-900'
              }`}
            >
              Student Portal
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setError(null);
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'admin' ? 'text-[#1e3a5f] underline underline-offset-8 decoration-2' : 'hover:text-slate-900'
              }`}
            >
              Admin Console
            </button>
          </nav>
          <button
            type="button"
            onClick={handleRetryPing}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            Check Service
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 lg:py-16">
        <div className="grid w-full items-stretch gap-10 lg:grid-cols-12">
          {/* Left institutional column */}
          <div className="flex flex-col justify-between lg:col-span-7 lg:pr-8">
            <div>
              <p className="text-sm font-medium text-slate-500">
                {ENV.INSTITUTION_NAME} · {ENV.SUBTITLE}
              </p>
              <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-slate-900 text-balance sm:text-5xl">
                Server-verified English assessments in one unified portal.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
                Students sign in to take scheduled examinations with server-controlled timing and
                instant score receipts. Administrators author, validate, schedule, and publish
                paired question sets directly from one workspace.
              </p>

              <div className="mt-10 grid grid-cols-1 gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Server-timed attempts</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Eligibility, start windows, and deadlines are enforced strictly on the backend.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Hash-checked papers</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Published question and answer files are checked against SHA-256 hashes before load.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Role-based control</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Separate Student, Admin, and Super Admin permissions verified on every request.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-10 space-y-3">
              {backend.checked && backend.reachable && backend.configured === false && (
                <Banner tone="warning" title="Backend initialization required">
                  The Google Apps Script endpoint is live and responding (
                  <span className="font-mono text-xs">{backend.latencyMs} ms</span>), but{' '}
                  <span className="font-mono text-xs">ROOT_FOLDER_ID</span> and{' '}
                  <span className="font-mono text-xs">PEPPER</span> have not been initialized yet.
                  In the Apps Script editor, run{' '}
                  <span className="font-mono text-xs">setupInfrastructure()</span>, configure{' '}
                  <span className="font-mono text-xs">INIT_*</span> properties and run{' '}
                  <span className="font-mono text-xs">initializeSystem()</span>, then run{' '}
                  <span className="font-mono text-xs">installTriggers()</span>.
                </Banner>
              )}

              {backend.checked && !backend.reachable && (
                <Banner tone="error" title="Backend service unreachable">
                  {backend.error}
                </Banner>
              )}

              {backend.checked && backend.reachable && backend.configured !== false && (
                <p className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  Connected to backend service · {backend.timezone || ENV.TIMEZONE} · {backend.latencyMs} ms
                </p>
              )}
            </div>
          </div>

          {/* Right sign-in card */}
          <div className="flex flex-col justify-center lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div
                role="tablist"
                aria-label="Portal type"
                className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'student'}
                  onClick={() => {
                    setMode('student');
                    setIdentifier('');
                    setPassword('');
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    mode === 'student'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Student Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'admin'}
                  onClick={() => {
                    setMode('admin');
                    setIdentifier('');
                    setPassword('');
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    mode === 'admin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Admin Sign In
                </button>
              </div>

              <div className="mt-6">
                <h2 className="text-xl font-semibold text-slate-900">
                  {mode === 'student' ? 'Student login' : 'Administrator login'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {mode === 'student'
                    ? 'Use your assigned roll number and password.'
                    : 'Use your Admin or Super Admin credentials.'}
                </p>
              </div>

              <div className="mt-5 space-y-3">
                {authNotice && (
                  <Banner tone="info" onDismiss={clearAuthNotice}>
                    {authNotice}
                  </Banner>
                )}
                {error && <Banner tone="error">{error}</Banner>}
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-sm font-medium text-slate-700"
                  >
                    {mode === 'student' ? 'Roll Number' : 'Username'}
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete={mode === 'student' ? 'username' : 'username'}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={mode === 'student' ? 'e.g. 10B01' : 'e.g. superadmin'}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/15 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/15 focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#142842] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting
                    ? 'Signing in…'
                    : mode === 'student'
                      ? 'Continue to Examinations'
                      : 'Open Admin Console'}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <p className="mt-5 text-xs leading-relaxed text-slate-500">
                Credentials are verified server-side. Repeated failed sign-in attempts temporarily
                lock access for 10 minutes.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {ENV.INSTITUTION_NAME} · {ENV.APP_NAME}
          </span>
          <span>Compatible with desktop, tablet, and mobile browsers</span>
        </div>
      </footer>
    </div>
  );
};
