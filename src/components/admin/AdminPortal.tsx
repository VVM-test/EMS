import React, { useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  ClipboardList,
  DatabaseBackup,
  Download,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings2,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { ENV } from '../../config/env';
import { useAuth } from '../../contexts/AuthContext';
import type { AdminUser } from '../../types/api';
import { AccountsModule } from './AccountsModule';
import { AnalyticsModule } from './AnalyticsModule';
import { AuditLogsModule } from './AuditLogsModule';
import { BackupsModule } from './BackupsModule';
import { ExportsModule } from './ExportsModule';
import { IntegrationsModule } from './IntegrationsModule';
import { OverviewModule } from './OverviewModule';
import { PublishingModule } from './PublishingModule';
import { ResultsModule } from './ResultsModule';
import { SchedulesModule } from './SchedulesModule';
import { StudentsModule } from './StudentsModule';
import { TestsModule } from './TestsModule';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  superOnly?: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Operations',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'tests', label: 'Test Workspace', icon: FileText },
      { id: 'schedules', label: 'Scheduler', icon: CalendarClock },
      { id: 'publishing', label: 'Publishing', icon: GitBranch },
      { id: 'students', label: 'Students', icon: Users },
    ],
  },
  {
    title: 'Insights',
    items: [
      { id: 'results', label: 'Results', icon: ClipboardList },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'exports', label: 'Exports', icon: Download },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'integrations', label: 'Integrations', icon: Settings2 },
      { id: 'audit-logs', label: 'Audit Logs', icon: ScrollText },
      { id: 'backups', label: 'Backups', icon: DatabaseBackup, superOnly: true },
      { id: 'accounts', label: 'Admin Accounts', icon: Shield, superOnly: true },
    ],
  },
];

export const AdminPortal: React.FC = () => {
  const { session, isSuperAdmin, logout } = useAuth();
  const admin = session!.user as AdminUser;
  const token = session!.token;

  const [section, setSection] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navigate = (id: string) => {
    // Enforce client-side RBAC navigation guard (server also enforces permissions)
    const target = NAV_GROUPS.flatMap((g) => g.items).find((item) => item.id === id);
    if (target?.superOnly && !isSuperAdmin) return;
    setSection(id);
    setMobileMenuOpen(false);
  };

  const activeLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === section)?.label || 'Overview';

  const renderSidebarNav = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <span className="font-display text-sm font-bold tracking-tight text-[#0c192c] whitespace-nowrap">
          {ENV.APP_NAME}
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-md p-1 text-slate-400 hover:text-slate-700 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="custom-scroll flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Admin navigation">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => !i.superOnly || isSuperAdmin);
          return (
            <div key={group.title}>
              <p className="px-3 text-xs font-medium text-slate-400">{group.title}</p>
              <ul className="mt-2 space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#f0f4f8] text-[#1e3a5f]'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#1e3a5f]' : 'text-slate-400'}`} />
                        {item.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4">
        <p className="truncate text-sm font-semibold text-slate-900">{admin.displayName}</p>
        <p className="text-xs text-slate-500">
          {admin.username} · {admin.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'}
        </p>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  const renderSection = () => {
    switch (section) {
      case 'overview':
        return <OverviewModule token={token} onNavigate={navigate} />;
      case 'tests':
        return <TestsModule token={token} />;
      case 'publishing':
        return <PublishingModule token={token} />;
      case 'schedules':
        return <SchedulesModule token={token} />;
      case 'students':
        return <StudentsModule token={token} />;
      case 'results':
        return <ResultsModule token={token} />;
      case 'analytics':
        return <AnalyticsModule token={token} />;
      case 'exports':
        return <ExportsModule token={token} />;
      case 'integrations':
        return <IntegrationsModule token={token} isSuperAdmin={isSuperAdmin} />;
      case 'audit-logs':
        return <AuditLogsModule token={token} />;
      case 'backups':
        return isSuperAdmin ? <BackupsModule token={token} /> : <OverviewModule token={token} onNavigate={navigate} />;
      case 'accounts':
        return isSuperAdmin ? (
          <AccountsModule token={token} currentAdminId={admin.adminId} />
        ) : (
          <OverviewModule token={token} onNavigate={navigate} />
        );
      default:
        return <OverviewModule token={token} onNavigate={navigate} />;
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:block">
        {renderSidebarNav()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="h-full w-64 border-r border-slate-200 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="truncate text-sm text-slate-500">
              Admin Console <span className="mx-1.5 text-slate-300">/</span>{' '}
              <span className="font-semibold text-slate-900">{activeLabel}</span>
            </p>
          </div>
          <p className="hidden text-xs text-slate-500 sm:block whitespace-nowrap shrink-0">
            {admin.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'} · {ENV.INSTITUTION_SHORT}
          </p>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">{renderSection()}</main>
      </div>
    </div>
  );
};
