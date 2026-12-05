import { BusinessDayRule, HolidayEntry } from '../types/finance';

export const MEXICO_TIMEZONE = 'America/Mexico_City';

/**
 * Returns today's date in YYYY-MM-DD format anchored strictly to America/Mexico_City.
 */
export function getMexicoCityTodayISO(referenceNow: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: MEXICO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(referenceNow);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback if Intl timeZone is unavailable
  }
  const y = referenceNow.getFullYear();
  const m = String(referenceNow.getMonth() + 1).padStart(2, '0');
  const d = String(referenceNow.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month1to12: number): number {
  if (month1to12 === 2) return isLeapYear(year) ? 29 : 28;
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function formatISOParts(year: number, month1to12: number, day: number): string {
  const maxD = getDaysInMonth(year, month1to12);
  const clamped = Math.max(1, Math.min(day, maxD));
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

export function parseISOParts(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return {
    year: y || 2026,
    month: m || 1,
    day: d || 1,
  };
}

export function addDaysISO(iso: string, deltaDays: number): string {
  const { year, month, day } = parseISOParts(iso);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

export function diffDaysMexicoISO(fromISO: string, toISO: string): number {
  const a = parseISOParts(fromISO);
  const b = parseISOParts(toISO);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / (1000 * 60 * 60 * 24));
}

/**
 * Day of week (0 = Sunday, 1 = Monday, ..., 6 = Saturday) using UTC calendar date.
 */
export function getDayOfWeekISO(iso: string): number {
  const { year, month, day } = parseISOParts(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function getNthWeekdayOfMonth(
  year: number,
  month1to12: number,
  weekday0Sun: number,
  nth: number
): string {
  const firstDow = new Date(Date.UTC(year, month1to12 - 1, 1)).getUTCDay();
  const offset = (weekday0Sun - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return formatISOParts(year, month1to12, day);
}

/**
 * Generates official Mexican Federal Labor Law (LFT Art. 74) holidays for a given calendar year.
 */
export function generateOfficialMexicoHolidaysForYear(year: number): HolidayEntry[] {
  const entries: HolidayEntry[] = [
    {
      id: `hol_mx_${year}_0101`,
      date: `${year}-01-01`,
      name: 'Año Nuevo',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_constitucion`,
      date: getNthWeekdayOfMonth(year, 2, 1, 1), // 1er lunes de febrero
      name: 'Día de la Constitución Mexicana',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_juarez`,
      date: getNthWeekdayOfMonth(year, 3, 1, 3), // 3er lunes de marzo
      name: 'Natalicio de Benito Juárez',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_0501`,
      date: `${year}-05-01`,
      name: 'Día Internacional del Trabajo',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_0916`,
      date: `${year}-09-16`,
      name: 'Día de la Independencia de México',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_revolucion`,
      date: getNthWeekdayOfMonth(year, 11, 1, 3), // 3er lunes de noviembre
      name: 'Día de la Revolución Mexicana',
      official: true,
      active: true,
    },
    {
      id: `hol_mx_${year}_1225`,
      date: `${year}-12-25`,
      name: 'Navidad',
      official: true,
      active: true,
    },
  ];

  // Transmisión del Poder Ejecutivo Federal: 1 de octubre cada 6 años (2024, 2030, ...)
  if ((year - 2024) % 6 === 0 && year >= 2024) {
    entries.push({
      id: `hol_mx_${year}_1001`,
      date: `${year}-10-01`,
      name: 'Transmisión del Poder Ejecutivo Federal',
      official: true,
      active: true,
    });
  }

  return entries.sort((a, b) => a.date.localeCompare(b.date));
}

export function generateDefaultMexicoHolidays(centerYear: number): HolidayEntry[] {
  const years = [centerYear - 1, centerYear, centerYear + 1, centerYear + 2];
  const all: HolidayEntry[] = [];
  for (const y of years) {
    all.push(...generateOfficialMexicoHolidaysForYear(y));
  }
  return all;
}

export function buildActiveHolidaySet(holidays: HolidayEntry[]): Set<string> {
  const set = new Set<string>();
  for (const h of holidays) {
    if (h.active) set.add(h.date);
  }
  return set;
}

export function isBusinessDay(iso: string, activeHolidaySet: Set<string>): boolean {
  const dow = getDayOfWeekISO(iso);
  if (dow === 0 || dow === 6) return false;
  if (activeHolidaySet.has(iso)) return false;
  return true;
}

export function getPreviousBusinessDay(iso: string, activeHolidaySet: Set<string>): string {
  let cursor = iso;
  let guard = 0;
  while (!isBusinessDay(cursor, activeHolidaySet) && guard < 15) {
    cursor = addDaysISO(cursor, -1);
    guard++;
  }
  return cursor;
}

export function getNextBusinessDay(iso: string, activeHolidaySet: Set<string>): string {
  let cursor = iso;
  let guard = 0;
  while (!isBusinessDay(cursor, activeHolidaySet) && guard < 15) {
    cursor = addDaysISO(cursor, 1);
    guard++;
  }
  return cursor;
}

export function applyBusinessDayRule(
  iso: string,
  rule: BusinessDayRule,
  activeHolidaySet: Set<string>
): string {
  if (rule === 'exact') return iso;
  if (isBusinessDay(iso, activeHolidaySet)) return iso;
  if (rule === 'previous_business_day') {
    return getPreviousBusinessDay(iso, activeHolidaySet);
  }
  return getNextBusinessDay(iso, activeHolidaySet);
}

export function getLastBusinessDayOfMonth(
  year: number,
  month1to12: number,
  activeHolidaySet: Set<string>
): string {
  const lastDay = formatISOParts(year, month1to12, getDaysInMonth(year, month1to12));
  return getPreviousBusinessDay(lastDay, activeHolidaySet);
}
