import {
  CreditAccount,
  FinanceDatabase,
  InvestmentAccount,
} from '../types/finance';
import { computeInvestmentBreakdown } from './accounting';
import { DashboardMetrics } from './analytics';
import { resolveOccurrencesInRange } from './automations';
import {
  formatISOParts,
  getDaysInMonth,
  getMexicoCityTodayISO,
  parseISOParts,
} from './businessDays';
import {
  calculateDeferredFinancing,
  calculateFeeWithIVA,
  computeFirstChargeDateForCard,
  formatPayUntilLabel,
  getActiveCycleAnnualFee,
  getCreditCardAnnualFeeForMonth,
} from './installments';
import { MONTHS_SHORT_ES, round2 } from '../utils/format';

export type ProjectionScenarioId = 'conservative' | 'moderate' | 'aggressive';

export interface ScenarioConfig {
  id: ProjectionScenarioId;
  label: string;
  description: string;
  incomeFactorPct: number; // e.g. 95, 100, 105
  expenseAdjustmentPct: number; // e.g. +6, +2, 0
  yieldAdjustmentPct: number; // e.g. -1.5, 0, +1.5
  emergencyFundMonths: number; // e.g. 6, 4, 3
  maxDebtToIncomePct: number; // e.g. 25, 30, 38
}

export const DEFAULT_SCENARIOS: Record<ProjectionScenarioId, ScenarioConfig> = {
  conservative: {
    id: 'conservative',
    label: 'Conservador',
    description: 'Ingresos -5%, gastos +6%, fondo de emergencia de 6 meses y límite de deuda 25%.',
    incomeFactorPct: 95,
    expenseAdjustmentPct: 6,
    yieldAdjustmentPct: -1.5,
    emergencyFundMonths: 6,
    maxDebtToIncomePct: 25,
  },
  moderate: {
    id: 'moderate',
    label: 'Moderado',
    description: 'Ingresos base 100%, inflación gastos +2%, fondo de 4 meses y límite de deuda 30%.',
    incomeFactorPct: 100,
    expenseAdjustmentPct: 2,
    yieldAdjustmentPct: 0,
    emergencyFundMonths: 4,
    maxDebtToIncomePct: 30,
  },
  aggressive: {
    id: 'aggressive',
    label: 'Agresivo',
    description: 'Ingresos +5%, gastos contenidos 0%, fondo de 3 meses y límite de deuda 38%.',
    incomeFactorPct: 105,
    expenseAdjustmentPct: 0,
    yieldAdjustmentPct: 1.5,
    emergencyFundMonths: 3,
    maxDebtToIncomePct: 38,
  },
};

export interface SimulatedExtraordinaryExpense {
  id: string;
  description: string;
  monthOffset: number; // 1..12
  amountMXN: number;
}

export type SimulatedPurchaseModality = 'msi' | 'interest' | 'fee_iva';

export interface SimulatedCardPurchaseInput {
  id: string;
  enabled: boolean;
  cardId: string; // ID of credit card, or '' for general
  description: string;
  amountMXN: number;
  months: number; // any integer >= 1 (e.g. 1, 3, 6, 12, 13, 18, 24)
  modality: SimulatedPurchaseModality;
  annualInterestRate: number; // used when modality === 'interest'
  feeType: 'pct' | 'fixed'; // used when modality === 'fee_iva'
  feeValue: number;
  includeIVA: boolean; // default true
  ivaPct: number; // default 16
  payUntilEnabled: boolean;
  payUntilDate?: string; // 'YYYY-MM-DD' or 'YYYY-MM'
}

export interface ComputedSimulatedPurchase {
  input: SimulatedCardPurchaseInput;
  cardName: string;
  cardBank: string;
  cardPaymentDueDay: number;
  principalMXN: number;
  feeBaseMXN: number;
  feeIvaMXN: number;
  totalFeeMXN: number;
  totalInterestMXN: number;
  totalFinancialCostMXN: number;
  totalPayableMXN: number;
  monthlyPaymentMXN: number;
  firstChargeDate: string;
  firstChargeMonthKey: string;
  payUntilLabel: string;
  hitsNextCutoffImmediately: boolean;
  monthAmounts: Record<string, number>; // monthKey -> cuota MXN
}

export interface SimulatedCardImpact {
  cardId: string;
  cardName: string;
  bank: string;
  cutoffDay: number;
  paymentDueDay: number;
  nextCutoffDate: string;
  nextPaymentDueDate: string;
  creditLimitMXN: number;
  currentUsedBalanceMXN: number;
  currentAvailableCreditMXN: number;
  currentUtilizationPct: number;
  currentRevolvingMXN: number;
  currentMsiMonthlyMXN: number;
  currentAnnualFeeMXN: number;
  currentPngiMXN: number;
  simulatedPurchasesCount: number;
  simulatedPrincipalTotalMXN: number;
  simulatedImmediateMonthlyMXN: number; // hits next PNGI immediately
  simulatedDeferredMonthlyMXN: number; // starts in a later month due to "Pagar hasta..."
  simulatedPeakMonthlyMXN: number; // sum of monthly cuotas of all active simulated purchases on this card
  newPngiImmediateMXN: number;
  newPngiWithDeferredMXN: number;
  remainingAvailableCreditMXN: number;
  newUtilizationPct: number;
  exceedsLimit: boolean;
}

export type MarginStatusLevel = 'comfortable' | 'tight' | 'deficit';

export interface CashflowBucketSummary {
  label: string;
  sublabel: string;
  incomeMXN: number;
  fixedExpensesMXN: number;
  currentCardPngiMXN: number;
  simulatedPurchasePaymentMXN: number;
  simulatedDeferredLaterMXN: number;
  leftoverBeforeSimMXN: number;
  leftoverAfterSimMXN: number;
  marginPct: number;
  status: MarginStatusLevel;
  statusLabel: string;
}

export interface QuincenaMonthlyBreakdown {
  monthly: CashflowBucketSummary;
  quincena1: CashflowBucketSummary;
  quincena2: CashflowBucketSummary;
  averagePerQuincenaAfterSimMXN: number;
  incomeSourceNote: string;
  hasQuincenalPattern: boolean;
}

export interface SimulatedNewDebtInput {
  enabled: boolean;
  description: string;
  amountMXN: number;
  months: number;
  annualInterestRate: number; // 0 for MSI
  openingFeeMXN: number;
  startMonthOffset: number; // 1..12
}

export interface ProjectionSimulationOptions {
  scenario: ScenarioConfig;
  incomeDropPct: number; // 0..60 (for stress test "¿Qué pasa si mis ingresos bajan X%?")
  extraordinaryExpenses: SimulatedExtraordinaryExpense[];
  newDebt: SimulatedNewDebtInput;
  /** Optional multi-purchase credit card simulation list (takes precedence over single newDebt when provided). */
  simulatedPurchases?: SimulatedCardPurchaseInput[];
}

