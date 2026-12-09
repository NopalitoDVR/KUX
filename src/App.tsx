import React, { useMemo, useState } from 'react';
import { Bell, Calendar, Lock, Menu, Plus, Users } from 'lucide-react';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { AssistantProvider } from './context/AssistantContext';
import {
  Account,
  AccountType,
  InvestmentAccount,
  LoanAccount,
  NavigationRoute,
  Transaction,
  TransactionType,
  ViewScope,
  WallpaperPresetId,
} from './types/finance';
import { CreditCardSummary } from './engine/creditCard';
import { WALLPAPER_PRESETS } from './utils/themeEngine';
import { Sidebar } from './components/Sidebar';
import { LockScreen } from './components/LockScreen';
import { ProfileAvatar } from './components/ProfileAvatar';
import { FloatingAssistant } from './components/FloatingAssistant';
import { TransactionModal } from './components/TransactionModal';
import { AccountModal } from './components/AccountModal';
import { CardPaymentModal } from './components/CardPaymentModal';
import { PromoPayoffModal } from './components/PromoPayoffModal';
import { AdjustmentModal } from './components/AdjustmentModal';
import { ConfirmModal } from './components/ConfirmModal';
import { InvestmentMaturityModal } from './components/InvestmentMaturityModal';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { DashboardPage } from './pages/DashboardPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ExpenseSplitPage } from './pages/ExpenseSplitPage';
import { AccountsPage } from './pages/AccountsPage';
import { InstallmentsPage } from './pages/InstallmentsPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { AssetsPage } from './pages/AssetsPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { ProjectionsPage } from './pages/ProjectionsPage';
import { CalendarPage } from './pages/CalendarPage';
import { ExcelBackupPage } from './pages/ExcelBackupPage';
import { AssistantPage } from './pages/AssistantPage';
import { ProfilesPage } from './pages/ProfilesPage';
import { MONTHS_FULL_ES } from './utils/format';

const ROUTE_TITLES: Record<NavigationRoute, string> = {
  dashboard: 'Resumen financiero',
  transactions: 'Movimientos',
  splits: 'División de gastos',
  accounts: 'Cuentas y tarjetas',
  installments: 'MSI y promociones',
  investments: 'Inversiones',
  assets: 'Bienes y activos',
  automations: 'Automatizaciones',
  projections: 'Proyecciones y simulador',
  calendar: 'Calendario anual',
  profiles: 'Mi Círculo y perfiles',
  excel: 'Excel y respaldos',
  assistant: 'Asistente financiero',
};

