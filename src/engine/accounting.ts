import {
  Account,
  CompoundingFrequency,
  InvestmentAccount,
  Transaction,
} from '../types/finance';
import { getActiveCycleAnnualFee } from './installments';
import { getTodayISO, round2 } from '../utils/format';

/**
 * Effective MXN charge of an expense on an account:
 * - For deferred purchases with interest, the total credit commitment includes the financial cost.
 * - For instant discounts, the net charged amount is reduced by the discount value.
 */
export function getEffectiveExpenseChargeMXN(tx: Transaction): number {
  if (tx.type !== 'expense') return tx.amountMXN;
  const p = tx.promotion;
  if (!p) return tx.amountMXN;

  const discount =
    p.discountMXN !== undefined && p.discountMXN > 0
      ? p.discountMXN
      : p.kind === 'instant_discount' && p.benefitValueMXN
        ? p.benefitValueMXN
        : 0;

  let effective = Math.max(0, round2(tx.amountMXN - discount));

  const modality = p.paymentModality ?? p.kind;
  if (
    (modality === 'deferred_interest' || modality === 'deferred_fee') &&
    p.totalFinancialCostMXN &&
    p.totalFinancialCostMXN > 0
  ) {
    effective = round2(effective + p.totalFinancialCostMXN);
  }

  return effective;
}

function getCompoundingPeriodsPerYear(freq: CompoundingFrequency): number {
  switch (freq) {
    case 'daily':
      return 365;
    case 'weekly':
      return 52;
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'semiannual':
      return 2;
    case 'annual':
    case 'maturity':
    default:
      return 1;
  }
}

export interface InvestmentBreakdown {
  yieldType: 'fixed' | 'variable';
  principalMXN: number;
  /** Strictly formula-estimated accrued returns (fixed) or unrealized capital gain/loss (variable) */
  estimatedAccruedReturnsMXN: number;
  /** Strictly returns effectively obtained/confirmed (realizedReturnsMXN + confirmed income tx / dividends) */
  realizedReturnsMXN: number;
  /** Combined returns (estimated/unrealized + realized) */
  accruedReturnsMXN: number;
  totalValueMXN: number;
  /** Variable-yield market valuation metrics */
  marketValueMXN: number;
  capitalGainMXN: number;
  capitalGainPct: number;
  taxWithholdingPct: number;
  taxBase: 'returns' | 'capital';
  annualGrossProjectedYieldMXN: number;
  annualEstimatedTaxMXN: number;
  annualProjectedYieldMXN: number; // Net annual projected yield after tax
  monthlyNetProjectedYieldMXN: number;
  effectiveNetAnnualRatePct: number;
  termDays: number | null;
  daysToMaturity: number | null;
}

/**
 * Computes investment principal + clearly separated estimated vs effectively realized returns,
 * including configurable taxes/withholdings and monthly/annual net projections.
 */