export interface MonthlyProjectionRow {
  monthOffset: number; // 1..12
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "Dic 26"
  ingresos: number;
  gastosEsenciales: number;
  gastosOtrosYRecurrentes: number;
  gastosFijosYRecurrentes: number;
  mensualidadesMSI: number;
  msiPlansCount: number;
  anualidadesTarjetas: number;
  pagoDeudaRevolvente: number;
  pngiBaseTarjetas: number;
  pngiTotalConSimulacion: number;
  aportacionesInversion: number;
  vencimientosInversion: number;
  vencimientosReinvertidos: number;
  gastosExtraordinarios: number;
  nuevaDeudaMensual: number;
  simulatedPlansActiveCount: number;
  endingPlansCount: number;
  flujoNetoBase: number;
  flujoNetoSimulado: number;
  sobrantePorQuincena: number;
  liquidezBase: number;
  liquidezSimulada: number;
}

export type SolvencyVerdictLevel = 'viable' | 'caution' | 'not_recommended';

export interface SolvencyAnalysis {
  verdict: SolvencyVerdictLevel;
  verdictTitle: string;
  verdictSummary: string;

  // Core fundamentals (NEVER credit limit alone)
  stableMonthlyNetIncomeMXN: number;
  adjustedMonthlyNetIncomeMXN: number;
  monthlyEssentialExpensesMXN: number;
  currentMonthlyCommitmentsMXN: number; // MSI + revolving card payment + non-essential fixed
  currentLiquidCashMXN: number;
  liquidEmergencyAssetsMXN: number;
  emergencyFundTargetMXN: number;
  emergencyFundCoverageMonths: number;
  emergencyFundGapMXN: number;

  // New debt impact
  newDebtMonthlyPaymentMXN: number;
  newDebtTotalInterestMXN: number;
  newDebtTotalPayableMXN: number;
  currentDebtToIncomePct: number;
  simulatedDebtToIncomePct: number;
  monthlyFreeCashflowBeforeDebtMXN: number;
  monthlyFreeCashflowAfterDebtMXN: number;
  minLiquidity12mBaseMXN: number;
  minLiquidity12mSimulatedMXN: number;
  firstDeficitMonthLabel: string | null;

  // Max safe spending capacity ("¿Cuánto puedo gastar sin comprometer mis finanzas?")
  maxSafeMonthlyPaymentMXN: number;
  maxSafeLumpSumAtTermMXN: number;
  maxSafeOneTimeCashSpendMXN: number;

  // Credit limit reference (explicitly informational only)
  totalAvailableCreditLimitMXN: number;

  reasons: string[];
  warnings: string[];
}

export interface TwelveMonthProjectionResult {
  months: MonthlyProjectionRow[];
  solvency: SolvencyAnalysis;
  simulatedPurchasesComputed: ComputedSimulatedPurchase[];
  cardImpacts: SimulatedCardImpact[];
  totalPngiBeforeMXN: number;
  totalPngiAfterImmediateMXN: number;
  totalPngiAfterPeakMXN: number;
  cashflowBreakdown: QuincenaMonthlyBreakdown;
  totals12m: {
    ingresos: number;
    egresosTotales: number;
    msi: number;
    anualidadesTarjetas: number;
    deudaRevolvente: number;
    pngiTotalConSimulacion: number;
    vencimientosInversion: number;
    gastosExtraordinarios: number;
    nuevaDeuda: number;
    flujoNetoSimulado: number;
    liquidezFinalBase: number;
    liquidezFinalSimulada: number;
  };
}

function normalizePayUntilISO(raw?: string, fallbackDay = 5): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const [y, m] = trimmed.split('-').map(Number);
    const maxDay = getDaysInMonth(y, m);
    const day = Math.max(1, Math.min(maxDay, fallbackDay));
    return formatISOParts(y, m, day);
  }
  return undefined;
}

export function computeSimulatedPurchaseDetail(
  input: SimulatedCardPurchaseInput,
  creditCards: CreditAccount[],
  nextMonthKey: string,
  todayISO: string
): ComputedSimulatedPurchase {
  const card = creditCards.find((c) => c.id === input.cardId);
  const principalMXN = Math.max(0, round2(Number(input.amountMXN) || 0));
  const months = Math.max(1, Math.min(72, Math.round(Number(input.months) || 1)));

  const feeBreakdown =
    input.modality === 'fee_iva'
      ? calculateFeeWithIVA({
          principalMXN,
          feeType: input.feeType,
          feeValue: input.feeValue,
          includeIVA: input.includeIVA,
          ivaPct: input.ivaPct,
        })
      : {
          baseFeeMXN: 0,
          includeIVA: false,
          ivaPct: 0,
          ivaMXN: 0,
          totalFeeMXN: 0,
        };

  const annualRate = input.modality === 'interest' ? Math.max(0, Number(input.annualInterestRate) || 0) : 0;
  const payUntilISO = input.payUntilEnabled
    ? normalizePayUntilISO(input.payUntilDate, card?.paymentDueDay || 5)
    : undefined;

  const firstChargeDate = card
    ? computeFirstChargeDateForCard({
        purchaseDate: todayISO,
        cutoffDay: card.cutoffDay,
        paymentDueDay: card.paymentDueDay,
        payUntilEnabled: Boolean(input.payUntilEnabled && payUntilISO),
        payUntilDate: payUntilISO,
      })
    : payUntilISO || `${nextMonthKey}-05`;

  const firstChargeMonthKey = firstChargeDate.slice(0, 7);

  const calc = calculateDeferredFinancing({
    principalMXN,
    months,
    annualInterestRate: annualRate,
    openingFeeMXN: feeBreakdown.totalFeeMXN,
    firstChargeDate,
    spreadFeeAcrossInstallments: input.modality === 'fee_iva',
  });

  const monthAmounts: Record<string, number> = {};
  for (const entry of calc.entries) {
    const mk = entry.dueDate.slice(0, 7);
    monthAmounts[mk] = round2((monthAmounts[mk] ?? 0) + entry.amountMXN);
  }

  // Hits next statement PNGI if not deferred via "Pagar hasta...", or if its first charge lands on or before nextMonthKey
  const hitsNextCutoffImmediately = !input.payUntilEnabled || firstChargeMonthKey <= nextMonthKey;

  return {
    input,
    cardName: card?.name ?? 'Tarjeta simulada',
    cardBank: card?.bank ?? 'Crédito',
    cardPaymentDueDay: card?.paymentDueDay ?? 15,
    principalMXN,
    feeBaseMXN: feeBreakdown.baseFeeMXN,
    feeIvaMXN: feeBreakdown.ivaMXN,
    totalFeeMXN: feeBreakdown.totalFeeMXN,
    totalInterestMXN: calc.totalInterestMXN,
    totalFinancialCostMXN: calc.totalFinancialCostMXN,
    totalPayableMXN: calc.totalPayableMXN,
    monthlyPaymentMXN: calc.monthlyPaymentMXN,
    firstChargeDate,
    firstChargeMonthKey,
    payUntilLabel: payUntilISO ? formatPayUntilLabel(payUntilISO) : '',
    hitsNextCutoffImmediately,
    monthAmounts,
  };
}

function classifyMargin(leftoverMXN: number, incomeMXN: number): {
  marginPct: number;
  status: MarginStatusLevel;
  statusLabel: string;
} {
  if (leftoverMXN < 0) {
    const pct = incomeMXN > 0 ? round2((leftoverMXN / incomeMXN) * 100) : -100;
    return { marginPct: pct, status: 'deficit', statusLabel: 'Falta liquidez' };
  }
  const marginPct = incomeMXN > 0 ? round2((leftoverMXN / incomeMXN) * 100) : 0;
  if (marginPct >= 15) {
    return { marginPct, status: 'comfortable', statusLabel: 'Margen holgado' };
  }
  return { marginPct, status: 'tight', statusLabel: 'Justo / Exacto' };
}

