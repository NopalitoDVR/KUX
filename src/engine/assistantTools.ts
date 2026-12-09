import {
  CreditAccount,
  DebitAccount,
  FinanceDatabase,
  InvestmentAccount,
} from '../types/finance';
import {
  computeAccountBalanceMXN,
  computeInvestmentBreakdown,
  getEffectiveExpenseChargeMXN,
} from './accounting';
import { DashboardMetrics } from './analytics';
import { resolveOccurrencesInRange } from './automations';
import { getCreditCardAnnualFeeForMonth } from './installments';
import {
  formatISOParts,
  getDaysInMonth,
  getMexicoCityTodayISO,
  parseISOParts,
} from './businessDays';
import {
  compute12MonthProjectionAndSolvency,
  DEFAULT_SCENARIOS,
  ProjectionScenarioId,
} from './projections';
import { MONTHS_FULL_ES, MONTHS_SHORT_ES, round2 } from '../utils/format';

export type AssistantToolName =
  | 'getMonthlyExpenses'
  | 'getDebtSummary'
  | 'getCardPayoffPriority'
  | 'getNextMonthCommitments'
  | 'getNetWorth'
  | 'evaluatePurchaseCapacity'
  | 'getUpcomingStressMonths';

export const ALLOWED_ASSISTANT_TOOLS: ReadonlySet<string> = new Set<AssistantToolName>([
  'getMonthlyExpenses',
  'getDebtSummary',
  'getCardPayoffPriority',
  'getNextMonthCommitments',
  'getNetWorth',
  'evaluatePurchaseCapacity',
  'getUpcomingStressMonths',
]);

export const ASSISTANT_TOOL_LABELS: Record<AssistantToolName, string> = {
  getMonthlyExpenses: 'Gastos del mes',
  getDebtSummary: 'Resumen de deudas y tarjetas',
  getCardPayoffPriority: 'Prioridad de pago de tarjetas',
  getNextMonthCommitments: 'Compromisos del próximo mes',
  getNetWorth: 'Patrimonio neto y liquidez',
  evaluatePurchaseCapacity: 'Evaluación de capacidad de compra',
  getUpcomingStressMonths: 'Meses financieramente complejos',
};

