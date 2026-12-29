import React, { useMemo, useState } from 'react';
import {
  Plus,
  CreditCard,
  Wallet,
  Landmark,
  Banknote,
  Edit3,
  Trash2,
  SlidersHorizontal,
  ArrowRightLeft,
  Sparkles,
} from 'lucide-react';
import {
  Account,
  AccountType,
  DebitAccount,
  InvestmentAccount,
  LoanAccount,
} from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN, computeInvestmentBreakdown } from '../engine/accounting';
import { computeCreditCardSummary, CreditCardSummary } from '../engine/creditCard';
import { formatDateES, formatMXN, formatPct, MONTHS_FULL_ES, round2 } from '../utils/format';
import { OwnerTag } from '../components/ProfileAvatar';

interface AccountsPageProps {
  onNewAccount: (defaultType?: AccountType) => void;
  onEditAccount: (account: Account) => void;
  onDeleteAccount: (account: Account) => void;
  onPayCard: (summary: CreditCardSummary) => void;
  onPrepayPromo?: (cardId: string) => void;
  onCashWithdrawal?: (accountId?: string) => void;
  onPayLoan?: (loan: LoanAccount) => void;
  onAdjustAccount: (account: Account) => void;
}

const COMPOUNDING_LABELS: Record<string, string> = {
  daily: 'Diaria',
  weekly: 'Semanal',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
  maturity: 'Al vencimiento',
};

const LOAN_FREQ_LABELS: Record<string, string> = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
};

const STATUS_LABELS: Record<string, string> = {
  active: 'Activa',
  frozen: 'Congelada',
  closed: 'Cerrada',
  matured: 'Vencida',
};

