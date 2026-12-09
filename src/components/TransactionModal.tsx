import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Calculator,
  ArrowRightLeft,
  Tag,
  AlertTriangle,
  CheckCircle2,
  Gift,
  CalendarClock,
  Banknote,
  PawPrint,
} from 'lucide-react';
import {
  Account,
  CardRewardBenefitType,
  CashWithdrawalFeeDetails,
  CreditAccount,
  CurrencyCode,
  DebitAccount,
  PaymentModality,
  PromotionKind,
  PromotionReconciliationStatus,
  Transaction,
  TransactionPromotion,
  TransactionStatus,
  TransactionType,
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  calculateDeferredFinancing,
  calculateFeeWithIVA,
  formatPayUntilLabel,
} from '../engine/installments';
import {
  PROMOTION_CATEGORY_LABELS,
  PromotionSuggestion,
  suggestPromotionsForPurchase,
} from '../engine/promotions';
import {
  addMonthsISO,
  CURRENCIES,
  formatDateES,
  formatMXN,
  getTodayISO,
  MONTHS_SHORT_ES,
  PAYMENT_METHODS,
  round2,
} from '../utils/format';

interface TransactionModalProps {
  open: boolean;
  editingTransaction: Transaction | null;
  defaultType?: TransactionType;
  defaultAccountId?: string;
  defaultCategoryId?: string;
  onClose: () => void;
}

const AUTO_CASH_ACCOUNT_SENTINEL = '__auto_cash__';
const UNLINKED_CASH_SENTINEL = '__cash_pocket__';

const TX_TYPE_OPTIONS: Array<{ id: TransactionType; label: string }> = [
  { id: 'expense', label: 'Gasto' },
  { id: 'income', label: 'Ingreso' },
  { id: 'cash_withdrawal', label: 'Disposición efectivo' },
  { id: 'card_payment', label: 'Pago de tarjeta' },
  { id: 'transfer', label: 'Transferencia' },
  { id: 'investment', label: 'Inversión' },
  { id: 'withdrawal', label: 'Retiro inv.' },
  { id: 'adjustment', label: 'Ajuste' },
];

const PAYMENT_MODALITIES: Array<{ id: PaymentModality; label: string; shortLabel: string }> = [
  { id: 'one_time', label: 'Pago en una exhibición', shortLabel: '1 exhibición' },
  { id: 'msi', label: 'Meses sin intereses (MSI)', shortLabel: 'MSI (0%)' },
  { id: 'deferred_interest', label: 'Diferido con intereses', shortLabel: 'Con intereses' },
  { id: 'deferred_fee', label: 'Diferido con comisión', shortLabel: 'Con comisión' },
];