export interface ToolExecutionRecord {
  id: string;
  name: AssistantToolName;
  label: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

function getMonthBounds(year: number, month1To12: number) {
  const safeMonth = Math.max(1, Math.min(12, Math.round(month1To12)));
  const lastDay = getDaysInMonth(year, safeMonth);
  const monthKey = `${year}-${String(safeMonth).padStart(2, '0')}`;
  return {
    year,
    month: safeMonth,
    monthKey,
    monthName: `${MONTHS_FULL_ES[safeMonth - 1]} ${year}`,
    startISO: formatISOParts(year, safeMonth, 1),
    endISO: formatISOParts(year, safeMonth, lastDay),
  };
}

/**
 * 1. Exact confirmed expenses for a given calendar month (defaults to current Mexico City month,
 * or the app's selected month if explicitly requested).
 * Strictly honors double-entry: card payments & transfers are excluded from expenses.
 */
export function getMonthlyExpenses(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  args: { year?: number; month?: number } = {}
): Record<string, unknown> {
  const today = parseISOParts(getMexicoCityTodayISO());
  const targetYear =
    typeof args.year === 'number' && args.year >= 2000 && args.year <= 2100
      ? Math.round(args.year)
      : db.settings.periodMode === 'monthly'
        ? db.settings.selectedYear
        : today.year;
  const targetMonth =
    typeof args.month === 'number' && args.month >= 1 && args.month <= 12
      ? Math.round(args.month)
      : db.settings.periodMode === 'monthly'
        ? db.settings.selectedMonth + 1
        : today.month;

  const bounds = getMonthBounds(targetYear, targetMonth);
  const prevAbs = bounds.year * 12 + (bounds.month - 1) - 1;
  const prevBounds = getMonthBounds(Math.floor(prevAbs / 12), (prevAbs % 12) + 1);

  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));

  const confirmedMonthExpenses = db.transactions.filter(
    (tx) =>
      tx.status === 'confirmed' &&
      tx.type === 'expense' &&
      tx.date.startsWith(bounds.monthKey)
  );
  const pendingMonthExpenses = db.transactions.filter(
    (tx) =>
      tx.status === 'pending' &&
      tx.type === 'expense' &&
      tx.date.startsWith(bounds.monthKey)
  );
  const prevMonthExpenses = db.transactions.filter(
    (tx) =>
      tx.status === 'confirmed' &&
      tx.type === 'expense' &&
      tx.date.startsWith(prevBounds.monthKey)
  );
  const cardPaymentsMonth = db.transactions.filter(
    (tx) =>
      tx.status === 'confirmed' &&
      tx.type === 'card_payment' &&
      tx.date.startsWith(bounds.monthKey)
  );
  const confirmedMonthIncome = db.transactions.filter(
    (tx) =>
      tx.status === 'confirmed' &&
      tx.type === 'income' &&
      tx.date.startsWith(bounds.monthKey)
  );

  const totalConfirmedExpensesMXN = round2(
    confirmedMonthExpenses.reduce((s, t) => s + getEffectiveExpenseChargeMXN(t), 0)
  );
  const totalPendingExpensesMXN = round2(
    pendingMonthExpenses.reduce((s, t) => s + getEffectiveExpenseChargeMXN(t), 0)
  );
  const previousMonthExpensesMXN = round2(
    prevMonthExpenses.reduce((s, t) => s + getEffectiveExpenseChargeMXN(t), 0)
  );
  const totalIncomeMXN = round2(confirmedMonthIncome.reduce((s, t) => s + t.amountMXN, 0));
  const excludedCardPaymentsMXN = round2(cardPaymentsMonth.reduce((s, t) => s + t.amountMXN, 0));

  let essentialMXN = 0;
  let nonEssentialMXN = 0;
  const byCategory = new Map<
    string,
    { categoryId: string; name: string; isEssential: boolean; amountMXN: number; count: number }
  >();

  for (const tx of confirmedMonthExpenses) {
    const charge = getEffectiveExpenseChargeMXN(tx);
    const cat = categoryMap.get(tx.categoryId);
    const isEss = Boolean(cat?.isEssential);
    if (isEss) essentialMXN += charge;
    else nonEssentialMXN += charge;

    const key = tx.categoryId;
    const prev = byCategory.get(key) ?? {
      categoryId: key,
      name: cat?.name ?? 'Sin categoría',
      isEssential: isEss,
      amountMXN: 0,
      count: 0,
    };
    prev.amountMXN = round2(prev.amountMXN + charge);
    prev.count += 1;
    byCategory.set(key, prev);
  }

  const categories = Array.from(byCategory.values())
    .sort((a, b) => b.amountMXN - a.amountMXN)
    .map((c) => ({
      ...c,
      sharePct:
        totalConfirmedExpensesMXN > 0 ? round2((c.amountMXN / totalConfirmedExpensesMXN) * 100) : 0,
    }));

  // Dedicated Mascotas summary (month + historical accumulated)
  const petsCategoryIds = new Set(
    db.categories
      .filter((c) => c.id === 'cat-pets' || c.name.toLowerCase().includes('mascota'))
      .map((c) => c.id)
  );
  const petsMonthTxs = confirmedMonthExpenses.filter((tx) => petsCategoryIds.has(tx.categoryId));
  const petsAllTimeTxs = db.transactions.filter(
    (tx) =>
      tx.status === 'confirmed' &&
      tx.type === 'expense' &&
      petsCategoryIds.has(tx.categoryId)
  );
  const petsMonthMXN = round2(
    petsMonthTxs.reduce((s, tx) => s + getEffectiveExpenseChargeMXN(tx), 0)
  );
  const petsAllTimeMXN = round2(
    petsAllTimeTxs.reduce((s, tx) => s + getEffectiveExpenseChargeMXN(tx), 0)
  );

  const topExpenses = [...confirmedMonthExpenses]
    .sort((a, b) => getEffectiveExpenseChargeMXN(b) - getEffectiveExpenseChargeMXN(a))
    .slice(0, 6)
    .map((tx) => ({
      date: tx.date,
      description: tx.description,
      merchant: tx.merchant,
      account: accountMap.get(tx.accountId) ?? tx.accountId,
      category: categoryMap.get(tx.categoryId)?.name ?? 'Sin categoría',
      amountMXN: getEffectiveExpenseChargeMXN(tx),
    }));

  const deltaVsPrevMXN = round2(totalConfirmedExpensesMXN - previousMonthExpensesMXN);
  const deltaVsPrevPct =
    previousMonthExpensesMXN > 0
      ? round2((deltaVsPrevMXN / previousMonthExpensesMXN) * 100)
      : null;

  return {
    periodo: bounds.monthName,
    monthKey: bounds.monthKey,
    totalGastosConfirmadosMXN: totalConfirmedExpensesMXN,
    cantidadMovimientosGasto: confirmedMonthExpenses.length,
    gastosEsencialesMXN: round2(essentialMXN),
    gastosNoEsencialesMXN: round2(nonEssentialMXN),
    gastosPendientesPorConfirmarMXN: totalPendingExpensesMXN,
    ingresosConfirmadosMesMXN: totalIncomeMXN,
    balanceNetoMesMXN: round2(totalIncomeMXN - totalConfirmedExpensesMXN),
    comparativoMesAnterior: {
      mesAnterior: prevBounds.monthName,
      gastosMesAnteriorMXN: previousMonthExpensesMXN,
      variacionMXN: deltaVsPrevMXN,
      variacionPct: deltaVsPrevPct,
    },
    resumenMascotas: {
      gastoMesMXN: petsMonthMXN,
      movimientosMes: petsMonthTxs.length,
      gastoAcumuladoTotalMXN: petsAllTimeMXN,
      movimientosTotales: petsAllTimeTxs.length,
    },
    pagosTarjetaExcluidosDeGastoMXN: excludedCardPaymentsMXN,
    desglosePorCategoria: categories,
    mayoresGastos: topExpenses,
    supuestos: [
      'Solo incluye movimientos de tipo "expense" con estado "confirmed" en moneda consolidada MXN.',
      'Los pagos a tarjetas de crédito (transferencias) están excluidos para evitar duplicar gastos (partida doble simplificada).',
      `Contexto activo de la app: periodo ${metrics.periodLabel}.`,
    ],
  };
}

/**
 * 2. Complete debt breakdown across all credit cards, revolving vs MSI, utilization, APR/CAT, PNGI.
 */
