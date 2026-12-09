import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Circle,
  Plus,
  Trash2,
  Edit3,
  ExternalLink,
  Tag,
  Scale,
  Layers,
  Clock,
  AlertTriangle,
  X,
  CheckSquare,
  Square,
  CalendarClock,
  Gift,
  Sparkles,
} from 'lucide-react';
import {
  BankPromotion,
  BankPromotionCategory,
  CreditAccount,
  InitialMsiDraft,
  InstallmentPlan,
  PaymentModality,
  PromotionReconciliationStatus,
  PromotionVerificationStatus,
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  calculateHistoricalMovementPreview,
  computeMonthlyStackedInstallments,
  getInstallmentPlanStats,
} from '../engine/installments';
import { computeCreditCardSummary } from '../engine/creditCard';
import {
  computePromotionReconciliation,
  getEffectivePromotionStatus,
  PROMOTION_CATEGORY_LABELS,
  PromotionReconciliationRow,
  RECONCILIATION_STATUS_LABELS,
  VERIFICATION_STATUS_LABELS,
} from '../engine/promotions';
import { getMexicoCityTodayISO, addDaysISO } from '../engine/businessDays';
import { addMonthsISO, formatDateES, formatMXN, formatPct, round2 } from '../utils/format';

interface InstallmentsPageProps {
  onNewExpense: () => void;
  onPrepayPromo?: (opts?: { cardId?: string; planId?: string }) => void;
}

type ActiveTab = 'msi' | 'catalog' | 'reconciliation';

const PROMO_CATEGORIES: BankPromotionCategory[] = [
  'buen_fin',
  'hot_sale',
  'cashback',
  'merchant_bonus',
  'double_points',
  'discount',
  'msi_special',
  'other',
];

