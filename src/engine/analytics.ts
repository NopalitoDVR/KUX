import {
  CircleLink,
  CreditAccount,
  DebitAccount,
  FamilyProfile,
  FinanceDatabase,
  InvestmentAccount,
  LoanAccount,
  PeriodMode,
  Transaction,
  ViewScope,
} from '../types/finance';
import {
  computeAccountBalanceMXN,
  computeInvestmentBreakdown,
  getEffectiveExpenseChargeMXN,
} from './accounting';
import { computeCreditCardSummary, CreditCardSummary } from './creditCard';
import { getInstallmentPlanStats } from './installments';
import { resolveOccurrencesInRange } from './automations';
import { addDaysISO, getMexicoCityTodayISO, parseISOParts } from './businessDays';
import {
  addMonthsISO,
  MONTHS_FULL_ES,
  MONTHS_SHORT_ES,
  round2,
} from '../utils/format';

export type EffectiveTxViewRole = 'income' | 'expense' | 'internal_excluded' | 'other';

/**
 * Returns the set of profile IDs whose finances the active profile is authorized to view:
 * - Always includes activeProfileId itself.
 * - Includes linked profiles (Pareja / Familia) where canViewFinances === true.
 * - NEVER includes 'friend' contacts or unpermitted links.
 */
export function getFinanceVisibleProfileIds(
  profiles: FamilyProfile[],
  activeProfileId?: string,
  circleLinks?: CircleLink[]
): Set<string> {
  const validIds = new Set(profiles.map((p) => p.id));
  const selfId =
    activeProfileId && validIds.has(activeProfileId)
      ? activeProfileId
      : profiles[0]?.id;

  if (!selfId) return new Set();

  if (!circleLinks || circleLinks.length === 0) {
    // Fallback when no circleLinks exist yet: show self + Pareja/Familia (exclude Amigo)
    const fallback = profiles
      .filter((p) => p.id === selfId || p.grupo !== 'Amigo')
      .map((p) => p.id);
    return new Set(fallback);
  }

  const allowed = new Set<string>([selfId]);
  for (const link of circleLinks) {
    if (link.relationship === 'friend' || !link.canViewFinances) continue;
    if (link.fromProfileId === selfId && validIds.has(link.toProfileId)) {
      allowed.add(link.toProfileId);
    } else if (link.toProfileId === selfId && validIds.has(link.fromProfileId)) {
      allowed.add(link.fromProfileId);
    }
  }
  return allowed;
}

/**
 * Resolves the set of profile IDs visible under a given Global View Scope,
 * respecting Circle finance visibility permissions.
 */
export function getVisibleOwnerIds(
  profiles: FamilyProfile[],
  viewScope?: ViewScope,
  activeProfileId?: string,
  circleLinks?: CircleLink[]
): Set<string> {
  const allowedIds = activeProfileId
    ? getFinanceVisibleProfileIds(profiles, activeProfileId, circleLinks)
    : new Set(profiles.filter((p) => p.grupo !== 'Amigo').map((p) => p.id));

  const fallbackSelf = activeProfileId || profiles[0]?.id;

  if (!viewScope || viewScope.mode === 'all') {
    return allowedIds.size > 0
      ? allowedIds
      : new Set(fallbackSelf ? [fallbackSelf] : []);
  }
  if (viewScope.mode === 'couple') {
    const couple = profiles
      .filter((p) => allowedIds.has(p.id) && p.grupo === 'Pareja')
      .map((p) => p.id);
    return new Set(couple.length > 0 ? couple : fallbackSelf ? [fallbackSelf] : []);
  }
  if (viewScope.mode === 'individual' && viewScope.profileId) {
    if (allowedIds.has(viewScope.profileId)) {
      return new Set([viewScope.profileId]);
    }
    return new Set(fallbackSelf ? [fallbackSelf] : []);
  }
  return allowedIds;
}

/**
 * Mandatory KUX internal transfer accounting rule:
 * - In consolidated views ("En Conjunto" or "Solo Pareja"), when BOTH sender and receiver
 *   belong to the visible group, internal transfers are EXCLUDED from Income/Expense totals.
 * - In "Individual" (or when only one side belongs to the visible group), the transfer IS
 *   reflected in cashflow: outflow ('expense') for sender, inflow ('income') for receiver.
 */
