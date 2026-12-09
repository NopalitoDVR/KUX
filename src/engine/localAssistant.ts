import { CreditAccount, FinanceDatabase } from '../types/finance';
import { getEffectiveExpenseChargeMXN } from './accounting';
import { DashboardMetrics } from './analytics';
import {
  ASSISTANT_TOOL_LABELS,
  AssistantToolName,
  executeAssistantTool,
  ToolExecutionRecord,
} from './assistantTools';
import { getMexicoCityTodayISO, parseISOParts } from './businessDays';
import { ProjectionScenarioId } from './projections';
import { formatMXN, formatPct, MONTHS_FULL_ES, round2 } from '../utils/format';

export interface LocalAssistantResponse {
  reply: string;
  toolsUsed: ToolExecutionRecord[];
}

export interface QuickAssistantSuggestion {
  label: string;
  prompt: string;
  toolName?: AssistantToolName;
}

export const QUICK_ASSISTANT_SUGGESTIONS: QuickAssistantSuggestion[] = [
  {
    label: 'Resumen de deudas y tarjetas',
    prompt: '¿Cuál es el resumen actual de mis deudas, tarjetas y promociones?',
    toolName: 'getDebtSummary',
  },
  {
    label: '¿Qué tarjeta pago primero?',
    prompt: '¿Qué tarjeta me conviene pagar primero con el método Avalancha?',
    toolName: 'getCardPayoffPriority',
  },
  {
    label: 'Gastos del mes',
    prompt: '¿Cuánto gasté este mes y cuál es el desglose por categoría?',
    toolName: 'getMonthlyExpenses',
  },
  {
    label: 'Gastos en Mascotas',
    prompt: '¿Cuánto he gastado en Mascotas este mes y en total?',
    toolName: 'getMonthlyExpenses',
  },
  {
    label: 'Compromisos próximo mes',
    prompt: '¿Qué pagos y compromisos tengo el próximo mes?',
    toolName: 'getNextMonthCommitments',
  },
  {
    label: 'Evaluar compra ($20,000 a 12m)',
    prompt: '¿Puedo comprar algo de $20,000 a 12 meses sin intereses?',
    toolName: 'evaluatePurchaseCapacity',
  },
  {
    label: 'Patrimonio y liquidez',
    prompt: '¿Cuál es mi patrimonio neto, liquidez e inversiones?',
    toolName: 'getNetWorth',
  },
  {
    label: 'Meses complejos (12m)',
    prompt: '¿Qué meses serán financieramente más complejos en los próximos 12 meses?',
    toolName: 'getUpcomingStressMonths',
  },
];