/**
 * Estimates baseline stable monthly net income and essential/non-essential expenses
 * from active automations first (including 1ra vs 2da quincena split), falling back
 * to recent confirmed historical transactions.
 */
function estimateStableBaselines(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  todayISO: string
): {
  stableMonthlyIncomeMXN: number;
  essentialMonthlyExpenseMXN: number;
  nonEssentialMonthlyExpenseMXN: number;
  q1IncomeShare: number;
  q1ExpenseShare: number;
  incomeSourceNote: string;
  hasQuincenalPattern: boolean;
} {
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));
  const p = parseISOParts(todayISO);

  // Inspect next 3 months of active automations to obtain an accurate monthly & quincenal average
  const rangeStart = formatISOParts(p.year, p.month, 1);
  const endMonthTotal = p.year * 12 + (p.month - 1) + 2;
  const endY = Math.floor(endMonthTotal / 12);
  const endM = (endMonthTotal % 12) + 1;
  const rangeEnd = formatISOParts(endY, endM, getDaysInMonth(endY, endM));

  const upcoming3m = resolveOccurrencesInRange(db, rangeStart, rangeEnd, todayISO);

  let autoIncome3m = 0;
  let autoIncomeQ1 = 0;
  let autoIncomeQ2 = 0;
  let autoEssential3m = 0;
  let autoNonEssential3m = 0;
  let autoExpenseQ1 = 0;
  let autoExpenseQ2 = 0;

  for (const occ of upcoming3m) {
    if (occ.status === 'skipped') continue;
    const day = Number(occ.effectiveDate.slice(8, 10)) || 1;
    const isQ1 = day <= 15;

    if (occ.rule.type === 'income') {
      autoIncome3m += occ.amountMXN;
      if (isQ1) autoIncomeQ1 += occ.amountMXN;
      else autoIncomeQ2 += occ.amountMXN;
    } else if (occ.rule.type === 'expense') {
      if (isQ1) autoExpenseQ1 += occ.amountMXN;
      else autoExpenseQ2 += occ.amountMXN;

      const cat = categoryMap.get(occ.rule.categoryId);
      if (
        cat?.isEssential ||
        occ.rule.kind === 'rent' ||
        occ.rule.kind === 'utilities' ||
        occ.rule.kind === 'tuition' ||
        occ.rule.kind === 'insurance' ||
        occ.rule.kind === 'loan'
      ) {
        autoEssential3m += occ.amountMXN;
      } else {
        autoNonEssential3m += occ.amountMXN;
      }
    }
  }

  // Historical confirmed monthly averages over elapsed months in selectedYear
  const elapsedMonths = Math.max(
    1,
    metrics.monthlyIncomeVsExpense.filter((m) => m.ingresos > 0 || m.gastos > 0).length
  );
  const histMonthlyIncome = metrics.annualIncomeMXN / elapsedMonths;
  const histEssentialMonthly = metrics.essentialExpenseMXN / elapsedMonths;
  const histNonEssentialMonthly = metrics.nonEssentialExpenseMXN / elapsedMonths;

  const hasAutoIncome = autoIncome3m > 0;
  const hasQuincenalPattern = autoIncomeQ1 > 0 && autoIncomeQ2 > 0;

  const stableMonthlyIncomeMXN = round2(hasAutoIncome ? autoIncome3m / 3 : histMonthlyIncome);
  const essentialMonthlyExpenseMXN = round2(
    Math.max(autoEssential3m / 3, histEssentialMonthly)
  );
  const nonEssentialMonthlyExpenseMXN = round2(
    Math.max(autoNonEssential3m / 3, histNonEssentialMonthly)
  );

  // If user has explicit biweekly income in Q1 & Q2, honor exact ratio; otherwise split 50/50 for clear quincena budgeting
  const q1IncomeShare =
    hasQuincenalPattern && autoIncome3m > 0 ? autoIncomeQ1 / autoIncome3m : 0.5;
  const totalAutoExp = autoExpenseQ1 + autoExpenseQ2;
  const q1ExpenseShare =
    autoExpenseQ1 > 0 && autoExpenseQ2 > 0 && totalAutoExp > 0
      ? autoExpenseQ1 / totalAutoExp
      : 0.5;

  const incomeSourceNote = hasQuincenalPattern
    ? 'Basado en tus ingresos quincenales automatizados (días 1–15 y 16–31).'
    : hasAutoIncome
      ? 'Basado en tus ingresos recurrentes automatizados (repartidos en 2 quincenas).'
      : 'Estimado con tu promedio mensual histórico confirmado (repartido en 2 quincenas).';

  return {
    stableMonthlyIncomeMXN,
    essentialMonthlyExpenseMXN,
    nonEssentialMonthlyExpenseMXN,
    q1IncomeShare,
    q1ExpenseShare,
    incomeSourceNote,
    hasQuincenalPattern,
  };
}

/**
 * Full 12-month integrated cashflow projection & solvency simulator.
 * Integrates: active automations, MSI plans, revolving credit card debt,
 * credit card annual fees with IVA, investment maturities, simulated extraordinary expenses,
 * and one or multiple simulated credit card purchases with exact PNGI and quincena/month impact.
 */
