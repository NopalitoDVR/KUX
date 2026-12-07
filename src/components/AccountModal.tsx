import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import {
  Account,
  AccountStatus,
  AccountType,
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
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { CURRENCIES, formatMXN, formatPct, generateId, getTodayISO, round2 } from '../utils/format';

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

  // Pre-existing MSI drafts on Credit Cards with initialDebt > 0
  const [initialMsiDrafts, setInitialMsiDrafts] = useState<InitialMsiDraft[]>([]);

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
  }, [open, editingAccount, defaultType, activeProfile.id, viewScope]);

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

  const draftedMsiRemainingTotalMXN = useMemo(() => {
    return round2(
      initialMsiDrafts.reduce((sum, item) => {
        if (item.amountMXN <= 0 || item.totalMonths <= 0 || item.remainingMonths <= 0) return sum;
        const rem =
          item.amountMode === 'total'
            ? round2((item.amountMXN / item.totalMonths) * item.remainingMonths)
            : round2(item.amountMXN);
        return sum + rem;
      }, 0)
    );
  }, [initialMsiDrafts]);

  const totalDeclaredInitialMsiMXN = round2(existingPreMsiTotalMXN + draftedMsiRemainingTotalMXN);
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
    setInitialMsiDrafts((prev) => [
      ...prev,
      {
        id: generateId('imsi'),
        description: '',
        amountMXN: 0,
        amountMode: 'remaining',
        totalMonths: 12,
        remainingMonths: 6,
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
        return next;
      })
    );
  };

  const removeInitialMsiRow = (id: string) => {
    setInitialMsiDrafts((prev) => prev.filter((r) => r.id !== id));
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

      const validMsiDrafts = initialMsiDrafts.filter(
        (d) => d.description.trim() && d.amountMXN > 0 && d.totalMonths >= 1 && d.remainingMonths >= 1
      );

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
        status,
        notes: notes.trim(),
      };

      if (editingAccount) {
        updateAccount(
          { ...payload, id: editingAccount.id, createdAt: editingAccount.createdAt },
          validMsiDrafts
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

              {/* Desglose de Deuda Inicial con MSI Previos */}
              {effectiveInitialDebtMXN > 0 && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#09090B]/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-emerald-500 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Desglose de deuda inicial: MSI previos vs saldo revolvente
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Captura compras a MSI que ya traías antes de usar KUX. Se crearán en MSI y
                          Promociones sin duplicar tu deuda total.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={addInitialMsiRow}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Agregar compras previas a MSI
                    </button>
                  </div>

                  {initialMsiDrafts.length > 0 && (
                    <div className="space-y-2.5">
                      {initialMsiDrafts.map((row) => (
                        <div
                          key={row.id}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={row.description}
                              onChange={(e) =>
                                updateInitialMsiRow(row.id, { description: e.target.value })
                              }
                              placeholder="Concepto (ej. Laptop, Seguro auto, Refrigerador)"
                              className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => removeInitialMsiRow(row.id)}
                              aria-label="Quitar MSI previo"
                              className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1">
                                Tipo de monto
                              </label>
                              <select
                                value={row.amountMode ?? 'remaining'}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, {
                                    amountMode: e.target.value as 'remaining' | 'total',
                                  })
                                }
                                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                              >
                                <option value="remaining">Saldo pendiente</option>
                                <option value="total">Monto total original</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1">
                                {row.amountMode === 'total'
                                  ? 'Monto total (MXN)'
                                  : 'Saldo pendiente (MXN)'}
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.amountMXN || ''}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, {
                                    amountMXN: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                placeholder="0.00"
                                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1">
                                Mensualidades totales
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={row.totalMonths}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, {
                                    totalMonths: Math.max(1, Math.round(Number(e.target.value) || 1)),
                                  })
                                }
                                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1">
                                Restantes
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={row.totalMonths}
                                value={row.remainingMonths}
                                onChange={(e) =>
                                  updateInitialMsiRow(row.id, {
                                    remainingMonths: Math.max(
                                      1,
                                      Math.min(
                                        row.totalMonths,
                                        Math.round(Number(e.target.value) || 1)
                                      )
                                    ),
                                  })
                                }
                                className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Live Separation Readout */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                    <div>
                      <span className="text-zinc-500 block">Deuda inicial total</span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(effectiveInitialDebtMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">MSI previos</span>
                      <span className="font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                        {formatMXN(totalDeclaredInitialMsiMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">Saldo revolvente</span>
                      <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                        {formatMXN(resultingRevolvingInitialMXN)}
                      </span>
                    </div>
                  </div>
                  {totalDeclaredInitialMsiMXN > effectiveInitialDebtMXN && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Nota: Los MSI previos superan la deuda inicial declarada; KUX nunca duplicará
                      la deuda total y ajustará el revolvente en $0.00.
                    </p>
                  )}
                </div>
              )}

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
