import React, { useEffect, useMemo, useState } from 'react';
import { X, CheckCircle2, CreditCard, Sparkles, ArrowRight } from 'lucide-react';
import { CreditAccount, DebitAccount } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { computeCreditCardSummary } from '../engine/creditCard';
import { getInstallmentPlanStats } from '../engine/installments';
import { formatDateES, formatMXN, getTodayISO, round2 } from '../utils/format';

interface PromoPayoffModalProps {
  open: boolean;
  initialCardId?: string;
  initialPlanId?: string;
  onClose: () => void;
}

const DIRECT_PAYOFF_SENTINEL = '__direct_card_payoff__';

export const PromoPayoffModal: React.FC<PromoPayoffModalProps> = ({
  open,
  initialCardId,
  initialPlanId,
  onClose,
}) => {
  const { db, prepayInstallmentPlan } = useFinance();

  const creditCards = useMemo(
    () => db.accounts.filter((a): a is CreditAccount => a.type === 'credit'),
    [db.accounts]
  );
  const debitAccounts = useMemo(
    () => db.accounts.filter((a): a is DebitAccount => a.type === 'debit'),
    [db.accounts]
  );

  const activePlansAll = useMemo(() => {
    return db.installmentPlans
      .map((plan) => ({ plan, stats: getInstallmentPlanStats(plan) }))
      .filter(({ stats }) => stats.pendingCount > 0 && stats.remainingBalanceMXN > 0);
  }, [db.installmentPlans]);

  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [liquidateAll, setLiquidateAll] = useState<boolean>(false);
  const [fromDebitAccountId, setFromDebitAccountId] = useState<string>(DIRECT_PAYOFF_SENTINEL);
  const [date, setDate] = useState<string>(getTodayISO());
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string>('');

  // Initialize state whenever modal opens
  useEffect(() => {
    if (!open) return;
    setError('');
    setDate(getTodayISO());
    setNotes('');
    setLiquidateAll(false);

    const matchingInitialPlan = initialPlanId
      ? activePlansAll.find((item) => item.plan.id === initialPlanId)
      : undefined;

    const resolvedCardId =
      matchingInitialPlan?.plan.accountId ||
      initialCardId ||
      activePlansAll[0]?.plan.accountId ||
      creditCards[0]?.id ||
      '';

    const plansForCard = activePlansAll.filter((item) => item.plan.accountId === resolvedCardId);
    const chosenPlan = matchingInitialPlan || plansForCard[0] || activePlansAll[0];

    setSelectedCardId(chosenPlan?.plan.accountId || resolvedCardId);
    setSelectedPlanId(chosenPlan?.plan.id || '');
    setAmountInput(
      chosenPlan
        ? String(chosenPlan.stats.nextEntry?.amountMXN ?? chosenPlan.stats.remainingBalanceMXN)
        : ''
    );
    setFromDebitAccountId(debitAccounts[0]?.id ?? DIRECT_PAYOFF_SENTINEL);
  }, [open, initialCardId, initialPlanId, activePlansAll, creditCards, debitAccounts]);

  const plansForSelectedCard = useMemo(() => {
    if (!selectedCardId) return activePlansAll;
    return activePlansAll.filter((item) => item.plan.accountId === selectedCardId);
  }, [activePlansAll, selectedCardId]);

  const activeEntry = useMemo(
    () => activePlansAll.find((item) => item.plan.id === selectedPlanId) ?? plansForSelectedCard[0],
    [activePlansAll, plansForSelectedCard, selectedPlanId]
  );

  const selectedCard = useMemo(
    () => creditCards.find((c) => c.id === (activeEntry?.plan.accountId ?? selectedCardId)),
    [creditCards, activeEntry, selectedCardId]
  );

  const cardSummary = useMemo(
    () =>
      selectedCard
        ? computeCreditCardSummary(selectedCard, db.transactions, db.installmentPlans)
        : null,
    [selectedCard, db.transactions, db.installmentPlans]
  );

  const remainingBalance = activeEntry?.stats.remainingBalanceMXN ?? 0;
  const parsedAmount = liquidateAll
    ? remainingBalance
    : round2(Math.max(0, Number(amountInput) || 0));
  const clampedPayment = Math.min(remainingBalance, parsedAmount);
  const willLiquidate = Boolean(
    activeEntry && (liquidateAll || clampedPayment >= remainingBalance - 0.01)
  );

  // Live preview of remaining cuotas & balance after prepayment
  const preview = useMemo(() => {
    if (!activeEntry || clampedPayment <= 0) return null;
    const { plan, stats } = activeEntry;
    if (willLiquidate) {
      return {
        nextRemainingMXN: 0,
        nextPendingCount: 0,
        clearedCount: stats.pendingCount,
        nextCardDebtMXN: cardSummary ? Math.max(0, round2(cardSummary.usedBalanceMXN - clampedPayment)) : 0,
        nextCardAvailMXN: cardSummary
          ? round2(cardSummary.availableCreditMXN + clampedPayment)
          : 0,
      };
    }

    let leftToApply = clampedPayment;
    let nextPendingCount = 0;
    let clearedCount = 0;
    for (const entry of plan.entries) {
      if (entry.status !== 'pending') continue;
      if (leftToApply >= entry.amountMXN - 0.005) {
        leftToApply = round2(Math.max(0, leftToApply - entry.amountMXN));
        clearedCount++;
      } else {
        nextPendingCount++;
        leftToApply = 0;
      }
    }

    return {
      nextRemainingMXN: round2(Math.max(0, stats.remainingBalanceMXN - clampedPayment)),
      nextPendingCount,
      clearedCount,
      nextCardDebtMXN: cardSummary ? Math.max(0, round2(cardSummary.usedBalanceMXN - clampedPayment)) : 0,
      nextCardAvailMXN: cardSummary ? round2(cardSummary.availableCreditMXN + clampedPayment) : 0,
    };
  }, [activeEntry, clampedPayment, willLiquidate, cardSummary]);

  if (!open) return null;

  const handleCardChange = (nextCardId: string) => {
    setSelectedCardId(nextCardId);
    const matching = activePlansAll.filter((item) => item.plan.accountId === nextCardId);
    const first = matching[0];
    setSelectedPlanId(first?.plan.id ?? '');
    setLiquidateAll(false);
    setAmountInput(
      first ? String(first.stats.nextEntry?.amountMXN ?? first.stats.remainingBalanceMXN) : ''
    );
    setError('');
  };

  const handlePlanChange = (nextPlanId: string) => {
    setSelectedPlanId(nextPlanId);
    const target = activePlansAll.find((item) => item.plan.id === nextPlanId);
    setLiquidateAll(false);
    setAmountInput(
      target ? String(target.stats.nextEntry?.amountMXN ?? target.stats.remainingBalanceMXN) : ''
    );
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEntry) {
      setError('Selecciona una promoción o plan a meses activo.');
      return;
    }
    if (clampedPayment <= 0) {
      setError('Ingresa un monto mayor a cero para abonar.');
      return;
    }

    prepayInstallmentPlan({
      planId: activeEntry.plan.id,
      amountMXN: clampedPayment,
      liquidateAll: willLiquidate,
      fromDebitAccountId:
        fromDebitAccountId === DIRECT_PAYOFF_SENTINEL ? undefined : fromDebitAccountId,
      date,
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  const cardsWithPlans = creditCards.filter((card) =>
    activePlansAll.some((item) => item.plan.accountId === card.id)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              <Sparkles className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Abonar o liquidar promoción / MSI</span>
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Adelanta pagos a un plan específico para reducir saldo, cuotas pendientes y proyecciones.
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

        {activePlansAll.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No hay promociones o planes a meses pendientes por liquidar
            </p>
            <p className="text-xs text-zinc-500">
              Todas tus promociones y compras a MSI están liquidadas o aún no has registrado una.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 rounded-lg border border-zinc-200 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0 overflow-hidden">
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Card selector (if multiple cards have active plans) */}
              {cardsWithPlans.length > 1 && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Tarjeta de crédito
                  </label>
                  <select
                    value={selectedCardId}
                    onChange={(e) => handleCardChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {cardsWithPlans.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.bank}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Active Plan selector */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Promoción o compra a meses activa
                </label>
                <select
                  value={activeEntry?.plan.id ?? ''}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  {plansForSelectedCard.map(({ plan, stats }) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.description} — Restante {formatMXN(stats.remainingBalanceMXN)} ({stats.pendingCount} cuota
                      {stats.pendingCount === 1 ? '' : 's'} pend.)
                    </option>
                  ))}
                </select>
              </div>

              {/* Selected Plan Snapshot */}
              {activeEntry && selectedCard && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-[#09090B]/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200 truncate">
                      <CreditCard className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                      {selectedCard.name} · {activeEntry.plan.description}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 shrink-0 tabular-nums">
                      {activeEntry.stats.paidCount}/{activeEntry.plan.totalMonths} pagadas
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800/70 text-xs">
                    <div>
                      <span className="block text-[11px] text-zinc-500">Saldo restante</span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(activeEntry.stats.remainingBalanceMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-zinc-500">Mensualidad</span>
                      <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(activeEntry.plan.monthlyPaymentMXN)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-zinc-500">Próximo cobro</span>
                      <span className="font-mono text-zinc-700 dark:text-zinc-300 tabular-nums">
                        {activeEntry.stats.nextEntry
                          ? formatDateES(activeEntry.stats.nextEntry.dueDate)
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Liquidate Remaining Balance Checkbox */}
              {activeEntry && (
                <label className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-3 cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={liquidateAll}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setLiquidateAll(checked);
                        if (checked) {
                          setAmountInput(String(remainingBalance));
                        }
                      }}
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Liquidar saldo restante completo
                      </span>
                      <span className="block text-[11px] text-zinc-500">
                        Cierra esta promoción en $0.00 y libera el crédito de inmediato.
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                    {formatMXN(remainingBalance)}
                  </span>
                </label>
              )}

              {/* Amount + Quick Presets + Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Monto a abonar (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={remainingBalance}
                    disabled={liquidateAll}
                    value={liquidateAll ? String(remainingBalance) : amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                  />
                  {activeEntry && !liquidateAll && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeEntry.stats.nextEntry && (
                        <button
                          type="button"
                          onClick={() =>
                            setAmountInput(String(activeEntry.stats.nextEntry!.amountMXN))
                          }
                          className="rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          1 cuota ({formatMXN(activeEntry.stats.nextEntry.amountMXN, true)})
                        </button>
                      )}
                      {activeEntry.stats.pendingCount > 2 && (
                        <button
                          type="button"
                          onClick={() => setAmountInput(String(round2(remainingBalance / 2)))}
                          className="rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          50% ({formatMXN(round2(remainingBalance / 2), true)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setLiquidateAll(true);
                          setAmountInput(String(remainingBalance));
                        }}
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                      >
                        Liquidar todo
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Fecha del abono
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Funding Debit Account */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Cuenta débito de origen
                </label>
                <select
                  value={fromDebitAccountId}
                  onChange={(e) => setFromDebitAccountId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  {debitAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.bank}) · Disp.{' '}
                      {formatMXN(computeAccountBalanceMXN(acc, db.transactions))}
                    </option>
                  ))}
                  <option value={DIRECT_PAYOFF_SENTINEL}>
                    Abono directo a tarjeta (sin descontar cuenta de débito)
                  </option>
                </select>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Notas (opcional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Folio de cancelación de MSI / abono anticipado"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {/* Live Impact Preview */}
              {preview && activeEntry && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-medium text-zinc-900 dark:text-zinc-100">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      Impacto inmediato al aplicar el abono
                    </span>
                    {willLiquidate && (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Plan liquidado
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-[11px]">
                    <div>
                      <span className="block text-zinc-500">Saldo del plan</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(activeEntry.stats.remainingBalanceMXN, true)}
                        <ArrowRight className="h-3 w-3 text-zinc-400" />
                        <strong className="text-emerald-600 dark:text-emerald-400">
                          {formatMXN(preview.nextRemainingMXN, true)}
                        </strong>
                      </span>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Cuotas pendientes</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {activeEntry.stats.pendingCount}
                        <ArrowRight className="h-3 w-3 text-zinc-400" />
                        <strong className="text-emerald-600 dark:text-emerald-400">
                          {preview.nextPendingCount}
                        </strong>
                      </span>
                    </div>
                    {cardSummary && (
                      <div>
                        <span className="block text-zinc-500">Deuda total tarjeta</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(cardSummary.usedBalanceMXN, true)}
                          <ArrowRight className="h-3 w-3 text-zinc-400" />
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {formatMXN(preview.nextCardDebtMXN, true)}
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                  {error}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 flex items-center justify-end gap-2 border-t border-zinc-200 dark:border-zinc-800 px-5 py-3.5 bg-zinc-50/70 dark:bg-[#0D0D10]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold"
              >
                {willLiquidate
                  ? `Liquidar promoción (${formatMXN(clampedPayment)})`
                  : `Aplicar abono (${formatMXN(clampedPayment)})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