export function compute12MonthProjectionAndSolvency(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  options: ProjectionSimulationOptions,
  todayISO: string = getMexicoCityTodayISO()
): TwelveMonthProjectionResult {
  const { scenario, incomeDropPct, extraordinaryExpenses, newDebt } = options;
  const todayParts = parseISOParts(todayISO);
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  const baselines = estimateStableBaselines(db, metrics, todayISO);

  // Combined income multiplier (scenario + optional income drop stress test)
  const incomeMultiplier =
    Math.max(0, scenario.incomeFactorPct / 100) * Math.max(0, 1 - Math.max(0, incomeDropPct) / 100);
  const expenseMultiplier = Math.max(0.5, 1 + scenario.expenseAdjustmentPct / 100);

  // Build 12-month window starting next month (M1..M12)
  const monthSpecs: Array<{
    offset: number;
    year: number;
    month: number; // 1..12
    monthKey: string;
    monthLabel: string;
    startISO: string;
    endISO: string;
  }> = [];

  for (let i = 1; i <= 12; i++) {
    const absM = todayParts.year * 12 + (todayParts.month - 1) + i;
    const y = Math.floor(absM / 12);
    const m = (absM % 12) + 1;
    const monthKey = `${y}-${String(m).padStart(2, '0')}`;
    monthSpecs.push({
      offset: i,
      year: y,
      month: m,
      monthKey,
      monthLabel: `${MONTHS_SHORT_ES[m - 1]} ${String(y).slice(-2)}`,
      startISO: formatISOParts(y, m, 1),
      endISO: formatISOParts(y, m, getDaysInMonth(y, m)),
    });
  }

  const nextMonthKey = monthSpecs[0].monthKey;
  const creditCards = db.accounts.filter((a): a is CreditAccount => a.type === 'credit');

  // Resolve simulated purchases: either explicit multi-purchase list OR legacy single newDebt
  const simulatedPurchasesComputed: ComputedSimulatedPurchase[] = [];
  const useMultiPurchases = Array.isArray(options.simulatedPurchases);

  if (useMultiPurchases && options.simulatedPurchases) {
    for (const item of options.simulatedPurchases) {
      if (!item.enabled || item.amountMXN <= 0 || item.months < 1) continue;
      simulatedPurchasesComputed.push(
        computeSimulatedPurchaseDetail(item, creditCards, nextMonthKey, todayISO)
      );
    }
  } else if (newDebt.enabled && newDebt.amountMXN > 0 && newDebt.months >= 1) {
    const startSpec =
      monthSpecs.find((s) => s.offset === Math.max(1, Math.min(12, newDebt.startMonthOffset))) ??
      monthSpecs[0];
    const syntheticInput: SimulatedCardPurchaseInput = {
      id: 'legacy_new_debt',
      enabled: true,
      cardId: '',
      description: newDebt.description,
      amountMXN: newDebt.amountMXN,
      months: newDebt.months,
      modality:
        newDebt.annualInterestRate > 0
          ? 'interest'
          : newDebt.openingFeeMXN > 0
            ? 'fee_iva'
            : 'msi',
      annualInterestRate: newDebt.annualInterestRate,
      feeType: 'fixed',
      feeValue: newDebt.openingFeeMXN,
      includeIVA: false,
      ivaPct: 0,
      payUntilEnabled: newDebt.startMonthOffset > 1,
      payUntilDate: startSpec.monthKey,
    };
    const calc = calculateDeferredFinancing({
      principalMXN: newDebt.amountMXN,
      months: Math.max(1, Math.round(newDebt.months)),
      annualInterestRate: Math.max(0, newDebt.annualInterestRate),
      openingFeeMXN: Math.max(0, newDebt.openingFeeMXN),
      firstChargeDate: `${startSpec.monthKey}-05`,
    });
    const monthAmounts: Record<string, number> = {};
    for (let idx = 0; idx < calc.entries.length; idx++) {
      const targetSpec = monthSpecs[newDebt.startMonthOffset - 1 + idx];
      if (!targetSpec) continue;
      let amt = calc.entries[idx].amountMXN;
      if (idx === 0 && newDebt.openingFeeMXN > 0) {
        amt = round2(amt + newDebt.openingFeeMXN);
      }
      monthAmounts[targetSpec.monthKey] = round2((monthAmounts[targetSpec.monthKey] ?? 0) + amt);
    }
    simulatedPurchasesComputed.push({
      input: syntheticInput,
      cardName: 'Compra simulada',
      cardBank: 'Crédito',
      cardPaymentDueDay: 15,
      principalMXN: round2(newDebt.amountMXN),
      feeBaseMXN: round2(newDebt.openingFeeMXN),
      feeIvaMXN: 0,
      totalFeeMXN: round2(newDebt.openingFeeMXN),
      totalInterestMXN: calc.totalInterestMXN,
      totalFinancialCostMXN: calc.totalFinancialCostMXN,
      totalPayableMXN: calc.totalPayableMXN,
      monthlyPaymentMXN: calc.monthlyPaymentMXN,
      firstChargeDate: `${startSpec.monthKey}-05`,
      firstChargeMonthKey: startSpec.monthKey,
      payUntilLabel: newDebt.startMonthOffset > 1 ? formatPayUntilLabel(startSpec.monthKey) : '',
      hitsNextCutoffImmediately: newDebt.startMonthOffset <= 1,
      monthAmounts,
    });
  }

  const globalStart = monthSpecs[0].startISO;
  const globalEnd = monthSpecs[monthSpecs.length - 1].endISO;

  // 1. Resolve all active automation occurrences across the 12-month horizon
  const allOccurrences = resolveOccurrencesInRange(db, globalStart, globalEnd, todayISO);

  // 2. Track remaining revolving debt to model realistic monthly paydown burden.
  // Exclude remaining deferred annual fee cuotas from revolving debt because each cuota is
  // explicitly scheduled in `anualidadesTarjetas` in its exact payment month.
  const activeDeferredAnnualFeeRemainingMXN = round2(
    creditCards.reduce((sum, card) => {
      if (card.status !== 'active') return sum;
      const activeAf = getActiveCycleAnnualFee(card, todayISO);
      if (activeAf && activeAf.affectsUsedBalance && activeAf.isDeferredSubtotal) {
        return sum + activeAf.usedBalanceImpactMXN;
      }
      return sum;
    }, 0)
  );
  let simulatedRevolvingDebt = Math.max(
    0,
    round2(metrics.totalRevolvingDebtMXN - activeDeferredAnnualFeeRemainingMXN)
  );
  const avgCardMonthlyRate =
    creditCards.length > 0
      ? creditCards.reduce((s, c) => s + c.ordinaryAnnualRate, 0) / creditCards.length / 100 / 12
      : 0.035;

  // 3. Identify investment accounts for maturity cashflows
  const investmentAccounts = db.accounts.filter(
    (a): a is InvestmentAccount => a.type === 'investment' && a.status === 'active'
  );

  // Pre-compute final pending monthKey for each installment plan (to count plans ending in each month)
  const planFinalMonthMap = new Map<string, string>();
  for (const plan of db.installmentPlans) {
    const pending = plan.entries.filter((e) => e.status === 'pending');
    if (pending.length > 0) {
      const lastDue = pending[pending.length - 1].dueDate.slice(0, 7);
      planFinalMonthMap.set(plan.id, lastDue);
    }
  }

  const hasAutoExpenses = allOccurrences.some((o) => o.rule.type === 'expense');
  const hasAutoIncome = allOccurrences.some((o) => o.rule.type === 'income');

  let runningCashBase = metrics.availableDebitMXN;
  let runningCashSim = metrics.availableDebitMXN;

  const months: MonthlyProjectionRow[] = [];

  for (const spec of monthSpecs) {
    const monthOccs = allOccurrences.filter(
      (o) =>
        o.effectiveDate >= spec.startISO &&
        o.effectiveDate <= spec.endISO &&
        o.status !== 'skipped'
    );

    let rawIncome = 0;
    let rawEssential = 0;
    let rawOtherExpense = 0;
    let autoCardPayments = 0;
    let autoInvestments = 0;

    for (const occ of monthOccs) {
      if (occ.rule.type === 'income') {
        rawIncome += occ.amountMXN;
      } else if (occ.rule.type === 'expense') {
        const cat = categoryMap.get(occ.rule.categoryId);
        const isEss =
          cat?.isEssential ||
          occ.rule.kind === 'rent' ||
          occ.rule.kind === 'utilities' ||
          occ.rule.kind === 'tuition' ||
          occ.rule.kind === 'insurance' ||
          occ.rule.kind === 'loan';
        if (isEss) {
          rawEssential += occ.amountMXN;
        } else {
          rawOtherExpense += occ.amountMXN;
        }
      } else if (occ.rule.type === 'card_payment') {
        autoCardPayments += occ.amountMXN;
      } else if (occ.rule.type === 'investment') {
        autoInvestments += occ.amountMXN;
      }
    }

    if (!hasAutoIncome) {
      rawIncome = baselines.stableMonthlyIncomeMXN;
    }
    if (!hasAutoExpenses) {
      rawEssential = baselines.essentialMonthlyExpenseMXN;
      rawOtherExpense = baselines.nonEssentialMonthlyExpenseMXN;
    } else {
      if (baselines.essentialMonthlyExpenseMXN > rawEssential) {
        rawEssential = baselines.essentialMonthlyExpenseMXN;
      }
      if (baselines.nonEssentialMonthlyExpenseMXN > rawOtherExpense) {
        rawOtherExpense = round2((rawOtherExpense + baselines.nonEssentialMonthlyExpenseMXN) / 2);
      }
    }

    const ingresos = round2(rawIncome * incomeMultiplier);
    const gastosEsenciales = round2(rawEssential * expenseMultiplier);
    const gastosOtrosYRecurrentes = round2(rawOtherExpense * expenseMultiplier);
    const gastosFijosYRecurrentes = round2(
      gastosEsenciales + gastosOtrosYRecurrentes + autoInvestments
    );

    // Exact MSI / deferred / pay-until entries due in this calendar month (sum of all overlapping plans)
    let mensualidadesMSI = 0;
    let msiPlansCount = 0;
    let endingPlansCount = 0;
    for (const plan of db.installmentPlans) {
      let planHit = false;
      for (const entry of plan.entries) {
        if (entry.status === 'pending' && entry.dueDate.startsWith(spec.monthKey)) {
          mensualidadesMSI = round2(mensualidadesMSI + entry.amountMXN);
          msiPlansCount++;
          planHit = true;
        }
      }
      if (planHit && planFinalMonthMap.get(plan.id) === spec.monthKey) {
        endingPlansCount++;
      }
    }

    // Credit card annual fees (including IVA) scheduled in this month (honoring cutoff / payment month)
    let anualidadesTarjetas = 0;
    for (const card of creditCards) {
      if (card.status !== 'active') continue;
      const af = getCreditCardAnnualFeeForMonth(card, spec.month, spec.year);
      if (!af || af.status === 'exempt') continue;
      const activeAf = getActiveCycleAnnualFee(card, todayISO);
      if (
        !af.isDeferredSubtotal &&
        activeAf &&
        activeAf.affectsUsedBalance &&
        activeAf.billingYear === spec.year
      ) {
        continue;
      }
      anualidadesTarjetas = round2(anualidadesTarjetas + af.totalMXN);
    }

    // Revolving debt service (for Month 1 use realistic paydown / PNGI coverage)
    let pagoDeudaRevolvente = 0;
    if (simulatedRevolvingDebt > 1) {
      const monthInterest = round2(simulatedRevolvingDebt * avgCardMonthlyRate);
      const targetPay = round2(
        Math.min(
          simulatedRevolvingDebt + monthInterest,
          Math.max(
            autoCardPayments > mensualidadesMSI ? autoCardPayments - mensualidadesMSI : 0,
            simulatedRevolvingDebt * 0.12 + monthInterest,
            800
          )
        )
      );
      pagoDeudaRevolvente = targetPay;
      simulatedRevolvingDebt = Math.max(0, round2(simulatedRevolvingDebt + monthInterest - targetPay));
    }

    // Investment maturities occurring in this month
    let vencimientosInversion = 0;
    let vencimientosReinvertidos = 0;
    for (const inv of investmentAccounts) {
      if (inv.maturityDate && inv.maturityDate.startsWith(spec.monthKey)) {
        const brk = computeInvestmentBreakdown(inv, db.transactions, inv.maturityDate);
        const adjYieldFactor = Math.max(
          0.1,
          1 + scenario.yieldAdjustmentPct / Math.max(1, inv.annualRate || 10)
        );
        const netEstValue = round2(
          brk.principalMXN + brk.realizedReturnsMXN + brk.estimatedAccruedReturnsMXN * adjYieldFactor
        );
        if (!inv.reinvest) {
          vencimientosInversion = round2(vencimientosInversion + netEstValue);
        } else {
          vencimientosReinvertidos = round2(vencimientosReinvertidos + netEstValue);
        }
      }
    }

    // Simulated extraordinary expenses in this month
    const gastosExtraordinarios = round2(
      extraordinaryExpenses
        .filter((e) => e.monthOffset === spec.offset && e.amountMXN > 0)
        .reduce((s, e) => s + e.amountMXN, 0)
    );

    // Sum of all active simulated credit card purchases due in this month
    let nuevaDeudaMensual = 0;
    let simulatedPlansActiveCount = 0;
    for (const sim of simulatedPurchasesComputed) {
      const amt = sim.monthAmounts[spec.monthKey] ?? 0;
      if (amt > 0) {
        nuevaDeudaMensual = round2(nuevaDeudaMensual + amt);
        simulatedPlansActiveCount++;
      }
    }

    const pngiBaseTarjetas = round2(mensualidadesMSI + pagoDeudaRevolvente + anualidadesTarjetas);
    const pngiTotalConSimulacion = round2(pngiBaseTarjetas + nuevaDeudaMensual);

    const flujoNetoBase = round2(
      ingresos + vencimientosInversion - gastosFijosYRecurrentes - pngiBaseTarjetas
    );
    const flujoNetoSimulado = round2(
      flujoNetoBase - gastosExtraordinarios - nuevaDeudaMensual
    );
    const sobrantePorQuincena = round2(flujoNetoSimulado / 2);

    runningCashBase = round2(runningCashBase + flujoNetoBase);
    runningCashSim = round2(runningCashSim + flujoNetoSimulado);

    months.push({
      monthOffset: spec.offset,
      monthKey: spec.monthKey,
      monthLabel: spec.monthLabel,
      ingresos,
      gastosEsenciales,
      gastosOtrosYRecurrentes,
      gastosFijosYRecurrentes,
      mensualidadesMSI,
      msiPlansCount,
      anualidadesTarjetas,
      pagoDeudaRevolvente,
      pngiBaseTarjetas,
      pngiTotalConSimulacion,
      aportacionesInversion: round2(autoInvestments),
      vencimientosInversion,
      vencimientosReinvertidos,
      gastosExtraordinarios,
      nuevaDeudaMensual,
      simulatedPlansActiveCount,
      endingPlansCount,
      flujoNetoBase,
      flujoNetoSimulado,
      sobrantePorQuincena,
      liquidezBase: runningCashBase,
      liquidezSimulada: runningCashSim,
    });
  }

  // =========================================================================
  // PER-CARD PNGI BEFORE vs AFTER + AVAILABLE CREDIT IMPACT
  // =========================================================================
  const cardImpacts: SimulatedCardImpact[] = metrics.creditCardSummaries.map((cs) => {
    const simsForCard = simulatedPurchasesComputed.filter((s) => s.input.cardId === cs.card.id);
    const simulatedPrincipalTotalMXN = round2(
      simsForCard.reduce((s, item) => s + item.principalMXN + item.totalFeeMXN, 0)
    );
    const simulatedImmediateMonthlyMXN = round2(
      simsForCard
        .filter((item) => item.hitsNextCutoffImmediately)
        .reduce((s, item) => s + item.monthlyPaymentMXN, 0)
    );
    const simulatedDeferredMonthlyMXN = round2(
      simsForCard
        .filter((item) => !item.hitsNextCutoffImmediately)
        .reduce((s, item) => s + item.monthlyPaymentMXN, 0)
    );
    const simulatedPeakMonthlyMXN = round2(
      simulatedImmediateMonthlyMXN + simulatedDeferredMonthlyMXN
    );

    const newPngiImmediateMXN = round2(cs.noInterestPaymentMXN + simulatedImmediateMonthlyMXN);
    const newPngiWithDeferredMXN = round2(cs.noInterestPaymentMXN + simulatedPeakMonthlyMXN);
    const remainingAvailableCreditMXN = round2(
      cs.availableCreditMXN - simulatedPrincipalTotalMXN
    );
    const newUtilizationPct =
      cs.creditLimitMXN > 0
        ? round2(((cs.usedBalanceMXN + simulatedPrincipalTotalMXN) / cs.creditLimitMXN) * 100)
        : 0;

    return {
      cardId: cs.card.id,
      cardName: cs.card.name,
      bank: cs.card.bank,
      cutoffDay: cs.card.cutoffDay,
      paymentDueDay: cs.card.paymentDueDay,
      nextCutoffDate: cs.nextCutoffDate,
      nextPaymentDueDate: cs.nextPaymentDueDate,
      creditLimitMXN: cs.creditLimitMXN,
      currentUsedBalanceMXN: cs.usedBalanceMXN,
      currentAvailableCreditMXN: cs.availableCreditMXN,
      currentUtilizationPct: cs.utilizationPct,
      currentRevolvingMXN: cs.revolvingDebtMXN,
      currentMsiMonthlyMXN: cs.monthlyInstallmentBurdenMXN,
      currentAnnualFeeMXN: cs.activeAnnualFeeMXN,
      currentPngiMXN: cs.noInterestPaymentMXN,
      simulatedPurchasesCount: simsForCard.length,
      simulatedPrincipalTotalMXN,
      simulatedImmediateMonthlyMXN,
      simulatedDeferredMonthlyMXN,
      simulatedPeakMonthlyMXN,
      newPngiImmediateMXN,
      newPngiWithDeferredMXN,
      remainingAvailableCreditMXN,
      newUtilizationPct,
      exceedsLimit: remainingAvailableCreditMXN < 0,
    };
  });

  const totalPngiBeforeMXN = round2(cardImpacts.reduce((s, c) => s + c.currentPngiMXN, 0));
  const unassignedImmediateSimMXN = round2(
    simulatedPurchasesComputed
      .filter((s) => !s.input.cardId && s.hitsNextCutoffImmediately)
      .reduce((sum, s) => sum + s.monthlyPaymentMXN, 0)
  );
  const unassignedDeferredSimMXN = round2(
    simulatedPurchasesComputed
      .filter((s) => !s.input.cardId && !s.hitsNextCutoffImmediately)
      .reduce((sum, s) => sum + s.monthlyPaymentMXN, 0)
  );
  const totalImmediateSimMonthlyMXN = round2(
    cardImpacts.reduce((s, c) => s + c.simulatedImmediateMonthlyMXN, 0) + unassignedImmediateSimMXN
  );
  const totalDeferredSimMonthlyMXN = round2(
    cardImpacts.reduce((s, c) => s + c.simulatedDeferredMonthlyMXN, 0) + unassignedDeferredSimMXN
  );
  const totalPeakSimMonthlyMXN = round2(totalImmediateSimMonthlyMXN + totalDeferredSimMonthlyMXN);

  const totalPngiAfterImmediateMXN = round2(totalPngiBeforeMXN + totalImmediateSimMonthlyMXN);
  const totalPngiAfterPeakMXN = round2(totalPngiBeforeMXN + totalPeakSimMonthlyMXN);

  // =========================================================================
  // QUINCENA (1ra & 2da) AND MONTHLY LEFTOVER CASHFLOW BREAKDOWN
  // =========================================================================
  const adjustedMonthlyNetIncomeMXN = round2(baselines.stableMonthlyIncomeMXN * incomeMultiplier);
  const monthlyEssentialExpensesMXN = round2(
    baselines.essentialMonthlyExpenseMXN * expenseMultiplier
  );
  const avgFixedAndRecurringMXN = round2(
    months.length > 0 ? months[0].gastosFijosYRecurrentes : monthlyEssentialExpensesMXN
  );

  // Split income & fixed expenses into Q1 (days 1-15) and Q2 (days 16-31)
  const q1IncomeMXN = round2(adjustedMonthlyNetIncomeMXN * baselines.q1IncomeShare);
  const q2IncomeMXN = round2(adjustedMonthlyNetIncomeMXN - q1IncomeMXN);

  const q1FixedMXN = round2(avgFixedAndRecurringMXN * baselines.q1ExpenseShare);
  const q2FixedMXN = round2(avgFixedAndRecurringMXN - q1FixedMXN);

  // Assign each card's PNGI and simulated cuotas to Q1 (dueDay <= 15) vs Q2 (dueDay >= 16)
  let q1CurrentPngiMXN = 0;
  let q2CurrentPngiMXN = 0;
  let q1SimImmediateMXN = 0;
  let q2SimImmediateMXN = 0;
  let q1SimDeferredMXN = 0;
  let q2SimDeferredMXN = 0;

  for (const ci of cardImpacts) {
    if (ci.paymentDueDay <= 15) {
      q1CurrentPngiMXN = round2(q1CurrentPngiMXN + ci.currentPngiMXN);
      q1SimImmediateMXN = round2(q1SimImmediateMXN + ci.simulatedImmediateMonthlyMXN);
      q1SimDeferredMXN = round2(q1SimDeferredMXN + ci.simulatedDeferredMonthlyMXN);
    } else {
      q2CurrentPngiMXN = round2(q2CurrentPngiMXN + ci.currentPngiMXN);
      q2SimImmediateMXN = round2(q2SimImmediateMXN + ci.simulatedImmediateMonthlyMXN);
      q2SimDeferredMXN = round2(q2SimDeferredMXN + ci.simulatedDeferredMonthlyMXN);
    }
  }
  // Unassigned simulated purchases split 50/50 across quincenas
  if (unassignedImmediateSimMXN > 0) {
    const half = round2(unassignedImmediateSimMXN / 2);
    q1SimImmediateMXN = round2(q1SimImmediateMXN + half);
    q2SimImmediateMXN = round2(q2SimImmediateMXN + (unassignedImmediateSimMXN - half));
  }
  if (unassignedDeferredSimMXN > 0) {
    const half = round2(unassignedDeferredSimMXN / 2);
    q1SimDeferredMXN = round2(q1SimDeferredMXN + half);
    q2SimDeferredMXN = round2(q2SimDeferredMXN + (unassignedDeferredSimMXN - half));
  }

  const buildBucket = (
    label: string,
    sublabel: string,
    incomeMXN: number,
    fixedExpensesMXN: number,
    currentCardPngiMXN: number,
    simulatedPurchasePaymentMXN: number,
    simulatedDeferredLaterMXN: number
  ): CashflowBucketSummary => {
    const leftoverBeforeSimMXN = round2(incomeMXN - fixedExpensesMXN - currentCardPngiMXN);
    const leftoverAfterSimMXN = round2(leftoverBeforeSimMXN - simulatedPurchasePaymentMXN);
    const cls = classifyMargin(leftoverAfterSimMXN, incomeMXN);
    return {
      label,
      sublabel,
      incomeMXN,
      fixedExpensesMXN,
      currentCardPngiMXN,
      simulatedPurchasePaymentMXN,
      simulatedDeferredLaterMXN,
      leftoverBeforeSimMXN,
      leftoverAfterSimMXN,
      ...cls,
    };
  };

  const monthlyBucket = buildBucket(
    'Resumen Mensual',
    'Ingreso mensual completo menos compromisos',
    adjustedMonthlyNetIncomeMXN,
    avgFixedAndRecurringMXN,
    totalPngiBeforeMXN,
    totalImmediateSimMonthlyMXN,
    totalDeferredSimMonthlyMXN
  );

  const q1Bucket = buildBucket(
    '1ra Quincena (días 1–15)',
    'Compromisos y tarjetas con pago días 1–15',
    q1IncomeMXN,
    q1FixedMXN,
    q1CurrentPngiMXN,
    q1SimImmediateMXN,
    q1SimDeferredMXN
  );

  const q2Bucket = buildBucket(
    '2da Quincena (días 16–31)',
    'Compromisos y tarjetas con pago días 16–31',
    q2IncomeMXN,
    q2FixedMXN,
    q2CurrentPngiMXN,
    q2SimImmediateMXN,
    q2SimDeferredMXN
  );

  const cashflowBreakdown: QuincenaMonthlyBreakdown = {
    monthly: monthlyBucket,
    quincena1: q1Bucket,
    quincena2: q2Bucket,
    averagePerQuincenaAfterSimMXN: round2(monthlyBucket.leftoverAfterSimMXN / 2),
    incomeSourceNote: baselines.incomeSourceNote,
    hasQuincenalPattern: baselines.hasQuincenalPattern,
  };

  // =========================================================================
  // SOLVENCY & DEBT CAPACITY ANALYSIS
  // RULE: NEVER evaluate solvency using credit limit alone!
  // =========================================================================
  const avgMsiNext6m = round2(
    months.slice(0, 6).reduce((s, m) => s + m.mensualidadesMSI, 0) / 6
  );
  const avgRevolvingNext6m = round2(
    months.slice(0, 6).reduce((s, m) => s + m.pagoDeudaRevolvente, 0) / 6
  );
  const currentMonthlyDebtServiceMXN = round2(avgMsiNext6m + avgRevolvingNext6m);
  const avgOtherExpensesMXN = round2(
    months.slice(0, 6).reduce((s, m) => s + m.gastosOtrosYRecurrentes, 0) / 6
  );
  const currentMonthlyCommitmentsMXN = round2(currentMonthlyDebtServiceMXN + avgOtherExpensesMXN);

  const currentLiquidCashMXN = metrics.availableDebitMXN;
  const liquidEmergencyAssetsMXN = round2(
    currentLiquidCashMXN +
      investmentAccounts
        .filter(
          (a) =>
            !a.maturityDate ||
            a.compoundingFrequency === 'daily' ||
            a.compoundingFrequency === 'monthly'
        )
        .reduce(
          (s, inv) => s + computeInvestmentBreakdown(inv, db.transactions, todayISO).totalValueMXN,
          0
        )
  );

  const emergencyFundTargetMXN = round2(
    monthlyEssentialExpensesMXN * scenario.emergencyFundMonths
  );
  const emergencyFundCoverageMonths =
    monthlyEssentialExpensesMXN > 0
      ? round2(currentLiquidCashMXN / monthlyEssentialExpensesMXN)
      : currentLiquidCashMXN > 0
        ? 12
        : 0;
  const emergencyFundGapMXN = Math.max(0, round2(emergencyFundTargetMXN - currentLiquidCashMXN));

  const newDebtActive = simulatedPurchasesComputed.length > 0;
  const newDebtMonthlyPaymentMXN = round2(totalPeakSimMonthlyMXN);
  const newDebtTotalInterestMXN = round2(
    simulatedPurchasesComputed.reduce((s, p) => s + p.totalFinancialCostMXN, 0)
  );
  const newDebtTotalPayableMXN = round2(
    simulatedPurchasesComputed.reduce((s, p) => s + p.totalPayableMXN, 0)
  );

  const currentDebtToIncomePct =
    adjustedMonthlyNetIncomeMXN > 0
      ? round2((currentMonthlyDebtServiceMXN / adjustedMonthlyNetIncomeMXN) * 100)
      : currentMonthlyDebtServiceMXN > 0
        ? 100
        : 0;

  const simulatedDebtToIncomePct =
    adjustedMonthlyNetIncomeMXN > 0
      ? round2(
          ((currentMonthlyDebtServiceMXN + newDebtMonthlyPaymentMXN) /
            adjustedMonthlyNetIncomeMXN) *
            100
        )
      : currentMonthlyDebtServiceMXN + newDebtMonthlyPaymentMXN > 0
        ? 100
        : 0;

  const monthlyFreeCashflowBeforeDebtMXN = round2(
    adjustedMonthlyNetIncomeMXN - monthlyEssentialExpensesMXN - currentMonthlyCommitmentsMXN
  );
  const monthlyFreeCashflowAfterDebtMXN = round2(
    monthlyFreeCashflowBeforeDebtMXN - newDebtMonthlyPaymentMXN
  );

  const minLiquidity12mBaseMXN = Math.min(
    currentLiquidCashMXN,
    ...months.map((m) => m.liquidezBase)
  );
  const minLiquidity12mSimulatedMXN = Math.min(
    currentLiquidCashMXN,
    ...months.map((m) => m.liquidezSimulada)
  );
  const firstDeficitMonth = months.find((m) => m.liquidezSimulada < 0);

  const maxByDti = Math.max(
    0,
    round2(
      (adjustedMonthlyNetIncomeMXN * scenario.maxDebtToIncomePct) / 100 -
        currentMonthlyDebtServiceMXN
    )
  );
  const maxByCashflow = Math.max(0, round2(monthlyFreeCashflowBeforeDebtMXN * 0.75));
  const maxSafeMonthlyPaymentMXN = round2(Math.min(maxByDti, maxByCashflow));

  const firstSim = simulatedPurchasesComputed[0];
  const termMonths = Math.max(1, Math.round(firstSim?.input.months ?? newDebt.months ?? 12));
  const monthlyRate =
    Math.max(
      0,
      firstSim && firstSim.input.modality === 'interest'
        ? firstSim.input.annualInterestRate
        : newDebt.annualInterestRate || 0
    ) /
    100 /
    12;

  const maxSafeLumpSumAtTermMXN =
    maxSafeMonthlyPaymentMXN <= 0
      ? 0
      : monthlyRate === 0
        ? round2(maxSafeMonthlyPaymentMXN * termMonths)
        : round2(
            maxSafeMonthlyPaymentMXN *
              ((1 - Math.pow(1 + monthlyRate, -termMonths)) / monthlyRate)
          );

  const maxSafeOneTimeCashSpendMXN = Math.max(
    0,
    round2(currentLiquidCashMXN - emergencyFundTargetMXN)
  );

  const totalAvailableCreditLimitMXN = round2(
    metrics.creditCardSummaries.reduce((s, cs) => s + cs.availableCreditMXN, 0)
  );

  // Verdict logic (strictly multi-factor, NEVER credit limit)
  const reasons: string[] = [];
  const warnings: string[] = [];
  let verdict: SolvencyVerdictLevel = 'viable';

  const exceededCard = cardImpacts.find((c) => c.exceedsLimit);
  if (exceededCard) {
    verdict = 'not_recommended';
    warnings.push(
      `Las compras simuladas exceden el crédito disponible actual en ${exceededCard.cardName} (${exceededCard.remainingAvailableCreditMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}).`
    );
  }

  if (adjustedMonthlyNetIncomeMXN <= 0) {
    verdict = 'not_recommended';
    warnings.push(
      'No se detectan ingresos netos estables registrados o automatizados para respaldar nuevos compromisos.'
    );
  }

  if (minLiquidity12mSimulatedMXN < 0) {
    verdict = 'not_recommended';
    warnings.push(
      `Tu liquidez proyectada cae en déficit (${minLiquidity12mSimulatedMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}) a partir de ${firstDeficitMonth?.monthLabel ?? 'los próximos meses'}.`
    );
  }

  if (monthlyFreeCashflowAfterDebtMXN < 0 || monthlyBucket.leftoverAfterSimMXN < 0) {
    verdict = 'not_recommended';
    warnings.push(
      'El sobrante mensual queda negativo después de cubrir gastos fijos, PNGI vigente de tarjetas y la nueva cuota.'
    );
  }

  if (simulatedDebtToIncomePct > scenario.maxDebtToIncomePct) {
    if (simulatedDebtToIncomePct > scenario.maxDebtToIncomePct + 8) {
      verdict = 'not_recommended';
    } else if (verdict === 'viable') {
      verdict = 'caution';
    }
    warnings.push(
      `El endeudamiento mensual sube a ${simulatedDebtToIncomePct.toFixed(1)}%, superando el límite prudente de ${scenario.maxDebtToIncomePct}% para el escenario ${scenario.label}.`
    );
  }

  if (emergencyFundCoverageMonths < scenario.emergencyFundMonths) {
    if (emergencyFundCoverageMonths < 1.5 && newDebtActive) {
      verdict = verdict === 'not_recommended' ? 'not_recommended' : 'caution';
    } else if (verdict === 'viable') {
      verdict = 'caution';
    }
    warnings.push(
      `Tu fondo de liquidez cubre ${emergencyFundCoverageMonths.toFixed(1)} meses de gastos esenciales (meta ${scenario.label}: ${scenario.emergencyFundMonths} meses).`
    );
  }

  if (newDebtActive && newDebtTotalInterestMXN > 0) {
    warnings.push(
      `El financiamiento agrega ${newDebtTotalInterestMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })} en intereses/comisiones + IVA.`
    );
  }

  if (monthlyBucket.leftoverAfterSimMXN > 0) {
    reasons.push(
      `Te sobran ${monthlyBucket.leftoverAfterSimMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}/mes (${round2(monthlyBucket.leftoverAfterSimMXN / 2).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}/quincena prom.) tras gastos fijos y PNGI total.`
    );
  }
  if (simulatedDebtToIncomePct <= scenario.maxDebtToIncomePct && adjustedMonthlyNetIncomeMXN > 0) {
    reasons.push(
      `Tu carga de deuda (${simulatedDebtToIncomePct.toFixed(1)}%) permanece dentro del umbral saludable (${scenario.maxDebtToIncomePct}%).`
    );
  }
  if (minLiquidity12mSimulatedMXN >= 0) {
    reasons.push(
      `Tu liquidez mínima en los próximos 12 meses se mantiene positiva (${minLiquidity12mSimulatedMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}).`
    );
  }

  const verdictTitle =
    verdict === 'viable'
      ? 'Solvencia saludable: puedes soportar esta compra'
      : verdict === 'caution'
        ? 'Viable con cautela: margen ajustado o fondo de emergencia bajo'
        : 'No recomendable: compromete tu liquidez o excede tu capacidad';

  const verdictSummary =
    verdict === 'viable'
      ? 'Evaluado sobre ingresos netos estables, gastos fijos, PNGI real de tarjetas y liquidez proyectada a 12 meses.'
      : verdict === 'caution'
        ? 'Tu flujo se mantiene positivo, pero el margen de endeudamiento o tu fondo de emergencia quedan ajustados.'
        : 'Tus ingresos netos, compromisos vigentes o el límite de tarjeta indican estrés financiero al sumar esta compra.';

  const totals12m = {
    ingresos: round2(months.reduce((s, m) => s + m.ingresos, 0)),
    egresosTotales: round2(
      months.reduce(
        (s, m) =>
          s +
          m.gastosFijosYRecurrentes +
          m.pngiTotalConSimulacion +
          m.gastosExtraordinarios,
        0
      )
    ),
    msi: round2(months.reduce((s, m) => s + m.mensualidadesMSI, 0)),
    anualidadesTarjetas: round2(months.reduce((s, m) => s + m.anualidadesTarjetas, 0)),
    deudaRevolvente: round2(months.reduce((s, m) => s + m.pagoDeudaRevolvente, 0)),
    pngiTotalConSimulacion: round2(months.reduce((s, m) => s + m.pngiTotalConSimulacion, 0)),
    vencimientosInversion: round2(months.reduce((s, m) => s + m.vencimientosInversion, 0)),
    gastosExtraordinarios: round2(months.reduce((s, m) => s + m.gastosExtraordinarios, 0)),
    nuevaDeuda: round2(months.reduce((s, m) => s + m.nuevaDeudaMensual, 0)),
    flujoNetoSimulado: round2(months.reduce((s, m) => s + m.flujoNetoSimulado, 0)),
    liquidezFinalBase: months[months.length - 1]?.liquidezBase ?? currentLiquidCashMXN,
    liquidezFinalSimulada: months[months.length - 1]?.liquidezSimulada ?? currentLiquidCashMXN,
  };

  return {
    months,
    solvency: {
      verdict,
      verdictTitle,
      verdictSummary,
      stableMonthlyNetIncomeMXN: baselines.stableMonthlyIncomeMXN,
      adjustedMonthlyNetIncomeMXN,
      monthlyEssentialExpensesMXN,
      currentMonthlyCommitmentsMXN,
      currentLiquidCashMXN,
      liquidEmergencyAssetsMXN,
      emergencyFundTargetMXN,
      emergencyFundCoverageMonths,
      emergencyFundGapMXN,
      newDebtMonthlyPaymentMXN,
      newDebtTotalInterestMXN,
      newDebtTotalPayableMXN,
      currentDebtToIncomePct,
      simulatedDebtToIncomePct,
      monthlyFreeCashflowBeforeDebtMXN,
      monthlyFreeCashflowAfterDebtMXN,
      minLiquidity12mBaseMXN,
      minLiquidity12mSimulatedMXN,
      firstDeficitMonthLabel: firstDeficitMonth?.monthLabel ?? null,
      maxSafeMonthlyPaymentMXN,
      maxSafeLumpSumAtTermMXN,
      maxSafeOneTimeCashSpendMXN,
      totalAvailableCreditLimitMXN,
      reasons,
      warnings,
    },
    simulatedPurchasesComputed,
    cardImpacts,
    totalPngiBeforeMXN,
    totalPngiAfterImmediateMXN,
    totalPngiAfterPeakMXN,
    cashflowBreakdown,
    totals12m,
  };
}
