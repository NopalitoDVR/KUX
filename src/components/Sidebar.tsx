import React, { useEffect } from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  CreditCard,
  Layers,
  Repeat,
  TrendingUp,
  Landmark,
  Calendar,
  FileSpreadsheet,
  Sparkles,
  Users,
  Sun,
  Moon,
  Database,
  Trash2,
  LogOut,
  X,
  Building2,
  ReceiptText,
} from 'lucide-react';
import { NavigationRoute } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { ProfileAvatar } from './ProfileAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onRequestDemoData: () => void;
  onRequestClearData: () => void;
}

const NAV_ITEMS: Array<{
  route: NavigationRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'core' | 'planning' | 'tools';
}> = [
  { route: 'dashboard', label: 'Resumen', icon: LayoutDashboard, group: 'core' },
  { route: 'transactions', label: 'Movimientos', icon: ArrowLeftRight, group: 'core' },
  { route: 'splits', label: 'División de Gastos', icon: ReceiptText, group: 'core' },
  { route: 'accounts', label: 'Cuentas y Tarjetas', icon: CreditCard, group: 'core' },
  { route: 'installments', label: 'MSI y Promociones', icon: Layers, group: 'core' },
  { route: 'investments', label: 'Inversiones', icon: Landmark, group: 'planning' },
  { route: 'assets', label: 'Bienes y Activos', icon: Building2, group: 'planning' },
  { route: 'automations', label: 'Automatizaciones', icon: Repeat, group: 'planning' },
  { route: 'projections', label: 'Proyecciones y Simulador', icon: TrendingUp, group: 'planning' },
  { route: 'calendar', label: 'Calendario Anual', icon: Calendar, group: 'planning' },
  { route: 'profiles', label: 'Mi Círculo y Perfiles', icon: Users, group: 'tools' },
  { route: 'excel', label: 'Excel y Respaldos', icon: FileSpreadsheet, group: 'tools' },
  { route: 'assistant', label: 'Asistente Financiero', icon: Sparkles, group: 'tools' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onCloseMobile,
  onRequestDemoData,
  onRequestClearData,
}) => {
  const {
    activeRoute,
    setActiveRoute,
    db,
    activeProfile,
    toggleTheme,
    signOutCloudSession,
    automationAlerts,
  } = useFinance();
  const hasOverdueAlerts = automationAlerts.some((a) => a.alertBucket === 'overdue');

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const handleSelect = (route: NavigationRoute) => {
    setActiveRoute(route);
    onCloseMobile();
  };

  const renderGroup = (title: string, group: 'core' | 'planning' | 'tools') => (
    <div className="mb-5">
      <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {title}
      </div>
      <div className="space-y-0.5">
        {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => handleSelect(item.route)}
              className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'kux-nav-active'
                  : 'border-transparent text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'kux-accent-text' : 'text-zinc-400 dark:text-zinc-500'
                }`}
              />
              <span className="truncate">{item.label}</span>
              {item.route === 'automations' && automationAlerts.length > 0 && (
                <span
                  aria-label={`${automationAlerts.length} alertas de automatizaciones`}
                  className={`ml-auto font-mono text-xs font-semibold tabular-nums ${
                    hasOverdueAlerts
                      ? 'text-red-500 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {automationAlerts.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const content = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0D0D10] border-r border-zinc-200 dark:border-zinc-800/80 shadow-xl lg:shadow-none">
      {/* Brand Wordmark */}
      <div className="flex h-16 items-center justify-between px-4 sm:px-5 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg kux-btn-primary font-mono text-xs font-bold tracking-tight">
            KUX
          </div>
          <div className="leading-tight">
            <span className="block text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
              KUX
            </span>
            <span className="block text-[10px] font-medium text-zinc-400 dark:text-zinc-500">
              Finanzas personales y compartidas
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Cerrar menú"
          className="lg:hidden inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {renderGroup('Operación diaria', 'core')}
        {renderGroup('Patrimonio y futuro', 'planning')}
        {renderGroup('Familia, datos e IA', 'tools')}
      </nav>

      {/* Active Profile Strip + Bottom Controls */}
      <div className="border-t border-zinc-200 dark:border-zinc-800/80 p-3 space-y-1.5 shrink-0">
        <div className="mb-1 flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/80 px-2.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
          <button
            type="button"
            onClick={() => handleSelect('profiles')}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <ProfileAvatar profile={activeProfile} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {activeProfile.nombre}
              </p>
              <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                Cuenta personal · {activeProfile.rol}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              void signOutCloudSession();
            }}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-rose-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-rose-400"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>

        <PWAInstallButton onAction={onCloseMobile} />

        <button
          type="button"
          onClick={toggleTheme}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          <span className="flex items-center gap-2 whitespace-nowrap">
            {db.settings.theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
            {db.settings.theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onRequestDemoData();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium kux-accent-text hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap"
        >
          <Database className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Cargar datos de demostración</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onRequestClearData();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-500 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 transition-colors whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Limpiar datos</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {content}
      </aside>

      {/* Mobile & Tablet Slide-over Drawer (< 1024px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación KUX"
        >
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 z-10 w-72 max-w-[85vw]">{content}</div>
        </div>
      )}
    </>
  );
};
