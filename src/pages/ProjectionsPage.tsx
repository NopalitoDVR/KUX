import React, { useMemo, useState } from 'react';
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
  HelpCircle,
  TrendingUp,
  Calculator,
  CalendarRange,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  compute12MonthProjectionAndSolvency,
  DEFAULT_SCENARIOS,
  ProjectionScenarioId,
  ScenarioConfig,
  SimulatedExtraordinaryExpense,
} from '../engine/projections';
import { computeMonthlyStackedInstallments } from '../engine/installments';
import { formatDateES, formatMXN, formatPct, generateId, round2 } from '../utils/format';

type ActiveTab = 'solvency' | 'cashflow12m' | 'patrimony';
type QuickQuestionId = 'can_afford' | 'how_much_safe' | 'income_drop' | 'extra_expense' | null;

export const ProjectionsPage: React.FC = () => {
  const { db, metrics } = useFinance();
  const isDark = db.settings.theme === 'dark';
  const gridStroke = isDark ? '#27272A' : '#E4E4E7';

  const [activeTab, setActiveTab] = useState<ActiveTab>('solvency');

  // Configurable 3 Scenarios: Conservador, Moderado, Agresivo
  const [scenarioId, setScenarioId] = useState<ProjectionScenarioId>('moderate');
  const [customScenarios, setCustomScenarios] =
    useState<Record<ProjectionScenarioId, ScenarioConfig>>(DEFAULT_SCENARIOS);
  const [showScenarioTweaks, setShowScenarioTweaks] = useState(false);

  // Quick interactive question highlight
  const [activeQuestion, setActiveQuestion] = useState<QuickQuestionId>('can_afford');

  // New Purchase / Debt Simulator Inputs (default: $20,000 a 12 meses)
  const [debtEnabled, setDebtEnabled] = useState(true);
  const [debtDesc, setDebtDesc] = useState('Compra financiada (Ej. Laptop / Viaje)');
  const [debtAmount, setDebtAmount] = useState(20000);
  const [debtMonths, setDebtMonths] = useState(12);
  const [debtAnnualRate, setDebtAnnualRate] = useState(0);
  const [debtOpeningFee, setDebtOpeningFee] = useState(0);
  const [debtStartMonth, setDebtStartMonth] = useState(1);

  // Income drop stress test (0..60%)
  const [incomeDropPct, setIncomeDropPct] = useState(0);

  // Simulated extraordinary expenses
  const [extraExpenses, setExtraExpenses] = useState<SimulatedExtraordinaryExpense[]>([]);
  const [newExtraDesc, setNewExtraDesc] = useState('');
  const [newExtraAmount, setNewExtraAmount] = useState('');
  const [newExtraMonth, setNewExtraMonth] = useState(3);

  // Existing Long-Term Patrimony & Debt Payoff Simulator (Avalanche / Snowball) — preserved intact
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

  const projection = useMemo(
    () =>
      compute12MonthProjectionAndSolvency(db, metrics, {
        scenario: activeScenario,
        incomeDropPct,
        extraordinaryExpenses: extraExpenses,
        newDebt: {
          enabled: debtEnabled,
          description: debtDesc,
          amountMXN: debtAmount,
          months: debtMonths,
          annualInterestRate: debtAnnualRate,
          openingFeeMXN: debtOpeningFee,
          startMonthOffset: debtStartMonth,
        },
      }),
    [
      db,
      metrics,
      activeScenario,
      incomeDropPct,
      extraExpenses,
      debtEnabled,
      debtDesc,
      debtAmount,
      debtMonths,
      debtAnnualRate,
      debtOpeningFee,
      debtStartMonth,
    ]
  );

  // Existing long-term patrimony simulation (intact)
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

  const applyQuickQuestion = (q: QuickQuestionId) => {
    setActiveQuestion(q);
    if (q === 'can_afford') {
      setDebtEnabled(true);
      if (debtAmount <= 0) setDebtAmount(20000);
      setIncomeDropPct(0);
    } else if (q === 'how_much_safe') {
      setDebtEnabled(true);
      setIncomeDropPct(0);
    } else if (q === 'income_drop') {
      setIncomeDropPct((prev) => (prev > 0 ? prev : 20));
    } else if (q === 'extra_expense') {
      if (extraExpenses.length === 0) {
        setExtraExpenses([
          {
            id: generateId('ext'),
            description: 'Gasto extraordinario simulado (imprevisto médico / auto)',
            monthOffset: 2,
            amountMXN: 18000,
          },
        ]);
      }
    }
  };

  const { solvency, months, totals12m } = projection;

  const verdictStyle =
    solvency.verdict === 'viable'
      ? {
          border: 'border-emerald-500/40 bg-emerald-500/5',
          icon: <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />,
          title: 'text-emerald-700 dark:text-emerald-300',
        }
      : solvency.verdict === 'caution'
        ? {
            border: 'border-amber-500/40 bg-amber-500/5',
            icon: <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />,
            title: 'text-amber-700 dark:text-amber-300',
          }
        : {
            border: 'border-red-500/40 bg-red-500/5',
            icon: <ShieldAlert className="h-5 w-5 text-red-500 shrink-0" />,
            title: 'text-red-700 dark:text-red-300',
          };

  const cashflowChartData = useMemo(
    () =>
      months.map((m) => ({
        mes: m.monthLabel,
        ingresos: round2(m.ingresos + m.vencimientosInversion),
        gastosYCompromisos: round2(
          m.gastosEsenciales + m.gastosOtrosYRecurrentes + m.aportacionesInversion
        ),
        msiYDeuda: round2(m.mensualidadesMSI + m.pagoDeudaRevolvente + m.anualidadesTarjetas),
        simulados: round2(m.gastosExtraordinarios + m.nuevaDeudaMensual),
        flujoNeto: m.flujoNetoSimulado,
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
      {/* Top Bar: Tabs + Configurable 3 Scenarios */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setActiveTab('solvency')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'solvency'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Simulador de endeudamiento
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cashflow12m')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'cashflow12m'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" />
            Flujo proyectado 12 meses
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('patrimony')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'patrimony'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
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

      {/* Expandable Configurable Scenario Parameters */}
      {activeTab !== 'patrimony' && showScenarioTweaks && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Parámetros del escenario {activeScenario.label}
            </div>
            <button
              type="button"
              onClick={() =>
                setCustomScenarios((prev) => ({
                  ...prev,
                  [scenarioId]: DEFAULT_SCENARIOS[scenarioId],
                }))
              }
              className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Restaurar valores por defecto
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-zinc-500">Factor de ingresos</span>
                <span className="font-mono font-semibold tabular-nums">
                  {activeScenario.incomeFactorPct}%
                </span>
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
                <span className="text-zinc-500">Ajuste / inflación gastos</span>
                <span className="font-mono font-semibold tabular-nums">
                  +{activeScenario.expenseAdjustmentPct}%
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
                <span className="text-zinc-500">Meta fondo de emergencia</span>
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
                <span className="text-zinc-500">Tope endeudamiento / ingreso</span>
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
      {/* TAB 1: DEBT CAPACITY & SOLVENCY SIMULATOR                         */}
      {/* ================================================================= */}
      {activeTab === 'solvency' && (
        <div className="space-y-6">
          {/* 4 Simulatable Quick Questions */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <HelpCircle className="h-3.5 w-3.5 text-emerald-500" />
              <span>Preguntas rápidas simulables</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(
                [
                  {
                    id: 'can_afford',
                    q: '¿Puedo soportar esta deuda?',
                    sub: `${formatMXN(debtAmount, true)} a ${debtMonths}m`,
                  },
                  {
                    id: 'how_much_safe',
                    q: '¿Cuánto puedo gastar sin comprometer mis finanzas?',
                    sub: `Máx. ${formatMXN(solvency.maxSafeMonthlyPaymentMXN, true)}/mes`,
                  },
                  {
                    id: 'income_drop',
                    q: '¿Qué pasa si mis ingresos bajan X%?',
                    sub: incomeDropPct > 0 ? `Estrés activo: −${incomeDropPct}%` : 'Simular caída de ingreso',
                  },
                  {
                    id: 'extra_expense',
                    q: '¿Qué pasa si tengo un gasto extraordinario?',
                    sub:
                      extraExpenses.length > 0
                        ? `${extraExpenses.length} evento(s) · ${formatMXN(totals12m.gastosExtraordinarios, true)}`
                        : 'Simular imprevisto',
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => applyQuickQuestion(item.id)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    activeQuestion === item.id
                      ? 'border-emerald-500 bg-emerald-500/5'
                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                  }`}
                >
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {item.q}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-zinc-500">
                    {item.sub}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Solvency Verdict Banner (Grounded in Fundamentals, NEVER Credit Limit Alone) */}
          <div className={`rounded-xl border p-5 space-y-4 ${verdictStyle.border}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3 max-w-3xl">
                {verdictStyle.icon}
                <div>
                  <h2 className={`text-base font-semibold ${verdictStyle.title}`}>
                    {solvency.verdictTitle}
                  </h2>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {solvency.verdictSummary}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-zinc-500">Escenario activo</div>
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {activeScenario.label}
                  {incomeDropPct > 0 ? ` · Ingresos −${incomeDropPct}%` : ''}
                </div>
              </div>
            </div>

            {/* 5 Fundamental Solvency Pillars */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-3 border-t border-zinc-200/70 dark:border-zinc-800/70 text-xs">
              <div>
                <div className="text-zinc-500">Ingreso neto estable</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatMXN(solvency.adjustedMonthlyNetIncomeMXN)}/mes
                </div>
                <div className="text-[11px] text-zinc-500">
                  Base: {formatMXN(solvency.stableMonthlyNetIncomeMXN, true)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Gastos esenciales</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatMXN(solvency.monthlyEssentialExpensesMXN)}/mes
                </div>
                <div className="text-[11px] text-zinc-500">
                  Compromisos: {formatMXN(solvency.currentMonthlyCommitmentsMXN, true)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">% Endeudamiento</div>
                <div
                  className={`mt-0.5 font-mono font-semibold tabular-nums ${
                    solvency.simulatedDebtToIncomePct > activeScenario.maxDebtToIncomePct
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatPct(solvency.currentDebtToIncomePct)} →{' '}
                  {formatPct(solvency.simulatedDebtToIncomePct)}
                </div>
                <div className="text-[11px] text-zinc-500">
                  Tope prudente: {activeScenario.maxDebtToIncomePct}%
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Fondo de emergencia</div>
                <div
                  className={`mt-0.5 font-mono font-semibold tabular-nums ${
                    solvency.emergencyFundCoverageMonths >= activeScenario.emergencyFundMonths
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {solvency.emergencyFundCoverageMonths.toFixed(1)} /{' '}
                  {activeScenario.emergencyFundMonths} meses
                </div>
                <div className="text-[11px] text-zinc-500">
                  Meta: {formatMXN(solvency.emergencyFundTargetMXN, true)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Liquidez mín. 12m</div>
                <div
                  className={`mt-0.5 font-mono font-semibold tabular-nums ${
                    solvency.minLiquidity12mSimulatedMXN >= 0
                      ? 'text-zinc-900 dark:text-zinc-100'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatMXN(solvency.minLiquidity12mSimulatedMXN)}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {solvency.firstDeficitMonthLabel
                    ? `Déficit en ${solvency.firstDeficitMonthLabel}`
                    : 'Sin déficit proyectado'}
                </div>
              </div>
            </div>

            {/* Transparent Reasons & Warnings */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2">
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

            <div className="text-[11px] text-zinc-500 border-t border-zinc-200/70 dark:border-zinc-800/70 pt-2.5">
              Nota de solvencia: Aunque cuentas con{' '}
              <span className="font-mono tabular-nums">
                {formatMXN(solvency.totalAvailableCreditLimitMXN)}
              </span>{' '}
              en línea de crédito disponible, el veredicto nunca utiliza el límite de crédito como
              criterio de capacidad de pago.
            </div>
          </div>

          {/* Dedicated Answer Panel for "¿Cuánto puedo gastar sin comprometer mis finanzas?" */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Cuota mensual adicional máxima segura</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(solvency.maxSafeMonthlyPaymentMXN)}/mes
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                Mantiene endeudamiento ≤ {activeScenario.maxDebtToIncomePct}% y flujo libre positivo
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">
                Compra máxima segura a {debtMonths} meses ({debtAnnualRate}%)
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {formatMXN(solvency.maxSafeLumpSumAtTermMXN)}
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                Sin comprometer gastos esenciales ni compromisos vigentes
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Gasto de contado sin tocar fondo emergencia</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(solvency.maxSafeOneTimeCashSpendMXN)}
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                Liquidez actual {formatMXN(solvency.currentLiquidCashMXN, true)} − Meta fondo{' '}
                {formatMXN(solvency.emergencyFundTargetMXN, true)}
              </div>
            </div>
          </div>

          {/* Simulator Controls + 12-Month Liquidity Impact Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
            {/* Left: New Purchase / Debt + Income Shock + Extraordinary Expense Controls */}
            <div className="xl:col-span-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Simular nueva compra o deuda
                  </h3>
                  <p className="text-xs text-zinc-500">Ej. $20,000 a 12 meses MSI o con tasa</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={debtEnabled}
                    onChange={(e) => setDebtEnabled(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  Activa
                </label>
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="block text-zinc-500 mb-1">Concepto de compra / crédito</label>
                  <input
                    type="text"
                    value={debtDesc}
                    onChange={(e) => setDebtDesc(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-zinc-500 mb-1">Importe (MXN)</label>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      value={debtAmount}
                      onChange={(e) => setDebtAmount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Plazo (meses)</label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={debtMonths}
                      onChange={(e) =>
                        setDebtMonths(Math.min(60, Math.max(1, Number(e.target.value) || 1)))
                      }
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-zinc-500 mb-1">Tasa anual (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="120"
                      step="0.5"
                      value={debtAnnualRate}
                      onChange={(e) => setDebtAnnualRate(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Comisión (MXN)</label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={debtOpeningFee}
                      onChange={(e) => setDebtOpeningFee(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Inicia en mes</label>
                    <select
                      value={debtStartMonth}
                      onChange={(e) => setDebtStartMonth(Number(e.target.value))}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs"
                    >
                      {months.map((m) => (
                        <option key={m.monthOffset} value={m.monthOffset}>
                          M{m.monthOffset} ({m.monthLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Debt Cost Breakdown */}
                <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3">
                  <div>
                    <div className="text-[11px] text-zinc-500">Mensualidad</div>
                    <div className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(solvency.newDebtMonthlyPaymentMXN)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">Interés + Com.</div>
                    <div className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatMXN(solvency.newDebtTotalInterestMXN)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">Costo total</div>
                    <div className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(solvency.newDebtTotalPayableMXN)}
                    </div>
                  </div>
                </div>

                {/* Stress test: Income drop */}
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Estrés: caída de ingresos
                    </span>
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
              </div>
            </div>

            {/* Right: 12-Month Liquidity Comparison Chart */}
            <div className="xl:col-span-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 flex flex-col">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Impacto en liquidez mensual a 12 meses (Base vs Simulado)
                </h3>
                <p className="text-xs text-zinc-500">
                  Integra automatizaciones, MSI, deuda revolvente, vencimientos de inversión,
                  extraordinarios y la nueva compra simulada
                </p>
              </div>
              <div className="h-72 w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={cashflowChartData}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="liqSimGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.25} />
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
                      width={70}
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
                    {solvency.emergencyFundTargetMXN > 0 && (
                      <ReferenceLine
                        y={solvency.emergencyFundTargetMXN}
                        stroke="#F59E0B"
                        strokeDasharray="4 4"
                        label={{
                          value: `Fondo emergencia (${activeScenario.emergencyFundMonths}m)`,
                          fill: '#F59E0B',
                          fontSize: 10,
                          position: 'insideTopRight',
                        }}
                      />
                    )}
                    <ReferenceLine y={0} stroke="#EF4444" strokeOpacity={0.6} />
                    <Area
                      type="monotone"
                      dataKey="liquidezBase"
                      name="Liquidez base (sin nueva deuda)"
                      stroke="#38BDF8"
                      strokeWidth={1.8}
                      strokeDasharray="4 4"
                      fill="none"
                    />
                    <Area
                      type="monotone"
                      dataKey="liquidezSimulada"
                      name="Liquidez simulada"
                      stroke="#10B981"
                      strokeWidth={2.2}
                      fill="url(#liqSimGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: 12-MONTH INTEGRATED CASHFLOW PROJECTION                    */}
      {/* ================================================================= */}
      {activeTab === 'cashflow12m' && (
        <div className="space-y-6">
          {/* 12m Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Ingresos proyectados 12m</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(totals12m.ingresos)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                + Vencimientos inv.: {formatMXN(totals12m.vencimientosInversion, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">MSI + Rev. + Anualidades 12m</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatMXN(
                  round2(totals12m.msi + totals12m.deudaRevolvente + totals12m.anualidadesTarjetas)
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                MSI {formatMXN(totals12m.msi, true)} · Rev. {formatMXN(totals12m.deudaRevolvente, true)}
                {totals12m.anualidadesTarjetas > 0
                  ? ` · Anual. ${formatMXN(totals12m.anualidadesTarjetas, true)}`
                  : ''}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Extraordinarios + Nueva deuda</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {formatMXN(round2(totals12m.gastosExtraordinarios + totals12m.nuevaDeuda))}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                {extraExpenses.length} gasto(s) extraordinario(s)
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Flujo neto acumulado 12m</div>
              <div
                className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                  totals12m.flujoNetoSimulado >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {totals12m.flujoNetoSimulado >= 0 ? '+' : ''}
                {formatMXN(totals12m.flujoNetoSimulado)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
              <div className="text-xs text-zinc-500">Liquidez proyectada al mes 12</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(totals12m.liquidezFinalSimulada)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Sin simulaciones: {formatMXN(totals12m.liquidezFinalBase, true)}
              </div>
            </div>
          </div>

          {/* Extraordinary Expenses Manager */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Gastos extraordinarios simulados (impactan el flujo mensual y solvencia)
              </h3>
              <p className="text-xs text-zinc-500">
                Agrega imprevistos, vacaciones, tenencia, seguros anuales o reparaciones en el mes
                que desees evaluar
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
                  placeholder="Ej. Seguro anual auto, cirugía, viaje familiar"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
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
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Mes</label>
                  <select
                    value={newExtraMonth}
                    onChange={(e) => setNewExtraMonth(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2 py-2 font-mono text-xs"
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

          {/* 12-Month Composed Cashflow Chart */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-4">
              Flujo mensual proyectado a 12 meses (Escenario {activeScenario.label})
            </h3>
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
                    width={70}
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
                  <Bar
                    dataKey="gastosYCompromisos"
                    name="Gastos y automatizaciones"
                    stackId="out"
                    fill="#71717A"
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="msiYDeuda"
                    name="MSI + Deuda tarjetas"
                    stackId="out"
                    fill="#6366F1"
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="simulados"
                    name="Extraordinarios + Nueva deuda"
                    stackId="out"
                    fill="#F59E0B"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                  />
                  <Line
                    type="monotone"
                    dataKey="ingresos"
                    name="Ingresos + Vencimientos"
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="flujoNeto"
                    name="Flujo neto mensual"
                    stroke="#10B981"
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Month-by-Month 12-Month Breakdown Table */}
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Mes</th>
                  <th className="px-4 py-3 font-medium text-right">Ingresos</th>
                  <th className="px-4 py-3 font-medium text-right">Venc. Inv.</th>
                  <th className="px-4 py-3 font-medium text-right">Gastos / Auto</th>
                  <th className="px-4 py-3 font-medium text-right">MSI / Promos</th>
                  <th className="px-4 py-3 font-medium text-right">Anualidades</th>
                  <th className="px-4 py-3 font-medium text-right">Revolvente</th>
                  <th className="px-4 py-3 font-medium text-right">Extraord.</th>
                  <th className="px-4 py-3 font-medium text-right">Nueva deuda</th>
                  <th className="px-4 py-3 font-medium text-right">Flujo neto</th>
                  <th className="px-4 py-3 font-medium text-right">Liquidez acum.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {months.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                    <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                      M{m.monthOffset} · {m.monthLabel}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatMXN(m.ingresos)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-sky-600 dark:text-sky-400">
                      {m.vencimientosInversion > 0 ? `+${formatMXN(m.vencimientosInversion)}` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {formatMXN(
                        round2(m.gastosEsenciales + m.gastosOtrosYRecurrentes + m.aportacionesInversion)
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                      {m.mensualidadesMSI > 0 ? (
                        <div>
                          <div>{formatMXN(m.mensualidadesMSI)}</div>
                          {m.msiPlansCount > 0 && (
                            <div className="font-sans text-[10px] text-zinc-500">
                              {m.msiPlansCount} {m.msiPlansCount === 1 ? 'plan' : 'planes'}
                            </div>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {m.anualidadesTarjetas > 0 ? formatMXN(m.anualidadesTarjetas) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                      {m.pagoDeudaRevolvente > 0 ? formatMXN(m.pagoDeudaRevolvente) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {m.gastosExtraordinarios > 0 ? formatMXN(m.gastosExtraordinarios) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {m.nuevaDeudaMensual > 0 ? formatMXN(m.nuevaDeudaMensual) : '—'}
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
                      className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                        m.liquidezSimulada >= 0
                          ? 'text-zinc-900 dark:text-zinc-100'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatMXN(m.liquidezSimulada)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Stacked Overlapping Plans Breakdown across the 12-Month Window */}
          {stacked12mBuckets.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Desglose de empalme de planes y promociones (próximos 12 meses)
                </h3>
                <p className="text-xs text-zinc-500">
                  Muestra cada compra a plazos o promoción diferida que coincide en cada mes y el
                  total acumulado a pagar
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
