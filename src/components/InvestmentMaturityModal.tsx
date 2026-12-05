import React, { useEffect, useMemo, useState } from 'react';
import { X, RefreshCw, ArrowUpFromLine, Clock, AlertCircle } from 'lucide-react';
import { DebitAccount, InvestmentAccount } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeInvestmentBreakdown } from '../engine/accounting';
import { addDaysISO, getMexicoCityTodayISO } from '../engine/businessDays';
import { formatDateES, formatMXN, formatPct, round2 } from '../utils/format';
import { OwnerTag } from './ProfileAvatar';

function diffDaysISO(fromISO: string, toISO: string): number {
  const from = new Date(`${fromISO}T00:00:00`).getTime();
  const to = new Date(`${toISO}T00:00:00`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86_400_000);
}

interface InvestmentMaturityModalProps {
  open: boolean;
  maturedAccounts: InvestmentAccount[];
  initialAccountId?: string;
  onClose: () => void;
  onSnooze: () => void;
}

type MaturityActionMode = 'reinvest' | 'withdraw';

export const InvestmentMaturityModal: React.FC<InvestmentMaturityModalProps> = ({
  open,
  maturedAccounts,
  initialAccountId,
  onClose,
  onSnooze,
}) => {
  const {
    rawDb,
    profileMap,
    reinvestMaturedInvestment,
    withdrawMaturedInvestment,
  } = useFinance();

  const todayISO = getMexicoCityTodayISO();
  const [selectedId, setSelectedId] = useState<string>(
    initialAccountId || maturedAccounts[0]?.id || ''
  );
  const [mode, setMode] = useState<MaturityActionMode>('reinvest');

  // Reinvest state
  const [newPrincipalMXN, setNewPrincipalMXN] = useState('');
  const [useSameRate, setUseSameRate] = useState(true);
  const [newAnnualRate, setNewAnnualRate] = useState('');
  const [newTermDays, setNewTermDays] = useState('28');
  const [newMaturityDate, setNewMaturityDate] = useState(addDaysISO(todayISO, 28));

  // Withdraw state
  const [destinationDebitId, setDestinationDebitId] = useState('');
  const [withdrawAmountMXN, setWithdrawAmountMXN] = useState('');
  const [error, setError] = useState('');

  const debitAccounts = useMemo(
    () =>
      rawDb.accounts.filter(
        (a): a is DebitAccount => a.type === 'debit' && a.status === 'active'
      ),
    [rawDb.accounts]
  );

  const activeAccount = useMemo(() => {
    if (maturedAccounts.length === 0) return null;
    return maturedAccounts.find((a) => a.id === selectedId) ?? maturedAccounts[0];
  }, [maturedAccounts, selectedId]);

  const breakdown = useMemo(() => {
    if (!activeAccount) return null;
    return computeInvestmentBreakdown(activeAccount, rawDb.transactions);
  }, [activeAccount, rawDb.transactions]);

  useEffect(() => {
    if (!open) return;
    if (initialAccountId && maturedAccounts.some((a) => a.id === initialAccountId)) {
      setSelectedId(initialAccountId);
    } else if (!maturedAccounts.some((a) => a.id === selectedId) && maturedAccounts[0]) {
      setSelectedId(maturedAccounts[0].id);
    }
  }, [open, initialAccountId, maturedAccounts, selectedId]);

  useEffect(() => {
    if (!open || !activeAccount || !breakdown) return;
    setError('');
    const totalMature = round2(breakdown.totalValueMXN);
    setNewPrincipalMXN(String(totalMature));
    setUseSameRate(true);
    setNewAnnualRate(String(activeAccount.annualRate));
    const defaultTerm = activeAccount.termDays && activeAccount.termDays > 0 ? activeAccount.termDays : 28;
    setNewTermDays(String(defaultTerm));
    setNewMaturityDate(addDaysISO(todayISO, defaultTerm));

    const sameOwnerDebit = debitAccounts.find((d) => d.ownerId === activeAccount.ownerId);
    setDestinationDebitId(sameOwnerDebit?.id ?? debitAccounts[0]?.id ?? '');
    setWithdrawAmountMXN(String(totalMature));
  }, [open, activeAccount, breakdown, debitAccounts, todayISO]);

  if (!open || !activeAccount || !breakdown) return null;

  const estimatedNetYieldMXN = round2(
    Math.max(0, breakdown.realizedReturnsMXN + breakdown.estimatedAccruedReturnsMXN)
  );

  const handleTermDaysChange = (val: string) => {
    setNewTermDays(val);
    const days = Math.max(1, Math.round(Number(val) || 0));
    if (days > 0) {
      setNewMaturityDate(addDaysISO(todayISO, days));
    }
  };

  const handleMaturityDateChange = (iso: string) => {
    setNewMaturityDate(iso);
    const diff = diffDaysISO(todayISO, iso);
    if (diff > 0) {
      setNewTermDays(String(diff));
    }
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'reinvest') {
      const principal = round2(Number(newPrincipalMXN) || 0);
      const rate = useSameRate ? activeAccount.annualRate : Math.max(0, Number(newAnnualRate) || 0);
      if (principal <= 0) {
        setError('Ingresa un monto válido mayor a cero para reinvertir.');
        return;
      }
      if (!newMaturityDate || newMaturityDate <= todayISO) {
        setError('La nueva fecha de vencimiento debe ser posterior a hoy.');
        return;
      }
      reinvestMaturedInvestment({
        accountId: activeAccount.id,
        newPrincipalMXN: principal,
        newAnnualRate: rate,
        newMaturityDate,
        newTermDays: Math.max(1, Math.round(Number(newTermDays) || 28)),
      });
      if (maturedAccounts.length <= 1) {
        onClose();
      }
      return;
    }

    if (!destinationDebitId) {
      setError('Selecciona una cuenta de débito destino para recibir el retiro.');
      return;
    }
    const withdrawAmt = round2(Number(withdrawAmountMXN) || 0);
    if (withdrawAmt <= 0) {
      setError('El monto a retirar debe ser mayor a cero.');
      return;
    }
    const realizedYield = round2(Math.max(0, withdrawAmt - breakdown.principalMXN));
    withdrawMaturedInvestment({
      accountId: activeAccount.id,
      destinationDebitAccountId: destinationDebitId,
      totalWithdrawMXN: withdrawAmt,
      realizedYieldMXN: realizedYield,
      date: todayISO,
    });
    if (maturedAccounts.length <= 1) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Inversión vencida"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
        {/* Fixed Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Inversión vencida — ¿Qué deseas hacer?
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {maturedAccounts.length > 1
                  ? `${maturedAccounts.length} instrumentos de tasa fija llegaron a su fecha de vencimiento`
                  : 'Este instrumento de tasa fija llegó a su fecha de vencimiento'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSnooze}
            aria-label="Recordar después"
            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            {/* Selector when multiple matured investments exist */}
        {maturedAccounts.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {maturedAccounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => setSelectedId(acc.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  acc.id === activeAccount.id
                    ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {acc.name}
              </button>
            ))}
          </div>
        )}

        {/* Matured Instrument Summary */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {activeAccount.name}
                </span>
                <OwnerTag profile={profileMap.get(activeAccount.ownerId ?? '')} compact />
              </div>
              <div className="text-xs text-zinc-500">
                {activeAccount.institution} · {activeAccount.instrument} · Tasa{' '}
                <span className="font-mono tabular-nums">{formatPct(activeAccount.annualRate, 2)}</span>
              </div>
            </div>
            <div className="text-right font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
              Venció el {activeAccount.maturityDate ? formatDateES(activeAccount.maturityDate) : 'hoy'}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2.5 border-t border-zinc-200 dark:border-zinc-800 text-xs">
            <div>
              <div className="text-zinc-500">Capital aportado</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(breakdown.principalMXN)}
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Rendimiento neto est.</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{formatMXN(estimatedNetYieldMXN)}
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Total al vencimiento</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {formatMXN(breakdown.totalValueMXN)}
              </div>
            </div>
          </div>
        </div>

        {/* Action Mode Tabs */}
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-1 border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setMode('reinvest')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
              mode === 'reinvest'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reinvertir
          </button>
          <button
            type="button"
            onClick={() => setMode('withdraw')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
              mode === 'withdraw'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <ArrowUpFromLine className="h-3.5 w-3.5" />
            Retirar a cuenta
          </button>
        </div>

        <div className="space-y-4">
          {mode === 'reinvest' ? (
            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nuevo monto a reinvertir (MXN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={newPrincipalMXN}
                  onChange={(e) => setNewPrincipalMXN(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Por defecto incluye capital + rendimiento neto estimado ({formatMXN(breakdown.totalValueMXN)}). Puedes editarlo si agregas o retiras parte.
                </p>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useSameRate}
                    onChange={(e) => setUseSameRate(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>
                    Mantener la misma tasa anual ({formatPct(activeAccount.annualRate, 2)})
                  </span>
                </label>
                {!useSameRate && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Nueva tasa anual bruta (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={newAnnualRate}
                      onChange={(e) => setNewAnnualRate(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nuevo plazo (días)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    value={newTermDays}
                    onChange={(e) => handleTermDaysChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nueva fecha de vencimiento
                  </label>
                  <input
                    type="date"
                    required
                    value={newMaturityDate}
                    onChange={(e) => handleMaturityDateChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Cuenta de débito destino
                </label>
                <select
                  value={destinationDebitId}
                  onChange={(e) => setDestinationDebitId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="">Selecciona cuenta de débito...</option>
                  {debitAccounts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.bank})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Monto total a depositar (Capital + Rendimiento neto MXN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={withdrawAmountMXN}
                  onChange={(e) => setWithdrawAmountMXN(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Se registrará el rendimiento cobrado, la transferencia a tu cuenta de débito y se marcará el instrumento como cerrado.
                </p>
              </div>
            </div>
          )}

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>
          </div>

          {/* Fixed Footer */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={onSnooze}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5" />
              Recordar después
            </button>
            <button
              type="submit"
              className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              {mode === 'reinvest' ? 'Confirmar reinversión' : 'Retirar y cerrar inversión'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