export const AccountsPage: React.FC<AccountsPageProps> = ({
  onNewAccount,
  onEditAccount,
  onDeleteAccount,
  onPayCard,
  onPrepayPromo,
  onCashWithdrawal,
  onPayLoan,
  onAdjustAccount,
}) => {
  const { db, profileMap, setCardAnnualFeeStatus } = useFinance();
  const [filterType, setFilterType] = useState<'all' | AccountType>('all');

  const creditSummaries = useMemo(() => {
    return db.accounts
      .filter((a) => a.type === 'credit')
      .map((c) => computeCreditCardSummary(c, db.transactions, db.installmentPlans));
  }, [db.accounts, db.transactions, db.installmentPlans]);

  const loanAccounts = useMemo(
    () => db.accounts.filter((a): a is LoanAccount => a.type === 'loan'),
    [db.accounts]
  );

  const debitAccounts = useMemo(
    () => db.accounts.filter((a): a is DebitAccount => a.type === 'debit'),
    [db.accounts]
  );

  const investmentAccounts = useMemo(
    () => db.accounts.filter((a): a is InvestmentAccount => a.type === 'investment'),
    [db.accounts]
  );

  const totalDebit = debitAccounts.reduce(
    (sum, a) => sum + computeAccountBalanceMXN(a, db.transactions),
    0
  );
  const totalCardDebt = creditSummaries.reduce((sum, c) => sum + c.usedBalanceMXN, 0);
  const totalLoanDebt = loanAccounts.reduce(
    (sum, l) => sum + Math.max(0, computeAccountBalanceMXN(l, db.transactions)),
    0
  );
  const totalDebt = round2(totalCardDebt + totalLoanDebt);
  const totalLimit = round2(
    creditSummaries.reduce((sum, c) => sum + c.creditLimitMXN, 0) +
      loanAccounts.reduce((sum, l) => sum + round2(l.creditLimit * l.initialExchangeRate), 0)
  );
  const totalInvested = investmentAccounts.reduce(
    (sum, a) => sum + computeInvestmentBreakdown(a, db.transactions).totalValueMXN,
    0
  );

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex max-w-full overflow-x-auto items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          {(
            [
              { id: 'all', label: `Todas (${db.accounts.length})` },
              { id: 'credit', label: `Tarjetas (${creditSummaries.length})` },
              { id: 'loan', label: `Créditos (${loanAccounts.length})` },
              { id: 'debit', label: `Débito (${debitAccounts.length})` },
              { id: 'investment', label: `Inversión (${investmentAccounts.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterType === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onCashWithdrawal && (debitAccounts.length > 0 || creditSummaries.length > 0) && (
            <button
              type="button"
              onClick={() => onCashWithdrawal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#121215] px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
            >
              <Banknote className="h-3.5 w-3.5 text-emerald-500" />
              Disponer efectivo
            </button>
          )}
          <button
            type="button"
            onClick={() => onNewAccount(filterType === 'all' ? 'debit' : filterType)}
            className="inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva cuenta o crédito
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Liquidez total en débito</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMXN(totalDebit)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Deuda tarjetas y créditos / Límite</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(totalDebt)}{' '}
            <span className="text-xs font-normal text-zinc-500">/ {formatMXN(totalLimit, true)}</span>
          </div>
          {totalLoanDebt > 0 && (
            <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
              Tarjetas {formatMXN(totalCardDebt, true)} · Préstamos {formatMXN(totalLoanDebt, true)}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Valor total en inversiones</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-600 dark:text-sky-400">
            {formatMXN(totalInvested)}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {db.accounts.length === 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Aún no hay cuentas configuradas
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Agrega tus tarjetas de crédito, créditos revolventes, cuentas de débito o inversiones
            para activar el motor de saldos y fechas de corte.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onNewAccount('debit')}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              + Cuenta débito
            </button>
            <button
              type="button"
              onClick={() => onNewAccount('credit')}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              + Tarjeta de crédito
            </button>
            <button
              type="button"
              onClick={() => onNewAccount('loan')}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              + Crédito revolvente / Préstamo
            </button>
            <button
              type="button"
              onClick={() => onNewAccount('investment')}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              + Cuenta inversión
            </button>
          </div>
        </div>
      )}

      {/* CREDIT CARDS SECTION (with full Credit Card Billing Engine + Net Payoff after Bonuses) */}
      {(filterType === 'all' || filterType === 'credit') && creditSummaries.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <CreditCard className="h-4 w-4 text-zinc-400" />
              Tarjetas de crédito — Motor de corte y pagos
            </h2>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {creditSummaries.map((cs) => {
              const barColor =
                cs.utilizationLevel === 'high'
                  ? 'bg-red-500'
                  : cs.utilizationLevel === 'moderate'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              const totalBonuses = round2(cs.pendingBonusesMXN + cs.creditedBonusesMXN);

              return (
                <div
                  key={cs.card.id}
                  className="min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4"
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                          {cs.card.name}
                        </span>
                        <OwnerTag profile={profileMap.get(cs.card.ownerId ?? '')} compact />
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {cs.card.bank} · {cs.card.currency} · {STATUS_LABELS[cs.card.status]} · Tasa{' '}
                        {cs.card.ordinaryAnnualRate}% · CAT {cs.card.cat}%
                      </div>
                      {cs.card.rewardsProgram?.enabled && (
                        <div className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Recompensas:{' '}
                          <span className="font-mono tabular-nums">
                            {cs.card.rewardsProgram.ratePct}%
                          </span>{' '}
                          {cs.card.rewardsProgram.benefitType === 'cashback'
                            ? 'Cashback'
                            : cs.card.rewardsProgram.benefitType === 'points'
                              ? 'Puntos'
                              : 'Bonificación fija'}
                          {cs.card.rewardsProgram.monthlyCapMXN && cs.card.rewardsProgram.monthlyCapMXN > 0
                            ? ` · Tope ${formatMXN(cs.card.rewardsProgram.monthlyCapMXN)}/mes`
                            : ''}
                          {' · '}
                          {cs.card.rewardsProgram.automationRule === 'all_purchases'
                            ? 'Auto en todas las compras'
                            : cs.card.rewardsProgram.automationRule === 'one_time_only'
                              ? 'Auto en 1 exhibición'
                              : 'Aplicación manual'}
                        </div>
                      )}
                      {cs.card.annualFee?.enabled && cs.card.annualFee.totalWithIVAMXN > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={
                              cs.activeAnnualFee?.isExempt
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : cs.activeAnnualFee?.affectsUsedBalance
                                  ? 'font-medium text-amber-600 dark:text-amber-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            Anualidad:{' '}
                            <span className="font-mono font-semibold tabular-nums">
                              {formatMXN(cs.card.annualFee.totalWithIVAMXN)}
                            </span>{' '}
                            <span className="text-zinc-500">
                              (
                              {cs.card.annualFee.includeIVA
                                ? `${formatMXN(cs.card.annualFee.amountWithoutIVAMXN)} + ${cs.card.annualFee.ivaPct}% IVA`
                                : 'sin IVA'}
                              {' · '}
                              {cs.activeAnnualFee?.isExempt
                                ? 'Exenta en este ciclo'
                                : cs.activeAnnualFee
                                  ? cs.activeAnnualFee.isDeferredSubtotal &&
                                    cs.activeAnnualFee.deferredSchedule.length > 0
                                    ? `Diferida ${cs.activeAnnualFee.deferSubtotalMonths}m · 1er corte ${formatMXN(cs.activeAnnualFee.deferredSchedule[0].amountMXN)} (c/IVA) · ${cs.activeAnnualFee.cycleSummaryLabel}`
                                    : cs.activeAnnualFee.cycleSummaryLabel
                                  : `cobro en ${MONTHS_FULL_ES[Math.max(0, Math.min(11, cs.card.annualFee.chargeMonth - 1))]}`}
                              )
                            </span>
                          </span>
                          {cs.activeAnnualFee && (
                            <button
                              type="button"
                              onClick={() =>
                                setCardAnnualFeeStatus(
                                  cs.card.id,
                                  cs.activeAnnualFee!.billingYear,
                                  cs.activeAnnualFee!.isExempt ? 'pending' : 'exempt'
                                )
                              }
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                                cs.activeAnnualFee.isExempt
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                              }`}
                            >
                              {cs.activeAnnualFee.isExempt ? 'Exenta ✓' : 'Exenta'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex w-full sm:w-auto max-w-full flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPayCard(cs)}
                        className="inline-flex items-center gap-1 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
                        Pagar tarjeta
                      </button>
                      {onPrepayPromo && cs.activePlansCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onPrepayPromo(cs.card.id)}
                          title="Abonar o liquidar una promoción / MSI de esta tarjeta"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          Abonar / Liquidar promo
                        </button>
                      )}
                      <div className="inline-flex items-center gap-1">
                        {onCashWithdrawal && (
                          <button
                            type="button"
                            onClick={() => onCashWithdrawal(cs.card.id)}
                            title="Disponer efectivo desde esta tarjeta"
                            aria-label="Disponer efectivo desde esta tarjeta"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-emerald-600 dark:hover:text-emerald-400"
                          >
                            <Banknote className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAdjustAccount(cs.card)}
                          title="Registrar ajuste auditado"
                          aria-label="Registrar ajuste auditado"
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditAccount(cs.card)}
                          title="Editar tarjeta"
                          aria-label="Editar tarjeta"
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAccount(cs.card)}
                          title="Eliminar tarjeta"
                          aria-label="Eliminar tarjeta"
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Utilization Bar */}
                  <div>
                    <div className="flex items-baseline justify-between text-xs mb-1.5">
                      <span className="text-zinc-500">
                        Utilización:{' '}
                        <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatPct(cs.utilizationPct)}
                        </strong>{' '}
                        ({cs.utilizationLevel === 'high' ? 'Alta' : cs.utilizationLevel === 'moderate' ? 'Moderada' : 'Óptima'})
                      </span>
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatMXN(cs.usedBalanceMXN)} / {formatMXN(cs.creditLimitMXN)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, cs.utilizationPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Billing Engine Metrics Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                    <div>
                      <div className="text-zinc-500">Disponible</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(cs.availableCreditMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Saldo del periodo</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cs.periodBalanceMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Compras post-corte</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cs.postCutoffPurchasesMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Pago no generar int.</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cs.noInterestPaymentMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Pago mínimo</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(cs.minimumPaymentMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Revolvente / MSI</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatMXN(cs.revolvingDebtMXN, true)} / {formatMXN(cs.msiDebtMXN, true)}
                      </div>
                    </div>
                  </div>

                  {/* Bonuses & Estimated Net Payoff Strip */}
                  {totalBonuses > 0 && (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-zinc-500 block">Saldo bruto del periodo</span>
                        <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(cs.grossPeriodBalanceMXN)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">(-) Bonificaciones / cashback</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          -{formatMXN(totalBonuses)}
                        </span>
                        <span className="block text-[10px] text-zinc-500 tabular-nums">
                          {cs.creditedBonusesMXN > 0 ? `Abonado ${formatMXN(cs.creditedBonusesMXN, true)}` : ''}
                          {cs.creditedBonusesMXN > 0 && cs.pendingBonusesMXN > 0 ? ' · ' : ''}
                          {cs.pendingBonusesMXN > 0 ? `Pend. ${formatMXN(cs.pendingBonusesMXN, true)}` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">Pago neto estimado</span>
                        <span className="font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                          {formatMXN(cs.estimatedNetPaymentMXN)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Dates Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80 text-[11px] text-zinc-500">
                    <span>
                      Corte día {cs.card.cutoffDay} (próximo: {formatDateES(cs.nextCutoffDate)})
                    </span>
                    <span>
                      Límite de pago día {cs.card.paymentDueDay} ({formatDateES(cs.nextPaymentDueDate)})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* REVOLVING LOANS / PERSONAL CREDITS SECTION */}
      {(filterType === 'all' || filterType === 'loan') && loanAccounts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Banknote className="h-4 w-4 text-zinc-400" />
              Créditos revolventes y préstamos personales
            </h2>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {loanAccounts.map((loan) => {
              const debtMXN = Math.max(0, computeAccountBalanceMXN(loan, db.transactions));
              const limitMXN = round2(loan.creditLimit * loan.initialExchangeRate);
              const availMXN = Math.max(0, round2(limitMXN - debtMXN));
              const utilPct = limitMXN > 0 ? round2((debtMXN / limitMXN) * 100) : 0;
              const barColor =
                utilPct >= 70 ? 'bg-red-500' : utilPct >= 30 ? 'bg-amber-500' : 'bg-emerald-500';

              return (
                <div
                  key={loan.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                          {loan.name}
                        </span>
                        <OwnerTag profile={profileMap.get(loan.ownerId ?? '')} compact />
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {loan.institution} · {loan.currency} · {STATUS_LABELS[loan.status]} · Tasa{' '}
                        {loan.ordinaryAnnualRate}% anual
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onPayLoan && (
                        <button
                          type="button"
                          onClick={() => onPayLoan(loan)}
                          className="inline-flex items-center gap-1 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          Abonar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onAdjustAccount(loan)}
                        title="Registrar ajuste auditado"
                        aria-label="Registrar ajuste auditado"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <SlidersHorizontal className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditAccount(loan)}
                        title="Editar crédito"
                        aria-label="Editar crédito"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAccount(loan)}
                        title="Eliminar crédito"
                        aria-label="Eliminar crédito"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between text-xs mb-1.5">
                      <span className="text-zinc-500">
                        Uso de línea:{' '}
                        <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatPct(utilPct)}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatMXN(debtMXN)} / {formatMXN(limitMXN)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, utilPct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                    <div>
                      <div className="text-zinc-500">Deuda actual</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                        {formatMXN(debtMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Línea disponible</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(availMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Esquema de pago</div>
                      <div className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                        {LOAN_FREQ_LABELS[loan.paymentFrequency] ?? loan.paymentFrequency} · Día{' '}
                        {loan.paymentDueDay}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* DEBIT ACCOUNTS SECTION */}
      {(filterType === 'all' || filterType === 'debit') && debitAccounts.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Wallet className="h-4 w-4 text-zinc-400" />
            Cuentas de débito y liquidez
          </h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Cuenta y banco</th>
                  <th className="px-4 py-3 font-medium">Apertura</th>
                  <th className="px-4 py-3 font-medium">Moneda</th>
                  <th className="px-4 py-3 font-medium text-right">Saldo inicial</th>
                  <th className="px-4 py-3 font-medium text-right">Saldo actual calculado</th>
                  <th className="px-4 py-3 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {debitAccounts.map((acc) => {
                  const currentMXN = computeAccountBalanceMXN(acc, db.transactions);
                  const initialMXN = acc.initialBalance * acc.initialExchangeRate;
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">{acc.name}</span>
                          <OwnerTag profile={profileMap.get(acc.ownerId ?? '')} compact />
                        </div>
                        <div className="text-xs text-zinc-500">
                          {acc.bank} · {STATUS_LABELS[acc.status]}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                        {formatDateES(acc.openingDate)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                        {acc.currency}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-zinc-500">
                        {formatMXN(initialMXN)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(currentMXN)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {onCashWithdrawal && (
                            <button
                              type="button"
                              onClick={() => onCashWithdrawal(acc.id)}
                              title="Disponer efectivo desde esta cuenta"
                              aria-label="Disponer efectivo desde esta cuenta"
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Efectivo</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onAdjustAccount(acc)}
                            className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            Ajuste
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditAccount(acc)}
                            aria-label="Editar cuenta"
                            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc)}
                            aria-label="Eliminar cuenta"
                            className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* INVESTMENT ACCOUNTS SECTION */}
      {(filterType === 'all' || filterType === 'investment') && investmentAccounts.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Landmark className="h-4 w-4 text-zinc-400" />
            Instrumentos de inversión
          </h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Instrumento e institución</th>
                  <th className="px-4 py-3 font-medium">Tipo / Rendimiento</th>
                  <th className="px-4 py-3 font-medium">Plazo</th>
                  <th className="px-4 py-3 font-medium text-right">Capital</th>
                  <th className="px-4 py-3 font-medium text-right">Rend. / Plusvalía</th>
                  <th className="px-4 py-3 font-medium text-right">Valor actual</th>
                  <th className="px-4 py-3 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {investmentAccounts.map((acc) => {
                  const br = computeInvestmentBreakdown(acc, db.transactions);
                  const isVar = br.yieldType === 'variable';
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">{acc.name}</span>
                          <OwnerTag profile={profileMap.get(acc.ownerId ?? '')} compact />
                        </div>
                        <div className="text-xs text-zinc-500">
                          {acc.institution} · {acc.instrument} ·{' '}
                          {isVar
                            ? 'Renta variable'
                            : acc.reinvest
                              ? 'Reinversión sí'
                              : 'Sin reinversión'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                        {isVar ? (
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              br.capitalGainPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            Renta Variable ({br.capitalGainPct >= 0 ? '+' : ''}
                            {formatPct(br.capitalGainPct)})
                          </span>
                        ) : (
                          <>
                            <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                              {formatPct(acc.annualRate, 2)}
                            </span>{' '}
                            · {COMPOUNDING_LABELS[acc.compoundingFrequency]}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-zinc-500">
                        {isVar ? (
                          <span>Valuado {formatDateES(acc.lastValuationDate || acc.openingDate)}</span>
                        ) : (
                          <>
                            {formatDateES(acc.openingDate)}
                            {acc.maturityDate ? ` → ${formatDateES(acc.maturityDate)}` : ' · Abierto'}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatMXN(br.principalMXN)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-xs tabular-nums ${
                          (isVar ? br.capitalGainMXN : br.accruedReturnsMXN) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {(isVar ? br.capitalGainMXN : br.accruedReturnsMXN) >= 0 ? '+' : ''}
                        {formatMXN(isVar ? br.capitalGainMXN : br.accruedReturnsMXN)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                        {formatMXN(br.totalValueMXN)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustAccount(acc)}
                            className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            Ajuste
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditAccount(acc)}
                            aria-label="Editar inversión"
                            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc)}
                            aria-label="Eliminar inversión"
                            className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
