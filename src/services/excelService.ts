import * as XLSX from 'xlsx';
import {
  Account,
  AccountStatus,
  CompoundingFrequency,
  CreditAccount,
  CurrencyCode,
  DebitAccount,
  FinanceDatabase,
  InvestmentAccount,
  Transaction,
  TransactionStatus,
} from '../types/finance';
import { computeAccountBalanceMXN, computeInvestmentBreakdown } from '../engine/accounting';
import { computeDashboardMetrics } from '../engine/analytics';
import { resolveOccurrencesInRange } from '../engine/automations';
import {
  formatISOParts,
  getDaysInMonth,
  getMexicoCityTodayISO,
} from '../engine/businessDays';
import { computeCreditCardSummary } from '../engine/creditCard';
import { getInstallmentPlanStats } from '../engine/installments';
import {
  CURRENCIES,
  generateId,
  MONTHS_FULL_ES,
  round2,
} from '../utils/format';

export type ExcelImportKind = 'transactions' | 'accounts' | 'investments';

export interface ParsedExcelRow<T> {
  rowNumber: number; // 1-indexed spreadsheet row (header = 1, first data row = 2)
  status: 'valid' | 'duplicate' | 'error';
  errors: string[];
  duplicateReason?: string;
  previewSummary: Record<string, string | number>;
  payload?: T;
  selected: boolean;
}

export interface ParsedExcelResult<T> {
  kind: ExcelImportKind;
  fileName: string;
  sheetName: string;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  missingRequiredColumns: string[];
  rows: ParsedExcelRow<T>[];
}

export type ImportTransactionDraft = Omit<Transaction, 'id' | 'createdAt' | 'installmentPlanId'> & {
  autoCreateCategoryName?: string;
  autoCreateCategoryType?: 'income' | 'expense';
};

export type ImportAccountDraft = Omit<Account, 'id' | 'createdAt'>;

const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

// Neutralize spreadsheet formula triggers on exported text cells
function safeCellText(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeTextForMatch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFlexibleDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = raw.getMonth() + 1;
    const d = raw.getDate();
    if (y >= 1990 && y <= 2100) return formatISOParts(y, m, d);
    return null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 1990 && parsed.y <= 2100) {
      return formatISOParts(parsed.y, parsed.m, parsed.d);
    }
    return null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= getDaysInMonth(y, m)) {
      return formatISOParts(y, m, d);
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Mexican standard)
  const mxMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (mxMatch) {
    const d = Number(mxMatch[1]);
    const m = Number(mxMatch[2]);
    const y = Number(mxMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= getDaysInMonth(y, m)) {
      return formatISOParts(y, m, d);
    }
    return null;
  }

  return null;
}

function parseFlexibleNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const cleaned = String(raw)
    .trim()
    .replace(/[$,\s%]/g, '')
    .replace(/MXN|USD|EUR|CAD|GBP/gi, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseCurrency(raw: unknown): CurrencyCode | null {
  const s = String(raw ?? 'MXN')
    .trim()
    .toUpperCase();
  if (!s) return 'MXN';
  if ((CURRENCIES as string[]).includes(s)) return s as CurrencyCode;
  return null;
}

function parseAccountStatus(raw: unknown): AccountStatus {
  const s = normalizeTextForMatch(String(raw ?? 'active'));
  if (s === 'frozen' || s === 'congelada' || s === 'bloqueada') return 'frozen';
  if (s === 'closed' || s === 'cerrada' || s === 'inactiva') return 'closed';
  if (s === 'matured' || s === 'vencida') return 'matured';
  return 'active';
}

function parseCompounding(raw: unknown): CompoundingFrequency {
  const s = normalizeTextForMatch(String(raw ?? 'monthly'));
  if (s === 'daily' || s === 'diaria' || s === 'diario') return 'daily';
  if (s === 'weekly' || s === 'semanal') return 'weekly';
  if (s === 'quarterly' || s === 'trimestral') return 'quarterly';
  if (s === 'semiannual' || s === 'semestral') return 'semiannual';
  if (s === 'annual' || s === 'anual') return 'annual';
  if (s === 'maturity' || s === 'al vencimiento' || s === 'vencimiento') return 'maturity';
  return 'monthly';
}

function parseBooleanEs(raw: unknown, defaultVal = true): boolean {
  if (typeof raw === 'boolean') return raw;
  const s = normalizeTextForMatch(String(raw ?? ''));
  if (!s) return defaultVal;
  if (['si', 'yes', 'true', '1', 'verdadero', 's'].includes(s)) return true;
  if (['no', 'false', '0', 'falso', 'n'].includes(s)) return false;
  return defaultVal;
}

function writeAndDownloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([arrayBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function autoSizeSheet(ws: XLSX.WorkSheet, rows: Array<Record<string, unknown>>): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  ws['!cols'] = headers.map((h) => {
    const maxLen = Math.max(
      h.length,
      ...rows.slice(0, 200).map((r) => String(r[h] ?? '').length)
    );
    return { wch: Math.min(42, Math.max(12, maxLen + 3)) };
  });
}

// =========================================================================
// 1. VALID .XLSX TEMPLATE GENERATORS
// =========================================================================

export function downloadExcelTemplate(kind: ExcelImportKind, db: FinanceDatabase): void {
  const wb = XLSX.utils.book_new();
  const todayISO = getMexicoCityTodayISO();
  const sampleDebit = db.accounts.find((a) => a.type === 'debit')?.name ?? 'Cuenta Débito Principal';
  const sampleCredit = db.accounts.find((a) => a.type === 'credit')?.name ?? 'Tarjeta Crédito Oro';

  if (kind === 'transactions') {
    const rows = [
      {
        Fecha: todayISO,
        Tipo: 'gasto',
        Descripcion: 'Supermercado semanal (ejemplo)',
        Importe: 1450.5,
        Moneda: 'MXN',
        TipoCambio: 1,
        Categoria: 'Supermercado',
        Cuenta: sampleCredit,
        Comercio: 'Walmart',
        MetodoPago: 'Tarjeta de crédito',
        Estado: 'confirmado',
        Notas: 'Puedes borrar estas filas de ejemplo antes de importar',
      },
      {
        Fecha: todayISO,
        Tipo: 'ingreso',
        Descripcion: 'Nómina quincenal (ejemplo)',
        Importe: 18500,
        Moneda: 'MXN',
        TipoCambio: 1,
        Categoria: 'Nómina',
        Cuenta: sampleDebit,
        Comercio: 'Empleador',
        MetodoPago: 'Transferencia SPEI',
        Estado: 'confirmado',
        Notas: '',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    autoSizeSheet(ws, rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');

    const guide = [
      { Campo: 'Fecha', Obligatorio: 'Sí', Formato: 'YYYY-MM-DD o DD/MM/YYYY', Ejemplo: todayISO },
      { Campo: 'Tipo', Obligatorio: 'Sí', Formato: 'gasto | ingreso', Ejemplo: 'gasto' },
      { Campo: 'Descripcion', Obligatorio: 'Sí', Formato: 'Texto descriptivo', Ejemplo: 'Supermercado semanal' },
      { Campo: 'Importe', Obligatorio: 'Sí', Formato: 'Número positivo (> 0)', Ejemplo: '1450.50' },
      { Campo: 'Moneda', Obligatorio: 'No (default MXN)', Formato: 'MXN | USD | EUR | CAD | GBP', Ejemplo: 'MXN' },
      { Campo: 'TipoCambio', Obligatorio: 'No (default tasa actual)', Formato: 'Número > 0', Ejemplo: '1' },
      { Campo: 'Categoria', Obligatorio: 'No', Formato: 'Nombre de categoría existente o nueva', Ejemplo: 'Supermercado' },
      { Campo: 'Cuenta', Obligatorio: 'Sí', Formato: 'Nombre exacto de una cuenta registrada en KUX', Ejemplo: sampleDebit },
      { Campo: 'Comercio', Obligatorio: 'No', Formato: 'Texto', Ejemplo: 'Walmart' },
      { Campo: 'MetodoPago', Obligatorio: 'No', Formato: 'Texto', Ejemplo: 'Tarjeta de crédito' },
      { Campo: 'Estado', Obligatorio: 'No (default confirmado)', Formato: 'confirmado | pendiente', Ejemplo: 'confirmado' },
    ];
    const wsGuide = XLSX.utils.json_to_sheet(guide);
    autoSizeSheet(wsGuide, guide);
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Instrucciones');
    writeAndDownloadWorkbook(wb, `plantilla_movimientos_kux.xlsx`);
    return;
  }

  if (kind === 'accounts') {
    const rows = [
      {
        Tipo: 'debito',
        Nombre: 'BBVA Nómina',
        Banco: 'BBVA',
        Moneda: 'MXN',
        TipoCambioInicial: 1,
        SaldoInicial: 25000,
        LimiteCredito: '',
        DiaCorte: '',
        DiaPago: '',
        TasaAnualPct: '',
        CATPct: '',
        PagoMinimoPct: '',
        FechaApertura: todayISO,
        Estado: 'activa',
        Notas: 'Ejemplo cuenta débito',
      },
      {
        Tipo: 'credito',
        Nombre: 'Santander LikeU',
        Banco: 'Santander',
        Moneda: 'MXN',
        TipoCambioInicial: 1,
        SaldoInicial: 3200,
        LimiteCredito: 45000,
        DiaCorte: 15,
        DiaPago: 5,
        TasaAnualPct: 48.5,
        CATPct: 68.4,
        PagoMinimoPct: 5,
        FechaApertura: '',
        Estado: 'activa',
        Notas: 'Ejemplo tarjeta de crédito (SaldoInicial = deuda inicial)',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    autoSizeSheet(ws, rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Cuentas_y_Tarjetas');

    const guide = [
      { Campo: 'Tipo', Obligatorio: 'Sí', Formato: 'debito | credito', Ejemplo: 'credito' },
      { Campo: 'Nombre', Obligatorio: 'Sí', Formato: 'Texto único', Ejemplo: 'Santander LikeU' },
      { Campo: 'Banco', Obligatorio: 'Sí', Formato: 'Nombre de la institución', Ejemplo: 'Santander' },
      { Campo: 'Moneda', Obligatorio: 'No (default MXN)', Formato: 'MXN | USD | EUR | CAD | GBP', Ejemplo: 'MXN' },
      { Campo: 'SaldoInicial', Obligatorio: 'Sí', Formato: 'Número >= 0 (en crédito es deuda inicial)', Ejemplo: '3200' },
      { Campo: 'LimiteCredito', Obligatorio: 'Solo en crédito', Formato: 'Número > 0', Ejemplo: '45000' },
      { Campo: 'DiaCorte', Obligatorio: 'Solo en crédito', Formato: 'Entero 1 a 31', Ejemplo: '15' },
      { Campo: 'DiaPago', Obligatorio: 'Solo en crédito', Formato: 'Entero 1 a 31', Ejemplo: '5' },
      { Campo: 'TasaAnualPct', Obligatorio: 'No', Formato: 'Número >= 0 (%)', Ejemplo: '48.5' },
      { Campo: 'CATPct', Obligatorio: 'No', Formato: 'Número >= 0 (%)', Ejemplo: '68.4' },
    ];
    const wsGuide = XLSX.utils.json_to_sheet(guide);
    autoSizeSheet(wsGuide, guide);
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Instrucciones');
    writeAndDownloadWorkbook(wb, `plantilla_cuentas_tarjetas_kux.xlsx`);
    return;
  }

  // Investments template
  const rows = [
    {
      Nombre: 'CETES 28 días',
      Institucion: 'cetesdirecto',
      Instrumento: 'CETES 28D',
      Moneda: 'MXN',
      TipoCambioInicial: 1,
      CapitalInicial: 50000,
      TasaAnualPct: 9.8,
      Capitalizacion: 'mensual',
      FechaApertura: todayISO,
      FechaVencimiento: '',
      PlazoDias: 28,
      RetencionImpuestoPct: 0.5,
      BaseRetencion: 'capital',
      Reinvertir: 'Si',
      RendimientoObtenidoMXN: 0,
      Estado: 'activa',
      Notas: 'Ejemplo de inversión renta fija',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  autoSizeSheet(ws, rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Inversiones');

  const guide = [
    { Campo: 'Nombre', Obligatorio: 'Sí', Formato: 'Nombre del instrumento/cuenta', Ejemplo: 'CETES 28 días' },
    { Campo: 'Institucion', Obligatorio: 'Sí', Formato: 'Casa de bolsa, banco o SOFIPO', Ejemplo: 'cetesdirecto' },
    { Campo: 'Instrumento', Obligatorio: 'Sí', Formato: 'Tipo de instrumento', Ejemplo: 'CETES 28D' },
    { Campo: 'CapitalInicial', Obligatorio: 'Sí', Formato: 'Número >= 0', Ejemplo: '50000' },
    { Campo: 'TasaAnualPct', Obligatorio: 'Sí', Formato: 'Número >= 0 (%)', Ejemplo: '9.8' },
    { Campo: 'Capitalizacion', Obligatorio: 'No', Formato: 'diaria | semanal | mensual | trimestral | semestral | anual | vencimiento', Ejemplo: 'mensual' },
    { Campo: 'FechaApertura', Obligatorio: 'Sí', Formato: 'YYYY-MM-DD o DD/MM/YYYY', Ejemplo: todayISO },
    { Campo: 'FechaVencimiento', Obligatorio: 'No', Formato: 'YYYY-MM-DD o vacío', Ejemplo: '' },
    { Campo: 'RetencionImpuestoPct', Obligatorio: 'No', Formato: 'Número >= 0 (%)', Ejemplo: '0.5' },
    { Campo: 'BaseRetencion', Obligatorio: 'No', Formato: 'rendimientos | capital', Ejemplo: 'capital' },
    { Campo: 'Reinvertir', Obligatorio: 'No', Formato: 'Si | No', Ejemplo: 'Si' },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guide);
  autoSizeSheet(wsGuide, guide);
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Instrucciones');
  writeAndDownloadWorkbook(wb, `plantilla_inversiones_kux.xlsx`);
}

// =========================================================================
// 2. SAFE .XLSX PARSING, VALIDATION & DUPLICATE DETECTION
// =========================================================================

async function readFirstDataSheet(file: File): Promise<{
  sheetName: string;
  rawRows: Array<Record<string, unknown>>;
  normalizedHeaders: Set<string>;
}> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('El archivo excede el límite máximo seguro de 10 MB.');
  }

  const ext = file.name.toLowerCase();
  if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls') && !ext.endsWith('.csv')) {
    throw new Error('Formato no soportado. Sube un archivo .xlsx, .xls o .csv válido.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  if (!workbook.SheetNames.length) {
    throw new Error('El archivo no contiene hojas de cálculo.');
  }

  // Prefer first sheet that isn't "Instrucciones"
  const sheetName =
    workbook.SheetNames.find((n) => normalizeHeaderKey(n) !== 'instrucciones') ??
    workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error(`La hoja "${sheetName}" no contiene filas de datos debajo de los encabezados.`);
  }

  const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? '').trim());
  const normalizedHeaders = new Set(headerRow.map(normalizeHeaderKey).filter(Boolean));

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const rawRows: Array<Record<string, unknown>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const rowArr = matrix[r] ?? [];
    const hasAnyValue = rowArr.some((v) => String(v ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const record: Record<string, unknown> = Object.create(null);
    record.__rowNumber = r + 1;
    headerRow.forEach((h, idx) => {
      const key = normalizeHeaderKey(h);
      if (key && !FORBIDDEN_KEYS.has(key)) {
        record[key] = rowArr[idx] ?? '';
      }
    });
    rawRows.push(record);
  }

  return { sheetName, rawRows, normalizedHeaders };
}

function pickField(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const k = normalizeHeaderKey(alias);
    if (k in row && row[k] !== undefined && row[k] !== '') {
      return row[k];
    }
  }
  return '';
}

function hasAnyHeader(headers: Set<string>, aliases: string[]): boolean {
  return aliases.some((a) => headers.has(normalizeHeaderKey(a)));
}

export async function parseExcelTransactionsFile(
  file: File,
  db: FinanceDatabase
): Promise<ParsedExcelResult<ImportTransactionDraft>> {
  const { sheetName, rawRows, normalizedHeaders } = await readFirstDataSheet(file);

  const requiredSpecs: Array<{ label: string; aliases: string[] }> = [
    { label: 'Fecha', aliases: ['fecha', 'date'] },
    { label: 'Tipo', aliases: ['tipo', 'type'] },
    { label: 'Descripción', aliases: ['descripcion', 'concepto', 'description'] },
    { label: 'Importe', aliases: ['importe', 'monto', 'importeoriginal', 'amount'] },
    { label: 'Cuenta', aliases: ['cuenta', 'cuentaorigen', 'tarjeta', 'account'] },
  ];

  const missingRequiredColumns = requiredSpecs
    .filter((s) => !hasAnyHeader(normalizedHeaders, s.aliases))
    .map((s) => s.label);

  if (missingRequiredColumns.length > 0) {
    return {
      kind: 'transactions',
      fileName: file.name,
      sheetName,
      totalRows: rawRows.length,
      validCount: 0,
      duplicateCount: 0,
      errorCount: rawRows.length,
      missingRequiredColumns,
      rows: [],
    };
  }

  const accountByName = new Map(db.accounts.map((a) => [normalizeTextForMatch(a.name), a]));
  const categoryByName = new Map(db.categories.map((c) => [normalizeTextForMatch(c.name), c]));

  // Build duplicate index from existing transactions:
  // Duplicate criteria: same date + same amountMXN + (same description OR same accountId)
  const existingKeys = new Set<string>();
  for (const tx of db.transactions) {
    const amtKey = round2(tx.amountMXN).toFixed(2);
    existingKeys.add(`desc|${tx.date}|${amtKey}|${normalizeTextForMatch(tx.description)}`);
    existingKeys.add(`acc|${tx.date}|${amtKey}|${tx.accountId}`);
  }
  const seenInFile = new Set<string>();

  const rows: ParsedExcelRow<ImportTransactionDraft>[] = rawRows.map((raw) => {
    const rowNumber = Number(raw.__rowNumber ?? 0);
    const errors: string[] = [];

    const dateRaw = pickField(raw, ['fecha', 'date']);
    const parsedDate = parseFlexibleDate(dateRaw);
    if (!parsedDate) {
      errors.push(`Fecha inválida ("${String(dateRaw)}"). Usa YYYY-MM-DD o DD/MM/YYYY.`);
    }

    const typeRaw = normalizeTextForMatch(String(pickField(raw, ['tipo', 'type'])));
    let txType: 'expense' | 'income' | null = null;
    if (['gasto', 'egreso', 'expense', 'compra'].includes(typeRaw)) txType = 'expense';
    else if (['ingreso', 'income', 'abono', 'nomina'].includes(typeRaw)) txType = 'income';
    else {
      errors.push(`Tipo inválido ("${typeRaw || 'vacío'}"). Usa "gasto" o "ingreso".`);
    }

    const description = String(pickField(raw, ['descripcion', 'concepto', 'description'])).trim();
    if (!description) {
      errors.push('La descripción es obligatoria.');
    }

    const amountRaw = pickField(raw, ['importe', 'monto', 'importeoriginal', 'amount']);
    const parsedAmount = parseFlexibleNumber(amountRaw);
    if (parsedAmount === null || parsedAmount <= 0) {
      errors.push(`Importe inválido ("${String(amountRaw)}"). Debe ser un número positivo mayor a 0.`);
    }

    const currencyRaw = pickField(raw, ['moneda', 'currency']);
    const currency = parseCurrency(currencyRaw || 'MXN');
    if (!currency) {
      errors.push(`Moneda no soportada ("${String(currencyRaw)}"). Usa MXN, USD, EUR, CAD o GBP.`);
    }

    const fxRaw = pickField(raw, ['tipodecambio', 'tipocambio', 'tc', 'exchangerate']);
    let fxRate = 1;
    if (currency && currency !== 'MXN') {
      const parsedFx = parseFlexibleNumber(fxRaw);
      if (parsedFx !== null && parsedFx > 0) fxRate = round2(parsedFx);
      else fxRate = db.exchangeRates[currency] ?? 1;
    }

    const accountNameRaw = String(pickField(raw, ['cuenta', 'cuentaorigen', 'tarjeta', 'account'])).trim();
    const matchedAccount = accountByName.get(normalizeTextForMatch(accountNameRaw));
    if (!accountNameRaw) {
      errors.push('La cuenta es obligatoria.');
    } else if (!matchedAccount) {
      errors.push(
        `Cuenta "${accountNameRaw}" no existe en KUX. Créala primero o impórtala en la plantilla de Cuentas.`
      );
    }

    const categoryRaw = String(pickField(raw, ['categoria', 'category'])).trim();
    const matchedCategory = categoryRaw ? categoryByName.get(normalizeTextForMatch(categoryRaw)) : undefined;

    const merchant = String(pickField(raw, ['comercio', 'merchant', 'proveedor'])).trim() || description;
    const paymentMethod =
      String(pickField(raw, ['metodopago', 'metodo', 'paymentmethod'])).trim() ||
      (matchedAccount?.type === 'credit' ? 'Tarjeta de crédito' : 'Transferencia SPEI');
    const statusRaw = normalizeTextForMatch(String(pickField(raw, ['estado', 'status']) || 'confirmado'));
    const status: TransactionStatus =
      statusRaw === 'pendiente' || statusRaw === 'pending' ? 'pending' : 'confirmed';
    const notes = String(pickField(raw, ['notas', 'notes', 'observaciones'])).trim();

    const amountMXN = parsedAmount && parsedAmount > 0 ? round2(parsedAmount * fxRate) : 0;

    const previewSummary: Record<string, string | number> = {
      Fecha: parsedDate ?? String(dateRaw || '—'),
      Tipo: txType === 'income' ? 'Ingreso' : txType === 'expense' ? 'Gasto' : String(typeRaw || '—'),
      Descripción: description || '—',
      ImporteMXN: amountMXN,
      Cuenta: matchedAccount?.name ?? (accountNameRaw || '—'),
      Categoría: matchedCategory?.name ?? (categoryRaw || (txType === 'income' ? 'Otros ingresos' : 'Otros gastos')),
    };

    if (errors.length > 0 || !parsedDate || !txType || !parsedAmount || !currency || !matchedAccount) {
      return {
        rowNumber,
        status: 'error',
        errors,
        previewSummary,
        selected: false,
      };
    }

    // Duplicate detection (same date, amountMXN, and description OR account)
    const amtKey = amountMXN.toFixed(2);
    const kDesc = `desc|${parsedDate}|${amtKey}|${normalizeTextForMatch(description)}`;
    const kAcc = `acc|${parsedDate}|${amtKey}|${matchedAccount.id}`;

    let duplicateReason: string | undefined;
    if (existingKeys.has(kDesc)) {
      duplicateReason = 'Ya existe un movimiento registrado con la misma fecha, monto y descripción.';
    } else if (existingKeys.has(kAcc)) {
      duplicateReason = 'Ya existe un movimiento registrado con la misma fecha, monto y cuenta.';
    } else if (seenInFile.has(kDesc) || seenInFile.has(kAcc)) {
      duplicateReason = 'Fila duplicada dentro del mismo archivo Excel (misma fecha, monto y descripción/cuenta).';
    }

    seenInFile.add(kDesc);
    seenInFile.add(kAcc);

    const fallbackCatId =
      txType === 'income'
        ? db.categories.find((c) => c.type === 'income')?.id ?? 'cat-other-inc'
        : db.categories.find((c) => c.type === 'expense')?.id ?? 'cat-other-exp';

    const payload: ImportTransactionDraft = {
      type: txType,
      description,
      amountOriginal: round2(parsedAmount),
      currency,
      exchangeRate: fxRate,
      amountMXN,
      date: parsedDate,
      categoryId: matchedCategory?.id ?? fallbackCatId,
      autoCreateCategoryName: !matchedCategory && categoryRaw ? categoryRaw : undefined,
      autoCreateCategoryType: !matchedCategory && categoryRaw ? txType : undefined,
      accountId: matchedAccount.id,
      paymentMethod,
      merchant,
      notes,
      tags: ['importado-excel'],
      status,
    };

    return {
      rowNumber,
      status: duplicateReason ? 'duplicate' : 'valid',
      errors: [],
      duplicateReason,
      previewSummary,
      payload,
      selected: !duplicateReason, // default: import valid rows, skip duplicates unless user opts in
    };
  });

  return {
    kind: 'transactions',
    fileName: file.name,
    sheetName,
    totalRows: rows.length,
    validCount: rows.filter((r) => r.status === 'valid').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
    missingRequiredColumns: [],
    rows,
  };
}

export async function parseExcelAccountsFile(
  file: File,
  db: FinanceDatabase
): Promise<ParsedExcelResult<ImportAccountDraft>> {
  const { sheetName, rawRows, normalizedHeaders } = await readFirstDataSheet(file);

  const requiredSpecs: Array<{ label: string; aliases: string[] }> = [
    { label: 'Tipo', aliases: ['tipo', 'type'] },
    { label: 'Nombre', aliases: ['nombre', 'name', 'cuenta'] },
    { label: 'Banco', aliases: ['banco', 'institucion', 'bank'] },
    { label: 'SaldoInicial', aliases: ['saldoinicial', 'saldo', 'deudainicial', 'initialbalance'] },
  ];

  const missingRequiredColumns = requiredSpecs
    .filter((s) => !hasAnyHeader(normalizedHeaders, s.aliases))
    .map((s) => s.label);

  if (missingRequiredColumns.length > 0) {
    return {
      kind: 'accounts',
      fileName: file.name,
      sheetName,
      totalRows: rawRows.length,
      validCount: 0,
      duplicateCount: 0,
      errorCount: rawRows.length,
      missingRequiredColumns,
      rows: [],
    };
  }

  const existingKeys = new Set(
    db.accounts
      .filter((a) => a.type === 'credit' || a.type === 'debit')
      .map((a) => `${a.type}|${normalizeTextForMatch(a.name)}|${normalizeTextForMatch(a.type === 'credit' || a.type === 'debit' ? a.bank : '')}`)
  );
  const seenInFile = new Set<string>();
  const todayISO = getMexicoCityTodayISO();

  const rows: ParsedExcelRow<ImportAccountDraft>[] = rawRows.map((raw) => {
    const rowNumber = Number(raw.__rowNumber ?? 0);
    const errors: string[] = [];

    const typeRaw = normalizeTextForMatch(String(pickField(raw, ['tipo', 'type'])));
    let accType: 'debit' | 'credit' | null = null;
    if (['debito', 'debit', 'cheques', 'ahorro', 'efectivo'].includes(typeRaw)) accType = 'debit';
    else if (['credito', 'credit', 'tdc', 'tarjeta'].includes(typeRaw)) accType = 'credit';
    else errors.push(`Tipo inválido ("${typeRaw || 'vacío'}"). Usa "debito" o "credito".`);

    const name = String(pickField(raw, ['nombre', 'name', 'cuenta'])).trim();
    if (!name) errors.push('El nombre de la cuenta es obligatorio.');

    const bank = String(pickField(raw, ['banco', 'institucion', 'bank'])).trim();
    if (!bank) errors.push('El banco es obligatorio.');

    const currency = parseCurrency(pickField(raw, ['moneda', 'currency']) || 'MXN');
    if (!currency) errors.push('Moneda inválida. Usa MXN, USD, EUR, CAD o GBP.');

    const fxRaw = parseFlexibleNumber(pickField(raw, ['tipocambioinicial', 'tipodecambio', 'exchangerate']));
    const initialExchangeRate =
      currency && currency !== 'MXN'
        ? fxRaw && fxRaw > 0
          ? round2(fxRaw)
          : db.exchangeRates[currency]
        : 1;

    const initialValRaw = pickField(raw, ['saldoinicial', 'saldo', 'deudainicial', 'initialbalance']);
    const initialVal = parseFlexibleNumber(initialValRaw);
    if (initialVal === null || initialVal < 0) {
      errors.push(`SaldoInicial inválido ("${String(initialValRaw)}"). Debe ser un número >= 0.`);
    }

    const status = parseAccountStatus(pickField(raw, ['estado', 'status']));
    const notes = String(pickField(raw, ['notas', 'notes'])).trim();

    let payload: ImportAccountDraft | undefined;
    let limitForPreview = 0;

    if (accType === 'credit') {
      const limitRaw = pickField(raw, ['limitecredito', 'limite', 'creditlimit']);
      const limit = parseFlexibleNumber(limitRaw);
      if (limit === null || limit <= 0) {
        errors.push(`LimiteCredito obligatorio y > 0 para tarjetas de crédito.`);
      } else {
        limitForPreview = round2(limit);
      }

      const cutoff = parseFlexibleNumber(pickField(raw, ['diacorte', 'corte', 'cutoffday']));
      const due = parseFlexibleNumber(pickField(raw, ['diapago', 'dialimite', 'paymentdueday']));
      if (cutoff === null || cutoff < 1 || cutoff > 31) {
        errors.push('DiaCorte obligatorio (entero entre 1 y 31).');
      }
      if (due === null || due < 1 || due > 31) {
        errors.push('DiaPago obligatorio (entero entre 1 y 31).');
      }

      const rate = Math.max(0, parseFlexibleNumber(pickField(raw, ['tasaanualpct', 'tasa', 'ordinaryannualrate'])) ?? 45);
      const cat = Math.max(0, parseFlexibleNumber(pickField(raw, ['catpct', 'cat'])) ?? 60);
      const minPct = Math.max(1, parseFlexibleNumber(pickField(raw, ['pagominimopct', 'minpaymentpct'])) ?? 5);

      if (errors.length === 0 && currency && initialVal !== null && limit && cutoff && due) {
        const creditDraft: Omit<CreditAccount, 'id' | 'createdAt'> = {
          type: 'credit',
          name,
          bank,
          currency,
          initialExchangeRate,
          creditLimit: round2(limit),
          initialDebt: round2(initialVal),
          cutoffDay: Math.round(cutoff),
          paymentDueDay: Math.round(due),
          ordinaryAnnualRate: round2(rate),
          cat: round2(cat),
          minPaymentPct: round2(minPct),
          status,
          notes,
        };
        payload = creditDraft;
      }
    } else if (accType === 'debit') {
      const openDateRaw = pickField(raw, ['fechaapertura', 'openingdate']);
      const openDate = openDateRaw ? parseFlexibleDate(openDateRaw) : todayISO;
      if (openDateRaw && !openDate) {
        errors.push(`FechaApertura inválida ("${String(openDateRaw)}").`);
      }
      if (errors.length === 0 && currency && initialVal !== null && openDate) {
        const debitDraft: Omit<DebitAccount, 'id' | 'createdAt'> = {
          type: 'debit',
          name,
          bank,
          currency,
          initialExchangeRate,
          initialBalance: round2(initialVal),
          openingDate: openDate,
          status,
          notes,
        };
        payload = debitDraft;
      }
    }

    const previewSummary: Record<string, string | number> = {
      Tipo: accType === 'credit' ? 'Crédito' : accType === 'debit' ? 'Débito' : String(typeRaw || '—'),
      Nombre: name || '—',
      Banco: bank || '—',
      Moneda: currency ?? '—',
      SaldoInicial: initialVal ?? 0,
      Límite: accType === 'credit' ? limitForPreview : '—',
    };

    if (errors.length > 0 || !payload || !accType) {
      return {
        rowNumber,
        status: 'error',
        errors,
        previewSummary,
        selected: false,
      };
    }

    const dupKey = `${accType}|${normalizeTextForMatch(name)}|${normalizeTextForMatch(bank)}`;
    let duplicateReason: string | undefined;
    if (existingKeys.has(dupKey)) {
      duplicateReason = `Ya existe una cuenta de ${accType === 'credit' ? 'crédito' : 'débito'} llamada "${name}" en ${bank}.`;
    } else if (seenInFile.has(dupKey)) {
      duplicateReason = 'Cuenta duplicada dentro del mismo archivo Excel.';
    }
    seenInFile.add(dupKey);

    return {
      rowNumber,
      status: duplicateReason ? 'duplicate' : 'valid',
      errors: [],
      duplicateReason,
      previewSummary,
      payload,
      selected: !duplicateReason,
    };
  });

  return {
    kind: 'accounts',
    fileName: file.name,
    sheetName,
    totalRows: rows.length,
    validCount: rows.filter((r) => r.status === 'valid').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
    missingRequiredColumns: [],
    rows,
  };
}

export async function parseExcelInvestmentsFile(
  file: File,
  db: FinanceDatabase
): Promise<ParsedExcelResult<ImportAccountDraft>> {
  const { sheetName, rawRows, normalizedHeaders } = await readFirstDataSheet(file);

  const requiredSpecs: Array<{ label: string; aliases: string[] }> = [
    { label: 'Nombre', aliases: ['nombre', 'name'] },
    { label: 'Institucion', aliases: ['institucion', 'institution', 'banco'] },
    { label: 'Instrumento', aliases: ['instrumento', 'instrument'] },
    { label: 'CapitalInicial', aliases: ['capitalinicial', 'capital', 'initialcapital'] },
    { label: 'TasaAnualPct', aliases: ['tasaanualpct', 'tasa', 'annualrate'] },
  ];

  const missingRequiredColumns = requiredSpecs
    .filter((s) => !hasAnyHeader(normalizedHeaders, s.aliases))
    .map((s) => s.label);

  if (missingRequiredColumns.length > 0) {
    return {
      kind: 'investments',
      fileName: file.name,
      sheetName,
      totalRows: rawRows.length,
      validCount: 0,
      duplicateCount: 0,
      errorCount: rawRows.length,
      missingRequiredColumns,
      rows: [],
    };
  }

  const existingKeys = new Set(
    db.accounts
      .filter((a): a is InvestmentAccount => a.type === 'investment')
      .map((a) => `${normalizeTextForMatch(a.name)}|${normalizeTextForMatch(a.institution)}`)
  );
  const seenInFile = new Set<string>();
  const todayISO = getMexicoCityTodayISO();

  const rows: ParsedExcelRow<ImportAccountDraft>[] = rawRows.map((raw) => {
    const rowNumber = Number(raw.__rowNumber ?? 0);
    const errors: string[] = [];

    const name = String(pickField(raw, ['nombre', 'name'])).trim();
    if (!name) errors.push('Nombre obligatorio.');

    const institution = String(pickField(raw, ['institucion', 'institution', 'banco'])).trim();
    if (!institution) errors.push('Institución obligatoria.');

    const instrument = String(pickField(raw, ['instrumento', 'instrument'])).trim();
    if (!instrument) errors.push('Instrumento obligatorio.');

    const currency = parseCurrency(pickField(raw, ['moneda', 'currency']) || 'MXN');
    if (!currency) errors.push('Moneda inválida.');

    const fxRaw = parseFlexibleNumber(pickField(raw, ['tipocambioinicial', 'tipodecambio']));
    const initialExchangeRate =
      currency && currency !== 'MXN'
        ? fxRaw && fxRaw > 0
          ? round2(fxRaw)
          : db.exchangeRates[currency]
        : 1;

    const capitalRaw = pickField(raw, ['capitalinicial', 'capital', 'initialcapital']);
    const initialCapital = parseFlexibleNumber(capitalRaw);
    if (initialCapital === null || initialCapital < 0) {
      errors.push(`CapitalInicial inválido ("${String(capitalRaw)}"). Debe ser >= 0.`);
    }

    const rateRaw = pickField(raw, ['tasaanualpct', 'tasa', 'annualrate']);
    const annualRate = parseFlexibleNumber(rateRaw);
    if (annualRate === null || annualRate < 0 || annualRate > 200) {
      errors.push(`TasaAnualPct inválida ("${String(rateRaw)}").`);
    }

    const openRaw = pickField(raw, ['fechaapertura', 'openingdate']);
    const openingDate = openRaw ? parseFlexibleDate(openRaw) : todayISO;
    if (openRaw && !openingDate) {
      errors.push(`FechaApertura inválida ("${String(openRaw)}").`);
    }

    const matRaw = pickField(raw, ['fechavencimiento', 'vencimiento', 'maturitydate']);
    const maturityDate = matRaw ? parseFlexibleDate(matRaw) : undefined;
    if (matRaw && !maturityDate) {
      errors.push(`FechaVencimiento inválida ("${String(matRaw)}").`);
    }

    const termDays = parseFlexibleNumber(pickField(raw, ['plazodias', 'plazo', 'termdays']));
    const taxWithholdingPct =
      parseFlexibleNumber(pickField(raw, ['retencionimpuestopct', 'impuesto', 'taxwithholdingpct'])) ?? 0;
    const taxBaseRaw = normalizeTextForMatch(
      String(pickField(raw, ['baseretencion', 'taxbase']) || 'returns')
    );
    const taxBase: 'returns' | 'capital' =
      taxBaseRaw.includes('capital') ? 'capital' : 'returns';
    const compoundingFrequency = parseCompounding(
      pickField(raw, ['capitalizacion', 'compounding', 'compoundingfrequency'])
    );
    const reinvest = parseBooleanEs(pickField(raw, ['reinvertir', 'reinvest']), true);
    const realizedReturnsMXN =
      Math.max(
        0,
        parseFlexibleNumber(
          pickField(raw, ['rendimientoobtenidomxn', 'rendimientoobtenido', 'realizedreturnsmxn'])
        ) ?? 0
      );
    const status = parseAccountStatus(pickField(raw, ['estado', 'status']));
    const notes = String(pickField(raw, ['notas', 'notes'])).trim();

    const previewSummary: Record<string, string | number> = {
      Nombre: name || '—',
      Institución: institution || '—',
      Instrumento: instrument || '—',
      Capital: initialCapital ?? 0,
      'Tasa %': annualRate ?? 0,
      Vencimiento: maturityDate ?? 'Sin vencimiento',
    };

    if (
      errors.length > 0 ||
      !currency ||
      initialCapital === null ||
      annualRate === null ||
      !openingDate
    ) {
      return {
        rowNumber,
        status: 'error',
        errors,
        previewSummary,
        selected: false,
      };
    }

    const dupKey = `${normalizeTextForMatch(name)}|${normalizeTextForMatch(institution)}`;
    let duplicateReason: string | undefined;
    if (existingKeys.has(dupKey)) {
      duplicateReason = `Ya existe una inversión llamada "${name}" en ${institution}.`;
    } else if (seenInFile.has(dupKey)) {
      duplicateReason = 'Inversión duplicada dentro del mismo archivo Excel.';
    }
    seenInFile.add(dupKey);

    const payload: Omit<InvestmentAccount, 'id' | 'createdAt'> = {
      type: 'investment',
      name,
      institution,
      instrument,
      currency,
      initialExchangeRate,
      initialCapital: round2(initialCapital),
      annualRate: round2(annualRate),
      compoundingFrequency,
      openingDate,
      maturityDate: maturityDate || undefined,
      termDays: termDays && termDays > 0 ? Math.round(termDays) : undefined,
      taxWithholdingPct: round2(Math.max(0, taxWithholdingPct)),
      taxBase,
      reinvest,
      realizedReturnsMXN: round2(realizedReturnsMXN),
      status,
      notes,
    };

    return {
      rowNumber,
      status: duplicateReason ? 'duplicate' : 'valid',
      errors: [],
      duplicateReason,
      previewSummary,
      payload,
      selected: !duplicateReason,
    };
  });

  return {
    kind: 'investments',
    fileName: file.name,
    sheetName,
    totalRows: rows.length,
    validCount: rows.filter((r) => r.status === 'valid').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
    missingRequiredColumns: [],
    rows,
  };
}

// =========================================================================
// 3. REAL .XLSX REPORTS EXPORTERS
// =========================================================================

/**
 * Monthly report .xlsx (4 sheets: Resumen_Mensual, Categorias_Gasto, Movimientos_Mes, MSI_y_Automatizaciones)
 */
export function exportMonthlyReportXLSX(
  db: FinanceDatabase,
  year: number,
  monthIndex0: number
): void {
  const wb = XLSX.utils.book_new();
  const monthNum = monthIndex0 + 1;
  const monthKey = `${year}-${String(monthNum).padStart(2, '0')}`;
  const monthName = MONTHS_FULL_ES[monthIndex0];
  const metrics = computeDashboardMetrics(db, year, monthIndex0, 'monthly');
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));

  const monthTxs = db.transactions
    .filter((t) => t.date.startsWith(monthKey))
    .sort((a, b) => a.date.localeCompare(b.date));

  const cardPaymentsMXN = round2(
    monthTxs
      .filter((t) => t.status === 'confirmed' && t.type === 'card_payment')
      .reduce((s, t) => s + t.amountMXN, 0)
  );

  // Sheet 1: Resumen Mensual
  const summaryRows = [
    { Indicador: 'Periodo', Valor: `${monthName} ${year}`, Notas: 'Consolidado en MXN' },
    { Indicador: 'Ingresos confirmados (MXN)', Valor: metrics.periodIncomeMXN, Notas: '' },
    { Indicador: 'Gastos confirmados (MXN)', Valor: metrics.periodExpenseMXN, Notas: 'Excluye pagos de tarjeta (partida doble)' },
    { Indicador: 'Gastos esenciales (MXN)', Valor: metrics.essentialExpenseMXN, Notas: '' },
    { Indicador: 'Gastos no esenciales (MXN)', Valor: metrics.nonEssentialExpenseMXN, Notas: '' },
    { Indicador: 'Flujo neto del mes (MXN)', Valor: round2(metrics.periodIncomeMXN - metrics.periodExpenseMXN), Notas: '' },
    { Indicador: 'Capacidad de ahorro (%)', Valor: metrics.savingsCapacityPct, Notas: '' },
    { Indicador: 'Pagos a tarjeta del mes (MXN)', Valor: cardPaymentsMXN, Notas: 'Transferencias internas; reducen deuda' },
    { Indicador: 'Patrimonio neto actual (MXN)', Valor: metrics.netWorthMXN, Notas: '' },
    { Indicador: 'Saldo débito disponible (MXN)', Valor: metrics.availableDebitMXN, Notas: '' },
    { Indicador: 'Deuda total actual (MXN)', Valor: metrics.totalDebtMXN, Notas: `Revolvente: ${metrics.totalRevolvingDebtMXN} | MSI: ${metrics.totalMsiDebtMXN}` },
    { Indicador: 'Total invertido (MXN)', Valor: metrics.totalInvestedMXN, Notas: '' },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  autoSizeSheet(wsSummary, summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Mensual');

  // Sheet 2: Gastos por categoría
  const catRows = metrics.expensesByCategory.map((c) => ({
    Categoria: safeCellText(c.name),
    Tipo: c.isEssential ? 'Esencial' : 'No esencial',
    Monto_MXN: c.amountMXN,
    Participacion_Pct: c.pct,
  }));
  const wsCats = XLSX.utils.json_to_sheet(
    catRows.length > 0 ? catRows : [{ Categoria: 'Sin gastos confirmados en el mes', Tipo: '', Monto_MXN: 0, Participacion_Pct: 0 }]
  );
  autoSizeSheet(wsCats, catRows);
  XLSX.utils.book_append_sheet(wb, wsCats, 'Categorias_Gasto');

  // Sheet 3: Movimientos del mes
  const txRows = monthTxs.map((tx) => ({
    Fecha: tx.date,
    Tipo: tx.type,
    Descripcion: safeCellText(tx.description),
    Comercio: safeCellText(tx.merchant),
    Importe_Original: tx.amountOriginal,
    Moneda: tx.currency,
    Tipo_Cambio: tx.exchangeRate,
    Equivalente_MXN: tx.amountMXN,
    Categoria: safeCellText(categoryMap.get(tx.categoryId) ?? tx.categoryId),
    Cuenta_Origen: safeCellText(accountMap.get(tx.accountId) ?? tx.accountId),
    Cuenta_Destino: tx.toAccountId ? safeCellText(accountMap.get(tx.toAccountId) ?? tx.toAccountId) : '',
    Metodo_Pago: safeCellText(tx.paymentMethod),
    Estado: tx.status,
    Notas: safeCellText(tx.notes),
  }));
  const wsTx = XLSX.utils.json_to_sheet(
    txRows.length > 0 ? txRows : [{ Fecha: '', Tipo: 'Sin movimientos en este mes', Descripcion: '', Equivalente_MXN: 0 }]
  );
  autoSizeSheet(wsTx, txRows);
  XLSX.utils.book_append_sheet(wb, wsTx, 'Movimientos_Mes');

  // Sheet 4: Compromisos MSI y Automatizaciones del mes
  const startISO = formatISOParts(year, monthNum, 1);
  const endISO = formatISOParts(year, monthNum, getDaysInMonth(year, monthNum));
  const occs = resolveOccurrencesInRange(db, startISO, endISO);
  const commitmentRows: Array<Record<string, string | number>> = [
    ...occs.map((o) => ({
      Fuente: 'Automatización',
      Fecha: o.effectiveDate,
      Concepto: safeCellText(o.rule.name),
      Tipo: o.rule.type,
      Cuenta: safeCellText(accountMap.get(o.rule.accountId) ?? o.rule.accountId),
      Monto_MXN: o.amountMXN,
      Estado: o.status,
    })),
    ...db.installmentPlans.flatMap((plan) =>
      plan.entries
        .filter((e) => e.dueDate.startsWith(monthKey))
        .map((e) => ({
          Fuente: plan.kind === 'msi' ? 'Mensualidad MSI' : 'Diferido con interés',
          Fecha: e.dueDate,
          Concepto: safeCellText(`${plan.description} (${e.installmentNumber}/${plan.totalMonths})`),
          Tipo: 'cuota_msi',
          Cuenta: safeCellText(accountMap.get(plan.accountId) ?? plan.accountId),
          Monto_MXN: e.amountMXN,
          Estado: e.status,
        }))
    ),
  ];
  const wsCommit = XLSX.utils.json_to_sheet(
    commitmentRows.length > 0
      ? commitmentRows
      : [{ Fuente: 'Sin compromisos programados o MSI en el mes', Fecha: '', Concepto: '', Monto_MXN: 0 }]
  );
  autoSizeSheet(wsCommit, commitmentRows);
  XLSX.utils.book_append_sheet(wb, wsCommit, 'Compromisos_y_MSI');

  writeAndDownloadWorkbook(
    wb,
    `kux_reporte_mensual_${year}_${String(monthNum).padStart(2, '0')}.xlsx`
  );
}

/**
 * Annual Consolidated Report in MXN (.xlsx)
 */
export function exportAnnualConsolidatedXLSX(db: FinanceDatabase, year: number): void {
  const wb = XLSX.utils.book_new();
  const todayISO = getMexicoCityTodayISO();
  const metrics = computeDashboardMetrics(db, year, 0, 'annual');
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));

  // Sheet 1: Resumen Anual Consolidado MXN
  const summaryRows = [
    { Concepto: 'Año fiscal / calendario', Monto_MXN_o_Pct: year },
    { Concepto: 'Moneda de consolidación', Monto_MXN_o_Pct: 'MXN (tipos de cambio históricos congelados)' },
    { Concepto: 'Ingresos anuales confirmados (MXN)', Monto_MXN_o_Pct: metrics.annualIncomeMXN },
    { Concepto: 'Gastos anuales confirmados (MXN)', Monto_MXN_o_Pct: metrics.annualExpenseMXN },
    { Concepto: 'Gastos esenciales del año (MXN)', Monto_MXN_o_Pct: metrics.essentialExpenseMXN },
    { Concepto: 'Gastos no esenciales del año (MXN)', Monto_MXN_o_Pct: metrics.nonEssentialExpenseMXN },
    { Concepto: 'Ahorro neto del año (MXN)', Monto_MXN_o_Pct: round2(metrics.annualIncomeMXN - metrics.annualExpenseMXN) },
    { Concepto: 'Capacidad de ahorro anual (%)', Monto_MXN_o_Pct: metrics.savingsCapacityPct },
    { Concepto: 'Porcentaje de endeudamiento (%)', Monto_MXN_o_Pct: metrics.debtRatioPct },
    { Concepto: 'Patrimonio neto actual (MXN)', Monto_MXN_o_Pct: metrics.netWorthMXN },
    { Concepto: 'Liquidez disponible en débito (MXN)', Monto_MXN_o_Pct: metrics.availableDebitMXN },
    { Concepto: 'Deuda total (MXN)', Monto_MXN_o_Pct: metrics.totalDebtMXN },
    { Concepto: 'Deuda revolvente (MXN)', Monto_MXN_o_Pct: metrics.totalRevolvingDebtMXN },
    { Concepto: 'Deuda MSI (MXN)', Monto_MXN_o_Pct: metrics.totalMsiDebtMXN },
    { Concepto: 'Total invertido actual (MXN)', Monto_MXN_o_Pct: metrics.totalInvestedMXN },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  autoSizeSheet(wsSummary, summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Anual_MXN');

  // Sheet 2: Mes a Mes consolidado
  const monthlyRows = MONTHS_FULL_ES.map((mName, idx) => {
    const mKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
    const mData = metrics.monthlyIncomeVsExpense[idx];
    const mCardPay = round2(
      db.transactions
        .filter((t) => t.status === 'confirmed' && t.type === 'card_payment' && t.date.startsWith(mKey))
        .reduce((s, t) => s + t.amountMXN, 0)
    );
    const mEss = round2(
      db.transactions
        .filter(
          (t) =>
            t.status === 'confirmed' &&
            t.type === 'expense' &&
            t.date.startsWith(mKey) &&
            db.categories.find((c) => c.id === t.categoryId)?.isEssential
        )
        .reduce((s, t) => s + t.amountMXN, 0)
    );
    const ing = mData?.ingresos ?? 0;
    const gas = mData?.gastos ?? 0;
    return {
      Mes: mName,
      Ingresos_MXN: ing,
      Gastos_MXN: gas,
      Gastos_Esenciales_MXN: mEss,
      Gastos_No_Esenciales_MXN: round2(Math.max(0, gas - mEss)),
      Flujo_Neto_MXN: round2(ing - gas),
      Ahorro_Pct: ing > 0 ? round2(((ing - gas) / ing) * 100) : 0,
      Pagos_Tarjeta_Transferencias_MXN: mCardPay,
    };
  });
  const wsMonthly = XLSX.utils.json_to_sheet(monthlyRows);
  autoSizeSheet(wsMonthly, monthlyRows);
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Mes_a_Mes_MXN');

  // Sheet 3: Cuentas y Tarjetas
  const accountRows = db.accounts.map((acc) => {
    const bal = computeAccountBalanceMXN(acc, db.transactions);
    const cardSummary =
      acc.type === 'credit' ? computeCreditCardSummary(acc, db.transactions, db.installmentPlans) : null;
    return {
      Nombre: safeCellText(acc.name),
      Tipo: acc.type,
      Banco_Institucion: safeCellText(
        acc.type === 'investment' || acc.type === 'loan' ? acc.institution : acc.bank
      ),
      Moneda: acc.currency,
      Saldo_o_Deuda_MXN: bal,
      Limite_Credito_MXN: cardSummary
        ? cardSummary.creditLimitMXN
        : acc.type === 'loan'
          ? round2(acc.creditLimit * acc.initialExchangeRate)
          : '',
      Utilizacion_Pct: cardSummary ? cardSummary.utilizationPct : '',
      PNGI_Estimado_MXN: cardSummary ? cardSummary.noInterestPaymentMXN : '',
      Estado: acc.status,
    };
  });
  const wsAcc = XLSX.utils.json_to_sheet(
    accountRows.length > 0 ? accountRows : [{ Nombre: 'Sin cuentas registradas' }]
  );
  autoSizeSheet(wsAcc, accountRows);
  XLSX.utils.book_append_sheet(wb, wsAcc, 'Cuentas_y_Saldos');

  // Sheet 4: Inversiones Detalle
  const invRows = db.accounts
    .filter((a): a is InvestmentAccount => a.type === 'investment')
    .map((inv) => {
      const brk = computeInvestmentBreakdown(inv, db.transactions, todayISO);
      return {
        Nombre: safeCellText(inv.name),
        Institucion: safeCellText(inv.institution),
        Instrumento: safeCellText(inv.instrument),
        Capital_MXN: brk.principalMXN,
        Tasa_Anual_Pct: inv.annualRate,
        Retencion_Impuesto_Pct: brk.taxWithholdingPct,
        Rendimiento_Obtenido_Real_MXN: brk.realizedReturnsMXN,
        Rendimiento_Estimado_Devengado_MXN: brk.estimatedAccruedReturnsMXN,
        Valor_Total_Estimado_MXN: brk.totalValueMXN,
        Rendimiento_Anual_Neto_Proyectado_MXN: brk.annualProjectedYieldMXN,
        Reinversion: inv.reinvest ? 'Sí' : 'No',
        Vencimiento: inv.maturityDate ?? 'Sin vencimiento',
      };
    });
  const wsInv = XLSX.utils.json_to_sheet(
    invRows.length > 0 ? invRows : [{ Nombre: 'Sin instrumentos de inversión registrados' }]
  );
  autoSizeSheet(wsInv, invRows);
  XLSX.utils.book_append_sheet(wb, wsInv, 'Inversiones_Detalle');

  // Sheet 5: Planes MSI
  const msiRows = db.installmentPlans.map((plan) => {
    const st = getInstallmentPlanStats(plan);
    return {
      Descripcion: safeCellText(plan.description),
      Tarjeta: safeCellText(accountMap.get(plan.accountId) ?? plan.accountId),
      Modalidad:
        plan.kind === 'one_time_deferred'
          ? plan.payUntilLabel || 'Pago diferido (Pagar hasta)'
          : plan.kind === 'msi'
            ? 'MSI'
            : plan.kind === 'deferred_fee'
              ? 'Diferido con comisión + IVA'
              : 'Diferido con intereses',
      Importe_Original_MXN: plan.originalAmountMXN,
      Costo_Financiero_MXN: plan.totalFinancialCostMXN,
      Mensualidad_MXN: plan.monthlyPaymentMXN,
      Plazo_Meses: plan.totalMonths,
      Pagadas: st.paidCount,
      Pendientes: st.pendingCount,
      Saldo_Pendiente_MXN: st.remainingBalanceMXN,
      Primer_Cobro: plan.firstChargeDate,
    };
  });
  const wsMsi = XLSX.utils.json_to_sheet(
    msiRows.length > 0 ? msiRows : [{ Descripcion: 'Sin planes MSI registrados' }]
  );
  autoSizeSheet(wsMsi, msiRows);
  XLSX.utils.book_append_sheet(wb, wsMsi, 'Planes_MSI');

  // Sheet 6: Movimientos del año
  const yearPrefix = `${year}-`;
  const yearTxRows = db.transactions
    .filter((t) => t.date.startsWith(yearPrefix))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((tx) => ({
      Fecha: tx.date,
      Tipo: tx.type,
      Descripcion: safeCellText(tx.description),
      Comercio: safeCellText(tx.merchant),
      Importe_Original: tx.amountOriginal,
      Moneda: tx.currency,
      Tipo_Cambio: tx.exchangeRate,
      Equivalente_MXN: tx.amountMXN,
      Categoria: safeCellText(categoryMap.get(tx.categoryId) ?? tx.categoryId),
      Cuenta_Origen: safeCellText(accountMap.get(tx.accountId) ?? tx.accountId),
      Cuenta_Destino: tx.toAccountId ? safeCellText(accountMap.get(tx.toAccountId) ?? tx.toAccountId) : '',
      Estado: tx.status,
      Notas: safeCellText(tx.notes),
    }));
  const wsYearTx = XLSX.utils.json_to_sheet(
    yearTxRows.length > 0 ? yearTxRows : [{ Fecha: '', Tipo: `Sin movimientos en ${year}` }]
  );
  autoSizeSheet(wsYearTx, yearTxRows);
  XLSX.utils.book_append_sheet(wb, wsYearTx, `Movimientos_${year}`);

  writeAndDownloadWorkbook(wb, `kux_reporte_anual_consolidado_${year}_MXN.xlsx`);
}

/**
 * Internal Account / Credit Card Statement (.xlsx) with running balance
 */
export function exportAccountStatementXLSX(
  db: FinanceDatabase,
  accountId: string,
  scope: { mode: 'all' | 'year' | 'month'; year: number; monthIndex0: number }
): void {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) return;

  const wb = XLSX.utils.book_new();
  const todayISO = getMexicoCityTodayISO();
  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));

  const currentBalMXN = computeAccountBalanceMXN(account, db.transactions);
  const periodLabel =
    scope.mode === 'all'
      ? 'Historial completo'
      : scope.mode === 'year'
        ? `Año ${scope.year}`
        : `${MONTHS_FULL_ES[scope.monthIndex0]} ${scope.year}`;

  const dateFilter = (date: string) => {
    if (scope.mode === 'all') return true;
    if (scope.mode === 'year') return date.startsWith(`${scope.year}-`);
    return date.startsWith(`${scope.year}-${String(scope.monthIndex0 + 1).padStart(2, '0')}`);
  };

  // Sheet 1: Carátula del Estado de Cuenta
  const coverRows: Array<{ Campo: string; Valor: string | number }> = [
    { Campo: 'Estado de Cuenta Interno', Valor: 'KUX' },
    { Campo: 'Fecha de emisión', Valor: todayISO },
    { Campo: 'Periodo consultado', Valor: periodLabel },
    { Campo: 'Cuenta / Tarjeta', Valor: safeCellText(account.name) },
    {
      Campo: 'Tipo',
      Valor:
        account.type === 'credit'
          ? 'Tarjeta de Crédito'
          : account.type === 'debit'
            ? 'Cuenta de Débito'
            : account.type === 'loan'
              ? 'Crédito Revolvente / Préstamo'
              : 'Cuenta de Inversión',
    },
    {
      Campo: 'Banco / Institución',
      Valor: safeCellText(
        account.type === 'investment' || account.type === 'loan'
          ? account.institution
          : account.bank
      ),
    },
    { Campo: 'Moneda original', Valor: account.currency },
    { Campo: 'Estado', Valor: account.status },
  ];

  if (account.type === 'credit') {
    const cs = computeCreditCardSummary(account, db.transactions, db.installmentPlans);
    coverRows.push(
      { Campo: 'Límite de crédito (MXN)', Valor: cs.creditLimitMXN },
      { Campo: 'Saldo utilizado actual (MXN)', Valor: cs.usedBalanceMXN },
      { Campo: 'Crédito disponible (MXN)', Valor: cs.availableCreditMXN },
      { Campo: 'Utilización (%)', Valor: cs.utilizationPct },
      { Campo: 'Deuda revolvente (MXN)', Valor: cs.revolvingDebtMXN },
      { Campo: 'Deuda MSI pendiente (MXN)', Valor: cs.msiDebtMXN },
      { Campo: 'Pago para No Generar Intereses (MXN)', Valor: cs.noInterestPaymentMXN },
      { Campo: 'Pago mínimo estimado (MXN)', Valor: cs.minimumPaymentMXN },
      { Campo: 'Día de corte / Día límite de pago', Valor: `Corte día ${account.cutoffDay} · Pago día ${account.paymentDueDay}` },
      { Campo: 'Tasa anual ordinaria / CAT', Valor: `${account.ordinaryAnnualRate}% / CAT ${account.cat}%` }
    );
  } else if (account.type === 'loan') {
    coverRows.push(
      { Campo: 'Límite / Monto autorizado (MXN)', Valor: round2(account.creditLimit * account.initialExchangeRate) },
      { Campo: 'Deuda actual (MXN)', Valor: currentBalMXN },
      { Campo: 'Tasa ordinaria anual (%)', Valor: `${account.ordinaryAnnualRate}%` },
      { Campo: 'Frecuencia / Día de pago', Valor: `${account.paymentFrequency} · Día ${account.paymentDueDay}` }
    );
  } else if (account.type === 'debit') {
    coverRows.push(
      { Campo: 'Saldo inicial (MXN)', Valor: round2(account.initialBalance * account.initialExchangeRate) },
      { Campo: 'Saldo actual disponible (MXN)', Valor: currentBalMXN },
      { Campo: 'Fecha de apertura', Valor: account.openingDate }
    );
  } else {
    const brk = computeInvestmentBreakdown(account, db.transactions, todayISO);
    coverRows.push(
      { Campo: 'Instrumento', Valor: safeCellText(account.instrument) },
      { Campo: 'Capital invertido neto (MXN)', Valor: brk.principalMXN },
      { Campo: 'Rendimientos obtenidos reales (MXN)', Valor: brk.realizedReturnsMXN },
      { Campo: 'Rendimientos estimados / Plusvalía (MXN)', Valor: brk.estimatedAccruedReturnsMXN },
      { Campo: 'Valor total estimado (MXN)', Valor: brk.totalValueMXN },
      { Campo: 'Tasa anual / Retención (%)', Valor: `${account.annualRate}% / ${brk.taxWithholdingPct}%` },
      { Campo: 'Vencimiento / Reinversión', Valor: `${account.maturityDate ?? 'Sin vencimiento'} · Reinvertir: ${account.reinvest ? 'Sí' : 'No'}` }
    );
  }

  const wsCover = XLSX.utils.json_to_sheet(coverRows);
  autoSizeSheet(wsCover, coverRows);
  XLSX.utils.book_append_sheet(wb, wsCover, 'Caratula');

  // Sheet 2: Movimientos cronológicos con saldo acumulado real
  const relatedTxs = db.transactions
    .filter((t) => t.accountId === account.id || t.toAccountId === account.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let runningBalance =
    account.type === 'credit' || account.type === 'loan'
      ? round2(account.initialDebt * account.initialExchangeRate)
      : account.type === 'debit'
        ? round2(account.initialBalance * account.initialExchangeRate)
        : round2(account.initialCapital * account.initialExchangeRate + account.realizedReturnsMXN);

  const ledgerRows: Array<Record<string, string | number>> = [];

  for (const tx of relatedTxs) {
    let delta = 0;
    if (tx.status === 'confirmed') {
      if (account.type === 'credit' || account.type === 'loan') {
        if (tx.accountId === account.id) {
          if (tx.type === 'expense') delta += tx.amountMXN;
          else if (tx.type === 'cash_withdrawal') {
            delta += tx.cashWithdrawalFee?.totalCardChargeMXN ?? tx.amountMXN;
          } else if (tx.type === 'income') delta -= tx.amountMXN;
          else if (tx.type === 'adjustment') {
            delta += tx.adjustmentDirection === 'decrease' ? -tx.amountMXN : tx.amountMXN;
          }
        }
        if (tx.toAccountId === account.id && (tx.type === 'card_payment' || tx.type === 'transfer')) {
          delta -= tx.amountMXN;
        }
      } else {
        // Debit or Investment
        if (tx.accountId === account.id) {
          if (tx.type === 'income') delta += tx.amountMXN;
          else if (
            tx.type === 'expense' ||
            tx.type === 'card_payment' ||
            tx.type === 'withdrawal' ||
            tx.type === 'cash_withdrawal'
          ) {
            delta -= tx.amountMXN;
          } else if (tx.type === 'transfer' || tx.type === 'investment') {
            delta -= tx.amountMXN;
          } else if (tx.type === 'adjustment') {
            delta += tx.adjustmentDirection === 'decrease' ? -tx.amountMXN : tx.amountMXN;
          }
        }
        if (
          tx.toAccountId === account.id &&
          (tx.type === 'transfer' ||
            tx.type === 'investment' ||
            tx.type === 'withdrawal' ||
            tx.type === 'cash_withdrawal')
        ) {
          delta += tx.amountMXN;
        }
      }
      runningBalance = round2(
        Math.max(account.type === 'credit' || account.type === 'loan' ? 0 : -Infinity, runningBalance + delta)
      );
    }

    if (dateFilter(tx.date)) {
      ledgerRows.push({
        Fecha: tx.date,
        Tipo: tx.type,
        Descripcion: safeCellText(tx.description),
        Comercio: safeCellText(tx.merchant),
        Categoria: safeCellText(categoryMap.get(tx.categoryId) ?? tx.categoryId),
        Contraparte:
          tx.accountId === account.id
            ? tx.toAccountId
              ? safeCellText(accountMap.get(tx.toAccountId) ?? '')
              : ''
            : safeCellText(accountMap.get(tx.accountId) ?? ''),
        Importe_Original: tx.amountOriginal,
        Moneda: tx.currency,
        Impacto_MXN: round2(delta),
        Saldo_Acumulado_MXN: runningBalance,
        Estado: tx.status,
        Notas: safeCellText(tx.notes),
      });
    }
  }

  const wsLedger = XLSX.utils.json_to_sheet(
    ledgerRows.length > 0
      ? ledgerRows
      : [{ Fecha: '', Tipo: 'Sin movimientos en el periodo seleccionado', Impacto_MXN: 0, Saldo_Acumulado_MXN: runningBalance }]
  );
  autoSizeSheet(wsLedger, ledgerRows);
  XLSX.utils.book_append_sheet(wb, wsLedger, 'Movimientos_Cuenta');

  // Sheet 3 (Credit Cards only): MSI plans on this card
  if (account.type === 'credit') {
    const cardPlans = db.installmentPlans
      .filter((p) => p.accountId === account.id)
      .map((p) => {
        const st = getInstallmentPlanStats(p);
        return {
          Descripcion: safeCellText(p.description),
          Modalidad: p.kind === 'msi' ? 'MSI' : 'Diferido con interés',
          Original_MXN: p.originalAmountMXN,
          Mensualidad_MXN: p.monthlyPaymentMXN,
          Plazo: p.totalMonths,
          Pagadas: st.paidCount,
          Pendientes: st.pendingCount,
          Saldo_Pendiente_MXN: st.remainingBalanceMXN,
          Proximo_Cobro: st.nextEntry?.dueDate ?? 'Liquidado',
        };
      });
    const wsCardMsi = XLSX.utils.json_to_sheet(
      cardPlans.length > 0 ? cardPlans : [{ Descripcion: 'Sin planes MSI en esta tarjeta' }]
    );
    autoSizeSheet(wsCardMsi, cardPlans);
    XLSX.utils.book_append_sheet(wb, wsCardMsi, 'Planes_MSI_Tarjeta');
  }

  const slug = account.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 32);

  writeAndDownloadWorkbook(wb, `kux_estado_cuenta_${slug}_${todayISO}.xlsx`);
}

export function createCategoryFromImportName(name: string, type: 'income' | 'expense') {
  return {
    id: generateId('cat'),
    name: name.trim(),
    type,
    isEssential: false,
    color: type === 'income' ? '#10B981' : '#6366F1',
  };
}
