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
}

export interface MonthlyProjectionRow {
  monthOffset: number; // 1..12
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "Dic 26"
  ingresos: number;
  gastosEsenciales: number;
  gastosOtrosYRecurrentes: number;
  mensualidadesMSI: number;
  msiPlansCount: number;
  anualidadesTarjetas: number;
  pagoDeudaRevolvente: number;
  aportacionesInversion: number;
  vencimientosInversion: number;
  vencimientosReinvertidos: number;
  gastosExtraordinarios: number;
  nuevaDeudaMensual: number;
  flujoNetoBase: number;
  flujoNetoSimulado: number;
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
  totals12m: {
    ingresos: number;
    egresosTotales: number;
    msi: number;
    anualidadesTarjetas: number;
    deudaRevolvente: number;
    vencimientosInversion: number;
    gastosExtraordinarios: number;
    nuevaDeuda: number;
    flujoNetoSimulado: number;
    liquidezFinalBase: number;
    liquidezFinalSimulada: number;
  };
}

/**
 * Estimates baseline stable monthly net income and essential/non-essential expenses
 * from active automations first, falling back to recent confirmed historical transactions.
 */
function estimateStableBaselines(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  todayISO: string
): {
  stableMonthlyIncomeMXN: number;
  essentialMonthlyExpenseMXN: number;
  nonEssentialMonthlyExpenseMXN: number;
} {
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));
  const p = parseISOParts(todayISO);

  // Inspect next 3 months of active automations to obtain an accurate monthly average
  const rangeStart = formatISOParts(p.year, p.month, 1);
  const endMonthTotal = p.year * 12 + (p.month - 1) + 2;
  const endY = Math.floor(endMonthTotal / 12);
  const endM = (endMonthTotal % 12) + 1;
  const rangeEnd = formatISOParts(endY, endM, getDaysInMonth(endY, endM));

  const upcoming3m = resolveOccurrencesInRange(db, rangeStart, rangeEnd, todayISO);

  let autoIncome3m = 0;
  let autoEssential3m = 0;
  let autoNonEssential3m = 0;

  for (const occ of upcoming3m) {
    if (occ.status === 'skipped') continue;
    if (occ.rule.type === 'income') {
      autoIncome3m += occ.amountMXN;
    } else if (occ.rule.type === 'expense') {
      const cat = categoryMap.get(occ.rule.categoryId);
      if (cat?.isEssential || occ.rule.kind === 'rent' || occ.rule.kind === 'utilities' || occ.rule.kind === 'tuition' || occ.rule.kind === 'insurance' || occ.rule.kind === 'loan') {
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

  const stableMonthlyIncomeMXN = round2(
    autoIncome3m > 0 ? autoIncome3m / 3 : histMonthlyIncome
  );
  const essentialMonthlyExpenseMXN = round2(
    Math.max(autoEssential3m / 3, histEssentialMonthly)
  );
  const nonEssentialMonthlyExpenseMXN = round2(
    Math.max(autoNonEssential3m / 3, histNonEssentialMonthly)
  );

  return {
    stableMonthlyIncomeMXN,
    essentialMonthlyExpenseMXN,
    nonEssentialMonthlyExpenseMXN,
  };
}

/**
 * Full 12-month integrated cashflow projection & solvency simulator.
 * Integrates: active automations, MSI plans, revolving credit card debt,
 * investment maturities, simulated extraordinary expenses, and simulated new debt.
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

  // Compute simulated new debt schedule (if enabled)
  const newDebtActive = newDebt.enabled && newDebt.amountMXN > 0 && newDebt.months >= 1;
  const newDebtCalc = newDebtActive
    ? calculateDeferredFinancing({
        principalMXN: newDebt.amountMXN,
        months: Math.max(1, Math.round(newDebt.months)),
        annualInterestRate: Math.max(0, newDebt.annualInterestRate),
        openingFeeMXN: Math.max(0, newDebt.openingFeeMXN),
        firstChargeDate: todayISO,
      })
    : null;

  // Build 12-month window starting next month (or current month M1..M12)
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

  const globalStart = monthSpecs[0].startISO;
  const globalEnd = monthSpecs[monthSpecs.length - 1].endISO;

  // 1. Resolve all active automation occurrences across the 12-month horizon
  const allOccurrences = resolveOccurrencesInRange(db, globalStart, globalEnd, todayISO);

  // 2. Track remaining revolving debt to model realistic monthly paydown burden
  let simulatedRevolvingDebt = metrics.totalRevolvingDebtMXN;
  const creditCards = db.accounts.filter((a): a is CreditAccount => a.type === 'credit');
  const avgCardMonthlyRate =
    creditCards.length > 0
      ? creditCards.reduce((s, c) => s + c.ordinaryAnnualRate, 0) / creditCards.length / 100 / 12
      : 0.035;

  // 3. Identify investment accounts for maturity cashflows
  const investmentAccounts = db.accounts.filter(
    (a): a is InvestmentAccount => a.type === 'investment' && a.status === 'active'
  );

  // Check if user has explicit active expense automations (to know whether we supplement variable living expenses)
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

    // Income from automations (or fallback baseline)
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
      // Supplement non-automated essential living costs (e.g. groceries/transport) if historical essential > automated essential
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

    // Exact MSI / deferred / pay-until entries due in this calendar month (sum of all overlapping plans)
    let mensualidadesMSI = 0;
    let msiPlansCount = 0;
    for (const plan of db.installmentPlans) {
      for (const entry of plan.entries) {
        if (entry.status === 'pending' && entry.dueDate.startsWith(spec.monthKey)) {
          mensualidadesMSI = round2(mensualidadesMSI + entry.amountMXN);
          msiPlansCount++;
        }
      }
    }

    // Credit card annual fees (including IVA) scheduled in this month (skipping paid/exempt or already-in-revolving current cycle)
    let anualidadesTarjetas = 0;
    for (const card of creditCards) {
      if (card.status !== 'active') continue;
      const af = getCreditCardAnnualFeeForMonth(card, spec.month, spec.year);
      if (!af || af.status === 'paid' || af.status === 'exempt') continue;
      const activeAf = getActiveCycleAnnualFee(card, todayISO);
      if (activeAf && activeAf.affectsCurrentStatement && activeAf.billingYear === spec.year) {
        // Already included in current revolving debt balance — do not double count in month cashflow
        continue;
      }
      anualidadesTarjetas = round2(anualidadesTarjetas + af.totalMXN);
    }

    // Revolving debt service (pay down at least 10% + monthly interest or scheduled card payment if no MSI double-count)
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
        const adjYieldFactor = Math.max(0.1, 1 + scenario.yieldAdjustmentPct / Math.max(1, inv.annualRate || 10));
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

    // Simulated new debt payment in this month
    let nuevaDeudaMensual = 0;
    if (newDebtCalc && spec.offset >= newDebt.startMonthOffset) {
      const installmentIdx = spec.offset - newDebt.startMonthOffset;
      if (installmentIdx >= 0 && installmentIdx < newDebtCalc.entries.length) {
        nuevaDeudaMensual = newDebtCalc.entries[installmentIdx].amountMXN;
        if (installmentIdx === 0 && newDebt.openingFeeMXN > 0) {
          nuevaDeudaMensual = round2(nuevaDeudaMensual + newDebt.openingFeeMXN);
        }
      }
    }

    const flujoNetoBase = round2(
      ingresos +
        vencimientosInversion -
        gastosEsenciales -
        gastosOtrosYRecurrentes -
        mensualidadesMSI -
        anualidadesTarjetas -
        pagoDeudaRevolvente -
        autoInvestments
    );

    const flujoNetoSimulado = round2(flujoNetoBase - gastosExtraordinarios - nuevaDeudaMensual);

    runningCashBase = round2(runningCashBase + flujoNetoBase);
    runningCashSim = round2(runningCashSim + flujoNetoSimulado);

    months.push({
      monthOffset: spec.offset,
      monthKey: spec.monthKey,
      monthLabel: spec.monthLabel,
      ingresos,
      gastosEsenciales,
      gastosOtrosYRecurrentes,
      mensualidadesMSI,
      msiPlansCount,
      anualidadesTarjetas,
      pagoDeudaRevolvente,
      aportacionesInversion: round2(autoInvestments),
      vencimientosInversion,
      vencimientosReinvertidos,
      gastosExtraordinarios,
      nuevaDeudaMensual,
      flujoNetoBase,
      flujoNetoSimulado,
      liquidezBase: runningCashBase,
      liquidezSimulada: runningCashSim,
    });
  }

  // =========================================================================
  // SOLVENCY & DEBT CAPACITY ANALYSIS
  // RULE: NEVER evaluate solvency using credit limit alone!
  // Grounded strictly in: stable net income, essential expenses, current commitments,
  // liquid cash, and emergency fund coverage.
  // =========================================================================
  const adjustedMonthlyNetIncomeMXN = round2(baselines.stableMonthlyIncomeMXN * incomeMultiplier);
  const monthlyEssentialExpensesMXN = round2(baselines.essentialMonthlyExpenseMXN * expenseMultiplier);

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
        .filter((a) => !a.maturityDate || a.compoundingFrequency === 'daily' || a.compoundingFrequency === 'monthly')
        .reduce((s, inv) => s + computeInvestmentBreakdown(inv, db.transactions, todayISO).totalValueMXN, 0)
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

  const newDebtMonthlyPaymentMXN = newDebtCalc ? newDebtCalc.monthlyPaymentMXN : 0;
  const newDebtTotalInterestMXN = newDebtCalc ? newDebtCalc.totalFinancialCostMXN : 0;
  const newDebtTotalPayableMXN = newDebtCalc ? newDebtCalc.totalPayableMXN : 0;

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

  // Max safe additional monthly payment:
  // Must satisfy BOTH: (1) DTI <= scenario.maxDebtToIncomePct, AND (2) leaves >= 15% buffer of free cashflow
  const maxByDti = Math.max(
    0,
    round2(
      (adjustedMonthlyNetIncomeMXN * scenario.maxDebtToIncomePct) / 100 -
        currentMonthlyDebtServiceMXN
    )
  );
  const maxByCashflow = Math.max(0, round2(monthlyFreeCashflowBeforeDebtMXN * 0.75));
  const maxSafeMonthlyPaymentMXN = round2(Math.min(maxByDti, maxByCashflow));

  // Reverse-calculate max safe purchase lump sum at the chosen term & rate
  const termMonths = Math.max(1, Math.round(newDebt.months || 12));
  const monthlyRate = Math.max(0, newDebt.annualInterestRate || 0) / 100 / 12;
  const maxSafeLumpSumAtTermMXN =
    maxSafeMonthlyPaymentMXN <= 0
      ? 0
      : monthlyRate === 0
        ? round2(maxSafeMonthlyPaymentMXN * termMonths)
        : round2(
            maxSafeMonthlyPaymentMXN *
              ((1 - Math.pow(1 + monthlyRate, -termMonths)) / monthlyRate)
          );

  // Max safe one-time cash spend without breaking emergency fund target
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

  if (monthlyFreeCashflowAfterDebtMXN < 0) {
    verdict = 'not_recommended';
    warnings.push(
      'El flujo libre mensual queda negativo después de cubrir gastos esenciales, compromisos actuales y la nueva cuota.'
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
      `El financiamiento agrega ${newDebtTotalInterestMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })} en intereses y comisiones.`
    );
  }

  if (monthlyFreeCashflowAfterDebtMXN > 0) {
    reasons.push(
      `Mantienes un flujo libre mensual positivo de ${monthlyFreeCashflowAfterDebtMXN.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })} tras gastos esenciales y compromisos.`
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
  if (emergencyFundCoverageMonths >= scenario.emergencyFundMonths) {
    reasons.push(
      `Tu liquidez actual cumple con la meta de fondo de emergencia (${emergencyFundCoverageMonths.toFixed(1)} meses de gastos esenciales).`
    );
  }

  const verdictTitle =
    verdict === 'viable'
      ? 'Solvencia saludable: puedes soportar este escenario'
      : verdict === 'caution'
        ? 'Viable con cautela: vigila tu margen y fondo de emergencia'
        : 'No recomendable: compromete tu liquidez o capacidad de pago';

  const verdictSummary =
    verdict === 'viable'
      ? 'Evaluado sobre ingresos netos estables, gastos esenciales, compromisos vigentes y liquidez real (independiente de tu límite de crédito disponible).'
      : verdict === 'caution'
        ? 'Aunque tu flujo no entra en déficit inmediato, el margen de endeudamiento o tu fondo de emergencia quedan por debajo del objetivo del escenario.'
        : 'Aunque tengas línea disponible en tus tarjetas, tus ingresos netos estables, gastos esenciales y liquidez proyectada no soportan este compromiso sin estrés financiero.';

  const totals12m = {
    ingresos: round2(months.reduce((s, m) => s + m.ingresos, 0)),
    egresosTotales: round2(
      months.reduce(
        (s, m) =>
          s +
          m.gastosEsenciales +
          m.gastosOtrosYRecurrentes +
          m.mensualidadesMSI +
          m.anualidadesTarjetas +
          m.pagoDeudaRevolvente +
          m.aportacionesInversion +
          m.gastosExtraordinarios +
          m.nuevaDeudaMensual,
        0
      )
    ),
    msi: round2(months.reduce((s, m) => s + m.mensualidadesMSI, 0)),
    anualidadesTarjetas: round2(months.reduce((s, m) => s + m.anualidadesTarjetas, 0)),
    deudaRevolvente: round2(months.reduce((s, m) => s + m.pagoDeudaRevolvente, 0)),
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
    totals12m,
  };
}
