import React, { useEffect, useMemo, useState } from 'react';
import { X, ArrowRightLeft } from 'lucide-react';
import { CreditCardSummary } from '../engine/creditCard';
import { DebitAccount, LoanAccount } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { formatMXN, getTodayISO } from '../utils/format';

interface CardPaymentModalProps {
  open: boolean;
  cardSummary: CreditCardSummary | null;
  loanAccount?: LoanAccount | null;
  onClose: () => void;
}

export const CardPaymentModal: React.FC<CardPaymentModalProps> = ({
  open,
  cardSummary,
  loanAccount = null,
  onClose,
}) => {
  const { db, recordCardPayment } = useFinance();

  const debitAccounts = useMemo(
    () => db.accounts.filter((a): a is DebitAccount => a.type === 'debit' && a.status === 'active'),
    [db.accounts]
  );

  const loanCurrentDebtMXN = useMemo(
    () => (loanAccount ? Math.max(0, computeAccountBalanceMXN(loanAccount, db.transactions)) : 0),
    [loanAccount, db.transactions]
  );

  const [fromDebitId, setFromDebitId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [notes, setNotes] = useState('');
  const [markCurrentMsiPaid, setMarkCurrentMsiPaid] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || (!cardSummary && !loanAccount)) return;
    setFromDebitId(debitAccounts[0]?.id ?? '');
    if (cardSummary) {
      const suggested =
        cardSummary.pendingBonusesMXN > 0
          ? cardSummary.estimatedNetPaymentMXN
          : cardSummary.noInterestPaymentMXN > 0
            ? cardSummary.noInterestPaymentMXN
            : cardSummary.usedBalanceMXN;
      setAmount(suggested > 0 ? String(suggested) : '');
      setMarkCurrentMsiPaid(cardSummary.activePlansCount > 0);
    } else if (loanAccount) {
      setAmount(loanCurrentDebtMXN > 0 ? String(loanCurrentDebtMXN) : '');
      setMarkCurrentMsiPaid(false);
    }
    setDate(getTodayISO());
    setNotes('');
    setError('');
  }, [open, cardSummary, loanAccount, loanCurrentDebtMXN, debitAccounts]);

  if (!open || (!cardSummary && !loanAccount)) return null;

  const targetId = cardSummary ? cardSummary.card.id : loanAccount!.id;
  const targetName = cardSummary ? cardSummary.card.name : loanAccount!.name;
  const targetInstitution = cardSummary ? cardSummary.card.bank : loanAccount!.institution;
  const currentDebt = cardSummary ? cardSummary.usedBalanceMXN : loanCurrentDebtMXN;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!fromDebitId) {
      setError('Necesitas al menos una cuenta de débito activa para fondear el pago.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('Ingresa un monto válido mayor a cero.');
      return;
    }

    recordCardPayment({
      fromDebitAccountId: fromDebitId,
      toCreditCardId: targetId,
      amountMXN: num,
      date,
      notes,
      markCurrentMsiPaid: Boolean(cardSummary && markCurrentMsiPaid),
    });
    onClose();
  };

  return (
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
              {cardSummary ? `Pagar tarjeta — ${targetName}` : `Abonar a crédito — ${targetName}`}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {targetInstitution} · Deuda total actual:{' '}
              <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(currentDebt)}
              </span>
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
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Quick Presets */}
          {cardSummary ? (
            <div>
              <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                Opciones rápidas de pago
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setAmount(
                      String(
                        cardSummary.pendingBonusesMXN > 0
                          ? cardSummary.estimatedNetPaymentMXN
                          : cardSummary.noInterestPaymentMXN
                      )
                    )
                  }
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-left hover:border-emerald-500 transition-colors"
                >
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {cardSummary.pendingBonusesMXN > 0
                      ? 'Pago neto estimado'
                      : 'No generar intereses'}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(
                      cardSummary.pendingBonusesMXN > 0
                        ? cardSummary.estimatedNetPaymentMXN
                        : cardSummary.noInterestPaymentMXN
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAmount(String(cardSummary.minimumPaymentMXN))}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-left hover:border-emerald-500 transition-colors"
                >
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Pago mínimo</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(cardSummary.minimumPaymentMXN)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAmount(String(cardSummary.usedBalanceMXN))}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-left hover:border-emerald-500 transition-colors"
                >
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Liquidar total</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(cardSummary.usedBalanceMXN)}
                  </div>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAmount(String(Math.round((loanCurrentDebtMXN / 2) * 100) / 100))}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-left hover:border-emerald-500 transition-colors"
              >
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Abono 50%</div>
                <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatMXN(loanCurrentDebtMXN / 2)}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setAmount(String(loanCurrentDebtMXN))}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-left hover:border-emerald-500 transition-colors"
              >
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Liquidar deuda</div>
                <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatMXN(loanCurrentDebtMXN)}
                </div>
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Cuenta de débito origen
            </label>
            {debitAccounts.length === 0 ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                No tienes cuentas de débito activas. Crea primero una cuenta de débito para fondear
                este pago.
              </p>
            ) : (
              <select
                value={fromDebitId}
                onChange={(e) => setFromDebitId(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                {debitAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.bank}) — Disponible:{' '}
                    {formatMXN(computeAccountBalanceMXN(acc, db.transactions))}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Importe a pagar (MXN)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Fecha del pago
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

          {cardSummary && cardSummary.activePlansCount > 0 && (
            <label className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={markCurrentMsiPaid}
                onChange={(e) => setMarkCurrentMsiPaid(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-emerald-600"
              />
              <span>
                Marcar como pagada la mensualidad vigente de los {cardSummary.activePlansCount}{' '}
                plan(es) MSI / diferidos activos en esta tarjeta.
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Notas (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Pago SPEI folio 8821"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Double-entry accounting notice */}
          <div className="flex items-start gap-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <ArrowRightLeft className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
            <span>
              Partida doble: este pago se registra como transferencia interna desde tu débito.
              Reduce tu deuda sin volver a sumar el monto como gasto en tus reportes.
            </span>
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
              disabled={debitAccounts.length === 0}
              className="rounded-lg kux-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-40 whitespace-nowrap"
            >
              Confirmar pago
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
