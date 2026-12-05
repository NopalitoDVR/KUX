import React, { useMemo, useState } from 'react';
import { X, ShieldCheck } from 'lucide-react';
import { Account } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { formatMXN, getTodayISO, round2 } from '../utils/format';

interface AdjustmentModalProps {
  open: boolean;
  account: Account | null;
  onClose: () => void;
}

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({ open, account, onClose }) => {
  const { db, recordAuditedAdjustment } = useFinance();

  const currentBalanceMXN = useMemo(() => {
    if (!account) return 0;
    return computeAccountBalanceMXN(account, db.transactions);
  }, [account, db.transactions]);

  const [targetBalance, setTargetBalance] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayISO());
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState<string>('');

  React.useEffect(() => {
    if (open && account) {
      setTargetBalance(String(currentBalanceMXN));
      setDate(getTodayISO());
      setReason('');
      setError('');
    }
  }, [open, account, currentBalanceMXN]);

  if (!open || !account) return null;

  const parsedTarget = Number(targetBalance);
  const diff = Number.isFinite(parsedTarget) ? round2(parsedTarget - currentBalanceMXN) : 0;
  const direction: 'increase' | 'decrease' = diff >= 0 ? 'increase' : 'decrease';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedTarget)) {
      setError('Ingresa un saldo real numérico válido.');
      return;
    }
    if (Math.abs(diff) < 0.01) {
      setError('El saldo objetivo es igual al saldo calculado actual.');
      return;
    }
    if (!reason.trim()) {
      setError('El motivo del ajuste es obligatorio para mantener la auditoría contable.');
      return;
    }
    recordAuditedAdjustment({
      accountId: account.id,
      direction,
      amountMXN: Math.abs(diff),
      date,
      reason: reason.trim(),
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
              Ajuste contable auditado
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {account.name} · Los saldos calculados nunca se sobrescriben sin dejar registro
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
          <div className="flex items-center justify-between rounded-lg bg-zinc-50 dark:bg-zinc-900/70 px-4 py-3 border border-zinc-200 dark:border-zinc-800">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {account.type === 'credit' || account.type === 'loan'
                ? 'Deuda calculada actual (MXN)'
                : 'Saldo calculado actual (MXN)'}
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatMXN(currentBalanceMXN)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                {account.type === 'credit' || account.type === 'loan'
                  ? 'Nueva deuda real (MXN)'
                  : 'Nuevo saldo real (MXN)'}
              </label>
              <input
                type="number"
                step="0.01"
                value={targetBalance}
                onChange={(e) => setTargetBalance(e.target.value)}
                required
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Fecha del ajuste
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

          {Math.abs(diff) >= 0.01 && (
            <div className="flex items-center justify-between text-xs px-1">
              <span className="text-zinc-500 dark:text-zinc-400">
                Movimiento de ajuste que se registrará:
              </span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  diff > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {diff > 0 ? '+' : ''}
                {formatMXN(diff)} ({direction === 'increase' ? 'Incremento' : 'Reducción'})
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Motivo del ajuste (obligatorio)
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Conciliación con estado de cuenta bancario del mes, diferencia cambiaria o comisión no registrada."
              required
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>

          {/* Fixed Footer */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex items-center gap-1.5 text-xs text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              <span>Quedará en el historial de movimientos</span>
            </div>
            <div className="flex items-center gap-2">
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
                Registrar ajuste
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