export function getDebtSummary(
  db: FinanceDatabase,
  metrics: DashboardMetrics
): Record<string, unknown> {
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));

  const cards = metrics.creditCardSummaries.map((cs) => ({
    tarjeta: cs.card.name,
    banco: cs.card.bank,
    estado: cs.card.status,
    limiteCreditoMXN: cs.creditLimitMXN,
    saldoUtilizadoMXN: cs.usedBalanceMXN,
    creditoDisponibleMXN: cs.availableCreditMXN,
    utilizacionPct: cs.utilizationPct,
    deudaRevolventeMXN: cs.revolvingDebtMXN,
    deudaMsiMXN: cs.msiDebtMXN,
    cargaMensualMsiMXN: cs.monthlyInstallmentBurdenMXN,
    pagoNoGenerarInteresesMXN: cs.noInterestPaymentMXN,
    pagoMinimoEstimadoMXN: cs.minimumPaymentMXN,
    tasaAnualOrdinariaPct: cs.card.ordinaryAnnualRate,
    catPct: cs.card.cat,
    diaCorte: cs.card.cutoffDay,
    diaLimitePago: cs.card.paymentDueDay,
    proximoCorte: cs.nextCutoffDate,
    proximaFechaLimitePago: cs.nextPaymentDueDate,
    diasParaFechaLimite: cs.daysToPaymentDue,
    anualidadActivaMXN: cs.activeAnnualFeeMXN,
    anualidadDetalle: cs.activeAnnualFee?.cycleSummaryLabel ?? null,
  }));

  const activePlans = db.installmentPlans
    .map((plan) => {
      const pendingEntries = plan.entries.filter((e) => e.status === 'pending');
      const remainingMXN = round2(pendingEntries.reduce((s, e) => s + e.amountMXN, 0));
      const modalidad =
        plan.kind === 'msi'
          ? 'MSI'
          : plan.kind === 'deferred_fee'
            ? 'Diferido con comisión + IVA'
            : plan.kind === 'one_time_deferred'
              ? 'Pagar hasta…'
              : 'Diferido con intereses';
      return {
        descripcion: plan.description,
        tarjeta: accountMap.get(plan.accountId) ?? plan.accountId,
        modalidad,
        etiquetaPagarHasta: plan.payUntilLabel ?? null,
        mensualidadMXN: plan.monthlyPaymentMXN,
        cuotasPendientes: pendingEntries.length,
        totalCuotas: plan.totalMonths,
        saldoPendienteMXN: remainingMXN,
        siguienteCobro: pendingEntries[0]?.dueDate ?? null,
      };
    })
    .filter((p) => p.cuotasPendientes > 0);

  return {
    deudaTotalMXN: metrics.totalDebtMXN,
    deudaRevolventeTotalMXN: metrics.totalRevolvingDebtMXN,
    deudaMsiTotalMXN: metrics.totalMsiDebtMXN,
    cargaMensualTotalMsiMXN: round2(
      metrics.creditCardSummaries.reduce((s, c) => s + c.monthlyInstallmentBurdenMXN, 0)
    ),
    limiteTotalCombinadoMXN: round2(
      metrics.creditCardSummaries.reduce((s, c) => s + c.creditLimitMXN, 0)
    ),
    porcentajeEndeudamientoAnualPct: metrics.debtRatioPct,
    tarjetas: cards,
    planesMsiActivos: activePlans,
    supuestos: [
      'La deuda utilizada se calcula a partir del saldo inicial + gastos confirmados en tarjeta - pagos/abonos confirmados.',
      'El Pago para No Generar Intereses (PNGI) incluye saldo revolvente más mensualidades MSI exigibles del ciclo.',
    ],
  };
}

/**
 * 3. Deterministic card payoff priority ranking (Avalanche = highest APR/CAT first vs Snowball = smallest balance first).
 */
