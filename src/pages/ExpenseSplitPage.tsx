import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Plus,
  ReceiptText,
  Save,
  Send,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  CircleRelationship,
  SplitBill,
  SplitItem,
  SplitMode,
  SplitParticipant,
  TipDistribution,
  TipMode,
} from '../types/finance';
import { getMexicoCityTodayISO } from '../engine/businessDays';
import { formatMXN, generateId, round2 } from '../utils/format';

const REL_LABELS: Record<CircleRelationship, string> = {
  partner: 'Pareja',
  family: 'Familia',
  friend: 'Amigo',
};

interface ParticipantBreakdown {
  participant: SplitParticipant;
  consumptionMXN: number;
  tipMXN: number;
  totalMXN: number;
  isPayer: boolean;
}

function computeSplitBreakdown(params: {
  participants: SplitParticipant[];
  mode: SplitMode;
  equalTotalMXN: number;
  items: SplitItem[];
  tipMode: TipMode;
  tipValue: number;
  tipDistribution: TipDistribution;
  payerParticipantId: string;
}): {
  subtotalMXN: number;
  totalTipMXN: number;
  grandTotalMXN: number;
  rows: ParticipantBreakdown[];
  unassignedItemsCount: number;
} {
  const {
    participants,
    mode,
    equalTotalMXN,
    items,
    tipMode,
    tipValue,
    tipDistribution,
    payerParticipantId,
  } = params;

  const count = participants.length;
  const consumptionMap = new Map<string, number>();
  for (const p of participants) {
    consumptionMap.set(p.id, 0);
  }

  let subtotalMXN = 0;
  let unassignedItemsCount = 0;

  if (mode === 'equal') {
    subtotalMXN = round2(Math.max(0, equalTotalMXN));
    if (count > 0 && subtotalMXN > 0) {
      const baseShare = Math.floor((subtotalMXN / count) * 100) / 100;
      let remainder = round2(subtotalMXN - baseShare * count);
      participants.forEach((p, idx) => {
        const extra = idx === 0 ? remainder : 0;
        if (idx === 0) remainder = 0;
        consumptionMap.set(p.id, round2(baseShare + extra));
      });
    }
  } else {
    const validIds = new Set(participants.map((p) => p.id));
    for (const item of items) {
      const price = Math.max(0, Number(item.priceMXN) || 0);
      if (price <= 0) continue;
      const activeConsumers = item.consumerIds.filter((cid) => validIds.has(cid));
      if (activeConsumers.length === 0) {
        unassignedItemsCount += 1;
        continue;
      }
      subtotalMXN = round2(subtotalMXN + price);
      const share = price / activeConsumers.length;
      for (const cid of activeConsumers) {
        consumptionMap.set(cid, (consumptionMap.get(cid) ?? 0) + share);
      }
    }
  }

  const cleanTipVal = Math.max(0, Number(tipValue) || 0);
  const totalTipMXN =
    tipMode === 'percent' ? round2(subtotalMXN * (cleanTipVal / 100)) : round2(cleanTipVal);

  const rows: ParticipantBreakdown[] = participants.map((participant) => {
    const rawCons = consumptionMap.get(participant.id) ?? 0;
    const consRounded = round2(rawCons);
    let tipShare = 0;
    if (totalTipMXN > 0 && count > 0) {
      if (tipDistribution === 'proportional' && subtotalMXN > 0) {
        tipShare = round2(totalTipMXN * (rawCons / subtotalMXN));
      } else {
        tipShare = round2(totalTipMXN / count);
      }
    }
    return {
      participant,
      consumptionMXN: consRounded,
      tipMXN: tipShare,
      totalMXN: round2(consRounded + tipShare),
      isPayer: participant.id === payerParticipantId,
    };
  });

  // Reconcile minor 1-cent rounding differences onto the first non-zero row
  const sumTotals = round2(rows.reduce((acc, r) => acc + r.totalMXN, 0));
  const grandTotalMXN = round2(subtotalMXN + totalTipMXN);
  const diff = round2(grandTotalMXN - sumTotals);
  if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05 && rows.length > 0) {
    const adjustIdx = rows.findIndex((r) => r.totalMXN > 0);
    const target = adjustIdx >= 0 ? rows[adjustIdx] : rows[0];
    target.tipMXN = round2(Math.max(0, target.tipMXN + diff));
    target.totalMXN = round2(target.consumptionMXN + target.tipMXN);
  }

  return {
    subtotalMXN,
    totalTipMXN,
    grandTotalMXN,
    rows,
    unassignedItemsCount,
  };
}

