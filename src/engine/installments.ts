import { InstallmentEntry, InstallmentPlan } from '../types/finance';
import { addMonthsISO, round2 } from '../utils/format';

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
  kind: 'msi' | 'deferred_interest' | 'deferred_fee';
  originalAmountMXN: number;
  totalMonths: number;
  annualInterestRate: number;
  openingFeeMXN: number;
  purchaseDate: string;
  firstChargeDate: string;
  markPaidThroughDate?: string;
}): InstallmentPlan {
  const calc = calculateDeferredFinancing({
    principalMXN: params.originalAmountMXN,
    months: params.totalMonths,
    annualInterestRate: params.kind === 'deferred_interest' ? params.annualInterestRate : 0,
    openingFeeMXN: params.kind === 'msi' ? 0 : params.openingFeeMXN,
    firstChargeDate: params.firstChargeDate,
    markPaidThroughDate: params.markPaidThroughDate,
    spreadFeeAcrossInstallments: params.kind === 'deferred_fee',
  });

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
    purchaseDate: params.purchaseDate,
    firstChargeDate: params.firstChargeDate,
    entries: calc.entries,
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

  return {
    paidCount,
    pendingCount,
    paidAmountMXN,
    remainingBalanceMXN,
    progressPct,
    nextEntry,
  };
}