function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const InstallmentsPage: React.FC<InstallmentsPageProps> = ({
  onNewExpense,
  onPrepayPromo,
}) => {
  const {
    db,
    toggleInstallmentEntryStatus,
    updateInstallmentPlan,
    deleteInstallmentPlan,
    addBankPromotion,
    updateBankPromotion,
    deleteBankPromotion,
    togglePromotionRegistered,
    reconcileTransactionPromotion,
    togglePromotionCredited,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<ActiveTab>('msi');
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(
    db.installmentPlans[0]?.id ?? null
  );
  const [kindFilter, setKindFilter] = useState<
    'all' | 'msi' | 'deferred_fee' | 'deferred_interest' | 'one_time_deferred'
  >('all');
  const [cardFilter, setCardFilter] = useState<string>('all');
  const [expandedMonthKey, setExpandedMonthKey] = useState<string | null>(null);
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<'all' | 'active' | 'expired'>(
    'all'
  );
  const [reconFilter, setReconFilter] = useState<'all' | 'pending' | 'credited'>('all');

  // Bank Promotion Create/Edit Modal state
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<BankPromotion | null>(null);
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState<BankPromotionCategory>('buen_fin');
  const [pBank, setPBank] = useState('');
  const [pCardId, setPCardId] = useState('');
  const [pCardLabel, setPCardLabel] = useState('');
  const [pMerchant, setPMerchant] = useState('');
  const [pStartDate, setPStartDate] = useState(getMexicoCityTodayISO());
  const [pEndDate, setPEndDate] = useState(addDaysISO(getMexicoCityTodayISO(), 30));
  const [pBonusPct, setPBonusPct] = useState('10');
  const [pPointsMult, setPPointsMult] = useState('');
  const [pMaxCap, setPMaxCap] = useState('3000');
  const [pMinPurchase, setPMinPurchase] = useState('2000');
  const [pRequirements, setPRequirements] = useState('');
  const [pRequiresReg, setPRequiresReg] = useState(true);
  const [pIsReg, setPIsReg] = useState(false);
  const [pVerification, setPVerification] = useState<PromotionVerificationStatus>('unverified');
  const [pTermsUrl, setPTermsUrl] = useState('');
  const [pNotes, setPNotes] = useState('');

  // Reconciliation Modal state
  const [reconcilingRow, setReconcilingRow] = useState<PromotionReconciliationRow | null>(null);
  const [recCreditedMXN, setRecCreditedMXN] = useState('0');
  const [recDiscountMXN, setRecDiscountMXN] = useState('0');
  const [recStatus, setRecStatus] = useState<PromotionReconciliationStatus>('credited');
  const [recDate, setRecDate] = useState(getMexicoCityTodayISO());
  const [recNotes, setRecNotes] = useState('');
  const [recAlsoCreditCard, setRecAlsoCreditCard] = useState(false);

  // Edit Existing Installment Plan / Promotion Modal state
  const [editingPlan, setEditingPlan] = useState<InstallmentPlan | null>(null);
  const [editDraft, setEditDraft] = useState<InitialMsiDraft | null>(null);
  const [editTermInput, setEditTermInput] = useState('12');
  const [editPaidInput, setEditPaidInput] = useState('0');
  const editTermInputRef = useRef<HTMLInputElement | null>(null);

  const todayISO = getMexicoCityTodayISO();
  const accountMap = useMemo(() => new Map(db.accounts.map((a) => [a.id, a])), [db.accounts]);
  const creditCards = useMemo(
    () => db.accounts.filter((a): a is CreditAccount => a.type === 'credit'),
    [db.accounts]
  );

  const cardSummariesWithBonuses = useMemo(
    () =>
      creditCards
        .map((card) =>
          computeCreditCardSummary(card, db.transactions, db.installmentPlans)
        )
        .filter((s) => s.pendingBonusesMXN > 0 || s.creditedBonusesMXN > 0),
    [creditCards, db.transactions, db.installmentPlans]
  );

  const filteredRawPlans = useMemo(() => {
    return db.installmentPlans.filter(
      (p) =>
        (kindFilter === 'all' || p.kind === kindFilter) &&
        (cardFilter === 'all' || p.accountId === cardFilter)
    );
  }, [db.installmentPlans, kindFilter, cardFilter]);

  const plans = useMemo(() => {
    return filteredRawPlans.map((plan) => ({ plan, stats: getInstallmentPlanStats(plan) }));
  }, [filteredRawPlans]);

  const stackedMonthlySchedule = useMemo(() => {
    const fromMonthKey = todayISO.slice(0, 7);
    return computeMonthlyStackedInstallments(filteredRawPlans, db.accounts, {
      onlyPending: true,
      fromMonthKey,
      maxMonths: 18,
    });
  }, [filteredRawPlans, db.accounts, todayISO]);

  const reconciliationRows = useMemo(() => {
    return db.transactions
      .map((tx) => computePromotionReconciliation(tx))
      .filter((r): r is PromotionReconciliationRow => r !== null)
      .sort((a, b) => b.transaction.date.localeCompare(a.transaction.date));
  }, [db.transactions]);

  const filteredReconRows = useMemo(() => {
    if (reconFilter === 'all') return reconciliationRows;
    if (reconFilter === 'pending') {
      return reconciliationRows.filter(
        (r) => r.status === 'pending' || r.status === 'partial'
      );
    }
    return reconciliationRows.filter((r) => r.status === 'credited');
  }, [reconciliationRows, reconFilter]);

  const filteredCatalog = useMemo(() => {
    return db.bankPromotions.filter((p) => {
      const eff = getEffectivePromotionStatus(p, todayISO);
      if (catalogStatusFilter === 'active') {
        return eff !== 'expired' && eff !== 'paused' && todayISO >= p.startDate && todayISO <= p.endDate;
      }
      if (catalogStatusFilter === 'expired') {
        return eff === 'expired' || eff === 'paused';
      }
      return true;
    });
  }, [db.bankPromotions, catalogStatusFilter, todayISO]);

  const totals = useMemo(() => {
    let remaining = 0;
    let monthlyBurden = 0;
    let totalFinancialCost = 0;

    for (const { plan, stats } of plans) {
      remaining += stats.remainingBalanceMXN;
      if (stats.pendingCount > 0) monthlyBurden += plan.monthlyPaymentMXN;
      totalFinancialCost += plan.totalFinancialCostMXN;
    }

    let expectedCashback = 0;
    let creditedCashback = 0;
    let pendingCashback = 0;
    let discounts = 0;
    let realSavings = 0;
    let netBenefitReal = 0;

    for (const r of reconciliationRows) {
      expectedCashback += r.expectedCashbackMXN;
      creditedCashback += r.creditedCashbackMXN;
      pendingCashback += r.pendingCashbackMXN;
      discounts += r.discountMXN;
      realSavings += r.realSavingsMXN;
      netBenefitReal += r.netBenefitRealMXN;
    }

    const activePromosCount = db.bankPromotions.filter((p) => {
      const eff = getEffectivePromotionStatus(p, todayISO);
      return eff !== 'expired' && eff !== 'paused' && todayISO <= p.endDate;
    }).length;

    return {
      remaining: round2(remaining),
      monthlyBurden: round2(monthlyBurden),
      totalFinancialCost: round2(totalFinancialCost),
      expectedCashback: round2(expectedCashback),
      creditedCashback: round2(creditedCashback),
      pendingCashback: round2(pendingCashback),
      discounts: round2(discounts),
      realSavings: round2(realSavings),
      netBenefitReal: round2(netBenefitReal),
      activePromosCount,
    };
  }, [plans, reconciliationRows, db.bankPromotions, todayISO]);

  const openNewPromoModal = () => {
    const firstCard = creditCards[0];
    setEditingPromo(null);
    setPName('');
    setPCategory('buen_fin');
    setPBank(firstCard?.bank ?? '');
    setPCardId(firstCard?.id ?? '');
    setPCardLabel(firstCard?.name ?? 'Todas las tarjetas del banco');
    setPMerchant('');
    setPStartDate(todayISO);
    setPEndDate(addDaysISO(todayISO, 30));
    setPBonusPct('10');
    setPPointsMult('');
    setPMaxCap('3000');
    setPMinPurchase('2000');
    setPRequirements('');
    setPRequiresReg(true);
    setPIsReg(false);
    setPVerification('unverified');
    setPTermsUrl('');
    setPNotes('');
    setPromoModalOpen(true);
  };

  const openEditPromoModal = (promo: BankPromotion) => {
    setEditingPromo(promo);
    setPName(promo.name);
    setPCategory(promo.category);
    setPBank(promo.bank);
    setPCardId(promo.eligibleCardId ?? '');
    setPCardLabel(promo.eligibleCardLabel);
    setPMerchant(promo.merchant);
    setPStartDate(promo.startDate);
    setPEndDate(promo.endDate);
    setPBonusPct(String(promo.bonusPct));
    setPPointsMult(promo.pointsMultiplier ? String(promo.pointsMultiplier) : '');
    setPMaxCap(String(promo.maxCapMXN));
    setPMinPurchase(String(promo.minPurchaseMXN));
    setPRequirements(promo.requirements);
    setPRequiresReg(promo.requiresRegistration);
    setPIsReg(promo.isRegistered);
    setPVerification(promo.verificationStatus);
    setPTermsUrl(promo.termsUrl);
    setPNotes(promo.notes ?? '');
    setPromoModalOpen(true);
  };

  const handleSavePromo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    const selectedCard = creditCards.find((c) => c.id === pCardId);
    const payload: Omit<BankPromotion, 'id' | 'createdAt'> = {
      name: pName.trim(),
      category: pCategory,
      bank: pBank.trim() || selectedCard?.bank || 'Banco',
      eligibleCardId: pCardId || undefined,
      eligibleCardLabel:
        selectedCard?.name || pCardLabel.trim() || 'Tarjetas participantes del banco',
      merchant: pMerchant.trim() || 'Todos los comercios participantes',
      startDate: pStartDate,
      endDate: pEndDate >= pStartDate ? pEndDate : pStartDate,
      bonusPct: Math.max(0, Number(pBonusPct) || 0),
      pointsMultiplier: Number(pPointsMult) > 1 ? Number(pPointsMult) : undefined,
      maxCapMXN: Math.max(0, round2(Number(pMaxCap) || 0)),
      minPurchaseMXN: Math.max(0, round2(Number(pMinPurchase) || 0)),
      requirements: pRequirements.trim(),
      requiresRegistration: pRequiresReg,
      isRegistered: pRequiresReg ? pIsReg : false,
      verificationStatus: pVerification,
      termsUrl: pTermsUrl.trim(),
      notes: pNotes.trim() || undefined,
    };

    if (editingPromo) {
      updateBankPromotion({
        ...payload,
        id: editingPromo.id,
        createdAt: editingPromo.createdAt,
      });
    } else {
      addBankPromotion(payload);
    }
    setPromoModalOpen(false);
  };

  const openReconcileModal = (row: PromotionReconciliationRow) => {
    setReconcilingRow(row);
    setRecCreditedMXN(
      String(row.creditedCashbackMXN > 0 ? row.creditedCashbackMXN : row.expectedCashbackMXN)
    );
    setRecDiscountMXN(String(row.discountMXN));
    setRecStatus(row.status === 'pending' ? 'credited' : row.status);
    setRecDate(row.transaction.promotion?.creditedDate || todayISO);
    setRecNotes(row.transaction.promotion?.reconciliationNotes || '');
    setRecAlsoCreditCard(false);
  };

  const handleSaveReconciliation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcilingRow) return;
    reconcileTransactionPromotion(reconcilingRow.transaction.id, {
      creditedCashbackMXN: recStatus === 'rejected' ? 0 : Math.max(0, Number(recCreditedMXN) || 0),
      discountMXN: Math.max(0, Number(recDiscountMXN) || 0),
      reconciliationStatus: recStatus,
      creditedDate: recDate,
      reconciliationNotes: recNotes.trim(),
      recordCardCreditTx: recAlsoCreditCard && recStatus !== 'rejected',
    });
    setReconcilingRow(null);
  };

  const openEditPlanModal = (plan: InstallmentPlan) => {
    const linkedTx = db.transactions.find(
      (t) => t.id === plan.transactionId || t.installmentPlanId === plan.id
    );
    const stats = getInstallmentPlanStats(plan);
    const promo = linkedTx?.promotion;
    const inferredModality: PaymentModality =
      plan.kind === 'one_time_deferred' ? 'one_time' : plan.kind;
    const discountMXN = promo?.discountMXN ?? 0;
    const grossOriginalMXN = linkedTx
      ? round2(Math.max(linkedTx.amountMXN, plan.originalAmountMXN + discountMXN))
      : round2(plan.originalAmountMXN + discountMXN);

    let inferredFeeType: 'pct' | 'fixed' = 'pct';
    let inferredFeeValue = 0;
    if (promo?.feeType === 'fixed') {
      inferredFeeType = 'fixed';
      inferredFeeValue = promo.feeBaseMXN ?? plan.feeBaseMXN ?? plan.openingFeeMXN ?? 0;
    } else if ((promo?.openingFeePct ?? 0) > 0) {
      inferredFeeType = 'pct';
      inferredFeeValue = promo?.openingFeePct ?? 0;
    } else if ((plan.feeBaseMXN ?? plan.openingFeeMXN) > 0) {
      inferredFeeType = 'fixed';
      inferredFeeValue = plan.feeBaseMXN ?? plan.openingFeeMXN;
    }

    const totalM = Math.max(1, plan.totalMonths);
    setEditingPlan(plan);
    setEditTermInput(String(totalM));
    setEditPaidInput(String(stats.paidCount));
    setEditDraft({
      id: `edit_${plan.id}`,
      existingPlanId: plan.id,
      existingTransactionId: linkedTx?.id,
      categoryId: linkedTx?.categoryId,
      description: plan.description || linkedTx?.description || '',
      merchant: plan.merchant || linkedTx?.merchant || '',
      purchaseDate: plan.purchaseDate || linkedTx?.date || todayISO,
      amountMXN: grossOriginalMXN,
      amountMode: 'total',
      paymentModality: inferredModality,
      totalMonths: totalM,
      remainingMonths: stats.pendingCount,
      paidCountOverride: stats.paidCount,
      useManualProgress: true,
      annualInterestRate: plan.annualInterestRate || promo?.annualInterestRate || 24,
      feeType: inferredFeeType,
      feeValue: inferredFeeValue,
      feeIncludeIVA:
        promo?.feeIncludeIVA ?? ((plan.feeIVAMXN ?? 0) > 0 || (plan.feeIvaPct ?? 0) > 0),
      feeIvaPct: promo?.feeIvaPct ?? plan.feeIvaPct ?? 16,
      payUntilEnabled: Boolean(
        plan.payUntilDate || (promo?.payUntilEnabled && promo?.payUntilDate)
      ),
      payUntilDate:
        plan.payUntilDate ||
        promo?.payUntilDate ||
        addMonthsISO(plan.purchaseDate || todayISO, 3),
      bankBonusPct: promo?.bankBonusPct,
      cashbackPct: promo?.cashbackPct,
      discountType: promo?.discountType ?? 'mxn',
      discountValue:
        promo?.discountType === 'pct' ? (promo?.discountPct ?? 0) : (promo?.discountMXN ?? 0),
      pointsEarned: promo?.pointsEarned,
      promoLabel: promo?.promoLabel ?? plan.promoSummary,
      includeInCardBalance: linkedTx ? true : !plan.isPreExistingInitial,
    });
  };

  const editPlanPreview = useMemo(() => {
    if (!editingPlan || !editDraft) return null;
    const card = accountMap.get(editingPlan.accountId);
    const cutoff = card?.type === 'credit' ? card.cutoffDay : 15;
    const due = card?.type === 'credit' ? card.paymentDueDay : 5;
    return calculateHistoricalMovementPreview(
      editDraft,
      { cutoffDay: cutoff, paymentDueDay: due },
      todayISO
    );
  }, [editingPlan, editDraft, accountMap, todayISO]);

  const handleSaveEditedPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || !editDraft) return;
    if (!editDraft.description.trim() || (Number(editDraft.amountMXN) || 0) <= 0) return;

    const clampedMonths = Math.max(
      1,
      Math.min(72, Math.round(Number(editTermInput) || editDraft.totalMonths || 6))
    );
    const clampedPaid = editDraft.useManualProgress
      ? Math.max(
          0,
          Math.min(clampedMonths, Math.round(Number(editPaidInput) || editDraft.paidCountOverride || 0))
        )
      : undefined;

    updateInstallmentPlan(editingPlan.id, {
      ...editDraft,
      totalMonths: clampedMonths,
      paidCountOverride: clampedPaid,
    });
    setEditingPlan(null);
    setEditDraft(null);
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Saldo pendiente MSI / Diferidos</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(totals.remaining)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Carga mensual: {formatMXN(totals.monthlyBurden)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Bonificaciones acreditadas</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMXN(totals.creditedCashback)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            + Descuentos {formatMXN(totals.discounts, true)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Pendiente por acreditar</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">
            {formatMXN(totals.pendingCashback)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Esperado total: {formatMXN(totals.expectedCashback, true)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Ahorro real vs Costo fin.</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              totals.netBenefitReal >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {totals.netBenefitReal >= 0 ? '+' : ''}
            {formatMXN(totals.netBenefitReal)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Ahorro {formatMXN(totals.realSavings, true)} · Interés{' '}
            {formatMXN(totals.totalFinancialCost, true)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Catálogo de promociones</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {totals.activePromosCount}{' '}
            <span className="text-xs font-normal text-zinc-500">
              vigente(s) / {db.bankPromotions.length}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Sugerencia automática en Movimientos
          </div>
        </div>
      </div>

      {/* Section Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setActiveTab('msi')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'msi'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Planes MSI y Diferidos ({db.installmentPlans.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'catalog'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Catálogo de promociones ({db.bankPromotions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reconciliation')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'reconciliation'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            Conciliación de cashback ({reconciliationRows.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'msi' &&
            onPrepayPromo &&
            plans.some(({ stats }) => stats.pendingCount > 0) && (
              <button
                type="button"
                onClick={() =>
                  onPrepayPromo(cardFilter !== 'all' ? { cardId: cardFilter } : undefined)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" /> Abonar / Liquidar promo o deuda
              </button>
            )}
          {activeTab === 'catalog' ? (
            <button
              type="button"
              onClick={openNewPromoModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" /> Registrar promoción bancaria
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewExpense}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" /> Nueva compra con tarjeta
            </button>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: EXISTING MSI & DEFERRED PLANS (100% PRESERVED INTACT)      */}
      {/* ================================================================= */}
      {activeTab === 'msi' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800 w-fit">
              {(
                [
                  { id: 'all', label: 'Todos los planes' },
                  { id: 'msi', label: 'MSI (0%)' },
                  { id: 'deferred_fee', label: 'Con comisión + IVA' },
                  { id: 'deferred_interest', label: 'Con intereses' },
                  { id: 'one_time_deferred', label: 'Pagar hasta…' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKindFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    kindFilter === tab.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {creditCards.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-zinc-500">Tarjeta:</span>
                <select
                  value={cardFilter}
                  onChange={(e) => setCardFilter(e.target.value)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="all">Todas las tarjetas ({creditCards.length})</option>
                  {creditCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Stacked Overlapping Monthly Schedule */}
          {stackedMonthlySchedule.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Empalme mensual de planes y promociones activas
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Total acumulado que pagarás cada mes cuando coinciden múltiples compras a plazos
                    o promociones diferidas. Haz clic en un mes para ver cada plan por separado.
                  </p>
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-500">
                  {stackedMonthlySchedule.length} mes(es) con cobros pendientes
                </div>
              </div>

              <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                {stackedMonthlySchedule.map((bucket) => {
                  const isMonthOpen =
                    expandedMonthKey === bucket.monthKey ||
                    (expandedMonthKey === null && bucket.monthKey === stackedMonthlySchedule[0]?.monthKey);
                  return (
                    <div key={bucket.monthKey}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMonthKey(isMonthOpen ? '__none__' : bucket.monthKey)
                        }
                        className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isMonthOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {bucket.monthFullLabel}
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            · {bucket.plansCount} {bucket.plansCount === 1 ? 'plan' : 'planes empalmados'}
                          </span>
                          {bucket.byCard.length > 1 && (
                            <span className="hidden md:inline text-[11px] text-zinc-500 truncate">
                              ({bucket.byCard.map((c) => `${c.cardName}: ${formatMXN(c.totalMXN, true)}`).join(' · ')})
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs font-semibold tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
                          Total mes: {formatMXN(bucket.pendingAmountMXN)}
                        </div>
                      </button>

                      {isMonthOpen && (
                        <div className="px-5 pb-3.5 pt-1 bg-zinc-50/60 dark:bg-[#09090B]/50 space-y-1.5">
                          {bucket.items.map((item) => (
                            <div
                              key={`${bucket.monthKey}_${item.planId}_${item.installmentNumber}`}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs py-1 border-b last:border-b-0 border-zinc-200/60 dark:border-zinc-800/60"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                  {item.description}
                                </span>
                                <span className="text-zinc-500">
                                  {' '}
                                  · {item.cardName} · Cuota {item.installmentNumber}/{item.totalMonths} ·{' '}
                                  {item.kind === 'one_time_deferred'
                                    ? item.payUntilLabel || 'Pagar hasta…'
                                    : item.kind === 'msi'
                                      ? 'MSI 0%'
                                      : item.kind === 'deferred_fee'
                                        ? 'Con comisión + IVA'
                                        : 'Con intereses'}
                                  {item.kind !== 'one_time_deferred' && item.payUntilLabel
                                    ? ` · ${item.payUntilLabel}`
                                    : ''}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                                <span className="text-[11px] text-zinc-500">
                                  {formatDateES(item.dueDate)}
                                </span>
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                  {formatMXN(item.amountMXN)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {plans.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No hay planes de mensualidades registrados
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Al registrar un gasto con tarjeta de crédito y elegir MSI, diferido con comisión/intereses
                o promoción "Pagar hasta…", su tabla de cobros aparecerá automáticamente aquí.
              </p>
            </div>
          ) : (
            plans.map(({ plan, stats }) => {
              const card = accountMap.get(plan.accountId);
              const isExpanded = expandedPlanId === plan.id;
              const lastChargeISO = plan.lastChargeDate || stats.lastEntry?.dueDate || plan.firstChargeDate;

              return (
                <div
                  key={plan.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] overflow-hidden"
                >
                  <div className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => setExpandedPlanId(isExpanded ? null : plan.id)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 mt-1 text-zinc-400 shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 mt-1 text-zinc-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {plan.description}
                            </span>
                            {plan.payUntilLabel && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                {plan.payUntilLabel}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                            {card?.name ?? 'Tarjeta'} · {plan.merchant || 'Comercio'} ·{' '}
                            {plan.kind === 'one_time_deferred'
                              ? '1 exhibición diferida'
                              : plan.kind === 'msi'
                                ? `${plan.totalMonths} MSI (0% interés)`
                                : plan.kind === 'deferred_fee'
                                  ? `Diferido ${plan.totalMonths}m (comisión ${formatMXN(plan.openingFeeMXN)}${plan.feeIVAMXN && plan.feeIVAMXN > 0 ? ' c/IVA' : ''})`
                                  : `Diferido ${plan.totalMonths}m (${plan.annualInterestRate}% anual)`}
                            {plan.isPreExistingInitial ? ' · Compra previa' : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-zinc-500">
                            Primer cobro: {formatDateES(plan.firstChargeDate)} · Última cuota:{' '}
                            {formatDateES(lastChargeISO)}
                            {plan.openingFeeMXN > 0 && plan.feeBaseMXN !== undefined && (
                              <>
                                {' · '}Comisión: {formatMXN(plan.feeBaseMXN)} + IVA (
                                {plan.feeIvaPct ?? 0}%) {formatMXN(plan.feeIVAMXN ?? 0)} ={' '}
                                {formatMXN(plan.openingFeeMXN)}
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="text-right mr-1">
                          <div className="text-[11px] text-zinc-500">
                            {stats.pendingCount === 0
                              ? 'Estado'
                              : plan.kind === 'one_time_deferred'
                                ? 'Pago diferido'
                                : 'Mensualidad'}
                          </div>
                          <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {stats.pendingCount === 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400">Liquidado</span>
                            ) : (
                              formatMXN(plan.monthlyPaymentMXN)
                            )}
                          </div>
                        </div>
                        {onPrepayPromo && stats.pendingCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onPrepayPromo({ cardId: plan.accountId, planId: plan.id })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Abonar / Liquidar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditPlanModal(plan)}
                          aria-label="Editar plan"
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteInstallmentPlan(plan.id)}
                          aria-label="Eliminar plan"
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-3 border-t border-zinc-200 dark:border-zinc-800">
                      <div>
                        <span className="text-zinc-500">Importe original</span>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(plan.originalAmountMXN)}
                        </div>
                      </div>
                      <div>
                        <span className="text-zinc-500">Costo financiero (c/IVA)</span>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-amber-600 dark:text-amber-400">
                          {formatMXN(plan.totalFinancialCostMXN)}
                        </div>
                      </div>
                      <div>
                        <span className="text-zinc-500">Pagadas / Pendientes</span>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {stats.paidCount} pag. · {stats.pendingCount} pend.
                        </div>
                      </div>
                      <div>
                        <span className="text-zinc-500">Saldo pendiente</span>
                        <div className="mt-0.5 font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatMXN(stats.remainingBalanceMXN)}
                        </div>
                      </div>
                      <div>
                        <span className="text-zinc-500">
                          Avance ({formatPct(stats.progressPct, 0)})
                        </span>
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${stats.progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/60 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                          <tr>
                            <th className="px-5 py-2.5 font-medium">Cuota</th>
                            <th className="px-5 py-2.5 font-medium">Fecha de cobro</th>
                            <th className="px-5 py-2.5 font-medium text-right">Capital</th>
                            <th className="px-5 py-2.5 font-medium text-right">Interés</th>
                            <th className="px-5 py-2.5 font-medium text-right">Total cuota</th>
                            <th className="px-5 py-2.5 font-medium text-right">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                          {plan.entries.map((entry) => (
                            <tr
                              key={entry.installmentNumber}
                              className="hover:bg-zinc-100/70 dark:hover:bg-zinc-900/50"
                            >
                              <td className="px-5 py-2.5 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                {entry.installmentNumber} / {plan.totalMonths}
                              </td>
                              <td className="px-5 py-2.5 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                                {formatDateES(entry.dueDate)}
                              </td>
                              <td className="px-5 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                {formatMXN(entry.principalMXN)}
                              </td>
                              <td className="px-5 py-2.5 text-right font-mono tabular-nums text-zinc-500">
                                {formatMXN(entry.interestMXN)}
                              </td>
                              <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                                {formatMXN(entry.amountMXN)}
                              </td>
                              <td className="px-5 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleInstallmentEntryStatus(plan.id, entry.installmentNumber)
                                  }
                                  className={`inline-flex items-center gap-1.5 font-medium ${
                                    entry.status === 'paid'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                                  }`}
                                >
                                  {entry.status === 'paid' ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : (
                                    <Circle className="h-3.5 w-3.5" />
                                  )}
                                  {entry.status === 'paid' ? 'Pagada' : 'Pendiente'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: EDITABLE BANK PROMOTIONS CATALOG                           */}
      {/* ================================================================= */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'active', label: 'Vigentes hoy' },
                  { id: 'expired', label: 'Vencidas / Pausadas' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCatalogStatusFilter(f.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    catalogStatusFilter === f.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-zinc-500">
              Las promociones vigentes se sugieren automáticamente al registrar compras con tarjeta
              (sujetas a validación de requisitos).
            </p>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No hay promociones bancarias en esta vista
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Registra campañas de Buen Fin, Hot Sale, cashback, bonificaciones por comercio o
                puntos dobles para sugerirlas al capturar tus compras.
              </p>
              <button
                type="button"
                onClick={openNewPromoModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" /> Registrar primera promoción
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredCatalog.map((promo) => {
                const effStatus = getEffectivePromotionStatus(promo, todayISO);
                const statusColor =
                  effStatus === 'verified'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : effStatus === 'unverified'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-500';
                const linkedCard = promo.eligibleCardId
                  ? accountMap.get(promo.eligibleCardId)
                  : undefined;

                return (
                  <div
                    key={promo.id}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {promo.name}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          {PROMOTION_CATEGORY_LABELS[promo.category]} · {promo.bank} ·{' '}
                          {linkedCard ? linkedCard.name : promo.eligibleCardLabel}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditPromoModal(promo)}
                          aria-label="Editar promoción"
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteBankPromotion(promo.id)}
                          aria-label="Eliminar promoción"
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                      <div>
                        <div className="text-zinc-500">Bonificación</div>
                        <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {promo.bonusPct > 0 ? `${promo.bonusPct}%` : '—'}
                          {promo.pointsMultiplier ? ` (${promo.pointsMultiplier}x pts)` : ''}
                        </div>
                      </div>
                      <div>
                        <div className="text-zinc-500">Tope máximo</div>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {promo.maxCapMXN > 0 ? formatMXN(promo.maxCapMXN) : 'Sin tope'}
                        </div>
                      </div>
                      <div>
                        <div className="text-zinc-500">Compra mínima</div>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(promo.minPurchaseMXN)}
                        </div>
                      </div>
                      <div>
                        <div className="text-zinc-500">Verificación</div>
                        <div className={`mt-0.5 font-medium ${statusColor}`}>
                          {VERIFICATION_STATUS_LABELS[effStatus]}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      <div>
                        <strong className="text-zinc-800 dark:text-zinc-200">Comercio:</strong>{' '}
                        {promo.merchant}
                      </div>
                      <div>
                        <strong className="text-zinc-800 dark:text-zinc-200">Vigencia:</strong>{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateES(promo.startDate)} – {formatDateES(promo.endDate)}
                        </span>
                      </div>
                      {promo.requirements && (
                        <div>
                          <strong className="text-zinc-800 dark:text-zinc-200">Requisitos:</strong>{' '}
                          {promo.requirements}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80 text-xs">
                      {promo.requiresRegistration ? (
                        <button
                          type="button"
                          onClick={() => togglePromotionRegistered(promo.id)}
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            promo.isRegistered
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {promo.isRegistered ? (
                            <CheckSquare className="h-3.5 w-3.5" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                          {promo.isRegistered
                            ? 'Registro previo completado'
                            : 'Requiere registro previo (marcar al registrarte)'}
                        </button>
                      ) : (
                        <span className="text-zinc-500">No requiere registro previo</span>
                      )}

                      {isSafeHttpUrl(promo.termsUrl) && (
                        <a
                          href={promo.termsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                        >
                          Términos oficiales <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: CASHBACK & PROMOTION RECONCILIATION TABLE                  */}
      {/* ================================================================= */}
      {activeTab === 'reconciliation' && (
        <div className="space-y-4">
          {/* Card-Level Net Payoff Summary with Bonuses */}
          {cardSummariesWithBonuses.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {cardSummariesWithBonuses.map((s) => (
                <div
                  key={s.card.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {s.card.name}{' '}
                    <span className="font-normal text-zinc-500">· {s.card.bank}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[11px] text-zinc-500">Saldo bruto</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(s.grossPeriodBalanceMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">(−) Bonif. / CB</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                        −{formatMXN(round2(s.pendingBonusesMXN + s.creditedBonusesMXN))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Pago neto est.</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(s.estimatedNetPaymentMXN)}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                    Aplicadas: {formatMXN(s.creditedBonusesMXN)} · Esperadas:{' '}
                    {formatMXN(s.pendingBonusesMXN)}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
              {(
                [
                  { id: 'all', label: 'Todas las compras con promo' },
                  { id: 'pending', label: 'Pendientes de acreditar' },
                  { id: 'credited', label: 'Acreditadas' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReconFilter(f.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    reconFilter === f.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-zinc-500">
              Activa el switch "Abonada" cuando el banco refleje la bonificación para descontarla
              oficialmente del saldo de la tarjeta.
            </p>
          </div>

          {filteredReconRows.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No hay movimientos con promociones en este filtro
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Registra compras con tarjeta indicando cashback, bonificación bancaria, descuento
                inmediato o MSI para conciliar su beneficio real aquí.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Fecha / Compra</th>
                    <th className="px-4 py-3 font-medium text-right">Importe compra</th>
                    <th className="px-4 py-3 font-medium text-right">Descuento</th>
                    <th className="px-4 py-3 font-medium text-right">Bonif. / CB esp.</th>
                    <th className="px-4 py-3 font-medium text-right">Acreditado real</th>
                    <th className="px-4 py-3 font-medium text-right">Costo fin.</th>
                    <th className="px-4 py-3 font-medium text-right">Beneficio neto</th>
                    <th className="px-4 py-3 font-medium">Abonada por banco</th>
                    <th className="px-4 py-3 font-medium text-right">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                  {filteredReconRows.map((row) => {
                    const cardName = accountMap.get(row.transaction.accountId)?.name ?? 'Tarjeta';
                    const isPending = row.status === 'pending' || row.status === 'partial';
                    return (
                      <tr
                        key={row.transaction.id}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                      >
                        <td className="px-4 py-3 min-w-[200px]">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {row.transaction.description}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            <span className="font-mono tabular-nums">
                              {formatDateES(row.transaction.date)}
                            </span>{' '}
                            · {cardName} · {row.transaction.promotion?.promoLabel || 'Promoción'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                          {formatMXN(row.purchaseAmountMXN)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {row.discountMXN > 0 ? formatMXN(row.discountMXN) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                          {row.expectedCashbackMXN > 0
                            ? formatMXN(row.expectedCashbackMXN)
                            : row.pointsEarned > 0
                              ? `${row.pointsEarned.toLocaleString('es-MX')} pts`
                              : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatMXN(row.creditedCashbackMXN)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                          {row.financialCostMXN > 0 ? formatMXN(row.financialCostMXN) : '$0.00'}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                            row.netBenefitRealMXN >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {row.netBenefitRealMXN >= 0 ? '+' : ''}
                          {formatMXN(row.netBenefitRealMXN)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.expectedCashbackMXN > 0 ? (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(row.transaction.promotion?.deductedFromCardBalance)}
                              onClick={() =>
                                togglePromotionCredited(
                                  row.transaction.id,
                                  !row.transaction.promotion?.deductedFromCardBalance
                                )
                              }
                              className="inline-flex items-center gap-2 text-left"
                            >
                              <span
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                  row.transaction.promotion?.deductedFromCardBalance
                                    ? 'bg-emerald-600'
                                    : 'bg-zinc-300 dark:bg-zinc-700'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                    row.transaction.promotion?.deductedFromCardBalance
                                      ? 'translate-x-4.5'
                                      : 'translate-x-1'
                                  }`}
                                />
                              </span>
                              <span
                                className={`text-[11px] font-medium ${
                                  row.transaction.promotion?.deductedFromCardBalance
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {row.transaction.promotion?.deductedFromCardBalance
                                  ? 'Abonada'
                                  : 'Pendiente'}
                              </span>
                            </button>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                row.status === 'credited'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : isPending
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {row.status === 'credited' ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              ) : isPending ? (
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              )}
                              {RECONCILIATION_STATUS_LABELS[row.status]}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openReconcileModal(row)}
                            className="rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            Conciliar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CREATE / EDIT BANK PROMOTION                               */}
      {/* ================================================================= */}
      {promoModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {editingPromo ? 'Editar promoción bancaria' : 'Registrar promoción bancaria'}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Catálogo editable para Buen Fin, Hot Sale, cashback, bonificaciones y puntos
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPromoModalOpen(false)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePromo} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nombre de la promoción
                  </label>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Ej. Hot Sale 15% Bonificación BBVA"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo de campaña
                  </label>
                  <select
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value as BankPromotionCategory)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {PROMO_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {PROMOTION_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Banco emisor
                  </label>
                  <input
                    type="text"
                    required
                    value={pBank}
                    onChange={(e) => setPBank(e.target.value)}
                    placeholder="Ej. Citibanamex, BBVA, AMEX"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tarjeta elegible
                  </label>
                  <select
                    value={pCardId}
                    onChange={(e) => {
                      setPCardId(e.target.value);
                      const found = creditCards.find((c) => c.id === e.target.value);
                      if (found) {
                        setPBank(found.bank);
                        setPCardLabel(found.name);
                      } else {
                        setPCardLabel('Todas las tarjetas del banco');
                      }
                    }}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="">Todas las tarjetas del banco</option>
                    {creditCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.bank})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Comercio(s) participante(s)
                  </label>
                  <input
                    type="text"
                    value={pMerchant}
                    onChange={(e) => setPMerchant(e.target.value)}
                    placeholder="Ej. Amazon, Liverpool o Todos"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Vigencia inicio
                  </label>
                  <input
                    type="date"
                    required
                    value={pStartDate}
                    onChange={(e) => setPStartDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Vigencia fin
                  </label>
                  <input
                    type="date"
                    required
                    value={pEndDate}
                    onChange={(e) => setPEndDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    % Bonificación / Desc.
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={pBonusPct}
                    onChange={(e) => setPBonusPct(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Multiplicador pts (opc.)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    placeholder="Ej. 2"
                    value={pPointsMult}
                    onChange={(e) => setPPointsMult(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tope máximo (MXN, 0 = sin tope)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={pMaxCap}
                    onChange={(e) => setPMaxCap(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Compra mínima (MXN)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={pMinPurchase}
                    onChange={(e) => setPMinPurchase(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Estado de verificación
                  </label>
                  <select
                    value={pVerification}
                    onChange={(e) =>
                      setPVerification(e.target.value as PromotionVerificationStatus)
                    }
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                  >
                    <option value="verified">Verificada</option>
                    <option value="unverified">Pendiente de verificar</option>
                    <option value="paused">Pausada</option>
                    <option value="expired">Vencida</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Requisitos y restricciones
                </label>
                <input
                  type="text"
                  value={pRequirements}
                  onChange={(e) => setPRequirements(e.target.value)}
                  placeholder="Ej. Compras acumuladas a 6+ MSI, tarjeta digital, excluye pagos de servicios"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    URL de términos y condiciones
                  </label>
                  <input
                    type="url"
                    value={pTermsUrl}
                    onChange={(e) => setPTermsUrl(e.target.value)}
                    placeholder="https://banco.com/promociones"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-2 pt-3">
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pRequiresReg}
                      onChange={(e) => setPRequiresReg(e.target.checked)}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    Requiere registro previo en app / portal
                  </label>
                  {pRequiresReg && (
                    <label className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 cursor-pointer pl-5">
                      <input
                        type="checkbox"
                        checked={pIsReg}
                        onChange={(e) => setPIsReg(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      Ya me registré en esta promoción
                    </label>
                  )}
                </div>
              </div>

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setPromoModalOpen(false)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  {editingPromo ? 'Guardar cambios' : 'Guardar promoción'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: RECONCILE CASHBACK / BONUS ON A TRANSACTION                */}
      {/* ================================================================= */}
      {reconcilingRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  Conciliar bonificación / cashback
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 truncate">
                  {reconcilingRow.transaction.description} · Compra{' '}
                  {formatMXN(reconcilingRow.purchaseAmountMXN)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReconcilingRow(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveReconciliation} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-3 gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3 text-xs">
                <div>
                  <div className="text-zinc-500">Cashback esperado</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(reconcilingRow.expectedCashbackMXN)}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Costo financiero</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    {formatMXN(reconcilingRow.financialCostMXN)}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Beneficio neto est.</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatMXN(
                      round2(
                        (Number(recDiscountMXN) || 0) +
                          (recStatus === 'rejected' ? 0 : Number(recCreditedMXN) || 0) -
                          reconcilingRow.financialCostMXN
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Estado de conciliación
                  </label>
                  <select
                    value={recStatus}
                    onChange={(e) =>
                      setRecStatus(e.target.value as PromotionReconciliationStatus)
                    }
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                  >
                    <option value="pending">Bonificación pendiente</option>
                    <option value="credited">Acreditada totalmente</option>
                    <option value="partial">Acreditada parcialmente</option>
                    <option value="rejected">No aplicada / Rechazada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fecha de acreditación
                  </label>
                  <input
                    type="date"
                    value={recDate}
                    onChange={(e) => setRecDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Cashback acreditado real (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={recStatus === 'rejected'}
                    value={recStatus === 'rejected' ? '0' : recCreditedMXN}
                    onChange={(e) => setRecCreditedMXN(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Descuento directo aplicado (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={recDiscountMXN}
                    onChange={(e) => setRecDiscountMXN(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Notas de conciliación
                </label>
                <input
                  type="text"
                  value={recNotes}
                  onChange={(e) => setRecNotes(e.target.value)}
                  placeholder="Ej. Reflejado en estado de cuenta de diciembre"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                />
              </div>

              {recStatus !== 'rejected' && recStatus !== 'pending' && (
                <label className="flex items-start gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recAlsoCreditCard}
                    onChange={(e) => setRecAlsoCreditCard(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-emerald-600"
                  />
                  <span>
                    Abonar automáticamente la diferencia acreditada como crédito/bonificación en el
                    saldo de la tarjeta (reduce la deuda sin duplicar gastos).
                  </span>
                </label>
              )}

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setReconcilingRow(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Guardar conciliación
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: EDIT EXISTING INSTALLMENT PLAN / PROMOTION                 */}
      {/* ================================================================= */}
      {editingPlan && editDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  Editar plan / promoción
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 truncate">
                  {accountMap.get(editingPlan.accountId)?.name ?? 'Tarjeta'} · Al guardar se
                  recalculan el saldo de tarjeta, las mensualidades y las proyecciones.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPlan(null);
                  setEditDraft(null);
                }}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEditedPlan}
              className="flex flex-1 flex-col min-h-0 overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Concepto
                    </label>
                    <input
                      type="text"
                      required
                      value={editDraft.description}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, description: e.target.value })
                      }
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Comercio
                    </label>
                    <input
                      type="text"
                      value={editDraft.merchant ?? ''}
                      onChange={(e) => setEditDraft({ ...editDraft, merchant: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Fecha original compra
                    </label>
                    <input
                      type="date"
                      value={editDraft.purchaseDate || todayISO}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, purchaseDate: e.target.value })
                      }
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Monto original ($ MXN)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={editDraft.amountMXN || ''}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          amountMXN: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Modalidad
                    </label>
                    <select
                      value={editDraft.paymentModality ?? 'msi'}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          paymentModality: e.target.value as PaymentModality,
                        })
                      }
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="msi">MSI (0%)</option>
                      <option value="deferred_interest">Con intereses</option>
                      <option value="deferred_fee">Con comisión + IVA</option>
                      <option value="one_time">1 exhibición</option>
                    </select>
                  </div>
                </div>

                {(editDraft.paymentModality ?? 'msi') !== 'one_time' && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px_130px] gap-3 items-end">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          Plazos rápidos
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[3, 6, 9, 12, 18, 24].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setEditTermInput(String(m));
                                setEditDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        totalMonths: m,
                                        paidCountOverride:
                                          prev.paidCountOverride !== undefined
                                            ? Math.min(prev.paidCountOverride, m)
                                            : undefined,
                                      }
                                    : prev
                                );
                              }}
                              className={`rounded-md border px-2 py-1 font-mono text-xs tabular-nums ${
                                editTermInput.trim() !== '' && editDraft.totalMonths === m
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {m}m
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              setEditTermInput('');
                              requestAnimationFrame(() => editTermInputRef.current?.focus());
                            }}
                            className={`rounded-md border px-2 py-1 text-xs font-medium ${
                              editTermInput.trim() === '' ||
                              ![3, 6, 9, 12, 18, 24].includes(editDraft.totalMonths)
                                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            Otro
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          Plazo (meses)
                        </label>
                        <input
                          ref={editTermInputRef}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={editTermInput}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/\D/g, '').slice(0, 2);
                            setEditTermInput(cleaned);
                            if (cleaned !== '') {
                              const parsed = Number(cleaned);
                              if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 72) {
                                setEditDraft((prev) =>
                                  prev ? { ...prev, totalMonths: parsed } : prev
                                );
                              }
                            }
                          }}
                          onBlur={() => {
                            const parsed = Number(editTermInput);
                            const clamped =
                              editTermInput.trim() !== '' && Number.isFinite(parsed)
                                ? Math.max(1, Math.min(72, Math.round(parsed)))
                                : Math.max(1, Math.min(72, Math.round(editDraft.totalMonths || 6)));
                            setEditTermInput(String(clamped));
                            setEditDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    totalMonths: clamped,
                                    paidCountOverride:
                                      prev.paidCountOverride !== undefined
                                        ? Math.min(prev.paidCountOverride, clamped)
                                        : undefined,
                                  }
                                : prev
                            );
                          }}
                          placeholder="Ej. 13"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            Pagadas
                          </label>
                          {editDraft.useManualProgress && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        useManualProgress: false,
                                        paidCountOverride: undefined,
                                      }
                                    : prev
                                )
                              }
                              className="text-[10px] text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              Auto
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={
                            editDraft.useManualProgress
                              ? editPaidInput
                              : String(editPlanPreview?.paidCount ?? 0)
                          }
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/\D/g, '').slice(0, 2);
                            setEditPaidInput(cleaned);
                            const parsed = Math.max(
                              0,
                              Math.min(editDraft.totalMonths, Number(cleaned) || 0)
                            );
                            setEditDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    useManualProgress: true,
                                    paidCountOverride: parsed,
                                  }
                                : prev
                            );
                          }}
                          onBlur={() => {
                            if (!editDraft.useManualProgress) return;
                            const clamped = Math.max(
                              0,
                              Math.min(
                                editDraft.totalMonths,
                                Math.round(Number(editPaidInput) || 0)
                              )
                            );
                            setEditPaidInput(String(clamped));
                            setEditDraft((prev) =>
                              prev ? { ...prev, paidCountOverride: clamped } : prev
                            );
                          }}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {(editDraft.paymentModality === 'deferred_interest' ||
                      editDraft.paymentModality === 'deferred_fee') && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                        {editDraft.paymentModality === 'deferred_interest' && (
                          <div>
                            <label className="block text-[11px] text-zinc-500 mb-1">
                              Tasa anual (%)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              value={editDraft.annualInterestRate ?? 24}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  annualInterestRate: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-1">
                            Comisión sin IVA
                          </label>
                          <div className="flex items-center gap-1">
                            <select
                              value={editDraft.feeType ?? 'pct'}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  feeType: e.target.value as 'pct' | 'fixed',
                                })
                              }
                              className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1.5 text-xs"
                            >
                              <option value="pct">%</option>
                              <option value="fixed">$</option>
                            </select>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              value={editDraft.feeValue ?? 0}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  feeValue: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-1">
                            IVA comisión (%)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <label className="flex items-center gap-1 text-xs cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={editDraft.feeIncludeIVA !== false}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, feeIncludeIVA: e.target.checked })
                                }
                                className="h-3.5 w-3.5 accent-emerald-600"
                              />
                              IVA
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max="50"
                              disabled={editDraft.feeIncludeIVA === false}
                              value={editDraft.feeIvaPct ?? 16}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  feeIvaPct: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1.5 font-mono text-xs tabular-nums disabled:opacity-50"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Combinable "Pagar hasta..." */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editDraft.payUntilEnabled)}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          payUntilEnabled: e.target.checked,
                          payUntilDate:
                            editDraft.payUntilDate ||
                            addMonthsISO(editDraft.purchaseDate || todayISO, 3),
                        })
                      }
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <CalendarClock className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Promoción “Pagar hasta…” (diferir primer cobro)</span>
                  </label>
                  {editDraft.payUntilEnabled && (
                    <input
                      type="date"
                      value={editDraft.payUntilDate || ''}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, payUntilDate: e.target.value })
                      }
                      className="rounded-md border border-emerald-500/40 bg-white dark:bg-[#121215] px-2 py-1 font-mono text-xs tabular-nums"
                    />
                  )}
                </div>

                {/* Combinable Benefits */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Gift className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Beneficios acumulables</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">
                        Bonificación (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={editDraft.bankBonusPct ?? ''}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            bankBonusPct: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="0"
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Cashback (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={editDraft.cashbackPct ?? ''}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            cashbackPct: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="0"
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Descuento ($)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={editDraft.discountValue ?? ''}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            discountType: 'mxn',
                            discountValue: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="0"
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Puntos ganados</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={editDraft.pointsEarned ?? ''}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            pointsEarned: Math.max(0, Math.round(Number(e.target.value) || 0)),
                          })
                        }
                        placeholder="0"
                        className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Recalculation Preview */}
                {editPlanPreview && editPlanPreview.valid && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs">
                    <div>
                      <span className="text-[11px] text-zinc-500 block">Mensualidad</span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(editPlanPreview.monthlyPaymentMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-500 block">Avance</span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {editPlanPreview.paidCount} pag. · {editPlanPreview.pendingCount} pend.
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-500 block">Saldo pendiente</span>
                      <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(editPlanPreview.remainingBalanceMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-500 block">Vigencia</span>
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatDateES(editPlanPreview.firstChargeDate)} →{' '}
                        {formatDateES(editPlanPreview.lastChargeDate)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlan(null);
                    setEditDraft(null);
                  }}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Guardar cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
