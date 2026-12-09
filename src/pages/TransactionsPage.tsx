import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  Clock,
  Banknote,
  PawPrint,
} from 'lucide-react';
import { Transaction, TransactionType } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { getEffectiveExpenseChargeMXN } from '../engine/accounting';
import { classifyTransactionForView } from '../engine/analytics';
import {
  formatCurrency,
  formatDateES,
  formatMXN,
  isPetsCategory,
  MONTHS_FULL_ES,
  round2,
} from '../utils/format';
import { OwnerTag } from '../components/ProfileAvatar';

interface TransactionsPageProps {
  onNewTransaction: (defaultType?: TransactionType, defaultCategoryId?: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (tx: Transaction) => void;
}

const TYPE_LABELS: Record<TransactionType, string> = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Transferencia',
  card_payment: 'Pago tarjeta',
  cash_withdrawal: 'Disposición efectivo',
  investment: 'Inversión',
  withdrawal: 'Retiro inv.',
  adjustment: 'Ajuste',
};

const PROMO_SHORT: Record<string, string> = {
  msi: 'MSI',
  deferred_interest: 'Diferido c/int.',
  deferred_fee: 'Diferido c/com.',
  cashback: 'Cashback',
  bank_bonus: 'Bonificación',
  points: 'Puntos',
  instant_discount: 'Desc. inmediato',
  special_promo: 'Promo especial',
};