export function getCardPayoffPriority(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  args: { strategy?: 'avalanche' | 'snowball' } = {}
): Record<string, unknown> {
  const strategy = args.strategy === 'snowball' ? 'snowball' : 'avalanche';
  const cardsWithDebt = metrics.creditCardSummaries.filter((c) => c.usedBalanceMXN > 0.01);

  if (cardsWithDebt.length === 0) {
    return {
      estrategiaEvaluada: strategy,
      tieneDeudaActiva: false,
      mensaje: 'No tienes saldo pendiente en tarjetas de crédito registradas.',
      tarjetasOrdenadas: [],
      supuestos: ['Basado en los saldos calculados actuales de todas las cuentas de crédito.'],
    };
  }

  const enriched = cardsWithDebt.map((cs) => {
    const monthlyInterestOnRevolvingMXN = round2(
      cs.revolvingDebtMXN * (cs.card.ordinaryAnnualRate / 100 / 12)
    );
    const highUtilizationAlert = cs.utilizationPct >= 70 ? 'Crítica (>=70%)' : cs.utilizationPct >= 30 ? 'Moderada (>=30%)' : 'Saludable (<30%)';
    return {
      tarjeta: cs.card.name,
      banco: cs.card.bank,
      saldoTotalMXN: cs.usedBalanceMXN,
      deudaRevolventeMXN: cs.revolvingDebtMXN,
      deudaMsiMXN: cs.msiDebtMXN,
      tasaAnualPct: cs.card.ordinaryAnnualRate,
      catPct: cs.card.cat,
      interesMensualEstimadoRevolventeMXN: monthlyInterestOnRevolvingMXN,
      pagoNoGenerarInteresesMXN: cs.noInterestPaymentMXN,
      pagoMinimoMXN: cs.minimumPaymentMXN,
      utilizacionPct: cs.utilizationPct,
      alertaUtilizacion: highUtilizationAlert,
      proximaFechaLimitePago: cs.nextPaymentDueDate,
      diasParaFechaLimite: cs.daysToPaymentDue,
    };
  });

  const avalancheOrder = [...enriched].sort((a, b) => {
    // Prioritize cards with revolving debt bearing interest, then highest APR, then highest CAT
    const aHasRev = a.deudaRevolventeMXN > 0 ? 1 : 0;
    const bHasRev = b.deudaRevolventeMXN > 0 ? 1 : 0;
    if (aHasRev !== bHasRev) return bHasRev - aHasRev;
    if (b.tasaAnualPct !== a.tasaAnualPct) return b.tasaAnualPct - a.tasaAnualPct;
    return b.catPct - a.catPct;
  });

  const snowballOrder = [...enriched].sort((a, b) => a.saldoTotalMXN - b.saldoTotalMXN);

  const urgentByDate = [...enriched].sort((a, b) => a.diasParaFechaLimite - b.diasParaFechaLimite);

  const primaryList = strategy === 'snowball' ? snowballOrder : avalancheOrder;
  const topCard = primaryList[0];

  return {
    estrategiaEvaluada: strategy === 'avalanche' ? 'Avalancha (mayor tasa / menor costo en intereses)' : 'Bola de nieve (menor saldo primero)',
    tieneDeudaActiva: true,
    liquidezDebitoDisponibleMXN: metrics.availableDebitMXN,
    primeraPrioridad: topCard,
    masUrgentePorFechaLimite: urgentByDate[0],
    ordenAvalancha: avalancheOrder,
    ordenBolaDeNieve: snowballOrder,
    totalInteresMensualEstimadoRevolventeMXN: round2(
      enriched.reduce((s, c) => s + c.interesMensualEstimadoRevolventeMXN, 0)
    ),
    supuestos: [
      'En método Avalancha se prioriza primero el saldo revolvente con mayor tasa ordinaria anual (y CAT como desempate) porque los planes MSI al corriente no generan interés si se cubre el PNGI.',
      'Siempre se debe cubrir al menos el pago mínimo / PNGI antes de la fecha límite de cada tarjeta para evitar intereses moratorios.',
      `Total de tarjetas registradas en cuenta: ${db.accounts.filter((a): a is CreditAccount => a.type === 'credit').length}.`,
    ],
  };
}

/**
 * 4. Exact commitments for next month (or N months ahead):
 * active automations + MSI installments due + card PNGI / revolving estimate + investment maturities.
 */
