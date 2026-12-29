import { CreditAccount, InstallmentPlan, Transaction } from '../types/finance';
import { computeAccountBalanceMXN, getEffectiveExpenseChargeMXN } from './accounting';
import {
  ActiveCycleAnnualFeeInfo,
  getActiveCycleAnnualFee,
  getInstallmentPlanStats,
} from './installments';
import { getTodayISO, round2 } from '../utils/format';

export interface CreditCardSummary {
  card: CreditAccount;
  creditLimitMXN: number;
  usedBalanceMXN: number;
  creditBalanceFavorMXN: number;
  availableCreditMXN: number;
  utilizationPct: number;
  utilizationLevel: 'optimal' | 'moderate' | 'high';
  revolvingDebtMXN: number;
  msiDebtMXN: number;
  periodBalanceMXN: number;
  postCutoffPurchasesMXN: number;
  noInterestPaymentMXN: number;
  minimumPaymentMXN: number;
  lastCutoffDate: string;
  nextCutoffDate: string;
  daysToNextCutoff: number;
  nextPaymentDueDate: string;
  daysToPaymentDue: number;
  activePlansCount: number;
  monthlyInstallmentBurdenMXN: number;
  // Bonus & Cashback payoff breakdown
  grossPeriodBalanceMXN: number;
  pendingBonusesMXN: number;
  creditedBonusesMXN: number;
  estimatedNetPaymentMXN: number;
  // Active-cycle annual fee (real impact on revolving debt & PNGI when billed & pending)
  activeAnnualFee: ActiveCycleAnnualFeeInfo | null;
  activeAnnualFeeMXN: number;
}