const MONTH_KEYWORDS: Array<{ month: number; aliases: string[] }> = [
  { month: 1, aliases: ['enero', 'ene'] },
  { month: 2, aliases: ['febrero', 'feb'] },
  { month: 3, aliases: ['marzo', 'mar'] },
  { month: 4, aliases: ['abril', 'abr'] },
  { month: 5, aliases: ['mayo', 'may'] },
  { month: 6, aliases: ['junio', 'jun'] },
  { month: 7, aliases: ['julio', 'jul'] },
  { month: 8, aliases: ['agosto', 'ago'] },
  { month: 9, aliases: ['septiembre', 'setiembre', 'sep', 'sept'] },
  { month: 10, aliases: ['octubre', 'oct'] },
  { month: 11, aliases: ['noviembre', 'nov'] },
  { month: 12, aliases: ['diciembre', 'dic'] },
];

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWord(norm: string, word: string): boolean {
  const w = normalizeText(word);
  if (!w) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(w)}([^a-z0-9]|$)`, 'i').test(norm);
}

function hasAnyPhrase(norm: string, phrases: string[]): boolean {
  return phrases.some((p) => {
    const clean = normalizeText(p);
    return clean.includes(' ') ? norm.includes(clean) : hasWord(norm, clean);
  });
}

function extractAmountMXN(raw: string): number | null {
  const norm = normalizeText(raw);

  // Match "20 mil", "15.5 mil", "$20 mil", "15k", "$15k"
  const milMatch = norm.match(/\$?\s*(\d+(?:[.,]\d+)?)\s*(mil|k)\b/);
  if (milMatch) {
    const base = parseFloat(milMatch[1].replace(',', '.'));
    if (Number.isFinite(base) && base > 0) return round2(base * 1000);
  }

  // Match explicit currency "$20,000.50" or "20,000 pesos/mxn"
  const currencyMatch = raw.match(
    /\$\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/
  );
  if (currencyMatch) {
    const val = parseFloat(currencyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return round2(val);
  }

  const mxnMatch = norm.match(
    /(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(pesos|mxn)\b/
  );
  if (mxnMatch) {
    const val = parseFloat(mxnMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) return round2(val);
  }

  // Match comma-formatted number like "20,000" or standalone 3+ digit number not followed by meses/anos/%
  const numRegex = /(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{3,}(?:\.\d{1,2})?)/g;
  let m: RegExpExecArray | null;
  while ((m = numRegex.exec(norm)) !== null) {
    const rawNum = m[1];
    const val = parseFloat(rawNum.replace(/,/g, ''));
    // Ignore obvious calendar years (2020-2035) unless formatted with comma
    if (!rawNum.includes(',') && val >= 2020 && val <= 2035) continue;
    const after = norm.slice(m.index + rawNum.length, m.index + rawNum.length + 14);
    if (/^\s*(mes|meses|msi|m\b|%|por\s*ciento|ano|anos|dias)/.test(after)) continue;
    if (Number.isFinite(val) && val >= 100) return round2(val);
  }

  return null;
}

function extractMonths(raw: string): number | null {
  const norm = normalizeText(raw);

  if (hasAnyPhrase(norm, ['de contado', 'al contado', 'una sola exhibicion', '1 exhibicion', 'en un pago'])) {
    return 1;
  }

  const mMatch = norm.match(/\b(\d{1,2})\s*(meses|mes|msi|cuotas|pagos|m)\b/);
  if (mMatch) {
    const n = parseInt(mMatch[1], 10);
    if (n >= 1 && n <= 60) return n;
  }

  const yearMatch = norm.match(/\b(\d)\s*(ano|anos)\b/);
  if (yearMatch) {
    const y = parseInt(yearMatch[1], 10);
    if (y >= 1 && y <= 5) return y * 12;
  }

  return null;
}

function extractAnnualRate(raw: string): number | null {
  const norm = normalizeText(raw);
  if (hasAnyPhrase(norm, ['sin intereses', 'msi', '0%'])) return 0;

  const rateMatch = norm.match(/(?:tasa|interes|intereses|al)?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
  if (rateMatch) {
    const r = parseFloat(rateMatch[1].replace(',', '.'));
    if (Number.isFinite(r) && r >= 0 && r <= 150) return round2(r);
  }

  return null;
}

function extractScenario(norm: string): ProjectionScenarioId {
  if (hasAnyPhrase(norm, ['conservador', 'conservadora', 'pesimista', 'prudente'])) {
    return 'conservative';
  }
  if (hasAnyPhrase(norm, ['agresivo', 'agresiva', 'optimista'])) {
    return 'aggressive';
  }
  return 'moderate';
}

function extractMonthYear(
  norm: string,
  db: FinanceDatabase
): { year?: number; month?: number } {
  const today = parseISOParts(getMexicoCityTodayISO());
  const baseYear = db.settings.periodMode === 'monthly' ? db.settings.selectedYear : today.year;
  const baseMonth =
    db.settings.periodMode === 'monthly' ? db.settings.selectedMonth + 1 : today.month;

  if (hasAnyPhrase(norm, ['mes pasado', 'mes anterior', 'ultimo mes'])) {
    const abs = baseYear * 12 + (baseMonth - 1) - 1;
    return { year: Math.floor(abs / 12), month: (abs % 12) + 1 };
  }

  const yearMatch = norm.match(/\b(202\d|203\d)\b/);
  const explicitYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

  for (const item of MONTH_KEYWORDS) {
    if (item.aliases.some((alias) => hasWord(norm, alias))) {
      return { year: explicitYear ?? baseYear, month: item.month };
    }
  }

  return explicitYear ? { year: explicitYear } : {};
}

function extractMonthsAhead(norm: string): number {
  if (hasAnyPhrase(norm, ['este mes', 'mes actual'])) return 0;
  const inMonthsMatch = norm.match(/\ben\s+(\d{1,2})\s+meses?\b/);
  if (inMonthsMatch) {
    const n = parseInt(inMonthsMatch[1], 10);
    if (n >= 0 && n <= 12) return n;
  }
  const today = parseISOParts(getMexicoCityTodayISO());
  for (const item of MONTH_KEYWORDS) {
    if (item.aliases.some((alias) => hasWord(norm, alias))) {
      let diff = item.month - today.month;
      if (diff < 0) diff += 12;
      if (diff >= 0 && diff <= 12) return diff;
    }
  }
  return 1;
}

function detectMatchedCard(norm: string, db: FinanceDatabase): CreditAccount | null {
  const cards = db.accounts.filter((a): a is CreditAccount => a.type === 'credit');
  if (cards.length === 0) return null;

  const stopWords = new Set(['tarjeta', 'credito', 'debito', 'banco', 'cuenta', 'mi', 'la', 'de', 'el']);

  let bestCard: CreditAccount | null = null;
  let bestScore = 0;

  for (const card of cards) {
    const nameNorm = normalizeText(card.name);
    const bankNorm = normalizeText(card.bank);

    let score = 0;
    if (nameNorm.length >= 3 && norm.includes(nameNorm)) score += 10;
    if (bankNorm.length >= 2 && hasWord(norm, bankNorm)) score += 6;

    const nameTokens = nameNorm
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t));
    for (const token of nameTokens) {
      if (hasWord(norm, token)) score += token.length >= 4 ? 4 : 3;
    }

    if (score > bestScore) {
      bestScore = score;
      bestCard = card;
    }
  }

  return bestScore >= 3 ? bestCard : null;
}

function detectMatchedCategory(
  norm: string,
  db: FinanceDatabase
): { id: string; name: string } | null {
  // High-priority explicit synonyms for Mascotas
  if (
    hasAnyPhrase(norm, [
      'mascota',
      'mascotas',
      'perro',
      'perros',
      'gato',
      'gatos',
      'veterinario',
      'veterinaria',
      'croquetas',
      'pet',
    ])
  ) {
    const petsCat = db.categories.find(
      (c) => c.id === 'cat-pets' || normalizeText(c.name).includes('mascota')
    );
    if (petsCat) return { id: petsCat.id, name: petsCat.name };
  }

  const stopWords = new Set(['gasto', 'gastos', 'categoria', 'de', 'y', 'en', 'los', 'las', 'el', 'la']);
  let best: { id: string; name: string } | null = null;
  let bestScore = 0;

  for (const cat of db.categories) {
    if (cat.type === 'income') continue;
    const catNorm = normalizeText(cat.name);
    let score = 0;
    if (catNorm.length >= 3 && norm.includes(catNorm)) score += 10;

    const tokens = catNorm
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4 && !stopWords.has(t));
    for (const token of tokens) {
      if (hasWord(norm, token)) score += 5;
    }

    if (score > bestScore) {
      bestScore = score;
      best = { id: cat.id, name: cat.name };
    }
  }

  return bestScore >= 5 ? best : null;
}

function runTool(
  toolName: AssistantToolName,
  args: Record<string, unknown>,
  db: FinanceDatabase,
  metrics: DashboardMetrics,
  records: ToolExecutionRecord[]
): Record<string, unknown> {
  const result = executeAssistantTool(toolName, args, db, metrics);
  records.push({
    id: `${toolName}_${records.length + 1}`,
    name: toolName,
    label: ASSISTANT_TOOL_LABELS[toolName],
    args,
    result,
  });
  return result;
}

function formatPurchaseCapacityReply(
  result: Record<string, unknown>,
  metrics: DashboardMetrics,
  matchedCard: CreditAccount | null
): string {
  const compra = result.compraEvaluada as {
    montoMXN: number;
    plazoMeses: number;
    tasaAnualPct: number;
    mensualidadMXN: number;
    interesesTotalesMXN: number;
    costoTotalAPagarMXN: number;
  };
  const veredicto = result.veredicto as {
    nivel: 'viable' | 'caution' | 'not_recommended';
    titulo: string;
    resumen: string;
  };
  const fund = result.fundamentalesFinancierosMXN as {
    ingresoNetoMensualEstableBaseMXN: number;
    flujoLibreAntesNuevaDeudaMXN: number;
    flujoLibreDespuesNuevaDeudaMXN: number;
    endeudamientoActualPct: number;
    endeudamientoConCompraPct: number;
    liquidezActualDebitoMXN: number;
    coberturaFondoEmergenciaMeses: number;
    liquidezMinima12MesesConCompraMXN: number;
    primerMesEnDeficit: string | null;
  };
  const cap = result.capacidadMaximaSegura as {
    cuotaMensualAdicionalMaximaSeguraMXN: number;
    compraMaximaSeguraAlPlazoMXN: number;
    compraMaximaDeContadoSinTocarFondoEmergenciaMXN: number;
  };
  const alertas = (result.alertasYRiesgos as string[]) ?? [];
  const escenario = result.escenario as { nombre: string };

  const badge =
    veredicto.nivel === 'viable'
      ? '✅ Veredicto: Viable'
      : veredicto.nivel === 'caution'
        ? '⚠️ Veredicto: Con precaución'
        : '🛑 Veredicto: No recomendado';

  const lines: string[] = [
    `### ${badge} — ${veredicto.titulo}`,
    veredicto.resumen,
    '',
    `**Simulación (${escenario.nombre}):**`,
    `- Monto evaluado: **${formatMXN(compra.montoMXN)}** a **${compra.plazoMeses} ${compra.plazoMeses === 1 ? 'pago (contado)' : 'meses'}** (${compra.tasaAnualPct === 0 ? 'MSI · 0% interés' : `${formatPct(compra.tasaAnualPct)} anual`})`,
    `- Mensualidad estimada: **${formatMXN(compra.mensualidadMXN)}/mes**${compra.interesesTotalesMXN > 0 ? ` (intereses totales: ${formatMXN(compra.interesesTotalesMXN)})` : ''}`,
    `- Flujo libre mensual: pasa de **${formatMXN(fund.flujoLibreAntesNuevaDeudaMXN)}** a **${formatMXN(fund.flujoLibreDespuesNuevaDeudaMXN)}**`,
    `- Endeudamiento sobre ingreso: pasa de **${formatPct(fund.endeudamientoActualPct)}** a **${formatPct(fund.endeudamientoConCompraPct)}**`,
    `- Liquidez actual en débito: **${formatMXN(fund.liquidezActualDebitoMXN)}** · Liquidez mínima proyectada a 12 meses: **${formatMXN(fund.liquidezMinima12MesesConCompraMXN)}**${fund.primerMesEnDeficit ? ` (posible déficit en ${fund.primerMesEnDeficit})` : ''}`,
  ];

  // Credit utilization impact (specific card or combined)
  if (matchedCard) {
    const cs = metrics.creditCardSummaries.find((c) => c.card.id === matchedCard.id);
    if (cs && cs.creditLimitMXN > 0) {
      const nextUtil = round2(((cs.usedBalanceMXN + compra.montoMXN) / cs.creditLimitMXN) * 100);
      lines.push(
        `- Impacto en **${cs.card.name}**: utilización subiría de **${formatPct(cs.utilizationPct)}** a **${formatPct(nextUtil)}** (disponible actual: ${formatMXN(cs.availableCreditMXN)})`
      );
    }
  } else {
    const totalLimit = round2(metrics.creditCardSummaries.reduce((s, c) => s + c.creditLimitMXN, 0));
    if (totalLimit > 0) {
      const curUtil = round2((metrics.totalDebtMXN / totalLimit) * 100);
      const nextUtil = round2(((metrics.totalDebtMXN + compra.montoMXN) / totalLimit) * 100);
      lines.push(
        `- Utilización global de tarjetas: subiría de **${formatPct(curUtil)}** a **${formatPct(nextUtil)}**`
      );
    }
  }

  lines.push(
    '',
    '**Tu capacidad máxima segura hoy:**',
    `- Mensualidad adicional segura: hasta **${formatMXN(cap.cuotaMensualAdicionalMaximaSeguraMXN)}/mes**`,
    `- Compra segura a ${compra.plazoMeses} meses: hasta **${formatMXN(cap.compraMaximaSeguraAlPlazoMXN)}**`,
    `- Compra de contado sin tocar fondo de emergencia: hasta **${formatMXN(cap.compraMaximaDeContadoSinTocarFondoEmergenciaMXN)}**`
  );

  if (alertas.length > 0) {
    lines.push('', '**Alertas a considerar:**');
    for (const a of alertas.slice(0, 3)) {
      lines.push(`- ${a}`);
    }
  }

  return lines.join('\n');
}