export function getNextMonthCommitments(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  args: { monthsAhead?: number } = {}
): Record<string, unknown> {
  const offset =
    typeof args.monthsAhead === 'number' && args.monthsAhead >= 0 && args.monthsAhead <= 12
      ? Math.round(args.monthsAhead)
      : 1;

  const todayISO = getMexicoCityTodayISO();
  const today = parseISOParts(todayISO);
  const absMonth = today.year * 12 + (today.month - 1) + offset;
  const targetYear = Math.floor(absMonth / 12);
  const targetMonth = (absMonth % 12) + 1;
  const bounds = getMonthBounds(targetYear, targetMonth);

  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));

  // 1. Active automation occurrences in target month
  const occs = resolveOccurrencesInRange(db, bounds.startISO, bounds.endISO, todayISO).filter(
    (o) => o.status !== 'skipped'
  );

  const autoIncomes = occs.filter((o) => o.rule.type === 'income');
  const autoExpenses = occs.filter((o) => o.rule.type === 'expense');
  const autoCardPayments = occs.filter((o) => o.rule.type === 'card_payment');
  const autoInvestments = occs.filter((o) => o.rule.type === 'investment');
  const autoTransfers = occs.filter((o) => o.rule.type === 'transfer');

  // 2. MSI / Deferred entries due in target month
  const msiItems: Array<{
    fecha: string;
    descripcion: string;
    tarjeta: string;
    cuota: string;
    promocion: string | null;
    montoMXN: number;
  }> = [];

  for (const plan of db.installmentPlans) {
    for (const entry of plan.entries) {
      if (entry.status === 'pending' && entry.dueDate.startsWith(bounds.monthKey)) {
        msiItems.push({
          fecha: entry.dueDate,
          descripcion: plan.description,
          tarjeta: accountMap.get(plan.accountId) ?? plan.accountId,
          cuota: `${entry.installmentNumber}/${plan.totalMonths}`,
          promocion: plan.payUntilLabel ?? null,
          montoMXN: entry.amountMXN,
        });
      }
    }
  }
  msiItems.sort((a, b) => a.fecha.localeCompare(b.fecha));

  // 2b. Non-exempt credit card annual fees (with IVA) falling in target month
  const annualFeeItems: Array<{
    tarjeta: string;
    diaCobro: number;
    montoConIvaMXN: number;
    corteYPago: string;
  }> = [];
  for (const acc of db.accounts) {
    if (acc.type !== 'credit' || acc.status !== 'active') continue;
    const fee = getCreditCardAnnualFeeForMonth(acc, targetMonth, targetYear);
    if (fee && fee.status !== 'exempt') {
      annualFeeItems.push({
        tarjeta: acc.name,
        diaCobro: fee.day,
        montoConIvaMXN: fee.totalMXN,
        corteYPago: fee.cycleSummaryLabel,
      });
    }
  }

  const totalAutoIncomeMXN = round2(autoIncomes.reduce((s, o) => s + o.amountMXN, 0));
  const totalAutoExpensesMXN = round2(autoExpenses.reduce((s, o) => s + o.amountMXN, 0));
  const totalAutoCardPaymentsMXN = round2(autoCardPayments.reduce((s, o) => s + o.amountMXN, 0));
  const totalAutoInvestmentsMXN = round2(autoInvestments.reduce((s, o) => s + o.amountMXN, 0));
  const totalMsiDueMXN = round2(msiItems.reduce((s, i) => s + i.montoMXN, 0));
  const totalAnnualFeesMXN = round2(annualFeeItems.reduce((s, i) => s + i.montoConIvaMXN, 0));

  // Revolving card payments due (if month is next month, show current PNGI total across cards as reference)
  const totalCurrentPngiMXN = round2(
    metrics.creditCardSummaries.reduce((s, c) => s + c.noInterestPaymentMXN, 0)
  );
  const totalCurrentMinPayMXN = round2(
    metrics.creditCardSummaries.reduce((s, c) => s + c.minimumPaymentMXN, 0)
  );

  // Avoid double counting MSI inside scheduled card payments vs standalone MSI list
  const additionalCardPayAboveMsiMXN = Math.max(0, round2(totalAutoCardPaymentsMXN - totalMsiDueMXN));
  const totalScheduledOutflowsMXN = round2(
    totalAutoExpensesMXN +
      totalMsiDueMXN +
      totalAnnualFeesMXN +
      additionalCardPayAboveMsiMXN +
      totalAutoInvestmentsMXN
  );

  // Investment maturities in target month
  const maturities = db.accounts
    .filter((a): a is InvestmentAccount => a.type === 'investment' && a.status === 'active')
    .filter((inv) => inv.maturityDate && inv.maturityDate.startsWith(bounds.monthKey))
    .map((inv) => {
      const brk = computeInvestmentBreakdown(inv, db.transactions, inv.maturityDate!);
      return {
        instrumento: inv.name,
        institucion: inv.institution,
        fechaVencimiento: inv.maturityDate,
        reinversionAutomatica: inv.reinvest,
        valorEstimadoNetoMXN: brk.totalValueMXN,
      };
    });

  return {
    periodoObjetivo: bounds.monthName,
    monthKey: bounds.monthKey,
    resumenMXN: {
      ingresosProgramadosMXN: totalAutoIncomeMXN,
      gastosFijosProgramadosMXN: totalAutoExpensesMXN,
      mensualidadesMsiExigiblesMXN: totalMsiDueMXN,
      anualidadesTarjetaConIvaMXN: totalAnnualFeesMXN,
      pagosTarjetaProgramadosMXN: totalAutoCardPaymentsMXN,
      aportacionesInversionProgramadasMXN: totalAutoInvestmentsMXN,
      transferenciasInternasProgramadasMXN: round2(autoTransfers.reduce((s, o) => s + o.amountMXN, 0)),
      totalCompromisosProgramadosSinDuplicarMSI_MXN: totalScheduledOutflowsMXN,
      flujoNetoProgramadoMXN: round2(totalAutoIncomeMXN - totalScheduledOutflowsMXN),
      referenciaPngiActualTarjetasMXN: totalCurrentPngiMXN,
      referenciaPagoMinimoActualTarjetasMXN: totalCurrentMinPayMXN,
      liquidezActualDebitoMXN: metrics.availableDebitMXN,
    },
    detalleGastosProgramados: autoExpenses.map((o) => ({
      fechaEfectiva: o.effectiveDate,
      concepto: o.rule.name,
      cuenta: accountMap.get(o.rule.accountId) ?? o.rule.accountId,
      montoMXN: o.amountMXN,
      estado: o.status,
    })),
    detalleMensualidadesMSI: msiItems,
    detalleAnualidadesTarjeta: annualFeeItems,
    detallePagosTarjetaProgramados: autoCardPayments.map((o) => ({
      fechaEfectiva: o.effectiveDate,
      concepto: o.rule.name,
      tarjetaDestino: o.rule.toAccountId ? (accountMap.get(o.rule.toAccountId) ?? o.rule.toAccountId) : '',
      montoMXN: o.amountMXN,
      estado: o.status,
    })),
    detalleIngresosProgramados: autoIncomes.map((o) => ({
      fechaEfectiva: o.effectiveDate,
      concepto: o.rule.name,
      montoMXN: o.amountMXN,
      estado: o.status,
    })),
    vencimientosInversionMes: maturities,
    supuestos: [
      'Incluye ocurrencias activas de automatizaciones con ajuste de días hábiles de México (no omitidas), cuotas MSI/promociones pendientes y anualidades con IVA no exentas del mes.',
      'Para no duplicar, el total consolidado de compromisos suma el excedente de pagos de tarjeta programados sobre las mensualidades MSI del mes.',
      'Se incluye la referencia del PNGI actual total de tarjetas de crédito si se liquida el saldo revolvente al corte.',
    ],
  };
}

/**
 * 5. Exact Net Worth breakdown (Debit liquidity + Investments [realized vs estimated] - Debt).
 */
