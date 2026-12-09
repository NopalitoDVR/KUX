import { CurrencyCode, Category } from '../types/finance';

export const CURRENCIES: CurrencyCode[] = ['MXN', 'USD', 'EUR', 'CAD', 'GBP'];

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; name: string; defaultRate: number }> = {
  MXN: { symbol: '$', name: 'Peso mexicano', defaultRate: 1 },
  USD: { symbol: 'US$', name: 'Dólar estadounidense', defaultRate: 19.85 },
  EUR: { symbol: '€', name: 'Euro', defaultRate: 21.45 },
  CAD: { symbol: 'CA$', name: 'Dólar canadiense', defaultRate: 14.2 },
  GBP: { symbol: '£', name: 'Libra esterlina', defaultRate: 25.3 },
};

export const DEFAULT_EXCHANGE_RATES: Record<CurrencyCode, number> = {
  MXN: 1,
  USD: 19.85,
  EUR: 21.45,
  CAD: 14.2,
  GBP: 25.3,
};

export const DEFAULT_CATEGORIES: Category[] = [
  // Ingresos
  { id: 'cat-salary', name: 'Nómina y Sueldo', type: 'income', isEssential: false, color: '#10B981' },
  { id: 'cat-freelance', name: 'Honorarios y Negocio', type: 'income', isEssential: false, color: '#14B8A6' },
  { id: 'cat-dividends', name: 'Rendimientos e Intereses', type: 'income', isEssential: false, color: '#06B6D4' },
  { id: 'cat-other-inc', name: 'Otros Ingresos', type: 'income', isEssential: false, color: '#3B82F6' },

  // Gastos Esenciales
  { id: 'cat-housing', name: 'Vivienda y Renta', type: 'expense', isEssential: true, color: '#6366F1' },
  { id: 'cat-groceries', name: 'Supermercado y Despensa', type: 'expense', isEssential: true, color: '#22C55E' },
  { id: 'cat-utilities', name: 'Servicios (Luz, Agua, Internet)', type: 'expense', isEssential: true, color: '#0EA5E9' },
  { id: 'cat-transport', name: 'Transporte y Gasolina', type: 'expense', isEssential: true, color: '#F59E0B' },
  { id: 'cat-health', name: 'Salud y Seguros', type: 'expense', isEssential: true, color: '#EF4444' },
  { id: 'cat-education', name: 'Educación y Formación', type: 'expense', isEssential: true, color: '#8B5CF6' },

  // Gastos No Esenciales / Estilo de Vida
  { id: 'cat-dining', name: 'Restaurantes y Café', type: 'expense', isEssential: false, color: '#F97316' },
  { id: 'cat-pets', name: 'Mascotas', type: 'expense', isEssential: false, color: '#84CC16' },
  { id: 'cat-tech', name: 'Tecnología y Electrónica', type: 'expense', isEssential: false, color: '#38BDF8' },
  { id: 'cat-shopping', name: 'Compras y Ropa', type: 'expense', isEssential: false, color: '#EC4899' },
  { id: 'cat-subscriptions', name: 'Suscripciones y Software', type: 'expense', isEssential: false, color: '#A855F7' },
  { id: 'cat-travel', name: 'Viajes y Entretenimiento', type: 'expense', isEssential: false, color: '#EAB308' },
  { id: 'cat-other-exp', name: 'Otros Gastos', type: 'expense', isEssential: false, color: '#64748B' },

  // Operaciones internas / contables
  { id: 'cat-internal', name: 'Movimiento entre Cuentas', type: 'both', isEssential: false, color: '#71717A' },
  { id: 'cat-adjustment', name: 'Ajuste Contable Auditado', type: 'both', isEssential: false, color: '#A1A1AA' },
];

export function isPetsCategory(cat?: Category | null, categoryId?: string): boolean {
  if (categoryId === 'cat-pets' || cat?.id === 'cat-pets') return true;
  if (!cat?.name) return false;
  const normalized = cat.name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return normalized === 'mascotas' || normalized === 'mascota' || normalized.includes('mascota');
}

export function ensureSystemCategories(categories?: Category[] | null): Category[] {
  if (!Array.isArray(categories) || categories.length === 0) {
    return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  }
  const hasPets = categories.some((c) => isPetsCategory(c, c.id));
  if (hasPets) return categories;
  const petsDefault = DEFAULT_CATEGORIES.find((c) => c.id === 'cat-pets');
  if (!petsDefault) return categories;
  const otherIdx = categories.findIndex((c) => c.id === 'cat-other-exp');
  if (otherIdx >= 0) {
    return [...categories.slice(0, otherIdx), { ...petsDefault }, ...categories.slice(otherIdx)];
  }
  return [...categories, { ...petsDefault }];
}

export const PAYMENT_METHODS = [
  'Tarjeta de crédito',
  'Tarjeta de débito',
  'Transferencia SPEI',
  'Domiciliación',
  'Efectivo',
  'Cheque / Depósito',
  'Movimiento interno',
];

export const MONTHS_SHORT_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

export const MONTHS_FULL_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMXN(value: number, compact = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (compact && Math.abs(safe) >= 1_000_000) {
    return `$${(safe / 1_000_000).toFixed(2)}M`;
  }
  if (compact && Math.abs(safe) >= 100_000) {
    return `$${(safe / 1_000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatCurrency(value: number, currency: CurrencyCode = 'MXN'): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatPct(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(decimals)}%`;
}

export function formatDateES(isoDate: string): string {
  if (!isoDate) return '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, '0')} ${MONTHS_SHORT_ES[m - 1]} ${y}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addMonthsISO(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const targetMonthIndex = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
