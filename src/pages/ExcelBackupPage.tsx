import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  Database,
  Trash2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FileCheck2,
  FileText,
  CreditCard,
  TrendingUp,
  ArrowRightLeft,
} from 'lucide-react';
import { CurrencyCode } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import { buildTransactionsCSV, triggerFileDownload } from '../services/excelExport';
import {
  downloadExcelTemplate,
  ExcelImportKind,
  exportAccountStatementXLSX,
  exportAnnualConsolidatedXLSX,
  exportMonthlyReportXLSX,
  ImportAccountDraft,
  ImportTransactionDraft,
  ParsedExcelResult,
  ParsedExcelRow,
  parseExcelAccountsFile,
  parseExcelInvestmentsFile,
  parseExcelTransactionsFile,
} from '../services/excelService';
import {
  CURRENCIES,
  CURRENCY_META,
  formatMXN,
  getTodayISO,
  MONTHS_FULL_ES,
} from '../utils/format';

interface ExcelBackupPageProps {
  onRequestDemoData: () => void;
  onRequestClearData: () => void;
}

type ExcelTab = 'import' | 'export' | 'backup';

const IMPORT_KIND_META: Record<
  ExcelImportKind,
  { label: string; subtitle: string; icon: React.ReactNode; requiredCols: string }
> = {
  transactions: {
    label: 'Movimientos (Gastos / Ingresos)',
    subtitle: 'Importa gastos e ingresos vinculados a tus cuentas ya registradas',
    icon: <ArrowRightLeft className="h-4 w-4 text-emerald-500" />,
    requiredCols: 'Fecha, Tipo, Descripcion, Importe, Cuenta',
  },
  accounts: {
    label: 'Cuentas y Tarjetas',
    subtitle: 'Importa cuentas de débito y tarjetas de crédito con corte, límite y tasa',
    icon: <CreditCard className="h-4 w-4 text-sky-500" />,
    requiredCols: 'Tipo, Nombre, Banco, SaldoInicial (+ LimiteCredito/DiaCorte/DiaPago en crédito)',
  },
  investments: {
    label: 'Inversiones',
    subtitle: 'Importa instrumentos de renta fija/variable con tasa, vencimiento e impuesto',
    icon: <TrendingUp className="h-4 w-4 text-amber-500" />,
    requiredCols: 'Nombre, Institucion, Instrumento, CapitalInicial, TasaAnualPct',
  },
};