function makeClampedISO(year: number, monthIndex0: number, day: number): string {
  const normalizedYear = year + Math.floor(monthIndex0 / 12);
  const normalizedMonth = ((monthIndex0 % 12) + 12) % 12;
  const maxDay = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.max(1, Math.min(day, maxDay));
  return `${normalizedYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`).getTime();
  const b = new Date(`${toISO}T00:00:00`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function computeCreditCardSummary(
  card: CreditAccount,
  transactions: Transaction[],
  installmentPlans: InstallmentPlan[],
  referenceDate: string = getTodayISO()
): CreditCardSummary {
  const [refYear, refMonth, refDay] = referenceDate.split('-').map(Number);
  const refMonth0 = refMonth - 1;

  // Last & Next cutoff dates relative to referenceDate
  let lastCutoffDate: string;
  let nextCutoffDate: string;

  if (refDay >= card.cutoffDay) {
    lastCutoffDate = makeClampedISO(refYear, refMonth0, card.cutoffDay);
    nextCutoffDate = makeClampedISO(refYear, refMonth0 + 1, card.cutoffDay);
  } else {
    lastCutoffDate = makeClampedISO(refYear, refMonth0 - 1, card.cutoffDay);
    nextCutoffDate = makeClampedISO(refYear, refMonth0, card.cutoffDay);
  }

  // Payment due date corresponds to lastCutoffDate
  const [lcY, lcM] = lastCutoffDate.split('-').map(Number);
  const lcMonth0 = lcM - 1;
  let nextPaymentDueDate =
    card.paymentDueDay >= card.cutoffDay
      ? makeClampedISO(lcY, lcMonth0, card.paymentDueDay)
      : makeClampedISO(lcY, lcMonth0 + 1, card.paymentDueDay);

  // If that payment due date already passed, roll to the one corresponding to nextCutoffDate
  if (nextPaymentDueDate < referenceDate) {
    const [ncY, ncM] = nextCutoffDate.split('-').map(Number);
    const ncMonth0 = ncM - 1;
    nextPaymentDueDate =
      card.paymentDueDay >= card.cutoffDay
        ? makeClampedISO(ncY, ncMonth0, card.paymentDueDay)
        : makeClampedISO(ncY, ncMonth0 + 1, card.paymentDueDay);
  }

  const daysToNextCutoff = Math.max(0, diffDaysISO(referenceDate, nextCutoffDate));
  const daysToPaymentDue = Math.max(0, diffDaysISO(referenceDate, nextPaymentDueDate));

  const activeAnnualFee = getActiveCycleAnnualFee(card, referenceDate);
  const activeAnnualFeeMXN = activeAnnualFee?.affectsUsedBalance
    ? activeAnnualFee.usedBalanceImpactMXN
    : 0;

  const creditLimitMXN = round2(card.creditLimit * card.initialExchangeRate);
  const rawDebt = computeAccountBalanceMXN(card, transactions, referenceDate);
  const usedBalanceMXN = Math.max(0, rawDebt);
  const creditBalanceFavorMXN = rawDebt < 0 ? round2(Math.abs(rawDebt)) : 0;
  const availableCreditMXN = round2(creditLimitMXN - usedBalanceMXN + creditBalanceFavorMXN);
  const utilizationPct = creditLimitMXN > 0 ? round2((usedBalanceMXN / creditLimitMXN) * 100) : 0;
  const utilizationLevel: 'optimal' | 'moderate' | 'high' =
    utilizationPct >= 70 ? 'high' : utilizationPct >= 30 ? 'moderate' : 'optimal';

  // Installment plans belonging to this card
  const cardPlans = installmentPlans.filter((p) => p.accountId === card.id);
  let activePlansCount = 0;
  let rawPendingMsiMXN = 0;
  let monthlyInstallmentBurdenMXN = 0;
  let cycleInstallmentDueMXN = 0;

  for (const plan of cardPlans) {
    const stats = getInstallmentPlanStats(plan);
    if (stats.pendingCount > 0) {
      activePlansCount++;
      rawPendingMsiMXN = round2(rawPendingMsiMXN + stats.remainingBalanceMXN);
      monthlyInstallmentBurdenMXN = round2(monthlyInstallmentBurdenMXN + plan.monthlyPaymentMXN);

      // Installments due up to nextPaymentDueDate belong to current billing statement
      for (const entry of plan.entries) {
        if (entry.status === 'pending' && entry.dueDate <= nextPaymentDueDate) {
          cycleInstallmentDueMXN = round2(cycleInstallmentDueMXN + entry.amountMXN);
        }
      }
    }
  }

  // Cap MSI debt by actual used balance (in case user paid down ahead of schedule)
  const msiDebtMXN = Math.min(usedBalanceMXN, rawPendingMsiMXN);
  const revolvingDebtMXN = Math.max(0, round2(usedBalanceMXN - msiDebtMXN));

  // Post-cutoff purchases & bonus reconciliation summary
  let postCutoffPurchasesMXN = 0;
  let paymentsSinceCutoffMXN = 0;
  let pendingBonusesMXN = 0;
  let creditedBonusesMXN = 0;

  const recentCycleFloor = makeClampedISO(lcY, lcMonth0 - 1, card.cutoffDay);

  for (const tx of transactions) {
    if (tx.status !== 'confirmed' || tx.date > referenceDate) continue;

    if (tx.type === 'expense' && tx.accountId === card.id && tx.promotion) {
      const p = tx.promotion;
      const expected = round2(
        p.expectedCashbackMXN ??
          ((p.bankBonusMXN ?? 0) + (p.cashbackMXN ?? 0) > 0
            ? (p.bankBonusMXN ?? 0) + (p.cashbackMXN ?? 0)
            : p.kind === 'cashback' || p.kind === 'bank_bonus' || p.kind === 'special_promo'
              ? (p.benefitValueMXN ?? 0)
              : 0)
      );
      if (expected > 0 && p.reconciliationStatus !== 'rejected') {
        const creditedDeducted = p.deductedFromCardBalance
          ? round2(p.creditedCashbackMXN ?? 0)
          : 0;
        const creditedNonDeducted =
          !p.deductedFromCardBalance && p.reconciliationStatus === 'credited'
            ? round2(p.creditedCashbackMXN ?? expected)
            : 0;
        const pendingAmt = Math.max(0, round2(expected - creditedDeducted - creditedNonDeducted));
        pendingBonusesMXN = round2(pendingBonusesMXN + pendingAmt);
        if (creditedDeducted > 0 && tx.date >= recentCycleFloor) {
          creditedBonusesMXN = round2(creditedBonusesMXN + creditedDeducted);
        }
      }
    }

    if (tx.date > lastCutoffDate) {
      if (tx.type === 'expense' && tx.accountId === card.id) {
        if (tx.historicalBalanceImpactMXN === 0) continue;
        const modality = tx.promotion?.paymentModality ?? tx.promotion?.kind;
        const isDeferredPayUntil = Boolean(
          tx.promotion?.payUntilEnabled &&
            tx.promotion?.payUntilDate &&
            tx.promotion.payUntilDate > nextPaymentDueDate
        );
        if (isDeferredPayUntil) {
          // Deferred via "Pagar hasta [mes]" — bills in its target future cycle, not immediately
        } else if (
          modality === 'msi' ||
          modality === 'deferred_interest' ||
          modality === 'deferred_fee'
        ) {
          // Only count first installment if due inside this post-cutoff window; otherwise full deferred balance bills in future cycles
          postCutoffPurchasesMXN = round2(
            postCutoffPurchasesMXN + (tx.promotion?.monthlyPaymentMXN ?? 0)
          );
        } else {
          postCutoffPurchasesMXN = round2(postCutoffPurchasesMXN + getEffectiveExpenseChargeMXN(tx));
        }
      }
      if (tx.type === 'cash_withdrawal' && tx.accountId === card.id) {
        const totalCharge = tx.cashWithdrawalFee?.totalCardChargeMXN ?? tx.amountMXN;
        postCutoffPurchasesMXN = round2(postCutoffPurchasesMXN + totalCharge);
      }
      if (
        tx.type === 'card_payment' &&
        !tx.prepaymentPlanId &&
        (tx.toAccountId === card.id || (!tx.toAccountId && tx.accountId === card.id))
      ) {
        paymentsSinceCutoffMXN = round2(paymentsSinceCutoffMXN + tx.amountMXN);
      }
    }
  }

  // Exclude any portion of an active annual fee not due in the already-closed cutoff's PNGI:
  // - Standard mode post-cutoff: full totalMXN belongs to the NEXT cutoff, not closed PNGI.
  // - Deferred subtotal mode: future installments (remaining - currentStatementDueMXN) belong to future cutoffs;
  //   only the active cuota (cuota 1 + 100% IVA on 1st cutoff, or subtotal cuota k) enters closed PNGI.
  if (activeAnnualFee && activeAnnualFee.affectsUsedBalance) {
    const deferredAnnualFeePortion = round2(
      Math.max(0, activeAnnualFee.usedBalanceImpactMXN - activeAnnualFee.currentStatementDueMXN)
    );
    if (deferredAnnualFeePortion > 0) {
      postCutoffPurchasesMXN = round2(postCutoffPurchasesMXN + deferredAnnualFeePortion);
    }
  }

  // Period balance at last cutoff = revolving balance before post-cutoff purchases + current cycle installment due
  const periodRevolving = Math.max(0, round2(revolvingDebtMXN - postCutoffPurchasesMXN));
  const periodBalanceMXN = round2(
    Math.min(usedBalanceMXN, Math.max(0, periodRevolving + cycleInstallmentDueMXN))
  );

  // Pago para no generar intereses (PNGI)
  const noInterestPaymentMXN = round2(
    Math.min(usedBalanceMXN, Math.max(0, periodBalanceMXN - paymentsSinceCutoffMXN))
  );

  // Gross period balance (before bonus deductions) & Net estimated card payment after pending bonuses
  const grossPeriodBalanceMXN =
    usedBalanceMXN > 0 || pendingBonusesMXN > 0
      ? round2(
          (noInterestPaymentMXN > 0 ? noInterestPaymentMXN : usedBalanceMXN) + creditedBonusesMXN
        )
      : 0;
  const basePayable = noInterestPaymentMXN > 0 ? noInterestPaymentMXN : usedBalanceMXN;
  const estimatedNetPaymentMXN = round2(Math.max(0, basePayable - pendingBonusesMXN));

  // Pago mínimo (Mexican CNBV-aligned heuristic: max(minPaymentPct% of balance, 1.5% of limit, 200 MXN), never > usedBalance)
  let minimumPaymentMXN = 0;
  if (usedBalanceMXN > 0 && noInterestPaymentMXN > 0) {
    const pctRule = round2((usedBalanceMXN * (card.minPaymentPct || 5)) / 100);
    const limitRule = round2(creditLimitMXN * 0.015);
    const floorRule = Math.min(200, usedBalanceMXN);
    minimumPaymentMXN = Math.min(noInterestPaymentMXN, Math.max(pctRule, limitRule, floorRule));
  }

  return {
    card,
    creditLimitMXN,
    usedBalanceMXN,
    creditBalanceFavorMXN,
    availableCreditMXN,
    utilizationPct,
    utilizationLevel,
    revolvingDebtMXN,
    msiDebtMXN,
    periodBalanceMXN,
    postCutoffPurchasesMXN,
    noInterestPaymentMXN,
    minimumPaymentMXN,
    lastCutoffDate,
    nextCutoffDate,
    daysToNextCutoff,
    nextPaymentDueDate,
    daysToPaymentDue,
    activePlansCount,
    monthlyInstallmentBurdenMXN,
    grossPeriodBalanceMXN,
    pendingBonusesMXN,
    creditedBonusesMXN,
    estimatedNetPaymentMXN,
    activeAnnualFee,
    activeAnnualFeeMXN,
  };
}
