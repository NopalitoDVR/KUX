import React, { useMemo, useState } from 'react';
import {
  Plus,
  CheckCircle2,
  XCircle,
  CalendarClock,
  AlertTriangle,
  BellRing,
  Clock,
  Edit3,
  Trash2,
  Power,
  GitBranch,
  ShieldAlert,
  RotateCcw,
  RefreshCw,
  X,
  CalendarDays,
} from 'lucide-react';
import {
  AutomationFrequency,
  AutomationKind,
  AutomationRule,
  BusinessDayRule,
  CurrencyCode,
  OccurrenceStatus,
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  AUTOMATION_KIND_META,
  BUSINESS_DAY_RULE_LABELS,
  FREQUENCY_LABELS,
  OCCURRENCE_STATUS_LABELS,
  previewNextRuleDates,
  ResolvedOccurrence,
  resolveOccurrencesInRange,
} from '../engine/automations';
import {
  formatISOParts,
  getDaysInMonth,
  getMexicoCityTodayISO,
} from '../engine/businessDays';
import {
  CURRENCIES,
  formatCurrency,
  formatDateES,
  formatMXN,
  MONTHS_FULL_ES,
  PAYMENT_METHODS,
} from '../utils/format';

const KIND_LIST: AutomationKind[] = [
  'payroll',
  'recurring_income',
  'rent',
  'utilities',
  'tuition',
  'insurance',
  'subscription',
  'loan',
  'card_payment',
  'investment_contribution',
  'scheduled_savings',
  'custom_expense',
];

const FREQUENCY_LIST: AutomationFrequency[] = [
  'daily',
  'weekly',
  'every_14_days',
  'biweekly_15_last',
  'monthly',
  'bimonthly',
  'quarterly',
  'semiannual',
  'annual',
  'custom',
];