export function classifyTransactionForView(
  tx: Transaction,
  visibleOwnerIds?: Set<string>
): EffectiveTxViewRole {
  if (tx.esTransferenciaInterna && tx.perfilOrigenId && tx.perfilDestinoId) {
    const originVisible = !visibleOwnerIds || visibleOwnerIds.has(tx.perfilOrigenId);
    const destVisible = !visibleOwnerIds || visibleOwnerIds.has(tx.perfilDestinoId);
    if (originVisible && destVisible) {
      return 'internal_excluded';
    }
    if (originVisible && !destVisible) {
      return 'expense';
    }
    if (!originVisible && destVisible) {
      return 'income';
    }
    return 'internal_excluded';
  }
  if (tx.type === 'income') return 'income';
  if (tx.type === 'expense') return 'expense';
  return 'other';
}

/**
 * Produces a view-scoped projection of the database so every module (Dashboard, Accounts,
 * Transactions, MSI, Investments, Automations, Calendar, Projections, Assistant) reflects
 * the active Global View Scope and Circle permissions seamlessly.
 */
export function filterDatabaseByViewScope(
  rawDb: FinanceDatabase,
  viewScope?: ViewScope,
  activeProfileId?: string
): FinanceDatabase {
  const resolvedActiveId = activeProfileId || rawDb.settings.activeProfileId || rawDb.profiles[0]?.id;
  const visibleOwnerIds = getVisibleOwnerIds(
    rawDb.profiles,
    viewScope,
    resolvedActiveId,
    rawDb.circleLinks
  );

  if (
    (!viewScope || viewScope.mode === 'all') &&
    visibleOwnerIds.size >= rawDb.profiles.length
  ) {
    return rawDb;
  }

  const defaultOwner = rawDb.profiles[0]?.id;

  const accountOwnerMap = new Map(
    rawDb.accounts.map((a) => [a.id, a.ownerId || defaultOwner || ''])
  );

  const accounts = rawDb.accounts.filter((a) =>
    visibleOwnerIds.has(a.ownerId || defaultOwner || '')
  );
  const visibleAccountIds = new Set(accounts.map((a) => a.id));

  const transactions = rawDb.transactions.filter((tx) => {
    const srcOwner = accountOwnerMap.get(tx.accountId) || tx.ownerId || defaultOwner || '';
    const dstOwner = tx.toAccountId ? accountOwnerMap.get(tx.toAccountId) : undefined;
    if (visibleAccountIds.has(tx.accountId)) return true;
    if (tx.toAccountId && visibleAccountIds.has(tx.toAccountId)) return true;
    if (visibleOwnerIds.has(srcOwner)) return true;
    if (dstOwner && visibleOwnerIds.has(dstOwner)) return true;
    if (tx.esTransferenciaInterna) {
      if (tx.perfilOrigenId && visibleOwnerIds.has(tx.perfilOrigenId)) return true;
      if (tx.perfilDestinoId && visibleOwnerIds.has(tx.perfilDestinoId)) return true;
    }
    return false;
  });

  const installmentPlans = rawDb.installmentPlans.filter(
    (p) =>
      visibleAccountIds.has(p.accountId) ||
      visibleOwnerIds.has(p.ownerId || accountOwnerMap.get(p.accountId) || defaultOwner || '')
  );

  const automations = rawDb.automations.filter(
    (r) =>
      visibleAccountIds.has(r.accountId) ||
      (r.toAccountId ? visibleAccountIds.has(r.toAccountId) : false) ||
      visibleOwnerIds.has(r.ownerId || accountOwnerMap.get(r.accountId) || defaultOwner || '')
  );
  const visibleRuleIds = new Set(automations.map((r) => r.id));

  const automationOccurrences = rawDb.automationOccurrences.filter((o) =>
    visibleRuleIds.has(o.ruleId)
  );

  const bankPromotions = rawDb.bankPromotions.filter((p) => {
    if (p.eligibleCardId) return visibleAccountIds.has(p.eligibleCardId);
    if (p.ownerId) return visibleOwnerIds.has(p.ownerId);
    return true;
  });

  const physicalAssets = (rawDb.physicalAssets ?? []).filter((asset) =>
    visibleOwnerIds.has(asset.ownerId || defaultOwner || '')
  );

  return {
    ...rawDb,
    accounts,
    transactions,
    installmentPlans,
    physicalAssets,
    automations,
    automationOccurrences,
    bankPromotions,
  };
}

export interface MonthlyCashflowPoint {
  month: string;
  monthIndex: number;
  ingresos: number;
  gastos: number;
  neto: number;
}

export interface MonthlyNetWorthPoint {
  month: string;
  patrimonio: number;
  activos: number;
  deuda: number;
}

