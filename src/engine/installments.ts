import {
  Account,
  AnnualFeeCycleStatus,
  CreditAccount,
  InitialMsiDraft,
  InstallmentEntry,
  InstallmentPlan,
} from '../types/finance';
import { addMonthsISO, getTodayISO, MONTHS_FULL_ES, MONTHS_SHORT_ES, round2 } from '../utils/format';

export interface FeeIVABreakdown {
  baseFeeMXN: number;
  includeIVA: boolean;
  ivaPct: number;
  ivaMXN: number;
  totalFeeMXN: number;
}

/**
 * Calculates commission / annual fee breakdown with configurable IVA (16% default).
 */
export function calculateFeeWithIVA(params: {
  principalMXN?: number;
  feeType: 'pct' | 'fixed';
  feeValue: number;
  includeIVA: boolean;
  ivaPct?: number;
}): FeeIVABreakdown {
  const safeVal = Math.max(0, Number(params.feeValue) || 0);
  const principal = Math.max(0, Number(params.principalMXN) || 0);
  const baseFeeMXN =
    params.feeType === 'pct' ? round2((principal * safeVal) / 100) : round2(safeVal);
  const ivaPct = params.includeIVA ? Math.max(0, Number(params.ivaPct ?? 16)) : 0;
  const ivaMXN = params.includeIVA ? round2((baseFeeMXN * ivaPct) / 100) : 0;
  const totalFeeMXN = round2(baseFeeMXN + ivaMXN);
  return {
    baseFeeMXN,
    includeIVA: params.includeIVA,
    ivaPct,
    ivaMXN,
    totalFeeMXN,
  };
}

/**
 * Formats a human-readable Spanish label for "Pagar hasta [mes año]", e.g. "Paga hasta Marzo 2027".
 */
export function formatPayUntilLabel(payUntilDate?: string): string {
  if (!payUntilDate || payUntilDate.length < 7) return '';
  const [yStr, mStr] = payUntilDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) return `Paga hasta ${payUntilDate}`;
  return `Paga hasta ${MONTHS_FULL_ES[m - 1]} ${y}`;
}

