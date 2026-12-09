import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  ComposedChart,
  Line,
  Legend,
} from 'recharts';
import {
  Plus,
  Database,
  CreditCard,
  CalendarClock,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  Wallet,
  BellRing,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ArrowLeftRight,
  PawPrint,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { CreditCardSummary } from '../engine/creditCard';
import { getEffectiveExpenseChargeMXN } from '../engine/accounting';
import { classifyTransactionForView } from '../engine/analytics';
import { AUTOMATION_KIND_META } from '../engine/automations';
import { formatDateES, formatMXN, formatPct, isPetsCategory, round2 } from '../utils/format';
import { OwnerTag } from '../components/ProfileAvatar';

interface DashboardPageProps {
  onNewTransaction: (defaultCategoryId?: string) => void;
  onNewAccount: () => void;
  onPayCard: (summary: CreditCardSummary) => void;
  onRequestDemoData: () => void;
}

const ChartTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2.5 shadow-lg text-xs">
      {label && <div className="mb-1.5 font-semibold text-zinc-900 dark:text-zinc-100">{label}</div>}
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
              <span
                className="h-2 w-2 rounded-xs shrink-0"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatMXN(Number(entry.value) || 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNewTransaction,
  onNewAccount,
  onPayCard,
  onRequestDemoData,
}) => {
  const {
    db,
    metrics,
    profileMap,
    visibleOwnerIds,
    activeChartColors,
    setActiveRoute,
    automationAlerts,
    confirmOccurrence,
  } = useFinance();
  const isDark = db.settings.theme === 'dark';
  const gridStroke = isDark ? '#27272A' : '#E4E4E7';
  const axisTick = isDark ? '#71717A' : '#71717A';

  const isEmpty = db.accounts.length === 0 && db.transactions.length === 0;
  const overdueCount = automationAlerts.filter((a) => a.alertBucket === 'overdue').length;
  const todayCount = automationAlerts.filter((a) => a.alertBucket === 'today').length;
  const soonCount = automationAlerts.filter(
    (a) => a.alertBucket === 'tomorrow' || a.alertBucket === 'soon_3d'
  ).length;

  const petsSummary = React.useMemo(() => {
    const categoryMap = new Map(db.categories.map((c) => [c.id, c]));
    const petsCat = db.categories.find((c) => isPetsCategory(c, c.id));
    const activePrefix =
      metrics.periodMode === 'monthly'
        ? `${metrics.selectedYear}-${String(metrics.selectedMonth + 1).padStart(2, '0')}`
        : `${metrics.selectedYear}-`;

    let periodMXN = 0;
    let periodCount = 0;
    let totalAccumulatedMXN = 0;
    let totalCount = 0;

    for (const tx of db.transactions) {
      if (tx.status !== 'confirmed') continue;
      if (classifyTransactionForView(tx, visibleOwnerIds) !== 'expense') continue;
      const cat = categoryMap.get(tx.categoryId);
      if (!isPetsCategory(cat, tx.categoryId)) continue;
      const charge = getEffectiveExpenseChargeMXN(tx);
      totalAccumulatedMXN = round2(totalAccumulatedMXN + charge);
      totalCount += 1;
      if (tx.date.startsWith(activePrefix)) {
        periodMXN = round2(periodMXN + charge);
        periodCount += 1;
      }
    }

    const periodSharePct =
      metrics.periodExpenseMXN > 0 ? round2((periodMXN / metrics.periodExpenseMXN) * 100) : 0;

    return {
      categoryId: petsCat?.id ?? 'cat-pets',
      periodMXN,
      periodCount,
      periodSharePct,
      totalAccumulatedMXN,
      totalCount,
    };
  }, [
    db.categories,
    db.transactions,
    visibleOwnerIds,
    metrics.periodMode,
    metrics.selectedYear,
    metrics.selectedMonth,
    metrics.periodExpenseMXN,
  ]);

  return (
    <div className="space-y-6">
      {/* Clean Zero-State Production Banner */}
      {isEmpty && (
        <section className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Tu libro financiero inicia en ceros reales
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                KUX no mezcla cifras ficticias en esta vista. Agrega tus cuentas reales de
                débito, crédito o inversión, o carga el conjunto de demostración familiar para explorar el
                motor contable y las gráficas interactivas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onNewAccount}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <Wallet className="h-3.5 w-3.5" />
                Crear primera cuenta
              </button>
              <button
                type="button"
                onClick={onRequestDemoData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
              >
                <Database className="h-3.5 w-3.5" />
                Cargar datos de demostración
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Automation Alerts Strip (Overdue, Today, 1d, 3d) */}
      {automationAlerts.length > 0 && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 min-w-0">
              <BellRing
                className={`h-4 w-4 shrink-0 ${
                  overdueCount > 0 ? 'text-red-500' : 'text-amber-500'
                }`}
              />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Alertas de automatizaciones
              </h2>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                ·{' '}
                {[
                  overdueCount > 0 ? `${overdueCount} vencido(s)` : null,
                  todayCount > 0 ? `${todayCount} hoy` : null,
                  soonCount > 0 ? `${soonCount} en 1–3 días` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('automations')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Gestionar todas ({automationAlerts.length}) <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {automationAlerts.slice(0, 4).map((occ) => {
              const urgencyLabel =
                occ.alertBucket === 'overdue'
                  ? `Vencido hace ${Math.abs(occ.daysUntil)}d`
                  : occ.alertBucket === 'today'
                    ? 'Vence hoy'
                    : occ.alertBucket === 'tomorrow'
                      ? 'Mañana (1 día)'
                      : `En ${occ.daysUntil} días`;
              const urgencyColor =
                occ.alertBucket === 'overdue'
                  ? 'text-red-600 dark:text-red-400'
                  : occ.alertBucket === 'today'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-sky-600 dark:text-sky-400';

              return (
                <div
                  key={occ.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {occ.alertBucket === 'overdue' ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      )}
                      <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {occ.rule.name}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      <span className={`font-medium ${urgencyColor}`}>{urgencyLabel}</span> ·{' '}
                      {formatDateES(occ.effectiveDate)} · {AUTOMATION_KIND_META[occ.rule.kind]?.label}
                      {occ.waitingOnParent ? ' · Espera confirmación de regla padre' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(occ.amountMXN)}
                    </span>
                    <button
                      type="button"
                      disabled={occ.waitingOnParent}
                      onClick={() => confirmOccurrence(occ.ruleId, occ.originalDate)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirmar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Primary KPI Grid (4 Patrimonial Pillars) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Patrimonio neto
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-zinc-900 dark:text-zinc-50">
            {formatMXN(metrics.netWorthMXN)}
          </div>
          <div className="mt-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            Activos{' '}
            {formatMXN(
              metrics.availableDebitMXN +
                metrics.totalInvestedMXN +
                metrics.totalPhysicalAssetsMXN,
              true
            )}{' '}
            · Deuda {formatMXN(metrics.totalDebtMXN, true)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Saldo disponible (débito)
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
            {formatMXN(metrics.availableDebitMXN)}
          </div>
          <div className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            {db.accounts.filter((a) => a.type === 'debit').length} cuenta(s) líquida(s) en MXN equiv.
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total deuda</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-zinc-900 dark:text-zinc-50">
            {formatMXN(metrics.totalDebtMXN)}
          </div>
          <div className="mt-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            Tarjetas {formatMXN(metrics.totalCreditCardDebtMXN, true)} · Créditos{' '}
            {formatMXN(metrics.totalLoanDebtMXN + metrics.totalUnlinkedAssetDebtMXN, true)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total invertido</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight text-sky-600 dark:text-sky-400">
            {formatMXN(metrics.totalInvestedMXN)}
          </div>
          <div className="mt-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            Capital {formatMXN(metrics.investedPrincipalMXN, true)} · Rend.{' '}
            {metrics.investedReturnsMXN >= 0 ? '+' : ''}
            {formatMXN(metrics.investedReturnsMXN, true)}
          </div>
        </div>
      </section>

      {/* Explicit Net Worth Formula Breakdown Strip */}
      <section className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Desglose del Patrimonio Neto
          </span>
          <span className="text-[11px] text-zinc-500">
            Liquidez + Inversiones + Bienes y Activos − Deudas (sin duplicar créditos vinculados)
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <button
            type="button"
            onClick={() => setActiveRoute('accounts')}
            className="text-left rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 hover:border-emerald-500/40 transition-colors"
          >
            <div className="text-[11px] text-zinc-500">Liquidez (Débito)</div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatMXN(metrics.availableDebitMXN)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('investments')}
            className="text-left rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 hover:border-sky-500/40 transition-colors"
          >
            <div className="text-[11px] text-zinc-500">(+) Inversiones</div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
              {formatMXN(metrics.totalInvestedMXN)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('assets')}
            className="text-left rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 hover:border-indigo-500/40 transition-colors"
          >
            <div className="text-[11px] text-zinc-500">
              (+) Bienes y Activos ({metrics.physicalAssetsCount})
            </div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
              {formatMXN(metrics.totalPhysicalAssetsMXN)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('accounts')}
            className="text-left rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 hover:border-amber-500/40 transition-colors"
          >
            <div className="text-[11px] text-zinc-500">(−) Deudas totales</div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
              −{formatMXN(metrics.totalDebtMXN)}
            </div>
          </button>
          <div className="col-span-2 sm:col-span-1 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
            <div className="text-[11px] text-zinc-600 dark:text-zinc-400">(=) Patrimonio Neto</div>
            <div className="mt-0.5 font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
              {formatMXN(metrics.netWorthMXN)}
            </div>
          </div>
        </div>
      </section>

      {/* Secondary KPI Strip (5 Period / Annual & Monthly Performance Indicators) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Ingresos ({metrics.periodLabel})
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(metrics.periodIncomeMXN)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            {metrics.periodMode === 'monthly'
              ? `Anual ${metrics.selectedYear}: ${formatMXN(metrics.annualIncomeMXN, true)}`
              : 'Solo ingresos confirmados'}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Gastos ({metrics.periodLabel})
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(metrics.periodExpenseMXN)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            Esencial {formatMXN(metrics.periodEssentialExpenseMXN, true)} · Otros{' '}
            {formatMXN(metrics.periodNonEssentialExpenseMXN, true)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Capacidad de ahorro ({metrics.periodMode === 'monthly' ? 'mes' : 'año'})
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
              metrics.periodSavingsCapacityPct >= 20
                ? 'text-emerald-600 dark:text-emerald-400'
                : metrics.periodSavingsCapacityPct > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {formatPct(metrics.periodSavingsCapacityPct)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            Flujo neto {formatMXN(metrics.periodNetSavingsMXN, true)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Nivel de endeudamiento</div>
          <div
            className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
              metrics.debtRatioPct >= 50
                ? 'text-red-600 dark:text-red-400'
                : metrics.debtRatioPct >= 25
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatPct(metrics.debtRatioPct)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">
            {metrics.debtRatioPct >= 50
              ? 'Alto · Priorizar reducción'
              : metrics.debtRatioPct >= 25
                ? 'Moderado · Controlado'
                : 'Saludable · Deuda / Activos'}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Gasto {metrics.currentMonthLabel} vs {metrics.prevMonthLabel}
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(metrics.currentMonthExpenseMXN)}
          </div>
          <div
            className={`mt-1 flex items-center gap-1 text-[11px] font-mono tabular-nums ${
              metrics.monthExpenseDeltaMXN > 0
                ? 'text-amber-600 dark:text-amber-400'
                : metrics.monthExpenseDeltaMXN < 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-500'
            }`}
          >
            {metrics.monthExpenseDeltaMXN > 0 ? (
              <TrendingUp className="h-3 w-3 shrink-0" />
            ) : (
              <TrendingDown className="h-3 w-3 shrink-0" />
            )}
            <span>
              {metrics.monthExpenseDeltaMXN >= 0 ? '+' : ''}
              {formatPct(metrics.monthExpenseDeltaPct)} ({formatMXN(metrics.monthExpenseDeltaMXN, true)})
            </span>
          </div>
        </div>
      </section>

      {/* Internal Family Transfers Excluded Notice (Consolidated Views Transparency) */}
      {metrics.periodInternalTransfersExcludedCount > 0 && (
        <section className="kux-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowLeftRight className="h-4 w-4 shrink-0 kux-accent-text" />
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                Transferencias internas entre miembros ({metrics.periodLabel}):
              </strong>{' '}
              <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(metrics.periodInternalTransfersExcludedMXN)}
              </span>{' '}
              ({metrics.periodInternalTransfersExcludedCount} mov.) excluidas automáticamente de Ingresos y Gastos consolidados para evitar duplicación.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveRoute('transactions')}
            className="text-xs font-medium kux-accent-text hover:underline whitespace-nowrap shrink-0"
          >
            Ver detalle
          </button>
        </section>
      )}

      {/* Mascotas Spending Breakdown Card (Current Period + Total Accumulated) */}
      <section className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-5 py-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-lime-500/30 bg-lime-500/10 text-lime-600 dark:text-lime-400">
              <PawPrint className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Seguimiento de Mascotas
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Alimento, veterinario, accesorios y cuidados en {metrics.periodLabel} y acumulado histórico
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 md:gap-6 items-center">
            <div>
              <div className="text-[11px] text-zinc-500">Gasto ({metrics.periodLabel})</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(petsSummary.periodMXN)}
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                {petsSummary.periodCount} mov. · {formatPct(petsSummary.periodSharePct, 1)} del gasto
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500">Acumulado total</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-lime-600 dark:text-lime-400">
                {formatMXN(petsSummary.totalAccumulatedMXN)}
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                {petsSummary.totalCount} mov. históricos
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 flex items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => onNewTransaction(petsSummary.categoryId)}
                className="inline-flex items-center gap-1 rounded-lg border border-lime-500/40 bg-lime-500/10 px-3 py-1.5 text-xs font-medium text-lime-700 dark:text-lime-300 hover:bg-lime-500/20 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" /> Registrar gasto
              </button>
              <button
                type="button"
                onClick={() => setActiveRoute('transactions')}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
              >
                Ver detalle
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Operational Panels: Upcoming Payments & Cards Approaching Cutoff */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Upcoming Payments */}
        <div className="flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-zinc-400" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Próximos pagos y compromisos
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('calendar')}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
            >
              Ver calendario <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {metrics.upcomingPayments.length === 0 ? (
              <div className="flex h-full min-h-[180px] flex-col items-center justify-center p-6 text-center">
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  No hay pagos próximos programados en los siguientes 45 días.
                </p>
                <button
                  type="button"
                  onClick={() => onNewTransaction()}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Registrar movimiento o MSI
                </button>
              </div>
            ) : (
              metrics.upcomingPayments.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {item.subtitle} · {formatDateES(item.dueDate)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(item.amountMXN)}
                    </div>
                    <div
                      className={`text-[11px] font-medium ${
                        item.daysUntil <= 5
                          ? 'text-red-600 dark:text-red-400'
                          : item.daysUntil <= 12
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-zinc-500'
                      }`}
                    >
                      {item.daysUntil < 0
                        ? `Vencido hace ${Math.abs(item.daysUntil)}d`
                        : item.daysUntil === 0
                          ? 'Vence hoy'
                          : `En ${item.daysUntil} días`}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Credit Cards Approaching Cutoff */}
        <div className="flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-zinc-400" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Tarjetas próximas a fecha de corte
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('accounts')}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
            >
              Administrar <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {metrics.creditCardSummaries.length === 0 ? (
              <div className="flex h-full min-h-[180px] flex-col items-center justify-center p-6 text-center">
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  Aún no has agregado tarjetas de crédito.
                </p>
                <button
                  type="button"
                  onClick={onNewAccount}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar tarjeta de crédito
                </button>
              </div>
            ) : (
              metrics.creditCardSummaries.map((cs) => {
                const barColor =
                  cs.utilizationLevel === 'high'
                    ? 'bg-red-500'
                    : cs.utilizationLevel === 'moderate'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';
                const statusLabel =
                  cs.utilizationLevel === 'high'
                    ? 'Utilización alta'
                    : cs.utilizationLevel === 'moderate'
                      ? 'Utilización moderada'
                      : 'Utilización óptima';

                return (
                  <div key={cs.card.id} className="px-5 py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {cs.card.name}
                          </span>
                          <OwnerTag profile={profileMap.get(cs.card.ownerId ?? '')} compact />
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {cs.card.bank} · Corte en {cs.daysToNextCutoff}d (día {cs.card.cutoffDay}) ·
                          Límite pago {formatDateES(cs.nextPaymentDueDate)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPayCard(cs)}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        Pagar
                      </button>
                    </div>

                    {/* Utilization Bar */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {statusLabel} ·{' '}
                          <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                            {formatPct(cs.utilizationPct)}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                          {formatMXN(cs.usedBalanceMXN)} / {formatMXN(cs.creditLimitMXN)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.min(100, cs.utilizationPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      <span>
                        PNGI:{' '}
                        <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                          {formatMXN(cs.noInterestPaymentMXN)}
                        </strong>
                      </span>
                      <span>
                        Post-corte:{' '}
                        <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                          {formatMXN(cs.postCutoffPurchasesMXN)}
                        </strong>
                      </span>
                      <span>
                        Disponible:{' '}
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                          {formatMXN(cs.availableCreditMXN)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* 6 Interactive Recharts Visualizations */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Chart 1: Ingresos vs Gastos */}
        <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                1. Ingresos vs Gastos ({metrics.selectedYear})
              </h3>
              <p className="text-xs text-zinc-500">
                Flujo mensual real sin duplicar pagos de tarjeta ni transferencias internas
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.monthlyIncomeVsExpense} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatMXN(v, true)}
                  width={68}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="ingresos" name="Ingresos" fill={activeChartColors.chartPrimary} radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="gastos" name="Gastos" fill="#F43F5E" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Evolución del Patrimonio */}
        <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              2. Evolución del patrimonio ({metrics.selectedYear})
            </h3>
            <p className="text-xs text-zinc-500">
              Patrimonio neto mensual (Débito + Inversiones − Deuda)
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.monthlyNetWorth} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="patrimonioGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={activeChartColors.chartPrimary} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={activeChartColors.chartPrimary} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatMXN(v, true)}
                  width={68}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="patrimonio"
                  name="Patrimonio neto"
                  stroke={activeChartColors.chartPrimary}
                  strokeWidth={2}
                  fill="url(#patrimonioGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="activos"
                  name="Activos totales"
                  stroke={activeChartColors.chartSecondary}
                  strokeWidth={1.5}
                  fill="none"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: Deuda acumulada (Revolvente vs MSI) */}
        <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              3. Deuda acumulada: Revolvente vs MSI ({metrics.selectedYear})
            </h3>
            <p className="text-xs text-zinc-500">
              Composición de pasivos bancarios por cierre mensual
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.monthlyDebtEvolution} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatMXN(v, true)}
                  width={68}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="msi" name="Deuda MSI / Diferida" stackId="debt" fill="#6366F1" maxBarSize={26} />
                <Bar
                  dataKey="revolvente"
                  name="Deuda revolvente"
                  stackId="debt"
                  fill="#F59E0B"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: Distribución de gastos por categoría */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              4. Distribución de gastos por categoría ({metrics.periodLabel})
            </h3>
            <p className="text-xs text-zinc-500">
              Desglose {metrics.periodMode === 'monthly' ? 'mensual' : 'anual'} clasificado por gasto esencial vs no esencial
            </p>
          </div>

          {metrics.periodExpensesByCategory.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-zinc-500">
              Sin gastos confirmados en {metrics.periodLabel}.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={metrics.periodExpensesByCategory}
                      dataKey="amountMXN"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={2}
                    >
                      {metrics.periodExpensesByCategory.map((entry) => (
                        <Cell key={entry.categoryId} fill={entry.color} stroke="none" />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {metrics.periodExpensesByCategory.slice(0, 7).map((cat) => (
                  <div key={cat.categoryId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate text-zinc-800 dark:text-zinc-200">{cat.name}</span>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span className="text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cat.amountMXN, true)}
                      </span>
                      <span className="ml-1.5 text-zinc-500">{formatPct(cat.pct, 0)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Chart 5: Evolución de inversiones */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              5. Evolución de inversiones ({metrics.selectedYear})
            </h3>
            <p className="text-xs text-zinc-500">
              Capital aportado y rendimientos acumulados por capitalización
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={metrics.monthlyInvestmentsEvolution}
                margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="capGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="retGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatMXN(v, true)}
                  width={68}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="capital"
                  name="Capital invertido"
                  stackId="inv"
                  stroke="#0EA5E9"
                  fill="url(#capGrad)"
                  strokeWidth={1.8}
                />
                <Area
                  type="monotone"
                  dataKey="rendimientos"
                  name="Rendimientos"
                  stackId="inv"
                  stroke="#10B981"
                  fill="url(#retGrad)"
                  strokeWidth={1.8}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 6: Flujo proyectado a 12 meses */}
        <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              6. Flujo proyectado a 12 meses
            </h3>
            <p className="text-xs text-zinc-500">
              Ingresos estimados, gasto base, carga exacta de MSI y flujo neto
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={metrics.projectedCashflow12M}
                margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatMXN(v, true)}
                  width={68}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="gastosBase" name="Gastos base" stackId="out" fill="#71717A" maxBarSize={20} />
                <Bar dataKey="cargaMSI" name="Mensualidades MSI" stackId="out" fill="#6366F1" radius={[3, 3, 0, 0]} maxBarSize={20} />
                <Line
                  type="monotone"
                  dataKey="flujoNeto"
                  name="Flujo neto mensual"
                  stroke={activeChartColors.chartPrimary}
                  strokeWidth={2.2}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  );
};
