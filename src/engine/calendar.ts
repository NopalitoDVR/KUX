import { FinanceDatabase } from '../types/finance';
import { computeAccountBalanceMXN, getEffectiveExpenseChargeMXN } from './accounting';
import { resolveOccurrencesInRange, ResolvedOccurrence } from './automations';
import { formatISOParts, getDaysInMonth, getMexicoCityTodayISO } from './businessDays';
import { getCreditCardAnnualFeeForMonth } from './installments';
import { formatMXN, MONTHS_FULL_ES, MONTHS_SHORT_ES, round2 } from '../utils/format';

export interface CalendarDayEvent {
  id: string;
  date: string;
  day: number;
  title: string;
  subtitle: string;
  kind:
    | 'cutoff'
    | 'payment_due'
    | 'msi'
    | 'annual_fee'
    | 'automation'
    | 'income'
    | 'expense'
    | 'card_payment'
    | 'investment';
  amountMXN?: number;
  cashflowImpactMXN: number; // positive = inflow to liquid balance, negative = outflow
  statusLabel?: string;
  occurrence?: ResolvedOccurrence;
}

export interface CalendarMonthSummary {
  year: number;
  monthIndex: number; // 0..11
  name: string;
  shortName: string;
  ingresosMXN: number;
  gastosMXN: number;
  pagosTarjetasMXN: number;
  mensualidadesMsiMXN: number;
  anualidadesMXN: number;
  inversionesMXN: number;
  compromisosProgramadosMXN: number;
  netoMXN: number;
  eventsCount: number;
  cutoffsCount: number;
  dueDatesCount: number;
  pendingAutomationsCount: number;
}

export interface CalendarDayDetail {
  date: string;
  day: number;
  inflowsMXN: number;
  outflowsMXN: number;
  scheduledCommitmentsMXN: number;
  netDeltaMXN: number;
  projectedClosingBalanceMXN: number;
  events: CalendarDayEvent[];
}

export function computeAnnualCalendarSummaries(
  db: FinanceDatabase,
  year: number
): CalendarMonthSummary[] {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const occurrences = resolveOccurrencesInRange(db, yearStart, yearEnd);
  const activeCards = db.accounts.filter((a) => a.type === 'credit' && a.status === 'active');

  return MONTHS_FULL_ES.map((name, mIdx) => {
    const ymPrefix = `${year}-${String(mIdx + 1).padStart(2, '0')}`;

    let ingresosMXN = 0;
    let gastosMXN = 0;
    let pagosTarjetasMXN = 0;
    let inversionesMXN = 0;
    let txEventsCount = 0;

    for (const tx of db.transactions) {
      if (tx.status !== 'confirmed' || !tx.date.startsWith(ymPrefix)) continue;
      txEventsCount++;
      if (tx.type === 'income') ingresosMXN = round2(ingresosMXN + tx.amountMXN);
      else if (tx.type === 'expense') gastosMXN = round2(gastosMXN + getEffectiveExpenseChargeMXN(tx));
      else if (tx.type === 'card_payment') pagosTarjetasMXN = round2(pagosTarjetasMXN + tx.amountMXN);
      else if (tx.type === 'investment') inversionesMXN = round2(inversionesMXN + tx.amountMXN);
    }

    let mensualidadesMsiMXN = 0;
    let msiEventsCount = 0;
    for (const plan of db.installmentPlans) {
      for (const entry of plan.entries) {
        if (entry.dueDate.startsWith(ymPrefix)) {
          mensualidadesMsiMXN = round2(mensualidadesMsiMXN + entry.amountMXN);
          msiEventsCount++;
        }
      }
    }

    let anualidadesMXN = 0;
    let annualFeeEventsCount = 0;
    for (const card of activeCards) {
      if (card.type !== 'credit') continue;
      const af = getCreditCardAnnualFeeForMonth(card, mIdx + 1, year);
      if (af && af.status !== 'exempt') {
        if (af.status !== 'paid') {
          anualidadesMXN = round2(anualidadesMXN + af.totalMXN);
        }
        annualFeeEventsCount++;
      }
    }

    let compromisosProgramadosMXN = anualidadesMXN;
    let pendingAutomationsCount = 0;
    for (const occ of occurrences) {
      if (!occ.effectiveDate.startsWith(ymPrefix)) continue;
      if (occ.status === 'scheduled' || occ.status === 'pending' || occ.status === 'failed') {
        pendingAutomationsCount++;
        if (occ.rule.type !== 'income') {
          compromisosProgramadosMXN = round2(compromisosProgramadosMXN + occ.amountMXN);
        }
      }
    }

    return {
      year,
      monthIndex: mIdx,
      name,
      shortName: MONTHS_SHORT_ES[mIdx],
      ingresosMXN,
      gastosMXN,
      pagosTarjetasMXN,
      mensualidadesMsiMXN,
      anualidadesMXN,
      inversionesMXN,
      compromisosProgramadosMXN,
      netoMXN: round2(ingresosMXN - gastosMXN),
      eventsCount:
        txEventsCount +
        msiEventsCount +
        annualFeeEventsCount +
        pendingAutomationsCount +
        activeCards.length * 2,
      cutoffsCount: activeCards.length,
      dueDatesCount: activeCards.length,
      pendingAutomationsCount,
    };
  });
}