export function getNetWorth(
  db: FinanceDatabase,
  metrics: DashboardMetrics
): Record<string, unknown> {
  const todayISO = getMexicoCityTodayISO();

  const debitAccounts = db.accounts
    .filter((a): a is DebitAccount => a.type === 'debit')
    .map((a) => ({
      nombre: a.name,
      banco: a.bank,
      moneda: a.currency,
      saldoMXN: computeAccountBalanceMXN(a, db.transactions),
    }));

  const investments = db.accounts
    .filter((a): a is InvestmentAccount => a.type === 'investment')
    .map((a) => {
      const brk = computeInvestmentBreakdown(a, db.transactions, todayISO);
      return {
        nombre: a.name,
        institucion: a.institution,
        instrumento: a.instrument,
        tasaAnualPct: a.annualRate,
        capitalMXN: brk.principalMXN,
        rendimientosObtenidosRealesMXN: brk.realizedReturnsMXN,
        rendimientosEstimadosDevengadosMXN: brk.estimatedAccruedReturnsMXN,
        valorTotalEstimadoMXN: brk.totalValueMXN,
        vencimiento: a.maturityDate ?? 'Sin vencimiento fijo',
        reinversionAutomatica: a.reinvest,
      };
    });

  const totalRealizedReturnsMXN = round2(
    investments.reduce((s, i) => s + i.rendimientosObtenidosRealesMXN, 0)
  );
  const totalEstimatedAccruedMXN = round2(
    investments.reduce((s, i) => s + i.rendimientosEstimadosDevengadosMXN, 0)
  );

  return {
    patrimonioNetoMXN: metrics.netWorthMXN,
    activosTotalesMXN: round2(
      metrics.availableDebitMXN + metrics.totalInvestedMXN + metrics.totalPhysicalAssetsMXN
    ),
    liquidezDebitoMXN: metrics.availableDebitMXN,
    totalInvertidoEstimadoMXN: metrics.totalInvestedMXN,
    bienesYActivosMXN: metrics.totalPhysicalAssetsMXN,
    rendimientosInversionObtenidosRealesMXN: totalRealizedReturnsMXN,
    rendimientosInversionEstimadosDevengadosMXN: totalEstimatedAccruedMXN,
    pasivosDeudaTotalMXN: metrics.totalDebtMXN,
    deudaRevolventeMXN: metrics.totalRevolvingDebtMXN,
    deudaMsiMXN: metrics.totalMsiDebtMXN,
    indicadoresPeriodoSeleccionado: {
      periodo: metrics.periodLabel,
      ingresosPeriodoMXN: metrics.periodIncomeMXN,
      gastosPeriodoMXN: metrics.periodExpenseMXN,
      capacidadAhorroPct: metrics.savingsCapacityPct,
      porcentajeEndeudamientoPct: metrics.debtRatioPct,
    },
    cuentasDebito: debitAccounts,
    inversiones: investments,
    supuestos: [
      'Patrimonio neto = Saldo en cuentas de débito + Valor actual de inversiones - Deuda total en tarjetas de crédito.',
      'Los rendimientos efectivamente obtenidos se reportan por separado de los rendimientos estimados devengados.',
    ],
  };
}

/**
 * 6. Deterministic solvency & purchase capacity evaluator.
 * Strictly grounded in stable net income, essential expenses, existing commitments,
 * liquidity, and emergency fund — NEVER credit limit alone.
 */
export function evaluatePurchaseCapacity(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  args: {
    amountMXN?: number;
    months?: number;
    annualInterestRate?: number;
    scenario?: ProjectionScenarioId;
    description?: string;
    incomeDropPct?: number;
  } = {}
): Record<string, unknown> {
  const amountMXN =
    typeof args.amountMXN === 'number' && Number.isFinite(args.amountMXN) && args.amountMXN > 0
      ? round2(args.amountMXN)
      : 20000;
  const months =
    typeof args.months === 'number' && Number.isFinite(args.months) && args.months >= 1
      ? Math.min(60, Math.round(args.months))
      : 12;
  const annualInterestRate =
    typeof args.annualInterestRate === 'number' &&
    Number.isFinite(args.annualInterestRate) &&
    args.annualInterestRate >= 0
      ? round2(args.annualInterestRate)
      : 0;
  const scenarioId: ProjectionScenarioId =
    args.scenario === 'conservative' || args.scenario === 'aggressive'
      ? args.scenario
      : 'moderate';
  const incomeDropPct =
    typeof args.incomeDropPct === 'number' && Number.isFinite(args.incomeDropPct)
      ? Math.max(0, Math.min(60, round2(args.incomeDropPct)))
      : 0;

  const scenario = DEFAULT_SCENARIOS[scenarioId];
  const result = compute12MonthProjectionAndSolvency(db, metrics, {
    scenario,
    incomeDropPct,
    extraordinaryExpenses: [],
    newDebt: {
      enabled: true,
      description:
        typeof args.description === 'string' && args.description.trim()
          ? args.description.trim()
          : `Compra simulada de $${amountMXN.toLocaleString('es-MX')} a ${months} meses`,
      amountMXN,
      months,
      annualInterestRate,
      openingFeeMXN: 0,
      startMonthOffset: 1,
    },
  });

  const s = result.solvency;

  return {
    compraEvaluada: {
      montoMXN: amountMXN,
      plazoMeses: months,
      tasaAnualPct: annualInterestRate,
      mensualidadMXN: s.newDebtMonthlyPaymentMXN,
      interesesTotalesMXN: s.newDebtTotalInterestMXN,
      costoTotalAPagarMXN: s.newDebtTotalPayableMXN,
    },
    escenario: {
      nombre: scenario.label,
      caidaIngresosSimuladaPct: incomeDropPct,
      metaFondoEmergenciaMeses: scenario.emergencyFundMonths,
      limitePrudenteEndeudamientoPct: scenario.maxDebtToIncomePct,
    },
    veredicto: {
      nivel: s.verdict,
      titulo: s.verdictTitle,
      resumen: s.verdictSummary,
    },
    fundamentalesFinancierosMXN: {
      ingresoNetoMensualEstableBaseMXN: s.stableMonthlyNetIncomeMXN,
      ingresoNetoMensualAjustadoEscenarioMXN: s.adjustedMonthlyNetIncomeMXN,
      gastosEsencialesMensualesMXN: s.monthlyEssentialExpensesMXN,
      compromisosMensualesActualesMXN: s.currentMonthlyCommitmentsMXN,
      flujoLibreAntesNuevaDeudaMXN: s.monthlyFreeCashflowBeforeDebtMXN,
      flujoLibreDespuesNuevaDeudaMXN: s.monthlyFreeCashflowAfterDebtMXN,
      endeudamientoActualPct: s.currentDebtToIncomePct,
      endeudamientoConCompraPct: s.simulatedDebtToIncomePct,
      liquidezActualDebitoMXN: s.currentLiquidCashMXN,
      coberturaFondoEmergenciaMeses: s.emergencyFundCoverageMonths,
      metaFondoEmergenciaMXN: s.emergencyFundTargetMXN,
      brechaFondoEmergenciaMXN: s.emergencyFundGapMXN,
      liquidezMinima12MesesBaseMXN: s.minLiquidity12mBaseMXN,
      liquidezMinima12MesesConCompraMXN: s.minLiquidity12mSimulatedMXN,
      primerMesEnDeficit: s.firstDeficitMonthLabel,
    },
    capacidadMaximaSegura: {
      cuotaMensualAdicionalMaximaSeguraMXN: s.maxSafeMonthlyPaymentMXN,
      compraMaximaSeguraAlPlazoMXN: s.maxSafeLumpSumAtTermMXN,
      compraMaximaDeContadoSinTocarFondoEmergenciaMXN: s.maxSafeOneTimeCashSpendMXN,
      referenciaInformativaCreditoDisponibleMXN: s.totalAvailableCreditLimitMXN,
    },
    razonesAFavor: s.reasons,
    alertasYRiesgos: s.warnings,
    supuestos: [
      `Evaluado bajo escenario ${scenario.label} (${scenario.description}) sin usar el límite de crédito como criterio de solvencia.`,
      `Si no se especificó plazo o tasa, se asumió ${months} meses con tasa anual ${annualInterestRate}% (${annualInterestRate === 0 ? 'MSI' : 'diferido con intereses'}).`,
      'Considera automatizaciones activas, mensualidades MSI vigentes, servicio de deuda revolvente, gastos esenciales y meta de fondo de emergencia.',
    ],
  };
}