function makeClampedISO(year: number, monthIndex0: number, day: number): string {
  const normalizedYear = year + Math.floor(monthIndex0 / 12);
  const normalizedMonth = ((monthIndex0 % 12) + 12) % 12;
  const maxDay = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.max(1, Math.min(day, maxDay));
  return `${normalizedYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Computes the first billing payment due date for a purchase on a credit card,
 * honoring an optional "Pagar hasta [fecha]" deferred start date.
 */
export function computeFirstChargeDateForCard(params: {
  purchaseDate: string;
  cutoffDay: number;
  paymentDueDay: number;
  payUntilEnabled?: boolean;
  payUntilDate?: string;
}): string {
  if (params.payUntilEnabled && params.payUntilDate && /^\d{4}-\d{2}-\d{2}$/.test(params.payUntilDate)) {
    return params.payUntilDate;
  }
  const [py, pm, pd] = params.purchaseDate.split('-').map(Number);
  if (!py || !pm || !pd) return addMonthsISO(getTodayISO(), 1);
  const pMonth0 = pm - 1;
  const cutoffDay = Math.max(1, Math.min(31, params.cutoffDay || 15));
  const dueDay = Math.max(1, Math.min(31, params.paymentDueDay || 5));

  // Cutoff cycle in which this purchase lands
  const cutoffMonth0 = pd <= cutoffDay ? pMonth0 : pMonth0 + 1;
  // Payment due date after that cutoff
  const dueMonth0 = dueDay >= cutoffDay ? cutoffMonth0 : cutoffMonth0 + 1;
  return makeClampedISO(py, dueMonth0, dueDay);
}

export interface DeferredCalculation {
  principalMXN: number;
  months: number;
  annualInterestRate: number;
  openingFeeMXN: number;
  monthlyPaymentMXN: number;
  totalInterestMXN: number;
  totalFinancialCostMXN: number;
  totalPayableMXN: number;
  entries: InstallmentEntry[];
}

export function calculateDeferredFinancing(params: {
  principalMXN: number;
  months: number;
  annualInterestRate: number;
  openingFeeMXN: number;
  firstChargeDate: string;
  markPaidThroughDate?: string;
  spreadFeeAcrossInstallments?: boolean;
}): DeferredCalculation {
  const principal = Math.max(0, round2(params.principalMXN));
  const months = Math.max(1, Math.round(params.months));
  const annualRate = Math.max(0, params.annualInterestRate);
  const openingFee = Math.max(0, round2(params.openingFeeMXN));

  // Deferred with fee (fee + optional IVA added to financed balance and split across installments)
  if (params.spreadFeeAcrossInstallments && annualRate === 0) {
    const totalPayableMXN = round2(principal + openingFee);
    const monthlyPayment = round2(totalPayableMXN / months);
    const basePrincipalPart = round2(principal / months);
    const baseFeePart = round2(openingFee / months);

    const entries: InstallmentEntry[] = [];
    let remPrincipal = principal;
    let remFee = openingFee;

    for (let i = 1; i <= months; i++) {
      const dueDate = addMonthsISO(params.firstChargeDate, i - 1);
      const isLast = i === months;
      const principalPart = isLast ? round2(remPrincipal) : basePrincipalPart;
      const feePart = isLast ? round2(remFee) : baseFeePart;
      const paymentAmt = round2(principalPart + feePart);

      remPrincipal = Math.max(0, round2(remPrincipal - principalPart));
      remFee = Math.max(0, round2(remFee - feePart));

      const isPaid = Boolean(params.markPaidThroughDate && dueDate <= params.markPaidThroughDate);

      entries.push({
        installmentNumber: i,
        dueDate,
        amountMXN: paymentAmt,
        principalMXN: principalPart,
        interestMXN: feePart,
        status: isPaid ? 'paid' : 'pending',
        paidDate: isPaid ? dueDate : undefined,
      });
    }

    return {
      principalMXN: principal,
      months,
      annualInterestRate: 0,
      openingFeeMXN: openingFee,
      monthlyPaymentMXN: monthlyPayment,
      totalInterestMXN: 0,
      totalFinancialCostMXN: openingFee,
      totalPayableMXN,
      entries,
    };
  }

  const monthlyRate = annualRate / 100 / 12;
  let monthlyPayment = 0;

  if (monthlyRate === 0) {
    monthlyPayment = round2(principal / months);
  } else {
    const factor = Math.pow(1 + monthlyRate, months);
    monthlyPayment = round2((principal * (monthlyRate * factor)) / (factor - 1));
  }

  const entries: InstallmentEntry[] = [];
  let remainingPrincipal = principal;
  let totalInterest = 0;

  for (let i = 1; i <= months; i++) {
    const dueDate = addMonthsISO(params.firstChargeDate, i - 1);
    const interest = monthlyRate === 0 ? 0 : round2(remainingPrincipal * monthlyRate);
    let principalPart = round2(monthlyPayment - interest);
    let paymentAmt = monthlyPayment;

    if (i === months) {
      principalPart = round2(remainingPrincipal);
      paymentAmt = round2(principalPart + interest);
    }

    remainingPrincipal = Math.max(0, round2(remainingPrincipal - principalPart));
    totalInterest = round2(totalInterest + interest);

    const isPaid = Boolean(params.markPaidThroughDate && dueDate <= params.markPaidThroughDate);

    entries.push({
      installmentNumber: i,
      dueDate,
      amountMXN: paymentAmt,
      principalMXN: principalPart,
      interestMXN: interest,
      status: isPaid ? 'paid' : 'pending',
      paidDate: isPaid ? dueDate : undefined,
    });
  }

  const totalFinancialCostMXN = round2(totalInterest + openingFee);
  const totalPayableMXN = round2(principal + totalFinancialCostMXN);

  return {
    principalMXN: principal,
    months,
    annualInterestRate: annualRate,
    openingFeeMXN: openingFee,
    monthlyPaymentMXN: monthlyPayment,
    totalInterestMXN: totalInterest,
    totalFinancialCostMXN,
    totalPayableMXN,
    entries,
  };
}

export function createInstallmentPlan(params: {
  id: string;
  transactionId: string;
  accountId: string;
  description: string;
  merchant: string;
  kind: 'msi' | 'deferred_interest' | 'deferred_fee' | 'one_time_deferred';
  originalAmountMXN: number;
  totalMonths: number;
  annualInterestRate: number;
  openingFeeMXN: number;
  feeBaseMXN?: number;
  feeIvaPct?: number;
  feeIVAMXN?: number;
  purchaseDate: string;
  firstChargeDate: string;
  payUntilDate?: string;
  payUntilLabel?: string;
  promoSummary?: string;
  expectedBenefitMXN?: number;
  markPaidThroughDate?: string;
}): InstallmentPlan {
  const effectiveMonths = params.kind === 'one_time_deferred' ? 1 : Math.max(1, params.totalMonths);
  const calc = calculateDeferredFinancing({
    principalMXN: params.originalAmountMXN,
    months: effectiveMonths,
    annualInterestRate: params.kind === 'deferred_interest' ? params.annualInterestRate : 0,
    openingFeeMXN:
      params.kind === 'msi' || params.kind === 'one_time_deferred' ? 0 : params.openingFeeMXN,
    firstChargeDate: params.firstChargeDate,
    markPaidThroughDate: params.markPaidThroughDate,
    spreadFeeAcrossInstallments: params.kind === 'deferred_fee',
  });

  const lastChargeDate = calc.entries[calc.entries.length - 1]?.dueDate ?? params.firstChargeDate;

  return {
    id: params.id,
    transactionId: params.transactionId,
    accountId: params.accountId,
    description: params.description,
    merchant: params.merchant,
    kind: params.kind,
    originalAmountMXN: calc.principalMXN,
    totalFinancialCostMXN: calc.totalFinancialCostMXN,
    totalPayableMXN: calc.totalPayableMXN,
    monthlyPaymentMXN: calc.monthlyPaymentMXN,
    totalMonths: calc.months,
    annualInterestRate: calc.annualInterestRate,
    openingFeeMXN: calc.openingFeeMXN,
    feeBaseMXN: params.feeBaseMXN,
    feeIvaPct: params.feeIvaPct,
    feeIVAMXN: params.feeIVAMXN,
    purchaseDate: params.purchaseDate,
    firstChargeDate: params.firstChargeDate,
    lastChargeDate,
    payUntilDate: params.payUntilDate,
    payUntilLabel: params.payUntilLabel,
    promoSummary: params.promoSummary,
    expectedBenefitMXN: params.expectedBenefitMXN,
    entries: calc.entries,
  };
}

export interface HistoricalMovementPreview {
  valid: boolean;
  originalAmountMXN: number;
  instantDiscountMXN: number;
  financedPrincipalMXN: number;
  feeBreakdown: FeeIVABreakdown;
  totalInterestMXN: number;
  totalFinancialCostMXN: number;
  totalPayableMXN: number;
  monthlyPaymentMXN: number;
  totalMonths: number;
  paidCount: number;
  pendingCount: number;
  paidAmountMXN: number;
  remainingBalanceMXN: number;
  firstChargeDate: string;
  lastChargeDate: string;
  payUntilLabel: string;
  expectedBankBonusMXN: number;
  expectedCashbackMXN: number;
  totalExpectedBenefitMXN: number;
  createsPlan: boolean;
  planKind: InstallmentPlan['kind'] | null;
  entries: InstallmentEntry[];
}

/**
 * Automatically evaluates a historical/existing card movement or promotion from its original
 * purchase date to todayISO, determining elapsed installments, remaining installments,
 * real remaining balance, IVA-inclusive fees, and deferred "Pagar hasta..." schedules.
 */
export function calculateHistoricalMovementPreview(
  draft: InitialMsiDraft,
  cardConfig: { cutoffDay: number; paymentDueDay: number },
  todayISO: string = getTodayISO()
): HistoricalMovementPreview {
  const originalAmountMXN = Math.max(0, round2(Number(draft.amountMXN) || 0));
  const modality = draft.paymentModality ?? 'msi';
  const purchaseDate =
    draft.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(draft.purchaseDate)
      ? draft.purchaseDate
      : todayISO;

  // Instant discount
  const rawDiscVal = Math.max(0, Number(draft.discountValue) || 0);
  const instantDiscountMXN =
    rawDiscVal > 0
      ? draft.discountType === 'pct'
        ? Math.min(originalAmountMXN, round2((originalAmountMXN * rawDiscVal) / 100))
        : Math.min(originalAmountMXN, round2(rawDiscVal))
      : 0;
  const financedPrincipalMXN = Math.max(0, round2(originalAmountMXN - instantDiscountMXN));

  // Benefits
  const bonusPct = Math.max(0, Number(draft.bankBonusPct) || 0);
  const rawBonus = bonusPct > 0 ? round2((financedPrincipalMXN * bonusPct) / 100) : 0;
  const bonusCap = Math.max(0, Number(draft.bankBonusCapMXN) || 0);
  const expectedBankBonusMXN = bonusCap > 0 ? Math.min(rawBonus, bonusCap) : rawBonus;

  const cbPct = Math.max(0, Number(draft.cashbackPct) || 0);
  const rawCb = cbPct > 0 ? round2((financedPrincipalMXN * cbPct) / 100) : 0;
  const cbCap = Math.max(0, Number(draft.cashbackCapMXN) || 0);
  const expectedCashbackMXN = cbCap > 0 ? Math.min(rawCb, cbCap) : rawCb;
  const totalExpectedBenefitMXN = round2(expectedBankBonusMXN + expectedCashbackMXN);

  // Commission + IVA (default 16%)
  const feeApplies = modality === 'deferred_fee' || modality === 'deferred_interest';
  const feeBreakdown = feeApplies
    ? calculateFeeWithIVA({
        principalMXN: financedPrincipalMXN,
        feeType: draft.feeType ?? 'pct',
        feeValue: Math.max(0, Number(draft.feeValue) || 0),
        includeIVA: draft.feeIncludeIVA !== false,
        ivaPct: draft.feeIvaPct ?? 16,
      })
    : { baseFeeMXN: 0, includeIVA: false, ivaPct: 0, ivaMXN: 0, totalFeeMXN: 0 };

  const payUntilEnabled = Boolean(draft.payUntilEnabled && draft.payUntilDate);
  const payUntilLabel = payUntilEnabled ? formatPayUntilLabel(draft.payUntilDate) : '';

  const firstChargeDate = computeFirstChargeDateForCard({
    purchaseDate,
    cutoffDay: cardConfig.cutoffDay,
    paymentDueDay: cardConfig.paymentDueDay,
    payUntilEnabled,
    payUntilDate: draft.payUntilDate,
  });

  // One-time non-deferred movement (1 exhibición)
  if (modality === 'one_time' && !payUntilEnabled) {
    const isAlreadyPastDue = firstChargeDate < todayISO;
    const paidCount = isAlreadyPastDue ? 1 : 0;
    const pendingCount = isAlreadyPastDue ? 0 : 1;
    const remainingBalanceMXN = pendingCount > 0 ? financedPrincipalMXN : 0;
    return {
      valid: originalAmountMXN > 0,
      originalAmountMXN,
      instantDiscountMXN,
      financedPrincipalMXN,
      feeBreakdown,
      totalInterestMXN: 0,
      totalFinancialCostMXN: 0,
      totalPayableMXN: financedPrincipalMXN,
      monthlyPaymentMXN: financedPrincipalMXN,
      totalMonths: 1,
      paidCount,
      pendingCount,
      paidAmountMXN: isAlreadyPastDue ? financedPrincipalMXN : 0,
      remainingBalanceMXN,
      firstChargeDate,
      lastChargeDate: firstChargeDate,
      payUntilLabel: '',
      expectedBankBonusMXN,
      expectedCashbackMXN,
      totalExpectedBenefitMXN,
      createsPlan: false,
      planKind: null,
      entries: [],
    };
  }

  const planKind: InstallmentPlan['kind'] =
    modality === 'one_time' ? 'one_time_deferred' : modality;
  const totalMonths =
    planKind === 'one_time_deferred'
      ? 1
      : Math.max(1, Math.min(72, Math.round(Number(draft.totalMonths) || 6)));

  const calc = calculateDeferredFinancing({
    principalMXN: financedPrincipalMXN,
    months: totalMonths,
    annualInterestRate:
      planKind === 'deferred_interest' ? Math.max(0, Number(draft.annualInterestRate) || 0) : 0,
    openingFeeMXN:
      planKind === 'deferred_fee' || planKind === 'deferred_interest'
        ? feeBreakdown.totalFeeMXN
        : 0,
    firstChargeDate,
    markPaidThroughDate: undefined,
    spreadFeeAcrossInstallments: planKind === 'deferred_fee',
  });

  // Mark installments paid either by manual override or strictly prior to todayISO
  const hasManualPaidOverride =
    Boolean(draft.useManualProgress) &&
    draft.paidCountOverride !== undefined &&
    Number.isFinite(Number(draft.paidCountOverride));
  const clampedManualPaid = hasManualPaidOverride
    ? Math.max(0, Math.min(totalMonths, Math.round(Number(draft.paidCountOverride))))
    : 0;

  const entries: InstallmentEntry[] = calc.entries.map((entry, idx) => {
    const isPaid = hasManualPaidOverride ? idx < clampedManualPaid : entry.dueDate < todayISO;
    return {
      ...entry,
      status: isPaid ? 'paid' : 'pending',
      paidDate: isPaid ? entry.dueDate : undefined,
    };
  });

  let paidCount = 0;
  let paidAmountMXN = 0;
  let remainingBalanceMXN = 0;
  for (const e of entries) {
    if (e.status === 'paid') {
      paidCount++;
      paidAmountMXN = round2(paidAmountMXN + e.amountMXN);
    } else {
      remainingBalanceMXN = round2(remainingBalanceMXN + e.amountMXN);
    }
  }
  const pendingCount = entries.length - paidCount;
  const lastChargeDate = entries[entries.length - 1]?.dueDate ?? firstChargeDate;

  return {
    valid: originalAmountMXN > 0,
    originalAmountMXN,
    instantDiscountMXN,
    financedPrincipalMXN,
    feeBreakdown,
    totalInterestMXN: calc.totalInterestMXN,
    totalFinancialCostMXN: calc.totalFinancialCostMXN,
    totalPayableMXN: calc.totalPayableMXN,
    monthlyPaymentMXN: calc.monthlyPaymentMXN,
    totalMonths,
    paidCount,
    pendingCount,
    paidAmountMXN,
    remainingBalanceMXN,
    firstChargeDate,
    lastChargeDate,
    payUntilLabel,
    expectedBankBonusMXN,
    expectedCashbackMXN,
    totalExpectedBenefitMXN,
    createsPlan: true,
    planKind,
    entries,
  };
}

/**
 * Builds an InstallmentPlan for a pre-existing MSI purchase captured as part of a credit card's
 * initial debt, marking already-elapsed installments as 'paid' and remaining installments as 'pending'
 * so total card debt is NEVER duplicated.
 */
export function createPreExistingMsiPlan(params: {
  id: string;
  ownerId?: string;
  accountId: string;
  description: string;
  amountMXN: number;
  amountMode?: 'remaining' | 'total';
  totalMonths: number;
  remainingMonths: number;
  firstNextDueDate: string;
  purchaseDate: string;
}): InstallmentPlan {
  const totalMonths = Math.max(1, Math.round(params.totalMonths));
  const remainingMonths = Math.max(1, Math.min(totalMonths, Math.round(params.remainingMonths)));
  const paidMonths = totalMonths - remainingMonths;
  const inputAmount = Math.max(0, round2(params.amountMXN));

  const monthlyPaymentMXN =
    params.amountMode === 'total'
      ? round2(inputAmount / totalMonths)
      : round2(inputAmount / remainingMonths);

  const targetRemainingTotal =
    params.amountMode === 'total'
      ? round2(monthlyPaymentMXN * remainingMonths)
      : inputAmount;

  const originalAmountMXN =
    params.amountMode === 'total'
      ? inputAmount
      : round2(monthlyPaymentMXN * paidMonths + targetRemainingTotal);

  const entries: InstallmentEntry[] = [];
  let remainingBucket = targetRemainingTotal;

  for (let i = 1; i <= totalMonths; i++) {
    const isPaid = i <= paidMonths;
    const offsetMonths = i - paidMonths - 1; // negative for past paid, 0 for next due, +1.. for future
    const dueDate = addMonthsISO(params.firstNextDueDate, offsetMonths);

    let amt = monthlyPaymentMXN;
    if (!isPaid) {
      if (i === totalMonths) {
        amt = Math.max(0, round2(remainingBucket));
      } else {
        remainingBucket = round2(remainingBucket - amt);
      }
    }

    entries.push({
      installmentNumber: i,
      dueDate,
      amountMXN: amt,
      principalMXN: amt,
      interestMXN: 0,
      status: isPaid ? 'paid' : 'pending',
      paidDate: isPaid ? dueDate : undefined,
    });
  }

  return {
    id: params.id,
    ownerId: params.ownerId,
    transactionId: `initial_msi_${params.id}`,
    accountId: params.accountId,
    description: params.description.trim() || 'Compra previa a MSI',
    merchant: 'MSI previo (saldo inicial)',
    kind: 'msi',
    isPreExistingInitial: true,
    originalAmountMXN,
    totalFinancialCostMXN: 0,
    totalPayableMXN: originalAmountMXN,
    monthlyPaymentMXN,
    totalMonths,
    annualInterestRate: 0,
    openingFeeMXN: 0,
    purchaseDate: params.purchaseDate,
    firstChargeDate: entries[0]?.dueDate ?? params.firstNextDueDate,
    lastChargeDate: entries[entries.length - 1]?.dueDate ?? params.firstNextDueDate,
    entries,
  };
}

export interface InstallmentPlanStats {
  paidCount: number;
  pendingCount: number;
  paidAmountMXN: number;
  remainingBalanceMXN: number;
  progressPct: number;
  nextEntry: InstallmentEntry | null;
  lastEntry: InstallmentEntry | null;
}

export function getInstallmentPlanStats(plan: InstallmentPlan): InstallmentPlanStats {
  let paidCount = 0;
  let paidAmountMXN = 0;
  let remainingBalanceMXN = 0;
  let nextEntry: InstallmentEntry | null = null;

  for (const entry of plan.entries) {
    if (entry.status === 'paid') {
      paidCount++;
      paidAmountMXN = round2(paidAmountMXN + entry.amountMXN);
    } else {
      remainingBalanceMXN = round2(remainingBalanceMXN + entry.amountMXN);
      if (!nextEntry) {
        nextEntry = entry;
      }
    }
  }

  const pendingCount = plan.entries.length - paidCount;
  const progressPct = plan.entries.length > 0 ? (paidCount / plan.entries.length) * 100 : 100;
  const lastEntry = plan.entries.length > 0 ? plan.entries[plan.entries.length - 1] : null;

  return {
    paidCount,
    pendingCount,
    paidAmountMXN,
    remainingBalanceMXN,
    progressPct,
    nextEntry,
    lastEntry,
  };
}

export interface MonthlyStackedInstallmentItem {
  planId: string;
  accountId: string;
  cardName: string;
  description: string;
  kind: InstallmentPlan['kind'];
  installmentNumber: number;
  totalMonths: number;
  dueDate: string;
  amountMXN: number;
  status: 'paid' | 'pending';
  payUntilLabel?: string;
}

export interface MonthlyStackedScheduleBucket {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "Mar 2027"
  monthFullLabel: string; // e.g. "Marzo 2027"
  items: MonthlyStackedInstallmentItem[];
  totalAmountMXN: number;
  pendingAmountMXN: number;
  paidAmountMXN: number;
  plansCount: number;
  byCard: Array<{ cardId: string; cardName: string; totalMXN: number; count: number }>;
}

/**
 * Groups all installment plan entries by calendar month (YYYY-MM) so the user can see each
 * individual overlapping purchase/promotion AND the exact accumulated monthly total.
 */
export function computeMonthlyStackedInstallments(
  plans: InstallmentPlan[],
  accounts: Account[],
  options?: {
    onlyPending?: boolean;
    cardId?: string;
    fromMonthKey?: string; // YYYY-MM
    maxMonths?: number;
  }
): MonthlyStackedScheduleBucket[] {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const map = new Map<string, MonthlyStackedInstallmentItem[]>();

  for (const plan of plans) {
    if (options?.cardId && options.cardId !== 'all' && plan.accountId !== options.cardId) {
      continue;
    }
    const cardName = accountMap.get(plan.accountId)?.name ?? 'Tarjeta';
    for (const entry of plan.entries) {
      if (options?.onlyPending && entry.status !== 'pending') continue;
      const monthKey = entry.dueDate.slice(0, 7);
      if (options?.fromMonthKey && monthKey < options.fromMonthKey) continue;
      const arr = map.get(monthKey) ?? [];
      arr.push({
        planId: plan.id,
        accountId: plan.accountId,
        cardName,
        description: plan.description,
        kind: plan.kind,
        installmentNumber: entry.installmentNumber,
        totalMonths: plan.totalMonths,
        dueDate: entry.dueDate,
        amountMXN: entry.amountMXN,
        status: entry.status,
        payUntilLabel: plan.payUntilLabel,
      });
      map.set(monthKey, arr);
    }
  }

  const sortedKeys = Array.from(map.keys()).sort();
  const slicedKeys = options?.maxMonths ? sortedKeys.slice(0, options.maxMonths) : sortedKeys;

  return slicedKeys.map((monthKey) => {
    const items = (map.get(monthKey) ?? []).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const [yStr, mStr] = monthKey.split('-');
    const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
    let totalAmountMXN = 0;
    let pendingAmountMXN = 0;
    let paidAmountMXN = 0;
    const cardTotals = new Map<string, { cardId: string; cardName: string; totalMXN: number; count: number }>();

    for (const item of items) {
      totalAmountMXN = round2(totalAmountMXN + item.amountMXN);
      if (item.status === 'pending') {
        pendingAmountMXN = round2(pendingAmountMXN + item.amountMXN);
      } else {
        paidAmountMXN = round2(paidAmountMXN + item.amountMXN);
      }
      const existing = cardTotals.get(item.accountId);
      if (existing) {
        existing.totalMXN = round2(existing.totalMXN + item.amountMXN);
        existing.count += 1;
      } else {
        cardTotals.set(item.accountId, {
          cardId: item.accountId,
          cardName: item.cardName,
          totalMXN: item.amountMXN,
          count: 1,
        });
      }
    }

    return {
      monthKey,
      monthLabel: `${MONTHS_SHORT_ES[mIdx]} ${yStr}`,
      monthFullLabel: `${MONTHS_FULL_ES[mIdx]} ${yStr}`,
      items,
      totalAmountMXN,
      pendingAmountMXN,
      paidAmountMXN,
      plansCount: items.length,
      byCard: Array.from(cardTotals.values()).sort((a, b) => b.totalMXN - a.totalMXN),
    };
  });
}

export interface AnnualFeeInstallmentScheduleEntry {
  installmentNumber: number;
  totalInstallments: number;
  subtotalPartMXN: number;
  ivaPartMXN: number;
  amountMXN: number;
  statementCutoffDate: string;
  statementDueDate: string;
  statementCutoffLabel: string;
  paymentMonthLabel: string;
}

export interface ActiveCycleAnnualFeeInfo {
  chargeDate: string; // YYYY-MM-DD
  billingYear: number;
  baseMXN: number;
  ivaMXN: number;
  ivaPct: number;
  totalMXN: number;
  status: AnnualFeeCycleStatus; // 'pending' | 'paid' | 'exempt'
  isExempt: boolean;
  isBilledInActiveCycle: boolean;
  /** True when billed strictly AFTER the last closed cutoff (adds to used balance, enters NEXT cutoff, NOT closed PNGI) */
  isPostCutoff: boolean;
  /** True when the annual fee adds to the card's total used balance right now */
  affectsUsedBalance: boolean;
  /** True when the annual fee belongs to the ALREADY CLOSED cutoff statement's PNGI */
  affectsCurrentPNGI: boolean;
  /** Alias for affectsUsedBalance for compatibility */
  affectsCurrentStatement: boolean;
  /** Exact amount currently added to used card balance (full total for standard; remaining cuotas for deferred) */
  usedBalanceImpactMXN: number;
  /** Exact amount currently due in the closed cutoff's PNGI (0 if post-cutoff or exempt; cuota k if deferred) */
  currentStatementDueMXN: number;
  /** True when "Simular diferimiento de subtotal (IVA en 1er corte)" is active */
  isDeferredSubtotal: boolean;
  deferSubtotalMonths: number;
  /** Active installment schedule when deferred (empty if standard) */
  deferredSchedule: AnnualFeeInstallmentScheduleEntry[];
  /** Current installment demanded in the closed cutoff's PNGI, if any */
  activeInstallment: AnnualFeeInstallmentScheduleEntry | null;
  /** Cutoff date of the statement this annual fee enters (YYYY-MM-DD) */
  statementCutoffDate: string;
  /** Payment due date of that statement (YYYY-MM-DD) */
  statementDueDate: string;
  /** Formatted cutoff label, e.g. "22 Dic" */
  statementCutoffLabel: string;
  /** Formatted payment month label, e.g. "Enero" */
  paymentMonthLabel: string;
  /** Informative summary, e.g. "Entra al corte del 22 Dic · Pago en Enero" */
  cycleSummaryLabel: string;
}

function makeClampedAnnualISO(year: number, month1to12: number, day: number): string {
  const normalizedYear = year + Math.floor((month1to12 - 1) / 12);
  const normalizedMonth = (((month1to12 - 1) % 12) + 12) % 12;
  const maxDay = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.max(1, Math.min(day, maxDay));
  return `${normalizedYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function computeAnnualFeeStatementCycle(
  chargeDate: string,
  cutoffDay: number,
  paymentDueDay: number
): {
  statementCutoffDate: string;
  statementDueDate: string;
  statementCutoffLabel: string;
  paymentMonthLabel: string;
  cycleSummaryLabel: string;
} {
  const [cY, cM, cD] = chargeDate.split('-').map(Number);
  const safeCutoff = Math.max(1, Math.min(31, cutoffDay || 15));
  const safeDue = Math.max(1, Math.min(31, paymentDueDay || 5));

  // Charge on or before cutoff day enters that month's cutoff; strictly after enters NEXT month's cutoff.
  const statementCutoffDate =
    cD <= safeCutoff
      ? makeClampedAnnualISO(cY, cM, safeCutoff)
      : makeClampedAnnualISO(cY, cM + 1, safeCutoff);

  const [scY, scM, scD] = statementCutoffDate.split('-').map(Number);
  const statementDueDate =
    safeDue >= safeCutoff
      ? makeClampedAnnualISO(scY, scM, safeDue)
      : makeClampedAnnualISO(scY, scM + 1, safeDue);

  const [, sdM] = statementDueDate.split('-').map(Number);
  const statementCutoffLabel = `${scD} ${MONTHS_SHORT_ES[Math.max(0, Math.min(11, scM - 1))]}`;
  const paymentMonthLabel = MONTHS_FULL_ES[Math.max(0, Math.min(11, sdM - 1))];
  const cycleSummaryLabel = `Entra al corte del ${statementCutoffLabel} · Pago en ${paymentMonthLabel}`;

  return {
    statementCutoffDate,
    statementDueDate,
    statementCutoffLabel,
    paymentMonthLabel,
    cycleSummaryLabel,
  };
}

/**
 * Builds the penny-exact installment schedule for a deferred annual fee:
 * - 100% of IVA is charged in the 1st applicable cutoff statement.
 * - Subtotal (without IVA) is divided evenly across `months` installments,
 *   with any penny rounding difference absorbed into the final installment.
 */
export function buildAnnualFeeDeferredSchedule(params: {
  baseMXN: number;
  ivaMXN: number;
  months: number;
  firstCutoffDate: string;
  cutoffDay: number;
  paymentDueDay: number;
}): AnnualFeeInstallmentScheduleEntry[] {
  const base = Math.max(0, round2(params.baseMXN));
  const iva = Math.max(0, round2(params.ivaMXN));
  const totalInstallments = Math.max(1, Math.min(36, Math.round(params.months || 1)));
  const [scY, scM] = params.firstCutoffDate.split('-').map(Number);
  const safeCutoff = Math.max(1, Math.min(31, params.cutoffDay || 15));
  const safeDue = Math.max(1, Math.min(31, params.paymentDueDay || 5));

  const perInstallmentBase = round2(base / totalInstallments);
  let remainingBase = base;
  const entries: AnnualFeeInstallmentScheduleEntry[] = [];

  for (let i = 1; i <= totalInstallments; i++) {
    const isFirst = i === 1;
    const isLast = i === totalInstallments;
    const subtotalPartMXN = isLast ? round2(remainingBase) : perInstallmentBase;
    remainingBase = round2(remainingBase - subtotalPartMXN);
    const ivaPartMXN = isFirst ? iva : 0;
    const amountMXN = round2(subtotalPartMXN + ivaPartMXN);

    const cutISO = makeClampedAnnualISO(scY, scM + (i - 1), safeCutoff);
    const [cutY, cutM, cutD] = cutISO.split('-').map(Number);
    const dueISO =
      safeDue >= safeCutoff
        ? makeClampedAnnualISO(cutY, cutM, safeDue)
        : makeClampedAnnualISO(cutY, cutM + 1, safeDue);
    const [, dueM] = dueISO.split('-').map(Number);

    entries.push({
      installmentNumber: i,
      totalInstallments,
      subtotalPartMXN,
      ivaPartMXN,
      amountMXN,
      statementCutoffDate: cutISO,
      statementDueDate: dueISO,
      statementCutoffLabel: `${cutD} ${MONTHS_SHORT_ES[Math.max(0, Math.min(11, cutM - 1))]}`,
      paymentMonthLabel: MONTHS_FULL_ES[Math.max(0, Math.min(11, dueM - 1))],
    });
  }

  return entries;
}

/**
 * Evaluates a credit card's annual fee (with IVA) against the card's cutoff and payment due dates:
 * - Standard mode (`deferSubtotalEnabled` falsy — default):
 *   - Full total with IVA enters the statement cycle corresponding to chargeDate (or excluded if 'exempt').
 *   - If billed AFTER last closed cutoff (`chargeDate > lastCutoffDate`), adds to used balance as post-cutoff
 *     without inflating the already-closed cutoff's PNGI.
 * - Deferred subtotal simulation mode (`deferSubtotalEnabled === true`):
 *   - 100% of IVA is required in the 1st applicable cutoff; subtotal without IVA is split across N monthly
 *     installments (penny-adjusted on final installment).
 *   - Used balance reflects remaining unpaid installments; closed-cutoff PNGI reflects only the installment
 *     due for that cutoff (cuota 1 + IVA on 1st cutoff, cuota k on subsequent cutoffs).
 */
export function getActiveCycleAnnualFee(
  card: CreditAccount,
  referenceDate: string = getTodayISO()
): ActiveCycleAnnualFeeInfo | null {
  const af = card.annualFee;
  if (!af || !af.enabled || af.totalWithIVAMXN <= 0) return null;
  if (card.status === 'closed') return null;

  const [refYear, refMonth, refDay] = referenceDate.split('-').map(Number);
  if (!refYear || !refMonth || !refDay) return null;

  const cutoffDay = Math.max(1, Math.min(31, card.cutoffDay || 15));
  const paymentDueDay = Math.max(1, Math.min(31, card.paymentDueDay || 5));
  const lastCutoffDate =
    refDay >= cutoffDay
      ? makeClampedAnnualISO(refYear, refMonth, cutoffDay)
      : makeClampedAnnualISO(refYear, refMonth - 1, cutoffDay);

  const chargeMonth = Math.max(1, Math.min(12, Math.round(af.chargeMonth || 1)));
  const chargeDay = Math.max(1, Math.min(31, Math.round(af.chargeDay || cutoffDay)));
  const baseMXN = round2(af.amountWithoutIVAMXN);
  const ivaMXN = round2(af.ivaMXN);
  const ivaPct = af.includeIVA ? af.ivaPct : 0;
  const totalMXN = round2(af.totalWithIVAMXN);

  const isDeferredSubtotal = Boolean(af.deferSubtotalEnabled);
  const deferSubtotalMonths = isDeferredSubtotal
    ? Math.max(1, Math.min(36, Math.round(af.deferSubtotalMonths || 3)))
    : 1;

  // Check candidate years (current year and previous year for cross-year billing / deferred installments)
  const candidateYears = isDeferredSubtotal ? [refYear, refYear - 1, refYear - 2] : [refYear, refYear - 1];
  for (const billingYear of candidateYears) {
    const chargeDate = makeClampedAnnualISO(billingYear, chargeMonth, chargeDay);
    const cycle = computeAnnualFeeStatementCycle(chargeDate, cutoffDay, paymentDueDay);
    const deferredSchedule = isDeferredSubtotal
      ? buildAnnualFeeDeferredSchedule({
          baseMXN,
          ivaMXN,
          months: deferSubtotalMonths,
          firstCutoffDate: cycle.statementCutoffDate,
          cutoffDay,
          paymentDueDay,
        })
      : [];

    const windowEndDate = isDeferredSubtotal
      ? deferredSchedule[deferredSchedule.length - 1]?.statementDueDate ?? cycle.statementDueDate
      : cycle.statementDueDate;

    if (chargeDate <= referenceDate && referenceDate <= windowEndDate) {
      const rawStatus: AnnualFeeCycleStatus = af.settledYears?.[String(billingYear)] ?? 'pending';
      const isExempt = rawStatus === 'exempt';

      if (!isDeferredSubtotal) {
        const isPostCutoff = chargeDate > lastCutoffDate;
        const affectsUsedBalance = !isExempt;
        const affectsCurrentPNGI = !isExempt && !isPostCutoff;
        const usedBalanceImpactMXN = affectsUsedBalance ? totalMXN : 0;
        const currentStatementDueMXN = affectsCurrentPNGI ? totalMXN : 0;

        return {
          chargeDate,
          billingYear,
          baseMXN,
          ivaMXN,
          ivaPct,
          totalMXN,
          status: isExempt ? 'exempt' : 'pending',
          isExempt,
          isBilledInActiveCycle: true,
          isPostCutoff,
          affectsUsedBalance,
          affectsCurrentPNGI,
          affectsCurrentStatement: affectsUsedBalance,
          usedBalanceImpactMXN,
          currentStatementDueMXN,
          isDeferredSubtotal: false,
          deferSubtotalMonths: 1,
          deferredSchedule: [],
          activeInstallment: null,
          ...cycle,
        };
      }

      // Deferred subtotal mode
      const unpaidEntries = deferredSchedule.filter((e) => e.statementDueDate >= referenceDate);
      const remainingTotalMXN = round2(unpaidEntries.reduce((s, e) => s + e.amountMXN, 0));
      const activeInstallment =
        unpaidEntries.find((e) => e.statementCutoffDate <= lastCutoffDate) ?? null;

      const isPostCutoff = chargeDate > lastCutoffDate && !activeInstallment;
      const affectsUsedBalance = !isExempt && remainingTotalMXN > 0;
      const affectsCurrentPNGI = !isExempt && Boolean(activeInstallment);
      const usedBalanceImpactMXN = affectsUsedBalance ? remainingTotalMXN : 0;
      const currentStatementDueMXN =
        affectsCurrentPNGI && activeInstallment ? activeInstallment.amountMXN : 0;

      const firstEntry = deferredSchedule[0];
      const deferredSummaryLabel =
        firstEntry && deferSubtotalMonths > 1
          ? `1er corte ${firstEntry.statementCutoffLabel} (${firstEntry.paymentMonthLabel}) · ${deferSubtotalMonths} cuotas`
          : cycle.cycleSummaryLabel;

      return {
        chargeDate,
        billingYear,
        baseMXN,
        ivaMXN,
        ivaPct,
        totalMXN,
        status: isExempt ? 'exempt' : 'pending',
        isExempt,
        isBilledInActiveCycle: true,
        isPostCutoff,
        affectsUsedBalance,
        affectsCurrentPNGI,
        affectsCurrentStatement: affectsUsedBalance,
        usedBalanceImpactMXN,
        currentStatementDueMXN,
        isDeferredSubtotal: true,
        deferSubtotalMonths,
        deferredSchedule,
        activeInstallment,
        ...cycle,
        cycleSummaryLabel: deferredSummaryLabel,
      };
    }
  }

  // Upcoming annual fee (not yet billed as of referenceDate)
  const thisYearDate = makeClampedAnnualISO(refYear, chargeMonth, chargeDay);
  const nextBillingYear = thisYearDate > referenceDate ? refYear : refYear + 1;
  const nextChargeDate = makeClampedAnnualISO(nextBillingYear, chargeMonth, chargeDay);
  const nextCycle = computeAnnualFeeStatementCycle(nextChargeDate, cutoffDay, paymentDueDay);
  const nextRawStatus: AnnualFeeCycleStatus = af.settledYears?.[String(nextBillingYear)] ?? 'pending';
  const nextIsExempt = nextRawStatus === 'exempt';
  const nextDeferredSchedule = isDeferredSubtotal
    ? buildAnnualFeeDeferredSchedule({
        baseMXN,
        ivaMXN,
        months: deferSubtotalMonths,
        firstCutoffDate: nextCycle.statementCutoffDate,
        cutoffDay,
        paymentDueDay,
      })
    : [];
  const nextFirstEntry = nextDeferredSchedule[0];
  const nextCycleSummary =
    isDeferredSubtotal && nextFirstEntry && deferSubtotalMonths > 1
      ? `1er corte ${nextFirstEntry.statementCutoffLabel} (${nextFirstEntry.paymentMonthLabel}) · ${deferSubtotalMonths} cuotas`
      : nextCycle.cycleSummaryLabel;

  return {
    chargeDate: nextChargeDate,
    billingYear: nextBillingYear,
    baseMXN,
    ivaMXN,
    ivaPct,
    totalMXN,
    status: nextIsExempt ? 'exempt' : 'pending',
    isExempt: nextIsExempt,
    isBilledInActiveCycle: false,
    isPostCutoff: false,
    affectsUsedBalance: false,
    affectsCurrentPNGI: false,
    affectsCurrentStatement: false,
    usedBalanceImpactMXN: 0,
    currentStatementDueMXN: 0,
    isDeferredSubtotal,
    deferSubtotalMonths,
    deferredSchedule: nextDeferredSchedule,
    activeInstallment: null,
    ...nextCycle,
    cycleSummaryLabel: nextCycleSummary,
  };
}

/**
 * Helper to compute credit card annual fee charge(s) for a specific month (1..12) and optional year.
 * - Standard mode: returns the full total with IVA on `chargeMonth`.
 * - Deferred subtotal mode: returns the exact installment due in that calendar month (with 100% IVA
 *   on installment 1 and subtotal/N on installments 1..N, penny-adjusted on installment N).
 */
export function getCreditCardAnnualFeeForMonth(
  card: CreditAccount,
  month1to12: number,
  year?: number
): {
  totalMXN: number;
  baseMXN: number;
  ivaMXN: number;
  ivaPct: number;
  day: number;
  status: AnnualFeeCycleStatus;
  cycleSummaryLabel: string;
  isDeferredSubtotal: boolean;
  installmentNumber?: number;
  totalInstallments?: number;
} | null {
  const af = card.annualFee;
  if (!af || !af.enabled || af.totalWithIVAMXN <= 0) return null;

  const cutoffDay = Math.max(1, Math.min(31, card.cutoffDay || 15));
  const paymentDueDay = Math.max(1, Math.min(31, card.paymentDueDay || 5));
  const chargeMonth = Math.max(1, Math.min(12, Math.round(af.chargeMonth || 1)));
  const day = Math.max(1, Math.min(31, Math.round(af.chargeDay || cutoffDay)));
  const refYear = year ?? Number(getTodayISO().slice(0, 4));

  // Standard banking rule (toggle OFF — default)
  if (!af.deferSubtotalEnabled) {
    if (chargeMonth !== month1to12) return null;
    const rawStatus: AnnualFeeCycleStatus =
      year !== undefined ? af.settledYears?.[String(year)] ?? 'pending' : 'pending';
    const status: AnnualFeeCycleStatus = rawStatus === 'exempt' ? 'exempt' : 'pending';
    const chargeISO = makeClampedAnnualISO(refYear, month1to12, day);
    const cycle = computeAnnualFeeStatementCycle(chargeISO, cutoffDay, paymentDueDay);

    return {
      totalMXN: round2(af.totalWithIVAMXN),
      baseMXN: round2(af.amountWithoutIVAMXN),
      ivaMXN: round2(af.ivaMXN),
      ivaPct: af.includeIVA ? af.ivaPct : 0,
      day,
      status,
      cycleSummaryLabel: cycle.cycleSummaryLabel,
      isDeferredSubtotal: false,
    };
  }

  // Deferred subtotal simulation mode (toggle ON): check billingYear = refYear, refYear - 1, refYear - 2
  const months = Math.max(1, Math.min(36, Math.round(af.deferSubtotalMonths || 3)));
  const targetYM = `${refYear}-${String(month1to12).padStart(2, '0')}`;
  const candidateYears = [refYear, refYear - 1, refYear - 2];

  for (const billingYear of candidateYears) {
    const chargeISO = makeClampedAnnualISO(billingYear, chargeMonth, day);
    const cycle = computeAnnualFeeStatementCycle(chargeISO, cutoffDay, paymentDueDay);
    const schedule = buildAnnualFeeDeferredSchedule({
      baseMXN: af.amountWithoutIVAMXN,
      ivaMXN: af.ivaMXN,
      months,
      firstCutoffDate: cycle.statementCutoffDate,
      cutoffDay,
      paymentDueDay,
    });

    const hit = schedule.find((e) => e.statementDueDate.startsWith(targetYM));
    if (hit) {
      const rawStatus: AnnualFeeCycleStatus =
        year !== undefined ? af.settledYears?.[String(billingYear)] ?? 'pending' : 'pending';
      const status: AnnualFeeCycleStatus = rawStatus === 'exempt' ? 'exempt' : 'pending';
      const dueDay = Number(hit.statementDueDate.slice(8, 10)) || paymentDueDay;
      const summaryLabel =
        hit.installmentNumber === 1 && hit.ivaPartMXN > 0
          ? `Cuota 1/${hit.totalInstallments} (Subtotal + IVA 100%) · Corte ${hit.statementCutoffLabel}`
          : `Cuota ${hit.installmentNumber}/${hit.totalInstallments} (Subtotal diferido) · Corte ${hit.statementCutoffLabel}`;

      return {
        totalMXN: hit.amountMXN,
        baseMXN: hit.subtotalPartMXN,
        ivaMXN: hit.ivaPartMXN,
        ivaPct: hit.ivaPartMXN > 0 && af.includeIVA ? af.ivaPct : 0,
        day: dueDay,
        status,
        cycleSummaryLabel: summaryLabel,
        isDeferredSubtotal: true,
        installmentNumber: hit.installmentNumber,
        totalInstallments: hit.totalInstallments,
      };
    }
  }

  return null;
}