export function computeInvestmentBreakdown(
  account: InvestmentAccount,
  transactions: Transaction[],
  asOfDate: string = getTodayISO()
): InvestmentBreakdown {
  const yieldType: 'fixed' | 'variable' = account.yieldType === 'variable' ? 'variable' : 'fixed';
  const initialMXN = round2(account.initialCapital * account.initialExchangeRate);
  let principal = initialMXN;
  let realizedYields = Math.max(0, round2(account.realizedReturnsMXN || 0));

  const taxWithholdingPct = Math.max(0, Number(account.taxWithholdingPct ?? 0));
  const taxBase = account.taxBase ?? 'returns';

  const openMs = new Date(`${account.openingDate}T00:00:00`).getTime();
  const matMs =
    yieldType === 'fixed' && account.maturityDate
      ? new Date(`${account.maturityDate}T00:00:00`).getTime()
      : null;
  const endMs = new Date(`${asOfDate}T00:00:00`).getTime();

  const computedTermDays =
    yieldType === 'variable'
      ? null
      : account.termDays && account.termDays > 0
        ? account.termDays
        : matMs !== null && Number.isFinite(openMs)
          ? Math.max(1, Math.round((matMs - openMs) / (1000 * 60 * 60 * 24)))
          : null;

  const daysToMaturity =
    matMs !== null && Number.isFinite(endMs)
      ? Math.round((matMs - endMs) / (1000 * 60 * 60 * 24))
      : null;

  // Track chronological cash flows to calculate accurate pro-rata returns
  const cashFlows: Array<{ date: string; amount: number }> = [];
  if (account.openingDate <= asOfDate) {
    cashFlows.push({ date: account.openingDate, amount: initialMXN });
  } else {
    return {
      yieldType,
      principalMXN: 0,
      estimatedAccruedReturnsMXN: 0,
      realizedReturnsMXN: 0,
      accruedReturnsMXN: 0,
      totalValueMXN: 0,
      marketValueMXN: 0,
      capitalGainMXN: 0,
      capitalGainPct: 0,
      taxWithholdingPct,
      taxBase,
      annualGrossProjectedYieldMXN: 0,
      annualEstimatedTaxMXN: 0,
      annualProjectedYieldMXN: 0,
      monthlyNetProjectedYieldMXN: 0,
      effectiveNetAnnualRatePct: 0,
      termDays: computedTermDays,
      daysToMaturity,
    };
  }

  for (const tx of transactions) {
    if (tx.status !== 'confirmed' || tx.date > asOfDate || tx.date < account.openingDate) continue;

    if (tx.type === 'investment') {
      if (tx.toAccountId === account.id || (!tx.toAccountId && tx.accountId === account.id)) {
        principal = round2(principal + tx.amountMXN);
        cashFlows.push({ date: tx.date, amount: tx.amountMXN });
      }
    } else if (tx.type === 'withdrawal') {
      if (tx.accountId === account.id) {
        principal = round2(principal - tx.amountMXN);
        cashFlows.push({ date: tx.date, amount: -tx.amountMXN });
      }
    } else if (tx.type === 'transfer') {
      if (tx.toAccountId === account.id) {
        principal = round2(principal + tx.amountMXN);
        cashFlows.push({ date: tx.date, amount: tx.amountMXN });
      } else if (tx.accountId === account.id) {
        principal = round2(principal - tx.amountMXN);
        cashFlows.push({ date: tx.date, amount: -tx.amountMXN });
      }
    } else if (tx.type === 'income' && tx.accountId === account.id) {
      realizedYields = round2(realizedYields + tx.amountMXN);
    } else if (tx.type === 'adjustment' && tx.accountId === account.id) {
      const delta = tx.adjustmentDirection === 'decrease' ? -tx.amountMXN : tx.amountMXN;
      principal = round2(principal + delta);
      cashFlows.push({ date: tx.date, amount: delta });
    }
  }

  const safePrincipal = Math.max(0, round2(principal));
  const realizedReturnsMXN = round2(realizedYields);

  // Renta Variable (Acciones, ETFs, FIBRAs, Cripto): valuación por valor de mercado actual
  if (yieldType === 'variable') {
    const computedFromUnits =
      account.units && account.units > 0 && account.unitPrice && account.unitPrice > 0
        ? round2(account.units * account.unitPrice * account.initialExchangeRate)
        : undefined;

    const marketValueMXN =
      account.status === 'closed'
        ? 0
        : computedFromUnits !== undefined
          ? computedFromUnits
          : typeof account.currentMarketValueMXN === 'number' && account.currentMarketValueMXN >= 0
            ? round2(account.currentMarketValueMXN)
            : safePrincipal;

    const capitalGainMXN = round2(marketValueMXN - safePrincipal);
    const capitalGainPct =
      safePrincipal > 0 ? round2((capitalGainMXN / safePrincipal) * 100) : 0;

    return {
      yieldType: 'variable',
      principalMXN: safePrincipal,
      estimatedAccruedReturnsMXN: capitalGainMXN,
      realizedReturnsMXN,
      accruedReturnsMXN: round2(capitalGainMXN + realizedReturnsMXN),
      totalValueMXN: marketValueMXN,
      marketValueMXN,
      capitalGainMXN,
      capitalGainPct,
      taxWithholdingPct,
      taxBase,
      annualGrossProjectedYieldMXN: 0,
      annualEstimatedTaxMXN: 0,
      annualProjectedYieldMXN: 0,
      monthlyNetProjectedYieldMXN: 0,
      effectiveNetAnnualRatePct: 0,
      termDays: null,
      daysToMaturity: null,
    };
  }

  // Tasa Fija (CETES, Pagarés, SOFIPOs, Bonos)
  const rate = Math.max(0, account.annualRate) / 100;
  const n = getCompoundingPeriodsPerYear(account.compoundingFrequency);

  let accruedGross = 0;
  for (const cf of cashFlows) {
    const startMs = new Date(`${cf.date}T00:00:00`).getTime();
    const diffDays = Math.max(0, (endMs - startMs) / (1000 * 60 * 60 * 24));
    const years = diffDays / 365;
    if (years <= 0 || rate === 0) continue;

    const growthFactor = account.reinvest
      ? Math.pow(1 + rate / n, n * years) - 1
      : rate * years;

    accruedGross += cf.amount * growthFactor;
  }

  // Apply tax withholding estimation on formula-estimated accrued returns
  let estimatedNetAccrued = Math.max(0, accruedGross);
  if (taxWithholdingPct > 0) {
    if (taxBase === 'capital') {
      const elapsedYears = Math.max(0, (endMs - openMs) / (1000 * 60 * 60 * 24 * 365));
      const capitalTax = Math.max(0, principal) * (taxWithholdingPct / 100) * elapsedYears;
      estimatedNetAccrued = Math.max(0, estimatedNetAccrued - capitalTax);
    } else {
      estimatedNetAccrued = estimatedNetAccrued * (1 - Math.min(100, taxWithholdingPct) / 100);
    }
  }

  const estimatedAccruedReturnsMXN = round2(estimatedNetAccrued);
  const totalReturns = round2(estimatedAccruedReturnsMXN + realizedReturnsMXN);
  const totalValue = account.status === 'closed' ? 0 : round2(safePrincipal + totalReturns);

  const effectiveGrossAnnualRate = account.reinvest
    ? Math.pow(1 + rate / n, n) - 1
    : rate;
  const annualGrossProjectedYieldMXN = round2(totalValue * effectiveGrossAnnualRate);

  const annualEstimatedTaxMXN =
    taxWithholdingPct > 0
      ? taxBase === 'capital'
        ? round2(totalValue * (taxWithholdingPct / 100))
        : round2(annualGrossProjectedYieldMXN * (Math.min(100, taxWithholdingPct) / 100))
      : 0;

  const annualProjectedYieldMXN = Math.max(
    0,
    round2(annualGrossProjectedYieldMXN - annualEstimatedTaxMXN)
  );
  const monthlyNetProjectedYieldMXN = round2(annualProjectedYieldMXN / 12);
  const effectiveNetAnnualRatePct =
    totalValue > 0 ? round2((annualProjectedYieldMXN / totalValue) * 100) : 0;

  return {
    yieldType: 'fixed',
    principalMXN: safePrincipal,
    estimatedAccruedReturnsMXN,
    realizedReturnsMXN,
    accruedReturnsMXN: totalReturns,
    totalValueMXN: totalValue,
    marketValueMXN: totalValue,
    capitalGainMXN: 0,
    capitalGainPct: 0,
    taxWithholdingPct,
    taxBase,
    annualGrossProjectedYieldMXN,
    annualEstimatedTaxMXN,
    annualProjectedYieldMXN,
    monthlyNetProjectedYieldMXN,
    effectiveNetAnnualRatePct,
    termDays: computedTermDays,
    daysToMaturity,
  };
}