/**
 * 7. Identifies financially stressful months across the next 12 months.
 */
export function getUpcomingStressMonths(
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  args: { scenario?: ProjectionScenarioId; incomeDropPct?: number } = {}
): Record<string, unknown> {
  const scenarioId: ProjectionScenarioId =
    args.scenario === 'conservative' || args.scenario === 'aggressive'
      ? args.scenario
      : 'moderate';
  const incomeDropPct =
    typeof args.incomeDropPct === 'number' && Number.isFinite(args.incomeDropPct)
      ? Math.max(0, Math.min(60, round2(args.incomeDropPct)))
      : 0;

  const scenario = DEFAULT_SCENARIOS[scenarioId];
  const proj = compute12MonthProjectionAndSolvency(db, metrics, {
    scenario,
    incomeDropPct,
    extraordinaryExpenses: [],
    newDebt: {
      enabled: false,
      description: '',
      amountMXN: 0,
      months: 12,
      annualInterestRate: 0,
      openingFeeMXN: 0,
      startMonthOffset: 1,
    },
  });

  const emergencyTarget = proj.solvency.emergencyFundTargetMXN;

  const analyzedMonths = proj.months.map((m) => {
    const totalDebtLoad = round2(m.mensualidadesMSI + m.pagoDeudaRevolvente);
    const totalOutflows = round2(
      m.gastosEsenciales +
        m.gastosOtrosYRecurrentes +
        m.mensualidadesMSI +
        m.pagoDeudaRevolvente +
        m.aportacionesInversion
    );
    const stressReasons: string[] = [];
    let severityScore = 0;

    if (m.liquidezBase < 0) {
      stressReasons.push(`Déficit de liquidez acumulado (${m.liquidezBase} MXN)`);
      severityScore += 50;
    } else if (emergencyTarget > 0 && m.liquidezBase < emergencyTarget) {
      stressReasons.push(
        `Liquidez (${m.liquidezBase} MXN) por debajo de meta de fondo de emergencia (${emergencyTarget} MXN)`
      );
      severityScore += 20;
    }

    if (m.flujoNetoBase < 0) {
      stressReasons.push(`Flujo neto mensual negativo (${m.flujoNetoBase} MXN)`);
      severityScore += 30;
    } else if (m.ingresos > 0 && m.flujoNetoBase < m.ingresos * 0.08) {
      stressReasons.push('Margen de flujo mensual muy ajustado (<8% del ingreso)');
      severityScore += 12;
    }

    if (m.ingresos > 0 && totalDebtLoad / m.ingresos > scenario.maxDebtToIncomePct / 100) {
      stressReasons.push(
        `Carga de deuda (${round2((totalDebtLoad / m.ingresos) * 100)}%) supera el umbral del ${scenario.maxDebtToIncomePct}%`
      );
      severityScore += 18;
    }

    return {
      mes: m.monthLabel,
      monthKey: m.monthKey,
      ingresosMXN: m.ingresos,
      egresosTotalesMXN: totalOutflows,
      gastosEsencialesMXN: m.gastosEsenciales,
      mensualidadesMsiMXN: m.mensualidadesMSI,
      pagoDeudaRevolventeMXN: m.pagoDeudaRevolvente,
      vencimientosInversionLiberadosMXN: m.vencimientosInversion,
      flujoNetoMXN: m.flujoNetoBase,
      liquidezAlCierreMXN: m.liquidezBase,
      puntajeEstres: severityScore,
      nivelRiesgo: severityScore >= 40 ? 'Alto' : severityScore >= 18 ? 'Medio' : 'Bajo',
      motivos: stressReasons,
    };
  });

  const stressMonths = analyzedMonths
    .filter((m) => m.puntajeEstres > 0)
    .sort((a, b) => b.puntajeEstres - a.puntajeEstres || a.flujoNetoMXN - b.flujoNetoMXN);

  const tightestMonths = [...analyzedMonths]
    .sort((a, b) => a.flujoNetoMXN - b.flujoNetoMXN)
    .slice(0, 3);

  return {
    escenario: scenario.label,
    caidaIngresosSimuladaPct: incomeDropPct,
    metaFondoEmergenciaMXN: emergencyTarget,
    liquidezActualMXN: metrics.availableDebitMXN,
    cantidadMesesConAlerta: stressMonths.length,
    mesesCriticosOComplicados: stressMonths.slice(0, 6),
    tresMesesMasAjustadosEnFlujo: tightestMonths,
    resumen12MesesMXN: {
      ingresosTotales12m: proj.totals12m.ingresos,
      egresosTotales12m: proj.totals12m.egresosTotales,
      msiTotales12m: proj.totals12m.msi,
      deudaRevolvente12m: proj.totals12m.deudaRevolvente,
      liquidezMinima12m: proj.solvency.minLiquidity12mBaseMXN,
      liquidezFinal12m: proj.totals12m.liquidezFinalBase,
    },
    supuestos: [
      `Proyección determinista a 12 meses bajo escenario ${scenario.label} (${scenario.description}).`,
      'Integra automatizaciones activas, tabla real de cuotas MSI pendientes, servicio estimado de deuda revolvente y vencimientos de inversión sin reinversión automática.',
      `Mes de referencia inicial: ${MONTHS_SHORT_ES[parseISOParts(getMexicoCityTodayISO()).month - 1]} ${parseISOParts(getMexicoCityTodayISO()).year}.`,
    ],
  };
}

