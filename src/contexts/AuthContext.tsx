import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  gasCall,
  gasPing,
  GasApiError,
  setAuthExpiredHandler,
} from '../services/gasClient';
import { clearSession, loadSession, saveSession } from '../services/sessionStorage';
import type {
  AdminUser,
  LoginResult,
  PingResponse,
  SessionCheckResult,
  SessionState,
  StudentUser,
} from '../types/api';

interface BackendStatus {
  checked: boolean;
  reachable: boolean;
  configured: boolean | null;
  version: string | null;
  timezone: string | null;
  latencyMs: number | null;
  error: string | null;
}

interface AuthContextValue {
  session: SessionState | null;
  authNotice: string | null;
  clearAuthNotice: () => void;
  backend: BackendStatus;
  refreshBackendStatus: () => Promise<void>;
  studentLogin: (rollNumber: string, password: string) => Promise<void>;
  adminLogin: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  isStudent: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<SessionState | null>(() => loadSession());
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [backend, setBackend] = useState<BackendStatus>({
    checked: false,
    reachable: false,
    configured: null,
    version: null,
    timezone: null,
    latencyMs: null,
    error: null,
  });

  const refreshBackendStatus = useCallback(async () => {
    try {
      const res = await gasPing();
      setBackend({
        checked: true,
        reachable: true,
        configured: typeof res.data.configured === 'boolean' ? res.data.configured : true,
        version: res.data.version,
        timezone: res.data.timezone,
        latencyMs: res.latencyMs,
        error: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach backend.';
      setBackend({
        checked: true,
        reachable: false,
        configured: null,
        version: null,
        timezone: null,
        latencyMs: null,
        error: msg,
      });
    }
  }, []);

  useEffect(() => {
    void refreshBackendStatus();
  }, [refreshBackendStatus]);

  useEffect(() => {
    setAuthExpiredHandler((err: GasApiError) => {
      clearSession();
      setSession(null);
      setAuthNotice(err.message || 'Your session expired. Please sign in again.');
    });
    return () => setAuthExpiredHandler(null);
  }, []);

  // Re-verify persisted session against the server on boot
  useEffect(() => {
    const initial = loadSession();
    if (!initial) return;
    let cancelled = false;
    gasCall<SessionCheckResult>('auth/session', {}, { token: initial.token, skipAuthHandler: true })
      .then((res) => {
        if (cancelled) return;
        setSession((prev) => {
          if (!prev) return null;
          const updated: SessionState = {
            ...prev,
            role: res.data.role,
            type: res.data.type,
          };
          saveSession(updated);
          return updated;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof GasApiError && err.isAuthError) {
          clearSession();
          setSession(null);
          setAuthNotice('Your previous session expired. Please sign in again.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const studentLogin = useCallback(async (rollNumber: string, password: string) => {
    setAuthNotice(null);
    const res = await gasCall<LoginResult<StudentUser>>(
      'auth/student/login',
      { rollNumber: rollNumber.trim(), password },
      { skipAuthHandler: true },
    );
    const next: SessionState = {
      token: res.data.token,
      expiresAt: res.data.expiresAt,
      type: 'student',
      role: 'STUDENT',
      user: res.data.user,
    };
    saveSession(next);
    setSession(next);
  }, []);

  const adminLogin = useCallback(async (username: string, password: string) => {
    setAuthNotice(null);
    const res = await gasCall<LoginResult<AdminUser>>(
      'auth/admin/login',
      { username: username.trim().toLowerCase(), password },
      { skipAuthHandler: true },
    );
    const next: SessionState = {
      token: res.data.token,
      expiresAt: res.data.expiresAt,
      type: 'admin',
      role: res.data.user.role,
      user: res.data.user,
    };
    saveSession(next);
    setSession(next);
  }, []);

  const logout = useCallback(async () => {
    const current = session;
    clearSession();
    setSession(null);
    setAuthNotice(null);
    if (!current) return;
    const action = current.type === 'admin' ? 'auth/admin/logout' : 'auth/student/logout';
    try {
      await gasCall(action, {}, { token: current.token, skipAuthHandler: true });
    } catch {
      // Token may already be expired; local logout already completed.
    }
  }, [session]);

  const value: AuthContextValue = {
    session,
    authNotice,
    clearAuthNotice: () => setAuthNotice(null),
    backend,
    refreshBackendStatus,
    studentLogin,
    adminLogin,
    logout,
    isStudent: session?.role === 'STUDENT',
    isAdmin: session?.role === 'ADMIN' || session?.role === 'SUPER_ADMIN',
    isSuperAdmin: session?.role === 'SUPER_ADMIN',
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
