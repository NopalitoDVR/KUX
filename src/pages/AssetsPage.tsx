import React, { useMemo, useState } from 'react';
import {
  Building2,
  Car,
  Home,
  MapPin,
  Wrench,
  Package,
  Plus,
  Edit3,
  Trash2,
  Link2,
  X,
} from 'lucide-react';
import { PhysicalAsset, PhysicalAssetType } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { formatDateES, formatMXN, getTodayISO, round2 } from '../utils/format';
import { OwnerTag } from '../components/ProfileAvatar';

const ASSET_TYPE_META: Record<
  PhysicalAssetType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  real_estate: { label: 'Casa / Departamento', icon: Home },
  land: { label: 'Terreno', icon: MapPin },
  vehicle: { label: 'Automóvil / Moto', icon: Car },
  equipment: { label: 'Equipo / Maquinaria', icon: Wrench },
  other: { label: 'Otro bien patrimonial', icon: Package },
};

export const AssetsPage: React.FC = () => {
  const {
    db,
    rawDb,
    activeProfile,
    financeVisibleProfiles,
    profileMap,
    viewScope,
    addPhysicalAsset,
    updatePhysicalAsset,
    deletePhysicalAsset,
  } = useFinance();

  const [typeFilter, setTypeFilter] = useState<'all' | PhysicalAssetType>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<PhysicalAsset | null>(null);

  // Modal form state
  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<PhysicalAssetType>('real_estate');
  const [ownerId, setOwnerId] = useState(activeProfile.id);
  const [estimatedValueMXN, setEstimatedValueMXN] = useState('');
  const [valuationDate, setValuationDate] = useState(getTodayISO());
  const [hasAssociatedDebt, setHasAssociatedDebt] = useState(false);
  const [debtSourceMode, setDebtSourceMode] = useState<'linked' | 'manual'>('manual');
  const [linkedDebtAccountId, setLinkedDebtAccountId] = useState('');
  const [associatedDebtMXN, setAssociatedDebtMXN] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const debtAccounts = useMemo(
    () => rawDb.accounts.filter((a) => a.type === 'loan' || a.type === 'credit'),
    [rawDb.accounts]
  );

  const debtAccountBalanceMap = useMemo(() => {
    const map = new Map<string, { name: string; balanceMXN: number }>();
    for (const acc of debtAccounts) {
      map.set(acc.id, {
        name: acc.name,
        balanceMXN: computeAccountBalanceMXN(acc, rawDb.transactions),
      });
    }
    return map;
  }, [debtAccounts, rawDb.transactions]);

  const enrichedAssets = useMemo(() => {
    return (db.physicalAssets ?? []).map((asset) => {
      const linked = asset.linkedDebtAccountId
        ? debtAccountBalanceMap.get(asset.linkedDebtAccountId)
        : undefined;
      const debtMXN = asset.hasAssociatedDebt
        ? linked
          ? linked.balanceMXN
          : Math.max(0, asset.associatedDebtMXN ?? 0)
        : 0;
      const netEquityMXN = round2(asset.estimatedValueMXN - debtMXN);
      return {
        asset,
        linkedAccountName: linked?.name,
        isLinkedToAccount: Boolean(linked),
        debtMXN: round2(debtMXN),
        netEquityMXN,
      };
    });
  }, [db.physicalAssets, debtAccountBalanceMap]);

  const filteredAssets = useMemo(() => {
    if (typeFilter === 'all') return enrichedAssets;
    return enrichedAssets.filter((item) => item.asset.assetType === typeFilter);
  }, [enrichedAssets, typeFilter]);

  const totals = useMemo(() => {
    let grossValue = 0;
    let linkedDebt = 0;
    let manualDebt = 0;
    for (const item of enrichedAssets) {
      grossValue += item.asset.estimatedValueMXN;
      if (item.isLinkedToAccount) linkedDebt += item.debtMXN;
      else manualDebt += item.debtMXN;
    }
    const totalDebt = round2(linkedDebt + manualDebt);
    return {
      grossValue: round2(grossValue),
      linkedDebt: round2(linkedDebt),
      manualDebt: round2(manualDebt),
      totalDebt,
      netEquity: round2(grossValue - totalDebt),
      count: enrichedAssets.length,
    };
  }, [enrichedAssets]);

  const openCreateModal = () => {
    const defaultOwner =
      viewScope.mode === 'individual' && viewScope.profileId
        ? viewScope.profileId
        : activeProfile.id;
    setEditingAsset(null);
    setName('');
    setAssetType('real_estate');
    setOwnerId(defaultOwner);
    setEstimatedValueMXN('');
    setValuationDate(getTodayISO());
    setHasAssociatedDebt(false);
    setDebtSourceMode(debtAccounts.length > 0 ? 'linked' : 'manual');
    setLinkedDebtAccountId(debtAccounts[0]?.id ?? '');
    setAssociatedDebtMXN('');
    setNotes('');
    setError('');
    setModalOpen(true);
  };

  const openEditModal = (asset: PhysicalAsset) => {
    setEditingAsset(asset);
    setName(asset.name);
    setAssetType(asset.assetType);
    setOwnerId(asset.ownerId || activeProfile.id);
    setEstimatedValueMXN(String(asset.estimatedValueMXN));
    setValuationDate(asset.valuationDate);
    setHasAssociatedDebt(asset.hasAssociatedDebt);
    if (asset.linkedDebtAccountId && debtAccountBalanceMap.has(asset.linkedDebtAccountId)) {
      setDebtSourceMode('linked');
      setLinkedDebtAccountId(asset.linkedDebtAccountId);
      setAssociatedDebtMXN('');
    } else {
      setDebtSourceMode('manual');
      setLinkedDebtAccountId(debtAccounts[0]?.id ?? '');
      setAssociatedDebtMXN(String(asset.associatedDebtMXN ?? 0));
    }
    setNotes(asset.notes ?? '');
    setError('');
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const val = round2(Number(estimatedValueMXN) || 0);
    if (!name.trim()) {
      setError('Ingresa un nombre para el bien patrimonial.');
      return;
    }
    if (val <= 0) {
      setError('El valor comercial estimado debe ser mayor a cero.');
      return;
    }

    const useLinked = hasAssociatedDebt && debtSourceMode === 'linked' && Boolean(linkedDebtAccountId);
    const manualDebtVal =
      hasAssociatedDebt && !useLinked ? Math.max(0, round2(Number(associatedDebtMXN) || 0)) : 0;

    const payload: Omit<PhysicalAsset, 'id' | 'createdAt'> = {
      name: name.trim(),
      assetType,
      ownerId: ownerId || activeProfile.id,
      estimatedValueMXN: val,
      valuationDate: valuationDate || getTodayISO(),
      hasAssociatedDebt,
      linkedDebtAccountId: useLinked ? linkedDebtAccountId : undefined,
      associatedDebtMXN: hasAssociatedDebt && !useLinked ? manualDebtVal : undefined,
      notes: notes.trim() || undefined,
    };

    if (editingAsset) {
      updatePhysicalAsset({
        ...payload,
        id: editingAsset.id,
        createdAt: editingAsset.createdAt,
      });
    } else {
      addPhysicalAsset(payload);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Valor comercial total</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {formatMXN(totals.grossValue)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Suma al Patrimonio Neto en Resumen
          </div>
        </div>

        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Créditos / hipotecas asociadas</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-600 dark:text-amber-400">
            {formatMXN(totals.totalDebt)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 font-mono tabular-nums">
            Vinculada {formatMXN(totals.linkedDebt, true)} · Manual{' '}
            {formatMXN(totals.manualDebt, true)}
          </div>
        </div>

        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Patrimonio fijo neto</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMXN(totals.netEquity)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Valor comercial menos saldo pendiente
          </div>
        </div>

        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Bienes registrados</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {totals.count}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Inmuebles, terrenos, vehículos y equipo
          </div>
        </div>
      </div>

      {/* Filter Bar & CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'real_estate', label: 'Casa / Depto' },
              { id: 'land', label: 'Terreno' },
              { id: 'vehicle', label: 'Vehículo' },
              { id: 'equipment', label: 'Equipo' },
              { id: 'other', label: 'Otros' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                typeFilter === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> Registrar bien patrimonial
        </button>
      </div>

      {/* Asset Cards Grid */}
      {filteredAssets.length === 0 ? (
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
          <Building2 className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No hay bienes patrimoniales en esta vista
          </p>
          <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
            Registra propiedades, terrenos, vehículos o maquinaria con su valor comercial estimado
            para reflejar tu patrimonio neto real en el Resumen.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" /> Agregar primer bien
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredAssets.map(
            ({ asset, linkedAccountName, isLinkedToAccount, debtMXN, netEquityMXN }) => {
              const meta = ASSET_TYPE_META[asset.assetType];
              const Icon = meta.icon;
              return (
                <div
                  key={asset.id}
                  className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B]">
                        <Icon className="h-4.5 w-4.5 kux-accent-text" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {asset.name}
                          </h3>
                          <OwnerTag profile={profileMap.get(asset.ownerId ?? '')} compact />
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {meta.label} · Valuado el{' '}
                          <span className="font-mono tabular-nums">
                            {formatDateES(asset.valuationDate)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(asset)}
                        aria-label="Editar bien"
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePhysicalAsset(asset.id)}
                        aria-label="Eliminar bien"
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                    <div>
                      <div className="text-zinc-500">Valor comercial</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMXN(asset.estimatedValueMXN)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Deuda asociada</div>
                      <div
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          debtMXN > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-zinc-400'
                        }`}
                      >
                        {debtMXN > 0 ? formatMXN(debtMXN) : '$0.00'}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Valor neto</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMXN(netEquityMXN)}
                      </div>
                    </div>
                  </div>

                  {(asset.hasAssociatedDebt || asset.notes) && (
                    <div className="space-y-1 rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 text-[11px] text-zinc-500">
                      {asset.hasAssociatedDebt && (
                        <div className="flex items-center gap-1.5">
                          <Link2 className="h-3 w-3 shrink-0 text-amber-500" />
                          <span>
                            {isLinkedToAccount
                              ? `Vinculado a "${linkedAccountName}" (saldo sincronizado sin duplicar deuda global)`
                              : 'Crédito / hipoteca con saldo manual (incluido en Deuda total)'}
                          </span>
                        </div>
                      )}
                      {asset.notes && <p className="text-zinc-600 dark:text-zinc-400">{asset.notes}</p>}
                    </div>
                  )}
                </div>
              );
            }
          )}
        </div>
      )}

      {/* Modal: Create / Edit Physical Asset */}
      {modalOpen && (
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
                  {editingAsset ? 'Editar bien patrimonial' : 'Registrar bien patrimonial'}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Se integra automáticamente en el cálculo de Patrimonio Neto de KUX
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nombre del bien
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Departamento Narvarte, Mazda CX-30 2023, Terreno Querétaro"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo de bien
                  </label>
                  <select
                    value={assetType}
                    onChange={(e) => setAssetType(e.target.value as PhysicalAssetType)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {(Object.keys(ASSET_TYPE_META) as PhysicalAssetType[]).map((k) => (
                      <option key={k} value={k}>
                        {ASSET_TYPE_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Titular
                  </label>
                  <select
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  >
                    {financeVisibleProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id === activeProfile.id ? `${p.nombre} (Tú)` : p.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Valor comercial estimado actual (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={estimatedValueMXN}
                    onChange={(e) => setEstimatedValueMXN(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fecha de valuación
                  </label>
                  <input
                    type="date"
                    required
                    value={valuationDate}
                    onChange={(e) => setValuationDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              {/* Associated Mortgage / Credit Section */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3.5 space-y-3">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasAssociatedDebt}
                    onChange={(e) => setHasAssociatedDebt(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>¿Tiene crédito o hipoteca asociada?</span>
                </label>

                {hasAssociatedDebt && (
                  <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    {debtAccounts.length > 0 && (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDebtSourceMode('linked')}
                          className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                            debtSourceMode === 'linked'
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          Vincular crédito existente
                        </button>
                        <button
                          type="button"
                          onClick={() => setDebtSourceMode('manual')}
                          className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                            debtSourceMode === 'manual'
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          Capturar saldo manual
                        </button>
                      </div>
                    )}

                    {debtSourceMode === 'linked' && debtAccounts.length > 0 ? (
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">
                          Cuenta de crédito / préstamo vinculada
                        </label>
                        <select
                          value={linkedDebtAccountId}
                          onChange={(e) => setLinkedDebtAccountId(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                        >
                          {debtAccounts.map((acc) => {
                            const bal = debtAccountBalanceMap.get(acc.id)?.balanceMXN ?? 0;
                            return (
                              <option key={acc.id} value={acc.id}>
                                {acc.name} — Saldo actual {formatMXN(bal)}
                              </option>
                            );
                          })}
                        </select>
                        <p className="mt-1 text-[11px] text-zinc-500">
                          Como esta deuda ya existe en Cuentas y Tarjetas, KUX la muestra aquí sin restarla dos veces en tu Patrimonio Neto.
                        </p>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">
                          Saldo pendiente del crédito / hipoteca (MXN)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={associatedDebtMXN}
                          onChange={(e) => setAssociatedDebtMXN(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-3 py-2 font-mono text-sm tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Notas (opcional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Escritura, placas, ubicación o referencia de avalúo"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  {editingAsset ? 'Guardar cambios' : 'Guardar bien'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