export interface PortfolioProjectionPoint {
  month: string;
  capitalBase: number;
  valorConReinversion: number;
  valorSinReinversion: number;
  rendimientoNetoAcumulado: number;
  impuestosEstimadosAcum: number;
}

/**
 * Projects total investment portfolio growth over N months comparing compounding with reinvestment
 * vs simple yield without reinvestment, after configured taxes/withholdings.
 */
export function projectInvestmentPortfolioMonths(
  accounts: InvestmentAccount[],
  transactions: Transaction[],
  horizonMonths = 24,
  monthlyExtraContributionMXN = 0,
  asOfDate: string = getTodayISO()
): PortfolioProjectionPoint[] {
  const active = accounts.filter((a) => a.status === 'active');
  const states = active.map((acc) => {
    const brk = computeInvestmentBreakdown(acc, transactions, asOfDate);
    return {
      acc,
      baseCapital: brk.principalMXN,
      reinvestValue: brk.totalValueMXN,
      simplePrincipal: brk.totalValueMXN,
      simpleYieldAccum: 0,
      netRateAnnual: Math.max(0, brk.effectiveNetAnnualRatePct) / 100,
      grossRateAnnual: Math.max(0, acc.annualRate) / 100,
      taxAccum: 0,
    };
  });

  const points: PortfolioProjectionPoint[] = [];
  const totalBaseStart = round2(states.reduce((s, st) => s + st.baseCapital, 0));

  for (let m = 0; m <= horizonMonths; m++) {
    const valReinv = round2(states.reduce((s, st) => s + st.reinvestValue, 0));
    const valSimple = round2(
      states.reduce((s, st) => s + st.simplePrincipal + st.simpleYieldAccum, 0)
    );
    const capCurrent = round2(totalBaseStart + m * monthlyExtraContributionMXN);
    const taxAccum = round2(states.reduce((s, st) => s + st.taxAccum, 0));

    points.push({
      month: m === 0 ? 'Hoy' : `M${m}`,
      capitalBase: capCurrent,
      valorConReinversion: valReinv,
      valorSinReinversion: valSimple,
      rendimientoNetoAcumulado: Math.max(0, round2(valReinv - capCurrent)),
      impuestosEstimadosAcum: taxAccum,
    });

    if (m === horizonMonths) break;

    const perAccContribution =
      states.length > 0 ? monthlyExtraContributionMXN / states.length : 0;

    for (const st of states) {
      const mNetRate = st.netRateAnnual / 12;
      const mGrossRate = st.grossRateAnnual / 12;
      const grossInterest = st.reinvestValue * mGrossRate;
      const netInterest = st.reinvestValue * mNetRate;
      st.taxAccum = round2(st.taxAccum + Math.max(0, grossInterest - netInterest));

      st.reinvestValue = round2(st.reinvestValue + netInterest + perAccContribution);
      st.simplePrincipal = round2(st.simplePrincipal + perAccContribution);
      st.simpleYieldAccum = round2(st.simpleYieldAccum + st.simplePrincipal * mNetRate);
    }
  }

  return points;
}