export const ExcelBackupPage: React.FC<ExcelBackupPageProps> = ({
  onRequestDemoData,
  onRequestClearData,
}) => {
  const {
    db,
    availableYears,
    exportBackupJSON,
    importBackupJSON,
    updateExchangeRate,
    addCategory,
    updateCategory,
    deleteCategory,
    importExcelTransactions,
    importExcelAccounts,
    notify,
    supabaseConfigured,
    cloudSessionUserId,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<ExcelTab>('import');

  // --- Excel Import Pipeline State ---
  const [importKind, setImportKind] = useState<ExcelImportKind>('transactions');
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [parsingExcel, setParsingExcel] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<
    ParsedExcelResult<ImportTransactionDraft | ImportAccountDraft> | null
  >(null);

  // --- Excel Export Selectors State (synced with global period bar) ---
  const [expMonth, setExpMonth] = useState<number>(db.settings.selectedMonth);
  const [expMonthYear, setExpMonthYear] = useState<number>(db.settings.selectedYear);
  const [expAnnualYear, setExpAnnualYear] = useState<number>(db.settings.selectedYear);
  const [statementAccId, setStatementAccId] = useState<string>(db.accounts[0]?.id ?? '');
  const [statementScope, setStatementScope] = useState<'all' | 'year' | 'month'>('all');

  useEffect(() => {
    setExpMonth(db.settings.selectedMonth);
    setExpMonthYear(db.settings.selectedYear);
    setExpAnnualYear(db.settings.selectedYear);
  }, [db.settings.selectedMonth, db.settings.selectedYear]);

  // Keep statement account valid if accounts list changes
  const resolvedStatementAccId = useMemo(() => {
    if (db.accounts.some((a) => a.id === statementAccId)) return statementAccId;
    return db.accounts[0]?.id ?? '';
  }, [db.accounts, statementAccId]);

  // --- JSON Backup, FX & Categories State (preserved intact) ---
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [rateDrafts, setRateDrafts] = useState<Record<CurrencyCode, string>>({
    MXN: '1',
    USD: String(db.exchangeRates.USD),
    EUR: String(db.exchangeRates.EUR),
    CAD: String(db.exchangeRates.CAD),
    GBP: String(db.exchangeRates.GBP),
  });
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState<'expense' | 'income'>('expense');
  const [newCatEssential, setNewCatEssential] = useState(false);

  // --- Handlers: Templates & Import ---
  const handleDownloadTemplate = (kind: ExcelImportKind) => {
    downloadExcelTemplate(kind, db);
    notify(`Plantilla .xlsx de ${IMPORT_KIND_META[kind].label} descargada.`);
  };

  const handleSwitchImportKind = (kind: ExcelImportKind) => {
    setImportKind(kind);
    setParsedResult(null);
    setParseError(null);
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingExcel(true);
    setParseError(null);
    setParsedResult(null);
    try {
      let result: ParsedExcelResult<ImportTransactionDraft | ImportAccountDraft>;
      if (importKind === 'transactions') {
        result = await parseExcelTransactionsFile(file, db);
      } else if (importKind === 'accounts') {
        result = await parseExcelAccountsFile(file, db);
      } else {
        result = await parseExcelInvestmentsFile(file, db);
      }
      setParsedResult(result);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo Excel seleccionado.'
      );
    } finally {
      setParsingExcel(false);
      e.target.value = '';
    }
  };

  const toggleRowSelection = (rowNumber: number) => {
    setParsedResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r) =>
          r.rowNumber === rowNumber && r.status !== 'error'
            ? { ...r, selected: !r.selected }
            : r
        ),
      };
    });
  };

  const setDuplicatesSelected = (include: boolean) => {
    setParsedResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r) =>
          r.status === 'duplicate' ? { ...r, selected: include } : r
        ),
      };
    });
  };

  const selectedRowsToImport = useMemo(
    () => (parsedResult ? parsedResult.rows.filter((r) => r.selected && r.payload) : []),
    [parsedResult]
  );

  const errorRows = useMemo(
    () => (parsedResult ? parsedResult.rows.filter((r) => r.status === 'error') : []),
    [parsedResult]
  );

  const previewColumns = useMemo(() => {
    if (!parsedResult || parsedResult.rows.length === 0) return [];
    return Object.keys(parsedResult.rows[0].previewSummary);
  }, [parsedResult]);

  const handleConfirmExcelImport = () => {
    if (!parsedResult || selectedRowsToImport.length === 0) return;

    if (parsedResult.kind === 'transactions') {
      const drafts = selectedRowsToImport
        .map((r) => r.payload as ImportTransactionDraft)
        .filter(Boolean);
      importExcelTransactions(drafts);
    } else {
      const drafts = selectedRowsToImport
        .map((r) => r.payload as ImportAccountDraft)
        .filter(Boolean);
      importExcelAccounts(drafts);
    }

    setParsedResult(null);
    setParseError(null);
  };

  // --- Handlers: Exports ---
  const handleExportMonthlyXLSX = () => {
    exportMonthlyReportXLSX(db, expMonthYear, expMonth);
    notify(`Reporte mensual ${MONTHS_FULL_ES[expMonth]} ${expMonthYear} (.xlsx) generado.`);
  };

  const handleExportAnnualXLSX = () => {
    exportAnnualConsolidatedXLSX(db, expAnnualYear);
    notify(`Reporte anual consolidado ${expAnnualYear} en MXN (.xlsx) generado.`);
  };

  const handleExportAccountStatementXLSX = () => {
    if (!resolvedStatementAccId) {
      notify('Registra al menos una cuenta o tarjeta para exportar un estado de cuenta.', 'info');
      return;
    }
    exportAccountStatementXLSX(db, resolvedStatementAccId, {
      mode: statementScope,
      year: expMonthYear,
      monthIndex0: expMonth,
    });
    const accName = db.accounts.find((a) => a.id === resolvedStatementAccId)?.name ?? 'cuenta';
    notify(`Estado de cuenta interno de "${accName}" (.xlsx) descargado.`);
  };

  const handleExportCSV = () => {
    const csv = buildTransactionsCSV(db);
    triggerFileDownload(csv, `kux_movimientos_${getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    notify('Archivo CSV UTF-8 descargado.');
  };

  // --- Handlers: JSON Backup & Categories ---
  const handleExportJSON = () => {
    const json = exportBackupJSON();
    triggerFileDownload(json, `kux_respaldo_${getTodayISO()}.json`, 'application/json');
    notify('Respaldo JSON de KUX descargado.');
  };

  const handleImportJSONFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importBackupJSON(text);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo importar el archivo JSON.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    addCategory({
      name: newCatName.trim(),
      type: newCatType,
      isEssential: newCatType === 'expense' ? newCatEssential : false,
      color: newCatType === 'income' ? '#10B981' : '#6366F1',
    });
    setNewCatName('');
    setNewCatEssential(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Centro Excel y Respaldos"
          className="inline-flex max-w-full overflow-x-auto items-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            onClick={() => setActiveTab('import')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'import'
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Upload className="h-3.5 w-3.5" /> Importación Excel (.xlsx)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            onClick={() => setActiveTab('export')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'export'
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Reportes Excel (.xlsx)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backup'}
            onClick={() => setActiveTab('backup')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'backup'
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Database className="h-3.5 w-3.5" /> Respaldo JSON y Configuración
          </button>
        </div>

        <div className="text-xs text-zinc-500 font-mono tabular-nums">
          {db.accounts.length} cuentas · {db.transactions.length} movimientos ·{' '}
          {db.installmentPlans.length} planes MSI
        </div>
      </div>

      {/* =========================================================
          TAB 1: SAFE EXCEL (.XLSX) TEMPLATES & IMPORT PIPELINE
      ========================================================== */}
      {activeTab === 'import' && (
        <div className="space-y-6">
          {/* Step 1: Download Valid .xlsx Templates */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                1. Descarga una plantilla Excel (.xlsx) válida
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Cada plantilla incluye hoja de datos con formato compatible y pestaña de
                instrucciones con columnas obligatorias y formatos aceptados.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(['transactions', 'accounts', 'investments'] as ExcelImportKind[]).map((kind) => {
                const meta = IMPORT_KIND_META[kind];
                return (
                  <div
                    key={kind}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        {meta.icon}
                        <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {meta.label}
                        </h3>
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">{meta.subtitle}</p>
                      <p className="text-[10px] font-mono text-zinc-500 pt-1">
                        Obligatorias: {meta.requiredCols}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadTemplate(kind)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#121215] px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" /> Descargar plantilla .xlsx
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 2: Upload & Validate */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  2. Sube tu archivo para validación, vista previa y detección de duplicados
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Ningún dato se guarda hasta que revises el reporte y presiones el botón de
                  confirmación final.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['transactions', 'accounts', 'investments'] as ExcelImportKind[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => handleSwitchImportKind(kind)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                      importKind === kind
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {kind === 'transactions'
                      ? 'Movimientos'
                      : kind === 'accounts'
                        ? 'Cuentas / Tarjetas'
                        : 'Inversiones'}
                  </button>
                ))}
              </div>
            </div>

            {importKind === 'transactions' && db.accounts.length === 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Aún no tienes cuentas registradas. Para importar movimientos, primero registra o
                  importa tus Cuentas / Tarjetas (la columna <strong>Cuenta</strong> debe coincidir
                  con una cuenta existente).
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#09090B] p-5">
              <div className="space-y-1">
                <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Importando: {IMPORT_KIND_META[importKind].label}
                </p>
                <p className="text-[11px] text-zinc-500">
                  Formatos soportados: .xlsx, .xls, .csv (máximo 10 MB). Se validan encabezados,
                  fechas, montos positivos y duplicados.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={parsingExcel}
                  onClick={() => excelInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {parsingExcel ? 'Analizando archivo...' : 'Seleccionar archivo Excel'}
                </button>
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={handleExcelFileSelected}
                  className="hidden"
                />
              </div>
            </div>

            {parseError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{parseError}</span>
              </div>
            )}
          </section>

          {/* Step 3 & 4: Validation Summary, Error Report, Preview Table & Final Confirmation */}
          {parsedResult && (
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    3. Vista previa y reporte de validación — {parsedResult.fileName}
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Hoja analizada: <span className="font-mono">{parsedResult.sheetName}</span> ·{' '}
                    {parsedResult.totalRows} filas leídas
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setParsedResult(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  Descartar vista previa
                </button>
              </div>

              {/* Missing Required Columns Blocker */}
              {parsedResult.missingRequiredColumns.length > 0 ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 space-y-2 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span>Faltan columnas obligatorias en el archivo</span>
                  </div>
                  <p>
                    No se encontraron las siguientes columnas requeridas:{' '}
                    <strong className="font-mono">
                      {parsedResult.missingRequiredColumns.join(', ')}
                    </strong>
                    . Descarga la plantilla oficial arriba para ver el formato exacto.
                  </p>
                </div>
              ) : (
                <>
                  {/* KPI Summary Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3">
                      <div className="text-[11px] text-zinc-500">Filas válidas</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {parsedResult.validCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3">
                      <div className="text-[11px] text-zinc-500">Posibles duplicados</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                        {parsedResult.duplicateCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3">
                      <div className="text-[11px] text-zinc-500">Filas con error</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-red-600 dark:text-red-400">
                        {parsedResult.errorCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <div className="text-[11px] text-zinc-500">Seleccionadas para guardar</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {selectedRowsToImport.length}
                      </div>
                    </div>
                  </div>

                  {/* Duplicate Control Bar */}
                  {parsedResult.duplicateCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                          Se detectaron <strong>{parsedResult.duplicateCount}</strong> posibles
                          duplicados (misma fecha, monto y descripción/cuenta). Por seguridad están
                          desmarcados por defecto.
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDuplicatesSelected(false)}
                          className="rounded-md border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/20"
                        >
                          Omitir duplicados
                        </button>
                        <button
                          type="button"
                          onClick={() => setDuplicatesSelected(true)}
                          className="rounded-md border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/20"
                        >
                          Incluir duplicados
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Explicit Error Report */}
                  {errorRows.length > 0 && (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400">
                        <XCircle className="h-4 w-4 shrink-0" />
                        <span>
                          Reporte de errores ({errorRows.length} fila(s) bloqueadas — no se
                          importarán)
                        </span>
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5 text-xs">
                        {errorRows.map((row) => (
                          <div
                            key={row.rowNumber}
                            className="flex items-start gap-2 text-red-700 dark:text-red-300"
                          >
                            <span className="font-mono font-semibold shrink-0">
                              Fila {row.rowNumber}:
                            </span>
                            <span>{row.errors.join(' · ')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Preview Table */}
                  <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-[11px] text-zinc-500">
                        <tr>
                          <th className="px-3 py-2.5 w-10">Inc.</th>
                          <th className="px-3 py-2.5">Fila</th>
                          <th className="px-3 py-2.5">Validación</th>
                          {previewColumns.map((col) => (
                            <th key={col} className="px-3 py-2.5 whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/70">
                        {parsedResult.rows.slice(0, 150).map(
                          (row: ParsedExcelRow<ImportTransactionDraft | ImportAccountDraft>) => (
                            <tr
                              key={row.rowNumber}
                              className={
                                row.status === 'error'
                                  ? 'bg-red-500/5 text-zinc-500'
                                  : row.status === 'duplicate'
                                    ? 'bg-amber-500/5'
                                    : ''
                              }
                            >
                              <td className="px-3 py-2">
                                <input
                                  type="checkbox"
                                  disabled={row.status === 'error'}
                                  checked={row.selected}
                                  onChange={() => toggleRowSelection(row.rowNumber)}
                                  className="h-3.5 w-3.5 accent-emerald-600 cursor-pointer disabled:opacity-40"
                                />
                              </td>
                              <td className="px-3 py-2 font-mono tabular-nums text-zinc-500">
                                #{row.rowNumber}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {row.status === 'valid' && (
                                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Válido
                                  </span>
                                )}
                                {row.status === 'duplicate' && (
                                  <span
                                    title={row.duplicateReason}
                                    className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium"
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5" /> Duplicado
                                  </span>
                                )}
                                {row.status === 'error' && (
                                  <span
                                    title={row.errors.join(' | ')}
                                    className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium"
                                  >
                                    <XCircle className="h-3.5 w-3.5" /> Error
                                  </span>
                                )}
                              </td>
                              {previewColumns.map((col) => {
                                const val = row.previewSummary[col];
                                const isMoney =
                                  typeof val === 'number' &&
                                  (col.includes('MXN') ||
                                    col.includes('Saldo') ||
                                    col.includes('Límite') ||
                                    col.includes('Capital'));
                                return (
                                  <td
                                    key={col}
                                    className={`px-3 py-2 whitespace-nowrap ${
                                      isMoney ? 'font-mono tabular-nums' : ''
                                    }`}
                                  >
                                    {isMoney ? formatMXN(val) : String(val)}
                                  </td>
                                );
                              })}
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                    {parsedResult.rows.length > 150 && (
                      <div className="border-t border-zinc-200 dark:border-zinc-800 px-3 py-2 text-[11px] text-zinc-500">
                        Mostrando las primeras 150 filas de {parsedResult.rows.length}. Todas las
                        filas seleccionadas se importarán al confirmar.
                      </div>
                    )}
                  </div>

                  {/* Step 4: Explicit Final Confirmation Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    <p className="text-xs text-zinc-500">
                      Revisa la vista previa. Al confirmar se guardarán{' '}
                      <strong className="text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                        {selectedRowsToImport.length}
                      </strong>{' '}
                      registro(s) validados en tu base local.
                    </p>
                    <button
                      type="button"
                      disabled={selectedRowsToImport.length === 0}
                      onClick={handleConfirmExcelImport}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors"
                    >
                      <FileCheck2 className="h-4 w-4" />
                      Confirmar e importar {selectedRowsToImport.length} registro(s)
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      )}

      {/* =========================================================
          TAB 2: REAL .XLSX FINANCIAL EXPORTS
      ========================================================== */}
      {activeTab === 'export' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 1. Monthly Report .xlsx */}
          <section className="flex flex-col justify-between gap-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Reporte Mensual (.xlsx)
                </h2>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Libro Excel de 4 hojas: Resumen mensual en MXN, desglose por categoría (esenciales vs
                no esenciales), movimientos del mes y compromisos MSI/automatizaciones.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Mes</label>
                  <select
                    value={expMonth}
                    onChange={(e) => setExpMonth(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {MONTHS_FULL_ES.map((m, i) => (
                      <option key={m} value={i}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Año</label>
                  <select
                    value={expMonthYear}
                    onChange={(e) => setExpMonthYear(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportMonthlyXLSX}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-700 transition-colors"
            >
              <Download className="h-3.5 w-3.5" /> Descargar Reporte Mensual .xlsx
            </button>
          </section>

          {/* 2. Annual Consolidated MXN .xlsx */}
          <section className="flex flex-col justify-between gap-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-sky-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Reporte Anual Consolidado MXN (.xlsx)
                </h2>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Libro Excel de 6 hojas: Resumen anual consolidado en MXN, tabla mes a mes, cuentas y
                tarjetas, detalle de inversiones (obtenido vs estimado), planes MSI y todos los
                movimientos del año.
              </p>
              <div className="pt-1">
                <label className="block text-[11px] text-zinc-500 mb-1">Año calendario</label>
                <select
                  value={expAnnualYear}
                  onChange={(e) => setExpAnnualYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportAnnualXLSX}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-xs font-medium text-white dark:text-zinc-950 hover:opacity-90 transition-opacity"
            >
              <Download className="h-3.5 w-3.5" /> Descargar Reporte Anual MXN .xlsx
            </button>
          </section>

          {/* 3. Internal Account / Card Statement .xlsx */}
          <section className="flex flex-col justify-between gap-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Estado de Cuenta Interno (.xlsx)
                </h2>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Carátula financiera por tarjeta o cuenta, libro cronológico con saldo acumulado MXN
                y hoja de planes MSI vigentes para tarjetas de crédito.
              </p>
              <div className="space-y-2 pt-1">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Tarjeta o cuenta</label>
                  <select
                    value={resolvedStatementAccId}
                    onChange={(e) => setStatementAccId(e.target.value)}
                    disabled={db.accounts.length === 0}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 disabled:opacity-50"
                  >
                    {db.accounts.length === 0 ? (
                      <option value="">Sin cuentas registradas</option>
                    ) : (
                      db.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.type === 'credit' ? 'Crédito' : a.type === 'debit' ? 'Débito' : 'Inversión'})
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Alcance</label>
                  <select
                    value={statementScope}
                    onChange={(e) => setStatementScope(e.target.value as 'all' | 'year' | 'month')}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="all">Historial completo</option>
                    <option value="year">Solo año {expMonthYear}</option>
                    <option value="month">
                      Solo {MONTHS_FULL_ES[expMonth]} {expMonthYear}
                    </option>
                  </select>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={!resolvedStatementAccId}
                onClick={handleExportAccountStatementXLSX}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors"
              >
                <Download className="h-3.5 w-3.5" /> Descargar Estado de Cuenta .xlsx
              </button>
              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Download className="h-3 w-3" /> Exportar movimientos planos (CSV UTF-8)
              </button>
            </div>
          </section>
        </div>
      )}

      {/* =========================================================
          TAB 3: JSON BACKUP, FX RATES & CATEGORIES (PRESERVED INTACT)
      ========================================================== */}
      {activeTab === 'backup' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Respaldo completo JSON y administración de datos
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Almacenamiento persistente local (IndexedDB + localStorage) con
                exportación/importación íntegra de toda tu base de datos.{' '}
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {!supabaseConfigured
                    ? 'Modo Local (conecta Supabase para sincronizar en la nube).'
                    : cloudSessionUserId
                      ? 'Sincronización en la nube activa con Supabase.'
                      : 'Supabase configurado (inicia sesión para sincronizar).'}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleExportJSON}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-medium text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" /> Exportar respaldo JSON
              </button>
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" /> Importar respaldo JSON
              </button>
              <input
                ref={jsonInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJSONFile}
                className="hidden"
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={onRequestDemoData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
              >
                <Database className="h-3.5 w-3.5" /> Cargar datos de demostración
              </button>
              <button
                type="button"
                onClick={onRequestClearData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-500/20 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" /> Limpiar datos (volver a ceros)
              </button>
            </div>
          </section>

          {/* Exchange Rates Section */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Tipos de cambio de referencia hacia MXN
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Estos valores se sugieren al capturar nuevos movimientos multimoneda. Actualizarlos{' '}
                <strong className="text-zinc-700 dark:text-zinc-300">nunca altera</strong> el tipo
                de cambio ni el equivalente en MXN de movimientos históricos ya registrados.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {CURRENCIES.filter((c) => c !== 'MXN').map((code) => (
                <div
                  key={code}
                  className="flex items-end gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] p-3"
                >
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      1 {code} ({CURRENCY_META[code].symbol}) → MXN
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={rateDrafts[code]}
                      onChange={(e) =>
                        setRateDrafts((prev) => ({ ...prev, [code]: e.target.value }))
                      }
                      className="w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateExchangeRate(code, Number(rateDrafts[code]) || db.exchangeRates[code])
                    }
                    title="Guardar tipo de cambio"
                    className="rounded-md bg-zinc-900 dark:bg-zinc-800 p-2 text-white hover:bg-emerald-600 transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Configurable Categories Manager */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Categorías configurables (Esenciales vs No esenciales)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Personaliza tus categorías y define cuáles corresponden a gastos esenciales para el
                diagnóstico financiero
              </p>
            </div>

            <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nueva categoría (Ej. Mascotas, Gimnasio, Bonos)"
                className="flex-1 min-w-[200px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <select
                value={newCatType}
                onChange={(e) => setNewCatType(e.target.value as 'expense' | 'income')}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2 text-xs"
              >
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
              </select>
              {newCatType === 'expense' && (
                <label className="flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCatEssential}
                    onChange={(e) => setNewCatEssential(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-600"
                  />
                  Gasto esencial
                </label>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar
              </button>
            </form>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 border-t border-zinc-200 dark:border-zinc-800">
              {db.categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {cat.name}
                    </span>
                    <span className="text-zinc-500">
                      · {cat.type === 'income' ? 'Ingreso' : cat.type === 'expense' ? 'Gasto' : 'Ambos'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {cat.type === 'expense' && (
                      <button
                        type="button"
                        onClick={() => updateCategory({ ...cat, isEssential: !cat.isEssential })}
                        className={`text-xs font-medium ${
                          cat.isEssential
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                      >
                        {cat.isEssential ? 'Esencial' : 'No esencial'}
                      </button>
                    )}
                    {!cat.id.startsWith('cat-internal') && !cat.id.startsWith('cat-adjustment') && (
                      <button
                        type="button"
                        onClick={() => deleteCategory(cat.id)}
                        aria-label={`Eliminar categoría ${cat.name}`}
                        className="rounded p-1 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