function formatCardPayoffPriorityReply(
  result: Record<string, unknown>,
  strategy: 'avalanche' | 'snowball'
): string {
  if (!result.tieneDeudaActiva) {
    return [
      '### Sin deuda activa en tarjetas',
      'Actualmente no tienes saldo pendiente en tus tarjetas de crédito registradas. ¡Buen control!',
    ].join('\n');
  }

  type CardOrderItem = {
    tarjeta: string;
    banco: string;
    saldoTotalMXN: number;
    deudaRevolventeMXN: number;
    deudaMsiMXN: number;
    tasaAnualPct: number;
    catPct: number;
    interesMensualEstimadoRevolventeMXN: number;
    pagoNoGenerarInteresesMXN: number;
    utilizacionPct: number;
    proximaFechaLimitePago: string;
    diasParaFechaLimite: number;
  };

  const list = (
    strategy === 'snowball' ? result.ordenBolaDeNieve : result.ordenAvalancha
  ) as CardOrderItem[];
  const top = list[0];
  const urgent = result.masUrgentePorFechaLimite as CardOrderItem;
  const totalInterest = Number(result.totalInteresMensualEstimadoRevolventeMXN ?? 0);
  const debitLiquidity = Number(result.liquidezDebitoDisponibleMXN ?? 0);

  const strategyTitle =
    strategy === 'snowball'
      ? 'Prioridad de pago — Método Bola de Nieve (menor saldo primero)'
      : 'Prioridad de pago — Método Avalancha (mayor tasa / menos intereses)';

  const lines: string[] = [
    `### ${strategyTitle}`,
    `Tu primera prioridad es **${top.tarjeta} (${top.banco})**: tiene tasa anual de **${formatPct(top.tasaAnualPct)}** (CAT ${formatPct(top.catPct)}), saldo total de **${formatMXN(top.saldoTotalMXN)}** (revolvente: ${formatMXN(top.deudaRevolventeMXN)} · MSI: ${formatMXN(top.deudaMsiMXN)}) y un PNGI de **${formatMXN(top.pagoNoGenerarInteresesMXN)}**.`,
    '',
    '**Orden recomendado de tarjetas:**',
  ];

  list.forEach((c, idx) => {
    lines.push(
      `- **#${idx + 1} ${c.tarjeta}** (${c.banco}): saldo **${formatMXN(c.saldoTotalMXN)}** · Rev ${formatMXN(c.deudaRevolventeMXN)} · Tasa **${formatPct(c.tasaAnualPct)}** (CAT ${formatPct(c.catPct)}) · PNGI **${formatMXN(c.pagoNoGenerarInteresesMXN)}** · límite de pago: ${c.proximaFechaLimitePago}`
    );
  });

  lines.push(
    '',
    '**Puntos clave:**',
    `- Próximo vencimiento más cercano: **${urgent.tarjeta}** el **${urgent.proximaFechaLimitePago}** (en ${urgent.diasParaFechaLimite} días · PNGI ${formatMXN(urgent.pagoNoGenerarInteresesMXN)}).`,
    `- Interés mensual estimado si no cubres el saldo revolvente: **${formatMXN(totalInterest)}/mes**.`,
    `- Liquidez disponible hoy en débito: **${formatMXN(debitLiquidity)}**.`
  );

  return lines.join('\n');
}

