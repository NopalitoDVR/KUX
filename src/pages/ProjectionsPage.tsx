import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  Bar,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Plus,
  Trash2,
  SlidersHorizontal,
  TrendingUp,
  Calculator,
  CalendarRange,
  CreditCard,
  ArrowRight,
  Wallet,
  CalendarClock,
  CheckCircle2,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { CreditAccount } from '../types/finance';
import {
  CashflowBucketSummary,
  compute12MonthProjectionAndSolvency,
  computeSimulatedPurchaseDetail,
  DEFAULT_SCENARIOS,
  ProjectionScenarioId,
  ScenarioConfig,
  SimulatedCardPurchaseInput,
  SimulatedExtraordinaryExpense,
  SimulatedPurchaseModality,
} from '../engine/projections';
import { getMexicoCityTodayISO, parseISOParts } from '../engine/businessDays';
import { computeMonthlyStackedInstallments } from '../engine/installments';
import { formatDateES, formatMXN, formatPct, generateId, MONTHS_FULL_ES, round2 } from '../utils/format';

type ActiveTab = 'solvency' | 'cashflow12m' | 'patrimony';
type CashflowPeriodView = 'quincena' | 'mes';

const QUICK_TERMS = [1, 3, 6, 12, 13, 18, 24];

function buildFutureMonthOptions(todayISO: string, count = 14): Array<{ key: string; label: string }> {
  const today = parseISOParts(todayISO);
  const items: Array<{ key: string; label: string }> = [];
  for (let i = 1; i <= count; i++) {
    const abs = today.year * 12 + (today.month - 1) + i;
    const y = Math.floor(abs / 12);
    const m = (abs % 12) + 1;
    items.push({
      key: `${y}-${String(m).padStart(2, '0')}`,
      label: `${MONTHS_FULL_ES[m - 1]} ${y}`,
    });
  }
  return items;
}