export interface MonthlyDebtPoint {
  month: string;
  revolvente: number;
  msi: number;
  total: number;
}

export interface CategoryExpenseSlice {
  categoryId: string;
  name: string;
  color: string;
  isEssential: boolean;
  amountMXN: number;
  pct: number;
}

export interface MonthlyInvestmentPoint {
  month: string;
  capital: number;
  rendimientos: number;
  total: number;
}

export interface ProjectedCashflowPoint {
  month: string;
  ingresos: number;
  gastosBase: number;
  cargaMSI: number;
  flujoNeto: number;
  saldoProyectado: number;
}

export interface UpcomingPaymentItem {
  id: string;
  title: string;
  subtitle: string;
  dueDate: string;
  daysUntil: number;
  amountMXN: number;
  kind: 'credit_card' | 'msi' | 'automation';
  accountId?: string;
}

export interface DashboardMetrics {
  selectedYear: number;
  selectedMonth: number; // 0..11
  periodMode: PeriodMode;
  periodLabel: string;
  netWorthMXN: number;
  availableDebitMXN: number;
  totalDebtMXN: number;
  totalCreditCardDebtMXN: number;
  totalLoanDebtMXN: number;
  totalUnlinkedAssetDebtMXN: number;
  totalRevolvingDebtMXN: number;
  totalMsiDebtMXN: number;
  totalInvestedMXN: number;
  investedPrincipalMXN: number;
  investedReturnsMXN: number;
  totalPhysicalAssetsMXN: number;
  physicalAssetsCount: number;

  // Annual metrics (always available for selectedYear)
  annualIncomeMXN: number;
  annualExpenseMXN: number;
  annualNetSavingsMXN: number;
  savingsCapacityPct: number;

  // Period-scoped metrics (Monthly when periodMode === 'monthly', Annual when periodMode === 'annual')
  periodIncomeMXN: number;
  periodExpenseMXN: number;
  periodNetSavingsMXN: number;
  periodSavingsCapacityPct: number;
  periodEssentialExpenseMXN: number;
  periodNonEssentialExpenseMXN: number;
  periodExpensesByCategory: CategoryExpenseSlice[];

  // Internal transfers excluded from Income/Expense in consolidated views (informational transparency)
  periodInternalTransfersExcludedMXN: number;
  periodInternalTransfersExcludedCount: number;
  annualInternalTransfersExcludedMXN: number;

  debtRatioPct: number;
  currentMonthExpenseMXN: number;
  prevMonthExpenseMXN: number;
  monthExpenseDeltaMXN: number;
  monthExpenseDeltaPct: number;
  currentMonthLabel: string;
  prevMonthLabel: string;
  essentialExpenseMXN: number;
  nonEssentialExpenseMXN: number;
  creditCardSummaries: CreditCardSummary[];
  upcomingPayments: UpcomingPaymentItem[];
  monthlyIncomeVsExpense: MonthlyCashflowPoint[];
  monthlyNetWorth: MonthlyNetWorthPoint[];
  monthlyDebtEvolution: MonthlyDebtPoint[];
  expensesByCategory: CategoryExpenseSlice[];
  monthlyInvestmentsEvolution: MonthlyInvestmentPoint[];
  projectedCashflow12M: ProjectedCashflowPoint[];
}