function formatSingleCardDetailReply(
  card: CreditAccount,
  result: Record<string, unknown>,
  metrics: DashboardMetrics
): string {
  const cs = metrics.creditCardSummaries.find((c) => c.card.id === card.id);
  if (!cs) return formatDebtSummaryReply(result);

  type ActivePlanItem = {
    descripcion: string;
    tarjeta: string;
    modalidad: string;
    etiquetaPagarHasta: string | null;
    mensualidadMXN: number;
    cuotasPendientes: number;
    totalCuotas: number;
    saldoPendienteMXN: number;
    siguienteCobro: string | null;
  };
  const allPlans = (result.planesMsiActivos as ActivePlanItem[]) ?? [];
  const cardPlans = allPlans.filter((p) => p.tarjeta === card.name);

  const lines: string[] = [
    `### Detalle de ${cs.card.name} (${cs.card.bank})`,
    `- Saldo utilizado: **${formatMXN(cs.usedBalanceMXN)}** de ${formatMXN(cs.creditLimitMXN)} (**${formatPct(cs.utilizationPct)}** de utilización · disponible: ${formatMXN(cs.availableCreditMXN)})`,
    `- Desglose de deuda: **${formatMXN(cs.revolvingDebtMXN)}** revolvente + **${formatMXN(cs.msiDebtMXN)}** en MSI/promociones`,
    `- Pago para No Generar Intereses (PNGI): **${formatMXN(cs.noInterestPaymentMXN)}** · Pago mínimo estimado: ${formatMXN(cs.minimumPaymentMXN)}`,
    `- Fechas del ciclo: próximo corte **${cs.nextCutoffDate}** · fecha límite de pago **${cs.nextPaymentDueDate}** (en ${cs.daysToPaymentDue} días)`,
    `- Tasas: **${formatPct(cs.card.ordinaryAnnualRate)}** ordinaria anual · CAT **${formatPct(cs.card.cat)}**`,
  ];

  if (cs.activeAnnualFeeMXN > 0 && cs.activeAnnualFee) {
    lines.push(
      `- Anualidad con IVA activa: **${formatMXN(cs.activeAnnualFeeMXN)}** (${cs.activeAnnualFee.cycleSummaryLabel})`
    );
  }

  if (cardPlans.length > 0) {
    lines.push('', `**Promociones y planes activos (${cardPlans.length}):**`);
    for (const p of cardPlans.slice(0, 6)) {
      const promoNote = p.etiquetaPagarHasta ? ` · ${p.etiquetaPagarHasta}` : '';
      lines.push(
        `- **${p.descripcion}** (${p.modalidad}${promoNote}): **${formatMXN(p.mensualidadMXN)}/mes** · restan ${p.cuotasPendientes}/${p.totalCuotas} cuotas (${formatMXN(p.saldoPendienteMXN)})`
      );
    }
  } else {
    lines.push('- Sin planes MSI o promociones diferidas activas en esta tarjeta.');
  }

  return lines.join('\n');
}

function formatDebtSummaryReply(result: Record<string, unknown>): string {
  const totalDebt = Number(result.deudaTotalMXN ?? 0);
  const revDebt = Number(result.deudaRevolventeTotalMXN ?? 0);
  const msiDebt = Number(result.deudaMsiTotalMXN ?? 0);
  const msiBurden = Number(result.cargaMensualTotalMsiMXN ?? 0);
  const combinedLimit = Number(result.limiteTotalCombinadoMXN ?? 0);

  type CardItem = {
    tarjeta: string;
    banco: string;
    saldoUtilizadoMXN: number;
    limiteCreditoMXN: number;
    utilizacionPct: number;
    deudaRevolventeMXN: number;
    deudaMsiMXN: number;
    pagoNoGenerarInteresesMXN: number;
    proximaFechaLimitePago: string;
    anualidadActivaMXN: number;
    anualidadDetalle: string | null;
  };
  type PlanItem = {
    descripcion: string;
    tarjeta: string;
    modalidad: string;
    etiquetaPagarHasta: string | null;
    mensualidadMXN: number;
    cuotasPendientes: number;
    totalCuotas: number;
    saldoPendienteMXN: number;
  };

  const cards = (result.tarjetas as CardItem[]) ?? [];
  const plans = (result.planesMsiActivos as PlanItem[]) ?? [];
  const totalPngi = round2(cards.reduce((s, c) => s + c.pagoNoGenerarInteresesMXN, 0));
  const globalUtil = combinedLimit > 0 ? round2((totalDebt / combinedLimit) * 100) : 0;

  const lines: string[] = [
    '### Resumen de deudas y tarjetas',
    `- Deuda total actual: **${formatMXN(totalDebt)}** (utilización global: **${formatPct(globalUtil)}** de ${formatMXN(combinedLimit)})`,
    `- Desglose: **${formatMXN(revDebt)}** revolvente + **${formatMXN(msiDebt)}** en MSI/promociones`,
    `- Total Pago para No Generar Intereses (PNGI): **${formatMXN(totalPngi)}**`,
    `- Carga mensual actual por MSI/promos: **${formatMXN(msiBurden)}/mes**`,
  ];

  if (cards.length > 0) {
    lines.push('', '**Estado por tarjeta:**');
    for (const c of cards) {
      const feeStr =
        c.anualidadActivaMXN > 0
          ? ` · anualidad ${formatMXN(c.anualidadActivaMXN)}`
          : '';
      lines.push(
        `- **${c.tarjeta}** (${c.banco}): saldo **${formatMXN(c.saldoUtilizadoMXN)}** (${formatPct(c.utilizacionPct)}) · PNGI **${formatMXN(c.pagoNoGenerarInteresesMXN)}** · vence ${c.proximaFechaLimitePago}${feeStr}`
      );
    }
  } else {
    lines.push('- No tienes tarjetas de crédito registradas todavía.');
  }

  if (plans.length > 0) {
    lines.push('', `**Promociones y compras a meses activas (${plans.length}):**`);
    for (const p of plans.slice(0, 5)) {
      const promoStr = p.etiquetaPagarHasta ? ` · ${p.etiquetaPagarHasta}` : '';
      lines.push(
        `- **${p.descripcion}** (${p.tarjeta} · ${p.modalidad}${promoStr}): **${formatMXN(p.mensualidadMXN)}/mes** · ${p.cuotasPendientes}/${p.totalCuotas} cuotas restantes (${formatMXN(p.saldoPendienteMXN)})`
      );
    }
    if (plans.length > 5) {
      lines.push(`- … y ${plans.length - 5} promociones adicionales activas.`);
    }
  }

  return lines.join('\n');
}