const WorkspaceShell: React.FC = () => {
  const {
    db,
    rawDb,
    loading,
    isLocked,
    activeProfile,
    financeVisibleProfiles,
    totalNotificationsCount,
    viewScope,
    setViewScope,
    lockApp,
    activeRoute,
    setActiveRoute,
    availableYears,
    setSelectedYear,
    setSelectedMonth,
    setPeriodMode,
    loadDemoData,
    clearAllData,
    deleteAccount,
    deleteTransaction,
    maturedFixedInvestments,
    toast,
  } = useFinance();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // Modals state
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [defaultTxType, setDefaultTxType] = useState<TransactionType>('expense');
  const [defaultTxAccountId, setDefaultTxAccountId] = useState<string | undefined>(undefined);
  const [defaultTxCategoryId, setDefaultTxCategoryId] = useState<string | undefined>(undefined);

  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<Account | null>(null);
  const [defaultAccType, setDefaultAccType] = useState<AccountType>('debit');

  const [payCardSummary, setPayCardSummary] = useState<CreditCardSummary | null>(null);
  const [payingLoan, setPayingLoan] = useState<LoanAccount | null>(null);
  const [promoPayoffTarget, setPromoPayoffTarget] = useState<{
    cardId?: string;
    planId?: string;
  } | null>(null);
  const [adjustingAcc, setAdjustingAcc] = useState<Account | null>(null);

  // Matured Fixed Investments Interactive Modal state
  const [maturitySnoozed, setMaturitySnoozed] = useState(false);
  const [manualMaturityAccountId, setManualMaturityAccountId] = useState<string | null>(null);
  const showMaturityModal =
    !loading &&
    !isLocked &&
    maturedFixedInvestments.length > 0 &&
    (manualMaturityAccountId !== null || !maturitySnoozed);

  // Confirmation modal state
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    action: () => void;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirmar',
    destructive: false,
    action: () => {},
  });

  // Active Profile Wallpaper layer computation
  const wallpaperLayer = useMemo(() => {
    const wp = activeProfile.fondoPantalla;
    if (!wp) return null;
    if (wp.type === 'custom' && wp.value) {
      return {
        style: {
          backgroundImage: `url(${wp.value})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          opacity: wp.opacity ?? 0.28,
          filter: `blur(${wp.blur ?? 4}px)`,
        } as React.CSSProperties,
      };
    }
    if (wp.type === 'preset' && wp.value && wp.value !== 'none') {
      const preset = WALLPAPER_PRESETS[wp.value as WallpaperPresetId];
      if (!preset) return null;
      const bg =
        rawDb.settings.theme === 'dark' ? preset.darkBackground : preset.lightBackground;
      if (bg === 'none') return null;
      return {
        style: {
          backgroundImage: bg,
          opacity: wp.opacity ?? 0.3,
          filter: `blur(${wp.blur ?? 2}px)`,
        } as React.CSSProperties,
      };
    }
    return null;
  }, [activeProfile.fondoPantalla, rawDb.settings.theme]);

  const viewScopeSelectValue =
    viewScope.mode === 'individual' && viewScope.profileId
      ? `individual:${viewScope.profileId}`
      : viewScope.mode;

  const handleViewScopeChange = (val: string) => {
    if (val === 'all') {
      setViewScope({ mode: 'all' });
    } else if (val === 'couple') {
      setViewScope({ mode: 'couple' });
    } else if (val.startsWith('individual:')) {
      const profileId = val.slice('individual:'.length);
      const next: ViewScope = { mode: 'individual', profileId };
      setViewScope(next);
    }
  };

  const openNewTransaction = (
    type: TransactionType = 'expense',
    accountId?: string,
    categoryId?: string
  ) => {
    setEditingTx(null);
    setDefaultTxType(type);
    setDefaultTxAccountId(accountId);
    setDefaultTxCategoryId(categoryId);
    setTxModalOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    setEditingTx(tx);
    setDefaultTxType(tx.type);
    setDefaultTxAccountId(tx.accountId);
    setDefaultTxCategoryId(undefined);
    setTxModalOpen(true);
  };

  const openNewAccount = (type: AccountType = 'debit') => {
    setEditingAcc(null);
    setDefaultAccType(type);
    setAccModalOpen(true);
  };

  const openEditAccount = (acc: Account) => {
    setEditingAcc(acc);
    setDefaultAccType(acc.type);
    setAccModalOpen(true);
  };

  const requestDemoData = () => {
    setConfirmState({
      open: true,
      title: 'Cargar datos de demostración familiares',
      description:
        'Esto reemplazará los datos actuales por un conjunto realista en KUX con 3 integrantes (Pareja y Familia), cuentas mexicanas (BBVA, Nu, Banamex Oro, AMEX, CETES, GBM+), transferencias internas, planes MSI y diferidos para pruebas.',
      confirmLabel: 'Cargar demostración',
      destructive: false,
      action: () => {
        loadDemoData();
        setConfirmState((prev) => ({ ...prev, open: false }));
      },
    });
  };

  const requestClearData = () => {
    setConfirmState({
      open: true,
      title: 'Limpiar todos los datos financieros',
      description:
        'Se eliminarán todas las cuentas, tarjetas, movimientos, planes MSI y automatizaciones almacenadas localmente para empezar en ceros reales (tus perfiles familiares se conservarán). Exporta un respaldo JSON antes si deseas guardar tu historial.',
      confirmLabel: 'Limpiar y volver a ceros',
      destructive: true,
      action: () => {
        void clearAllData();
        setConfirmState((prev) => ({ ...prev, open: false }));
      },
    });
  };

  const requestDeleteAccount = (acc: Account) => {
    setConfirmState({
      open: true,
      title: `Eliminar cuenta "${acc.name}"`,
      description:
        'Se eliminará esta cuenta junto con sus movimientos, planes MSI y automatizaciones vinculadas. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar cuenta',
      destructive: true,
      action: () => {
        deleteAccount(acc.id);
        setConfirmState((prev) => ({ ...prev, open: false }));
      },
    });
  };

  const requestDeleteTransaction = (tx: Transaction) => {
    setConfirmState({
      open: true,
      title: 'Eliminar movimiento',
      description: `Se eliminará "${tx.description}" y cualquier tabla de mensualidades asociada. Los saldos de las cuentas afectadas se recalcularán automáticamente.`,
      confirmLabel: 'Eliminar',
      destructive: true,
      action: () => {
        deleteTransaction(tx.id);
        setConfirmState((prev) => ({ ...prev, open: false }));
      },
    });
  };

  const periodControls = (
    <>
      {/* Period Mode Toggle: Mensual | Anual */}
      <div
        role="group"
        aria-label="Modo de periodo"
        className="inline-flex items-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-0.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => setPeriodMode('monthly')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
            db.settings.periodMode === 'monthly'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          Mensual
        </button>
        <button
          type="button"
          onClick={() => setPeriodMode('annual')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
            db.settings.periodMode === 'annual'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          Anual
        </button>
      </div>

      {/* Month & Year Period Selector */}
      <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 shrink-0">
        <Calendar className="h-3.5 w-3.5 text-zinc-400 shrink-0 hidden sm:block" />
        {db.settings.periodMode === 'monthly' && (
          <>
            <select
              aria-label="Seleccionar mes"
              value={db.settings.selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="bg-transparent text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none cursor-pointer"
            >
              {MONTHS_FULL_ES.map((mName, idx) => (
                <option key={mName} value={idx} className="bg-white dark:bg-[#121215]">
                  {mName}
                </option>
              ))}
            </select>
            <span className="text-zinc-300 dark:text-zinc-700 text-xs select-none">/</span>
          </>
        )}
        <select
          aria-label="Seleccionar año calendario"
          value={db.settings.selectedYear}
          onChange={(e) => setSelectedYear(Number(e.target.value))}
          className="bg-transparent font-mono text-xs font-medium tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none cursor-pointer"
        >
          {availableYears.map((yr) => (
            <option key={yr} value={yr} className="bg-white dark:bg-[#121215]">
              {yr}
            </option>
          ))}
        </select>
      </div>
    </>
  );

  return (
    <div
      className={`relative min-h-screen bg-[#F8FAFC] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 ${
        wallpaperLayer ? 'kux-wallpaper-active' : ''
      }`}
    >
      {/* Active Profile Wallpaper Layer */}
      {wallpaperLayer && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <div
            className="absolute -inset-6"
            style={wallpaperLayer.style}
          />
          <div className="absolute inset-0 bg-[#F8FAFC]/45 dark:bg-[#09090B]/55" />
        </div>
      )}

      {/* Lock / Sign-in Gate (immediate when no active session) */}
      {isLocked && <LockScreen />}

      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onRequestDemoData={requestDemoData}
        onRequestClearData={requestClearData}
      />

      {/* Main Content Wrapper */}
      <div className="relative z-10 lg:pl-64 flex min-h-screen flex-col">
        {/* Priority Responsive Sticky Top Bar (z-40, guaranteed >=44x44 hamburger on <1024px) */}
        <header className="sticky top-0 z-40 flex h-14 sm:h-16 items-center justify-between gap-2 sm:gap-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-[#F8FAFC]/92 dark:bg-[#09090B]/92 backdrop-blur-md px-3 sm:px-5 lg:px-8">
          {/* Left: High-Contrast Hamburger (<1024px) + Brand/Route Title (hidden on mobile <640px to prevent truncation) */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 sm:min-w-0 sm:shrink">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              className="lg:hidden inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-sm min-w-0">
              <span className="font-bold tracking-tight kux-accent-text whitespace-nowrap">
                KUX
              </span>
              <span className="text-zinc-300 dark:text-zinc-700">/</span>
              <h1 className="hidden sm:inline-block font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 truncate text-sm sm:text-base">
                {ROUTE_TITLES[activeRoute]}
              </h1>
            </div>
          </div>

          {/* Right: Circle Finance Scope + Desktop Period + Notifications Bell + Profile/Lock + Primary CTA */}
          <div className="flex flex-1 sm:flex-none items-center justify-end gap-1.5 sm:gap-2 min-w-0">
            {/* Permission-aware Circle Finance Scope Selector (NEVER includes Amigos) */}
            <div className="flex flex-1 sm:flex-none items-center gap-1.5 h-10 sm:h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 sm:px-2.5 min-w-0 max-w-[210px]">
              <Users className="h-3.5 w-3.5 shrink-0 kux-accent-text" />
              <select
                aria-label="Selector superior de círculo financiero"
                value={
                  financeVisibleProfiles.length <= 1
                    ? `individual:${activeProfile.id}`
                    : viewScopeSelectValue === 'couple'
                      ? 'all'
                      : viewScopeSelectValue
                }
                onChange={(e) => handleViewScopeChange(e.target.value)}
                className="min-w-0 w-full truncate bg-transparent text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none cursor-pointer"
              >
                {financeVisibleProfiles.length > 1 && (
                  <option value="all" className="bg-white dark:bg-[#121215]">
                    En Conjunto ({financeVisibleProfiles.map((p) => p.nombre.split(' ')[0]).join(' y ')})
                  </option>
                )}
                <option
                  value={`individual:${activeProfile.id}`}
                  className="bg-white dark:bg-[#121215]"
                >
                  Solo yo ({activeProfile.nombre.split(' ')[0]})
                </option>
                {financeVisibleProfiles
                  .filter((p) => p.id !== activeProfile.id)
                  .map((p) => (
                    <option
                      key={p.id}
                      value={`individual:${p.id}`}
                      className="bg-white dark:bg-[#121215]"
                    >
                      {p.nombre}
                    </option>
                  ))}
              </select>
            </div>

            {/* Inline Period Controls on Wide Desktop (xl+) */}
            <div className="hidden xl:flex items-center gap-2 shrink-0">{periodControls}</div>

            {/* Notification Bell with Unread Badge */}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label={`Notificaciones (${totalNotificationsCount} pendientes)`}
              title="Centro de Notificaciones y Alertas"
              className="relative inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
            >
              <Bell className="h-4 w-4" />
              {totalNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                  {totalNotificationsCount > 9 ? '9+' : totalNotificationsCount}
                </span>
              )}
            </button>

            {/* Quick Profile & Sign Out Button */}
            <button
              type="button"
              onClick={lockApp}
              title={`Sesión activa: ${activeProfile.nombre} — Clic para cerrar sesión`}
              aria-label="Cerrar sesión"
              className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
            >
              <ProfileAvatar profile={activeProfile} size="xs" />
              <span className="hidden md:inline max-w-[84px] truncate">
                {activeProfile.nombre.split(' ')[0]}
              </span>
              <Lock className="h-3.5 w-3.5 text-zinc-400 hidden sm:block" />
            </button>

            {/* Primary CTA */}
            <button
              type="button"
              onClick={() => openNewTransaction('expense')}
              aria-label="Nuevo movimiento"
              className="inline-flex h-10 w-10 sm:h-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg kux-btn-primary sm:px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">Nuevo movimiento</span>
              <span className="hidden sm:inline lg:hidden">Nuevo</span>
            </button>
          </div>
        </header>

        {/* Non-sticky Compact Period Bar on Mobile & Tablet (< xl) */}
        <div className="xl:hidden border-b border-zinc-200/80 dark:border-zinc-800/70 bg-white/70 dark:bg-[#0D0D10]/70 backdrop-blur-sm px-3 sm:px-5 py-2">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">{periodControls}</div>
            <button
              type="button"
              onClick={() => setActiveRoute('profiles')}
              className="text-[11px] font-medium kux-accent-text hover:underline whitespace-nowrap"
            >
              Perfil: {activeProfile.nombre.split(' ')[0]} · Personalizar
            </button>
          </div>
        </div>

        {/* Page Viewport */}
        <main className="flex-1 px-3 py-5 sm:px-6 sm:py-6 lg:px-8 max-w-[1440px] w-full mx-auto min-w-0">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-28 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {activeRoute === 'dashboard' && (
                <DashboardPage
                  onNewTransaction={(catId) => openNewTransaction('expense', undefined, catId)}
                  onNewAccount={() => openNewAccount('debit')}
                  onPayCard={(summary) => setPayCardSummary(summary)}
                  onRequestDemoData={requestDemoData}
                />
              )}

              {activeRoute === 'transactions' && (
                <TransactionsPage
                  onNewTransaction={(t, catId) =>
                    openNewTransaction(t ?? 'expense', undefined, catId)
                  }
                  onEditTransaction={openEditTransaction}
                  onDeleteTransaction={requestDeleteTransaction}
                />
              )}

              {activeRoute === 'splits' && <ExpenseSplitPage />}

              {activeRoute === 'accounts' && (
                <AccountsPage
                  onNewAccount={openNewAccount}
                  onEditAccount={openEditAccount}
                  onDeleteAccount={requestDeleteAccount}
                  onPayCard={(summary) => {
                    setPayingLoan(null);
                    setPayCardSummary(summary);
                  }}
                  onPrepayPromo={(cardId) => setPromoPayoffTarget({ cardId })}
                  onCashWithdrawal={(accountId) => openNewTransaction('cash_withdrawal', accountId)}
                  onPayLoan={(loan) => {
                    setPayCardSummary(null);
                    setPayingLoan(loan);
                  }}
                  onAdjustAccount={(acc) => setAdjustingAcc(acc)}
                />
              )}

              {activeRoute === 'installments' && (
                <InstallmentsPage
                  onNewExpense={() => openNewTransaction('expense')}
                  onPrepayPromo={(opts) => setPromoPayoffTarget(opts ?? {})}
                />
              )}

              {activeRoute === 'investments' && (
                <InvestmentsPage
                  onNewInvestmentAccount={() => openNewAccount('investment')}
                  onEditInvestmentAccount={openEditAccount}
                  onDepositInvestment={() => openNewTransaction('investment')}
                  onWithdrawInvestment={(accId) => openNewTransaction('withdrawal', accId)}
                  onOpenMaturityModal={(acc?: InvestmentAccount) => {
                    setManualMaturityAccountId(acc?.id ?? maturedFixedInvestments[0]?.id ?? '');
                  }}
                />
              )}

              {activeRoute === 'assets' && <AssetsPage />}

              {activeRoute === 'automations' && <AutomationsPage />}

              {activeRoute === 'projections' && <ProjectionsPage />}

              {activeRoute === 'calendar' && <CalendarPage />}

              {activeRoute === 'profiles' && <ProfilesPage />}

              {activeRoute === 'excel' && (
                <ExcelBackupPage
                  onRequestDemoData={requestDemoData}
                  onRequestClearData={requestClearData}
                />
              )}

              {activeRoute === 'assistant' && <AssistantPage />}
            </>
          )}
        </main>
      </div>

      {/* Global Modals */}
      <TransactionModal
        open={txModalOpen}
        editingTransaction={editingTx}
        defaultType={defaultTxType}
        defaultAccountId={defaultTxAccountId}
        defaultCategoryId={defaultTxCategoryId}
        onClose={() => setTxModalOpen(false)}
      />

      <AccountModal
        open={accModalOpen}
        editingAccount={editingAcc}
        defaultType={defaultAccType}
        onClose={() => setAccModalOpen(false)}
        onOpenAdjustment={(acc) => setAdjustingAcc(acc)}
      />

      <CardPaymentModal
        open={Boolean(payCardSummary || payingLoan)}
        cardSummary={payCardSummary}
        loanAccount={payingLoan}
        onClose={() => {
          setPayCardSummary(null);
          setPayingLoan(null);
        }}
      />

      <PromoPayoffModal
        open={Boolean(promoPayoffTarget)}
        initialCardId={promoPayoffTarget?.cardId}
        initialPlanId={promoPayoffTarget?.planId}
        onClose={() => setPromoPayoffTarget(null)}
      />

      <InvestmentMaturityModal
        open={showMaturityModal}
        maturedAccounts={maturedFixedInvestments}
        initialAccountId={manualMaturityAccountId ?? undefined}
        onClose={() => {
          setManualMaturityAccountId(null);
        }}
        onSnooze={() => {
          setManualMaturityAccountId(null);
          setMaturitySnoozed(true);
        }}
      />

      <AdjustmentModal
        open={Boolean(adjustingAcc)}
        account={adjustingAcc}
        onClose={() => setAdjustingAcc(null)}
      />

      <NotificationCenterModal open={notifOpen} onClose={() => setNotifOpen(false)} />

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        destructive={confirmState.destructive}
        onConfirm={confirmState.action}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />

      {/* Floating Quick-Access Gemini Assistant */}
      {!isLocked && <FloatingAssistant />}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 right-4 sm:right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-red-500/40 bg-red-950/95 text-red-100'
              : toast.tone === 'info'
                ? 'border-zinc-700 bg-zinc-900/95 text-zinc-100'
                : 'border-emerald-500/40 bg-zinc-900/95 text-emerald-300'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <FinanceProvider>
      <AssistantProvider>
        <WorkspaceShell />
      </AssistantProvider>
    </FinanceProvider>
  );
}