function CashflowWaterfallCard({
  bucket,
  highlighted = false,
}: {
  bucket: CashflowBucketSummary;
  highlighted?: boolean;
}) {
  const statusStyles =
    bucket.status === 'comfortable'
      ? {
          icon: <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />,
          text: 'text-emerald-600 dark:text-emerald-400',
          box: 'border-emerald-500/30 bg-emerald-500/5',
        }
      : bucket.status === 'tight'
        ? {
            icon: <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />,
            text: 'text-amber-600 dark:text-amber-400',
            box: 'border-amber-500/30 bg-amber-500/5',
          }
        : {
            icon: <ShieldAlert className="h-4 w-4 text-red-500 shrink-0" />,
            text: 'text-red-600 dark:text-red-400',
            box: 'border-red-500/30 bg-red-500/5',
          };

  return (
    <div
      className={`rounded-xl border bg-white dark:bg-[#121215] p-5 flex flex-col justify-between gap-4 ${
        highlighted ? 'border-emerald-500/40' : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{bucket.label}</h4>
            <p className="text-xs text-zinc-500 mt-0.5">{bucket.sublabel}</p>
          </div>
          <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusStyles.text}`}>
            {statusStyles.icon}
            <span>{bucket.statusLabel}</span>
          </div>
        </div>

        {/* Clean 5-row Waterfall */}
        <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 text-xs">
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-600 dark:text-zinc-400">Ingreso proyectado</span>
            <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatMXN(bucket.incomeMXN)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-600 dark:text-zinc-400">(−) Gastos fijos y recurrentes</span>
            <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              −{formatMXN(bucket.fixedExpensesMXN)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-600 dark:text-zinc-400">(−) Pago actual de tarjetas (PNGI vigente)</span>
            <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
              −{formatMXN(bucket.currentCardPngiMXN)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-600 dark:text-zinc-400">(−) Cuota nueva compra(s) simulada(s)</span>
            <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
              {bucket.simulatedPurchasePaymentMXN > 0
                ? `−${formatMXN(bucket.simulatedPurchasePaymentMXN)}`
                : formatMXN(0)}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Result Callout */}
      <div className={`rounded-lg border p-3.5 ${statusStyles.box}`}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            (=) Dinero libre / sobrante real
          </span>
          <span className={`font-mono text-2xl font-bold tabular-nums ${statusStyles.text}`}>
            {bucket.leftoverAfterSimMXN >= 0 ? '' : '−'}
            {formatMXN(Math.abs(bucket.leftoverAfterSimMXN))}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
          <span>
            Antes de simular: <strong className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">{formatMXN(bucket.leftoverBeforeSimMXN)}</strong>
          </span>
          <span className="font-mono tabular-nums">
            Margen libre: {formatPct(bucket.marginPct)}
          </span>
        </div>
        {bucket.simulatedDeferredLaterMXN > 0 && (
          <div className="mt-1.5 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800/70 text-[11px] text-zinc-500">
            Al iniciar promo diferida (+{formatMXN(bucket.simulatedDeferredLaterMXN)}): sobrante{' '}
            <strong className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
              {formatMXN(round2(bucket.leftoverAfterSimMXN - bucket.simulatedDeferredLaterMXN))}
            </strong>
          </div>
        )}
      </div>
    </div>
  );
}

export const ProjectionsPage: React.FC = () => {
  const { db, metrics } = useFinance();
  const isDark = db.settings.theme === 'dark';
  const gridStroke = isDark ? '#27272A' : '#E4E4E7';
  const todayISO = useMemo(() => getMexicoCityTodayISO(), []);
  const futureMonths = useMemo(() => buildFutureMonthOptions(todayISO, 14), [todayISO]);

  const activeCreditCards = useMemo(
    () => db.accounts.filter((a): a is CreditAccount => a.type === 'credit' && a.status === 'active'),
    [db.accounts]
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('solvency');
  const [cashflowView, setCashflowView] = useState<CashflowPeriodView>('quincena');

  // Configurable 3 Scenarios: Conservador, Moderado, Agresivo
  const [scenarioId, setScenarioId] = useState<ProjectionScenarioId>('moderate');
  const [customScenarios, setCustomScenarios] =
    useState<Record<ProjectionScenarioId, ScenarioConfig>>(DEFAULT_SCENARIOS);
  const [showScenarioTweaks, setShowScenarioTweaks] = useState(false);

  // Income drop stress test (0..50%)
  const [incomeDropPct, setIncomeDropPct] = useState(0);

  // Live Draft Purchase Form (simulates immediately as user types + can be stacked into accumulated list!)
  const [draftCardId, setDraftCardId] = useState<string>(() => activeCreditCards[0]?.id ?? '');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftAmount, setDraftAmount] = useState<string>('500');
  const [draftMonths, setDraftMonths] = useState<string>('12');
  const [draftModality, setDraftModality] = useState<SimulatedPurchaseModality>('msi');
  const [draftAnnualRate, setDraftAnnualRate] = useState<string>('28');
  const [draftFeeType, setDraftFeeType] = useState<'pct' | 'fixed'>('pct');
  const [draftFeeValue, setDraftFeeValue] = useState<string>('5');
  const [draftIncludeIVA, setDraftIncludeIVA] = useState(true);
  const [draftIvaPct, setDraftIvaPct] = useState<string>('16');
  const [draftPayUntilEnabled, setDraftPayUntilEnabled] = useState(false);
  const [draftPayUntilDate, setDraftPayUntilDate] = useState<string>(
    () => futureMonths[3]?.key ?? ''
  );
  const [includeDraftLive, setIncludeDraftLive] = useState(true);

  // Accumulated hypothetical purchases (for simulating multiple stacked purchases before deciding)
  const [savedSimPurchases, setSavedSimPurchases] = useState<SimulatedCardPurchaseInput[]>([]);

  // Keep draftCardId synced if credit cards load asynchronously
  useEffect(() => {
    if (!draftCardId && activeCreditCards.length > 0) {
      setDraftCardId(activeCreditCards[0].id);
    } else if (draftCardId && activeCreditCards.length > 0 && !activeCreditCards.some((c) => c.id === draftCardId)) {
      setDraftCardId(activeCreditCards[0].id);
    }
  }, [activeCreditCards, draftCardId]);

  // Simulated extraordinary expenses (Tab 2)
  const [extraExpenses, setExtraExpenses] = useState<SimulatedExtraordinaryExpense[]>([]);
  const [newExtraDesc, setNewExtraDesc] = useState('');
  const [newExtraAmount, setNewExtraAmount] = useState('');
  const [newExtraMonth, setNewExtraMonth] = useState(3);

  // Existing Long-Term Patrimony & Debt Payoff Simulator (Tab 3 — preserved intact)
  const [horizonMonths, setHorizonMonths] = useState(24);
  const [monthlyExtraInvest, setMonthlyExtraInvest] = useState(5000);
  const [monthlyExtraDebtPay, setMonthlyExtraDebtPay] = useState(2500);
  const [expectedAnnualYield, setExpectedAnnualYield] = useState(10.5);
  const [strategy, setStrategy] = useState<'avalanche' | 'snowball'>('avalanche');

  const activeScenario = customScenarios[scenarioId];

  const updateActiveScenarioField = <K extends keyof ScenarioConfig>(
    key: K,
    value: ScenarioConfig[K]
  ) => {
    setCustomScenarios((prev) => ({
      ...prev,
      [scenarioId]: {
        ...prev[scenarioId],
        [key]: value,
      },
    }));
  };

  // Build current live draft object
  const parsedDraftAmount = Math.max(0, Number(draftAmount) || 0);
  const parsedDraftMonths = Math.max(1, Math.min(72, Math.round(Number(draftMonths) || 1)));

  const currentDraftInput: SimulatedCardPurchaseInput = useMemo(
    () => ({
      id: 'live_draft',
      enabled: includeDraftLive && parsedDraftAmount > 0,
      cardId: draftCardId,
      description: draftDescription.trim() || 'Compra simulada',
      amountMXN: round2(parsedDraftAmount),
      months: parsedDraftMonths,
      modality: draftModality,
      annualInterestRate: Math.max(0, Number(draftAnnualRate) || 0),
      feeType: draftFeeType,
      feeValue: Math.max(0, Number(draftFeeValue) || 0),
      includeIVA: draftIncludeIVA,
      ivaPct: Math.max(0, Number(draftIvaPct) || 0),
      payUntilEnabled: draftPayUntilEnabled,
      payUntilDate: draftPayUntilEnabled ? draftPayUntilDate : undefined,
    }),
    [
      includeDraftLive,
      parsedDraftAmount,
      draftCardId,
      draftDescription,
      parsedDraftMonths,
      draftModality,
      draftAnnualRate,
      draftFeeType,
      draftFeeValue,
      draftIncludeIVA,
      draftIvaPct,
      draftPayUntilEnabled,
      draftPayUntilDate,
    ]
  );

  // Combined simulated purchases = saved accumulated purchases + live draft (if active and > 0)
  const allSimulatedPurchases = useMemo(() => {
    const list = [...savedSimPurchases];
    if (currentDraftInput.enabled) {
      list.push(currentDraftInput);
    }
    return list;
  }, [savedSimPurchases, currentDraftInput]);

  // Preview calculation specifically for the current draft form
  const draftPreview = useMemo(() => {
    if (parsedDraftAmount <= 0) return null;
    const nextKey = futureMonths[0]?.key ?? todayISO.slice(0, 7);
    return computeSimulatedPurchaseDetail(
      { ...currentDraftInput, enabled: true },
      activeCreditCards,
      nextKey,
      todayISO
    );
  }, [currentDraftInput, parsedDraftAmount, activeCreditCards, futureMonths, todayISO]);

  // Main 12-month projection & solvency calculation
  const projection = useMemo(
    () =>
      compute12MonthProjectionAndSolvency(db, metrics, {
        scenario: activeScenario,
        incomeDropPct,
        extraordinaryExpenses: extraExpenses,
        newDebt: {
          enabled: false,
          description: '',
          amountMXN: 0,
          months: 12,
          annualInterestRate: 0,
          openingFeeMXN: 0,
          startMonthOffset: 1,
        },
        simulatedPurchases: allSimulatedPurchases,
      }),
    [db, metrics, activeScenario, incomeDropPct, extraExpenses, allSimulatedPurchases]
  );

  const handleAddSimulatedPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedDraftAmount <= 0) return;
    const item: SimulatedCardPurchaseInput = {
      ...currentDraftInput,
      id: generateId('sim'),
      enabled: true,
      description:
        draftDescription.trim() ||
        `Compra ${savedSimPurchases.length + 1} (${parsedDraftMonths}m)`,
    };
    setSavedSimPurchases((prev) => [...prev, item]);
    setDraftDescription('');
    setDraftAmount('');
  };

  const toggleSavedPurchase = (id: string) => {
    setSavedSimPurchases((prev) =>
      prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p))
    );
  };

  const removeSavedPurchase = (id: string) => {
    setSavedSimPurchases((prev) => prev.filter((p) => p.id !== id));
  };

  // Existing long-term patrimony simulation (Tab 3 — preserved intact)
  const patrimonySim = useMemo(() => {
    const startCash = metrics.availableDebitMXN;
    let investments = metrics.totalInvestedMXN;
    let revolvingDebt = metrics.totalRevolvingDebtMXN;
    let msiDebt = metrics.totalMsiDebtMXN;

    const avgMonthlyMsi = metrics.creditCardSummaries.reduce(
      (s, c) => s + c.monthlyInstallmentBurdenMXN,
      0
    );
    const weightedCardRate =
      metrics.creditCardSummaries.length > 0
        ? metrics.creditCardSummaries.reduce((s, c) => s + c.card.ordinaryAnnualRate, 0) /
          metrics.creditCardSummaries.length
        : 45;

    const monthlyYieldRate = expectedAnnualYield / 100 / 12;
    const monthlyCardRate =
      (strategy === 'avalanche' ? weightedCardRate * 0.92 : weightedCardRate) / 100 / 12;

    const points: Array<{
      mes: string;
      patrimonio: number;
      inversiones: number;
      deuda: number;
    }> = [];

    let debtFreeMonth: number | null = revolvingDebt + msiDebt <= 0 ? 0 : null;

    for (let m = 0; m <= horizonMonths; m++) {
      const totalDebt = round2(revolvingDebt + msiDebt);
      const netWorth = round2(startCash + investments - totalDebt);

      points.push({
        mes: m === 0 ? 'Hoy' : `M${m}`,
        patrimonio: netWorth,
        inversiones: round2(investments),
        deuda: totalDebt,
      });

      if (m === horizonMonths) break;

      investments = round2(investments * (1 + monthlyYieldRate) + monthlyExtraInvest);

      const msiPay = Math.min(msiDebt, avgMonthlyMsi > 0 ? avgMonthlyMsi : msiDebt / 6);
      msiDebt = Math.max(0, round2(msiDebt - msiPay));

      if (revolvingDebt > 0) {
        const interest = round2(revolvingDebt * monthlyCardRate);
        const minPay = Math.max(revolvingDebt * 0.05, 500);
        const totalPay = minPay + monthlyExtraDebtPay;
        revolvingDebt = Math.max(0, round2(revolvingDebt + interest - totalPay));
      }

      if (debtFreeMonth === null && revolvingDebt + msiDebt <= 0.01) {
        debtFreeMonth = m + 1;
      }
    }

    const finalPt = points[points.length - 1];
    return {
      points,
      finalNetWorth: finalPt?.patrimonio ?? 0,
      finalInvestments: finalPt?.inversiones ?? 0,
      finalDebt: finalPt?.deuda ?? 0,
      debtFreeMonth,
    };
  }, [
    metrics,
    horizonMonths,
    monthlyExtraInvest,
    monthlyExtraDebtPay,
    expectedAnnualYield,
    strategy,
  ]);

  const handleAddExtraExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(newExtraAmount) || 0;
    if (!newExtraDesc.trim() || amt <= 0) return;
    setExtraExpenses((prev) => [
      ...prev,
      {
        id: generateId('ext'),
        description: newExtraDesc.trim(),
        monthOffset: Math.min(12, Math.max(1, newExtraMonth)),
        amountMXN: round2(amt),
      },
    ]);
    setNewExtraDesc('');
    setNewExtraAmount('');
  };

  const {
    solvency,
    months,
    totals12m,
    cardImpacts,
    simulatedPurchasesComputed,
    totalPngiBeforeMXN,
    totalPngiAfterImmediateMXN,
    totalPngiAfterPeakMXN,
    cashflowBreakdown,
  } = projection;

  const selectedCardSummary = useMemo(
    () => cardImpacts.find((c) => c.cardId === draftCardId) ?? cardImpacts[0] ?? null,
    [cardImpacts, draftCardId]
  );

  const activeImpactedCards = useMemo(
    () => cardImpacts.filter((c) => c.simulatedPurchasesCount > 0),
    [cardImpacts]
  );

  const verdictStyle =
    solvency.verdict === 'viable'
      ? {
          border: 'border-emerald-500/35 bg-emerald-500/5',
          icon: <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />,
          title: 'text-emerald-700 dark:text-emerald-300',
        }
      : solvency.verdict === 'caution'
        ? {
            border: 'border-amber-500/35 bg-amber-500/5',
            icon: <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />,
            title: 'text-amber-700 dark:text-amber-300',
          }
        : {
            border: 'border-red-500/35 bg-red-500/5',
            icon: <ShieldAlert className="h-5 w-5 text-red-500 shrink-0" />,
            title: 'text-red-700 dark:text-red-300',
          };

  const cashflowChartData = useMemo(
    () =>
      months.map((m) => ({
        mes: m.monthLabel,
        ingresos: round2(m.ingresos + m.vencimientosInversion),
        gastosFijos: m.gastosFijosYRecurrentes,
        pngiBase: m.pngiBaseTarjetas,
        compraSimulada: round2(m.nuevaDeudaMensual + m.gastosExtraordinarios),
        sobranteMes: m.flujoNetoSimulado,
        liquidezBase: m.liquidezBase,
        liquidezSimulada: m.liquidezSimulada,
      })),
    [months]
  );

  const stacked12mBuckets = useMemo(() => {
    const firstKey = months[0]?.monthKey;
    const lastKey = months[months.length - 1]?.monthKey;
    if (!firstKey || !lastKey) return [];
    return computeMonthlyStackedInstallments(db.installmentPlans, db.accounts, {
      onlyPending: true,
      fromMonthKey: firstKey,
    }).filter((b) => b.monthKey <= lastKey);
  }, [db.installmentPlans, db.accounts, months]);

  return (
    <div className="space-y-6">
      {/* Top Bar: Tabs + Scenario Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setActiveTab('solvency')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'solvency'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Simulador de endeudamiento
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cashflow12m')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'cashflow12m'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" />
            Flujo proyectado 12 meses
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('patrimony')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'patrimony'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            Patrimonio y liquidación
          </button>
        </div>

        {activeTab !== 'patrimony' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
              {(['conservative', 'moderate', 'aggressive'] as ProjectionScenarioId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScenarioId(id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    scenarioId === id
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {customScenarios[id].label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowScenarioTweaks((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Ajustar escenario
            </button>
          </div>
        )}
      </div>

      {/* Expandable Scenario & Stress Parameters */}
      {activeTab !== 'patrimony' && showScenarioTweaks && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Parámetros del escenario {activeScenario.label} y prueba de estrés
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomScenarios((prev) => ({
                  ...prev,
                  [scenarioId]: DEFAULT_SCENARIOS[scenarioId],
                }));
                setIncomeDropPct(0);
              }}
              className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Restaurar valores por defecto
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Factor ingresos</span>
                <span className="font-mono font-semibold tabular-nums">{activeScenario.incomeFactorPct}%</span>
              </div>
              <input
                type="range"
                min={70}
                max={130}
                step={1}
                value={activeScenario.incomeFactorPct}
                onChange={(e) => updateActiveScenarioField('incomeFactorPct', Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Caída estrés ingreso</span>
                <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  −{incomeDropPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={5}
                value={incomeDropPct}
                onChange={(e) => setIncomeDropPct(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Ajuste gastos</span>
                <span className="font-mono font-semibold tabular-nums">
                  {activeScenario.expenseAdjustmentPct >= 0 ? '+' : ''}
                  {activeScenario.expenseAdjustmentPct}%
                </span>
              </div>
              <input
                type="range"
                min={-10}
                max={25}
                step={1}
                value={activeScenario.expenseAdjustmentPct}
                onChange={(e) =>
                  updateActiveScenarioField('expenseAdjustmentPct', Number(e.target.value))
                }
                className="w-full accent-emerald-600"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Fondo emergencia</span>
                <span className="font-mono font-semibold tabular-nums">
                  {activeScenario.emergencyFundMonths} meses
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={activeScenario.emergencyFundMonths}
                onChange={(e) =>
                  updateActiveScenarioField('emergencyFundMonths', Number(e.target.value))
                }
                className="w-full accent-emerald-600"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Tope deuda / ingreso</span>
                <span className="font-mono font-semibold tabular-nums">
                  {activeScenario.maxDebtToIncomePct}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={50}
                step={1}
                value={activeScenario.maxDebtToIncomePct}
                onChange={(e) =>
                  updateActiveScenarioField('maxDebtToIncomePct', Number(e.target.value))
                }
                className="w-full accent-emerald-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: SIMULADOR DE COMPRA CON TARJETA, PNGI Y SOBRANTE REAL      */}
      {/* ================================================================= */}
      {activeTab === 'solvency' && (
        <div className="space-y-6">
          {/* 1 & 2: Credit Card Purchase Simulator Form + PNGI Before vs After */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT (7 cols): Form + Accumulated Hypothetical Purchases */}
            <div className="xl:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CreditCard className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Simulación de compra con tarjeta de crédito
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Evalúa el impacto exacto en tu PNGI, crédito disponible y sobrante antes de comprar
                    </p>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={includeDraftLive}
                    onChange={(e) => setIncludeDraftLive(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  Simular en vivo
                </label>
              </div>

              <form onSubmit={handleAddSimulatedPurchase} className="space-y-4 text-xs">
                {/* Credit Card Selector */}
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Tarjeta de crédito
                  </label>
                  {activeCreditCards.length > 0 ? (
                    <>
                      <select
                        value={draftCardId}
                        onChange={(e) => setDraftCardId(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      >
                        {cardImpacts.map((ci) => (
                          <option key={ci.cardId} value={ci.cardId}>
                            {ci.cardName} ({ci.bank}) — Disp. {formatMXN(ci.currentAvailableCreditMXN)} · Corte día {ci.cutoffDay} / Pago día {ci.paymentDueDay}
                          </option>
                        ))}
                      </select>
                      {selectedCardSummary && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500">
                          <span>
                            Disponible hoy:{' '}
                            <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatMXN(selectedCardSummary.currentAvailableCreditMXN)}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Próximo corte: <span className="font-mono">{formatDateES(selectedCardSummary.nextCutoffDate)}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Fecha límite de pago: <span className="font-mono">{formatDateES(selectedCardSummary.nextPaymentDueDate)}</span>
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2.5 text-zinc-500">
                      No tienes tarjetas de crédito registradas; simulando como compra general a crédito.
                    </div>
                  )}
                </div>

                {/* Concept, Amount & Term */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-5">
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Concepto (opcional)
                    </label>
                    <input
                      type="text"
                      value={draftDescription}
                      onChange={(e) => setDraftDescription(e.target.value)}
                      placeholder="Ej. Tenis, Laptop, Viaje"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Monto de compra (MXN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={draftAmount}
                      onChange={(e) => setDraftAmount(e.target.value)}
                      placeholder="500"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Plazo (meses)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="72"
                      step="1"
                      value={draftMonths}
                      onChange={(e) => setDraftMonths(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Quick Term Buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-zinc-500 mr-1">Plazos frecuentes:</span>
                  {QUICK_TERMS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setDraftMonths(String(term))}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                        parsedDraftMonths === term
                          ? 'bg-emerald-600 text-white font-semibold'
                          : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-600 dark:text-zinc-400 hover:border-emerald-500'
                      }`}
                    >
                      {term === 1 ? '1 pago' : `${term}m`}
                    </button>
                  ))}
                </div>

                {/* Modality Selector */}
                <div className="space-y-3">
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300">
                    Modalidad de pago
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-1 border border-zinc-200 dark:border-zinc-800">
                    {(
                      [
                        { id: 'msi', label: 'MSI 0%' },
                        { id: 'interest', label: 'Con intereses' },
                        { id: 'fee_iva', label: 'Comisión + IVA' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDraftModality(m.id)}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          draftModality === m.id
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {draftModality === 'interest' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-zinc-500 mb-1">Tasa anual ordinaria (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="150"
                          step="0.5"
                          value={draftAnnualRate}
                          onChange={(e) => setDraftAnnualRate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div className="flex items-end text-[11px] text-zinc-500 pb-2">
                        Cálculo con amortización francesa sobre saldo insoluto.
                      </div>
                    </div>
                  )}

                  {draftModality === 'fee_iva' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                      <div>
                        <label className="block text-zinc-500 mb-1">Tipo comisión</label>
                        <select
                          value={draftFeeType}
                          onChange={(e) => setDraftFeeType(e.target.value as 'pct' | 'fixed')}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 text-xs"
                        >
                          <option value="pct">Porcentaje (%)</option>
                          <option value="fixed">Monto fijo ($)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-500 mb-1">
                          {draftFeeType === 'pct' ? 'Comisión (%)' : 'Comisión (MXN)'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={draftFeeValue}
                          onChange={(e) => setDraftFeeValue(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-500 mb-1">IVA (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          step="1"
                          disabled={!draftIncludeIVA}
                          value={draftIvaPct}
                          onChange={(e) => setDraftIvaPct(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums disabled:opacity-40"
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftIncludeIVA}
                            onChange={(e) => setDraftIncludeIVA(e.target.checked)}
                            className="h-4 w-4 accent-emerald-600"
                          />
                          Sumar IVA
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional "Pagar hasta [mes/fecha]" Deferred Promo */}
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPayUntilEnabled}
                      onChange={(e) => setDraftPayUntilEnabled(e.target.checked)}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    <CalendarClock className="h-3.5 w-3.5 text-emerald-500" />
                    Promoción diferida opcional (“Pagar hasta [mes/fecha]”)
                  </label>

                  {draftPayUntilEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6">
                      <div>
                        <label className="block text-zinc-500 mb-1">Mes de primer cobro</label>
                        <select
                          value={draftPayUntilDate.slice(0, 7)}
                          onChange={(e) => setDraftPayUntilDate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs"
                        >
                          {futureMonths.map((fm) => (
                            <option key={fm.key} value={fm.key}>
                              Pagar hasta {fm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-end pb-2 text-[11px] text-zinc-500">
                        Se difiere el inicio de las cuotas hasta ese mes en tu proyección a 12 meses.
                      </div>
                    </div>
                  )}
                </div>

                {/* Live Draft Preview + Accumulate Button */}
                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div>
                      <div className="text-[11px] text-zinc-500">Cuota mensual</div>
                      <div className="font-mono text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {draftPreview ? `${formatMXN(draftPreview.monthlyPaymentMXN)}/mes` : '$0.00/mes'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Costo fin. / IVA</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                        {draftPreview ? formatMXN(draftPreview.totalFinancialCostMXN) : '$0.00'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Total a pagar</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {draftPreview ? formatMXN(draftPreview.totalPayableMXN) : '$0.00'}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={parsedDraftAmount <= 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Acumular otra compra
                  </button>
                </div>
              </form>

              {/* Accumulated Hypothetical Purchases List */}
              {savedSimPurchases.length > 0 && (
                <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Compras hipotéticas acumuladas ({savedSimPurchases.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSavedSimPurchases([])}
                      className="text-[11px] text-zinc-500 hover:text-red-500"
                    >
                      Limpiar lista
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                    {savedSimPurchases.map((item) => {
                      const comp = simulatedPurchasesComputed.find((c) => c.input.id === item.id);
                      const cardName =
                        activeCreditCards.find((c) => c.id === item.cardId)?.name ?? 'Tarjeta';
                      const modalityText =
                        item.modality === 'msi'
                          ? 'MSI 0%'
                          : item.modality === 'interest'
                            ? `${item.annualInterestRate}% anual`
                            : `Comisión + IVA`;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-3 py-2.5 text-xs ${
                            !item.enabled ? 'opacity-50' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={item.enabled}
                              onChange={() => toggleSavedPurchase(item.id)}
                              className="h-4 w-4 accent-emerald-600 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                {item.description}
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate">
                                {cardName} · {formatMXN(item.amountMXN)} · {item.months}m · {modalityText}
                                {comp?.payUntilLabel ? ` · ${comp.payUntilLabel}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {comp ? `+${formatMXN(comp.monthlyPaymentMXN)}/mes` : 'Inactiva'}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeSavedPurchase(item.id)}
                              aria-label="Eliminar compra simulada"
                              className="rounded-md p-1 text-zinc-500 hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT (5 cols): PNGI Antes vs Después + Crédito Disponible Restante */}
            <div className="xl:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
              <div className="pb-3 border-b border-zinc-200 dark:border-zinc-800">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Impacto en PNGI: Antes vs. Después
                </h2>
                <p className="text-xs text-zinc-500">
                  {selectedCardSummary
                    ? `${selectedCardSummary.cardName} (${selectedCardSummary.bank}) · Próximo pago ${formatDateES(selectedCardSummary.nextPaymentDueDate)}`
                    : 'Consolidado de tarjetas de crédito'}
                </p>
              </div>

              {selectedCardSummary ? (
                <div className="space-y-5">
                  {/* Side-by-side PNGI Comparison */}
                  <div className="grid grid-cols-1 sm:grid-cols-11 gap-3 items-center">
                    <div className="sm:col-span-5 space-y-1">
                      <div className="text-[11px] text-zinc-500">PNGI actual (próximo corte)</div>
                      <div className="font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(selectedCardSummary.currentPngiMXN)}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        MSI {formatMXN(selectedCardSummary.currentMsiMonthlyMXN, true)} · Rev.{' '}
                        {formatMXN(selectedCardSummary.currentRevolvingMXN, true)}
                        {selectedCardSummary.currentAnnualFeeMXN > 0
                          ? ` · Anual. ${formatMXN(selectedCardSummary.currentAnnualFeeMXN, true)}`
                          : ''}
                      </div>
                    </div>

                    <div className="hidden sm:flex sm:col-span-1 justify-center text-zinc-400">
                      <ArrowRight className="h-4 w-4" />
                    </div>

                    <div className="sm:col-span-5 space-y-1">
                      <div className="text-[11px] text-zinc-500">Nuevo PNGI proyectado</div>
                      <div className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(selectedCardSummary.newPngiImmediateMXN)}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-amber-600 dark:text-amber-400">
                        {selectedCardSummary.simulatedImmediateMonthlyMXN > 0
                          ? `+${formatMXN(selectedCardSummary.simulatedImmediateMonthlyMXN)}/mes en próximo corte`
                          : selectedCardSummary.simulatedDeferredMonthlyMXN > 0
                            ? 'Sin cargo en próximo corte (diferido)'
                            : 'Sin incremento simulado'}
                      </div>
                    </div>
                  </div>

                  {/* Deferred Promo Future PNGI Notice */}
                  {selectedCardSummary.simulatedDeferredMonthlyMXN > 0 && (
                    <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-700 dark:text-zinc-300">
                          PNGI al iniciar promo “Pagar hasta…”
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                          {formatMXN(selectedCardSummary.newPngiWithDeferredMXN)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        Suma +{formatMXN(selectedCardSummary.simulatedDeferredMonthlyMXN)}/mes a partir del mes diferido elegido.
                      </div>
                    </div>
                  )}

                  {/* Remaining Credit Limit & Utilization Bar */}
                  <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        Crédito disponible tras la compra
                      </span>
                      <span
                        className={`font-mono text-lg font-semibold tabular-nums ${
                          selectedCardSummary.exceedsLimit
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-zinc-900 dark:text-zinc-100'
                        }`}
                      >
                        {formatMXN(selectedCardSummary.remainingAvailableCreditMXN)}
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          selectedCardSummary.exceedsLimit || selectedCardSummary.newUtilizationPct >= 80
                            ? 'bg-red-500'
                            : selectedCardSummary.newUtilizationPct >= 50
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, selectedCardSummary.newUtilizationPct))}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <span>
                        Utilización:{' '}
                        <strong className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                          {formatPct(selectedCardSummary.currentUtilizationPct)} →{' '}
                          {formatPct(selectedCardSummary.newUtilizationPct)}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums">
                        Límite: {formatMXN(selectedCardSummary.creditLimitMXN, true)}
                      </span>
                    </div>

                    {selectedCardSummary.exceedsLimit && (
                      <div className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 pt-1">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        <span>La compra excede tu línea disponible actual en esta tarjeta.</span>
                      </div>
                    )}
                  </div>

                  {/* Consolidated All-Cards PNGI Summary */}
                  <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500">PNGI total todas tus tarjetas (actual)</span>
                      <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(totalPngiBeforeMXN)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        PNGI total todas tus tarjetas (simulado)
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(totalPngiAfterImmediateMXN)}
                      </span>
                    </div>
                    {totalPngiAfterPeakMXN > totalPngiAfterImmediateMXN && (
                      <div className="flex items-center justify-between text-[11px] text-zinc-500">
                        <span>PNGI pico (al activarse compras diferidas)</span>
                        <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                          {formatMXN(totalPngiAfterPeakMXN)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Multi-Card Breakdown if purchases span >1 card */}
                  {activeImpactedCards.length > 1 && (
                    <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 text-[11px]">
                      <div className="font-medium text-zinc-700 dark:text-zinc-300">
                        Desglose por tarjeta impactada ({activeImpactedCards.length})
                      </div>
                      {activeImpactedCards.map((c) => (
                        <div key={c.cardId} className="flex items-center justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                          <span className="truncate">{c.cardName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {formatMXN(c.currentPngiMXN)} →{' '}
                            <strong className="text-zinc-900 dark:text-zinc-100">
                              {formatMXN(c.newPngiImmediateMXN)}
                            </strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 text-xs text-zinc-500">
                  <p>
                    Registra una tarjeta de crédito en la sección <strong>Cuentas y Tarjetas</strong>{' '}
                    para ver el cálculo exacto de PNGI y crédito disponible por tarjeta.
                  </p>
                  <div className="flex items-center justify-between pt-3 border-t border-zinc-200 dark:border-zinc-800">
                    <span>Cuota mensual simulada</span>
                    <span className="font-mono text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      +{formatMXN(solvency.newDebtMonthlyPaymentMXN)}/mes
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 3: Impacto en Quincena y Mes (¿Cuánto dinero me sobrará?) */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-emerald-500" />
                  <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    ¿Cuánto dinero me sobrará?
                  </h3>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {cashflowBreakdown.incomeSourceNote}
                </p>
              </div>

              {/* Selector: Por Quincena vs Por Mes */}
              <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCashflowView('quincena')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    cashflowView === 'quincena'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  Por Quincena (1ra y 2da quincena)
                </button>
                <button
                  type="button"
                  onClick={() => setCashflowView('mes')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    cashflowView === 'mes'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  Por Mes
                </button>
              </div>
            </div>

            {cashflowView === 'quincena' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <CashflowWaterfallCard bucket={cashflowBreakdown.quincena1} />
                  <CashflowWaterfallCard bucket={cashflowBreakdown.quincena2} />
                </div>

                {/* Consolidated Quick Reference Strip */}
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div>
                      <span className="text-zinc-500">Sobrante mensual total: </span>
                      <strong
                        className={`font-mono tabular-nums ${
                          cashflowBreakdown.monthly.leftoverAfterSimMXN >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatMXN(cashflowBreakdown.monthly.leftoverAfterSimMXN)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-zinc-500">Promedio libre por quincena: </span>
                      <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cashflowBreakdown.averagePerQuincenaAfterSimMXN)}
                      </strong>
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Las tarjetas se asignan a la quincena de su fecha límite de pago (días 1–15 vs 16–31).
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-7 flex flex-col">
                  <CashflowWaterfallCard bucket={cashflowBreakdown.monthly} highlighted />
                </div>
                <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Capacidad máxima segura hoy
                    </h4>
                    <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 text-xs">
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-zinc-500">Cuota adicional segura máx.</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatMXN(solvency.maxSafeMonthlyPaymentMXN)}/mes
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-zinc-500">Compra segura a {parsedDraftMonths}m</span>
                        <span className="font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                          {formatMXN(solvency.maxSafeLumpSumAtTermMXN)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-zinc-500">Contado sin tocar fondo emergencia</span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(solvency.maxSafeOneTimeCashSpendMXN)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-zinc-500">Endeudamiento sobre ingreso</span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatPct(solvency.currentDebtToIncomePct)} → {formatPct(solvency.simulatedDebtToIncomePct)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    Promedio por quincena tras esta simulación:{' '}
                    <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(cashflowBreakdown.averagePerQuincenaAfterSimMXN)}
                    </strong>
                    /quincena.
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Compact Solvency Verdict Banner */}
          <div className={`rounded-xl border p-4 space-y-3 ${verdictStyle.border}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 max-w-3xl">
                {verdictStyle.icon}
                <div>
                  <h3 className={`text-sm font-semibold ${verdictStyle.title}`}>
                    {solvency.verdictTitle}
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {solvency.verdictSummary}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('cashflow12m')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-emerald-500 whitespace-nowrap"
              >
                Ver tabla mes a mes (12m)
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {(solvency.reasons.length > 0 || solvency.warnings.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2 border-t border-zinc-200/70 dark:border-zinc-800/70">
                {solvency.reasons.length > 0 && (
                  <div className="space-y-1">
                    {solvency.reasons.map((r, i) => (
                      <div key={i} className="text-emerald-700 dark:text-emerald-300">
                        • {r}
                      </div>
                    ))}
                  </div>
                )}
                {solvency.warnings.length > 0 && (
                  <div className="space-y-1">
                    {solvency.warnings.map((w, i) => (
                      <div key={i} className="text-amber-700 dark:text-amber-300">
                        • {w}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PROYECCIÓN MES A MES (12 MESES) CON COMPRA SIMULADA        */}
      {/* ================================================================= */}
      {activeTab === 'cashflow12m' && (
        <div className="space-y-6">
          {/* 12m Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Ingresos proyectados 12m</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(totals12m.ingresos)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Prom. {formatMXN(round2(totals12m.ingresos / 12), true)}/mes
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">PNGI total tarjetas 12m</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatMXN(totals12m.pngiTotalConSimulacion)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Base {formatMXN(round2(totals12m.msi + totals12m.deudaRevolvente + totals12m.anualidadesTarjetas), true)} · Sim.{' '}
                {formatMXN(totals12m.nuevaDeuda, true)}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Sobrante libre acumulado 12m</div>
              <div
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  totals12m.flujoNetoSimulado >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {totals12m.flujoNetoSimulado >= 0 ? '+' : ''}
                {formatMXN(totals12m.flujoNetoSimulado)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Prom. {formatMXN(round2(totals12m.flujoNetoSimulado / 24), true)}/quincena
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Liquidez proyectada mes 12</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(totals12m.liquidezFinalSimulada)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Sin simulación: {formatMXN(totals12m.liquidezFinalBase, true)}
              </div>
            </div>
          </div>

          {/* 12-Month Chart: Ingresos vs Gastos Fijos, PNGI Tarjetas y Sobrante Libre */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Proyección mes a mes (12 meses) con compras simuladas
                </h3>
                <p className="text-xs text-zinc-500">
                  Incluye promos vigentes, vencimiento de MSI que terminan, anualidades en su mes de corte y tus simulaciones activas ({simulatedPurchasesComputed.length})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('solvency')}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
              >
                Ajustar compras simuladas
              </button>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={cashflowChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="mes"
                    tick={{ fill: '#71717A', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#71717A', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatMXN(v, true)}
                    width={72}
                  />
                  <Tooltip
                    formatter={(val) => formatMXN(Number(val) || 0)}
                    contentStyle={{
                      backgroundColor: isDark ? '#121215' : '#FFFFFF',
                      borderColor: isDark ? '#27272A' : '#E4E4E7',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="#EF4444" strokeOpacity={0.5} />
                  <Bar
                    dataKey="gastosFijos"
                    name="Gastos fijos"
                    stackId="out"
                    fill="#71717A"
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="pngiBase"
                    name="PNGI tarjetas actual"
                    stackId="out"
                    fill="#6366F1"
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="compraSimulada"
                    name="Compra simulada + Extraord."
                    stackId="out"
                    fill="#F59E0B"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                  />
                  <Line
                    type="monotone"
                    dataKey="ingresos"
                    name="Ingresos"
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="sobranteMes"
                    name="Sobrante libre del mes"
                    stroke="#10B981"
                    strokeWidth={2.4}
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 12-Month Breakdown Table: Ingresos, PNGI Total Tarjetas, Gastos Fijos, Sobrante Mes & Quincena */}
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Mes</th>
                  <th className="px-4 py-3 font-medium text-right">Ingresos</th>
                  <th className="px-4 py-3 font-medium text-right">Gastos fijos</th>
                  <th className="px-4 py-3 font-medium text-right">PNGI total tarjetas</th>
                  <th className="px-4 py-3 font-medium text-right">Sobrante libre (Mes)</th>
                  <th className="px-4 py-3 font-medium text-right">Sobrante / Quincena</th>
                  <th className="px-4 py-3 font-medium text-right">Liquidez acum.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {months.map((m) => {
                  const totalIncome = round2(m.ingresos + m.vencimientosInversion);
                  const totalFixed = round2(m.gastosFijosYRecurrentes + m.gastosExtraordinarios);
                  return (
                    <tr key={m.monthKey} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          M{m.monthOffset} · {m.monthLabel}
                        </div>
                        {(m.anualidadesTarjetas > 0 || m.endingPlansCount > 0) && (
                          <div className="text-[10px] text-zinc-500">
                            {m.anualidadesTarjetas > 0
                              ? `Anualidad ${formatMXN(m.anualidadesTarjetas, true)}`
                              : ''}
                            {m.anualidadesTarjetas > 0 && m.endingPlansCount > 0 ? ' · ' : ''}
                            {m.endingPlansCount > 0
                              ? `Termina ${m.endingPlansCount} ${m.endingPlansCount === 1 ? 'promo' : 'promos'}`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        <div>{formatMXN(totalIncome)}</div>
                        {m.vencimientosInversion > 0 && (
                          <div className="font-sans text-[10px] text-sky-600 dark:text-sky-400">
                            Incl. venc. inv. {formatMXN(m.vencimientosInversion, true)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        <div>{formatMXN(totalFixed)}</div>
                        {m.gastosExtraordinarios > 0 && (
                          <div className="font-sans text-[10px] text-amber-600 dark:text-amber-400">
                            Incl. extraord. {formatMXN(m.gastosExtraordinarios, true)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <div className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {formatMXN(m.pngiTotalConSimulacion)}
                        </div>
                        <div className="font-sans text-[10px] text-zinc-500">
                          Base {formatMXN(m.pngiBaseTarjetas, true)}
                          {m.nuevaDeudaMensual > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {' '}
                              + Sim. {formatMXN(m.nuevaDeudaMensual, true)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          m.flujoNetoSimulado >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.flujoNetoSimulado >= 0 ? '+' : ''}
                        {formatMXN(m.flujoNetoSimulado)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-medium tabular-nums ${
                          m.sobrantePorQuincena >= 0
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.sobrantePorQuincena >= 0 ? '+' : ''}
                        {formatMXN(m.sobrantePorQuincena)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          m.liquidezSimulada >= 0
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatMXN(m.liquidezSimulada)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Extraordinary Expenses Manager */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Gastos extraordinarios simulados (opcional)
              </h3>
              <p className="text-xs text-zinc-500">
                Agrega imprevistos, vacaciones, tenencia o seguros anuales en el mes que desees evaluar
              </p>
            </div>
            <form
              onSubmit={handleAddExtraExpense}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-500 mb-1">Concepto extraordinario</label>
                <input
                  type="text"
                  value={newExtraDesc}
                  onChange={(e) => setNewExtraDesc(e.target.value)}
                  placeholder="Ej. Seguro anual auto, tenencia, viaje"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Monto (MXN)</label>
                  <input
                    type="number"
                    min="1"
                    step="100"
                    value={newExtraAmount}
                    onChange={(e) => setNewExtraAmount(e.target.value)}
                    placeholder="15000"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Mes</label>
                  <select
                    value={newExtraMonth}
                    onChange={(e) => setNewExtraMonth(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-2 font-mono text-xs"
                  >
                    {months.map((m) => (
                      <option key={m.monthOffset} value={m.monthOffset}>
                        M{m.monthOffset} ({m.monthLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar evento
              </button>
            </form>

            {extraExpenses.length > 0 && (
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 border-t border-zinc-200 dark:border-zinc-800 pt-2">
                {extraExpenses.map((ex) => {
                  const mSpec = months.find((m) => m.monthOffset === ex.monthOffset);
                  return (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {ex.description}
                        </span>{' '}
                        <span className="text-zinc-500">
                          · M{ex.monthOffset} ({mSpec?.monthLabel})
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                          {formatMXN(ex.amountMXN)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraExpenses((prev) => prev.filter((item) => item.id !== ex.id))
                          }
                          aria-label="Eliminar gasto extraordinario"
                          className="rounded-md p-1 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Stacked Overlapping Plans Breakdown across the 12-Month Window */}
          {stacked12mBuckets.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Desglose de empalme de planes y promociones vigentes (próximos 12 meses)
                </h3>
                <p className="text-xs text-zinc-500">
                  Cada compra a plazos o promoción diferida que coincide en cada mes y el total acumulado
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {stacked12mBuckets.map((bucket) => (
                  <div
                    key={bucket.monthKey}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/60 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-200/70 dark:border-zinc-800/70">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {bucket.monthFullLabel}{' '}
                        <span className="font-normal text-zinc-500">
                          ({bucket.plansCount} {bucket.plansCount === 1 ? 'plan' : 'planes'})
                        </span>
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                        {formatMXN(bucket.pendingAmountMXN)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {bucket.items.map((item) => (
                        <div
                          key={`${bucket.monthKey}_${item.planId}_${item.installmentNumber}`}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0 truncate text-zinc-700 dark:text-zinc-300">
                            {item.description}{' '}
                            <span className="text-zinc-500">
                              ({item.cardName} · {item.installmentNumber}/{item.totalMonths} ·{' '}
                              {formatDateES(item.dueDate)})
                            </span>
                          </div>
                          <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100 shrink-0">
                            {formatMXN(item.amountMXN)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: EXISTING PATRIMONY & DEBT PAYOFF SIMULATOR (INTACT)        */}
      {/* ================================================================= */}
      {activeTab === 'patrimony' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Simulador patrimonial y liquidación de deuda
                </h2>
                <p className="text-xs text-zinc-500">
                  Ajusta tus aportaciones mensuales e interés esperado partiendo de tus saldos reales
                  actuales
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-1 border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setStrategy('avalanche')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    strategy === 'avalanche'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Avalancha (mayor tasa)
                </button>
                <button
                  type="button"
                  onClick={() => setStrategy('snowball')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    strategy === 'snowball'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Bola de nieve (menor saldo)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-zinc-500">Horizonte</span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {horizonMonths} meses
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={60}
                  step={6}
                  value={horizonMonths}
                  onChange={(e) => setHorizonMonths(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-zinc-500">Inversión mensual</span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(monthlyExtraInvest)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={50000}
                  step={500}
                  value={monthlyExtraInvest}
                  onChange={(e) => setMonthlyExtraInvest(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-zinc-500">Abono extra a deuda</span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(monthlyExtraDebtPay)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30000}
                  step={500}
                  value={monthlyExtraDebtPay}
                  onChange={(e) => setMonthlyExtraDebtPay(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-zinc-500">Rendimiento anual est.</span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatPct(expectedAnnualYield, 1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={18}
                  step={0.5}
                  value={expectedAnnualYield}
                  onChange={(e) => setExpectedAnnualYield(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Patrimonio proyectado (M{horizonMonths})</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(patrimonySim.finalNetWorth)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Inversiones proyectadas</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {formatMXN(patrimonySim.finalInvestments)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Deuda remanente al mes {horizonMonths}</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(patrimonySim.finalDebt)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Libertad de deuda estimada</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {patrimonySim.debtFreeMonth === 0
                  ? 'Sin deuda actual'
                  : patrimonySim.debtFreeMonth
                    ? `En ${patrimonySim.debtFreeMonth} meses`
                    : `> ${horizonMonths} meses`}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-4">
              Trayectoria proyectada a {horizonMonths} meses
            </h3>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={patrimonySim.points}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="simNet" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="mes"
                    tick={{ fill: '#71717A', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#71717A', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatMXN(v, true)}
                    width={72}
                  />
                  <Tooltip
                    formatter={(val) => formatMXN(Number(val) || 0)}
                    contentStyle={{
                      backgroundColor: isDark ? '#121215' : '#FFFFFF',
                      borderColor: isDark ? '#27272A' : '#E4E4E7',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="patrimonio"
                    name="Patrimonio neto"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#simNet)"
                  />
                  <Area
                    type="monotone"
                    dataKey="inversiones"
                    name="Portafolio inversión"
                    stroke="#0EA5E9"
                    strokeWidth={1.8}
                    fill="none"
                  />
                  <Area
                    type="monotone"
                    dataKey="deuda"
                    name="Deuda total"
                    stroke="#F43F5E"
                    strokeWidth={1.8}
                    fill="none"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