/**
 * Safe allowlisted read-only dispatcher executed strictly on the user's real FinanceDatabase.
 * Never performs writes, transfers, or account mutations.
 */
export function executeAssistantTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  db: FinanceDatabase,
  metrics: DashboardMetrics
): Record<string, unknown> {
  const args = rawArgs ?? {};

  if (!ALLOWED_ASSISTANT_TOOLS.has(toolName)) {
    return {
      error: `Herramienta no permitida: ${toolName}. El asistente solo tiene acceso de lectura a funciones financieras deterministas.`,
    };
  }

  switch (toolName as AssistantToolName) {
    case 'getMonthlyExpenses':
      return getMonthlyExpenses(db, metrics, {
        year: typeof args.year === 'number' ? args.year : undefined,
        month: typeof args.month === 'number' ? args.month : undefined,
      });
    case 'getDebtSummary':
      return getDebtSummary(db, metrics);
    case 'getCardPayoffPriority':
      return getCardPayoffPriority(db, metrics, {
        strategy: args.strategy === 'snowball' ? 'snowball' : 'avalanche',
      });
    case 'getNextMonthCommitments':
      return getNextMonthCommitments(db, metrics, {
        monthsAhead: typeof args.monthsAhead === 'number' ? args.monthsAhead : undefined,
      });
    case 'getNetWorth':
      return getNetWorth(db, metrics);
    case 'evaluatePurchaseCapacity':
      return evaluatePurchaseCapacity(db, metrics, {
        amountMXN: typeof args.amountMXN === 'number' ? args.amountMXN : undefined,
        months: typeof args.months === 'number' ? args.months : undefined,
        annualInterestRate:
          typeof args.annualInterestRate === 'number' ? args.annualInterestRate : undefined,
        scenario:
          args.scenario === 'conservative' ||
          args.scenario === 'moderate' ||
          args.scenario === 'aggressive'
            ? args.scenario
            : undefined,
        description: typeof args.description === 'string' ? args.description : undefined,
        incomeDropPct: typeof args.incomeDropPct === 'number' ? args.incomeDropPct : undefined,
      });
    case 'getUpcomingStressMonths':
      return getUpcomingStressMonths(db, metrics, {
        scenario:
          args.scenario === 'conservative' ||
          args.scenario === 'moderate' ||
          args.scenario === 'aggressive'
            ? args.scenario
            : undefined,
        incomeDropPct: typeof args.incomeDropPct === 'number' ? args.incomeDropPct : undefined,
      });
  }
}

export function buildLightweightAssistantMetadata(db: FinanceDatabase, metrics: DashboardMetrics) {
  return {
    fechaHoyMexico: getMexicoCityTodayISO(),
    monedaPrincipal: 'MXN',
    anioSeleccionado: metrics.selectedYear,
    mesSeleccionado: `${MONTHS_FULL_ES[metrics.selectedMonth]} (${metrics.selectedMonth + 1})`,
    modoPeriodo: db.settings.periodMode,
    tieneDatosRegistrados: db.accounts.length > 0 || db.transactions.length > 0,
    totalCuentas: db.accounts.length,
    totalMovimientos: db.transactions.length,
    totalPlanesMsi: db.installmentPlans.length,
    totalAutomatizacionesActivas: db.automations.filter((a) => a.active).length,
  };
}