const STANDARD_MSI_MONTHS = [3, 6, 9, 12, 18, 24];

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  editingTransaction,
  defaultType = 'expense',
  defaultAccountId,
  defaultCategoryId,
  onClose,
}) => {
  const {
    db,
    rawDb,
    activeProfile,
    financeVisibleProfiles,
    profileMap,
    viewScope,
    addAccount,
    addTransaction,
    updateTransaction,
    addCategory,
  } = useFinance();

  const [type, setType] = useState<TransactionType>(defaultType);
  const [ownerId, setOwnerId] = useState<string>(activeProfile.id);
  const [esTransferenciaInterna, setEsTransferenciaInterna] = useState(false);
  const [perfilOrigenId, setPerfilOrigenId] = useState<string>(activeProfile.id);
  const [perfilDestinoId, setPerfilDestinoId] = useState<string>(
    financeVisibleProfiles.find((p) => p.id !== activeProfile.id)?.id ?? activeProfile.id
  );
  const [description, setDescription] = useState('');
  const [amountOriginal, setAmountOriginal] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('MXN');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [date, setDate] = useState(getTodayISO());
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [status, setStatus] = useState<TransactionStatus>('confirmed');

  // Adjustment fields
  const [adjustmentDirection, setAdjustmentDirection] = useState<'increase' | 'decrease'>(
    'increase'
  );
  const [adjustmentReason, setAdjustmentReason] = useState('');

  // Cash withdrawal (Disposición de efectivo) optional fee + editable IVA when source is a credit card
  const [cwHasFee, setCwHasFee] = useState<boolean>(true);
  const [cwFeeType, setCwFeeType] = useState<'pct' | 'fixed'>('pct');
  const [cwFeeValue, setCwFeeValue] = useState<string>('5');
  const [cwIncludeIVA, setCwIncludeIVA] = useState<boolean>(true);
  const [cwIvaPct, setCwIvaPct] = useState<string>('16');

  // Smart Credit Card Promotion state (1 Modality + Combinable Accumulable Benefits)
  const [paymentModality, setPaymentModality] = useState<PaymentModality>('one_time');
  const [msiMonths, setMsiMonths] = useState<number>(6);
  const [termInput, setTermInput] = useState<string>('6');
  const termInputRef = useRef<HTMLInputElement | null>(null);
  const [annualInterestRate, setAnnualInterestRate] = useState<string>('24');
  const [openingFeePct, setOpeningFeePct] = useState<string>('0');
  const [openingFeeFixed, setOpeningFeeFixed] = useState<string>('0');
  const [openingFeeIncludeIVA, setOpeningFeeIncludeIVA] = useState<boolean>(true);
  const [feeType, setFeeType] = useState<'pct' | 'fixed'>('pct');
  const [feeValue, setFeeValue] = useState<string>('6');
  const [feeIncludeIVA, setFeeIncludeIVA] = useState<boolean>(true);
  const [feeIvaPct, setFeeIvaPct] = useState<string>('16');
  const [firstChargeDate, setFirstChargeDate] = useState<string>(addMonthsISO(getTodayISO(), 1));

  // Combinable "Pagar hasta [mes/fecha]" deferred promotion (Buen Fin / Hot Sale)
  const [payUntilEnabled, setPayUntilEnabled] = useState<boolean>(false);
  const [payUntilDate, setPayUntilDate] = useState<string>(addMonthsISO(getTodayISO(), 3));

  // Combinable benefit checkboxes
  const [enableBankBonus, setEnableBankBonus] = useState<boolean>(false);
  const [bankBonusPct, setBankBonusPct] = useState<string>('10');
  const [bankBonusCapMXN, setBankBonusCapMXN] = useState<string>('2500');

  const [enableCashback, setEnableCashback] = useState<boolean>(false);
  const [cashbackPct, setCashbackPct] = useState<string>('2');
  const [cashbackCapMXN, setCashbackCapMXN] = useState<string>('0');

  const [enableDiscount, setEnableDiscount] = useState<boolean>(false);
  const [discountType, setDiscountType] = useState<'mxn' | 'pct'>('mxn');
  const [discountInput, setDiscountInput] = useState<string>('0');

  const [enablePoints, setEnablePoints] = useState<boolean>(false);
  const [pointsEarned, setPointsEarned] = useState<string>('0');

  const [reconciliationStatus, setReconciliationStatus] =
    useState<PromotionReconciliationStatus>('pending');
  const [linkedBankPromoId, setLinkedBankPromoId] = useState<string | undefined>(undefined);
  const [promoLabel, setPromoLabel] = useState<string>('');

  // Auto-applied card rewards tracking (respects manual user uncheck/edits)
  const prevAutoAppliedRewardRef = useRef<CardRewardBenefitType | null>(null);
  const [autoAppliedRewardType, setAutoAppliedRewardType] = useState<CardRewardBenefitType | null>(null);
  const [pointsManuallyEdited, setPointsManuallyEdited] = useState(false);

  // Inline quick category creation
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatEssential, setNewCatEssential] = useState(false);

  const [error, setError] = useState('');

  const availableAccounts = useMemo(
    () => (esTransferenciaInterna || type === 'transfer' ? rawDb.accounts : db.accounts.length > 0 ? db.accounts : rawDb.accounts),
    [esTransferenciaInterna, type, rawDb.accounts, db.accounts]
  );

  const selectedAccount = useMemo(
    () => availableAccounts.find((a) => a.id === accountId),
    [availableAccounts, accountId]
  );

  const isCreditCardExpense = type === 'expense' && selectedAccount?.type === 'credit';
  const isCreditCashWithdrawal =
    type === 'cash_withdrawal' &&
    (selectedAccount?.type === 'credit' || selectedAccount?.type === 'loan');

  const parsedAmountOriginal = Number(amountOriginal) || 0;
  const parsedFx = currency === 'MXN' ? 1 : Math.max(0.0001, Number(exchangeRate) || 1);
  const computedMXN = round2(parsedAmountOriginal * parsedFx);

  const cashWithdrawalFeeSummary = useMemo<CashWithdrawalFeeDetails | null>(() => {
    if (!isCreditCashWithdrawal || computedMXN <= 0) return null;
    if (!cwHasFee) {
      return {
        feeType: cwFeeType,
        feeValue: 0,
        feeBaseMXN: 0,
        includeIVA: cwIncludeIVA,
        ivaPct: Math.max(0, Math.min(100, Number(cwIvaPct) || 0)),
        ivaMXN: 0,
        totalFeeMXN: 0,
        totalCardChargeMXN: computedMXN,
      };
    }
    const feeVal = Math.max(0, Number(cwFeeValue) || 0);
    const ivaPctVal = Math.max(0, Math.min(100, Number(cwIvaPct) || 0));
    const calc = calculateFeeWithIVA({
      principalMXN: computedMXN,
      feeType: cwFeeType,
      feeValue: feeVal,
      includeIVA: cwIncludeIVA,
      ivaPct: ivaPctVal,
    });
    return {
      feeType: cwFeeType,
      feeValue: feeVal,
      feeBaseMXN: calc.baseFeeMXN,
      includeIVA: cwIncludeIVA,
      ivaPct: ivaPctVal,
      ivaMXN: calc.ivaMXN,
      totalFeeMXN: calc.totalFeeMXN,
      totalCardChargeMXN: round2(computedMXN + calc.totalFeeMXN),
    };
  }, [isCreditCashWithdrawal, computedMXN, cwHasFee, cwFeeType, cwFeeValue, cwIncludeIVA, cwIvaPct]);

  const activeMonths = useMemo(() => {
    const parsed = Number(termInput);
    if (termInput.trim() !== '' && Number.isFinite(parsed) && parsed >= 1) {
      return Math.min(72, Math.round(parsed));
    }
    return Math.max(1, Math.min(72, Math.round(msiMonths || 6)));
  }, [termInput, msiMonths]);

  // Combinable instant discount calculation
  const computedDiscountMXN = useMemo(() => {
    if (!isCreditCardExpense || !enableDiscount) return 0;
    const raw = Math.max(0, Number(discountInput) || 0);
    if (discountType === 'pct') {
      return round2(Math.min(computedMXN, (computedMXN * raw) / 100));
    }
    return round2(Math.min(computedMXN, raw));
  }, [isCreditCardExpense, enableDiscount, discountInput, discountType, computedMXN]);

  // Principal net of instant discount
  const netPurchaseAfterDiscountMXN = useMemo(
    () => round2(Math.max(0, computedMXN - computedDiscountMXN)),
    [computedMXN, computedDiscountMXN]
  );

  // Combinable Bank Bonus (capped) & Cashback (optional cap)
  const computedBankBonusMXN = useMemo(() => {
    if (!isCreditCardExpense || !enableBankBonus) return 0;
    const pct = Math.max(0, Number(bankBonusPct) || 0);
    const cap = Math.max(0, Number(bankBonusCapMXN) || 0);
    const raw = round2((netPurchaseAfterDiscountMXN * pct) / 100);
    return cap > 0 ? round2(Math.min(raw, cap)) : raw;
  }, [isCreditCardExpense, enableBankBonus, bankBonusPct, bankBonusCapMXN, netPurchaseAfterDiscountMXN]);

  const computedCashbackMXN = useMemo(() => {
    if (!isCreditCardExpense || !enableCashback) return 0;
    const pct = Math.max(0, Number(cashbackPct) || 0);
    const cap = Math.max(0, Number(cashbackCapMXN) || 0);
    const raw = round2((netPurchaseAfterDiscountMXN * pct) / 100);
    return cap > 0 ? round2(Math.min(raw, cap)) : raw;
  }, [isCreditCardExpense, enableCashback, cashbackPct, cashbackCapMXN, netPurchaseAfterDiscountMXN]);

  const totalExpectedBonusesMXN = round2(computedBankBonusMXN + computedCashbackMXN);

  // Fee computation with configurable IVA (16% default) for deferred_interest & deferred_fee
  const parsedFeeIvaPct = Math.max(0, Number(feeIvaPct) || 0);

  const computedDeferredInterestFeeDetails = useMemo(() => {
    const pctVal = (netPurchaseAfterDiscountMXN * (Number(openingFeePct) || 0)) / 100;
    const fixVal = Number(openingFeeFixed) || 0;
    const baseFeeMXN = round2(Math.max(0, pctVal + fixVal));
    const ivaMXN = openingFeeIncludeIVA ? round2((baseFeeMXN * parsedFeeIvaPct) / 100) : 0;
    const totalFeeMXN = round2(baseFeeMXN + ivaMXN);
    return { baseFeeMXN, ivaMXN, totalFeeMXN, ivaPct: openingFeeIncludeIVA ? parsedFeeIvaPct : 0 };
  }, [
    netPurchaseAfterDiscountMXN,
    openingFeePct,
    openingFeeFixed,
    openingFeeIncludeIVA,
    parsedFeeIvaPct,
  ]);

  const computedDeferredFeeDetails = useMemo(() => {
    return calculateFeeWithIVA({
      principalMXN: netPurchaseAfterDiscountMXN,
      feeType,
      feeValue: Math.max(0, Number(feeValue) || 0),
      includeIVA: feeIncludeIVA,
      ivaPct: parsedFeeIvaPct,
    });
  }, [feeType, feeValue, feeIncludeIVA, parsedFeeIvaPct, netPurchaseAfterDiscountMXN]);

  const effectiveFirstChargeDate = useMemo(() => {
    if (payUntilEnabled && payUntilDate) return payUntilDate;
    return firstChargeDate || addMonthsISO(date, 1);
  }, [payUntilEnabled, payUntilDate, firstChargeDate, date]);

  const payUntilLabel = useMemo(
    () => (payUntilEnabled && payUntilDate ? formatPayUntilLabel(payUntilDate) : ''),
    [payUntilEnabled, payUntilDate]
  );

  // Quick month presets for "Pagar hasta..." (next 2, 3, 4, 6 months aligned to card payment due day)
  const payUntilQuickOptions = useMemo(() => {
    const cardDueDay =
      selectedAccount?.type === 'credit' ? selectedAccount.paymentDueDay : 15;
    const baseDate = date || getTodayISO();
    return [2, 3, 4, 6].map((offset) => {
      const shifted = addMonthsISO(baseDate, offset);
      const [yStr, mStr] = shifted.split('-');
      const y = Number(yStr);
      const m = Number(mStr);
      const maxD = new Date(y, m, 0).getDate();
      const clampedD = Math.max(1, Math.min(cardDueDay || 15, maxD));
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(clampedD).padStart(2, '0')}`;
      return {
        offset,
        iso,
        label: `${MONTHS_SHORT_ES[m - 1]} ${y}`,
      };
    });
  }, [date, selectedAccount]);

  const deferredPreview = useMemo(() => {
    if (!isCreditCardExpense) return null;
    if (paymentModality === 'one_time') return null;
    if (netPurchaseAfterDiscountMXN <= 0 || activeMonths < 1) return null;
    if (paymentModality === 'deferred_fee') {
      return calculateDeferredFinancing({
        principalMXN: netPurchaseAfterDiscountMXN,
        months: activeMonths,
        annualInterestRate: 0,
        openingFeeMXN: computedDeferredFeeDetails.totalFeeMXN,
        firstChargeDate: effectiveFirstChargeDate,
        spreadFeeAcrossInstallments: true,
      });
    }
    return calculateDeferredFinancing({
      principalMXN: netPurchaseAfterDiscountMXN,
      months: activeMonths,
      annualInterestRate:
        paymentModality === 'deferred_interest' ? Number(annualInterestRate) || 0 : 0,
      openingFeeMXN:
        paymentModality === 'deferred_interest'
          ? computedDeferredInterestFeeDetails.totalFeeMXN
          : 0,
      firstChargeDate: effectiveFirstChargeDate,
    });
  }, [
    isCreditCardExpense,
    paymentModality,
    netPurchaseAfterDiscountMXN,
    activeMonths,
    annualInterestRate,
    computedDeferredInterestFeeDetails.totalFeeMXN,
    computedDeferredFeeDetails.totalFeeMXN,
    effectiveFirstChargeDate,
  ]);

  const estimatedNetPurchaseCostMXN = round2(
    Math.max(
      0,
      netPurchaseAfterDiscountMXN +
        (deferredPreview?.totalFinancialCostMXN ?? 0) -
        totalExpectedBonusesMXN
    )
  );

  // Automatic active Bank Promotion suggestions (card + merchant + min spend + validity)
  const promoSuggestions = useMemo(() => {
    if (!isCreditCardExpense || !selectedAccount || selectedAccount.type !== 'credit') return [];
    return suggestPromotionsForPurchase(db.bankPromotions, {
      account: selectedAccount as CreditAccount,
      merchant,
      amountMXN: computedMXN,
      date,
    });
  }, [isCreditCardExpense, selectedAccount, db.bankPromotions, merchant, computedMXN, date]);

  const applySuggestedPromotion = (suggestion: PromotionSuggestion) => {
    const promo = suggestion.promotion;
    setLinkedBankPromoId(promo.id);
    setPromoLabel(promo.name);
    if (suggestion.recommendedKind === 'instant_discount') {
      setEnableDiscount(true);
      setDiscountType('pct');
      setDiscountInput(String(promo.bonusPct));
    } else if (suggestion.recommendedKind === 'points') {
      setEnablePoints(true);
      const estPoints = Math.round(computedMXN * (promo.pointsMultiplier || 2));
      setPointsEarned(String(estPoints));
    } else if (suggestion.recommendedKind === 'cashback') {
      setEnableCashback(true);
      setCashbackPct(String(promo.bonusPct));
      setCashbackCapMXN(String(promo.maxCapMXN || 0));
      setReconciliationStatus('pending');
    } else {
      setEnableBankBonus(true);
      setBankBonusPct(String(promo.bonusPct));
      setBankBonusCapMXN(String(promo.maxCapMXN || 0));
      setReconciliationStatus('pending');
    }
  };

  const filteredCategories = useMemo(() => {
    if (type === 'income') {
      return db.categories.filter((c) => c.type === 'income' || c.type === 'both');
    }
    if (type === 'expense') {
      return db.categories.filter((c) => c.type === 'expense' || c.type === 'both');
    }
    return db.categories;
  }, [db.categories, type]);

  const debitAccounts = useMemo(() => db.accounts.filter((a) => a.type === 'debit'), [db.accounts]);
  const creditAccounts = useMemo(
    () => db.accounts.filter((a) => a.type === 'credit' || a.type === 'loan'),
    [db.accounts]
  );
  const cashWithdrawalSourceAccounts = useMemo(
    () =>
      availableAccounts.filter(
        (a) => a.type === 'debit' || a.type === 'credit' || a.type === 'loan'
      ),
    [availableAccounts]
  );
  const existingCashAccount = useMemo(
    () =>
      debitAccounts.find((a) => {
        const hay = `${a.name} ${a.bank}`.toLowerCase();
        return hay.includes('efectivo') || hay.includes('caja') || hay.includes('cash');
      }),
    [debitAccounts]
  );
  const investmentAccounts = useMemo(
    () => db.accounts.filter((a) => a.type === 'investment'),
    [db.accounts]
  );

  // Initialize form on open
  useEffect(() => {
    if (!open) return;
    setError('');
    setShowNewCat(false);
    prevAutoAppliedRewardRef.current = null;
    setAutoAppliedRewardType(null);
    setPointsManuallyEdited(false);

    if (editingTransaction) {
      setType(editingTransaction.type);
      setOwnerId(editingTransaction.ownerId || activeProfile.id);
      setEsTransferenciaInterna(Boolean(editingTransaction.esTransferenciaInterna));
      setPerfilOrigenId(
        editingTransaction.perfilOrigenId || editingTransaction.ownerId || activeProfile.id
      );
      setPerfilDestinoId(
        editingTransaction.perfilDestinoId ||
          rawDb.profiles.find((p) => p.id !== (editingTransaction.perfilOrigenId || activeProfile.id))
            ?.id ||
          activeProfile.id
      );
      setDescription(editingTransaction.description);
      setAmountOriginal(String(editingTransaction.amountOriginal));
      setCurrency(editingTransaction.currency);
      setExchangeRate(String(editingTransaction.exchangeRate));
      setDate(editingTransaction.date);
      setCategoryId(editingTransaction.categoryId);
      setAccountId(editingTransaction.accountId);
      setToAccountId(
        editingTransaction.toAccountId ??
          (editingTransaction.type === 'cash_withdrawal' ? UNLINKED_CASH_SENTINEL : '')
      );
      setPaymentMethod(editingTransaction.paymentMethod);
      setMerchant(editingTransaction.merchant);
      setNotes(editingTransaction.notes);
      setTagsInput(editingTransaction.tags.join(', '));
      setStatus(editingTransaction.status);
      setAdjustmentDirection(editingTransaction.adjustmentDirection ?? 'increase');
      setAdjustmentReason(editingTransaction.adjustmentReason ?? editingTransaction.notes);

      if (editingTransaction.cashWithdrawalFee) {
        const cw = editingTransaction.cashWithdrawalFee;
        setCwHasFee(cw.totalFeeMXN > 0 || cw.feeValue > 0);
        setCwFeeType(cw.feeType);
        setCwFeeValue(String(cw.feeValue));
        setCwIncludeIVA(cw.includeIVA);
        setCwIvaPct(String(cw.ivaPct));
      } else {
        setCwHasFee(false);
        setCwFeeType('pct');
        setCwFeeValue('5');
        setCwIncludeIVA(true);
        setCwIvaPct('16');
      }

      const p = editingTransaction.promotion;
      if (p) {
        const inferredModality: PaymentModality =
          p.paymentModality ??
          (p.kind === 'msi' || p.kind === 'deferred_interest' || p.kind === 'deferred_fee'
            ? p.kind
            : 'one_time');
        setPaymentModality(inferredModality);
        if (p.months) {
          const clampedM = Math.max(1, Math.min(72, Math.round(p.months)));
          setMsiMonths(clampedM);
          setTermInput(String(clampedM));
        } else {
          setMsiMonths(6);
          setTermInput('6');
        }
        setAnnualInterestRate(String(p.annualInterestRate ?? 24));
        setOpeningFeePct(String(p.openingFeePct ?? 0));
        const restoredBaseFee =
          p.feeBaseMXN !== undefined
            ? p.feeBaseMXN
            : round2((p.openingFeeMXN ?? 0) - (p.feeIVAMXN ?? 0));
        setOpeningFeeFixed(p.openingFeePct ? '0' : String(restoredBaseFee));
        setOpeningFeeIncludeIVA(p.feeIncludeIVA ?? true);
        setFeeType(p.feeType ?? (p.openingFeePct ? 'pct' : 'fixed'));
        setFeeValue(
          p.feeType === 'fixed'
            ? String(restoredBaseFee)
            : String(p.openingFeePct ?? 6)
        );
        setFeeIncludeIVA(p.feeIncludeIVA ?? true);
        setFeeIvaPct(String(p.feeIvaPct ?? 16));
        setFirstChargeDate(p.firstChargeDate ?? addMonthsISO(editingTransaction.date, 1));
        setPayUntilEnabled(Boolean(p.payUntilEnabled && p.payUntilDate));
        setPayUntilDate(p.payUntilDate ?? addMonthsISO(editingTransaction.date, 3));

        // Hydrate combinable benefits
        const hasBankBonus =
          (p.bankBonusMXN ?? 0) > 0 ||
          (p.bankBonusPct ?? 0) > 0 ||
          (p.kind === 'bank_bonus' && (p.expectedCashbackMXN ?? p.benefitValueMXN ?? 0) > 0);
        setEnableBankBonus(hasBankBonus);
        if (hasBankBonus) {
          const pct =
            p.bankBonusPct ??
            p.benefitPct ??
            (editingTransaction.amountMXN > 0
              ? round2(
                  (((p.bankBonusMXN ?? p.expectedCashbackMXN ?? 0) / editingTransaction.amountMXN) *
                    100)
                )
              : 10);
          setBankBonusPct(String(pct));
          setBankBonusCapMXN(String(p.bankBonusCapMXN ?? 0));
        } else {
          setBankBonusPct('10');
          setBankBonusCapMXN('2500');
        }

        const hasCashback =
          (p.cashbackMXN ?? 0) > 0 ||
          (p.cashbackPct ?? 0) > 0 ||
          (p.kind === 'cashback' && (p.expectedCashbackMXN ?? p.benefitValueMXN ?? 0) > 0);
        setEnableCashback(hasCashback);
        if (hasCashback) {
          const pct =
            p.cashbackPct ??
            p.benefitPct ??
            (editingTransaction.amountMXN > 0
              ? round2(
                  (((p.cashbackMXN ?? p.expectedCashbackMXN ?? 0) / editingTransaction.amountMXN) *
                    100)
                )
              : 2);
          setCashbackPct(String(pct));
          setCashbackCapMXN(String(p.cashbackCapMXN ?? 0));
        } else {
          setCashbackPct('2');
          setCashbackCapMXN('0');
        }

        const hasDiscount = (p.discountMXN ?? 0) > 0 || p.kind === 'instant_discount';
        setEnableDiscount(hasDiscount);
        if (hasDiscount) {
          setDiscountType(p.discountType ?? 'mxn');
          setDiscountInput(
            p.discountType === 'pct'
              ? String(p.discountPct ?? 0)
              : String(p.discountMXN ?? p.benefitValueMXN ?? 0)
          );
        } else {
          setDiscountType('mxn');
          setDiscountInput('0');
        }

        const hasPoints = (p.pointsEarned ?? 0) > 0 || p.kind === 'points';
        setEnablePoints(hasPoints);
        setPointsEarned(String(p.pointsEarned ?? 0));

        setReconciliationStatus(p.reconciliationStatus ?? 'pending');
        setLinkedBankPromoId(p.bankPromotionId);
        setPromoLabel(p.promoLabel ?? '');
      } else {
        setPaymentModality('one_time');
        setPayUntilEnabled(false);
        setPayUntilDate(addMonthsISO(editingTransaction.date, 3));
        setFeeIvaPct('16');
        setOpeningFeeIncludeIVA(true);
        setEnableBankBonus(false);
        setEnableCashback(false);
        setEnableDiscount(false);
        setEnablePoints(false);
        setReconciliationStatus('pending');
        setLinkedBankPromoId(undefined);
        setPromoLabel('');
      }
    } else {
      const today = getTodayISO();
      const defaultOwner =
        viewScope.mode === 'individual' && viewScope.profileId
          ? viewScope.profileId
          : activeProfile.id;
      const otherProfile =
        rawDb.profiles.find((p) => p.id !== defaultOwner)?.id ?? defaultOwner;
      setType(defaultType);
      setOwnerId(defaultOwner);
      setEsTransferenciaInterna(false);
      setPerfilOrigenId(defaultOwner);
      setPerfilDestinoId(otherProfile);
      setDescription('');
      setAmountOriginal('');
      setCurrency('MXN');
      setExchangeRate('1');
      setDate(today);
      setCategoryId(
        defaultCategoryId ||
          (defaultType === 'income'
            ? 'cat-salary'
            : defaultType === 'expense'
              ? 'cat-groceries'
              : defaultType === 'adjustment'
                ? 'cat-adjustment'
                : 'cat-internal')
      );
      setAccountId(defaultAccountId || db.accounts[0]?.id || rawDb.accounts[0]?.id || '');
      setToAccountId('');
      setPaymentMethod(defaultType === 'cash_withdrawal' ? 'Efectivo' : 'Tarjeta de crédito');
      setMerchant('');
      setNotes('');
      setTagsInput('');
      setStatus('confirmed');
      setAdjustmentDirection('increase');
      setAdjustmentReason('');
      setCwHasFee(true);
      setCwFeeType('pct');
      setCwFeeValue('5');
      setCwIncludeIVA(true);
      setCwIvaPct('16');
      setPaymentModality('one_time');
      setMsiMonths(6);
      setTermInput('6');
      setAnnualInterestRate('24');
      setOpeningFeePct('0');
      setOpeningFeeFixed('0');
      setOpeningFeeIncludeIVA(true);
      setFeeType('pct');
      setFeeValue('6');
      setFeeIncludeIVA(true);
      setFeeIvaPct('16');
      setFirstChargeDate(addMonthsISO(today, 1));
      setPayUntilEnabled(false);
      setPayUntilDate(addMonthsISO(today, 3));
      setEnableBankBonus(false);
      setBankBonusPct('10');
      setBankBonusCapMXN('2500');
      setEnableCashback(false);
      setCashbackPct('2');
      setCashbackCapMXN('0');
      setEnableDiscount(false);
      setDiscountType('mxn');
      setDiscountInput('0');
      setEnablePoints(false);
      setPointsEarned('0');
      setReconciliationStatus('pending');
      setLinkedBankPromoId(undefined);
      setPromoLabel('');
    }
  }, [open, editingTransaction, defaultType, defaultAccountId, defaultCategoryId, db.accounts, rawDb.accounts, rawDb.profiles, activeProfile.id, viewScope]);

  // Smart account defaults when switching transaction type on creation
  useEffect(() => {
    if (!open || editingTransaction) return;
    if (type === 'card_payment') {
      if (debitAccounts[0] && !debitAccounts.some((a) => a.id === accountId)) {
        setAccountId(debitAccounts[0].id);
      }
      if (creditAccounts[0] && !creditAccounts.some((a) => a.id === toAccountId)) {
        setToAccountId(creditAccounts[0].id);
      }
      setCategoryId('cat-internal');
      setPaymentMethod('Transferencia SPEI');
    } else if (type === 'cash_withdrawal') {
      const validSrc = cashWithdrawalSourceAccounts.some((a) => a.id === accountId);
      const chosenSrc = validSrc ? accountId : cashWithdrawalSourceAccounts[0]?.id ?? '';
      if (!validSrc && chosenSrc) setAccountId(chosenSrc);
      const preferredCash =
        existingCashAccount && existingCashAccount.id !== chosenSrc
          ? existingCashAccount.id
          : AUTO_CASH_ACCOUNT_SENTINEL;
      setToAccountId(preferredCash);
      setCategoryId('cat-internal');
      setPaymentMethod('Efectivo');
    } else if (type === 'investment') {
      if (debitAccounts[0]) setAccountId(debitAccounts[0].id);
      if (investmentAccounts[0]) setToAccountId(investmentAccounts[0].id);
      setCategoryId('cat-internal');
      setPaymentMethod('Transferencia SPEI');
    } else if (type === 'withdrawal') {
      if (investmentAccounts[0]) setAccountId(investmentAccounts[0].id);
      if (debitAccounts[0]) setToAccountId(debitAccounts[0].id);
      setCategoryId('cat-internal');
      setPaymentMethod('Transferencia SPEI');
    } else if (type === 'transfer') {
      if (db.accounts[0]) setAccountId(db.accounts[0].id);
      if (db.accounts[1]) setToAccountId(db.accounts[1].id);
      setCategoryId('cat-internal');
      setPaymentMethod('Transferencia SPEI');
    } else if (type === 'income') {
      if (debitAccounts[0]) setAccountId(debitAccounts[0].id);
      setCategoryId('cat-salary');
      setPaymentMethod('Transferencia SPEI');
    } else if (type === 'adjustment') {
      setCategoryId('cat-adjustment');
      setPaymentMethod('Movimiento interno');
    }
  }, [type, open, editingTransaction, debitAccounts, creditAccounts, investmentAccounts, cashWithdrawalSourceAccounts, existingCashAccount, db.accounts]);

  // Automatic pre-fill from selected credit card's Rewards Program (Cashback / Puntos / Bonificación fija)
  useEffect(() => {
    if (!open || editingTransaction) return;

    const clearPreviousAuto = () => {
      const prev = prevAutoAppliedRewardRef.current;
      if (!prev) return;
      if (prev === 'cashback') {
        setEnableCashback(false);
        setCashbackPct('2');
        setCashbackCapMXN('0');
      } else if (prev === 'bank_bonus') {
        setEnableBankBonus(false);
        setBankBonusPct('10');
        setBankBonusCapMXN('2500');
      } else if (prev === 'points') {
        setEnablePoints(false);
        setPointsEarned('0');
        setPointsManuallyEdited(false);
      }
      prevAutoAppliedRewardRef.current = null;
      setAutoAppliedRewardType(null);
    };

    const rp =
      isCreditCardExpense && selectedAccount?.type === 'credit'
        ? selectedAccount.rewardsProgram
        : undefined;

    const shouldAutoApply = Boolean(
      rp &&
        rp.enabled &&
        (rp.automationRule === 'all_purchases' ||
          (rp.automationRule === 'one_time_only' && paymentModality === 'one_time'))
    );

    if (!shouldAutoApply || !rp) {
      clearPreviousAuto();
      return;
    }

    if (prevAutoAppliedRewardRef.current && prevAutoAppliedRewardRef.current !== rp.benefitType) {
      clearPreviousAuto();
    }

    if (rp.benefitType === 'cashback') {
      setEnableCashback(true);
      setCashbackPct(String(rp.ratePct));
      setCashbackCapMXN(String(rp.monthlyCapMXN ?? 0));
    } else if (rp.benefitType === 'bank_bonus') {
      setEnableBankBonus(true);
      setBankBonusPct(String(rp.ratePct));
      setBankBonusCapMXN(String(rp.monthlyCapMXN ?? 0));
    } else if (rp.benefitType === 'points') {
      setEnablePoints(true);
      setPointsManuallyEdited(false);
    }

    prevAutoAppliedRewardRef.current = rp.benefitType;
    setAutoAppliedRewardType(rp.benefitType);
  }, [open, editingTransaction, isCreditCardExpense, selectedAccount, paymentModality]);

  // Live points calculation when auto-applied from a Points (%) rewards program
  useEffect(() => {
    if (!open || editingTransaction || !isCreditCardExpense) return;
    if (autoAppliedRewardType !== 'points' || !enablePoints || pointsManuallyEdited) return;
    if (!selectedAccount || selectedAccount.type !== 'credit' || !selectedAccount.rewardsProgram?.enabled) {
      return;
    }
    const rp = selectedAccount.rewardsProgram;
    const rawPoints = (netPurchaseAfterDiscountMXN * Math.max(0, rp.ratePct)) / 100;
    const cappedPoints =
      rp.monthlyCapMXN && rp.monthlyCapMXN > 0 ? Math.min(rawPoints, rp.monthlyCapMXN) : rawPoints;
    setPointsEarned(String(Math.max(0, Math.round(cappedPoints))));
  }, [
    open,
    editingTransaction,
    isCreditCardExpense,
    autoAppliedRewardType,
    enablePoints,
    pointsManuallyEdited,
    selectedAccount,
    netPurchaseAfterDiscountMXN,
  ]);

  if (!open) return null;

  const handleCurrencyChange = (next: CurrencyCode) => {
    setCurrency(next);
    setExchangeRate(String(db.exchangeRates[next] ?? 1));
  };

  const handleCreateCategory = () => {
    if (!newCatName.trim()) return;
    const created = addCategory({
      name: newCatName.trim(),
      type: type === 'income' ? 'income' : 'expense',
      isEssential: newCatEssential,
      color: type === 'income' ? '#10B981' : '#6366F1',
    });
    setCategoryId(created.id);
    setNewCatName('');
    setNewCatEssential(false);
    setShowNewCat(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (rawDb.accounts.length === 0) {
      setError('Primero crea al menos una cuenta en el módulo Cuentas y Tarjetas.');
      return;
    }
    if (!description.trim()) {
      setError('Ingresa una descripción para el movimiento.');
      return;
    }
    if (parsedAmountOriginal <= 0) {
      setError('El importe debe ser mayor a cero.');
      return;
    }
    if (!accountId) {
      setError('Selecciona una cuenta.');
      return;
    }
    if (esTransferenciaInterna) {
      if (!perfilOrigenId || !perfilDestinoId || perfilOrigenId === perfilDestinoId) {
        setError('En una transferencia interna selecciona dos integrantes distintos (quién envía y quién recibe).');
        return;
      }
    }
    if (
      (type === 'transfer' || type === 'card_payment' || type === 'investment' || type === 'withdrawal') &&
      (!toAccountId || toAccountId === accountId)
    ) {
      setError('Selecciona una cuenta destino diferente a la cuenta origen.');
      return;
    }
    if (type === 'cash_withdrawal') {
      if (!toAccountId) {
        setError('Selecciona el destino del efectivo.');
        return;
      }
      if (toAccountId === accountId) {
        setError('La cuenta de efectivo destino debe ser diferente a la cuenta origen.');
        return;
      }
    }
    if (type === 'adjustment' && !adjustmentReason.trim()) {
      setError('El motivo del ajuste es obligatorio.');
      return;
    }

    let promotion: TransactionPromotion | undefined;
    if (isCreditCardExpense) {
      const existingCredited = editingTransaction?.promotion?.creditedCashbackMXN;
      const existingDeducted = editingTransaction?.promotion?.deductedFromCardBalance;
      const parsedPoints = enablePoints ? Math.max(0, Math.round(Number(pointsEarned) || 0)) : 0;

      // Determine backward-compatible primary kind
      let resolvedKind: PromotionKind = paymentModality;
      if (paymentModality === 'one_time') {
        if (computedBankBonusMXN > 0) resolvedKind = 'bank_bonus';
        else if (computedCashbackMXN > 0) resolvedKind = 'cashback';
        else if (computedDiscountMXN > 0) resolvedKind = 'instant_discount';
        else if (parsedPoints > 0) resolvedKind = 'points';
        else resolvedKind = 'one_time';
      }

      const labelParts: string[] = [];
      if (payUntilLabel) labelParts.push(payUntilLabel);
      if (paymentModality === 'msi') labelParts.push(`${activeMonths} MSI`);
      if (paymentModality === 'deferred_interest')
        labelParts.push(`Diferido ${activeMonths}m (${annualInterestRate}%)`);
      if (paymentModality === 'deferred_fee')
        labelParts.push(
          `Diferido ${activeMonths}m (comisión ${
            feeType === 'pct' ? `${feeValue}%` : formatMXN(Number(feeValue) || 0)
          }${feeIncludeIVA ? ` + IVA ${parsedFeeIvaPct}%` : ''})`
        );
      if (computedBankBonusMXN > 0)
        labelParts.push(`Bonif. ${bankBonusPct}% (${formatMXN(computedBankBonusMXN)})`);
      if (computedCashbackMXN > 0)
        labelParts.push(`Cashback ${cashbackPct}% (${formatMXN(computedCashbackMXN)})`);
      if (computedDiscountMXN > 0)
        labelParts.push(`Desc. ${formatMXN(computedDiscountMXN)}`);
      if (parsedPoints > 0) labelParts.push(`${parsedPoints.toLocaleString('es-MX')} pts`);

      const finalExpectedCb = totalExpectedBonusesMXN;
      const isAlreadyCredited = reconciliationStatus === 'credited' && finalExpectedCb > 0;
      const isFeeOrInterest =
        paymentModality === 'deferred_interest' || paymentModality === 'deferred_fee';
      const resolvedFeeBaseMXN =
        paymentModality === 'deferred_fee'
          ? computedDeferredFeeDetails.baseFeeMXN
          : paymentModality === 'deferred_interest'
            ? computedDeferredInterestFeeDetails.baseFeeMXN
            : undefined;
      const resolvedFeeIvaMXN =
        paymentModality === 'deferred_fee'
          ? computedDeferredFeeDetails.ivaMXN
          : paymentModality === 'deferred_interest'
            ? computedDeferredInterestFeeDetails.ivaMXN
            : undefined;
      const resolvedFeeIncludeIVA =
        paymentModality === 'deferred_fee'
          ? feeIncludeIVA
          : paymentModality === 'deferred_interest'
            ? openingFeeIncludeIVA
            : undefined;

      promotion = {
        kind: resolvedKind,
        paymentModality,
        bankPromotionId: linkedBankPromoId,
        months: paymentModality !== 'one_time' ? activeMonths : payUntilEnabled ? 1 : undefined,
        annualInterestRate:
          paymentModality === 'deferred_interest' ? Number(annualInterestRate) || 0 : undefined,
        openingFeePct:
          paymentModality === 'deferred_interest'
            ? Number(openingFeePct) || 0
            : paymentModality === 'deferred_fee' && feeType === 'pct'
              ? Number(feeValue) || 0
              : undefined,
        feeBaseMXN: resolvedFeeBaseMXN,
        openingFeeMXN:
          paymentModality === 'deferred_interest'
            ? computedDeferredInterestFeeDetails.totalFeeMXN
            : paymentModality === 'deferred_fee'
              ? computedDeferredFeeDetails.totalFeeMXN
              : undefined,
        feeType: paymentModality === 'deferred_fee' ? feeType : undefined,
        feeIncludeIVA: resolvedFeeIncludeIVA,
        feeIvaPct: isFeeOrInterest && resolvedFeeIncludeIVA ? parsedFeeIvaPct : undefined,
        feeIVAMXN: resolvedFeeIvaMXN,
        totalInterestMXN: deferredPreview?.totalInterestMXN ?? 0,
        totalFinancialCostMXN: deferredPreview?.totalFinancialCostMXN ?? 0,
        monthlyPaymentMXN:
          deferredPreview?.monthlyPaymentMXN ??
          (paymentModality === 'one_time' && payUntilEnabled
            ? netPurchaseAfterDiscountMXN
            : undefined),
        firstChargeDate:
          paymentModality !== 'one_time' || payUntilEnabled
            ? effectiveFirstChargeDate
            : undefined,
        payUntilEnabled: payUntilEnabled || undefined,
        payUntilDate: payUntilEnabled && payUntilDate ? payUntilDate : undefined,
        payUntilLabel: payUntilLabel || undefined,
        bankBonusPct: enableBankBonus ? Math.max(0, Number(bankBonusPct) || 0) : undefined,
        bankBonusCapMXN: enableBankBonus ? Math.max(0, Number(bankBonusCapMXN) || 0) : undefined,
        bankBonusMXN: computedBankBonusMXN > 0 ? computedBankBonusMXN : undefined,
        cashbackPct: enableCashback ? Math.max(0, Number(cashbackPct) || 0) : undefined,
        cashbackCapMXN: enableCashback ? Math.max(0, Number(cashbackCapMXN) || 0) : undefined,
        cashbackMXN: computedCashbackMXN > 0 ? computedCashbackMXN : undefined,
        discountType: enableDiscount ? discountType : undefined,
        discountPct:
          enableDiscount && discountType === 'pct'
            ? Math.max(0, Number(discountInput) || 0)
            : undefined,
        discountMXN: computedDiscountMXN > 0 ? computedDiscountMXN : 0,
        expectedCashbackMXN: finalExpectedCb,
        creditedCashbackMXN:
          existingCredited !== undefined && editingTransaction
            ? existingCredited
            : isAlreadyCredited
              ? finalExpectedCb
              : 0,
        reconciliationStatus:
          finalExpectedCb > 0
            ? reconciliationStatus
            : computedDiscountMXN > 0
              ? 'credited'
              : undefined,
        deductedFromCardBalance:
          existingDeducted !== undefined && editingTransaction
            ? existingDeducted
            : isAlreadyCredited,
        pointsEarned: parsedPoints > 0 ? parsedPoints : undefined,
        promoLabel: promoLabel.trim() || labelParts.join(' + ') || undefined,
      };
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    let resolvedToAccountId: string | undefined =
      type === 'transfer' ||
      type === 'card_payment' ||
      type === 'investment' ||
      type === 'withdrawal'
        ? toAccountId
        : undefined;

    if (type === 'cash_withdrawal') {
      if (toAccountId === AUTO_CASH_ACCOUNT_SENTINEL) {
        if (existingCashAccount && existingCashAccount.id !== accountId) {
          resolvedToAccountId = existingCashAccount.id;
        } else {
          const newCashAccount: Omit<DebitAccount, 'id' | 'createdAt'> = {
            type: 'debit',
            ownerId: ownerId || activeProfile.id,
            name: 'Efectivo',
            bank: 'Efectivo / Caja',
            initialBalance: 0,
            currency: 'MXN',
            initialExchangeRate: 1,
            openingDate: date,
            status: 'active',
          };
          const createdCash = addAccount(
            newCashAccount as Omit<Account, 'id' | 'createdAt'>
          );
          resolvedToAccountId = createdCash.id;
        }
      } else if (toAccountId === UNLINKED_CASH_SENTINEL) {
        resolvedToAccountId = undefined;
      } else {
        resolvedToAccountId = toAccountId;
      }
    }

    const effectiveTags = esTransferenciaInterna
      ? Array.from(new Set([...tags, 'transferencia-interna']))
      : type === 'cash_withdrawal'
        ? Array.from(new Set([...tags, 'disposicion-efectivo']))
        : tags;

    const payload = {
      type,
      ownerId: esTransferenciaInterna ? perfilOrigenId : ownerId || activeProfile.id,
      esTransferenciaInterna: esTransferenciaInterna || undefined,
      perfilOrigenId: esTransferenciaInterna ? perfilOrigenId : undefined,
      perfilDestinoId: esTransferenciaInterna ? perfilDestinoId : undefined,
      description: description.trim(),
      amountOriginal: round2(parsedAmountOriginal),
      currency,
      exchangeRate: parsedFx,
      amountMXN: computedMXN,
      date,
      categoryId:
        type === 'cash_withdrawal'
          ? 'cat-internal'
          : categoryId || filteredCategories[0]?.id || 'cat-other-exp',
      accountId,
      toAccountId: resolvedToAccountId,
      paymentMethod: type === 'cash_withdrawal' ? 'Efectivo' : paymentMethod,
      merchant: merchant.trim(),
      notes: type === 'adjustment' ? adjustmentReason.trim() : notes.trim(),
      tags: effectiveTags,
      status,
      promotion,
      cashWithdrawalFee:
        type === 'cash_withdrawal' && isCreditCashWithdrawal && cashWithdrawalFeeSummary
          ? cashWithdrawalFeeSummary
          : undefined,
      adjustmentReason: type === 'adjustment' ? adjustmentReason.trim() : undefined,
      adjustmentDirection: type === 'adjustment' ? adjustmentDirection : undefined,
    };

    if (editingTransaction) {
      updateTransaction({
        ...payload,
        id: editingTransaction.id,
        installmentPlanId: editingTransaction.installmentPlanId,
        prepaymentPlanId: editingTransaction.prepaymentPlanId,
        createdAt: editingTransaction.createdAt,
      });
    } else {
      addTransaction(payload);
    }

    onClose();
  };

  const needsDestination =
    type === 'transfer' ||
    type === 'card_payment' ||
    type === 'cash_withdrawal' ||
    type === 'investment' ||
    type === 'withdrawal';

  const sourceAccounts =
    esTransferenciaInterna
      ? rawDb.accounts.filter((a) => !perfilOrigenId || a.ownerId === perfilOrigenId).length > 0
        ? rawDb.accounts.filter((a) => a.ownerId === perfilOrigenId)
        : rawDb.accounts
      : type === 'card_payment'
        ? debitAccounts.length > 0
          ? debitAccounts
          : availableAccounts
        : type === 'cash_withdrawal'
          ? cashWithdrawalSourceAccounts.length > 0
            ? cashWithdrawalSourceAccounts
            : availableAccounts
          : type === 'withdrawal'
            ? investmentAccounts.length > 0
              ? investmentAccounts
              : availableAccounts
            : availableAccounts;

  const destinationAccounts =
    esTransferenciaInterna
      ? rawDb.accounts.filter((a) => !perfilDestinoId || a.ownerId === perfilDestinoId).length > 0
        ? rawDb.accounts.filter((a) => a.ownerId === perfilDestinoId)
        : rawDb.accounts
      : type === 'card_payment'
        ? creditAccounts
        : type === 'cash_withdrawal'
          ? debitAccounts.filter((a) => a.id !== accountId)
          : type === 'investment'
            ? investmentAccounts
            : type === 'withdrawal'
              ? debitAccounts
              : availableAccounts;

  const formatAccountOption = (acc: (typeof rawDb.accounts)[number]) => {
    const ownerName = acc.ownerId ? profileMap.get(acc.ownerId)?.nombre.split(' ')[0] : undefined;
    const typeLabel =
      acc.type === 'credit'
        ? 'Tarjeta crédito'
        : acc.type === 'loan'
          ? 'Crédito / Préstamo'
          : acc.type === 'debit'
            ? 'Débito'
            : 'Inversión';
    return ownerName ? `${acc.name} (${ownerName}) · ${typeLabel}` : `${acc.name} · ${typeLabel}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
        {/* Fixed Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {editingTransaction ? 'Editar movimiento' : 'Registrar movimiento inteligente'}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Partida doble simplificada · Multimoneda con tipo de cambio histórico congelado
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
          {/* Type Selector */}
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-1 border border-zinc-200 dark:border-zinc-800">
            {TX_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setType(opt.id)}
                className={`flex-1 min-w-[96px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  type === opt.id
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {type === 'card_payment' && (
            <div className="flex items-center gap-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3.5 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
              <ArrowRightLeft className="h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                El pago de tarjeta se contabiliza como transferencia desde débito hacia la tarjeta:
                reduce tu deuda y nunca duplica el gasto en tus reportes.
              </span>
            </div>
          )}

          {type === 'cash_withdrawal' && (
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
              <Banknote className="h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                <strong>Disposición de efectivo:</strong> retira efectivo desde una cuenta de débito
                (traspaso directo a caja/efectivo) o desde una tarjeta de crédito (sumando capital +
                comisión + IVA al saldo de la tarjeta y acreditando el efectivo recibido).
              </span>
            </div>
          )}

          {/* Family Attribution & Internal KUX Transfer Block */}
          {financeVisibleProfiles.length > 1 && (type === 'transfer' || type === 'expense' || type === 'income') && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={esTransferenciaInterna}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setEsTransferenciaInterna(next);
                      if (next) {
                        setType('transfer');
                        setCategoryId('cat-internal');
                        setPaymentMethod('Transferencia SPEI');
                        const srcAcc = rawDb.accounts.find((a) => a.ownerId === perfilOrigenId);
                        const dstAcc = rawDb.accounts.find((a) => a.ownerId === perfilDestinoId);
                        if (srcAcc) setAccountId(srcAcc.id);
                        if (dstAcc) setToAccountId(dstAcc.id);
                      }
                    }}
                    className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700"
                    style={{ accentColor: 'var(--kux-accent)' }}
                  />
                  <span>Transferencia interna entre miembros de KUX</span>
                </label>

                {!esTransferenciaInterna && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-500">Titular:</span>
                    <select
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                      className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2 py-1 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                    >
                      {financeVisibleProfiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id === activeProfile.id ? `${p.nombre} (Tú)` : p.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {esTransferenciaInterna && (
                <div className="space-y-2.5 border-t border-zinc-200/80 dark:border-zinc-800 pt-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Quién envía (Origen)
                      </label>
                      <select
                        value={perfilOrigenId}
                        onChange={(e) => {
                          const nextOrig = e.target.value;
                          setPerfilOrigenId(nextOrig);
                          const acc = rawDb.accounts.find((a) => a.ownerId === nextOrig && a.type === 'debit') ?? rawDb.accounts.find((a) => a.ownerId === nextOrig);
                          if (acc) setAccountId(acc.id);
                        }}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                      >
                        {financeVisibleProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id === activeProfile.id ? `${p.nombre} (Tú)` : p.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Quién recibe (Destino)
                      </label>
                      <select
                        value={perfilDestinoId}
                        onChange={(e) => {
                          const nextDst = e.target.value;
                          setPerfilDestinoId(nextDst);
                          const acc = rawDb.accounts.find((a) => a.ownerId === nextDst && a.type === 'debit') ?? rawDb.accounts.find((a) => a.ownerId === nextDst);
                          if (acc) setToAccountId(acc.id);
                        }}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                      >
                        {financeVisibleProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id === activeProfile.id ? `${p.nombre} (Tú)` : p.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    En vista <strong>Individual</strong> se refleja como salida/entrada en cada persona; en <strong>En Conjunto</strong> o <strong>Solo Pareja</strong> se excluye automáticamente de Ingresos y Gastos totales para no duplicar flujos.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Description & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Descripción
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. MacBook Pro, Supermercado, Nómina quincenal, Pago Banamex"
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Fecha
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (!editingTransaction) {
                    setFirstChargeDate(addMonthsISO(e.target.value, 1));
                  }
                }}
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Amount + Multicurrency + FX + MXN Equivalent */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Importe ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amountOriginal}
                onChange={(e) => setAmountOriginal(e.target.value)}
                placeholder="0.00"
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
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

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Tipo de cambio
              </label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                disabled={currency === 'MXN'}
                value={currency === 'MXN' ? '1' : exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-50 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Equivalente MXN
              </label>
              <div className="flex h-[38px] items-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(computedMXN)}
              </div>
            </div>
          </div>

          {/* Accounts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                {type === 'card_payment'
                  ? 'Cuenta débito origen'
                  : type === 'cash_withdrawal'
                    ? 'Cuenta origen (Débito / Tarjeta de crédito)'
                    : type === 'investment'
                      ? 'Cuenta origen (Débito)'
                      : type === 'withdrawal'
                        ? 'Cuenta de inversión origen'
                        : type === 'transfer'
                          ? 'Cuenta origen'
                          : 'Cuenta / Tarjeta'}
              </label>
              <select
                value={accountId}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setAccountId(nextSrc);
                  if (type === 'cash_withdrawal' && toAccountId === nextSrc) {
                    setToAccountId(AUTO_CASH_ACCOUNT_SENTINEL);
                  }
                }}
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Selecciona una cuenta...</option>
                {sourceAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatAccountOption(acc)}
                  </option>
                ))}
              </select>
            </div>

            {needsDestination ? (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {type === 'card_payment'
                    ? 'Tarjeta de crédito o préstamo destino'
                    : type === 'cash_withdrawal'
                      ? 'Destino (Efectivo / Caja)'
                      : type === 'investment'
                        ? 'Cuenta de inversión destino'
                        : type === 'withdrawal'
                          ? 'Cuenta débito destino'
                          : 'Cuenta destino'}
                </label>
                <select
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Selecciona destino...</option>
                  {type === 'cash_withdrawal' && !existingCashAccount && (
                    <option value={AUTO_CASH_ACCOUNT_SENTINEL}>
                      Efectivo (crear cuenta de efectivo automáticamente)
                    </option>
                  )}
                  {destinationAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {formatAccountOption(acc)}
                    </option>
                  ))}
                  {type === 'cash_withdrawal' && (
                    <option value={UNLINKED_CASH_SENTINEL}>
                      Efectivo en mano (sin cuenta vinculada)
                    </option>
                  )}
                </select>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <span>Categoría</span>
                    {categoryId === 'cat-pets' && (
                      <PawPrint className="h-3.5 w-3.5 text-lime-600 dark:text-lime-400" />
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewCat((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <Plus className="h-3 w-3" /> Nueva categoría
                  </button>
                </div>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  {filteredCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                      {cat.type === 'expense' ? (cat.isEssential ? ' (Esencial)' : ' (No esencial)') : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Credit Card Cash Withdrawal Fee + Editable IVA Panel */}
          {isCreditCashWithdrawal && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-amber-500" />
                  <div>
                    <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Comisión e IVA por disposición con tarjeta de crédito
                    </h4>
                    <p className="text-[11px] text-zinc-500">
                      Opcional · Se suma al saldo usado de la tarjeta sin alterar el efectivo recibido.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cwHasFee}
                    onChange={(e) => setCwHasFee(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
                  />
                  <span>Cobrar comisión</span>
                </label>
              </div>

              {cwHasFee && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Tipo de comisión
                    </label>
                    <select
                      value={cwFeeType}
                      onChange={(e) => setCwFeeType(e.target.value as 'pct' | 'fixed')}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="pct">Porcentaje (%) sobre monto</option>
                      <option value="fixed">Monto fijo ($ MXN)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      {cwFeeType === 'pct' ? 'Comisión (%)' : 'Comisión sin IVA ($ MXN)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={cwFeeValue}
                      onChange={(e) => setCwFeeValue(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                        IVA (%)
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cwIncludeIVA}
                          onChange={(e) => setCwIncludeIVA(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-emerald-600"
                        />
                        <span>Aplicar</span>
                      </label>
                    </div>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      disabled={!cwIncludeIVA}
                      value={cwIvaPct}
                      onChange={(e) => setCwIvaPct(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-50"
                    />
                  </div>
                </div>
              )}

              {cashWithdrawalFeeSummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-amber-500/20 text-xs">
                  <div>
                    <span className="block text-[11px] text-zinc-500">Efectivo recibido</span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatMXN(computedMXN)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-zinc-500">Comisión sin IVA</span>
                    <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(cashWithdrawalFeeSummary.feeBaseMXN)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-zinc-500">
                      IVA ({cashWithdrawalFeeSummary.includeIVA ? `${cashWithdrawalFeeSummary.ivaPct}%` : '0%'})
                    </span>
                    <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(cashWithdrawalFeeSummary.ivaMXN)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-zinc-500">Total cargado a tarjeta</span>
                    <span className="font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatMXN(cashWithdrawalFeeSummary.totalCardChargeMXN)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Inline Quick Category Creator */}
          {showNewCat && (
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[11px] text-zinc-500 mb-1">
                  Nombre de nueva categoría
                </label>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Ej. Mascotas, Gimnasio, Dividendos"
                  className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              {type === 'expense' && (
                <label className="flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 pb-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCatEssential}
                    onChange={(e) => setNewCatEssential(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-600"
                  />
                  Gasto esencial
                </label>
              )}
              <button
                type="button"
                onClick={handleCreateCategory}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
              >
                Agregar
              </button>
            </div>
          )}

          {/* Adjustment specific fields */}
          {type === 'adjustment' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Dirección del ajuste
                </label>
                <select
                  value={adjustmentDirection}
                  onChange={(e) =>
                    setAdjustmentDirection(e.target.value as 'increase' | 'decrease')
                  }
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="increase">Incrementar saldo / deuda</option>
                  <option value="decrease">Disminuir saldo / deuda</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Motivo auditado del ajuste (obligatorio)
                </label>
                <input
                  type="text"
                  value={adjustmentReason}
                  onChange={(e) => setAdjustmentReason(e.target.value)}
                  placeholder="Ej. Conciliación con estado de cuenta bancario"
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          )}

          {/* SMART COMBINABLE CREDIT CARD PROMOTION & MSI ENGINE */}
          {isCreditCardExpense && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-4 space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  ¿Esta compra tiene alguna promoción? (Combinable)
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tarjeta {selectedAccount?.name} · Combina una modalidad de pago con múltiples beneficios acumulables
                </p>
              </div>

              {/* Automatic Active Bank Promotion Suggestions */}
              {promoSuggestions.length > 0 && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Tag className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>
                        Promociones vigentes detectadas para esta tarjeta ({promoSuggestions.length})
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-500">
                      Sugerencia sujeta a validar condiciones del banco
                    </span>
                  </div>

                  <div className="space-y-2">
                    {promoSuggestions.slice(0, 3).map((sug) => {
                      const isApplied = linkedBankPromoId === sug.promotion.id;
                      return (
                        <div
                          key={sug.promotion.id}
                          className={`rounded-lg border p-2.5 text-xs ${
                            isApplied
                              ? 'border-emerald-500/60 bg-emerald-500/5'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-[#09090B]/60'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                {sug.promotion.name}{' '}
                                <span className="font-normal text-zinc-500">
                                  · {PROMOTION_CATEGORY_LABELS[sug.promotion.category]} ·{' '}
                                  {sug.promotion.bonusPct}%
                                  {sug.promotion.maxCapMXN > 0
                                    ? ` (tope ${formatMXN(sug.promotion.maxCapMXN)})`
                                    : ''}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-zinc-500">
                                Vigencia {formatDateES(sug.promotion.startDate)} –{' '}
                                {formatDateES(sug.promotion.endDate)} · Mínimo{' '}
                                {formatMXN(sug.promotion.minPurchaseMXN)}
                                {sug.estimatedBenefitMXN > 0 && (
                                  <>
                                    {' '}
                                    · Beneficio estimado:{' '}
                                    <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                                      {formatMXN(sug.estimatedBenefitMXN)}
                                    </strong>
                                  </>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!sug.meetsMinimum}
                              onClick={() => applySuggestedPromotion(sug)}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                                isApplied
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed'
                              }`}
                            >
                              {isApplied && <CheckCircle2 className="h-3 w-3" />}
                              {isApplied ? 'Vinculada' : 'Aplicar sugerencia'}
                            </button>
                          </div>

                          {sug.warnings.length > 0 && (
                            <div className="mt-1.5 space-y-0.5 border-t border-zinc-200/70 dark:border-zinc-800/70 pt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                              {sug.warnings.map((w, idx) => (
                                <div key={idx} className="flex items-start gap-1.5">
                                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                                  <span>{w}</span>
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

              {/* STEP 1: Payment Modality (Choose ONE) */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  1. Modalidad de pago (elige una)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {PAYMENT_MODALITIES.map((mod) => (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setPaymentModality(mod.id)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors text-left ${
                        paymentModality === mod.id
                          ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                      }`}
                    >
                      <span className="block truncate">{mod.shortLabel}</span>
                    </button>
                  ))}
                </div>

                {/* Modality Parameters (MSI / Deferred with Interest / Deferred with Fee) */}
                {paymentModality !== 'one_time' && (
                  <div className="space-y-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2.5 items-end">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                            Plazos rápidos
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {STANDARD_MSI_MONTHS.map((m) => {
                              const isSelected = termInput.trim() !== '' && activeMonths === m;
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => {
                                    setMsiMonths(m);
                                    setTermInput(String(m));
                                  }}
                                  className={`rounded-md border px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                                    isSelected
                                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                                  }`}
                                >
                                  {m}m
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => {
                                setTermInput('');
                                requestAnimationFrame(() => termInputRef.current?.focus());
                              }}
                              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                termInput.trim() === '' || !STANDARD_MSI_MONTHS.includes(activeMonths)
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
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
                            ref={termInputRef}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={termInput}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/\D/g, '').slice(0, 2);
                              setTermInput(cleaned);
                              if (cleaned !== '') {
                                const parsed = Number(cleaned);
                                if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 72) {
                                  setMsiMonths(parsed);
                                }
                              }
                            }}
                            onBlur={() => {
                              const parsed = Number(termInput);
                              const clamped =
                                termInput.trim() !== '' && Number.isFinite(parsed)
                                  ? Math.max(1, Math.min(72, Math.round(parsed)))
                                  : Math.max(1, Math.min(72, Math.round(msiMonths || 6)));
                              setMsiMonths(clamped);
                              setTermInput(String(clamped));
                            }}
                            placeholder="Ej. 13"
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                          {payUntilEnabled
                            ? 'Primer cobro (controlado por "Pagar hasta")'
                            : 'Primera fecha de cobro'}
                        </label>
                        <input
                          type="date"
                          value={effectiveFirstChargeDate}
                          disabled={payUntilEnabled}
                          onChange={(e) => setFirstChargeDate(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-60"
                        />
                      </div>

                      {paymentModality === 'deferred_interest' && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Tasa anual (%)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              value={annualInterestRate}
                              onChange={(e) => setAnnualInterestRate(e.target.value)}
                              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                                Com. sin IVA (%)
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={openingFeePct}
                                onChange={(e) => setOpeningFeePct(e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 font-mono text-xs tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                                Fija sin IVA ($)
                              </label>
                              <input
                                type="number"
                                step="1"
                                min="0"
                                value={openingFeeFixed}
                                onChange={(e) => setOpeningFeeFixed(e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 font-mono text-xs tabular-nums"
                              />
                            </div>
                          </div>
                        </>
                      )}

                      {paymentModality === 'deferred_fee' && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              Comisión sin IVA
                            </label>
                            <div className="flex items-center gap-1.5">
                              <select
                                value={feeType}
                                onChange={(e) => setFeeType(e.target.value as 'pct' | 'fixed')}
                                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                              >
                                <option value="pct">%</option>
                                <option value="fixed">$ MXN</option>
                              </select>
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={feeValue}
                                onChange={(e) => setFeeValue(e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                              IVA de comisión (%)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <label className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer shrink-0">
                                <input
                                  type="checkbox"
                                  checked={feeIncludeIVA}
                                  onChange={(e) => setFeeIncludeIVA(e.target.checked)}
                                  className="h-3.5 w-3.5 accent-emerald-600"
                                />
                                <span>IVA</span>
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="50"
                                disabled={!feeIncludeIVA}
                                value={feeIvaPct}
                                onChange={(e) => setFeeIvaPct(e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-50"
                              />
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Explicit Commission + IVA Breakdown Strip */}
                    {paymentModality === 'deferred_fee' && computedDeferredFeeDetails.baseFeeMXN > 0 && (
                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs">
                        <div>
                          <span className="text-[11px] text-zinc-500 block">Comisión sin IVA</span>
                          <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(computedDeferredFeeDetails.baseFeeMXN)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-zinc-500 block">
                            IVA ({feeIncludeIVA ? `${parsedFeeIvaPct}%` : '0%'})
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                            +{formatMXN(computedDeferredFeeDetails.ivaMXN)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-zinc-500 block">Total comisión c/IVA</span>
                          <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300">
                            {formatMXN(computedDeferredFeeDetails.totalFeeMXN)}
                          </span>
                        </div>
                      </div>
                    )}

                    {paymentModality === 'deferred_interest' &&
                      computedDeferredInterestFeeDetails.baseFeeMXN > 0 && (
                        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={openingFeeIncludeIVA}
                                onChange={(e) => setOpeningFeeIncludeIVA(e.target.checked)}
                                className="h-3.5 w-3.5 accent-emerald-600"
                              />
                              <span>Aplicar IVA a la comisión</span>
                            </label>
                            {openingFeeIncludeIVA && (
                              <div className="flex items-center gap-1 text-[11px]">
                                <span className="text-zinc-500">IVA %</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="50"
                                  value={feeIvaPct}
                                  onChange={(e) => setFeeIvaPct(e.target.value)}
                                  className="w-16 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-1.5 py-0.5 font-mono text-xs tabular-nums"
                                />
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <span className="text-[11px] text-zinc-500 block">Comisión sin IVA</span>
                              <span className="font-mono font-semibold tabular-nums">
                                {formatMXN(computedDeferredInterestFeeDetails.baseFeeMXN)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-zinc-500 block">
                                IVA ({openingFeeIncludeIVA ? `${parsedFeeIvaPct}%` : '0%'})
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                                +{formatMXN(computedDeferredInterestFeeDetails.ivaMXN)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-zinc-500 block">Total con IVA</span>
                              <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300">
                                {formatMXN(computedDeferredInterestFeeDetails.totalFeeMXN)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                    {/* Live Installment Preview */}
                    {deferredPreview && (
                      <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                          <div className="flex items-center gap-2">
                            <Calculator className="h-3.5 w-3.5 text-emerald-500" />
                            <span>
                              Tabla de mensualidades ({deferredPreview.months} cuotas)
                            </span>
                          </div>
                          {payUntilLabel && (
                            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              {payUntilLabel}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <div className="text-zinc-500">Mensualidad</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                              {formatMXN(deferredPreview.monthlyPaymentMXN)}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500">Costo financiero</div>
                            <div
                              className={`mt-0.5 font-mono font-semibold tabular-nums ${
                                deferredPreview.totalFinancialCostMXN > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {formatMXN(deferredPreview.totalFinancialCostMXN)}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500">Primer cobro</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                              {formatDateES(deferredPreview.entries[0]?.dueDate ?? '')}
                            </div>
                          </div>
                          <div>
                            <div className="text-zinc-500">Última cuota</div>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                              {formatDateES(
                                deferredPreview.entries[deferredPreview.entries.length - 1]
                                  ?.dueDate ?? ''
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Combinable "Pagar hasta [mes/fecha]" Promotion (Buen Fin / Hot Sale) */}
                <div
                  className={`rounded-lg border p-3 transition-colors ${
                    payUntilEnabled
                      ? 'border-emerald-500/50 bg-emerald-500/5'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={payUntilEnabled}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setPayUntilEnabled(next);
                          if (next && !payUntilDate) {
                            setPayUntilDate(payUntilQuickOptions[1]?.iso ?? addMonthsISO(date, 3));
                          }
                        }}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      <CalendarClock className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>Promoción “Pagar hasta…” (Buen Fin / Hot Sale — acumulable)</span>
                    </label>
                    {payUntilEnabled && payUntilLabel && (
                      <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {payUntilLabel}
                      </span>
                    )}
                  </div>

                  {payUntilEnabled && (
                    <div className="mt-3 space-y-2.5 pt-2.5 border-t border-zinc-200/70 dark:border-zinc-800/70">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Difiere el primer cobro hasta el mes/fecha límite elegida y combínalo con{' '}
                        {paymentModality === 'one_time'
                          ? '1 exhibición (pago único diferido)'
                          : `${activeMonths} meses`}{' '}
                        y cualquier bonificación, cashback, descuento o puntos.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {payUntilQuickOptions.map((opt) => (
                            <button
                              key={opt.offset}
                              type="button"
                              onClick={() => setPayUntilDate(opt.iso)}
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                payUntilDate === opt.iso
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                              }`}
                            >
                              {opt.label} (+{opt.offset}m)
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5 ml-auto">
                          <span className="text-[11px] text-zinc-500">Fecha primer cobro:</span>
                          <input
                            type="date"
                            value={payUntilDate}
                            onChange={(e) => setPayUntilDate(e.target.value)}
                            className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                      </div>
                      {paymentModality === 'one_time' && netPurchaseAfterDiscountMXN > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs">
                          <span className="text-zinc-500">
                            Cargo único diferido ({payUntilLabel || formatDateES(payUntilDate)})
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {formatMXN(netPurchaseAfterDiscountMXN)} el {formatDateES(payUntilDate)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* STEP 2: Combinable Accumulable Benefits (Checkboxes) */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    2. Beneficios acumulables (combinables con cualquier modalidad)
                  </div>
                </div>

                {autoAppliedRewardType &&
                  selectedAccount?.type === 'credit' &&
                  selectedAccount.rewardsProgram?.enabled && (
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300">
                      <Gift className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-500" />
                      <span>
                        <strong>Recompensa automática de {selectedAccount.name}:</strong> se prellenó{' '}
                        <span className="font-mono tabular-nums font-semibold">
                          {selectedAccount.rewardsProgram.ratePct}%
                        </span>{' '}
                        de{' '}
                        {autoAppliedRewardType === 'cashback'
                          ? 'Cashback'
                          : autoAppliedRewardType === 'points'
                            ? 'Puntos'
                            : 'Bonificación fija'}
                        . Puedes desmarcarlo o ajustarlo si esta compra no participa.
                      </span>
                    </div>
                  )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {/* Benefit A: Bank Bonus with Max Cap */}
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={enableBankBonus}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEnableBankBonus(checked);
                            if (!checked && autoAppliedRewardType === 'bank_bonus') {
                              prevAutoAppliedRewardRef.current = null;
                              setAutoAppliedRewardType(null);
                            }
                          }}
                          className="h-4 w-4 accent-emerald-600"
                        />
                        Bonificación bancaria (con tope)
                      </span>
                      {enableBankBonus && (
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          −{formatMXN(computedBankBonusMXN)}
                        </span>
                      )}
                    </label>
                    {enableBankBonus && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-0.5">
                            Bonificación (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={bankBonusPct}
                            onChange={(e) => setBankBonusPct(e.target.value)}
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-0.5">
                            Tope máximo ($ MXN)
                          </label>
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={bankBonusCapMXN}
                            onChange={(e) => setBankBonusCapMXN(e.target.value)}
                            placeholder="0 = sin tope"
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Benefit B: Cashback with optional cap */}
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={enableCashback}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEnableCashback(checked);
                            if (!checked && autoAppliedRewardType === 'cashback') {
                              prevAutoAppliedRewardRef.current = null;
                              setAutoAppliedRewardType(null);
                            }
                          }}
                          className="h-4 w-4 accent-emerald-600"
                        />
                        Cashback de tarjeta
                      </span>
                      {enableCashback && (
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          −{formatMXN(computedCashbackMXN)}
                        </span>
                      )}
                    </label>
                    {enableCashback && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-0.5">
                            Cashback (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={cashbackPct}
                            onChange={(e) => setCashbackPct(e.target.value)}
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-zinc-500 mb-0.5">
                            Tope opc. ($ MXN)
                          </label>
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={cashbackCapMXN}
                            onChange={(e) => setCashbackCapMXN(e.target.value)}
                            placeholder="0 = sin tope"
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Benefit C: Instant Discount ($ MXN or %) */}
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={enableDiscount}
                          onChange={(e) => setEnableDiscount(e.target.checked)}
                          className="h-4 w-4 accent-emerald-600"
                        />
                        Descuento inmediato
                      </span>
                      {enableDiscount && (
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          −{formatMXN(computedDiscountMXN)}
                        </span>
                      )}
                    </label>
                    {enableDiscount && (
                      <div className="flex items-center gap-2 pt-1">
                        <select
                          value={discountType}
                          onChange={(e) => setDiscountType(e.target.value as 'mxn' | 'pct')}
                          className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 text-xs font-medium"
                        >
                          <option value="mxn">$ MXN</option>
                          <option value="pct">%</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={discountInput}
                          onChange={(e) => setDiscountInput(e.target.value)}
                          placeholder={discountType === 'pct' ? 'Ej. 10' : 'Ej. 500'}
                          className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                        />
                      </div>
                    )}
                  </div>

                  {/* Benefit D: Points */}
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={enablePoints}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEnablePoints(checked);
                            if (!checked && autoAppliedRewardType === 'points') {
                              prevAutoAppliedRewardRef.current = null;
                              setAutoAppliedRewardType(null);
                            }
                          }}
                          className="h-4 w-4 accent-emerald-600"
                        />
                        Puntos de recompensa
                      </span>
                      {enablePoints && (
                        <span className="font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                          {(Number(pointsEarned) || 0).toLocaleString('es-MX')} pts
                        </span>
                      )}
                    </label>
                    {enablePoints && (
                      <div className="pt-1">
                        <input
                          type="number"
                          min="0"
                          value={pointsEarned}
                          onChange={(e) => {
                            setPointsManuallyEdited(true);
                            setPointsEarned(e.target.value);
                          }}
                          placeholder="Puntos estimados"
                          className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1 font-mono text-xs tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Reconciliation Status & Label when benefits exist */}
                {(totalExpectedBonusesMXN > 0 || enableDiscount || enablePoints || paymentModality !== 'one_time') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {totalExpectedBonusesMXN > 0 && (
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">
                          Estado de bonificación / cashback
                        </label>
                        <select
                          value={reconciliationStatus}
                          onChange={(e) =>
                            setReconciliationStatus(e.target.value as PromotionReconciliationStatus)
                          }
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 text-xs"
                        >
                          <option value="pending">Pendiente de abono por el banco</option>
                          <option value="credited">Ya abonada (restar del saldo de la tarjeta)</option>
                        </select>
                      </div>
                    )}
                    <div className={totalExpectedBonusesMXN > 0 ? '' : 'sm:col-span-2'}>
                      <label className="block text-[11px] text-zinc-500 mb-1">
                        Campaña / etiqueta (opcional)
                      </label>
                      <input
                        type="text"
                        value={promoLabel}
                        onChange={(e) => setPromoLabel(e.target.value)}
                        placeholder="Ej. Buen Fin 12 MSI + 15% bonificación"
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                {/* Live Cost & Net Benefit Strip */}
                {computedMXN > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-500">
                      <span>
                        Compra:{' '}
                        <strong className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                          {formatMXN(computedMXN)}
                        </strong>
                      </span>
                      {computedDiscountMXN > 0 && (
                        <span>
                          Desc:{' '}
                          <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            −{formatMXN(computedDiscountMXN)}
                          </strong>
                        </span>
                      )}
                      {(deferredPreview?.totalFinancialCostMXN ?? 0) > 0 && (
                        <span>
                          Costo fin:{' '}
                          <strong className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                            +{formatMXN(deferredPreview?.totalFinancialCostMXN ?? 0)}
                          </strong>
                        </span>
                      )}
                      {totalExpectedBonusesMXN > 0 && (
                        <span>
                          Bonif/CB:{' '}
                          <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            −{formatMXN(totalExpectedBonusesMXN)}
                          </strong>
                        </span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Costo neto est.: {formatMXN(estimatedNetPurchaseCostMXN)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Secondary Metadata: Merchant, Payment Method, Status, Tags, Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Comercio / Contraparte
              </label>
              <input
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="Ej. Amazon, Costco, CFE"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Método de pago
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Estado
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="confirmed">Confirmado (afecta saldos)</option>
                <option value="pending">Pendiente (en tránsito)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Etiquetas (separadas por coma)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Ej. deducible, trabajo, viaje"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {type !== 'adjustment' && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Notas
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Comentarios o folio de factura"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}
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
              className="rounded-lg kux-btn-primary px-5 py-2 text-sm font-medium whitespace-nowrap"
            >
              {editingTransaction ? 'Guardar cambios' : 'Registrar movimiento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