export const AutomationsPage: React.FC = () => {
  const {
    db,
    automationAlerts,
    addAutomation,
    updateAutomation,
    deleteAutomation,
    confirmOccurrence,
    skipOccurrence,
    moveOccurrence,
    resetOccurrence,
    addHoliday,
    updateHoliday,
    deleteHoliday,
    seedOfficialHolidaysForYear,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<'occurrences' | 'rules' | 'holidays'>('occurrences');
  const [statusFilter, setStatusFilter] = useState<'all' | OccurrenceStatus>('all');

  // Rule Create/Edit Modal state
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);

  const [kind, setKind] = useState<AutomationKind>('rent');
  const [name, setName] = useState('');
  const [txType, setTxType] = useState<AutomationRule['type']>('expense');
  const [amountOriginal, setAmountOriginal] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('MXN');
  const [categoryId, setCategoryId] = useState('cat-housing');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [frequency, setFrequency] = useState<AutomationFrequency>('monthly');
  const [customIntervalValue, setCustomIntervalValue] = useState('10');
  const [customIntervalUnit, setCustomIntervalUnit] = useState<'days' | 'months'>('days');
  const [startDate, setStartDate] = useState(getMexicoCityTodayISO());
  const [endDate, setEndDate] = useState('');
  const [businessDayRule, setBusinessDayRule] = useState<BusinessDayRule>('previous_business_day');
  const [dependsOnRuleId, setDependsOnRuleId] = useState('');
  const [autoTriggerOnParentConfirm, setAutoTriggerOnParentConfirm] = useState(false);
  const [requireSufficientBalance, setRequireSufficientBalance] = useState(true);
  const [merchant, setMerchant] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Transferencia SPEI');
  const [notes, setNotes] = useState('');

  // Single-Occurrence Move Modal state
  const [movingOcc, setMovingOcc] = useState<ResolvedOccurrence | null>(null);
  const [moveTargetDate, setMoveTargetDate] = useState('');

  // Holidays state
  const [newHolidayDate, setNewHolidayDate] = useState(`${db.settings.selectedYear}-04-02`);
  const [newHolidayName, setNewHolidayName] = useState('');
  const [holidayYearFilter, setHolidayYearFilter] = useState<number>(db.settings.selectedYear);

  const accountMap = useMemo(() => new Map(db.accounts.map((a) => [a.id, a])), [db.accounts]);
  const ruleMap = useMemo(() => new Map(db.automations.map((r) => [r.id, r])), [db.automations]);

  // Period range for Occurrences tab (synced with global periodMode + selectedYear + selectedMonth!)
  const periodRange = useMemo(() => {
    const y = db.settings.selectedYear;
    if (db.settings.periodMode === 'monthly') {
      const m1 = db.settings.selectedMonth + 1;
      return {
        start: formatISOParts(y, m1, 1),
        end: formatISOParts(y, m1, getDaysInMonth(y, m1)),
        label: `${MONTHS_FULL_ES[db.settings.selectedMonth]} ${y}`,
      };
    }
    return {
      start: `${y}-01-01`,
      end: `${y}-12-31`,
      label: `Año ${y}`,
    };
  }, [db.settings.selectedYear, db.settings.selectedMonth, db.settings.periodMode]);

  const occurrences = useMemo(() => {
    const all = resolveOccurrencesInRange(db, periodRange.start, periodRange.end);
    if (statusFilter === 'all') return all;
    return all.filter((o) => o.status === statusFilter);
  }, [db, periodRange, statusFilter]);

  const occurrenceCounts = useMemo(() => {
    const all = resolveOccurrencesInRange(db, periodRange.start, periodRange.end);
    return {
      total: all.length,
      pending: all.filter((o) => o.status === 'pending').length,
      scheduled: all.filter((o) => o.status === 'scheduled').length,
      confirmed: all.filter((o) => o.status === 'confirmed').length,
      skipped: all.filter((o) => o.status === 'skipped').length,
      failed: all.filter((o) => o.status === 'failed').length,
    };
  }, [db, periodRange]);

  const filteredHolidays = useMemo(
    () =>
      db.holidays
        .filter((h) => h.date.startsWith(String(holidayYearFilter)))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [db.holidays, holidayYearFilter]
  );

  // Live next 5 dates preview inside Rule Modal
  const draftPreviewDates = useMemo(() => {
    if (!ruleModalOpen || !startDate) return [];
    const draftRule: AutomationRule = {
      id: 'preview',
      name: name || 'Preview',
      kind,
      type: txType,
      amountOriginal: Number(amountOriginal) || 0,
      currency,
      categoryId,
      accountId,
      toAccountId: toAccountId || undefined,
      frequency,
      customIntervalValue: Number(customIntervalValue) || 1,
      customIntervalUnit,
      dayOfMonth: Number(startDate.slice(8, 10)) || 1,
      startDate,
      endDate: endDate || undefined,
      nextRunDate: startDate,
      businessDayRule,
      active: true,
      merchant,
      paymentMethod,
      notes,
    };
    return previewNextRuleDates(draftRule, db.holidays, 5);
  }, [
    ruleModalOpen,
    name,
    kind,
    txType,
    amountOriginal,
    currency,
    categoryId,
    accountId,
    toAccountId,
    frequency,
    customIntervalValue,
    customIntervalUnit,
    startDate,
    endDate,
    businessDayRule,
    merchant,
    paymentMethod,
    notes,
    db.holidays,
  ]);

  const openNewRule = () => {
    const today = getMexicoCityTodayISO();
    const defaultKind: AutomationKind = 'rent';
    const meta = AUTOMATION_KIND_META[defaultKind];
    setEditingRule(null);
    setKind(defaultKind);
    setName('');
    setTxType(meta.defaultTxType);
    setAmountOriginal('');
    setCurrency('MXN');
    setCategoryId(meta.defaultCategoryId);
    setAccountId(db.accounts[0]?.id ?? '');
    setToAccountId(db.accounts[1]?.id ?? '');
    setFrequency('monthly');
    setCustomIntervalValue('10');
    setCustomIntervalUnit('days');
    setStartDate(today);
    setEndDate('');
    setBusinessDayRule('previous_business_day');
    setDependsOnRuleId('');
    setAutoTriggerOnParentConfirm(false);
    setRequireSufficientBalance(true);
    setMerchant('');
    setPaymentMethod(meta.defaultPaymentMethod);
    setNotes('');
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: AutomationRule) => {
    setEditingRule(rule);
    setKind(rule.kind);
    setName(rule.name);
    setTxType(rule.type);
    setAmountOriginal(String(rule.amountOriginal));
    setCurrency(rule.currency);
    setCategoryId(rule.categoryId);
    setAccountId(rule.accountId);
    setToAccountId(rule.toAccountId ?? '');
    setFrequency(rule.frequency);
    setCustomIntervalValue(String(rule.customIntervalValue ?? 10));
    setCustomIntervalUnit(rule.customIntervalUnit ?? 'days');
    setStartDate(rule.startDate || rule.nextRunDate);
    setEndDate(rule.endDate ?? '');
    setBusinessDayRule(rule.businessDayRule);
    setDependsOnRuleId(rule.dependsOnRuleId ?? '');
    setAutoTriggerOnParentConfirm(Boolean(rule.autoTriggerOnParentConfirm));
    setRequireSufficientBalance(Boolean(rule.requireSufficientBalance));
    setMerchant(rule.merchant);
    setPaymentMethod(rule.paymentMethod);
    setNotes(rule.notes);
    setRuleModalOpen(true);
  };

  const handleKindChange = (nextKind: AutomationKind) => {
    setKind(nextKind);
    const meta = AUTOMATION_KIND_META[nextKind];
    setTxType(meta.defaultTxType);
    setCategoryId(meta.defaultCategoryId);
    setPaymentMethod(meta.defaultPaymentMethod);
    if (nextKind === 'payroll') {
      setFrequency('biweekly_15_last');
      setBusinessDayRule('previous_business_day');
      setRequireSufficientBalance(false);
    }
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amountOriginal);
    if (!name.trim() || !Number.isFinite(amt) || amt <= 0 || !accountId) return;
    const needsDest =
      txType === 'transfer' || txType === 'card_payment' || txType === 'investment';

    const payload: Omit<AutomationRule, 'id'> = {
      name: name.trim(),
      kind,
      type: txType,
      amountOriginal: amt,
      currency,
      categoryId,
      accountId,
      toAccountId: needsDest ? toAccountId || undefined : undefined,
      frequency,
      customIntervalValue:
        frequency === 'custom' ? Math.max(1, Math.round(Number(customIntervalValue) || 1)) : undefined,
      customIntervalUnit: frequency === 'custom' ? customIntervalUnit : undefined,
      dayOfMonth: Number(startDate.slice(8, 10)) || 1,
      startDate,
      endDate: endDate || undefined,
      nextRunDate: startDate,
      businessDayRule,
      dependsOnRuleId: dependsOnRuleId || undefined,
      autoTriggerOnParentConfirm: dependsOnRuleId ? autoTriggerOnParentConfirm : false,
      requireSufficientBalance: txType !== 'income' ? requireSufficientBalance : false,
      active: editingRule ? editingRule.active : true,
      merchant: merchant.trim(),
      paymentMethod,
      notes: notes.trim(),
      lastRunDate: editingRule?.lastRunDate,
    };

    if (editingRule) {
      updateAutomation({ ...payload, id: editingRule.id });
    } else {
      addAutomation(payload);
    }
    setRuleModalOpen(false);
  };

  const handleConfirmMove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!movingOcc || !moveTargetDate) return;
    moveOccurrence(movingOcc.ruleId, movingOcc.originalDate, moveTargetDate);
    setMovingOcc(null);
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolidayDate || !newHolidayName.trim()) return;
    addHoliday({
      date: newHolidayDate,
      name: newHolidayName.trim(),
      official: false,
      active: true,
    });
    setNewHolidayName('');
  };

  const renderAlertTag = (occ: ResolvedOccurrence) => {
    if (occ.alertBucket === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
          <AlertTriangle className="h-3.5 w-3.5" />
          Vencido ({Math.abs(occ.daysUntil)}d)
        </span>
      );
    }
    if (occ.alertBucket === 'today') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
          <BellRing className="h-3.5 w-3.5" />
          Hoy
        </span>
      );
    }
    if (occ.alertBucket === 'tomorrow') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400">
          <Clock className="h-3.5 w-3.5" />
          Mañana (1d)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
        <CalendarClock className="h-3.5 w-3.5" />
        En {occ.daysUntil} días
      </span>
    );
  };

  const renderStatusText = (occ: ResolvedOccurrence) => {
    const label = OCCURRENCE_STATUS_LABELS[occ.status];
    if (occ.status === 'confirmed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" /> {label}
        </span>
      );
    }
    if (occ.status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
          <ShieldAlert className="h-3.5 w-3.5" /> {label}
        </span>
      );
    }
    if (occ.status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          <Clock className="h-3.5 w-3.5" /> {label}
        </span>
      );
    }
    if (occ.status === 'skipped') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400">
          <XCircle className="h-3.5 w-3.5" /> {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
        <CalendarClock className="h-3.5 w-3.5" /> {label}
      </span>
    );
  };

  const needsDestination =
    txType === 'transfer' || txType === 'card_payment' || txType === 'investment';

  return (
    <div className="space-y-6">
      {/* Visual Alerts Panel (Overdue, Today, 1 Day, 3 Days) */}
      {automationAlerts.length > 0 && (
        <section className="rounded-xl border border-amber-500/35 bg-amber-500/[0.06] dark:bg-amber-500/[0.05] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Alertas de confirmación ({automationAlerts.length}) — Hora CDMX
              </h2>
            </div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Vencidos, hoy, mañana y próximos 3 días · No modifican saldos hasta confirmar
            </span>
          </div>

          <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            {automationAlerts.map((occ) => (
              <div
                key={occ.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderAlertTag(occ)}
                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {occ.rule.name}
                    </span>
                    {occ.waitingOnParent && (
                      <span className="text-xs text-amber-600 dark:text-amber-400">
                        · Esperando confirmación de{' '}
                        {ruleMap.get(occ.rule.dependsOnRuleId ?? '')?.name ?? 'regla padre'}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    {AUTOMATION_KIND_META[occ.rule.kind]?.label} ·{' '}
                    {accountMap.get(occ.rule.accountId)?.name ?? 'Cuenta'} · Fecha efectiva{' '}
                    <span className="font-mono tabular-nums">{formatDateES(occ.effectiveDate)}</span>
                    {occ.adjustedFromOriginal && (
                      <span> (original: {formatDateES(occ.originalDate)})</span>
                    )}
                  </div>
                  {occ.failureReason && (
                    <div className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {occ.failureReason}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100 mr-1">
                    {formatMXN(occ.amountMXN)}
                  </span>
                  <button
                    type="button"
                    onClick={() => confirmOccurrence(occ.ruleId, occ.originalDate)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    {occ.status === 'failed' ? 'Reintentar' : 'Confirmar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMovingOcc(occ);
                      setMoveTargetDate(occ.effectiveDate);
                    }}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                  >
                    Mover
                  </button>
                  <button
                    type="button"
                    onClick={() => skipOccurrence(occ.ruleId, occ.originalDate)}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                  >
                    Omitir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Top Tabs & Primary Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setActiveTab('occurrences')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'occurrences'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Ocurrencias ({periodRange.label})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'rules'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Reglas y dependencias ({db.automations.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('holidays')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'holidays'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Días festivos México ({db.holidays.filter((h) => h.active).length})
          </button>
        </div>

        <button
          type="button"
          onClick={openNewRule}
          disabled={db.accounts.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> Nueva automatización
        </button>
      </div>

      {/* TAB 1: OCCURRENCES LEDGER */}
      {activeTab === 'occurrences' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: `Todas (${occurrenceCounts.total})` },
                  { id: 'pending', label: `Pendientes (${occurrenceCounts.pending})` },
                  { id: 'scheduled', label: `Programadas (${occurrenceCounts.scheduled})` },
                  { id: 'confirmed', label: `Confirmadas (${occurrenceCounts.confirmed})` },
                  { id: 'skipped', label: `Omitidas (${occurrenceCounts.skipped})` },
                  { id: 'failed', label: `Fallidas (${occurrenceCounts.failed})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-zinc-500">
              Solo las ocurrencias Confirmadas impactan tus saldos reales (idempotencia estricta)
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            {occurrences.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  No hay ocurrencias en {periodRange.label}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Programa nóminas, rentas, servicios, pagos de tarjetas o ahorros automáticos, o
                  cambia el filtro de mes/año en la barra superior.
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Fecha efectiva</th>
                    <th className="px-4 py-3 font-medium">Automatización y cuenta</th>
                    <th className="px-4 py-3 font-medium">Regla hábil / Dependencia</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 font-medium text-right">Importe (MXN)</th>
                    <th className="px-4 py-3 font-medium text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                  {occurrences.map((occ) => {
                    const parentName = occ.rule.dependsOnRuleId
                      ? ruleMap.get(occ.rule.dependsOnRuleId)?.name
                      : null;
                    return (
                      <tr
                        key={occ.id}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatDateES(occ.effectiveDate)}
                          </div>
                          {occ.adjustedFromOriginal && (
                            <div className="font-mono text-[11px] tabular-nums text-zinc-500">
                              {occ.isOverriddenDate ? 'Movida' : 'Hábil'} · orig.{' '}
                              {formatDateES(occ.originalDate)}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {occ.rule.name}
                          </div>
                          <div className="text-xs text-zinc-500">
                            {AUTOMATION_KIND_META[occ.rule.kind]?.label} ·{' '}
                            {accountMap.get(occ.rule.accountId)?.name ?? 'Cuenta'}
                            {occ.rule.toAccountId
                              ? ` → ${accountMap.get(occ.rule.toAccountId)?.name ?? ''}`
                              : ''}
                          </div>
                          {occ.failureReason && (
                            <div className="mt-0.5 text-xs text-red-600 dark:text-red-400">
                              {occ.failureReason}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 text-xs text-zinc-500">
                          <div>{BUSINESS_DAY_RULE_LABELS[occ.rule.businessDayRule]}</div>
                          {parentName && (
                            <div className="mt-0.5 flex items-center gap-1 text-zinc-600 dark:text-zinc-400">
                              <GitBranch className="h-3 w-3 shrink-0" />
                              <span>
                                Depende de {parentName}
                                {occ.rule.autoTriggerOnParentConfirm ? ' (auto)' : ''}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">{renderStatusText(occ)}</td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {occ.rule.type === 'income' ? '+' : ''}
                            {formatMXN(occ.amountMXN)}
                          </div>
                          {occ.currency !== 'MXN' && (
                            <div className="font-mono text-[11px] text-zinc-500">
                              {formatCurrency(occ.amountOriginal, occ.currency)}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {occ.status === 'confirmed' ? (
                            <span className="text-xs text-zinc-500">Asentado en libro</span>
                          ) : occ.status === 'skipped' ? (
                            <button
                              type="button"
                              onClick={() => resetOccurrence(occ.ruleId, occ.originalDate)}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <RotateCcw className="h-3 w-3" /> Restaurar
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => confirmOccurrence(occ.ruleId, occ.originalDate)}
                                className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                              >
                                {occ.status === 'failed' ? 'Reintentar' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMovingOcc(occ);
                                  setMoveTargetDate(occ.effectiveDate);
                                }}
                                className="rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                Mover
                              </button>
                              <button
                                type="button"
                                onClick={() => skipOccurrence(occ.ruleId, occ.originalDate)}
                                className="rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                Omitir
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: RULES & DEPENDENCIES */}
      {activeTab === 'rules' && (
        <section className="space-y-4">
          {db.automations.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Sin reglas de automatización configuradas
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Crea reglas para nómina, renta, servicios, colegiaturas, seguros, suscripciones,
                préstamos, pagos de tarjetas o ahorro programado.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {db.automations.map((rule) => {
                const parent = rule.dependsOnRuleId ? ruleMap.get(rule.dependsOnRuleId) : null;
                const fx = db.exchangeRates[rule.currency] ?? 1;
                const eqMXN = rule.amountOriginal * fx;
                return (
                  <div
                    key={rule.id}
                    className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3 ${
                      rule.active ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {rule.name}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {AUTOMATION_KIND_META[rule.kind]?.label} ·{' '}
                          {FREQUENCY_LABELS[rule.frequency]}
                          {rule.frequency === 'custom' && rule.customIntervalValue
                            ? ` (cada ${rule.customIntervalValue} ${
                                rule.customIntervalUnit === 'months' ? 'meses' : 'días'
                              })`
                            : ''}{' '}
                          · {rule.active ? 'Activa' : 'Pausada'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(eqMXN)}
                        </div>
                        {rule.currency !== 'MXN' && (
                          <div className="font-mono text-[11px] text-zinc-500">
                            {formatCurrency(rule.amountOriginal, rule.currency)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400">
                      <div>
                        Cuenta: <strong className="text-zinc-900 dark:text-zinc-100">{accountMap.get(rule.accountId)?.name ?? '—'}</strong>
                        {rule.toAccountId
                          ? ` → ${accountMap.get(rule.toAccountId)?.name ?? '—'}`
                          : ''}
                      </div>
                      <div>Día hábil: {BUSINESS_DAY_RULE_LABELS[rule.businessDayRule]}</div>
                      <div>Inicio: {formatDateES(rule.startDate)}</div>
                      <div>
                        Saldo suficiente:{' '}
                        {rule.requireSufficientBalance ? 'Requerido' : 'No restringido'}
                      </div>
                    </div>

                    {parent && (
                      <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-1">
                        <GitBranch className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Depende de <strong>{parent.name}</strong>
                          {rule.autoTriggerOnParentConfirm
                            ? ' · Se dispara automáticamente al confirmar el padre'
                            : ' · Se habilita al confirmar el padre'}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80">
                      <button
                        type="button"
                        onClick={() => openEditRule(rule)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAutomation({ ...rule, active: !rule.active })}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <Power className="h-3.5 w-3.5" /> {rule.active ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAutomation(rule.id)}
                        aria-label="Eliminar automatización"
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: EDITABLE MEXICO HOLIDAYS CATALOG */}
      {activeTab === 'holidays' && (
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Catálogo de días festivos de México (America/Mexico_City)
              </h3>
              <p className="text-xs text-zinc-500">
                El motor de días hábiles contempla sábados, domingos, años bisiestos y los días
                festivos activos de este catálogo.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={holidayYearFilter}
                onChange={(e) => setHolidayYearFilter(Number(e.target.value))}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-1.5 font-mono text-xs tabular-nums"
              >
                {[
                  db.settings.selectedYear - 1,
                  db.settings.selectedYear,
                  db.settings.selectedYear + 1,
                  db.settings.selectedYear + 2,
                ].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => seedOfficialHolidaysForYear(holidayYearFilter)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Sincronizar oficiales {holidayYearFilter}
              </button>
            </div>
          </div>

          <form onSubmit={handleAddHoliday} className="flex flex-wrap items-center gap-2.5">
            <input
              type="date"
              value={newHolidayDate}
              onChange={(e) => setNewHolidayDate(e.target.value)}
              required
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
            />
            <input
              type="text"
              value={newHolidayName}
              onChange={(e) => setNewHolidayName(e.target.value)}
              placeholder="Ej. Jueves Santo, Día del Empleado Bancario (12 dic)"
              required
              className="flex-1 min-w-[220px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" /> Agregar día inhábil
            </button>
          </form>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 border-t border-zinc-200 dark:border-zinc-800">
            {filteredHolidays.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                No hay días festivos registrados para {holidayYearFilter}. Haz clic en "Sincronizar
                oficiales {holidayYearFilter}".
              </div>
            ) : (
              filteredHolidays.map((hol) => (
                <div
                  key={hol.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400 shrink-0">
                      {formatDateES(hol.date)}
                    </span>
                    <span
                      className={`font-medium truncate ${
                        hol.active
                          ? 'text-zinc-900 dark:text-zinc-100'
                          : 'text-zinc-400 line-through'
                      }`}
                    >
                      {hol.name}
                    </span>
                    <span className="text-zinc-500 shrink-0">
                      · {hol.official ? 'Oficial LFT' : 'Personalizado'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateHoliday({ ...hol, active: !hol.active })}
                      className={`text-xs font-medium ${
                        hol.active
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {hol.active ? 'Activo' : 'Inactivo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHoliday(hol.id)}
                      aria-label="Eliminar festivo"
                      className="rounded p-1 text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* CREATE / EDIT AUTOMATION RULE MODAL */}
      {ruleModalOpen && (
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
                  {editingRule ? `Editar automatización: ${editingRule.name}` : 'Nueva automatización financiera'}
                </h3>
                <p className="text-xs text-zinc-500">
                  Motor de días hábiles CDMX · Dependencias encadenadas · Idempotencia estricta
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo de automatización
                  </label>
                  <select
                    value={kind}
                    onChange={(e) => handleKindChange(e.target.value as AutomationKind)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {KIND_LIST.map((k) => (
                      <option key={k} value={k}>
                        {AUTOMATION_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nombre descriptivo
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Nómina Quincenal, Renta Depto, Seguro Auto"
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Movimiento contable
                  </label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as AutomationRule['type'])}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                  >
                    <option value="income">Ingreso</option>
                    <option value="expense">Gasto</option>
                    <option value="card_payment">Pago de tarjeta</option>
                    <option value="investment">Aportación inversión</option>
                    <option value="transfer">Transferencia / Ahorro</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Importe
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amountOriginal}
                    onChange={(e) => setAmountOriginal(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Moneda
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Frequency & Business Day Toggle Switch */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Frecuencia
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as AutomationFrequency)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {FREQUENCY_LIST.map((f) => (
                      <option key={f} value={f}>
                        {FREQUENCY_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Clear direct switch toggle for Previous Business Day (available on all frequencies) */}
                <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Ejecutar en día hábil anterior
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Si cae en sábado, domingo o festivo oficial de México, se recorre
                      automáticamente al viernes o día hábil inmediato anterior
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={businessDayRule === 'previous_business_day'}
                    aria-label="Ejecutar en día hábil anterior"
                    onClick={() =>
                      setBusinessDayRule((prev) =>
                        prev === 'previous_business_day' ? 'exact' : 'previous_business_day'
                      )
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                      businessDayRule === 'previous_business_day'
                        ? 'bg-emerald-600'
                        : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        businessDayRule === 'previous_business_day'
                          ? 'translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {frequency === 'custom' && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Cada cuánto (valor)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={customIntervalValue}
                      onChange={(e) => setCustomIntervalValue(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Unidad
                    </label>
                    <select
                      value={customIntervalUnit}
                      onChange={(e) => setCustomIntervalUnit(e.target.value as 'days' | 'months')}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                    >
                      <option value="days">Días</option>
                      <option value="months">Meses</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Fecha de inicio
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Fecha fin (opcional)
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Define el rango de vigencia de la automatización. Si dejas la fecha fin vacía, se
                  repetirá indefinidamente.
                </p>
              </div>

              {/* Accounts & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Cuenta origen
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                  >
                    {db.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                {needsDestination ? (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Cuenta destino
                    </label>
                    <select
                      value={toAccountId}
                      onChange={(e) => setToAccountId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                    >
                      <option value="">Selecciona destino...</option>
                      {db.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Categoría
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                    >
                      {db.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Dependencies & Balance Condition */}
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-4 space-y-3">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Dependencias y condiciones de ejecución
                </div>
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">
                    Depende de otra automatización (opcional, ej. Nómina)
                  </label>
                  <select
                    value={dependsOnRuleId}
                    onChange={(e) => setDependsOnRuleId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 text-xs"
                  >
                    <option value="">Sin dependencia (independiente)</option>
                    {db.automations
                      .filter((r) => r.id !== editingRule?.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({AUTOMATION_KIND_META[r.kind]?.label})
                        </option>
                      ))}
                  </select>
                </div>

                {dependsOnRuleId && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoTriggerOnParentConfirm}
                      onChange={(e) => setAutoTriggerOnParentConfirm(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    Disparar y confirmar automáticamente cuando se confirme la automatización padre
                  </label>
                )}

                {txType !== 'income' && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireSufficientBalance}
                      onChange={(e) => setRequireSufficientBalance(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    Solo ejecutar si hay saldo suficiente en la cuenta de débito origen
                  </label>
                )}
              </div>

              {/* Live Next-5 Dates Preview */}
              {draftPreviewDates.length > 0 && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    <CalendarDays className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Próximas 5 fechas calculadas (zona horaria CDMX)</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                    {draftPreviewDates.map((d) => (
                      <span key={d.originalDate} className="text-zinc-800 dark:text-zinc-200">
                        {formatDateES(d.effectiveDate)}
                        {d.shifted && (
                          <span className="text-amber-600 dark:text-amber-400">
                            {' '}
                            (ajustada del {d.originalDate.slice(8, 10)}/{d.originalDate.slice(5, 7)})
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Comercio / Beneficiario
                  </label>
                  <input
                    type="text"
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    placeholder="Ej. CFE, Colegio, Inmobiliaria"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Método de pago
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-xs"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  {editingRule ? 'Guardar cambios' : 'Programar automatización'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SINGLE-OCCURRENCE MOVE MODAL */}
      {movingOcc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  Mover una sola ocurrencia
                </h3>
                <p className="text-xs text-zinc-500 truncate">
                  {movingOcc.rule.name} · El resto de la regla permanece intacto
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMovingOcc(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmMove} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Nueva fecha para esta ocurrencia
                  </label>
                  <input
                    type="date"
                    value={moveTargetDate}
                    onChange={(e) => setMoveTargetDate(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>
              {/* Fixed Footer */}
              <div className="shrink-0 flex justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setMovingOcc(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-3.5 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Guardar nueva fecha
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