export function computeMonthlyCalendarDetail(
  db: FinanceDatabase,
  year: number,
  monthIndex0: number
): {
  openingLiquidBalanceMXN: number;
  days: CalendarDayDetail[];
} {
  const month1to12 = monthIndex0 + 1;
  const totalDays = getDaysInMonth(year, month1to12);
  const monthStart = formatISOParts(year, month1to12, 1);
  const monthEnd = formatISOParts(year, month1to12, totalDays);
  const ymPrefix = `${year}-${String(month1to12).padStart(2, '0')}`;
  const todayISO = getMexicoCityTodayISO();

  // Compute liquid debit balance as of day before monthStart
  const prevMonthYear = monthIndex0 === 0 ? year - 1 : year;
  const prevMonth1to12 = monthIndex0 === 0 ? 12 : monthIndex0;
  const prevEndISO = formatISOParts(
    prevMonthYear,
    prevMonth1to12,
    getDaysInMonth(prevMonthYear, prevMonth1to12)
  );

  const debitAccounts = db.accounts.filter((a) => a.type === 'debit');
  const debitIdSet = new Set(debitAccounts.map((a) => a.id));
  const accountMap = new Map(db.accounts.map((a) => [a.id, a]));

  // For future months beyond today, anchor opening balance on current real debit balance
  const balanceAnchorDate = prevEndISO > todayISO ? todayISO : prevEndISO;
  let openingLiquidBalanceMXN = 0;
  for (const acc of debitAccounts) {
    openingLiquidBalanceMXN = round2(
      openingLiquidBalanceMXN + computeAccountBalanceMXN(acc, db.transactions, balanceAnchorDate)
    );
  }

  const eventsByDay = new Map<number, CalendarDayEvent[]>();
  const pushEvent = (day: number, ev: CalendarDayEvent) => {
    const arr = eventsByDay.get(day) ?? [];
    arr.push(ev);
    eventsByDay.set(day, arr);
  };

  // 1. Active credit card cutoffs & payment due dates
  for (const acc of db.accounts) {
    if (acc.type !== 'credit' || acc.status !== 'active') continue;
    const cutDay = Math.min(acc.cutoffDay, totalDays);
    pushEvent(cutDay, {
      id: `cut_${acc.id}_${ymPrefix}`,
      date: formatISOParts(year, month1to12, cutDay),
      day: cutDay,
      title: `Fecha de corte · ${acc.name}`,
      subtitle: `${acc.bank} · Cierre de periodo`,
      kind: 'cutoff',
      cashflowImpactMXN: 0,
    });

    const dueDay = Math.min(acc.paymentDueDay, totalDays);
    pushEvent(dueDay, {
      id: `due_${acc.id}_${ymPrefix}`,
      date: formatISOParts(year, month1to12, dueDay),
      day: dueDay,
      title: `Fecha límite de pago · ${acc.name}`,
      subtitle: `${acc.bank} · Pago para no generar intereses`,
      kind: 'payment_due',
      cashflowImpactMXN: 0,
    });

    const af = getCreditCardAnnualFeeForMonth(acc, month1to12, year);
    if (af && af.status !== 'exempt') {
      const afDay = Math.min(af.day, totalDays);
      const isDeferred = Boolean(af.isDeferredSubtotal && af.totalInstallments && af.installmentNumber);
      pushEvent(afDay, {
        id: `af_${acc.id}_${ymPrefix}`,
        date: formatISOParts(year, month1to12, afDay),
        day: afDay,
        title: isDeferred
          ? `Anualidad diferida (${af.installmentNumber}/${af.totalInstallments}) · ${acc.name}`
          : `Anualidad tarjeta · ${acc.name}`,
        subtitle: isDeferred
          ? af.ivaMXN > 0
            ? `${acc.bank} · Subtotal ${formatMXN(af.baseMXN)} + IVA (${af.ivaPct}%) ${formatMXN(af.ivaMXN)} en 1er corte · ${af.cycleSummaryLabel}`
            : `${acc.bank} · Cuota subtotal ${formatMXN(af.baseMXN)} · ${af.cycleSummaryLabel}`
          : af.ivaMXN > 0
            ? `${acc.bank} · Base ${formatMXN(af.baseMXN)} + IVA (${af.ivaPct}%) ${formatMXN(af.ivaMXN)} · ${af.cycleSummaryLabel}`
            : `${acc.bank} · ${af.cycleSummaryLabel}`,
        kind: 'annual_fee',
        amountMXN: af.totalMXN,
        cashflowImpactMXN: 0, // charged to card
        statusLabel: isDeferred ? `Anualidad ${af.installmentNumber}/${af.totalInstallments}` : 'Anualidad',
      });
    }
  }

  // 2. MSI, Deferred & "Pagar hasta..." entries in this month
  for (const plan of db.installmentPlans) {
    const cardName = accountMap.get(plan.accountId)?.name ?? 'Tarjeta';
    const kindLabel =
      plan.kind === 'msi'
        ? 'MSI'
        : plan.kind === 'deferred_fee'
          ? 'Comisión + IVA'
          : plan.kind === 'one_time_deferred'
            ? plan.payUntilLabel || 'Pago diferido'
            : 'Con intereses';
    for (const entry of plan.entries) {
      if (!entry.dueDate.startsWith(ymPrefix)) continue;
      const day = Number(entry.dueDate.slice(8, 10));
      pushEvent(day, {
        id: `msi_${plan.id}_${entry.installmentNumber}`,
        date: entry.dueDate,
        day,
        title: plan.description,
        subtitle: `${cardName} · Cuota ${entry.installmentNumber}/${plan.totalMonths} (${kindLabel})${
          plan.payUntilLabel && plan.kind !== 'one_time_deferred' ? ` · ${plan.payUntilLabel}` : ''
        }`,
        kind: 'msi',
        amountMXN: entry.amountMXN,
        cashflowImpactMXN: 0, // billed on credit card, paid via card_payment
        statusLabel: entry.status === 'paid' ? 'Pagada' : 'Pendiente',
      });
    }
  }

  // 3. Confirmed transactions in this month
  for (const tx of db.transactions) {
    if (tx.status !== 'confirmed' || !tx.date.startsWith(ymPrefix)) continue;
    const day = Number(tx.date.slice(8, 10));
    const srcName = accountMap.get(tx.accountId)?.name ?? 'Cuenta';

    let cashImpact = 0;
    if (tx.type === 'income' && debitIdSet.has(tx.accountId)) cashImpact = tx.amountMXN;
    else if (tx.type === 'expense' && debitIdSet.has(tx.accountId)) {
      cashImpact = -getEffectiveExpenseChargeMXN(tx);
    } else if (tx.type === 'card_payment' && debitIdSet.has(tx.accountId)) {
      cashImpact = -tx.amountMXN;
    } else if (tx.type === 'cash_withdrawal') {
      const fromDebit = debitIdSet.has(tx.accountId);
      const toDebit = Boolean(tx.toAccountId && debitIdSet.has(tx.toAccountId));
      if (!fromDebit && toDebit) cashImpact = tx.amountMXN;
      else if (fromDebit && !toDebit) cashImpact = -tx.amountMXN;
      else cashImpact = 0;
    } else if (tx.type === 'investment' && debitIdSet.has(tx.accountId)) {
      cashImpact = -tx.amountMXN;
    } else if (tx.type === 'withdrawal' && tx.toAccountId && debitIdSet.has(tx.toAccountId)) {
      cashImpact = tx.amountMXN;
    }

    const kind: CalendarDayEvent['kind'] =
      tx.type === 'income'
        ? 'income'
        : tx.type === 'card_payment'
          ? 'card_payment'
          : tx.type === 'investment'
            ? 'investment'
            : 'expense';

    const feeNote =
      tx.type === 'cash_withdrawal' && tx.cashWithdrawalFee && tx.cashWithdrawalFee.totalFeeMXN > 0
        ? ` · Cargo tarjeta ${formatMXN(tx.cashWithdrawalFee.totalCardChargeMXN)}`
        : '';

    pushEvent(day, {
      id: `tx_${tx.id}`,
      date: tx.date,
      day,
      title: tx.description,
      subtitle: `${srcName}${tx.merchant ? ` · ${tx.merchant}` : ''}${feeNote}`,
      kind,
      amountMXN: tx.amountMXN,
      cashflowImpactMXN: round2(cashImpact),
      statusLabel: 'Confirmado',
    });
  }

  // 4. Scheduled / Pending / Failed Automation occurrences in this month
  const occurrences = resolveOccurrencesInRange(db, monthStart, monthEnd, todayISO);
  for (const occ of occurrences) {
    if (occ.status === 'confirmed' || occ.status === 'skipped') continue; // confirmed already represented by real transaction
    const day = Number(occ.effectiveDate.slice(8, 10));
    const isInflow = occ.rule.type === 'income';
    const affectsDebit =
      debitIdSet.has(occ.rule.accountId) ||
      (occ.rule.toAccountId ? debitIdSet.has(occ.rule.toAccountId) : false);

    let cashImpact = 0;
    if (isInflow && debitIdSet.has(occ.rule.accountId)) cashImpact = occ.amountMXN;
    else if (!isInflow && affectsDebit && occ.rule.type !== 'transfer') cashImpact = -occ.amountMXN;

    pushEvent(day, {
      id: `occ_${occ.id}`,
      date: occ.effectiveDate,
      day,
      title: occ.rule.name,
      subtitle: `Automatización · ${
        occ.adjustedFromOriginal ? `Ajustada de ${occ.originalDate}` : occ.rule.merchant || 'Programada'
      }`,
      kind: 'automation',
      amountMXN: occ.amountMXN,
      cashflowImpactMXN: round2(cashImpact),
      statusLabel:
        occ.status === 'failed'
          ? 'Fallido'
          : occ.status === 'pending'
            ? 'Pendiente'
            : 'Programado',
      occurrence: occ,
    });
  }

  // Build day-by-day running projected cashflow
  let runningBalance = openingLiquidBalanceMXN;
  const days: CalendarDayDetail[] = [];

  for (let d = 1; d <= totalDays; d++) {
    const dateISO = formatISOParts(year, month1to12, d);
    const evs = eventsByDay.get(d) ?? [];

    let inflowsMXN = 0;
    let outflowsMXN = 0;
    let scheduledCommitmentsMXN = 0;
    let netDeltaMXN = 0;

    for (const ev of evs) {
      if (ev.cashflowImpactMXN > 0) inflowsMXN = round2(inflowsMXN + ev.cashflowImpactMXN);
      if (ev.cashflowImpactMXN < 0) outflowsMXN = round2(outflowsMXN + Math.abs(ev.cashflowImpactMXN));
      if (ev.kind === 'automation' && ev.occurrence && ev.occurrence.rule.type !== 'income') {
        scheduledCommitmentsMXN = round2(scheduledCommitmentsMXN + (ev.amountMXN ?? 0));
      }
      netDeltaMXN = round2(netDeltaMXN + ev.cashflowImpactMXN);
    }

    runningBalance = round2(runningBalance + netDeltaMXN);

    days.push({
      date: dateISO,
      day: d,
      inflowsMXN,
      outflowsMXN,
      scheduledCommitmentsMXN,
      netDeltaMXN,
      projectedClosingBalanceMXN: runningBalance,
      events: evs,
    });
  }

  return {
    openingLiquidBalanceMXN,
    days,
  };
}
