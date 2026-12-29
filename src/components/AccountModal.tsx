import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Lock,
  Plus,
  Trash2,
  Layers,
  TrendingUp,
  Percent,
  Gift,
  ChevronDown,
  ChevronUp,
  CalendarClock,
  Receipt,
} from 'lucide-react';
import {
  Account,
  AccountStatus,
  AccountType,
  AnnualFeeCycleStatus,
  CardRewardAutomationRule,
  CardRewardBenefitType,
  CompoundingFrequency,
  CreditAccount,
  CurrencyCode,
  DebitAccount,
  InitialMsiDraft,
  InvestmentAccount,
  InvestmentYieldType,
  LoanAccount,
  LoanPaymentFrequency,
  PaymentModality,
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import {
  calculateFeeWithIVA,
  calculateHistoricalMovementPreview,
  getActiveCycleAnnualFee,
  getInstallmentPlanStats,
} from '../engine/installments';
import {
  addMonthsISO,
  CURRENCIES,
  formatDateES,
  formatMXN,
  formatPct,
  generateId,
  getTodayISO,
  MONTHS_FULL_ES,
  round2,
} from '../utils/format';

interface AccountModalProps {
  open: boolean;
  editingAccount: Account | null;
  defaultType?: AccountType;
  onClose: () => void;
  onOpenAdjustment?: (account: Account) => void;
}

const LOAN_FREQ_LABELS: Record<LoanPaymentFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
};

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  editingAccount,
  defaultType = 'debit',
  onClose,
  onOpenAdjustment,
}) => {
  const { db, rawDb, activeProfile, financeVisibleProfiles, viewScope, addAccount, updateAccount } =
    useFinance();

  const [type, setType] = useState<AccountType>(defaultType);
  const [ownerId, setOwnerId] = useState<string>(activeProfile.id);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('MXN');
  const [initialExchangeRate, setInitialExchangeRate] = useState('1');
  const [status, setStatus] = useState<AccountStatus>('active');
  const [notes, setNotes] = useState('');

  // Credit fields
  const [bank, setBank] = useState('');
  const [creditLimit, setCreditLimit] = useState('50000');
  const [initialDebt, setInitialDebt] = useState('0');
  const [cutoffDay, setCutoffDay] = useState('15');
  const [paymentDueDay, setPaymentDueDay] = useState('5');
  const [ordinaryAnnualRate, setOrdinaryAnnualRate] = useState('48');
  const [cat, setCat] = useState('65');
  const [minPaymentPct, setMinPaymentPct] = useState('5');

  // Credit Card Rewards Program (Cashback / Puntos / Bonificación fija)
  const [rewardsSectionOpen, setRewardsSectionOpen] = useState(false);
  const [rewardsEnabled, setRewardsEnabled] = useState(false);
  const [rewardBenefitType, setRewardBenefitType] = useState<CardRewardBenefitType>('cashback');
  const [rewardRatePct, setRewardRatePct] = useState('2');
  const [rewardMonthlyCapMXN, setRewardMonthlyCapMXN] = useState('');
  const [rewardAutomationRule, setRewardAutomationRule] =
    useState<CardRewardAutomationRule>('one_time_only');

  // Credit Card Annual Fee (Anualidad con IVA configurable 16%)
  const [annualFeeSectionOpen, setAnnualFeeSectionOpen] = useState(false);
  const [annualFeeEnabled, setAnnualFeeEnabled] = useState(false);
  const [annualFeeAmount, setAnnualFeeAmount] = useState('');
  const [annualFeeIncludeIVA, setAnnualFeeIncludeIVA] = useState(true);
  const [annualFeeIvaPct, setAnnualFeeIvaPct] = useState('16');
  const [annualFeeMonth, setAnnualFeeMonth] = useState('1');
  const [annualFeeDay, setAnnualFeeDay] = useState('');
  const [annualFeeSettledYears, setAnnualFeeSettledYears] = useState<
    Record<string, AnnualFeeCycleStatus>
  >({});
  const [annualFeeDeferEnabled, setAnnualFeeDeferEnabled] = useState(false);
  const [annualFeeDeferMonths, setAnnualFeeDeferMonths] = useState('3');

  // Optional existing/historical movements & active promotions on Credit Cards
  const [initialMsiDrafts, setInitialMsiDrafts] = useState<InitialMsiDraft[]>([]);
  const [managedSyncIds, setManagedSyncIds] = useState<{
    managedPlanIds: string[];
    managedTransactionIds: string[];
  } | null>(null);
  const [historicalIncludeInBalance, setHistoricalIncludeInBalance] = useState(true);
  const [expandedBenefitRowIds, setExpandedBenefitRowIds] = useState<Record<string, boolean>>({});
  const [termInputs, setTermInputs] = useState<Record<string, string>>({});
  const [paidInputs, setPaidInputs] = useState<Record<string, string>>({});
  const termInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Revolving Loan fields
  const [loanFrequency, setLoanFrequency] = useState<LoanPaymentFrequency>('monthly');

  // Debit fields
  const [initialBalance, setInitialBalance] = useState('0');
  const [openingDate, setOpeningDate] = useState(getTodayISO());

  // Investment fields
  const [yieldType, setYieldType] = useState<InvestmentYieldType>('fixed');
  const [institution, setInstitution] = useState('');
  const [instrument, setInstrument] = useState('');
  const [initialCapital, setInitialCapital] = useState('0');
  const [annualRate, setAnnualRate] = useState('10');
  const [compoundingFrequency, setCompoundingFrequency] = useState<CompoundingFrequency>('monthly');
  const [maturityDate, setMaturityDate] = useState('');
  const [termDays, setTermDays] = useState('');
  const [taxWithholdingPct, setTaxWithholdingPct] = useState('0');
  const [taxBase, setTaxBase] = useState<'returns' | 'capital'>('returns');
  const [reinvest, setReinvest] = useState(true);
  const [realizedReturnsMXN, setRealizedReturnsMXN] = useState('0');
  // Variable-yield investment fields
  const [currentMarketValueMXN, setCurrentMarketValueMXN] = useState('');
  const [units, setUnits] = useState('');
  const [unitPrice, setUnitPrice] = useState('');

  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setInitialMsiDrafts([]);
    setManagedSyncIds(null);
    setExpandedBenefitRowIds({});
    setTermInputs({});
    setPaidInputs({});
    setAnnualFeeSettledYears({});
    setAnnualFeeDeferEnabled(false);
    setAnnualFeeDeferMonths('3');

    if (editingAccount) {
      setType(editingAccount.type);
      setOwnerId(editingAccount.ownerId || activeProfile.id);
      setName(editingAccount.name);
      setCurrency(editingAccount.currency);
      setInitialExchangeRate(String(editingAccount.initialExchangeRate));
      setStatus(editingAccount.status);
      setNotes(editingAccount.notes ?? '');

      if (editingAccount.type === 'credit') {
        setBank(editingAccount.bank);
        setCreditLimit(String(editingAccount.creditLimit));
        setInitialDebt(String(editingAccount.initialDebt));
        setCutoffDay(String(editingAccount.cutoffDay));
        setPaymentDueDay(String(editingAccount.paymentDueDay));
        setOrdinaryAnnualRate(String(editingAccount.ordinaryAnnualRate));
        setCat(String(editingAccount.cat));
        setMinPaymentPct(String(editingAccount.minPaymentPct));
        setHistoricalIncludeInBalance(true);
        const rp = editingAccount.rewardsProgram;
        if (rp && rp.enabled) {
          setRewardsEnabled(true);
          setRewardsSectionOpen(true);
          setRewardBenefitType(rp.benefitType);
          setRewardRatePct(String(rp.ratePct));
          setRewardMonthlyCapMXN(rp.monthlyCapMXN && rp.monthlyCapMXN > 0 ? String(rp.monthlyCapMXN) : '');
          setRewardAutomationRule(rp.automationRule);
        } else {
          setRewardsEnabled(false);
          setRewardsSectionOpen(false);
          setRewardBenefitType('cashback');
          setRewardRatePct('2');
          setRewardMonthlyCapMXN('');
          setRewardAutomationRule('one_time_only');
        }
        const af = editingAccount.annualFee;
        if (af && af.enabled) {
          setAnnualFeeEnabled(true);
          setAnnualFeeSectionOpen(true);
          setAnnualFeeAmount(String(af.amountWithoutIVAMXN));
          setAnnualFeeIncludeIVA(af.includeIVA);
          setAnnualFeeIvaPct(String(af.ivaPct ?? 16));
          setAnnualFeeMonth(String(af.chargeMonth || 1));
          setAnnualFeeDay(af.chargeDay ? String(af.chargeDay) : '');
          setAnnualFeeSettledYears(af.settledYears ? { ...af.settledYears } : {});
          setAnnualFeeDeferEnabled(Boolean(af.deferSubtotalEnabled));
          setAnnualFeeDeferMonths(String(af.deferSubtotalMonths && af.deferSubtotalMonths > 0 ? af.deferSubtotalMonths : 3));
        } else {
          setAnnualFeeEnabled(false);
          setAnnualFeeSectionOpen(false);
          setAnnualFeeAmount('');
          setAnnualFeeIncludeIVA(true);
          setAnnualFeeIvaPct('16');
          setAnnualFeeMonth('1');
          setAnnualFeeDay('');
          setAnnualFeeSettledYears({});
          setAnnualFeeDeferEnabled(false);
          setAnnualFeeDeferMonths('3');
        }

        // Hydrate ALL active installment plans & credit card expense movements for editing
        const cardPlans = rawDb.installmentPlans.filter((p) => p.accountId === editingAccount.id);
        const cardExpenseTxs = rawDb.transactions.filter(
          (t) => t.accountId === editingAccount.id && t.type === 'expense'
        );
        const txById = new Map(cardExpenseTxs.map((t) => [t.id, t]));
        const coveredTxIds = new Set<string>();
        const managedPlanIds: string[] = [];
        const managedTransactionIds: string[] = [];
        const loadedDrafts: InitialMsiDraft[] = [];
        const loadedTerms: Record<string, string> = {};
        const loadedPaid: Record<string, string> = {};
        const loadedExpandedBenefits: Record<string, boolean> = {};

        for (const plan of cardPlans) {
          const linkedTx =
            txById.get(plan.transactionId) ??
            cardExpenseTxs.find((t) => t.installmentPlanId === plan.id);
          managedPlanIds.push(plan.id);
          if (linkedTx) {
            managedTransactionIds.push(linkedTx.id);
            coveredTxIds.add(linkedTx.id);
          }

          const stats = getInstallmentPlanStats(plan);
          const promo = linkedTx?.promotion;
          const inferredModality: PaymentModality =
            plan.kind === 'one_time_deferred' ? 'one_time' : plan.kind;
          const discountMXN = promo?.discountMXN ?? 0;
          const originalGrossMXN = linkedTx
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

          const hasBenefits = Boolean(
            (promo?.bankBonusPct ?? 0) > 0 ||
              (promo?.cashbackPct ?? 0) > 0 ||
              (promo?.discountMXN ?? 0) > 0 ||
              (promo?.pointsEarned ?? 0) > 0
          );
          const rowId = `edit_plan_${plan.id}`;
          loadedTerms[rowId] = String(Math.max(1, plan.totalMonths));
          loadedPaid[rowId] = String(stats.paidCount);
          if (hasBenefits) loadedExpandedBenefits[rowId] = true;

          loadedDrafts.push({
            id: rowId,
            existingPlanId: plan.id,
            existingTransactionId: linkedTx?.id,
            categoryId: linkedTx?.categoryId,
            description: plan.description || linkedTx?.description || '',
            merchant: plan.merchant || linkedTx?.merchant || '',
            purchaseDate: plan.purchaseDate || linkedTx?.date || getTodayISO(),
            amountMXN: originalGrossMXN,
            amountMode: 'total',
            paymentModality: inferredModality,
            totalMonths: Math.max(1, plan.totalMonths),
            remainingMonths: stats.pendingCount,
            paidCountOverride: stats.paidCount,
            useManualProgress: true,
            annualInterestRate: plan.annualInterestRate || promo?.annualInterestRate || 24,
            feeType: inferredFeeType,
            feeValue: inferredFeeValue,
            feeIncludeIVA:
              promo?.feeIncludeIVA ?? ((plan.feeIVAMXN ?? 0) > 0 || (plan.feeIvaPct ?? 0) > 0),
            feeIvaPct: promo?.feeIvaPct ?? plan.feeIvaPct ?? 16,
            payUntilEnabled: Boolean(plan.payUntilDate || (promo?.payUntilEnabled && promo?.payUntilDate)),
            payUntilDate:
              plan.payUntilDate ||
              promo?.payUntilDate ||
              addMonthsISO(plan.purchaseDate || getTodayISO(), 3),
            bankBonusPct: promo?.bankBonusPct,
            cashbackPct: promo?.cashbackPct,
            discountType: promo?.discountType ?? 'mxn',
            discountValue:
              promo?.discountType === 'pct'
                ? (promo?.discountPct ?? 0)
                : (promo?.discountMXN ?? 0),
            pointsEarned: promo?.pointsEarned,
            promoLabel: promo?.promoLabel ?? plan.promoSummary,
            includeInCardBalance: linkedTx ? true : !plan.isPreExistingInitial,
          });
        }

        for (const tx of cardExpenseTxs) {
          if (coveredTxIds.has(tx.id)) continue;
          managedTransactionIds.push(tx.id);
          const promo = tx.promotion;
          const inferredModality: PaymentModality =
            promo?.paymentModality ??
            (promo?.kind === 'msi' ||
            promo?.kind === 'deferred_interest' ||
            promo?.kind === 'deferred_fee'
              ? promo.kind
              : 'one_time');
          const hasBenefits = Boolean(
            (promo?.bankBonusPct ?? 0) > 0 ||
              (promo?.cashbackPct ?? 0) > 0 ||
              (promo?.discountMXN ?? 0) > 0 ||
              (promo?.pointsEarned ?? 0) > 0
          );
          const rowId = `edit_tx_${tx.id}`;
          const m = Math.max(1, promo?.months ?? 12);
          loadedTerms[rowId] = String(m);
          loadedPaid[rowId] = '0';
          if (hasBenefits) loadedExpandedBenefits[rowId] = true;

          loadedDrafts.push({
            id: rowId,
            existingTransactionId: tx.id,
            categoryId: tx.categoryId,
            description: tx.description,
            merchant: tx.merchant,
            purchaseDate: tx.date,
            amountMXN: tx.amountMXN,
            amountMode: 'total',
            paymentModality: inferredModality,
            totalMonths: m,
            remainingMonths: m,
            annualInterestRate: promo?.annualInterestRate ?? 24,
            feeType: promo?.feeType ?? 'pct',
            feeValue:
              promo?.feeType === 'fixed'
                ? (promo?.feeBaseMXN ?? promo?.openingFeeMXN ?? 0)
                : (promo?.openingFeePct ?? 0),
            feeIncludeIVA: promo?.feeIncludeIVA ?? true,
            feeIvaPct: promo?.feeIvaPct ?? 16,
            payUntilEnabled: Boolean(promo?.payUntilEnabled && promo?.payUntilDate),
            payUntilDate: promo?.payUntilDate || addMonthsISO(tx.date, 3),
            bankBonusPct: promo?.bankBonusPct,
            cashbackPct: promo?.cashbackPct,
            discountType: promo?.discountType ?? 'mxn',
            discountValue:
              promo?.discountType === 'pct'
                ? (promo?.discountPct ?? 0)
                : (promo?.discountMXN ?? 0),
            pointsEarned: promo?.pointsEarned,
            promoLabel: promo?.promoLabel,
            includeInCardBalance: true,
          });
        }

        setInitialMsiDrafts(loadedDrafts);
        setManagedSyncIds({ managedPlanIds, managedTransactionIds });
        setTermInputs(loadedTerms);
        setPaidInputs(loadedPaid);
        setExpandedBenefitRowIds(loadedExpandedBenefits);
      } else if (editingAccount.type === 'loan') {
        setInstitution(editingAccount.institution);
        setCreditLimit(String(editingAccount.creditLimit));
        setInitialDebt(String(editingAccount.initialDebt));
        setOrdinaryAnnualRate(String(editingAccount.ordinaryAnnualRate));
        setLoanFrequency(editingAccount.paymentFrequency);
        setPaymentDueDay(String(editingAccount.paymentDueDay));
      } else if (editingAccount.type === 'debit') {
        setBank(editingAccount.bank);
        setInitialBalance(String(editingAccount.initialBalance));
        setOpeningDate(editingAccount.openingDate);
      } else {
        setYieldType(editingAccount.yieldType === 'variable' ? 'variable' : 'fixed');
        setInstitution(editingAccount.institution);
        setInstrument(editingAccount.instrument);
        setInitialCapital(String(editingAccount.initialCapital));
        setAnnualRate(String(editingAccount.annualRate));
        setCompoundingFrequency(editingAccount.compoundingFrequency);
        setOpeningDate(editingAccount.openingDate);
        setMaturityDate(editingAccount.maturityDate ?? '');
        setTermDays(editingAccount.termDays ? String(editingAccount.termDays) : '');
        setTaxWithholdingPct(String(editingAccount.taxWithholdingPct ?? 0));
        setTaxBase(editingAccount.taxBase ?? 'returns');
        setReinvest(editingAccount.reinvest);
        setRealizedReturnsMXN(String(editingAccount.realizedReturnsMXN ?? 0));
        setCurrentMarketValueMXN(
          editingAccount.currentMarketValueMXN !== undefined
            ? String(editingAccount.currentMarketValueMXN)
            : ''
        );
        setUnits(editingAccount.units !== undefined ? String(editingAccount.units) : '');
        setUnitPrice(
          editingAccount.unitPrice !== undefined ? String(editingAccount.unitPrice) : ''
        );
      }
    } else {
      setType(defaultType);
      setOwnerId(
        viewScope.mode === 'individual' && viewScope.profileId
          ? viewScope.profileId
          : activeProfile.id
      );
      setName('');
      setCurrency('MXN');
      setInitialExchangeRate('1');
      setStatus('active');
      setNotes('');
      setBank('');
      setCreditLimit('50000');
      setInitialDebt('0');
      setCutoffDay('15');
      setPaymentDueDay('5');
      setOrdinaryAnnualRate('48');
      setCat('65');
      setMinPaymentPct('5');
      setRewardsEnabled(false);
      setRewardsSectionOpen(false);
      setRewardBenefitType('cashback');
      setRewardRatePct('2');
      setRewardMonthlyCapMXN('');
      setRewardAutomationRule('one_time_only');
      setAnnualFeeEnabled(false);
      setAnnualFeeSectionOpen(false);
      setAnnualFeeAmount('');
      setAnnualFeeIncludeIVA(true);
      setAnnualFeeIvaPct('16');
      setAnnualFeeMonth('1');
      setAnnualFeeDay('');
      setAnnualFeeSettledYears({});
      setAnnualFeeDeferEnabled(false);
      setAnnualFeeDeferMonths('3');
      setHistoricalIncludeInBalance(true);
      setLoanFrequency('monthly');
      setInitialBalance('0');
      setOpeningDate(getTodayISO());
      setYieldType('fixed');
      setInstitution('');
      setInstrument('');
      setInitialCapital('0');
      setAnnualRate('10');
      setCompoundingFrequency('monthly');
      setMaturityDate('');
      setTermDays('');
      setTaxWithholdingPct('0');
      setTaxBase('returns');
      setReinvest(true);
      setRealizedReturnsMXN('0');
      setCurrentMarketValueMXN('');
      setUnits('');
      setUnitPrice('');
    }
  }, [
    open,
    editingAccount,
    defaultType,
    activeProfile.id,
    viewScope,
    rawDb.installmentPlans,
    rawDb.transactions,
  ]);

  const calculatedBalance = useMemo(
    () => (editingAccount ? computeAccountBalanceMXN(editingAccount, db.transactions) : null),
    [editingAccount, db.transactions]
  );

  const fxNumeric = currency === 'MXN' ? 1 : Math.max(0.0001, Number(initialExchangeRate) || 1);
  const effectiveInitialDebtMXN = useMemo(() => {
    if (editingAccount && editingAccount.type === 'credit') {
      return round2(editingAccount.initialDebt * editingAccount.initialExchangeRate);
    }
    return Math.max(0, round2((Number(initialDebt) || 0) * fxNumeric));
  }, [editingAccount, initialDebt, fxNumeric]);

  const existingPreMsiTotalMXN = useMemo(() => {
    if (!editingAccount || editingAccount.type !== 'credit') return 0;
    return round2(
      db.installmentPlans
        .filter((p) => p.accountId === editingAccount.id && p.isPreExistingInitial)
        .reduce(
          (sum, p) =>
            sum + p.entries.filter((e) => e.status === 'pending').reduce((s, e) => s + e.amountMXN, 0),
          0
        )
    );
  }, [editingAccount, db.installmentPlans]);

  const parsedCutoffDay = Math.min(31, Math.max(1, Math.round(Number(cutoffDay) || 15)));
  const parsedPaymentDueDay = Math.min(31, Math.max(1, Math.round(Number(paymentDueDay) || 5)));

  const annualFeeBreakdown = useMemo(() => {
    return calculateFeeWithIVA({
      feeType: 'fixed',
      feeValue: Math.max(0, Number(annualFeeAmount) || 0),
      includeIVA: annualFeeIncludeIVA,
      ivaPct: Math.max(0, Number(annualFeeIvaPct) || 0),
    });
  }, [annualFeeAmount, annualFeeIncludeIVA, annualFeeIvaPct]);

  const parsedAnnualFeeDeferMonths = Math.max(
    1,
    Math.min(36, Math.round(Number(annualFeeDeferMonths) || 3))
  );

  const activeAnnualFeePreview = useMemo(() => {
    if (type !== 'credit' || !annualFeeEnabled || annualFeeBreakdown.baseFeeMXN <= 0) return null;
    const previewCard: CreditAccount = {
      id: editingAccount?.id ?? 'preview-card',
      type: 'credit',
      name: name || 'Tarjeta',
      bank: bank || 'Banco',
      creditLimit: Number(creditLimit) || 0,
      initialDebt: 0,
      currency,
      initialExchangeRate: fxNumeric,
      cutoffDay: parsedCutoffDay,
      paymentDueDay: parsedPaymentDueDay,
      ordinaryAnnualRate: Number(ordinaryAnnualRate) || 0,
      cat: Number(cat) || 0,
      minPaymentPct: Number(minPaymentPct) || 5,
      annualFee: {
        enabled: true,
        amountWithoutIVAMXN: annualFeeBreakdown.baseFeeMXN,
        includeIVA: annualFeeIncludeIVA,
        ivaPct: annualFeeBreakdown.ivaPct,
        ivaMXN: annualFeeBreakdown.ivaMXN,
        totalWithIVAMXN: annualFeeBreakdown.totalFeeMXN,
        chargeMonth: Math.min(12, Math.max(1, Math.round(Number(annualFeeMonth) || 1))),
        chargeDay:
          annualFeeDay.trim() !== ''
            ? Math.min(31, Math.max(1, Math.round(Number(annualFeeDay) || parsedCutoffDay)))
            : undefined,
        settledYears: annualFeeSettledYears,
        deferSubtotalEnabled: annualFeeDeferEnabled || undefined,
        deferSubtotalMonths: annualFeeDeferEnabled ? parsedAnnualFeeDeferMonths : undefined,
      },
      status,
      createdAt: editingAccount?.createdAt ?? new Date().toISOString(),
    };
    return getActiveCycleAnnualFee(previewCard);
  }, [
    type,
    annualFeeEnabled,
    annualFeeBreakdown,
    annualFeeIncludeIVA,
    annualFeeMonth,
    annualFeeDay,
    annualFeeSettledYears,
    annualFeeDeferEnabled,
    parsedAnnualFeeDeferMonths,
    editingAccount,
    name,
    bank,
    creditLimit,
    currency,
    fxNumeric,
    parsedCutoffDay,
    parsedPaymentDueDay,
    ordinaryAnnualRate,
    cat,
    minPaymentPct,
    status,
  ]);

  const historicalPreviews = useMemo(() => {
    const todayISO = getTodayISO();
    return initialMsiDrafts.map((row) => ({
      row,
      preview: calculateHistoricalMovementPreview(
        row,
        { cutoffDay: parsedCutoffDay, paymentDueDay: parsedPaymentDueDay },
        todayISO
      ),
    }));
  }, [initialMsiDrafts, parsedCutoffDay, parsedPaymentDueDay]);

  const draftedRemainingTotalMXN = useMemo(
    () =>
      round2(
        historicalPreviews.reduce(
          (sum, item) => sum + (item.preview.valid ? item.preview.remainingBalanceMXN : 0),
          0
        )
      ),
    [historicalPreviews]
  );

  const draftedIncludedBalanceMXN = useMemo(
    () =>
      round2(
        historicalPreviews.reduce(
          (sum, item) =>
            sum +
            (item.preview.valid && (item.row.includeInCardBalance ?? historicalIncludeInBalance)
              ? item.preview.remainingBalanceMXN
              : 0),
          0
        )
      ),
    [historicalPreviews, historicalIncludeInBalance]
  );

  const draftedMonthlyTotalMXN = useMemo(
    () =>
      round2(
        historicalPreviews.reduce(
          (sum, item) =>
            sum +
            (item.preview.valid && item.preview.pendingCount > 0 && item.preview.createsPlan
              ? item.preview.monthlyPaymentMXN
              : 0),
          0
        )
      ),
    [historicalPreviews]
  );

  const estimatedPostSaveCardDebtMXN = useMemo(() => {
    const newAnnualFeeImpact =
      activeAnnualFeePreview && activeAnnualFeePreview.affectsUsedBalance
        ? activeAnnualFeePreview.usedBalanceImpactMXN
        : 0;
    if (editingAccount && editingAccount.type === 'credit' && managedSyncIds) {
      const managedTxSet = new Set(managedSyncIds.managedTransactionIds);
      const oldManagedImpact = round2(
        rawDb.transactions
          .filter((t) => managedTxSet.has(t.id))
          .reduce(
            (sum, t) =>
              sum +
              Math.max(
                0,
                t.amountMXN -
                  (t.promotion?.deductedFromCardBalance
                    ? (t.promotion.creditedCashbackMXN ?? 0)
                    : 0)
              ),
            0
          )
      );
      const oldAnnualFeeInfo = getActiveCycleAnnualFee(editingAccount);
      const oldAnnualFeeImpact =
        oldAnnualFeeInfo && oldAnnualFeeInfo.affectsUsedBalance
          ? oldAnnualFeeInfo.usedBalanceImpactMXN
          : 0;
      const base = (calculatedBalance ?? 0) - oldManagedImpact - oldAnnualFeeImpact;
      return Math.max(0, round2(base + draftedIncludedBalanceMXN + newAnnualFeeImpact));
    }
    return Math.max(0, round2(effectiveInitialDebtMXN + draftedIncludedBalanceMXN + newAnnualFeeImpact));
  }, [
    activeAnnualFeePreview,
    editingAccount,
    managedSyncIds,
    rawDb.transactions,
    calculatedBalance,
    draftedIncludedBalanceMXN,
    effectiveInitialDebtMXN,
  ]);

  const totalDeclaredInitialMsiMXN = round2(
    editingAccount ? draftedRemainingTotalMXN : existingPreMsiTotalMXN + draftedRemainingTotalMXN
  );
  const resultingRevolvingInitialMXN = Math.max(
    0,
    round2(effectiveInitialDebtMXN - totalDeclaredInitialMsiMXN)
  );

  // Variable investment live capital gain preview
  const variablePreview = useMemo(() => {
    if (type !== 'investment' || yieldType !== 'variable') return null;
    const costBaseMXN = editingAccount && editingAccount.type === 'investment'
      ? round2(editingAccount.initialCapital * editingAccount.initialExchangeRate)
      : Math.max(0, round2((Number(initialCapital) || 0) * fxNumeric));
    const u = Number(units) || 0;
    const up = Number(unitPrice) || 0;
    const mkt =
      u > 0 && up > 0
        ? round2(u * up * fxNumeric)
        : currentMarketValueMXN.trim() !== ''
          ? Math.max(0, round2(Number(currentMarketValueMXN) || 0))
          : costBaseMXN;
    const gain = round2(mkt - costBaseMXN);
    const pct = costBaseMXN > 0 ? round2((gain / costBaseMXN) * 100) : 0;
    return { costBaseMXN, marketMXN: mkt, gainMXN: gain, gainPct: pct };
  }, [type, yieldType, editingAccount, initialCapital, fxNumeric, units, unitPrice, currentMarketValueMXN]);

  if (!open) return null;

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    setInitialExchangeRate(String(db.exchangeRates[nextCurrency] ?? 1));
  };

  const addInitialMsiRow = () => {
    const today = getTodayISO();
    const newId = generateId('imsi');
    setTermInputs((prev) => ({ ...prev, [newId]: '12' }));
    setPaidInputs((prev) => ({ ...prev, [newId]: '0' }));
    setInitialMsiDrafts((prev) => [
      ...prev,
      {
        id: newId,
        description: '',
        merchant: '',
        purchaseDate: today,
        amountMXN: 0,
        amountMode: 'total',
        paymentModality: 'msi',
        totalMonths: 12,
        remainingMonths: 12,
        useManualProgress: false,
        annualInterestRate: 24,
        feeType: 'pct',
        feeValue: 6,
        feeIncludeIVA: true,
        feeIvaPct: 16,
        payUntilEnabled: false,
        payUntilDate: addMonthsISO(today, 3),
        discountType: 'mxn',
        discountValue: 0,
        includeInCardBalance: historicalIncludeInBalance,
      },
    ]);
  };

  const updateInitialMsiRow = (id: string, patch: Partial<InitialMsiDraft>) => {
    setInitialMsiDrafts((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (next.remainingMonths > next.totalMonths) {
          next.remainingMonths = next.totalMonths;
        }
        if (
          next.useManualProgress &&
          next.paidCountOverride !== undefined &&
          next.paidCountOverride > next.totalMonths
        ) {
          next.paidCountOverride = next.totalMonths;
        }
        return next;
      })
    );
  };

  const removeInitialMsiRow = (id: string) => {
    setInitialMsiDrafts((prev) => prev.filter((r) => r.id !== id));
    setTermInputs((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPaidInputs((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleUnitsOrPriceChange = (nextUnits: string, nextPrice: string) => {
    setUnits(nextUnits);
    setUnitPrice(nextPrice);
    const u = Number(nextUnits);
    const p = Number(nextPrice);
    if (Number.isFinite(u) && u > 0 && Number.isFinite(p) && p > 0) {
      setCurrentMarketValueMXN(String(round2(u * p * fxNumeric)));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre de la cuenta es obligatorio.');
      return;
    }
    const fx = currency === 'MXN' ? 1 : Math.max(0.0001, Number(initialExchangeRate) || 1);

    if (type === 'credit') {
      const limit = Number(creditLimit);
      const cut = Math.min(31, Math.max(1, Math.round(Number(cutoffDay) || 15)));
      const due = Math.min(31, Math.max(1, Math.round(Number(paymentDueDay) || 5)));
      if (!Number.isFinite(limit) || limit <= 0) {
        setError('El límite de crédito debe ser mayor a cero.');
        return;
      }

      const validMsiDrafts = initialMsiDrafts
        .filter((d) => d.description.trim() && (Number(d.amountMXN) || 0) > 0)
        .map((d) => {
          const rawTerm = termInputs[d.id];
          const parsedTerm = rawTerm !== undefined && rawTerm.trim() !== '' ? Number(rawTerm) : d.totalMonths;
          const clampedMonths = Math.max(1, Math.min(72, Math.round(parsedTerm || d.totalMonths || 6)));
          const rawPaid = paidInputs[d.id];
          const clampedPaid = d.useManualProgress
            ? Math.max(
                0,
                Math.min(
                  clampedMonths,
                  Math.round(
                    rawPaid !== undefined && rawPaid.trim() !== ''
                      ? Number(rawPaid) || 0
                      : d.paidCountOverride ?? 0
                  )
                )
              )
            : undefined;
          return {
            ...d,
            totalMonths: clampedMonths,
            paidCountOverride: clampedPaid,
            includeInCardBalance: d.includeInCardBalance ?? historicalIncludeInBalance,
          };
        });

      const annualFeePayload =
        annualFeeEnabled && annualFeeBreakdown.baseFeeMXN > 0
          ? {
              enabled: true,
              amountWithoutIVAMXN: annualFeeBreakdown.baseFeeMXN,
              includeIVA: annualFeeIncludeIVA,
              ivaPct: annualFeeBreakdown.ivaPct,
              ivaMXN: annualFeeBreakdown.ivaMXN,
              totalWithIVAMXN: annualFeeBreakdown.totalFeeMXN,
              chargeMonth: Math.min(12, Math.max(1, Math.round(Number(annualFeeMonth) || 1))),
              chargeDay:
                annualFeeDay.trim() !== ''
                  ? Math.min(31, Math.max(1, Math.round(Number(annualFeeDay) || cut)))
                  : undefined,
              settledYears:
                Object.keys(annualFeeSettledYears).length > 0 ? annualFeeSettledYears : undefined,
              deferSubtotalEnabled: annualFeeDeferEnabled || undefined,
              deferSubtotalMonths: annualFeeDeferEnabled ? parsedAnnualFeeDeferMonths : undefined,
            }
          : undefined;

      const payload: Omit<CreditAccount, 'id' | 'createdAt'> = {
        type: 'credit',
        ownerId: ownerId || activeProfile.id,
        name: name.trim(),
        bank: bank.trim() || 'Banco',
        creditLimit: round2(limit),
        initialDebt: editingAccount
          ? (editingAccount as CreditAccount).initialDebt
          : Math.max(0, round2(Number(initialDebt) || 0)),
        currency,
        initialExchangeRate: fx,
        cutoffDay: cut,
        paymentDueDay: due,
        ordinaryAnnualRate: Math.max(0, Number(ordinaryAnnualRate) || 0),
        cat: Math.max(0, Number(cat) || 0),
        minPaymentPct: Math.max(1, Math.min(100, Number(minPaymentPct) || 5)),
        rewardsProgram: rewardsEnabled
          ? {
              enabled: true,
              benefitType: rewardBenefitType,
              ratePct: Math.max(0, round2(Number(rewardRatePct) || 0)),
              monthlyCapMXN:
                Number(rewardMonthlyCapMXN) > 0
                  ? round2(Number(rewardMonthlyCapMXN))
                  : undefined,
              automationRule: rewardAutomationRule,
            }
          : undefined,
        annualFee: annualFeePayload,
        status,
        notes: notes.trim(),
      };

      if (editingAccount) {
        updateAccount(
          { ...payload, id: editingAccount.id, createdAt: editingAccount.createdAt },
          validMsiDrafts,
          managedSyncIds ?? undefined
        );
      } else {
        addAccount(payload, validMsiDrafts);
      }
      onClose();
      return;
    }

    if (type === 'loan') {
      const limit = Math.max(0, Number(creditLimit) || 0);
      const due = Math.min(
        loanFrequency === 'weekly' ? 7 : 31,
        Math.max(1, Math.round(Number(paymentDueDay) || 15))
      );
      if (limit <= 0 && (Number(initialDebt) || 0) <= 0) {
        setError('Indica el límite/monto autorizado o el saldo actual del crédito.');
        return;
      }

      const payload: Omit<LoanAccount, 'id' | 'createdAt'> = {
        type: 'loan',
        ownerId: ownerId || activeProfile.id,
        name: name.trim(),
        institution: institution.trim() || 'Institución financiera',
        creditLimit: round2(limit > 0 ? limit : Math.max(0, Number(initialDebt) || 0)),
        initialDebt: editingAccount
          ? (editingAccount as LoanAccount).initialDebt
          : Math.max(0, round2(Number(initialDebt) || 0)),
        currency,
        initialExchangeRate: fx,
        ordinaryAnnualRate: Math.max(0, Number(ordinaryAnnualRate) || 0),
        paymentFrequency: loanFrequency,
        paymentDueDay: due,
        status,
        notes: notes.trim(),
      };

      if (editingAccount) {
        updateAccount({ ...payload, id: editingAccount.id, createdAt: editingAccount.createdAt });
      } else {
        addAccount(payload);
      }
      onClose();
      return;
    }

    if (type === 'debit') {
      const payload: Omit<DebitAccount, 'id' | 'createdAt'> = {
        type: 'debit',
        ownerId: ownerId || activeProfile.id,
        name: name.trim(),
        bank: bank.trim() || 'Banco',
        initialBalance: editingAccount
          ? (editingAccount as DebitAccount).initialBalance
          : round2(Number(initialBalance) || 0),
        currency,
        initialExchangeRate: fx,
        openingDate: openingDate || getTodayISO(),
        status,
        notes: notes.trim(),
      };

      if (editingAccount) {
        updateAccount({ ...payload, id: editingAccount.id, createdAt: editingAccount.createdAt });
      } else {
        addAccount(payload);
      }
      onClose();
      return;
    }

    // Investment (Tasa Fija o Renta Variable)
    const isVariable = yieldType === 'variable';
    const parsedUnits = Number(units) > 0 ? Number(units) : undefined;
    const parsedUnitPrice = Number(unitPrice) > 0 ? round2(Number(unitPrice)) : undefined;
    const capNumeric = editingAccount
      ? (editingAccount as InvestmentAccount).initialCapital
      : Math.max(0, round2(Number(initialCapital) || 0));
    const computedMarketMXN = isVariable
      ? parsedUnits && parsedUnitPrice
        ? round2(parsedUnits * parsedUnitPrice * fx)
        : currentMarketValueMXN.trim() !== ''
          ? Math.max(0, round2(Number(currentMarketValueMXN) || 0))
          : round2(capNumeric * fx)
      : undefined;

    const payload: Omit<InvestmentAccount, 'id' | 'createdAt'> = {
      type: 'investment',
      yieldType,
      ownerId: ownerId || activeProfile.id,
      name: name.trim(),
      institution: institution.trim() || 'Institución',
      instrument: instrument.trim() || (isVariable ? 'Renta variable' : 'Instrumento tasa fija'),
      initialCapital: capNumeric,
      currency,
      initialExchangeRate: fx,
      annualRate: isVariable ? 0 : Math.max(0, Number(annualRate) || 0),
      compoundingFrequency: isVariable ? 'annual' : compoundingFrequency,
      openingDate: openingDate || getTodayISO(),
      maturityDate: isVariable ? undefined : maturityDate || undefined,
      termDays: isVariable ? undefined : Number(termDays) > 0 ? Math.round(Number(termDays)) : undefined,
      taxWithholdingPct: Math.max(0, Number(taxWithholdingPct) || 0),
      taxBase,
      reinvest: isVariable ? false : reinvest,
      realizedReturnsMXN: round2(Number(realizedReturnsMXN) || 0),
      currentMarketValueMXN: computedMarketMXN,
      units: isVariable ? parsedUnits : undefined,
      unitPrice: isVariable ? parsedUnitPrice : undefined,
      lastValuationDate: isVariable ? getTodayISO() : undefined,
      status,
      notes: notes.trim(),
    };

    if (editingAccount) {
      updateAccount({ ...payload, id: editingAccount.id, createdAt: editingAccount.createdAt });
    } else {
      addAccount(payload);
    }
    onClose();
  };

  return (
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
              {editingAccount ? `Editar cuenta: ${editingAccount.name}` : 'Nueva cuenta, tarjeta o crédito'}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Configura cuentas de débito, tarjetas de crédito, créditos revolventes o inversiones
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Type Selector (locked when editing) */}
          {!editingAccount && (
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Tipo de cuenta
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-1 border border-zinc-200 dark:border-zinc-800">
                {(
                  [
                    { id: 'debit', label: 'Débito / Efectivo' },
                    { id: 'credit', label: 'Tarjeta de crédito' },
                    { id: 'loan', label: 'Crédito / Préstamo' },
                    { id: 'investment', label: 'Inversión' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setType(tab.id)}
                    className={`rounded-md px-2.5 py-2 text-xs font-medium transition-colors text-center ${
                      type === tab.id
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Read-only Calculated Balance Banner on Edit */}
          {editingAccount && calculatedBalance !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 text-zinc-400 shrink-0" />
                <div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {editingAccount.type === 'credit' || editingAccount.type === 'loan'
                      ? 'Saldo / deuda actual calculada (solo lectura)'
                      : 'Saldo actual calculado (solo lectura)'}
                  </div>
                  <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(calculatedBalance)}
                  </div>
                </div>
              </div>
              {onOpenAdjustment && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdjustment(editingAccount);
                  }}
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Registrar ajuste auditado
                </button>
              )}
            </div>
          )}

          {/* Common Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Nombre
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  type === 'credit'
                    ? 'Ej. Banamex Oro'
                    : type === 'loan'
                      ? 'Ej. DiDi Préstamos, Mercado Crédito, Kueski'
                      : type === 'debit'
                        ? 'Ej. Nómina BBVA'
                        : 'Ej. CETES 28 Días o Portafolio S&P 500'
                }
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {type === 'investment' || type === 'loan' ? (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Institución
                </label>
                <input
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder={
                    type === 'loan'
                      ? 'Ej. DiDi, Mercado Pago, Kueski, BBVA, YoTePresto'
                      : 'Ej. CETESDirecto, GBM+, Nu, Actinver, Bitso'
                  }
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Banco / Emisor
                </label>
                <input
                  type="text"
                  value={bank}
                  onChange={(e) => setBank(e.target.value)}
                  placeholder="Ej. BBVA, Citibanamex, Santander, Nu, AMEX"
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Titular / Integrante
              </label>
              <select
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                {financeVisibleProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === activeProfile.id ? `${p.nombre} (Tú)` : p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {currency !== 'MXN' && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Tipo de cambio base (MXN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={initialExchangeRate}
                  onChange={(e) => setInitialExchangeRate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Estado
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AccountStatus)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="active">Activa</option>
                {(type === 'credit' || type === 'loan') && (
                  <option value="frozen">Bloqueada / Congelada</option>
                )}
                {type === 'investment' && <option value="matured">Vencida</option>}
                <option value="closed">Cerrada / Liquidada</option>
              </select>
            </div>
          </div>

          {/* Credit Card Specific Fields + Pre-existing Initial MSI Breakdown */}
          {type === 'credit' && (
            <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Límite de crédito ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {!editingAccount && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Deuda inicial ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={initialDebt}
                      onChange={(e) => setInitialDebt(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    % Pago mínimo
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={minPaymentPct}
                    onChange={(e) => setMinPaymentPct(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Movimientos / promociones ya existentes en esta tarjeta (opcional) */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="h-4 w-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {editingAccount
                          ? `Deudas, movimientos y promociones vinculadas (${initialMsiDrafts.length})`
                          : 'Movimientos / promociones ya existentes en esta tarjeta (opcional)'}
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {editingAccount
                          ? 'Edita cualquier campo (concepto, fecha, monto, modalidad, plazo, cuotas pagadas, "Pagar hasta…" o beneficios) o elimina registros; al guardar se recalcula tu saldo y proyecciones al instante.'
                          : 'Registra compras previas a MSI, con intereses, con comisión + IVA o “Pagar hasta…”. KUX calcula automáticamente cuántas cuotas ya pasaron y tu saldo remanente real.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addInitialMsiRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar movimiento/promo
                  </button>
                </div>

                {initialMsiDrafts.length > 0 && (
                  <>
                    {/* Balance integration rule */}
                    {!editingAccount && (
                      <label className="flex items-start gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={historicalIncludeInBalance}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setHistoricalIncludeInBalance(checked);
                            setInitialMsiDrafts((prev) =>
                              prev.map((r) => ({ ...r, includeInCardBalance: checked }))
                            );
                          }}
                          className="mt-0.5 h-3.5 w-3.5 accent-emerald-600"
                        />
                        <span>
                          <strong>Sumar el saldo remanente real a la deuda de la tarjeta</strong>{' '}
                          (desmárcalo solo si ese saldo pendiente ya está incluido dentro de tu
                          "Deuda inicial" declarada arriba, para evitar duplicarlo).
                        </span>
                      </label>
                    )}

                    <div className="space-y-3">
                      {historicalPreviews.map(({ row, preview }, idx) => {
                        const modality = row.paymentModality ?? 'msi';
                        const showBenefits = Boolean(expandedBenefitRowIds[row.id]);
                        return (
                          <div
                            key={row.id}
                            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5 space-y-3"
                          >
                            {/* Header Row: Concept + Merchant + Delete */}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                #{idx + 1}
                              </span>
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, { description: e.target.value })
                                }
                                placeholder="Concepto (ej. Laptop MacBook, Seguro auto, Viaje)"
                                className="flex-1 min-w-[160px] rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={row.merchant ?? ''}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, { merchant: e.target.value })
                                }
                                placeholder="Comercio (opcional)"
                                className="w-36 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => removeInitialMsiRow(row.id)}
                                aria-label="Quitar movimiento previo"
                                className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {/* Core Row: Purchase Date, Original Amount, Modality, Months */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              <div>
                                <label className="block text-[11px] text-zinc-500 mb-1">
                                  Fecha original compra
                                </label>
                                <input
                                  type="date"
                                  value={row.purchaseDate || getTodayISO()}
                                  onChange={(e) =>
                                    updateInitialMsiRow(row.id, { purchaseDate: e.target.value })
                                  }
                                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-zinc-500 mb-1">
                                  Monto total original ($)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={row.amountMXN || ''}
                                  onChange={(e) =>
                                    updateInitialMsiRow(row.id, {
                                      amountMXN: Math.max(0, Number(e.target.value) || 0),
                                      amountMode: 'total',
                                    })
                                  }
                                  placeholder="0.00"
                                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-zinc-500 mb-1">
                                  Modalidad
                                </label>
                                <select
                                  value={modality}
                                  onChange={(e) =>
                                    updateInitialMsiRow(row.id, {
                                      paymentModality: e.target.value as PaymentModality,
                                    })
                                  }
                                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                                >
                                  <option value="msi">MSI (0%)</option>
                                  <option value="deferred_interest">Con intereses</option>
                                  <option value="deferred_fee">Con comisión + IVA</option>
                                  <option value="one_time">1 exhibición</option>
                                </select>
                              </div>
                              {modality !== 'one_time' ? (
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Plazo (meses)
                                  </label>
                                  <input
                                    ref={(el) => {
                                      termInputRefs.current[row.id] = el;
                                    }}
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    value={termInputs[row.id] ?? String(row.totalMonths)}
                                    onChange={(e) => {
                                      const cleaned = e.target.value.replace(/\D/g, '').slice(0, 2);
                                      setTermInputs((prev) => ({ ...prev, [row.id]: cleaned }));
                                      if (cleaned !== '') {
                                        const parsed = Number(cleaned);
                                        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 72) {
                                          updateInitialMsiRow(row.id, { totalMonths: parsed });
                                        }
                                      }
                                    }}
                                    onBlur={() => {
                                      const raw = termInputs[row.id] ?? String(row.totalMonths);
                                      const parsed = Number(raw);
                                      const clamped =
                                        raw.trim() !== '' && Number.isFinite(parsed)
                                          ? Math.max(1, Math.min(72, Math.round(parsed)))
                                          : Math.max(1, Math.min(72, Math.round(row.totalMonths || 6)));
                                      setTermInputs((prev) => ({
                                        ...prev,
                                        [row.id]: String(clamped),
                                      }));
                                      updateInitialMsiRow(row.id, { totalMonths: clamped });
                                    }}
                                    placeholder="Ej. 13"
                                    className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                                  />
                                </div>
                              ) : (
                                <div className="flex items-end pb-1 text-[11px] text-zinc-500">
                                  Cargo en 1 exhibición
                                </div>
                              )}
                            </div>

                            {/* Quick Term Chips + Custom "Otro" + Editable Paid Installments */}
                            {modality !== 'one_time' && (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] text-zinc-500">Plazos rápidos:</span>
                                  {[3, 6, 9, 12, 18, 24].map((m) => {
                                    const currentRaw = termInputs[row.id] ?? String(row.totalMonths);
                                    const isActive = currentRaw.trim() !== '' && row.totalMonths === m;
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => {
                                          setTermInputs((prev) => ({ ...prev, [row.id]: String(m) }));
                                          updateInitialMsiRow(row.id, { totalMonths: m });
                                        }}
                                        className={`rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                                          isActive
                                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                            : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                                        }`}
                                      >
                                        {m}m
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTermInputs((prev) => ({ ...prev, [row.id]: '' }));
                                      requestAnimationFrame(() =>
                                        termInputRefs.current[row.id]?.focus()
                                      );
                                    }}
                                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                                      (termInputs[row.id] ?? String(row.totalMonths)).trim() === '' ||
                                      ![3, 6, 9, 12, 18, 24].includes(row.totalMonths)
                                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                                    }`}
                                  >
                                    Otro
                                  </button>
                                </div>

                                <div className="flex items-center gap-1.5 text-[11px]">
                                  <span className="text-zinc-500">Cuotas pagadas:</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    value={
                                      row.useManualProgress
                                        ? (paidInputs[row.id] ?? String(row.paidCountOverride ?? preview.paidCount))
                                        : String(preview.paidCount)
                                    }
                                    onChange={(e) => {
                                      const cleaned = e.target.value.replace(/\D/g, '').slice(0, 2);
                                      setPaidInputs((prev) => ({ ...prev, [row.id]: cleaned }));
                                      if (cleaned !== '') {
                                        const parsed = Math.max(
                                          0,
                                          Math.min(row.totalMonths, Number(cleaned) || 0)
                                        );
                                        updateInitialMsiRow(row.id, {
                                          useManualProgress: true,
                                          paidCountOverride: parsed,
                                        });
                                      } else {
                                        updateInitialMsiRow(row.id, {
                                          useManualProgress: true,
                                          paidCountOverride: 0,
                                        });
                                      }
                                    }}
                                    onBlur={() => {
                                      if (!row.useManualProgress) return;
                                      const parsed = Math.max(
                                        0,
                                        Math.min(
                                          row.totalMonths,
                                          Math.round(Number(paidInputs[row.id] ?? row.paidCountOverride ?? 0) || 0)
                                        )
                                      );
                                      setPaidInputs((prev) => ({ ...prev, [row.id]: String(parsed) }));
                                      updateInitialMsiRow(row.id, {
                                        useManualProgress: true,
                                        paidCountOverride: parsed,
                                      });
                                    }}
                                    className="w-12 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-1.5 py-0.5 text-center font-mono text-[11px] tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                                  />
                                  <span className="font-mono text-zinc-500">/{row.totalMonths}</span>
                                  {row.useManualProgress && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateInitialMsiRow(row.id, {
                                          useManualProgress: false,
                                          paidCountOverride: undefined,
                                        })
                                      }
                                      className="rounded border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                                      title="Recalcular cuotas pagadas automáticamente según fecha de compra y día de corte"
                                    >
                                      Auto
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Interest / Commission + IVA parameters */}
                            {(modality === 'deferred_interest' || modality === 'deferred_fee') && (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-xs">
                                {modality === 'deferred_interest' && (
                                  <div>
                                    <label className="block text-[11px] text-zinc-500 mb-1">
                                      Tasa anual (%)
                                    </label>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min="0"
                                      value={row.annualInterestRate ?? 24}
                                      onChange={(e) =>
                                        updateInitialMsiRow(row.id, {
                                          annualInterestRate: Math.max(
                                            0,
                                            Number(e.target.value) || 0
                                          ),
                                        })
                                      }
                                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                                    />
                                  </div>
                                )}
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Comisión sin IVA
                                  </label>
                                  <div className="flex items-center gap-1">
                                    <select
                                      value={row.feeType ?? 'pct'}
                                      onChange={(e) =>
                                        updateInitialMsiRow(row.id, {
                                          feeType: e.target.value as 'pct' | 'fixed',
                                        })
                                      }
                                      className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-1.5 py-1 text-xs"
                                    >
                                      <option value="pct">%</option>
                                      <option value="fixed">$</option>
                                    </select>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min="0"
                                      value={row.feeValue ?? 0}
                                      onChange={(e) =>
                                        updateInitialMsiRow(row.id, {
                                          feeValue: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                                    />
                                  </div>
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    IVA comisión (%)
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    <label className="flex items-center gap-1 text-[11px] cursor-pointer shrink-0">
                                      <input
                                        type="checkbox"
                                        checked={row.feeIncludeIVA !== false}
                                        onChange={(e) =>
                                          updateInitialMsiRow(row.id, {
                                            feeIncludeIVA: e.target.checked,
                                          })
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
                                      disabled={row.feeIncludeIVA === false}
                                      value={row.feeIvaPct ?? 16}
                                      onChange={(e) =>
                                        updateInitialMsiRow(row.id, {
                                          feeIvaPct: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums disabled:opacity-50"
                                    />
                                  </div>
                                </div>
                                {preview.feeBreakdown.baseFeeMXN > 0 && (
                                  <div className="sm:col-span-3 flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums pt-1 border-t border-amber-500/20">
                                    <span className="text-zinc-500">
                                      Comisión s/IVA:{' '}
                                      <strong className="text-zinc-900 dark:text-zinc-100">
                                        {formatMXN(preview.feeBreakdown.baseFeeMXN)}
                                      </strong>
                                    </span>
                                    <span className="text-amber-600 dark:text-amber-400">
                                      + IVA ({preview.feeBreakdown.ivaPct}%):{' '}
                                      <strong>{formatMXN(preview.feeBreakdown.ivaMXN)}</strong>
                                    </span>
                                    <span className="text-amber-700 dark:text-amber-300">
                                      = Total c/IVA:{' '}
                                      <strong>{formatMXN(preview.feeBreakdown.totalFeeMXN)}</strong>
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Combinable "Pagar hasta..." + Optional Benefits Toggle */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(row.payUntilEnabled)}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, {
                                        payUntilEnabled: e.target.checked,
                                        payUntilDate:
                                          row.payUntilDate ||
                                          addMonthsISO(row.purchaseDate || getTodayISO(), 3),
                                      })
                                    }
                                    className="h-3.5 w-3.5 accent-emerald-600"
                                  />
                                  <CalendarClock className="h-3.5 w-3.5 text-emerald-500" />
                                  <span>Pagar hasta…</span>
                                </label>
                                {row.payUntilEnabled && (
                                  <input
                                    type="date"
                                    value={row.payUntilDate || ''}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, { payUntilDate: e.target.value })
                                    }
                                    className="rounded-md border border-emerald-500/40 bg-emerald-500/5 px-2 py-1 font-mono text-[11px] tabular-nums text-zinc-900 dark:text-zinc-100"
                                  />
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedBenefitRowIds((prev) => ({
                                    ...prev,
                                    [row.id]: !prev[row.id],
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                <Gift className="h-3 w-3" />
                                {showBenefits ? 'Ocultar beneficios' : 'Beneficios acumulables'}
                              </button>
                            </div>

                            {showBenefits && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-2.5 text-xs">
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Bonificación (%)
                                  </label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    value={row.bankBonusPct ?? ''}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, {
                                        bankBonusPct: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    placeholder="0"
                                    className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1 font-mono text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Cashback (%)
                                  </label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    value={row.cashbackPct ?? ''}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, {
                                        cashbackPct: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    placeholder="0"
                                    className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1 font-mono text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Descuento ($)
                                  </label>
                                  <input
                                    type="number"
                                    step="1"
                                    min="0"
                                    value={row.discountValue ?? ''}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, {
                                        discountType: 'mxn',
                                        discountValue: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    placeholder="0"
                                    className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1 font-mono text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-zinc-500 mb-1">
                                    Puntos ganados
                                  </label>
                                  <input
                                    type="number"
                                    step="1"
                                    min="0"
                                    value={row.pointsEarned ?? ''}
                                    onChange={(e) =>
                                      updateInitialMsiRow(row.id, {
                                        pointsEarned: Math.max(
                                          0,
                                          Math.round(Number(e.target.value) || 0)
                                        ),
                                      })
                                    }
                                    placeholder="0"
                                    className="w-full rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-1 font-mono text-xs tabular-nums"
                                  />
                                </div>
                              </div>
                            )}

                            {/* Live Auto-Calculation Readout for this row */}
                            {preview.valid && (
                              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                <div>
                                  <span className="text-zinc-500 block">Avance automático</span>
                                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                                    {preview.paidCount} pagada(s) · {preview.pendingCount}{' '}
                                    restante(s)
                                  </span>
                                </div>
                                <div>
                                  <span className="text-zinc-500 block">Mensualidad</span>
                                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                                    {formatMXN(preview.monthlyPaymentMXN)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-zinc-500 block">Saldo remanente real</span>
                                  <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                                    {formatMXN(preview.remainingBalanceMXN)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-zinc-500 block">Vigencia cuotas</span>
                                  <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                    {formatDateES(preview.firstChargeDate)} →{' '}
                                    {formatDateES(preview.lastChargeDate)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Combined Summary Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                      <div>
                        <span className="text-zinc-500 block">Movimientos / promos</span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {historicalPreviews.filter((x) => x.preview.valid).length}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">Mensualidad acumulada</span>
                        <span className="font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatMXN(draftedMonthlyTotalMXN)}/mes
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">Saldo remanente total</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatMXN(draftedRemainingTotalMXN)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">
                          {editingAccount || historicalIncludeInBalance
                            ? 'Deuda estimada tarjeta'
                            : 'Saldo revolvente'}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                          {editingAccount || historicalIncludeInBalance
                            ? formatMXN(estimatedPostSaveCardDebtMXN)
                            : formatMXN(resultingRevolvingInitialMXN)}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Día de corte (1–31)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={cutoffDay}
                    onChange={(e) => setCutoffDay(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Día límite pago
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={paymentDueDay}
                    onChange={(e) => setPaymentDueDay(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Tasa ordinaria (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={ordinaryAnnualRate}
                    onChange={(e) => setOrdinaryAnnualRate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    CAT promedio (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={cat}
                    onChange={(e) => setCat(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Programa de Recompensas (Cashback / Puntos / Bonificación fija) */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setRewardsSectionOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Gift className="h-4 w-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Programa de Recompensas (Cashback / Puntos)
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {rewardsEnabled
                          ? `Activo · ${rewardRatePct || '0'}% ${
                              rewardBenefitType === 'cashback'
                                ? 'Cashback'
                                : rewardBenefitType === 'points'
                                  ? 'Puntos'
                                  : 'Bonificación fija'
                            }${
                              Number(rewardMonthlyCapMXN) > 0
                                ? ` · Tope ${formatMXN(Number(rewardMonthlyCapMXN))}/mes`
                                : ''
                            }`
                          : 'Opcional · Prellena cashback, puntos o bonificaciones al registrar compras'}
                      </p>
                    </div>
                  </div>
                  {rewardsSectionOpen ? (
                    <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                  )}
                </button>

                {rewardsSectionOpen && (
                  <div className="border-t border-zinc-200 dark:border-zinc-800 px-4 py-3.5 space-y-3.5">
                    {/* Primary Switch */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Esta tarjeta genera cashback o puntos
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          Actívalo para configurar el porcentaje base y su aplicación automática en gastos.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rewardsEnabled}
                        aria-label="Esta tarjeta genera cashback o puntos"
                        onClick={() => setRewardsEnabled((prev) => !prev)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                          rewardsEnabled ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                            rewardsEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {rewardsEnabled && (
                      <div className="space-y-3 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Tipo de beneficio
                            </label>
                            <select
                              value={rewardBenefitType}
                              onChange={(e) =>
                                setRewardBenefitType(e.target.value as CardRewardBenefitType)
                              }
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            >
                              <option value="cashback">Cashback (%)</option>
                              <option value="points">Puntos (%)</option>
                              <option value="bank_bonus">Bonificación fija (%)</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Porcentaje base (%)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max="100"
                              value={rewardRatePct}
                              onChange={(e) => setRewardRatePct(e.target.value)}
                              placeholder="Ej. 2"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Tope máximo mensual ($ MXN)
                            </label>
                            <input
                              type="number"
                              step="1"
                              min="0"
                              value={rewardMonthlyCapMXN}
                              onChange={(e) => setRewardMonthlyCapMXN(e.target.value)}
                              placeholder="Opcional (sin tope)"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Regla de automatización
                          </label>
                          <select
                            value={rewardAutomationRule}
                            onChange={(e) =>
                              setRewardAutomationRule(e.target.value as CardRewardAutomationRule)
                            }
                            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          >
                            <option value="one_time_only">
                              Automatizar solo en compras al contado (1 exhibición)
                            </option>
                            <option value="all_purchases">
                              Automatizar en todas las compras (incluyendo MSI y diferidas)
                            </option>
                            <option value="manual">
                              No automatizar (aplicar manualmente)
                            </option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Anualidad de la tarjeta (con cálculo automático de IVA 16%) */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setAnnualFeeSectionOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Receipt className="h-4 w-4 text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Anualidad de tarjeta (con IVA)
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {annualFeeEnabled && annualFeeBreakdown.baseFeeMXN > 0
                          ? activeAnnualFeePreview?.isExempt
                            ? `Exenta en este ciclo · ${formatMXN(annualFeeBreakdown.totalFeeMXN)} con IVA`
                            : `${formatMXN(annualFeeBreakdown.totalFeeMXN)} con IVA · ${
                                activeAnnualFeePreview?.cycleSummaryLabel ??
                                `Cobro en ${MONTHS_FULL_ES[Math.max(0, Math.min(11, Number(annualFeeMonth) - 1))]}`
                              }`
                          : 'Opcional · Registra el cobro anual con IVA (16%) para saldo, calendario y proyecciones'}
                      </p>
                    </div>
                  </div>
                  {annualFeeSectionOpen ? (
                    <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                  )}
                </button>

                {annualFeeSectionOpen && (
                  <div className="border-t border-zinc-200 dark:border-zinc-800 px-4 py-3.5 space-y-3.5">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          ¿Esta tarjeta cobra anualidad?
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          Ingresa el importe sin IVA; KUX calcula el IVA (16% editable) y lo integra
                          en el calendario y proyecciones anuales.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={annualFeeEnabled}
                        aria-label="¿Esta tarjeta cobra anualidad?"
                        onClick={() => setAnnualFeeEnabled((prev) => !prev)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                          annualFeeEnabled ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                            annualFeeEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {annualFeeEnabled && (
                      <div className="space-y-3 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80">
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Anualidad sin IVA ($)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={annualFeeAmount}
                              onChange={(e) => setAnnualFeeAmount(e.target.value)}
                              placeholder="Ej. 1500"
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Mes de cobro
                            </label>
                            <select
                              value={annualFeeMonth}
                              onChange={(e) => setAnnualFeeMonth(e.target.value)}
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            >
                              {MONTHS_FULL_ES.map((mName, idx) => (
                                <option key={mName} value={String(idx + 1)}>
                                  {mName}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Día de cobro (opc.)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={31}
                              value={annualFeeDay}
                              onChange={(e) => setAnnualFeeDay(e.target.value)}
                              placeholder={`Corte (${cutoffDay || 15})`}
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Aplica IVA (%)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <label className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-2 text-xs cursor-pointer shrink-0">
                                <input
                                  type="checkbox"
                                  checked={annualFeeIncludeIVA}
                                  onChange={(e) => setAnnualFeeIncludeIVA(e.target.checked)}
                                  className="h-3.5 w-3.5 accent-emerald-600"
                                />
                                <span>IVA</span>
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="50"
                                disabled={!annualFeeIncludeIVA}
                                value={annualFeeIvaPct}
                                onChange={(e) => setAnnualFeeIvaPct(e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2 py-2 font-mono text-xs tabular-nums disabled:opacity-50"
                              />
                            </div>
                          </div>
                        </div>

                        {annualFeeBreakdown.baseFeeMXN > 0 && (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 text-xs">
                              <div>
                                <span className="text-[11px] text-zinc-500 block">
                                  Anualidad sin IVA
                                </span>
                                <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                                  {formatMXN(annualFeeBreakdown.baseFeeMXN)}
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] text-zinc-500 block">
                                  IVA ({annualFeeBreakdown.ivaPct}%)
                                </span>
                                <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                                  +{formatMXN(annualFeeBreakdown.ivaMXN)}
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] text-zinc-500 block">Total con IVA</span>
                                <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300">
                                  {formatMXN(annualFeeBreakdown.totalFeeMXN)}
                                </span>
                              </div>
                            </div>

                            {/* Interruptor opcional: Simular diferimiento de subtotal (IVA en 1er corte) */}
                            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2.5 space-y-2.5">
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                                    Simular diferimiento de subtotal (IVA en 1er corte)
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                    {annualFeeDeferEnabled
                                      ? `El IVA (${annualFeeBreakdown.ivaPct}%) se exige íntegro en el 1er corte y el subtotal sin IVA se divide en ${parsedAnnualFeeDeferMonths} cuota(s) mensuales (ajuste de centavos en la última).`
                                      : 'Desactivado (regla bancaria estándar): el total con IVA entra completo en el corte correspondiente.'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={annualFeeDeferEnabled}
                                  aria-label="Simular diferimiento de subtotal (IVA en 1er corte)"
                                  onClick={() => setAnnualFeeDeferEnabled((prev) => !prev)}
                                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                                    annualFeeDeferEnabled
                                      ? 'bg-emerald-600'
                                      : 'bg-zinc-300 dark:bg-zinc-700'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                      annualFeeDeferEnabled ? 'translate-x-4' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                              </div>

                              {annualFeeDeferEnabled && (
                                <div className="space-y-2.5 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                                      Cuotas / meses del subtotal
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {[3, 6, 12].map((preset) => {
                                        const isActive = parsedAnnualFeeDeferMonths === preset;
                                        return (
                                          <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setAnnualFeeDeferMonths(String(preset))}
                                            className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                                              isActive
                                                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-600 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                                            }`}
                                          >
                                            {preset}m
                                          </button>
                                        );
                                      })}
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          min={1}
                                          max={36}
                                          step={1}
                                          aria-label="Número libre de cuotas para anualidad"
                                          value={annualFeeDeferMonths}
                                          onChange={(e) => setAnnualFeeDeferMonths(e.target.value)}
                                          className="w-16 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 text-center font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                                        />
                                        <span className="text-[11px] text-zinc-500">meses</span>
                                      </div>
                                    </div>
                                  </div>

                                  {activeAnnualFeePreview &&
                                    activeAnnualFeePreview.deferredSchedule.length > 0 && (() => {
                                      const sched = activeAnnualFeePreview.deferredSchedule;
                                      const first = sched[0];
                                      const last = sched[sched.length - 1];
                                      const hasPennyAdjust =
                                        sched.length > 1 &&
                                        last.subtotalPartMXN !== first.subtotalPartMXN;
                                      const schedTotal = round2(
                                        sched.reduce((sum, entry) => sum + entry.amountMXN, 0)
                                      );
                                      return (
                                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] space-y-1.5">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-zinc-600 dark:text-zinc-300">
                                              1er corte ({first.statementCutoffLabel} · Pago{' '}
                                              {first.paymentMonthLabel}):
                                            </span>
                                            <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                              {formatMXN(first.amountMXN)}
                                              {first.ivaPartMXN > 0 && (
                                                <span className="font-normal text-zinc-500 dark:text-zinc-400">
                                                  {' '}
                                                  ({formatMXN(first.subtotalPartMXN)} + IVA{' '}
                                                  {formatMXN(first.ivaPartMXN)})
                                                </span>
                                              )}
                                            </span>
                                          </div>
                                          {sched.length >= 3 && (
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="text-zinc-600 dark:text-zinc-300">
                                                Cuotas 2 a {sched.length - 1} (solo subtotal):
                                              </span>
                                              <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                                                {formatMXN(sched[1].amountMXN)}/mes
                                              </span>
                                            </div>
                                          )}
                                          {sched.length >= 2 && (
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="text-zinc-600 dark:text-zinc-300">
                                                Última cuota ({sched.length}/{sched.length} ·{' '}
                                                {last.statementCutoffLabel}):
                                              </span>
                                              <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                                                {formatMXN(last.amountMXN)}
                                                {hasPennyAdjust && (
                                                  <span className="font-sans text-[10px] text-zinc-500 dark:text-zinc-400">
                                                    {' '}
                                                    (ajuste centavos)
                                                  </span>
                                                )}
                                              </span>
                                            </div>
                                          )}
                                          <div className="flex items-center justify-between gap-2 border-t border-emerald-500/20 pt-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                                            <span>
                                              Total diferido en {sched.length}{' '}
                                              {sched.length === 1 ? 'corte' : 'cortes'}
                                            </span>
                                            <span className="font-mono font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                                              {formatMXN(schedTotal)}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })()}
                                </div>
                              )}
                            </div>

                            {activeAnnualFeePreview && (
                              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2.5 text-[11px]">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                    {activeAnnualFeePreview.isExempt ? (
                                      <span className="text-emerald-600 dark:text-emerald-400">
                                        Exenta en este ciclo ({activeAnnualFeePreview.billingYear})
                                      </span>
                                    ) : (
                                      <span className="text-amber-600 dark:text-amber-400">
                                        {activeAnnualFeePreview.cycleSummaryLabel}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-zinc-500 dark:text-zinc-400">
                                    {activeAnnualFeePreview.isExempt
                                      ? 'No se suma al saldo de la tarjeta ni al PNGI en este ciclo.'
                                      : activeAnnualFeePreview.isDeferredSubtotal
                                        ? activeAnnualFeePreview.affectsCurrentPNGI &&
                                          activeAnnualFeePreview.activeInstallment
                                          ? `Cuota ${activeAnnualFeePreview.activeInstallment.installmentNumber}/${activeAnnualFeePreview.activeInstallment.totalInstallments} (${formatMXN(activeAnnualFeePreview.currentStatementDueMXN)}) sumada al PNGI vigente · Saldo pendiente diferido: ${formatMXN(activeAnnualFeePreview.usedBalanceImpactMXN)}.`
                                          : activeAnnualFeePreview.affectsUsedBalance &&
                                              activeAnnualFeePreview.isPostCutoff
                                            ? `Cobro ${formatDateES(activeAnnualFeePreview.chargeDate)} (post-corte) · 1er corte (${formatMXN(activeAnnualFeePreview.deferredSchedule[0]?.amountMXN ?? activeAnnualFeePreview.totalMXN)} con IVA) entra al siguiente corte, sin afectar el PNGI ya cerrado.`
                                            : `Cobro programado el ${formatDateES(activeAnnualFeePreview.chargeDate)} · Diferido a ${activeAnnualFeePreview.deferSubtotalMonths} cuota(s) con IVA completo en el 1er corte.`
                                        : activeAnnualFeePreview.affectsUsedBalance &&
                                            activeAnnualFeePreview.isPostCutoff
                                          ? `Cobro ${formatDateES(activeAnnualFeePreview.chargeDate)} (post-corte) · Sumada al saldo total usado, sin afectar el PNGI del corte ya cerrado.`
                                          : activeAnnualFeePreview.affectsCurrentPNGI
                                            ? `Cobro ${formatDateES(activeAnnualFeePreview.chargeDate)} · Sumada al saldo total usado y al PNGI del corte vigente.`
                                            : `Cobro programado el ${formatDateES(activeAnnualFeePreview.chargeDate)} · Incluida en calendario y proyecciones anuales.`}
                                  </div>
                                </div>
                                <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer select-none">
                                  <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                                    Exenta
                                  </span>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={activeAnnualFeePreview.isExempt}
                                    aria-label="Marcar anualidad como exenta en este ciclo"
                                    onClick={() =>
                                      setAnnualFeeSettledYears((prev) => {
                                        const yearKey = String(activeAnnualFeePreview.billingYear);
                                        const next = { ...prev };
                                        if (activeAnnualFeePreview.isExempt) {
                                          delete next[yearKey];
                                        } else {
                                          next[yearKey] = 'exempt';
                                        }
                                        return next;
                                      })
                                    }
                                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                                      activeAnnualFeePreview.isExempt
                                        ? 'bg-emerald-600'
                                        : 'bg-zinc-300 dark:bg-zinc-700'
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                        activeAnnualFeePreview.isExempt
                                          ? 'translate-x-4'
                                          : 'translate-x-0'
                                      }`}
                                    />
                                  </button>
                                </label>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Revolving Loan / Personal Credit Specific Fields */}
          {type === 'loan' && (
            <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Límite o monto autorizado ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                {!editingAccount && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Saldo / deuda actual ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={initialDebt}
                      onChange={(e) => setInitialDebt(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Tasa ordinaria anual (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={ordinaryAnnualRate}
                    onChange={(e) => setOrdinaryAnnualRate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Frecuencia de pago
                  </label>
                  <select
                    value={loanFrequency}
                    onChange={(e) => setLoanFrequency(e.target.value as LoanPaymentFrequency)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {(Object.keys(LOAN_FREQ_LABELS) as LoanPaymentFrequency[]).map((f) => (
                      <option key={f} value={f}>
                        {LOAN_FREQ_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {loanFrequency === 'weekly'
                      ? 'Día de pago semanal (1=Lun … 7=Dom)'
                      : 'Día de pago (1–31)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={loanFrequency === 'weekly' ? 7 : 31}
                    value={paymentDueDay}
                    onChange={(e) => setPaymentDueDay(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Debit Specific Fields */}
          {type === 'debit' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              {!editingAccount && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Saldo inicial ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={initialBalance}
                    onChange={(e) => setInitialBalance(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Fecha de apertura
                </label>
                <input
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Investment Specific Fields (Tasa Fija vs Renta Variable) */}
          {type === 'investment' && (
            <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              {/* Primary Yield Type Selector */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                  Tipo de rendimiento
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setYieldType('fixed')}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                      yieldType === 'fixed'
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] hover:border-zinc-400'
                    }`}
                  >
                    <Percent className="h-4 w-4 mt-0.5 text-emerald-500 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Tasa Fija
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        CETES, Pagarés, SOFIPOs, Bonos con tasa y vencimiento
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setYieldType('variable')}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                      yieldType === 'variable'
                        ? 'border-sky-500 bg-sky-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] hover:border-zinc-400'
                    }`}
                  >
                    <TrendingUp className="h-4 w-4 mt-0.5 text-sky-500 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Renta Variable
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Acciones, ETFs, FIBRAs, Cripto valuados a mercado
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Instrumento financiero
                  </label>
                  <input
                    type="text"
                    value={instrument}
                    onChange={(e) => setInstrument(e.target.value)}
                    placeholder={
                      yieldType === 'variable'
                        ? 'Ej. ETF VOO, Acciones AAPL, FIBRA MTY, Bitcoin'
                        : 'Ej. CETES 28D, Pagaré 90D, Cajita Nu SOFIPO'
                    }
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                {!editingAccount ? (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      {yieldType === 'variable'
                        ? `Capital invertido / costo base (${currency})`
                        : `Capital inicial (${currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={initialCapital}
                      onChange={(e) => setInitialCapital(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      {yieldType === 'variable'
                        ? 'Dividendos recibidos acumulados (MXN)'
                        : 'Rendimientos cobrados adicionales (MXN)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={realizedReturnsMXN}
                      onChange={(e) => setRealizedReturnsMXN(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {yieldType === 'fixed' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Tasa anual esperada (%)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={annualRate}
                        onChange={(e) => setAnnualRate(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Capitalización
                      </label>
                      <select
                        value={compoundingFrequency}
                        onChange={(e) =>
                          setCompoundingFrequency(e.target.value as CompoundingFrequency)
                        }
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="daily">Diaria</option>
                        <option value="weekly">Semanal</option>
                        <option value="monthly">Mensual</option>
                        <option value="quarterly">Trimestral</option>
                        <option value="semiannual">Semestral</option>
                        <option value="annual">Anual</option>
                        <option value="maturity">Al vencimiento</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reinvest}
                          onChange={(e) => setReinvest(e.target.checked)}
                          className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
                        />
                        Reinversión automática
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Fecha de apertura
                      </label>
                      <input
                        type="date"
                        value={openingDate}
                        onChange={(e) => setOpeningDate(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Fecha de vencimiento (opcional)
                      </label>
                      <input
                        type="date"
                        value={maturityDate}
                        onChange={(e) => setMaturityDate(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Plazo (días, opcional)
                      </label>
                      <input
                        type="number"
                        min="1"
                        placeholder="Ej. 28, 90, 365"
                        value={termDays}
                        onChange={(e) => setTermDays(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Impuesto / Retención (%)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="100"
                        value={taxWithholdingPct}
                        onChange={(e) => setTaxWithholdingPct(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Base de retención
                      </label>
                      <select
                        value={taxBase}
                        onChange={(e) => setTaxBase(e.target.value as 'returns' | 'capital')}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="returns">Sobre rendimientos (ISR / div.)</option>
                        <option value="capital">Sobre capital anual (CETES MX)</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : (
                /* Renta Variable Fields */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Valor de mercado actual (MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={currentMarketValueMXN}
                        onChange={(e) => setCurrentMarketValueMXN(e.target.value)}
                        placeholder="Editable en cualquier momento"
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Títulos / unidades (opcional)
                      </label>
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={units}
                        onChange={(e) => handleUnitsOrPriceChange(e.target.value, unitPrice)}
                        placeholder="Ej. 12.5"
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Precio actual / unidad ({currency})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={unitPrice}
                        onChange={(e) => handleUnitsOrPriceChange(units, e.target.value)}
                        placeholder="Auto-calcula valor"
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Fecha de compra / apertura
                      </label>
                      <input
                        type="date"
                        value={openingDate}
                        onChange={(e) => setOpeningDate(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    {!editingAccount && (
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          Dividendos recibidos (MXN, opcional)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={realizedReturnsMXN}
                          onChange={(e) => setRealizedReturnsMXN(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {variablePreview && (
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-4 py-3 grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-zinc-500 block">Costo base</span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(variablePreview.costBaseMXN)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">Valor de mercado</span>
                        <span className="font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                          {formatMXN(variablePreview.marketMXN)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">Plusvalía / Minusvalía</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            variablePreview.gainMXN >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {variablePreview.gainMXN >= 0 ? '+' : ''}
                          {formatMXN(variablePreview.gainMXN)} ({variablePreview.gainPct >= 0 ? '+' : ''}
                          {formatPct(variablePreview.gainPct)})
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Notas (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Beneficios, anualidad o propósito de la cuenta"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>

          {/* Fixed Footer */}
          <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg kux-btn-primary px-4 py-2 text-sm font-medium whitespace-nowrap"
            >
              {editingAccount ? 'Guardar cambios' : 'Crear cuenta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