function buildWhatsAppSummary(params: {
  name: string;
  date: string;
  payerName: string;
  subtotalMXN: number;
  totalTipMXN: number;
  grandTotalMXN: number;
  rows: ParticipantBreakdown[];
}): string {
  const lines: string[] = [
    `*${params.name || 'Cuenta compartida'}* (${params.date})`,
    `Pagó el total: *${params.payerName}*`,
    `Subtotal: ${formatMXN(params.subtotalMXN)} | Propina: ${formatMXN(params.totalTipMXN)}`,
    `*Total: ${formatMXN(params.grandTotalMXN)}*`,
    '',
    '*Desglose por persona:*',
  ];

  for (const r of params.rows) {
    const status = r.isPayer
      ? '(Pagó la cuenta)'
      : r.totalMXN > 0
        ? `→ Transferir a ${params.payerName}`
        : '(Sin consumo)';
    lines.push(
      `• ${r.participant.name}: *${formatMXN(r.totalMXN)}* (Consumo ${formatMXN(r.consumptionMXN)} + Propina ${formatMXN(r.tipMXN)}) ${status}`
    );
  }

  lines.push('', 'Calculado con KUX');
  return lines.join('\n');
}

export const ExpenseSplitPage: React.FC = () => {
  const {
    rawDb,
    activeProfile,
    linkedCircleContacts,
    addTransaction,
    sendTransferNotice,
    addSplitBill,
    updateSplitBill,
    deleteSplitBill,
    notify,
  } = useFinance();

  const selfParticipantId = `part_${activeProfile.id}`;

  // Active user's own accounts for "Registrar mi parte en Movimientos"
  const myAccounts = useMemo(
    () =>
      rawDb.accounts.filter(
        (a) =>
          (a.ownerId === activeProfile.id || (!a.ownerId && rawDb.profiles[0]?.id === activeProfile.id)) &&
          a.status === 'active' &&
          (a.type === 'debit' || a.type === 'credit' || a.type === 'loan')
      ),
    [rawDb.accounts, rawDb.profiles, activeProfile.id]
  );

  // Builder state
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [billName, setBillName] = useState('Cena con amigos');
  const [billDate, setBillDate] = useState(() => getMexicoCityTodayISO());
  const [participants, setParticipants] = useState<SplitParticipant[]>(() => {
    const initial: SplitParticipant[] = [
      {
        id: selfParticipantId,
        name: activeProfile.nombre,
        profileId: activeProfile.id,
        isGuest: false,
      },
    ];
    for (const c of linkedCircleContacts.slice(0, 2)) {
      initial.push({
        id: `part_${c.profile.id}`,
        name: c.profile.nombre,
        profileId: c.profile.id,
        isGuest: false,
      });
    }
    return initial;
  });
  const [payerParticipantId, setPayerParticipantId] = useState<string>(selfParticipantId);
  const [guestNameInput, setGuestNameInput] = useState('');

  const [mode, setMode] = useState<SplitMode>('equal');
  const [equalTotalInput, setEqualTotalInput] = useState('1200');
  const [items, setItems] = useState<SplitItem[]>([
    {
      id: generateId('item'),
      name: 'Platillos al centro',
      priceMXN: 600,
      consumerIds: [selfParticipantId],
    },
  ]);

  const [tipMode, setTipMode] = useState<TipMode>('percent');
  const [tipValueInput, setTipValueInput] = useState('10');
  const [tipDistribution, setTipDistribution] = useState<TipDistribution>('proportional');

  const [registerAccountId, setRegisterAccountId] = useState<string>(myAccounts[0]?.id ?? '');
  const [myShareRegistered, setMyShareRegistered] = useState(false);
  const [noticesAlreadySent, setNoticesAlreadySent] = useState(false);
  const [copiedWA, setCopiedWA] = useState(false);

  // Keep registerAccountId synced when profile/accounts change
  useEffect(() => {
    if (!myAccounts.some((a) => a.id === registerAccountId)) {
      setRegisterAccountId(myAccounts[0]?.id ?? '');
    }
  }, [myAccounts, registerAccountId]);

  // Keep payer valid if participants change
  useEffect(() => {
    if (participants.length > 0 && !participants.some((p) => p.id === payerParticipantId)) {
      setPayerParticipantId(participants[0].id);
    }
  }, [participants, payerParticipantId]);

  const breakdown = useMemo(
    () =>
      computeSplitBreakdown({
        participants,
        mode,
        equalTotalMXN: Number(equalTotalInput) || 0,
        items,
        tipMode,
        tipValue: Number(tipValueInput) || 0,
        tipDistribution,
        payerParticipantId,
      }),
    [participants, mode, equalTotalInput, items, tipMode, tipValueInput, tipDistribution, payerParticipantId]
  );

  const payerParticipant =
    participants.find((p) => p.id === payerParticipantId) ?? participants[0];

  const myRow = breakdown.rows.find((r) => r.participant.profileId === activeProfile.id);

  // KUX-linked recipients (excluding guests and the payer) who owe > 0
  const kuxDebtors = useMemo(
    () =>
      breakdown.rows.filter(
        (r) =>
          !r.isPayer &&
          !r.participant.isGuest &&
          Boolean(r.participant.profileId) &&
          r.participant.profileId !== activeProfile.id &&
          r.totalMXN > 0
      ),
    [breakdown.rows, activeProfile.id]
  );

  const toggleCircleParticipant = (profileId: string, name: string) => {
    const pid = `part_${profileId}`;
    const exists = participants.some((p) => p.id === pid);
    if (exists) {
      if (participants.length <= 1) {
        notify('Debe haber al menos 1 participante en la cuenta.', 'error');
        return;
      }
      setParticipants((prev) => prev.filter((p) => p.id !== pid));
      setItems((prev) =>
        prev.map((it) => ({
          ...it,
          consumerIds: it.consumerIds.filter((c) => c !== pid),
        }))
      );
    } else {
      setParticipants((prev) => [...prev, { id: pid, name, profileId, isGuest: false }]);
    }
  };

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = guestNameInput.trim();
    if (!trimmed) return;
    const newGuest: SplitParticipant = {
      id: generateId('guest'),
      name: trimmed,
      isGuest: true,
    };
    setParticipants((prev) => [...prev, newGuest]);
    setGuestNameInput('');
  };

  const handleRemoveParticipant = (pid: string) => {
    if (participants.length <= 1) {
      notify('Debe haber al menos 1 participante.', 'error');
      return;
    }
    setParticipants((prev) => prev.filter((p) => p.id !== pid));
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        consumerIds: it.consumerIds.filter((c) => c !== pid),
      }))
    );
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: generateId('item'),
        name: '',
        priceMXN: 0,
        consumerIds: participants.map((p) => p.id),
      },
    ]);
  };

  const handleUpdateItem = (itemId: string, patch: Partial<SplitItem>) => {
    setItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it)));
  };

  const handleToggleItemConsumer = (itemId: string, pid: string) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const has = it.consumerIds.includes(pid);
        return {
          ...it,
          consumerIds: has
            ? it.consumerIds.filter((c) => c !== pid)
            : [...it.consumerIds, pid],
        };
      })
    );
  };

  const handleSelectAllConsumers = (itemId: string) => {
    const allIds = participants.map((p) => p.id);
    setItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, consumerIds: allIds } : it))
    );
  };

  const handleRemoveItem = (itemId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  const resetBuilder = () => {
    setEditingBillId(null);
    setBillName('Nueva salida');
    setBillDate(getMexicoCityTodayISO());
    const defaults: SplitParticipant[] = [
      {
        id: selfParticipantId,
        name: activeProfile.nombre,
        profileId: activeProfile.id,
        isGuest: false,
      },
    ];
    setParticipants(defaults);
    setPayerParticipantId(selfParticipantId);
    setMode('equal');
    setEqualTotalInput('');
    setItems([
      {
        id: generateId('item'),
        name: '',
        priceMXN: 0,
        consumerIds: [selfParticipantId],
      },
    ]);
    setTipMode('percent');
    setTipValueInput('10');
    setTipDistribution('proportional');
    setMyShareRegistered(false);
    setNoticesAlreadySent(false);
  };

  const loadSavedBill = (bill: SplitBill) => {
    setEditingBillId(bill.id);
    setBillName(bill.name);
    setBillDate(bill.date);
    setParticipants(bill.participants);
    setPayerParticipantId(bill.payerParticipantId);
    setMode(bill.mode);
    setEqualTotalInput(String(bill.equalTotalMXN || ''));
    setItems(bill.items.length > 0 ? bill.items : []);
    setTipMode(bill.tipMode);
    setTipValueInput(String(bill.tipValue || 0));
    setTipDistribution(bill.tipDistribution);
    setMyShareRegistered(Boolean(bill.myShareRegisteredTxId));
    setNoticesAlreadySent(Boolean(bill.noticesSent));
    notify(`Salida "${bill.name}" cargada en el editor.`, 'info');
  };

  const handleSaveBill = (): SplitBill => {
    const payload = {
      name: billName.trim() || 'Cuenta compartida',
      date: billDate || getMexicoCityTodayISO(),
      payerParticipantId,
      mode,
      equalTotalMXN: round2(Number(equalTotalInput) || 0),
      participants,
      items,
      tipMode,
      tipValue: Number(tipValueInput) || 0,
      tipDistribution,
      myShareRegisteredTxId: myShareRegistered ? 'registered' : undefined,
      noticesSent: noticesAlreadySent,
    };

    if (editingBillId) {
      const existing = (rawDb.splitBills ?? []).find((b) => b.id === editingBillId);
      if (existing) {
        const updated: SplitBill = { ...existing, ...payload };
        updateSplitBill(updated);
        notify(`División "${updated.name}" actualizada.`);
        return updated;
      }
    }

    const created = addSplitBill(payload);
    setEditingBillId(created.id);
    return created;
  };

  const handleRegisterMyShare = () => {
    if (!myRow || myRow.totalMXN <= 0) {
      notify('Tu parte actual es $0.00; agrega montos antes de registrar.', 'error');
      return;
    }
    if (!registerAccountId) {
      notify('Crea o selecciona una cuenta tuya para registrar tu gasto.', 'error');
      return;
    }
    const targetAcc = myAccounts.find((a) => a.id === registerAccountId);
    if (!targetAcc) {
      notify('Cuenta seleccionada no válida.', 'error');
      return;
    }

    const tx = addTransaction({
      ownerId: activeProfile.id,
      type: 'expense',
      description: `Mi parte · ${billName.trim() || 'Cuenta compartida'}`,
      amountOriginal: myRow.totalMXN,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: myRow.totalMXN,
      date: billDate || getMexicoCityTodayISO(),
      categoryId: 'cat-dining',
      accountId: targetAcc.id,
      paymentMethod: targetAcc.type === 'credit' ? 'Tarjeta de crédito' : 'Tarjeta de débito',
      merchant: billName.trim() || 'División de gastos',
      notes: `Consumo ${formatMXN(myRow.consumptionMXN)} + propina ${formatMXN(myRow.tipMXN)}. Pagó: ${payerParticipant?.name ?? activeProfile.nombre}.`,
      tags: ['division-gastos'],
      status: 'confirmed',
    });

    setMyShareRegistered(true);
    if (editingBillId) {
      const existing = (rawDb.splitBills ?? []).find((b) => b.id === editingBillId);
      if (existing) {
        updateSplitBill({ ...existing, myShareRegisteredTxId: tx.id });
      }
    }
  };

  const handleSendNoticesToFriends = () => {
    if (kuxDebtors.length === 0) {
      notify(
        'No hay contactos de tu círculo KUX con monto pendiente por cobrar (los invitados rápidos no tienen cuenta KUX).',
        'info'
      );
      return;
    }

    const saved = handleSaveBill();
    let count = 0;
    for (const row of kuxDebtors) {
      if (!row.participant.profileId) continue;
      const sent = sendTransferNotice({
        toProfileId: row.participant.profileId,
        kind: 'split_charge',
        amountMXN: row.totalMXN,
        concept: `Te corresponde ${formatMXN(row.totalMXN)} de "${saved.name}"`,
        date: saved.date,
        splitBillId: saved.id,
      });
      if (sent) count += 1;
    }

    if (count > 0) {
      setNoticesAlreadySent(true);
      updateSplitBill({ ...saved, noticesSent: true });
      notify(`Se enviaron ${count} actualización(es) de cobro a tus contactos en KUX.`);
    }
  };

  const handleCopyWhatsApp = async () => {
    const text = buildWhatsAppSummary({
      name: billName.trim() || 'Cuenta compartida',
      date: billDate,
      payerName: payerParticipant?.name ?? activeProfile.nombre,
      subtotalMXN: breakdown.subtotalMXN,
      totalTipMXN: breakdown.totalTipMXN,
      grandTotalMXN: breakdown.grandTotalMXN,
      rows: breakdown.rows,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWA(true);
      notify('Resumen copiado y listo para pegar en WhatsApp.');
      setTimeout(() => setCopiedWA(false), 2200);
    } catch {
      notify('No se pudo acceder al portapapeles en este navegador.', 'error');
    }
  };

  const savedBills = rawDb.splitBills ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            División de Gastos
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Divide cuentas en partes iguales o por platillo, calcula propina, registra tu parte y avisa a tus amigos en KUX.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetBuilder}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva salida
          </button>
          <button
            type="button"
            onClick={handleSaveBill}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg kux-btn-primary px-3.5 py-1.5 text-xs font-semibold shadow-xs"
          >
            <Save className="h-3.5 w-3.5" />
            Guardar salida
          </button>
        </div>
      </div>

      {/* Main Builder + Live Breakdown Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols): Editor */}
        <div className="space-y-5 lg:col-span-7">
          {/* 1. General Bill Details */}
          <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nombre de la cuenta o salida
                </label>
                <input
                  type="text"
                  value={billName}
                  onChange={(e) => setBillName(e.target.value)}
                  placeholder="Ej. Cena tacos, Viaje Valle de Bravo..."
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Fecha
                </label>
                <input
                  type="date"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                ¿Quién pagó el total de la cuenta?
              </label>
              <select
                value={payerParticipantId}
                onChange={(e) => setPayerParticipantId(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-100"
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.profileId === activeProfile.id ? '(Tú)' : p.isGuest ? '(Invitado)' : '(En KUX)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2. Participants (Circle + Quick Guests) */}
          <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Participantes ({participants.length})
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Selecciona personas de tu círculo KUX o agrega invitados rápidos.
                </p>
              </div>
              <Users className="h-4 w-4 text-zinc-400" />
            </div>

            {/* Circle Toggle Buttons */}
            <div className="flex flex-wrap gap-2">
              {/* Active User */}
              {(() => {
                const selected = participants.some((p) => p.id === selfParticipantId);
                return (
                  <button
                    type="button"
                    onClick={() => toggleCircleParticipant(activeProfile.id, activeProfile.nombre)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? 'kux-nav-active'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" />}
                    {activeProfile.nombre} (Tú)
                  </button>
                );
              })()}

              {/* Linked Circle Contacts */}
              {linkedCircleContacts.map(({ link, profile }) => {
                const pid = `part_${profile.id}`;
                const selected = participants.some((p) => p.id === pid);
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => toggleCircleParticipant(profile.id, profile.nombre)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? 'kux-nav-active'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" />}
                    <span>{profile.nombre}</span>
                    <span className="text-[10px] opacity-70">· {REL_LABELS[link.relationship]}</span>
                  </button>
                );
              })}
            </div>

            {/* Quick Guests List */}
            {participants.some((p) => p.isGuest) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {participants
                  .filter((p) => p.isGuest)
                  .map((g) => (
                    <div
                      key={g.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-800 dark:text-zinc-100"
                    >
                      <span>{g.name} (Invitado)</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveParticipant(g.id)}
                        aria-label={`Quitar a ${g.name}`}
                        className="text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {/* Add Quick Guest Form */}
            <form onSubmit={handleAddGuest} className="flex gap-2">
              <input
                type="text"
                value={guestNameInput}
                onChange={(e) => setGuestNameInput(e.target.value)}
                placeholder="Agregar invitado rápido (ej. Fer, Sofi)..."
                className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Agregar
              </button>
            </form>
          </div>

          {/* 3. Split Mode: Equal vs Itemized */}
          <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Modo de división
              </h3>
              <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('equal')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'equal'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Partes iguales
                </button>
                <button
                  type="button"
                  onClick={() => setMode('itemized')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'itemized'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Cada quien lo suyo (por consumo)
                </button>
              </div>
            </div>

            {mode === 'equal' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Subtotal de la cuenta antes de propina ($ MXN)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={equalTotalInput}
                  onChange={(e) => setEqualTotalInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2.5 font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-100"
                />
              </div>
            ) : (
              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                        placeholder={`Platillo o bebida #${idx + 1}`}
                        className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.priceMXN || ''}
                          onChange={(e) =>
                            handleUpdateItem(item.id, {
                              priceMXN: Number(e.target.value) || 0,
                            })
                          }
                          placeholder="$0.00"
                          className="w-28 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label="Eliminar platillo"
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Who consumed this item? */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 mr-1">
                        Consumió:
                      </span>
                      {participants.map((p) => {
                        const checked = item.consumerIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleToggleItemConsumer(item.id, p.id)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                              checked
                                ? 'kux-nav-active'
                                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {p.name.split(' ')[0]}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => handleSelectAllConsumers(item.id)}
                        className="ml-auto text-[11px] font-medium kux-accent-text hover:underline"
                      >
                        Todos
                      </button>
                    </div>
                  </div>
                ))}

                {breakdown.unassignedItemsCount > 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Hay {breakdown.unassignedItemsCount} platillo(s) sin participantes seleccionados; marca quién lo consumió para incluirlo en el total.
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleAddItem}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar platillo o bebida
                </button>
              </div>
            )}
          </div>

          {/* 4. Optional Tip Configuration */}
          <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Propina (opcional)
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Calcula por porcentaje o monto fijo y elige cómo repartirla.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setTipMode('percent');
                    setTipValueInput('10');
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    tipMode === 'percent'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  Porcentaje (%)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipMode('fixed');
                    setTipValueInput('0');
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    tipMode === 'fixed'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  Monto fijo ($)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  {tipMode === 'percent' ? 'Porcentaje de propina (%)' : 'Monto total de propina ($ MXN)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={tipValueInput}
                    onChange={(e) => setTipValueInput(e.target.value)}
                    className="w-28 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                  />
                  {tipMode === 'percent' && (
                    <div className="flex flex-wrap gap-1">
                      {['0', '10', '15', '20'].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setTipValueInput(pct)}
                          className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold ${
                            tipValueInput === pct
                              ? 'kux-nav-active'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Reparto de propina
                </label>
                <select
                  value={tipDistribution}
                  onChange={(e) => setTipDistribution(e.target.value as TipDistribution)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                >
                  <option value="proportional">Proporcional al consumo</option>
                  <option value="equal">Partes iguales</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): Final Breakdown & Actions */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-20 space-y-4">
            <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800/80 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Desglose final
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Pagó: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{payerParticipant?.name ?? activeProfile.nombre}</span>
                  </p>
                </div>
                <ReceiptText className="h-5 w-5 kux-accent-text" />
              </div>

              {/* Totals Strip */}
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-3 text-center">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Subtotal</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(breakdown.subtotalMXN)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Propina</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(breakdown.totalTipMXN)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Total</p>
                  <p className="mt-0.5 font-mono text-sm font-bold tabular-nums kux-accent-text">
                    {formatMXN(breakdown.grandTotalMXN)}
                  </p>
                </div>
              </div>

              {/* Per-person list */}
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {breakdown.rows.map((row) => (
                  <div key={row.participant.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {row.participant.name}
                          {row.participant.profileId === activeProfile.id && (
                            <span className="ml-1 text-[11px] kux-accent-text">(Tú)</span>
                          )}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          Consumo {formatMXN(row.consumptionMXN)} + Propina {formatMXN(row.tipMXN)}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-zinc-900 dark:text-zinc-50 shrink-0">
                        {formatMXN(row.totalMXN)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      {row.isPayer
                        ? 'Pagó el total de la cuenta'
                        : row.totalMXN > 0
                          ? `Debe transferirle ${formatMXN(row.totalMXN)} a ${payerParticipant?.name ?? 'pagador'}`
                          : 'Sin consumo asignado'}
                    </p>
                  </div>
                ))}
              </div>

              {/* Action 1: Register My Share in Movimientos */}
              {myRow && myRow.totalMXN > 0 && (
                <div className="border-t border-zinc-200/80 dark:border-zinc-800/80 pt-4 space-y-2">
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Cuenta para registrar tu parte ({formatMXN(myRow.totalMXN)})
                  </label>
                  <select
                    value={registerAccountId}
                    onChange={(e) => setRegisterAccountId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {myAccounts.length === 0 ? (
                      <option value="">No tienes cuentas activas</option>
                    ) : (
                      myAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.type === 'credit' ? 'TDC' : 'Débito'})
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={myAccounts.length === 0 || myShareRegistered}
                    onClick={handleRegisterMyShare}
                    className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl kux-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {myShareRegistered ? (
                      <>
                        <Check className="h-4 w-4" />
                        Tu parte ya quedó registrada en Movimientos
                      </>
                    ) : (
                      <>
                        <Wallet className="h-4 w-4" />
                        Registrar mi parte en Movimientos ({formatMXN(myRow.totalMXN)})
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Action 2 & 3: Send KUX Notices + Copy WhatsApp Summary */}
              <div className="space-y-2 border-t border-zinc-200/80 dark:border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={handleSendNoticesToFriends}
                  className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 transition-opacity"
                >
                  <Send className="h-3.5 w-3.5" />
                  {noticesAlreadySent
                    ? 'Volver a enviar aviso/cobro a amigos en KUX'
                    : `Enviar actualización/cobro a amigos en KUX (${kuxDebtors.length})`}
                </button>

                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  {copiedWA ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      Resumen copiado para WhatsApp
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar resumen para WhatsApp
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Splits History */}
      {savedBills.length > 0 && (
        <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Historial de divisiones guardadas ({savedBills.length})
          </h3>
          <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {savedBills.map((bill) => {
              const calc = computeSplitBreakdown({
                participants: bill.participants,
                mode: bill.mode,
                equalTotalMXN: bill.equalTotalMXN,
                items: bill.items,
                tipMode: bill.tipMode,
                tipValue: bill.tipValue,
                tipDistribution: bill.tipDistribution,
                payerParticipantId: bill.payerParticipantId,
              });
              return (
                <div
                  key={bill.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {bill.name}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {bill.date} · {bill.participants.length} personas ·{' '}
                      {bill.mode === 'equal' ? 'Partes iguales' : 'Por consumo'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMXN(calc.grandTotalMXN)}
                    </span>
                    <button
                      type="button"
                      onClick={() => loadSavedBill(bill)}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSplitBill(bill.id)}
                      aria-label={`Eliminar ${bill.name}`}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
