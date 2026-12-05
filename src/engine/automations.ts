import {
  AutomationFrequency,
  AutomationKind,
  AutomationOccurrence,
  AutomationRule,
  BusinessDayRule,
  CurrencyCode,
  FinanceDatabase,
  HolidayEntry,
  OccurrenceStatus,
} from '../types/finance';
import {
  addDaysISO,
  applyBusinessDayRule,
  buildActiveHolidaySet,
  diffDaysMexicoISO,
  formatISOParts,
  getDaysInMonth,
  getMexicoCityTodayISO,
  parseISOParts,
} from './businessDays';
import { addMonthsISO, round2 } from '../utils/format';

export const AUTOMATION_KIND_META: Record<
  AutomationKind,
  {
    label: string;
    defaultTxType: AutomationRule['type'];
    defaultCategoryId: string;
    defaultPaymentMethod: string;
  }
> = {
  payroll: {
    label: 'Nómina',
    defaultTxType: 'income',
    defaultCategoryId: 'cat-salary',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  recurring_income: {
    label: 'Ingresos recurrentes',
    defaultTxType: 'income',
    defaultCategoryId: 'cat-freelance',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  rent: {
    label: 'Renta',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-housing',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  utilities: {
    label: 'Servicios',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-utilities',
    defaultPaymentMethod: 'Domiciliación',
  },
  tuition: {
    label: 'Colegiaturas',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-education',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  insurance: {
    label: 'Seguros',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-health',
    defaultPaymentMethod: 'Domiciliación',
  },
  subscription: {
    label: 'Suscripciones',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-subscriptions',
    defaultPaymentMethod: 'Tarjeta de crédito',
  },
  loan: {
    label: 'Préstamos',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-other-exp',
    defaultPaymentMethod: 'Domiciliación',
  },
  card_payment: {
    label: 'Pago recurrente de tarjeta',
    defaultTxType: 'card_payment',
    defaultCategoryId: 'cat-internal',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  investment_contribution: {
    label: 'Aportación a inversión',
    defaultTxType: 'investment',
    defaultCategoryId: 'cat-internal',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  scheduled_savings: {
    label: 'Ahorro programado',
    defaultTxType: 'transfer',
    defaultCategoryId: 'cat-internal',
    defaultPaymentMethod: 'Transferencia SPEI',
  },
  custom_expense: {
    label: 'Gasto personalizado',
    defaultTxType: 'expense',
    defaultCategoryId: 'cat-other-exp',
    defaultPaymentMethod: 'Tarjeta de débito',
  },
};

export const FREQUENCY_LABELS: Record<AutomationFrequency, string> = {
  daily: 'Diaria',
  weekly: 'Semanal',
  every_14_days: 'Cada 14 días',
  biweekly_15_last: 'Quincenal (15 y último día del mes)',
  monthly: 'Mensual',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
  custom: 'Personalizada',
};

export const BUSINESS_DAY_RULE_LABELS: Record<BusinessDayRule, string> = {
  exact: 'Fecha exacta',
  previous_business_day: 'Día hábil anterior',
  next_business_day: 'Siguiente día hábil',
};

export const OCCURRENCE_STATUS_LABELS: Record<OccurrenceStatus, string> = {
  scheduled: 'Programado',
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  skipped: 'Omitido',
  failed: 'Fallido',
};

export function makeOccurrenceId(ruleId: string, originalDate: string): string {
  return `${ruleId}::${originalDate}`;
}

/**
 * Generates canonical (unadjusted) occurrence dates for an AutomationRule inside [rangeStart, rangeEnd].
 * Handles leap years, exact biweekly modes, and custom day/month intervals.
 */
export function generateCanonicalDatesForRule(
  rule: AutomationRule,
  rangeStartISO: string,
  rangeEndISO: string,
  activeHolidaySet: Set<string>
): string[] {
  const start = rule.startDate || rule.nextRunDate || rangeStartISO;
  const effectiveEnd = rule.endDate && rule.endDate < rangeEndISO ? rule.endDate : rangeEndISO;
  if (effectiveEnd < start || effectiveEnd < rangeStartISO) return [];

  const dates: string[] = [];

  // Month-anchored biweekly frequency: always 15th and real last day of each month (28/29/30/31)
  // Business day adjustment (previous_business_day) is applied uniformly afterwards via applyBusinessDayRule.
  if (rule.frequency === 'biweekly_15_last') {
    void activeHolidaySet;
    const startP = parseISOParts(start > rangeStartISO ? start : rangeStartISO);
    const endP = parseISOParts(effectiveEnd);

    let y = startP.year;
    let m = startP.month;

    let safety = 0;
    while ((y < endP.year || (y === endP.year && m <= endP.month)) && safety < 240) {
      const candidates = [formatISOParts(y, m, 15), formatISOParts(y, m, getDaysInMonth(y, m))];

      for (const c of candidates) {
        if (c >= start && c >= rangeStartISO && c <= effectiveEnd) {
          dates.push(c);
        }
      }

      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
      safety++;
    }
    return Array.from(new Set(dates)).sort();
  }

  // Day-step frequencies
  if (
    rule.frequency === 'daily' ||
    rule.frequency === 'weekly' ||
    rule.frequency === 'every_14_days' ||
    (rule.frequency === 'custom' && rule.customIntervalUnit === 'days')
  ) {
    const stepDays =
      rule.frequency === 'daily'
        ? 1
        : rule.frequency === 'weekly'
          ? 7
          : rule.frequency === 'every_14_days'
            ? 14
            : Math.max(1, Math.round(rule.customIntervalValue || 7));

    let cursor = start;
    if (cursor < rangeStartISO) {
      const diff = diffDaysMexicoISO(cursor, rangeStartISO);
      const jumps = Math.floor(diff / stepDays);
      cursor = addDaysISO(cursor, jumps * stepDays);
      while (cursor < rangeStartISO) {
        cursor = addDaysISO(cursor, stepDays);
      }
    }

    let safety = 0;
    while (cursor <= effectiveEnd && safety < 800) {
      if (cursor >= rangeStartISO && cursor >= start) {
        dates.push(cursor);
      }
      cursor = addDaysISO(cursor, stepDays);
      safety++;
    }
    return dates;
  }

  // Month-step frequencies (monthly, bimonthly, quarterly, semiannual, annual, custom months)
  const stepMonths =
    rule.frequency === 'monthly'
      ? 1
      : rule.frequency === 'bimonthly'
        ? 2
        : rule.frequency === 'quarterly'
          ? 3
          : rule.frequency === 'semiannual'
            ? 6
            : rule.frequency === 'annual'
              ? 12
              : Math.max(1, Math.round(rule.customIntervalValue || 1));

  const anchorDay = rule.dayOfMonth || parseISOParts(start).day;
  const startParts = parseISOParts(start);
  let monthOffset = 0;

  // Fast-forward monthOffset if start is far before rangeStartISO
  const rangeStartParts = parseISOParts(rangeStartISO);
  const approxMonthsDiff =
    (rangeStartParts.year - startParts.year) * 12 + (rangeStartParts.month - startParts.month);
  if (approxMonthsDiff > stepMonths) {
    monthOffset = Math.max(0, Math.floor((approxMonthsDiff - stepMonths) / stepMonths) * stepMonths);
  }

  let safety = 0;
  while (safety < 300) {
    const baseMonth = addMonthsISO(`${startParts.year}-${String(startParts.month).padStart(2, '0')}-01`, monthOffset);
    const bp = parseISOParts(baseMonth);
    const candidate = formatISOParts(bp.year, bp.month, anchorDay);
    if (candidate > effectiveEnd) break;
    if (candidate >= start && candidate >= rangeStartISO) {
      dates.push(candidate);
    }
    monthOffset += stepMonths;
    safety++;
  }

  return dates;
}

export interface ResolvedOccurrence extends AutomationOccurrence {
  rule: AutomationRule;
  daysUntil: number;
  alertBucket: 'overdue' | 'today' | 'tomorrow' | 'soon_3d' | 'upcoming' | 'none';
  adjustedFromOriginal: boolean;
  waitingOnParent: boolean;
}

/**
 * Projects all occurrences for all active rules within [rangeStartISO, rangeEndISO],
 * merging with persisted overrides/confirmations by deterministic idempotency key.
 * NEVER mutates balances.
 */
export function resolveOccurrencesInRange(
  db: FinanceDatabase,
  rangeStartISO: string,
  rangeEndISO: string,
  todayISO: string = getMexicoCityTodayISO()
): ResolvedOccurrence[] {
  const activeHolidays = buildActiveHolidaySet(db.holidays);
  const persistedMap = new Map(db.automationOccurrences.map((o) => [o.id, o]));
  const ruleMap = new Map(db.automations.map((r) => [r.id, r]));

  const resolved: ResolvedOccurrence[] = [];
  const seenIds = new Set<string>();

  for (const rule of db.automations) {
    if (!rule.active) continue;
    const canonicalDates = generateCanonicalDatesForRule(
      rule,
      rangeStartISO,
      rangeEndISO,
      activeHolidays
    );
    const fx = db.exchangeRates[rule.currency] ?? 1;
    const defaultAmountMXN = round2(rule.amountOriginal * fx);

    for (const origDate of canonicalDates) {
      const id = makeOccurrenceId(rule.id, origDate);
      seenIds.add(id);
      const persisted = persistedMap.get(id);

      const defaultEffective = applyBusinessDayRule(origDate, rule.businessDayRule, activeHolidays);
      const effectiveDate = persisted?.effectiveDate ?? defaultEffective;

      let status: OccurrenceStatus;
      if (persisted) {
        status = persisted.status;
      } else {
        status = effectiveDate <= todayISO ? 'pending' : 'scheduled';
      }

      const daysUntil = diffDaysMexicoISO(todayISO, effectiveDate);
      let alertBucket: ResolvedOccurrence['alertBucket'] = 'none';
      if (status === 'pending' || status === 'scheduled' || status === 'failed') {
        if (daysUntil < 0) alertBucket = 'overdue';
        else if (daysUntil === 0) alertBucket = 'today';
        else if (daysUntil === 1) alertBucket = 'tomorrow';
        else if (daysUntil <= 3) alertBucket = 'soon_3d';
        else alertBucket = 'upcoming';
      }

      // Check parent dependency status in same month/date proximity
      let waitingOnParent = false;
      if (rule.dependsOnRuleId && (status === 'pending' || status === 'scheduled')) {
        const parentRule = ruleMap.get(rule.dependsOnRuleId);
        if (parentRule) {
          const ym = effectiveDate.slice(0, 7);
          const parentConfirmedInMonth = db.automationOccurrences.some(
            (o) =>
              o.ruleId === parentRule.id &&
              o.status === 'confirmed' &&
              (o.effectiveDate.startsWith(ym) || o.originalDate.startsWith(ym))
          );
          if (!parentConfirmedInMonth) {
            waitingOnParent = true;
          }
        }
      }

      resolved.push({
        id,
        ruleId: rule.id,
        originalDate: origDate,
        effectiveDate,
        isOverriddenDate: persisted?.isOverriddenDate ?? false,
        status,
        transactionId: persisted?.transactionId,
        amountOriginal: persisted?.amountOriginal ?? rule.amountOriginal,
        currency: (persisted?.currency ?? rule.currency) as CurrencyCode,
        amountMXN: persisted?.amountMXN ?? defaultAmountMXN,
        confirmedAt: persisted?.confirmedAt,
        failureReason: persisted?.failureReason,
        notes: persisted?.notes,
        rule,
        daysUntil,
        alertBucket,
        adjustedFromOriginal: effectiveDate !== origDate,
        waitingOnParent,
      });
    }
  }

  // Also include persisted occurrences whose moved effectiveDate lands inside this range
  for (const occ of db.automationOccurrences) {
    if (seenIds.has(occ.id)) continue;
    if (occ.effectiveDate < rangeStartISO || occ.effectiveDate > rangeEndISO) continue;
    const rule = ruleMap.get(occ.ruleId);
    if (!rule) continue;
    const daysUntil = diffDaysMexicoISO(todayISO, occ.effectiveDate);
    let alertBucket: ResolvedOccurrence['alertBucket'] = 'none';
    if (occ.status === 'pending' || occ.status === 'scheduled' || occ.status === 'failed') {
      if (daysUntil < 0) alertBucket = 'overdue';
      else if (daysUntil === 0) alertBucket = 'today';
      else if (daysUntil === 1) alertBucket = 'tomorrow';
      else if (daysUntil <= 3) alertBucket = 'soon_3d';
      else alertBucket = 'upcoming';
    }
    resolved.push({
      ...occ,
      rule,
      daysUntil,
      alertBucket,
      adjustedFromOriginal: occ.effectiveDate !== occ.originalDate,
      waitingOnParent: false,
    });
  }

  return resolved.sort(
    (a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.rule.name.localeCompare(b.rule.name)
  );
}

/**
 * Preview next N dates for a rule configuration (used inside the Create/Edit Automation Modal).
 */
export function previewNextRuleDates(
  rule: AutomationRule,
  holidays: HolidayEntry[],
  count = 5
): Array<{ originalDate: string; effectiveDate: string; shifted: boolean }> {
  const activeSet = buildActiveHolidaySet(holidays);
  const start = rule.startDate || getMexicoCityTodayISO();
  const end = addMonthsISO(start, 24);
  const dates = generateCanonicalDatesForRule(rule, start, end, activeSet).slice(0, count);
  return dates.map((orig) => {
    const eff = applyBusinessDayRule(orig, rule.businessDayRule, activeSet);
    return {
      originalDate: orig,
      effectiveDate: eff,
      shifted: eff !== orig,
    };
  });
}

/**
 * Computes actionable visual alerts (overdue, today, 1 day, 3 days) anchored to America/Mexico_City.
 */
export function computeAutomationAlerts(
  db: FinanceDatabase,
  todayISO: string = getMexicoCityTodayISO()
): ResolvedOccurrence[] {
  const windowStart = addDaysISO(todayISO, -45);
  const windowEnd = addDaysISO(todayISO, 3);
  const all = resolveOccurrencesInRange(db, windowStart, windowEnd, todayISO);
  return all.filter(
    (o) =>
      o.status !== 'confirmed' &&
      o.status !== 'skipped' &&
      (o.alertBucket === 'overdue' ||
        o.alertBucket === 'today' ||
        o.alertBucket === 'tomorrow' ||
        o.alertBucket === 'soon_3d')
  );
}
