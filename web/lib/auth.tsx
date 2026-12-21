'use client';

import { forgetLists } from './remember';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Me, RoleCode } from './types';
import { withBase } from '@/lib/base-path';

export interface Tasks {
  assess: number;
  approve: number;
  hr: number;
  returned: number;
  /** people held at a gate after a failed exit check (HR) */
  gateIssues: number;
  /** ID cards recorded at ป้อม 1 that HR has not copied yet */
  idCards: number;
  /** parties that filled in their link and wait for this employee */
  invites: number;
}

interface AuthState {
  user: Me;
  tasks: Tasks;
  /** ADMIN counts as having every role, matching the API. */
  hasRole: (...roles: RoleCode[]) => boolean;
  refreshTasks: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [tasks, setTasks] = useState<Tasks>({ assess: 0, approve: 0, hr: 0, returned: 0, gateIssues: 0, idCards: 0, invites: 0 });

  const refreshTasks = useCallback(() => {
    api<Tasks>('/dashboard/tasks').then(setTasks).catch(() => undefined);
  }, []);

  useEffect(() => {
    api<Me>('/auth/me').then(setUser).catch(() => undefined);
    refreshTasks();
    const t = setInterval(refreshTasks, 60_000);
    return () => clearInterval(t);
  }, [refreshTasks]);

  if (!user) return <>{fallback}</>;

  const hasRole = (...roles: RoleCode[]) => user.roles.includes('ADMIN') || roles.some((r) => user.roles.includes(r));
  const logout = async () => {
    forgetLists();
    await api('/auth/logout', { method: 'POST' });
    location.href = withBase('/login');
  };

  return (
    <AuthContext.Provider value={{ user, tasks, hasRole, refreshTasks, logout }}>{children}</AuthContext.Provider>
  );
}

/** A security guard with no other duties: the gate page is their home page. */
export const isGuardOnly = (roles: RoleCode[]) =>
  roles.includes('SECURITY') && !roles.some((r) => ['SAFETY', 'APPROVER', 'HR', 'ADMIN'].includes(r));

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