export const TransactionsPage: React.FC<TransactionsPageProps> = ({
  onNewTransaction,
  onEditTransaction,
  onDeleteTransaction,
}) => {
  const { db, rawDb, profileMap, visibleOwnerIds, toggleTransactionStatus } = useFinance();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'pending'>('all');

  const { periodMode, selectedYear, selectedMonth } = db.settings;

  const activePeriodLabel =
    periodMode === 'monthly'
      ? `${MONTHS_FULL_ES[selectedMonth]} ${selectedYear}`
      : `Año ${selectedYear}`;

  const activeDatePrefix =
    periodMode === 'monthly'
      ? `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`
      : `${selectedYear}-`;

  const accountMap = useMemo(
    () => new Map(rawDb.accounts.map((a) => [a.id, a])),
    [rawDb.accounts]
  );
  const categoryMap = useMemo(() => new Map(db.categories.map((c) => [c.id, c])), [db.categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.transactions
      .filter((tx) => {
        if (!tx.date.startsWith(activeDatePrefix)) return false;
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (
          accountFilter !== 'all' &&
          tx.accountId !== accountFilter &&
          tx.toAccountId !== accountFilter
        ) {
          return false;
        }
        if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false;
        if (statusFilter !== 'all' && tx.status !== statusFilter) return false;
        if (q) {
          const hay = [
            tx.description,
            tx.merchant,
            tx.notes,
            tx.tags.join(' '),
            accountMap.get(tx.accountId)?.name ?? '',
            categoryMap.get(tx.categoryId)?.name ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [
    db.transactions,
    activeDatePrefix,
    search,
    typeFilter,
    accountFilter,
    categoryFilter,
    statusFilter,
    accountMap,
    categoryMap,
  ]);

  const summary = useMemo(() => {
    let income = 0;
    let expense = 0;
    let cardPayments = 0;
    let internalExcluded = 0;
    let internalExcludedCount = 0;
    for (const tx of filtered) {
      if (tx.status !== 'confirmed') continue;
      const role = classifyTransactionForView(tx, visibleOwnerIds);
      if (role === 'income') income += tx.amountMXN;
      else if (role === 'expense') expense += getEffectiveExpenseChargeMXN(tx);
      else if (role === 'internal_excluded') {
        internalExcluded += tx.amountMXN;
        internalExcludedCount += 1;
      }
      if (tx.type === 'card_payment') cardPayments += tx.amountMXN;
    }
    return {
      income,
      expense,
      cardPayments,
      internalExcluded,
      internalExcludedCount,
      net: income - expense,
    };
  }, [filtered, visibleOwnerIds]);

  const petsStats = useMemo(() => {
    const petsCat = db.categories.find((c) => isPetsCategory(c, c.id));
    let periodMXN = 0;
    let totalMXN = 0;
    let periodCount = 0;
    let totalCount = 0;
    for (const tx of db.transactions) {
      if (tx.status !== 'confirmed') continue;
      if (classifyTransactionForView(tx, visibleOwnerIds) !== 'expense') continue;
      const cat = categoryMap.get(tx.categoryId);
      if (!isPetsCategory(cat, tx.categoryId)) continue;
      const charge = getEffectiveExpenseChargeMXN(tx);
      totalMXN = round2(totalMXN + charge);
      totalCount += 1;
      if (tx.date.startsWith(activeDatePrefix)) {
        periodMXN = round2(periodMXN + charge);
        periodCount += 1;
      }
    }
    return {
      categoryId: petsCat?.id ?? 'cat-pets',
      periodMXN,
      totalMXN,
      periodCount,
      totalCount,
    };
  }, [db.categories, db.transactions, visibleOwnerIds, categoryMap, activeDatePrefix]);

  return (
    <div className="space-y-5">
      {/* Totals Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Ingresos ({activePeriodLabel})</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMXN(summary.income)}
          </div>
        </div>
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Gastos ({activePeriodLabel})</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMXN(summary.expense)}
          </div>
        </div>
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Flujo neto real</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              summary.net >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatMXN(summary.net)}
          </div>
        </div>
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">
            {summary.internalExcludedCount > 0
              ? 'Transferencias internas excluidas'
              : 'Pagos a tarjetas (no son gasto)'}
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-sky-600 dark:text-sky-400">
            {formatMXN(
              summary.internalExcludedCount > 0
                ? summary.internalExcluded
                : summary.cardPayments
            )}
          </div>
          {summary.internalExcludedCount > 0 && (
            <div className="mt-0.5 text-[11px] text-zinc-500">
              {summary.internalExcludedCount} mov. entre integrantes · Pagos TDC:{' '}
              {formatMXN(summary.cardPayments, true)}
            </div>
          )}
        </div>
      </div>

      {/* Quick Actions & Mascotas Indicator Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() =>
              setCategoryFilter(categoryFilter === petsStats.categoryId ? 'all' : petsStats.categoryId)
            }
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-medium transition-colors ${
              categoryFilter === petsStats.categoryId
                ? 'border-lime-500/60 bg-lime-500/15 text-lime-700 dark:text-lime-300'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 hover:border-lime-500/40'
            }`}
          >
            <PawPrint className="h-3.5 w-3.5 text-lime-600 dark:text-lime-400" />
            <span>Mascotas ({activePeriodLabel}):</span>
            <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatMXN(petsStats.periodMXN)}
            </strong>
            <span className="text-zinc-500 hidden sm:inline font-mono tabular-nums">
              · Acum. {formatMXN(petsStats.totalMXN, true)}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNewTransaction('expense', petsStats.categoryId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-lime-500/40 bg-lime-500/10 px-3 py-1.5 text-xs font-medium text-lime-700 dark:text-lime-300 hover:bg-lime-500/20 whitespace-nowrap"
          >
            <PawPrint className="h-3.5 w-3.5" /> + Gasto Mascotas
          </button>
          <button
            type="button"
            onClick={() => onNewTransaction('cash_withdrawal')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#09090B] px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <Banknote className="h-3.5 w-3.5 text-emerald-500" /> Disposición de efectivo
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por descripción, comercio, nota o etiqueta..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">Todas las cuentas</option>
            {db.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">Todas las categorías</option>
            {db.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'confirmed' | 'pending')}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">Todos los estados</option>
            <option value="confirmed">Confirmados</option>
            <option value="pending">Pendientes</option>
          </select>
        </div>

        {/* Type Segmented Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'expense', label: 'Gastos' },
                { id: 'income', label: 'Ingresos' },
                { id: 'cash_withdrawal', label: 'Disposición efectivo' },
                { id: 'card_payment', label: 'Pagos tarjeta' },
                { id: 'transfer', label: 'Transferencias' },
                { id: 'investment', label: 'Inversiones' },
                { id: 'withdrawal', label: 'Retiros inv.' },
                { id: 'adjustment', label: 'Ajustes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono tabular-nums text-zinc-500">
            {activePeriodLabel} · {filtered.length} movimiento(s)
          </span>
        </div>
      </div>

      {/* Ledger Data Table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No hay movimientos en {activePeriodLabel}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Cambia el mes, año o modo Mensual/Anual en la barra superior, o registra un nuevo
              movimiento para este periodo.
            </p>
            <button
              type="button"
              onClick={() => onNewTransaction('expense')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" /> Registrar movimiento
            </button>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium">Descripción y detalle</th>
                <th className="px-4 py-3 font-medium">Cuenta(s)</th>
                <th className="px-4 py-3 font-medium">Categoría / Tipo</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium text-right">Importe (MXN)</th>
                <th className="px-4 py-3 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {filtered.map((tx) => {
                const srcAcc = accountMap.get(tx.accountId);
                const dstAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined;
                const cat = categoryMap.get(tx.categoryId);
                const ownerProfile = profileMap.get(tx.ownerId ?? srcAcc?.ownerId ?? '');
                const origProfile = tx.perfilOrigenId ? profileMap.get(tx.perfilOrigenId) : undefined;
                const destProfile = tx.perfilDestinoId ? profileMap.get(tx.perfilDestinoId) : undefined;
                const viewRole = classifyTransactionForView(tx, visibleOwnerIds);
                const promoShort =
                  tx.promotion && tx.promotion.kind !== 'one_time'
                    ? PROMO_SHORT[tx.promotion.kind]
                    : null;

                const amountClass =
                  viewRole === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : viewRole === 'expense'
                      ? 'text-zinc-900 dark:text-zinc-100'
                      : tx.type === 'card_payment'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-zinc-600 dark:text-zinc-400';

                const signPrefix =
                  viewRole === 'income'
                    ? '+'
                    : viewRole === 'expense'
                      ? '-'
                      : tx.type === 'adjustment'
                        ? tx.adjustmentDirection === 'decrease'
                          ? '-'
                          : '+'
                        : tx.esTransferenciaInterna
                          ? '↔ '
                          : '';

                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {formatDateES(tx.date)}
                    </td>

                    <td className="px-4 py-3 max-w-xs">
                      <div className="flex items-center gap-2">
                        {isPetsCategory(cat, tx.categoryId) && (
                          <PawPrint className="h-3.5 w-3.5 shrink-0 text-lime-600 dark:text-lime-400" />
                        )}
                        <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {tx.description}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                        <OwnerTag profile={ownerProfile} compact />
                        {tx.esTransferenciaInterna && (
                          <span className="font-medium kux-accent-text">
                            · Transferencia interna
                            {origProfile && destProfile
                              ? ` (${origProfile.nombre.split(' ')[0]} → ${destProfile.nombre.split(' ')[0]})`
                              : ''}
                          </span>
                        )}
                        {tx.type === 'cash_withdrawal' &&
                          tx.cashWithdrawalFee &&
                          tx.cashWithdrawalFee.totalFeeMXN > 0 && (
                            <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                              Com. {formatMXN(tx.cashWithdrawalFee.feeBaseMXN)} + IVA{' '}
                              {formatMXN(tx.cashWithdrawalFee.ivaMXN)} · Cargo TDC{' '}
                              {formatMXN(tx.cashWithdrawalFee.totalCardChargeMXN)}
                            </span>
                          )}
                        <span className="truncate">
                          {[
                            tx.merchant,
                            tx.paymentMethod,
                            promoShort
                              ? `${promoShort}${tx.promotion?.months ? ` ${tx.promotion.months}m` : ''}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {srcAcc?.name ?? 'Cuenta eliminada'}
                      {dstAcc
                        ? ` → ${dstAcc.name}`
                        : tx.type === 'cash_withdrawal'
                          ? ' → Efectivo'
                          : ''}
                    </td>

                    <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      <span>
                        {tx.esTransferenciaInterna ? 'Transferencia interna' : TYPE_LABELS[tx.type]}
                      </span>
                      {cat && !tx.esTransferenciaInterna && tx.type !== 'cash_withdrawal' && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{cat.name}</span>
                        </>
                      )}
                      {tx.type === 'expense' && cat && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-zinc-500">
                            {cat.isEssential ? 'Esencial' : 'Discrecional'}
                          </span>
                        </>
                      )}
                      {viewRole === 'internal_excluded' && (
                        <div className="text-[10px] text-zinc-400">Excluida de totales grupales</div>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleTransactionStatus(tx.id)}
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          tx.status === 'confirmed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {tx.status === 'confirmed' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {tx.status === 'confirmed' ? 'Confirmado' : 'Pendiente'}
                      </button>
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className={`font-mono text-sm font-semibold tabular-nums ${amountClass}`}>
                        {signPrefix}
                        {formatMXN(tx.amountMXN)}
                      </div>
                      {tx.currency !== 'MXN' && (
                        <div className="font-mono text-[11px] tabular-nums text-zinc-500">
                          {formatCurrency(tx.amountOriginal, tx.currency)} @ {tx.exchangeRate}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label="Editar movimiento"
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx)}
                          aria-label="Eliminar movimiento"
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
        )}
      </div>
    </div>
  );
};