function lastDayOfMonthISO(year: number, monthIndex0: number): string {
  const lastDay = new Date(year, monthIndex0 + 1, 0).getDate();
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function diffDays(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`).getTime();
  const b = new Date(`${toISO}T00:00:00`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function computeDashboardMetrics(
  db: FinanceDatabase,
  selectedYear: number,
  selectedMonth: number = db.settings.selectedMonth,
  periodMode: PeriodMode = db.settings.periodMode,
  visibleOwnerIds?: Set<string>
): DashboardMetrics {
  const todayISO = getMexicoCityTodayISO();
  const todayParts = parseISOParts(todayISO);
  const todayYear = todayParts.year;
  const todayMonth0 = todayParts.month - 1;

  const debitAccounts = db.accounts.filter((a): a is DebitAccount => a.type === 'debit');
  const creditAccounts = db.accounts.filter((a): a is CreditAccount => a.type === 'credit');
  const loanAccounts = db.accounts.filter((a): a is LoanAccount => a.type === 'loan');
  const investmentAccounts = db.accounts.filter(
    (a): a is InvestmentAccount => a.type === 'investment'
  );
  const physicalAssets = db.physicalAssets ?? [];

  // Reference date for snapshot KPIs
  let snapshotDate = todayISO;
  if (periodMode === 'monthly') {
    const monthEnd = lastDayOfMonthISO(selectedYear, selectedMonth);
    snapshotDate =
      selectedYear === todayYear && selectedMonth === todayMonth0
        ? todayISO
        : monthEnd > todayISO
          ? todayISO
          : monthEnd;
  } else {
    snapshotDate = selectedYear === todayYear ? todayISO : `${selectedYear}-12-31`;
  }

  // 1. Current Debit, Debt (Credit Cards + Revolving Loans + Unlinked Physical Asset Mortgages), Investment, Physical Assets & Net Worth
  let availableDebitMXN = 0;
  for (const acc of debitAccounts) {
    availableDebitMXN = round2(
      availableDebitMXN + computeAccountBalanceMXN(acc, db.transactions, snapshotDate)
    );
  }

  const creditCardSummaries = creditAccounts
    .map((card) => computeCreditCardSummary(card, db.transactions, db.installmentPlans, snapshotDate))
    .sort((a, b) => a.daysToNextCutoff - b.daysToNextCutoff);

  let totalCreditCardDebtMXN = 0;
  let totalRevolvingDebtMXN = 0;
  let totalMsiDebtMXN = 0;
  for (const cs of creditCardSummaries) {
    totalCreditCardDebtMXN = round2(totalCreditCardDebtMXN + cs.usedBalanceMXN);
    totalRevolvingDebtMXN = round2(totalRevolvingDebtMXN + cs.revolvingDebtMXN);
    totalMsiDebtMXN = round2(totalMsiDebtMXN + cs.msiDebtMXN);
  }

  let totalLoanDebtMXN = 0;
  for (const loan of loanAccounts) {
    const bal = computeAccountBalanceMXN(loan, db.transactions, snapshotDate);
    totalLoanDebtMXN = round2(totalLoanDebtMXN + Math.max(0, bal));
  }

  const existingAccountIds = new Set(db.accounts.map((a) => a.id));
  let totalPhysicalAssetsMXN = 0;
  let totalUnlinkedAssetDebtMXN = 0;
  for (const asset of physicalAssets) {
    totalPhysicalAssetsMXN = round2(totalPhysicalAssetsMXN + Math.max(0, asset.estimatedValueMXN));
    // Only add manual asset debt if NOT already linked to an existing credit/loan account (prevents double-counting!)
    if (
      asset.hasAssociatedDebt &&
      (!asset.linkedDebtAccountId || !existingAccountIds.has(asset.linkedDebtAccountId)) &&
      (asset.associatedDebtMXN ?? 0) > 0
    ) {
      totalUnlinkedAssetDebtMXN = round2(
        totalUnlinkedAssetDebtMXN + Math.max(0, asset.associatedDebtMXN ?? 0)
      );
    }
  }

  const totalDebtMXN = round2(
    totalCreditCardDebtMXN + totalLoanDebtMXN + totalUnlinkedAssetDebtMXN
  );

  let totalInvestedMXN = 0;
  let investedPrincipalMXN = 0;
  let investedReturnsMXN = 0;
  for (const inv of investmentAccounts) {
    const br = computeInvestmentBreakdown(inv, db.transactions, snapshotDate);
    totalInvestedMXN = round2(totalInvestedMXN + br.totalValueMXN);
    investedPrincipalMXN = round2(investedPrincipalMXN + br.principalMXN);
    investedReturnsMXN = round2(investedReturnsMXN + br.accruedReturnsMXN);
  }

  const totalAssetsMXN = round2(availableDebitMXN + totalInvestedMXN + totalPhysicalAssetsMXN);
  const netWorthMXN = round2(totalAssetsMXN - totalDebtMXN);

  // 2. Annual & Monthly Income / Expenses (respecting KUX internal transfer rules!)
  const monthlyIncomeVsExpense: MonthlyCashflowPoint[] = MONTHS_SHORT_ES.map((m, idx) => ({
    month: m,
    monthIndex: idx,
    ingresos: 0,
    gastos: 0,
    neto: 0,
  }));

  const annualCatTotals = new Map<string, number>();
  const monthCatTotals = new Map<string, number>();
  const categoryById = new Map(db.categories.map((c) => [c.id, c]));

  let annualIncomeMXN = 0;
  let annualExpenseMXN = 0;
  let essentialExpenseMXN = 0;
  let nonEssentialExpenseMXN = 0;

  let monthEssentialExpenseMXN = 0;
  let monthNonEssentialExpenseMXN = 0;

  let annualInternalTransfersExcludedMXN = 0;
  let annualInternalTransfersExcludedCount = 0;
  let monthInternalTransfersExcludedMXN = 0;
  let monthInternalTransfersExcludedCount = 0;

  for (const tx of db.transactions) {
    if (tx.status !== 'confirmed') continue;
    const txYear = Number(tx.date.slice(0, 4));
    if (txYear !== selectedYear) continue;
    const mIdx = Number(tx.date.slice(5, 7)) - 1;
    if (mIdx < 0 || mIdx > 11) continue;

    const effectiveRole = classifyTransactionForView(tx, visibleOwnerIds);

    if (effectiveRole === 'internal_excluded') {
      annualInternalTransfersExcludedMXN = round2(
        annualInternalTransfersExcludedMXN + tx.amountMXN
      );
      annualInternalTransfersExcludedCount += 1;
      if (mIdx === selectedMonth) {
        monthInternalTransfersExcludedMXN = round2(
          monthInternalTransfersExcludedMXN + tx.amountMXN
        );
        monthInternalTransfersExcludedCount += 1;
      }
      continue;
    }

    if (effectiveRole === 'income') {
      annualIncomeMXN = round2(annualIncomeMXN + tx.amountMXN);
      monthlyIncomeVsExpense[mIdx].ingresos = round2(
        monthlyIncomeVsExpense[mIdx].ingresos + tx.amountMXN
      );
    } else if (effectiveRole === 'expense') {
      const charge = tx.type === 'expense' ? getEffectiveExpenseChargeMXN(tx) : tx.amountMXN;
      annualExpenseMXN = round2(annualExpenseMXN + charge);
      monthlyIncomeVsExpense[mIdx].gastos = round2(monthlyIncomeVsExpense[mIdx].gastos + charge);

      annualCatTotals.set(
        tx.categoryId,
        round2((annualCatTotals.get(tx.categoryId) ?? 0) + charge)
      );
      const cat = categoryById.get(tx.categoryId);
      if (cat?.isEssential) {
        essentialExpenseMXN = round2(essentialExpenseMXN + charge);
      } else {
        nonEssentialExpenseMXN = round2(nonEssentialExpenseMXN + charge);
      }

      if (mIdx === selectedMonth) {
        monthCatTotals.set(
          tx.categoryId,
          round2((monthCatTotals.get(tx.categoryId) ?? 0) + charge)
        );
        if (cat?.isEssential) {
          monthEssentialExpenseMXN = round2(monthEssentialExpenseMXN + charge);
        } else {
          monthNonEssentialExpenseMXN = round2(monthNonEssentialExpenseMXN + charge);
        }
      }
    }
  }

  for (const pt of monthlyIncomeVsExpense) {
    pt.neto = round2(pt.ingresos - pt.gastos);
  }

  const annualNetSavingsMXN = round2(annualIncomeMXN - annualExpenseMXN);
  const savingsCapacityPct =
    annualIncomeMXN > 0 ? round2((annualNetSavingsMXN / annualIncomeMXN) * 100) : 0;

  // Period-scoped totals
  const monthPoint = monthlyIncomeVsExpense[selectedMonth] ?? { ingresos: 0, gastos: 0, neto: 0 };
  const periodIncomeMXN = periodMode === 'monthly' ? monthPoint.ingresos : annualIncomeMXN;
  const periodExpenseMXN = periodMode === 'monthly' ? monthPoint.gastos : annualExpenseMXN;
  const periodNetSavingsMXN = round2(periodIncomeMXN - periodExpenseMXN);
  const periodSavingsCapacityPct =
    periodIncomeMXN > 0 ? round2((periodNetSavingsMXN / periodIncomeMXN) * 100) : 0;
  const periodEssentialExpenseMXN =
    periodMode === 'monthly' ? monthEssentialExpenseMXN : essentialExpenseMXN;
  const periodNonEssentialExpenseMXN =
    periodMode === 'monthly' ? monthNonEssentialExpenseMXN : nonEssentialExpenseMXN;
  const periodInternalTransfersExcludedMXN =
    periodMode === 'monthly'
      ? monthInternalTransfersExcludedMXN
      : annualInternalTransfersExcludedMXN;
  const periodInternalTransfersExcludedCount =
    periodMode === 'monthly'
      ? monthInternalTransfersExcludedCount
      : annualInternalTransfersExcludedCount;
  const periodLabel =
    periodMode === 'monthly'
      ? `${MONTHS_FULL_ES[selectedMonth]} ${selectedYear}`
      : `Año ${selectedYear}`;

  const totalCreditLimit = creditCardSummaries.reduce((acc, c) => acc + c.creditLimitMXN, 0);
  const debtRatioPct =
    totalAssetsMXN > 0
      ? round2((totalDebtMXN / totalAssetsMXN) * 100)
      : totalCreditLimit > 0
        ? round2((totalDebtMXN / totalCreditLimit) * 100)
        : 0;

  // Month-over-Month expense comparison anchored on selectedMonth (in monthly mode) or current/Dec month (in annual mode)
  const activeMonth0 =
    periodMode === 'monthly'
      ? selectedMonth
      : selectedYear === todayYear
        ? todayMonth0
        : 11;
  const currentMonthExpenseMXN = monthlyIncomeVsExpense[activeMonth0]?.gastos ?? 0;

  let prevMonthExpenseMXN = 0;
  let prevMonthLabel = '';
  if (activeMonth0 > 0) {
    prevMonthExpenseMXN = monthlyIncomeVsExpense[activeMonth0 - 1]?.gastos ?? 0;
    prevMonthLabel = MONTHS_FULL_ES[activeMonth0 - 1];
  } else {
    prevMonthLabel = `Dic ${selectedYear - 1}`;
    for (const tx of db.transactions) {
      if (
        tx.status === 'confirmed' &&
        classifyTransactionForView(tx, visibleOwnerIds) === 'expense' &&
        tx.date.startsWith(`${selectedYear - 1}-12-`)
      ) {
        prevMonthExpenseMXN = round2(prevMonthExpenseMXN + getEffectiveExpenseChargeMXN(tx));
      }
    }
  }
  const currentMonthLabel = MONTHS_FULL_ES[activeMonth0];
  const monthExpenseDeltaMXN = round2(currentMonthExpenseMXN - prevMonthExpenseMXN);
  const monthExpenseDeltaPct =
    prevMonthExpenseMXN > 0
      ? round2((monthExpenseDeltaMXN / prevMonthExpenseMXN) * 100)
      : currentMonthExpenseMXN > 0
        ? 100
        : 0;

  // 3. Category Distribution (Annual + Period-scoped)
  const buildSlices = (map: Map<string, number>, total: number): CategoryExpenseSlice[] =>
    Array.from(map.entries())
      .map(([categoryId, amountMXN]) => {
        const cat = categoryById.get(categoryId);
        return {
          categoryId,
          name: cat?.name ?? 'Sin categoría',
          color: cat?.color ?? '#64748B',
          isEssential: Boolean(cat?.isEssential),
          amountMXN,
          pct: total > 0 ? round2((amountMXN / total) * 100) : 0,
        };
      })
      .sort((a, b) => b.amountMXN - a.amountMXN);

  const expensesByCategory = buildSlices(annualCatTotals, annualExpenseMXN);
  const periodExpensesByCategory =
    periodMode === 'monthly'
      ? buildSlices(monthCatTotals, periodExpenseMXN)
      : expensesByCategory;

  // 4. Monthly Net Worth, Debt Evolution & Investments Evolution (12 months of selectedYear)
  const monthlyNetWorth: MonthlyNetWorthPoint[] = [];
  const monthlyDebtEvolution: MonthlyDebtPoint[] = [];
  const monthlyInvestmentsEvolution: MonthlyInvestmentPoint[] = [];

  for (let m = 0; m < 12; m++) {
    const endDate = lastDayOfMonthISO(selectedYear, m);
    const isFutureMonth = selectedYear > todayYear || (selectedYear === todayYear && m > todayMonth0);

    if (isFutureMonth && db.accounts.length === 0) {
      monthlyNetWorth.push({ month: MONTHS_SHORT_ES[m], patrimonio: 0, activos: 0, deuda: 0 });
      monthlyDebtEvolution.push({ month: MONTHS_SHORT_ES[m], revolvente: 0, msi: 0, total: 0 });
      monthlyInvestmentsEvolution.push({
        month: MONTHS_SHORT_ES[m],
        capital: 0,
        rendimientos: 0,
        total: 0,
      });
      continue;
    }

    const evalDate = isFutureMonth ? todayISO : endDate;

    let mDebit = 0;
    for (const acc of debitAccounts) {
      mDebit = round2(mDebit + computeAccountBalanceMXN(acc, db.transactions, evalDate));
    }

    let mInvCap = 0;
    let mInvRet = 0;
    let mInvTot = 0;
    for (const inv of investmentAccounts) {
      const br = computeInvestmentBreakdown(inv, db.transactions, evalDate);
      mInvCap = round2(mInvCap + br.principalMXN);
      mInvRet = round2(mInvRet + br.accruedReturnsMXN);
      mInvTot = round2(mInvTot + br.totalValueMXN);
    }

    let mDebt = 0;
    for (const card of creditAccounts) {
      const raw = computeAccountBalanceMXN(card, db.transactions, evalDate);
      mDebt = round2(mDebt + Math.max(0, raw));
    }
    for (const loan of loanAccounts) {
      const raw = computeAccountBalanceMXN(loan, db.transactions, evalDate);
      mDebt = round2(mDebt + Math.max(0, raw));
    }
    mDebt = round2(mDebt + totalUnlinkedAssetDebtMXN);

    let mMsi = 0;
    for (const plan of db.installmentPlans) {
      if (plan.purchaseDate <= evalDate) {
        const remainingAtDate = plan.entries
          .filter((e) => e.dueDate > evalDate)
          .reduce((sum, e) => sum + e.amountMXN, 0);
        mMsi = round2(mMsi + remainingAtDate);
      }
    }
    const cappedMsi = Math.min(mDebt, mMsi);
    const mRevolving = Math.max(0, round2(mDebt - cappedMsi));

    const mAssets = round2(mDebit + mInvTot + totalPhysicalAssetsMXN);
    const mNetWorth = round2(mAssets - mDebt);

    monthlyNetWorth.push({
      month: MONTHS_SHORT_ES[m],
      patrimonio: mNetWorth,
      activos: mAssets,
      deuda: mDebt,
    });

    monthlyDebtEvolution.push({
      month: MONTHS_SHORT_ES[m],
      revolvente: mRevolving,
      msi: cappedMsi,
      total: mDebt,
    });

    monthlyInvestmentsEvolution.push({
      month: MONTHS_SHORT_ES[m],
      capital: mInvCap,
      rendimientos: mInvRet,
      total: mInvTot,
    });
  }

  // 5. Projected 12-Month Cashflow using exact resolved automations + MSI schedules
  const completedMonthsCount = Math.max(
    1,
    monthlyIncomeVsExpense.filter((p) => p.ingresos > 0 || p.gastos > 0).length
  );
  const avgMonthlyIncome = round2(annualIncomeMXN / completedMonthsCount);
  const avgMonthlyExpense = round2(annualExpenseMXN / completedMonthsCount);

  const projStart = addMonthsISO(`${todayISO.slice(0, 7)}-01`, 1);
  const projEnd = addMonthsISO(projStart, 12);
  const futureOccurrences = resolveOccurrencesInRange(db, projStart, projEnd, todayISO);

  const projectedCashflow12M: ProjectedCashflowPoint[] = [];
  let rollingCash = availableDebitMXN;

  for (let i = 1; i <= 12; i++) {
    const targetISO = addMonthsISO(`${todayISO.slice(0, 7)}-01`, i);
    const ymPrefix = targetISO.slice(0, 7);
    const mIdx = Number(targetISO.slice(5, 7)) - 1;
    const yrShort = targetISO.slice(2, 4);

    let msiMonthLoad = 0;
    for (const plan of db.installmentPlans) {
      for (const entry of plan.entries) {
        if (entry.status === 'pending' && entry.dueDate.startsWith(ymPrefix)) {
          msiMonthLoad = round2(msiMonthLoad + entry.amountMXN);
        }
      }
    }

    let autoMonthIncome = 0;
    let autoMonthExpense = 0;
    for (const occ of futureOccurrences) {
      if (occ.status === 'skipped' || !occ.effectiveDate.startsWith(ymPrefix)) continue;
      if (occ.rule.type === 'income') autoMonthIncome = round2(autoMonthIncome + occ.amountMXN);
      else if (occ.rule.type === 'expense') autoMonthExpense = round2(autoMonthExpense + occ.amountMXN);
    }

    const monthIngresos = autoMonthIncome > 0 ? autoMonthIncome : avgMonthlyIncome;
    const monthGastosBase =
      autoMonthExpense > 0
        ? Math.max(autoMonthExpense, round2(avgMonthlyExpense * 0.65))
        : round2(avgMonthlyExpense * 0.82);

    const netFlow = round2(monthIngresos - monthGastosBase - msiMonthLoad);
    rollingCash = round2(rollingCash + netFlow);

    projectedCashflow12M.push({
      month: `${MONTHS_SHORT_ES[mIdx]} '${yrShort}`,
      ingresos: monthIngresos,
      gastosBase: monthGastosBase,
      cargaMSI: msiMonthLoad,
      flujoNeto: netFlow,
      saldoProyectado: rollingCash,
    });
  }

  // 6. Upcoming Payments (Cards + MSI + Unconfirmed Automation Occurrences)
  const upcomingPayments: UpcomingPaymentItem[] = [];

  for (const cs of creditCardSummaries) {
    if (cs.card.status !== 'active') continue;
    if (cs.noInterestPaymentMXN > 0 || cs.usedBalanceMXN > 0) {
      upcomingPayments.push({
        id: `up_card_${cs.card.id}`,
        title: `Pago límite ${cs.card.name}`,
        subtitle: `PNGI · ${cs.card.bank} · Corte día ${cs.card.cutoffDay}`,
        dueDate: cs.nextPaymentDueDate,
        daysUntil: cs.daysToPaymentDue,
        amountMXN: cs.noInterestPaymentMXN > 0 ? cs.noInterestPaymentMXN : cs.usedBalanceMXN,
        kind: 'credit_card',
        accountId: cs.card.id,
      });
    }
  }

  for (const plan of db.installmentPlans) {
    const stats = getInstallmentPlanStats(plan);
    if (stats.nextEntry) {
      const days = diffDays(todayISO, stats.nextEntry.dueDate);
      if (days >= -5 && days <= 45) {
        upcomingPayments.push({
          id: `up_msi_${plan.id}_${stats.nextEntry.installmentNumber}`,
          title: plan.description,
          subtitle: `Cuota ${stats.nextEntry.installmentNumber}/${plan.totalMonths} · ${
            plan.kind === 'msi' ? 'MSI' : 'Diferido'
          }`,
          dueDate: stats.nextEntry.dueDate,
          daysUntil: days,
          amountMXN: stats.nextEntry.amountMXN,
          kind: 'msi',
          accountId: plan.accountId,
        });
      }
    }
  }

  const upcomingOccs = resolveOccurrencesInRange(
    db,
    addDaysISO(todayISO, -7),
    addDaysISO(todayISO, 45),
    todayISO
  );
  for (const occ of upcomingOccs) {
    if (occ.status === 'confirmed' || occ.status === 'skipped' || occ.rule.type === 'income') {
      continue;
    }
    upcomingPayments.push({
      id: `up_occ_${occ.id}`,
      title: occ.rule.name,
      subtitle: `Automatización · ${occ.rule.merchant || occ.rule.paymentMethod}`,
      dueDate: occ.effectiveDate,
      daysUntil: occ.daysUntil,
      amountMXN: occ.amountMXN,
      kind: 'automation',
      accountId: occ.rule.accountId,
    });
  }

  upcomingPayments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return {
    selectedYear,
    selectedMonth,
    periodMode,
    periodLabel,
    netWorthMXN,
    availableDebitMXN,
    totalDebtMXN,
    totalCreditCardDebtMXN,
    totalLoanDebtMXN,
    totalUnlinkedAssetDebtMXN,
    totalRevolvingDebtMXN,
    totalMsiDebtMXN,
    totalInvestedMXN,
    investedPrincipalMXN,
    investedReturnsMXN,
    totalPhysicalAssetsMXN,
    physicalAssetsCount: physicalAssets.length,
    annualIncomeMXN,
    annualExpenseMXN,
    annualNetSavingsMXN,
    savingsCapacityPct,
    periodIncomeMXN,
    periodExpenseMXN,
    periodNetSavingsMXN,
    periodSavingsCapacityPct,
    periodEssentialExpenseMXN,
    periodNonEssentialExpenseMXN,
    periodExpensesByCategory,
    periodInternalTransfersExcludedMXN,
    periodInternalTransfersExcludedCount,
    annualInternalTransfersExcludedMXN,
    debtRatioPct,
    currentMonthExpenseMXN,
    prevMonthExpenseMXN,
    monthExpenseDeltaMXN,
    monthExpenseDeltaPct,
    currentMonthLabel,
    prevMonthLabel,
    essentialExpenseMXN,
    nonEssentialExpenseMXN,
    creditCardSummaries,
    upcomingPayments: upcomingPayments.slice(0, 8),
    monthlyIncomeVsExpense,
    monthlyNetWorth,
    monthlyDebtEvolution,
    expensesByCategory,
    monthlyInvestmentsEvolution,
    projectedCashflow12M,
  };
}
