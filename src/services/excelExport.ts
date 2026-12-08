import { FinanceDatabase } from '../types/finance';
import { computeAccountBalanceMXN } from '../engine/accounting';
import { getInstallmentPlanStats } from '../engine/installments';

function escapeXml(value: string | number | boolean | undefined): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeRow(cells: Array<{ value: string | number; type?: 'String' | 'Number' }>): string {
  return `<Row>${cells
    .map(
      (c) =>
        `<Cell><Data ss:Type="${c.type ?? 'String'}">${escapeXml(c.value)}</Data></Cell>`
    )
    .join('')}</Row>`;
}

export function buildExcelWorkbookXML(db: FinanceDatabase): string {
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));

  // Sheet 1: Movimientos
  const txRows = [
    makeRow([
      { value: 'Fecha' },
      { value: 'Tipo' },
      { value: 'Descripción' },
      { value: 'Importe Original' },
      { value: 'Moneda' },
      { value: 'Tipo de Cambio' },
      { value: 'Equivalente MXN' },
      { value: 'Categoría' },
      { value: 'Cuenta Origen' },
      { value: 'Cuenta Destino' },
      { value: 'Comercio' },
      { value: 'Método de Pago' },
      { value: 'Promoción' },
      { value: 'Estado' },
      { value: 'Notas' },
    ]),
    ...db.transactions.map((tx) =>
      makeRow([
        { value: tx.date },
        { value: tx.type },
        { value: tx.description },
        { value: tx.amountOriginal, type: 'Number' },
        { value: tx.currency },
        { value: tx.exchangeRate, type: 'Number' },
        { value: tx.amountMXN, type: 'Number' },
        { value: categoryMap.get(tx.categoryId) ?? tx.categoryId },
        { value: accountMap.get(tx.accountId) ?? tx.accountId },
        { value: tx.toAccountId ? (accountMap.get(tx.toAccountId) ?? tx.toAccountId) : '' },
        { value: tx.merchant },
        { value: tx.paymentMethod },
        { value: tx.promotion?.kind ?? 'one_time' },
        { value: tx.status },
        { value: tx.notes },
      ])
    ),
  ].join('');

  // Sheet 2: Cuentas
  const accRows = [
    makeRow([
      { value: 'Nombre' },
      { value: 'Tipo' },
      { value: 'Institución / Banco' },
      { value: 'Moneda' },
      { value: 'Saldo Actual (MXN)' },
      { value: 'Estado' },
    ]),
    ...db.accounts.map((acc) => {
      const bal = computeAccountBalanceMXN(acc, db.transactions);
      const inst = acc.type === 'investment' || acc.type === 'loan' ? acc.institution : acc.bank;
      return makeRow([
        { value: acc.name },
        { value: acc.type },
        { value: inst },
        { value: acc.currency },
        { value: bal, type: 'Number' },
        { value: acc.status },
      ]);
    }),
  ].join('');

  // Sheet 3: MSI y Diferidos
  const msiRows = [
    makeRow([
      { value: 'Descripción' },
      { value: 'Tarjeta' },
      { value: 'Modalidad' },
      { value: 'Importe Original (MXN)' },
      { value: 'Costo Financiero (MXN)' },
      { value: 'Mensualidad (MXN)' },
      { value: 'Plazo (Meses)' },
      { value: 'Pagadas' },
      { value: 'Pendientes' },
      { value: 'Saldo Pendiente (MXN)' },
      { value: 'Primer Cobro' },
    ]),
    ...db.installmentPlans.map((plan) => {
      const st = getInstallmentPlanStats(plan);
      return makeRow([
        { value: plan.description },
        { value: accountMap.get(plan.accountId) ?? plan.accountId },
        {
          value:
            plan.kind === 'one_time_deferred'
              ? plan.payUntilLabel || 'Pago diferido (Pagar hasta)'
              : plan.kind === 'msi'
                ? 'MSI'
                : plan.kind === 'deferred_fee'
                  ? 'Diferido con comisión + IVA'
                  : 'Diferido con intereses',
        },
        { value: plan.originalAmountMXN, type: 'Number' },
        { value: plan.totalFinancialCostMXN, type: 'Number' },
        { value: plan.monthlyPaymentMXN, type: 'Number' },
        { value: plan.totalMonths, type: 'Number' },
        { value: st.paidCount, type: 'Number' },
        { value: st.pendingCount, type: 'Number' },
        { value: st.remainingBalanceMXN, type: 'Number' },
        { value: plan.firstChargeDate },
      ]);
    }),
  ].join('');

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Movimientos"><Table>${txRows}</Table></Worksheet>
 <Worksheet ss:Name="Cuentas"><Table>${accRows}</Table></Worksheet>
 <Worksheet ss:Name="MSI_y_Diferidos"><Table>${msiRows}</Table></Worksheet>
</Workbook>`;
}

export function buildTransactionsCSV(db: FinanceDatabase): string {
  const accountMap = new Map(db.accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));

  const esc = (v: string | number | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const headers = [
    'Fecha',
    'Tipo',
    'Descripción',
    'Importe Original',
    'Moneda',
    'Tipo de Cambio',
    'Equivalente MXN',
    'Categoría',
    'Cuenta',
    'Cuenta Destino',
    'Comercio',
    'Método',
    'Estado',
    'Notas',
  ];

  const lines = [
    headers.map(esc).join(','),
    ...db.transactions.map((tx) =>
      [
        tx.date,
        tx.type,
        tx.description,
        tx.amountOriginal,
        tx.currency,
        tx.exchangeRate,
        tx.amountMXN,
        categoryMap.get(tx.categoryId) ?? tx.categoryId,
        accountMap.get(tx.accountId) ?? tx.accountId,
        tx.toAccountId ? (accountMap.get(tx.toAccountId) ?? tx.toAccountId) : '',
        tx.merchant,
        tx.paymentMethod,
        tx.status,
        tx.notes,
      ]
        .map(esc)
        .join(',')
    ),
  ];

  return '\uFEFF' + lines.join('\r\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