/**
 * Pure simplified double-entry balance engine.
 * - Debit accounts return current available cash in MXN.
 * - Credit cards return current DEBT (saldo utilizado) in MXN.
 * - Investment accounts return current total portfolio value (principal + returns) in MXN.
 */
export function computeAccountBalanceMXN(
  account: Account,
  transactions: Transaction[],
  asOfDate?: string
): number {
  const cutoff = asOfDate ?? '9999-12-31';

  if (account.type === 'investment') {
    return computeInvestmentBreakdown(account, transactions, asOfDate ?? getTodayISO()).totalValueMXN;
  }

  if (account.type === 'debit') {
    if (asOfDate && account.openingDate > asOfDate) return 0;
    let balance = round2(account.initialBalance * account.initialExchangeRate);

    for (const tx of transactions) {
      if (tx.status !== 'confirmed' || tx.date > cutoff) continue;

      switch (tx.type) {
        case 'income':
          if (tx.accountId === account.id) balance = round2(balance + tx.amountMXN);
          break;
        case 'expense':
          if (tx.accountId === account.id) balance = round2(balance - getEffectiveExpenseChargeMXN(tx));
          break;
        case 'transfer':
          if (tx.accountId === account.id) balance = round2(balance - tx.amountMXN);
          if (tx.toAccountId === account.id) balance = round2(balance + tx.amountMXN);
          break;
        case 'card_payment':
          // Debit pays credit card -> decreases debit balance
          if (tx.accountId === account.id) balance = round2(balance - tx.amountMXN);
          break;
        case 'cash_withdrawal':
          // Cash withdrawal from debit decreases source debit and credits destination cash/debit account
          if (tx.accountId === account.id) balance = round2(balance - tx.amountMXN);
          if (tx.toAccountId === account.id) balance = round2(balance + tx.amountMXN);
          break;
        case 'investment':
          // Debit funds investment -> decreases debit balance
          if (tx.accountId === account.id) balance = round2(balance - tx.amountMXN);
          break;
        case 'withdrawal':
          // Withdrawal from investment into debit -> increases debit balance
          if (tx.toAccountId === account.id) balance = round2(balance + tx.amountMXN);
          break;
        case 'adjustment':
          if (tx.accountId === account.id) {
            const delta = tx.adjustmentDirection === 'decrease' ? -tx.amountMXN : tx.amountMXN;
            balance = round2(balance + delta);
          }
          break;
      }
    }
    return balance;
  }

  // Credit card or Revolving Loan: returns total debt owed (positive = debt, negative = credit balance / saldo a favor)
  let debt = round2(account.initialDebt * account.initialExchangeRate);

  for (const tx of transactions) {
    if (tx.status !== 'confirmed' || tx.date > cutoff) continue;

    switch (tx.type) {
      case 'expense':
        if (tx.accountId === account.id) {
          const charge =
            tx.historicalBalanceImpactMXN !== undefined
              ? tx.historicalBalanceImpactMXN
              : getEffectiveExpenseChargeMXN(tx);
          debt = round2(debt + charge);
          // Officially credited bank bonus/cashback toggled ON deducts from card debt directly
          if (
            account.type === 'credit' &&
            tx.promotion?.deductedFromCardBalance &&
            (tx.promotion.creditedCashbackMXN ?? 0) > 0
          ) {
            debt = round2(debt - (tx.promotion.creditedCashbackMXN ?? 0));
          }
        }
        break;
      case 'cash_withdrawal':
        // Credit card / loan cash advance increases debt by principal + withdrawal fee + IVA
        if (tx.accountId === account.id) {
          const totalCharge = tx.cashWithdrawalFee?.totalCardChargeMXN ?? tx.amountMXN;
          debt = round2(debt + totalCharge);
        }
        break;
      case 'card_payment':
        // Payment reduces credit card / loan debt; NEVER counted as expense in reports
        if (tx.toAccountId === account.id || (!tx.toAccountId && tx.accountId === account.id)) {
          debt = round2(debt - tx.amountMXN);
        }
        break;
      case 'transfer':
        // Cash advance / disbursement from credit/loan increases debt; transfer into credit/loan reduces debt
        if (tx.accountId === account.id) debt = round2(debt + tx.amountMXN);
        if (tx.toAccountId === account.id) debt = round2(debt - tx.amountMXN);
        break;
      case 'income':
        // Refund / bank bonus directly credited to card/loan reduces debt
        if (tx.accountId === account.id) debt = round2(debt - tx.amountMXN);
        break;
      case 'adjustment':
        if (tx.accountId === account.id) {
          const delta = tx.adjustmentDirection === 'decrease' ? -tx.amountMXN : tx.amountMXN;
          debt = round2(debt + delta);
        }
        break;
      default:
        break;
    }
  }

  // Add active-cycle non-exempt credit card annual fee (with IVA) directly into used debt
  if (account.type === 'credit' && account.status !== 'closed') {
    const activeAnnualFee = getActiveCycleAnnualFee(account, asOfDate ?? getTodayISO());
    if (activeAnnualFee && activeAnnualFee.affectsUsedBalance) {
      debt = round2(debt + activeAnnualFee.usedBalanceImpactMXN);
    }
  }

  return round2(debt);
}