function formatCategoryExpensesReply(
  category: { id: string; name: string },
  result: Record<string, unknown>,
  db: FinanceDatabase
): string {
  const periodo = String(result.periodo ?? '');
  const monthKey = String(result.monthKey ?? '');
  const totalMonth = Number(result.totalGastosConfirmadosMXN ?? 0);

  const monthTxs = db.transactions
    .filter(
      (tx) =>
        tx.status === 'confirmed' &&
        tx.type === 'expense' &&
        tx.categoryId === category.id &&
        tx.date.startsWith(monthKey)
    )
    .sort((a, b) => getEffectiveExpenseChargeMXN(b) - getEffectiveExpenseChargeMXN(a));

  const allTimeTxs = db.transactions.filter(
    (tx) => tx.status === 'confirmed' && tx.type === 'expense' && tx.categoryId === category.id
  );

  const monthAmount = round2(monthTxs.reduce((s, t) => s + getEffectiveExpenseChargeMXN(t), 0));
  const allTimeAmount = round2(allTimeTxs.reduce((s, t) => s + getEffectiveExpenseChargeMXN(t), 0));
  const sharePct = totalMonth > 0 ? round2((monthAmount / totalMonth) * 100) : 0;

  const lines: string[] = [
    `### Gastos en ${category.name} (${periodo})`,
    `- Gasto en **${periodo}**: **${formatMXN(monthAmount)}** (${monthTxs.length} ${monthTxs.length === 1 ? 'movimiento' : 'movimientos'} · **${formatPct(sharePct)}** del total mensual de ${formatMXN(totalMonth)})`,
    `- Acumulado histórico en **${category.name}**: **${formatMXN(allTimeAmount)}** (${allTimeTxs.length} ${allTimeTxs.length === 1 ? 'movimiento' : 'movimientos'} registrados)`,
  ];

  if (monthTxs.length > 0) {
    lines.push('', `**Movimientos en ${periodo}:**`);
    for (const tx of monthTxs.slice(0, 6)) {
      const charge = getEffectiveExpenseChargeMXN(tx);
      const merchant = tx.merchant ? ` · ${tx.merchant}` : '';
      lines.push(`- ${tx.date} — **${tx.description}**${merchant}: **${formatMXN(charge)}**`);
    }
  } else if (allTimeTxs.length > 0) {
    const recent = [...allTimeTxs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
    lines.push('', '**Últimos movimientos registrados en esta categoría:**');
    for (const tx of recent) {
      lines.push(
        `- ${tx.date} — **${tx.description}**: **${formatMXN(getEffectiveExpenseChargeMXN(tx))}**`
      );
    }
  } else {
    lines.push(
      `- Aún no hay gastos confirmados en **${category.name}**. Puedes registrar uno desde "Movimientos".`
    );
  }

  return lines.join('\n');
}

function formatMonthlyExpensesReply(result: Record<string, unknown>): string {
  const periodo = String(result.periodo ?? '');
  const total = Number(result.totalGastosConfirmadosMXN ?? 0);
  const count = Number(result.cantidadMovimientosGasto ?? 0);
  const ess = Number(result.gastosEsencialesMXN ?? 0);
  const nonEss = Number(result.gastosNoEsencialesMXN ?? 0);
  const income = Number(result.ingresosConfirmadosMesMXN ?? 0);
  const net = Number(result.balanceNetoMesMXN ?? 0);
  const comp = result.comparativoMesAnterior as {
    mesAnterior: string;
    gastosMesAnteriorMXN: number;
    variacionMXN: number;
    variacionPct: number | null;
  };
  const pets = result.resumenMascotas as {
    gastoMesMXN: number;
    movimientosMes: number;
    gastoAcumuladoTotalMXN: number;
  };
  const categories = (result.desglosePorCategoria as Array<{
    name: string;
    amountMXN: number;
    sharePct: number;
    count: number;
  }>) ?? [];

  const varSign = comp.variacionMXN >= 0 ? '+' : '';
  const varPctStr =
    comp.variacionPct !== null ? ` (${varSign}${formatPct(comp.variacionPct)})` : '';

  const lines: string[] = [
    `### Gastos de ${periodo}`,
    `- Total de gastos confirmados: **${formatMXN(total)}** (${count} movimientos)`,
    `- Esenciales: **${formatMXN(ess)}** · No esenciales: **${formatMXN(nonEss)}**`,
    `- Comparativo vs ${comp.mesAnterior} (${formatMXN(comp.gastosMesAnteriorMXN)}): **${varSign}${formatMXN(comp.variacionMXN)}**${varPctStr}`,
    `- Ingresos confirmados del mes: **${formatMXN(income)}** · Balance neto: **${formatMXN(net)}**`,
  ];

  if (categories.length > 0) {
    lines.push('', '**Desglose por categoría:**');
    for (const c of categories.slice(0, 6)) {
      lines.push(
        `- **${c.name}**: **${formatMXN(c.amountMXN)}** (${formatPct(c.sharePct)} · ${c.count} mov.)`
      );
    }
  } else {
    lines.push('', `- No hay gastos confirmados registrados en ${periodo}.`);
  }

  if (pets && (pets.gastoMesMXN > 0 || pets.gastoAcumuladoTotalMXN > 0)) {
    lines.push(
      '',
      `- **Mascotas:** ${formatMXN(pets.gastoMesMXN)} en ${periodo} · **${formatMXN(pets.gastoAcumuladoTotalMXN)}** acumulado total.`
    );
  }

  return lines.join('\n');
}

function formatNextMonthCommitmentsReply(result: Record<string, unknown>): string {
  const periodo = String(result.periodoObjetivo ?? '');
  const r = result.resumenMXN as {
    ingresosProgramadosMXN: number;
    gastosFijosProgramadosMXN: number;
    mensualidadesMsiExigiblesMXN: number;
    anualidadesTarjetaConIvaMXN: number;
    aportacionesInversionProgramadasMXN: number;
    totalCompromisosProgramadosSinDuplicarMSI_MXN: number;
    flujoNetoProgramadoMXN: number;
    referenciaPngiActualTarjetasMXN: number;
    liquidezActualDebitoMXN: number;
  };

  const msi = (result.detalleMensualidadesMSI as Array<{
    fecha: string;
    descripcion: string;
    tarjeta: string;
    cuota: string;
    promocion: string | null;
    montoMXN: number;
  }>) ?? [];
  const fees = (result.detalleAnualidadesTarjeta as Array<{
    tarjeta: string;
    diaCobro: number;
    montoConIvaMXN: number;
    corteYPago: string;
  }>) ?? [];
  const autos = (result.detalleGastosProgramados as Array<{
    fechaEfectiva: string;
    concepto: string;
    montoMXN: number;
  }>) ?? [];

  const lines: string[] = [
    `### Compromisos programados para ${periodo}`,
    `- Total de compromisos programados: **${formatMXN(r.totalCompromisosProgramadosSinDuplicarMSI_MXN)}**`,
    `- Desglose: **${formatMXN(r.gastosFijosProgramadosMXN)}** gastos fijos · **${formatMXN(r.mensualidadesMsiExigiblesMXN)}** cuotas MSI/promociones${r.anualidadesTarjetaConIvaMXN > 0 ? ` · **${formatMXN(r.anualidadesTarjetaConIvaMXN)}** anualidades c/IVA` : ''}${r.aportacionesInversionProgramadasMXN > 0 ? ` · **${formatMXN(r.aportacionesInversionProgramadasMXN)}** inversión` : ''}`,
    `- Ingresos programados: **${formatMXN(r.ingresosProgramadosMXN)}** · Flujo neto programado: **${formatMXN(r.flujoNetoProgramadoMXN)}**`,
    `- Referencia PNGI actual de tarjetas: **${formatMXN(r.referenciaPngiActualTarjetasMXN)}** · Liquidez disponible hoy: **${formatMXN(r.liquidezActualDebitoMXN)}**`,
  ];

  if (msi.length > 0) {
    lines.push('', `**Cuotas MSI y promociones en ${periodo} (${msi.length}):**`);
    for (const item of msi.slice(0, 6)) {
      const promo = item.promocion ? ` · ${item.promocion}` : '';
      lines.push(
        `- ${item.fecha} — **${item.descripcion}** (${item.tarjeta} · cuota ${item.cuota}${promo}): **${formatMXN(item.montoMXN)}**`
      );
    }
  }

  if (fees.length > 0) {
    lines.push('', '**Anualidades de tarjeta con IVA en este mes:**');
    for (const f of fees) {
      lines.push(
        `- **${f.tarjeta}** (día ${f.diaCobro}): **${formatMXN(f.montoConIvaMXN)}** · ${f.corteYPago}`
      );
    }
  }

  if (autos.length > 0) {
    lines.push('', `**Gastos automáticos programados (${autos.length}):**`);
    for (const a of autos.slice(0, 5)) {
      lines.push(`- ${a.fechaEfectiva} — **${a.concepto}**: **${formatMXN(a.montoMXN)}**`);
    }
  }

  return lines.join('\n');
}

function formatNetWorthReply(result: Record<string, unknown>): string {
  const nw = Number(result.patrimonioNetoMXN ?? 0);
  const assets = Number(result.activosTotalesMXN ?? 0);
  const debit = Number(result.liquidezDebitoMXN ?? 0);
  const invested = Number(result.totalInvertidoEstimadoMXN ?? 0);
  const physical = Number(result.bienesYActivosMXN ?? 0);
  const realRet = Number(result.rendimientosInversionObtenidosRealesMXN ?? 0);
  const estRet = Number(result.rendimientosInversionEstimadosDevengadosMXN ?? 0);
  const debt = Number(result.pasivosDeudaTotalMXN ?? 0);
  const debitAccounts = (result.cuentasDebito as Array<{
    nombre: string;
    banco: string;
    saldoMXN: number;
  }>) ?? [];
  const investments = (result.inversiones as Array<{
    nombre: string;
    institucion: string;
    tasaAnualPct: number;
    valorTotalEstimadoMXN: number;
  }>) ?? [];

  const lines: string[] = [
    '### Patrimonio neto y liquidez',
    `- Patrimonio neto actual: **${formatMXN(nw)}**`,
    `- Activos totales: **${formatMXN(assets)}** (Débito/efectivo: **${formatMXN(debit)}** · Inversiones: **${formatMXN(invested)}**${physical > 0 ? ` · Bienes/activos: **${formatMXN(physical)}**` : ''})`,
    `- Pasivos (deuda total en tarjetas): **${formatMXN(debt)}**`,
    `- Rendimientos de inversión: **${formatMXN(realRet)}** obtenidos reales · **${formatMXN(estRet)}** estimados devengados`,
  ];

  if (debitAccounts.length > 0) {
    lines.push('', '**Liquidez por cuenta:**');
    for (const acc of debitAccounts) {
      lines.push(`- **${acc.nombre}** (${acc.banco}): **${formatMXN(acc.saldoMXN)}**`);
    }
  }

  if (investments.length > 0) {
    lines.push('', '**Inversiones activas:**');
    for (const inv of investments.slice(0, 5)) {
      lines.push(
        `- **${inv.nombre}** (${inv.institucion} · ${formatPct(inv.tasaAnualPct)}): **${formatMXN(inv.valorTotalEstimadoMXN)}**`
      );
    }
  }

  return lines.join('\n');
}

function formatStressMonthsReply(result: Record<string, unknown>): string {
  const escenario = String(result.escenario ?? 'Moderado');
  const alertCount = Number(result.cantidadMesesConAlerta ?? 0);
  const emergencyTarget = Number(result.metaFondoEmergenciaMXN ?? 0);
  const res12 = result.resumen12MesesMXN as {
    ingresosTotales12m: number;
    egresosTotales12m: number;
    msiTotales12m: number;
    liquidezMinima12m: number;
    liquidezFinal12m: number;
  };
  type StressMonth = {
    mes: string;
    flujoNetoMXN: number;
    liquidezAlCierreMXN: number;
    mensualidadesMsiMXN: number;
    nivelRiesgo: string;
    motivos: string[];
  };
  const critical = (result.mesesCriticosOComplicados as StressMonth[]) ?? [];
  const tightest = (result.tresMesesMasAjustadosEnFlujo as StressMonth[]) ?? [];

  const lines: string[] = [
    `### Meses financieramente complejos — Próximos 12 meses (${escenario})`,
    `- Meses con alerta detectada: **${alertCount}** · Meta de fondo de emergencia: **${formatMXN(emergencyTarget)}**`,
    `- Proyección acumulada 12m: ingresos **${formatMXN(res12.ingresosTotales12m)}** vs egresos **${formatMXN(res12.egresosTotales12m)}** (MSI 12m: ${formatMXN(res12.msiTotales12m)})`,
    `- Liquidez mínima proyectada: **${formatMXN(res12.liquidezMinima12m)}** · Liquidez estimada al mes 12: **${formatMXN(res12.liquidezFinal12m)}**`,
  ];

  if (critical.length > 0) {
    lines.push('', '**Meses que requieren mayor atención:**');
    for (const m of critical.slice(0, 5)) {
      const reason = m.motivos[0] ?? 'Flujo ajustado';
      lines.push(
        `- **${m.mes}** (Riesgo ${m.nivelRiesgo}): flujo neto **${formatMXN(m.flujoNetoMXN)}** · liquidez cierre **${formatMXN(m.liquidezAlCierreMXN)}** · ${reason}`
      );
    }
  } else {
    lines.push(
      '',
      '✅ No se detectan meses con déficit ni alertas críticas en los próximos 12 meses bajo tu escenario actual.'
    );
    if (tightest.length > 0) {
      lines.push('', '**Los 3 meses más ajustados (de referencia):**');
      for (const m of tightest) {
        lines.push(
          `- **${m.mes}**: flujo neto **${formatMXN(m.flujoNetoMXN)}** · MSI ${formatMXN(m.mensualidadesMsiMXN)}`
        );
      }
    }
  }

  return lines.join('\n');
}

function formatExecutiveSnapshotReply(
  nwRes: Record<string, unknown>,
  debtRes: Record<string, unknown>,
  expRes: Record<string, unknown>
): string {
  const nw = Number(nwRes.patrimonioNetoMXN ?? 0);
  const debit = Number(nwRes.liquidezDebitoMXN ?? 0);
  const invested = Number(nwRes.totalInvertidoEstimadoMXN ?? 0);
  const totalDebt = Number(debtRes.deudaTotalMXN ?? 0);
  const revDebt = Number(debtRes.deudaRevolventeTotalMXN ?? 0);
  const msiDebt = Number(debtRes.deudaMsiTotalMXN ?? 0);
  const monthLabel = String(expRes.periodo ?? '');
  const monthExp = Number(expRes.totalGastosConfirmadosMXN ?? 0);
  const monthInc = Number(expRes.ingresosConfirmadosMesMXN ?? 0);

  return [
    '### Diagnóstico rápido de tus finanzas en KUX',
    `- **Patrimonio neto:** ${formatMXN(nw)} (Liquidez débito: ${formatMXN(debit)} · Inversiones: ${formatMXN(invested)})`,
    `- **Deuda total en tarjetas:** ${formatMXN(totalDebt)} (Revolvente: ${formatMXN(revDebt)} · MSI/promos: ${formatMXN(msiDebt)})`,
    `- **${monthLabel}:** Ingresos ${formatMXN(monthInc)} · Gastos confirmados ${formatMXN(monthExp)}`,
    '',
    'Puedes preguntarme cosas específicas como:',
    '- *"¿Puedo comprar algo de $20,000 a 12 meses?"*',
    '- *"¿Qué tarjeta me conviene pagar primero?"*',
    '- *"¿Cuánto he gastado en Mascotas?"*',
    '- *"¿Qué pagos tengo el próximo mes?"*',
  ].join('\n');
}

/**
 * 100% client-side deterministic financial assistant engine.
 * Zero network calls, zero API keys, zero hallucinations — strictly computes
 * answers using KUX's real accounting, credit card, MSI, and solvency engines.
 */
export function runLocalFinancialAssistant(
  rawQuery: string,
  db: FinanceDatabase,
  metrics: DashboardMetrics
): LocalAssistantResponse {
  const norm = normalizeText(rawQuery);
  const toolsUsed: ToolExecutionRecord[] = [];

  const amountMXN = extractAmountMXN(rawQuery);
  const months = extractMonths(rawQuery);
  const annualRate = extractAnnualRate(rawQuery);
  const scenario = extractScenario(norm);
  const matchedCard = detectMatchedCard(norm, db);
  const matchedCategory = detectMatchedCategory(norm, db);

  // 1. Purchase Capacity / Simulation Intent
  const asksPurchaseCapacity =
    hasAnyPhrase(norm, [
      'puedo comprar',
      'me alcanza',
      'capacidad de compra',
      'evaluar compra',
      'simular compra',
      'sacar a meses',
      'financiar',
      'comprar algo',
      'quiero comprar',
      'conviene comprar',
      'puedo gastar',
      'puedo pagar un',
      'puedo pagar una',
    ]) || (amountMXN !== null && (months !== null || hasAnyPhrase(norm, ['comprar', 'compra', 'credito', 'msi'])));

  if (asksPurchaseCapacity) {
    const evalArgs = {
      amountMXN: amountMXN ?? 20000,
      months: months ?? 12,
      annualInterestRate: annualRate ?? 0,
      scenario,
    };
    const res = runTool('evaluatePurchaseCapacity', evalArgs, db, metrics, toolsUsed);
    return {
      reply: formatPurchaseCapacityReply(res, metrics, matchedCard),
      toolsUsed,
    };
  }

  // 2. Card Payoff Priority Intent (Avalanche / Snowball)
  const asksPayoffPriority = hasAnyPhrase(norm, [
    'que tarjeta pagar',
    'que tarjeta debo pagar',
    'que tarjeta me conviene pagar',
    'cual tarjeta pagar',
    'cual pago primero',
    'pagar primero',
    'prioridad de pago',
    'orden de pago',
    'avalancha',
    'bola de nieve',
    'snowball',
    'avalanche',
    'estrategia de pago',
    'liquidar tarjetas',
    'liquidar primero',
  ]);

  if (asksPayoffPriority) {
    const strategy: 'avalanche' | 'snowball' = hasAnyPhrase(norm, [
      'bola de nieve',
      'snowball',
      'menor saldo',
    ])
      ? 'snowball'
      : 'avalanche';
    const res = runTool('getCardPayoffPriority', { strategy }, db, metrics, toolsUsed);
    return {
      reply: formatCardPayoffPriorityReply(res, strategy),
      toolsUsed,
    };
  }

  // 3. Upcoming Stress / Complex Months Intent
  const asksStressMonths = hasAnyPhrase(norm, [
    'meses complejos',
    'meses complicados',
    'meses dificiles',
    'meses criticos',
    'meses pesados',
    'estres financiero',
    'deficit',
    'proximos 12 meses',
    'riesgo de liquidez',
    'meses apretados',
    'proyeccion 12',
  ]);

  if (asksStressMonths) {
    const res = runTool('getUpcomingStressMonths', { scenario }, db, metrics, toolsUsed);
    return {
      reply: formatStressMonthsReply(res),
      toolsUsed,
    };
  }

  // 4. Next Month / Upcoming Commitments Intent
  const asksCommitments = hasAnyPhrase(norm, [
    'proximo mes',
    'siguiente mes',
    'compromisos',
    'pagos programados',
    'que pagos tengo',
    'cuanto pagare',
    'que vence',
    'vencimientos',
    'anualidad',
    'anualidades',
    'automatizaciones',
    'cuotas del mes',
  ]);

  if (asksCommitments) {
    const monthsAhead = extractMonthsAhead(norm);
    const res = runTool('getNextMonthCommitments', { monthsAhead }, db, metrics, toolsUsed);
    return {
      reply: formatNextMonthCommitmentsReply(res),
      toolsUsed,
    };
  }

  // 5. Category-specific spending (e.g. Mascotas, Supermercado, Salud, etc.)
  const asksSpending = hasAnyPhrase(norm, [
    'gaste',
    'gasto',
    'gastos',
    'he gastado',
    'desglose',
    'categoria',
    'categorias',
    'en que se fue',
    'esenciales',
  ]);

  if (matchedCategory && (asksSpending || norm.split(' ').length <= 5)) {
    const monthYear = extractMonthYear(norm, db);
    const res = runTool('getMonthlyExpenses', monthYear, db, metrics, toolsUsed);
    return {
      reply: formatCategoryExpensesReply(matchedCategory, res, db),
      toolsUsed,
    };
  }

  // 6. Specific Card Detail Intent
  if (matchedCard) {
    const res = runTool('getDebtSummary', {}, db, metrics, toolsUsed);
    return {
      reply: formatSingleCardDetailReply(matchedCard, res, metrics),
      toolsUsed,
    };
  }

  // 7. Debt & Credit Cards Summary Intent
  const asksDebts = hasAnyPhrase(norm, [
    'deuda',
    'deudas',
    'cuanto debo',
    'tarjetas',
    'tarjeta',
    'msi',
    'promociones',
    'promocion',
    'pngi',
    'pago para no generar intereses',
    'revolvente',
    'pagar hasta',
    'saldo utilizado',
    'credito disponible',
  ]);

  if (asksDebts) {
    const res = runTool('getDebtSummary', {}, db, metrics, toolsUsed);
    return {
      reply: formatDebtSummaryReply(res),
      toolsUsed,
    };
  }

  // 8. Monthly Expenses Intent
  if (asksSpending) {
    const monthYear = extractMonthYear(norm, db);
    const res = runTool('getMonthlyExpenses', monthYear, db, metrics, toolsUsed);
    return {
      reply: formatMonthlyExpensesReply(res),
      toolsUsed,
    };
  }

  // 9. Net Worth, Liquidity & Investments Intent
  const asksNetWorth = hasAnyPhrase(norm, [
    'patrimonio',
    'liquidez',
    'cuanto tengo',
    'inversiones',
    'inversion',
    'activos',
    'debito',
    'efectivo',
    'ahorro',
    'rendimientos',
    'balance general',
  ]);

  if (asksNetWorth) {
    const res = runTool('getNetWorth', {}, db, metrics, toolsUsed);
    return {
      reply: formatNetWorthReply(res),
      toolsUsed,
    };
  }

  // 10. Month name alone (e.g. "marzo" or "febrero 2026") -> Monthly expenses for that month
  const explicitMonth = extractMonthYear(norm, db);
  if (explicitMonth.month) {
    const res = runTool('getMonthlyExpenses', explicitMonth, db, metrics, toolsUsed);
    return {
      reply: formatMonthlyExpensesReply(res),
      toolsUsed,
    };
  }

  // 11. General / Greeting / Executive Financial Health Summary
  const nwRes = runTool('getNetWorth', {}, db, metrics, toolsUsed);
  const debtRes = runTool('getDebtSummary', {}, db, metrics, toolsUsed);
  const expRes = runTool('getMonthlyExpenses', {}, db, metrics, toolsUsed);

  return {
    reply: formatExecutiveSnapshotReply(nwRes, debtRes, expRes),
    toolsUsed,
  };
}

/**
 * Helper to get the human-readable month name for external display if needed.
 */
export function getCurrentMexicoMonthLabel(): string {
  const today = parseISOParts(getMexicoCityTodayISO());
  return `${MONTHS_FULL_ES[today.month - 1]} ${today.year}`;
}
