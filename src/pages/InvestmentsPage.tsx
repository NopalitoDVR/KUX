import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Plus,
  ArrowDownToLine,
  ArrowUpFromLine,
  Edit3,
  Coins,
  CheckCircle2,
  Clock,
  X,
  TrendingUp,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { CompoundingFrequency, DebitAccount, InvestmentAccount } from '../types/finance';
import { useFinance } from '../context/FinanceContext';
import {
  computeInvestmentBreakdown,
  projectInvestmentPortfolioMonths,
} from '../engine/accounting';
import { getMexicoCityTodayISO } from '../engine/businessDays';
import { formatDateES, formatMXN, formatPct, round2 } from '../utils/format';
import { OwnerTag } from '../components/ProfileAvatar';

interface InvestmentsPageProps {
  onNewInvestmentAccount: () => void;
  onDepositInvestment: (accountId: string) => void;
  onWithdrawInvestment: (accountId: string) => void;
  onEditInvestmentAccount?: (account: InvestmentAccount) => void;
  onOpenMaturityModal?: (account?: InvestmentAccount) => void;
}

const COMPOUNDING_LABELS: Record<CompoundingFrequency, string> = {
  daily: 'Diaria',
  weekly: 'Semanal',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
  maturity: 'Al vencimiento',
};

export const InvestmentsPage: React.FC<InvestmentsPageProps> = ({
  onNewInvestmentAccount,
  onDepositInvestment,
  onWithdrawInvestment,
  onEditInvestmentAccount,
  onOpenMaturityModal,
}) => {
  const {
    db,
    profileMap,
    activeChartColors,
    maturedFixedInvestments,
    recordInvestmentRealizedYield,
    updateVariableInvestmentValue,
  } = useFinance();
  const isDark = db.settings.theme === 'dark';

  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36>(24);
  const [monthlyExtraContribution, setMonthlyExtraContribution] = useState<number>(3000);

  // Modal: Register Realized Yield ("Rendimiento efectivamente obtenido" / Dividendos)
  const [yieldModalAccount, setYieldModalAccount] = useState<InvestmentAccount | null>(null);
  const [yieldAmount, setYieldAmount] = useState('');
  const [yieldDate, setYieldDate] = useState(getMexicoCityTodayISO());
  const [yieldDesc, setYieldDesc] = useState('');
  const [yieldDestination, setYieldDestination] = useState<'reinvest' | string>('reinvest');

  // Modal: Quick Update Market Value for Renta Variable
  const [valModalAccount, setValModalAccount] = useState<InvestmentAccount | null>(null);
  const [valMarketMXN, setValMarketMXN] = useState('');
  const [valUnits, setValUnits] = useState('');
  const [valUnitPrice, setValUnitPrice] = useState('');
  const [valDate, setValDate] = useState(getMexicoCityTodayISO());

  const debitAccounts = useMemo(
    () => db.accounts.filter((a): a is DebitAccount => a.type === 'debit'),
    [db.accounts]
  );

  const investmentAccounts = useMemo(
    () => db.accounts.filter((a): a is InvestmentAccount => a.type === 'investment'),
    [db.accounts]
  );

  const items = useMemo(() => {
    return investmentAccounts.map((acc) => ({
      account: acc,
      breakdown: computeInvestmentBreakdown(acc, db.transactions),
    }));
  }, [investmentAccounts, db.transactions]);

  const totals = useMemo(() => {
    let principal = 0;
    let realizedReturns = 0;
    let estimatedReturns = 0;
    let total = 0;
    let monthlyNetProjected = 0;
    let annualNetProjected = 0;
    let annualTaxEst = 0;
    let weightedRateSum = 0;
    let weightedNetRateSum = 0;

    for (const { account, breakdown } of items) {
      principal += breakdown.principalMXN;
      realizedReturns += breakdown.realizedReturnsMXN;
      estimatedReturns += breakdown.estimatedAccruedReturnsMXN;
      total += breakdown.totalValueMXN;
      monthlyNetProjected += breakdown.monthlyNetProjectedYieldMXN;
      annualNetProjected += breakdown.annualProjectedYieldMXN;
      annualTaxEst += breakdown.annualEstimatedTaxMXN;
      weightedRateSum += breakdown.totalValueMXN * account.annualRate;
      weightedNetRateSum += breakdown.totalValueMXN * breakdown.effectiveNetAnnualRatePct;
    }

    const weightedRate = total > 0 ? round2(weightedRateSum / total) : 0;
    const weightedNetRate = total > 0 ? round2(weightedNetRateSum / total) : 0;

    return {
      principal: round2(principal),
      realizedReturns: round2(realizedReturns),
      estimatedReturns: round2(estimatedReturns),
      combinedReturns: round2(realizedReturns + estimatedReturns),
      total: round2(total),
      monthlyNetProjected: round2(monthlyNetProjected),
      annualNetProjected: round2(annualNetProjected),
      annualTaxEst: round2(annualTaxEst),
      weightedRate,
      weightedNetRate,
    };
  }, [items]);

  const comparisonData = useMemo(
    () =>
      items.map(({ account, breakdown }) => ({
        name: account.name,
        capital: breakdown.principalMXN,
        obtenidoReal: breakdown.realizedReturnsMXN,
        estimadoDevengado: breakdown.estimatedAccruedReturnsMXN,
        valorEst12m: round2(breakdown.totalValueMXN + breakdown.annualProjectedYieldMXN),
      })),
    [items]
  );

  const futureProjection = useMemo(
    () =>
      projectInvestmentPortfolioMonths(
        investmentAccounts,
        db.transactions,
        projectionMonths,
        monthlyExtraContribution
      ),
    [investmentAccounts, db.transactions, projectionMonths, monthlyExtraContribution]
  );

  const finalProjectionPoint = futureProjection[futureProjection.length - 1];

  const openRealizedYieldModal = (acc: InvestmentAccount) => {
    setYieldModalAccount(acc);
    setYieldAmount('');
    setYieldDate(getMexicoCityTodayISO());
    setYieldDesc(
      (acc.yieldType ?? 'fixed') === 'variable'
        ? `Dividendo recibido — ${acc.name}`
        : `Rendimiento cobrado — ${acc.name}`
    );
    setYieldDestination('reinvest');
  };

  const openUpdateValueModal = (acc: InvestmentAccount) => {
    const bd = computeInvestmentBreakdown(acc, db.transactions);
    setValModalAccount(acc);
    setValMarketMXN(String(bd.marketValueMXN ?? bd.totalValueMXN));
    setValUnits(acc.units ? String(acc.units) : '');
    setValUnitPrice(acc.unitPrice ? String(acc.unitPrice) : '');
    setValDate(getMexicoCityTodayISO());
  };

  const handleSubmitUpdateValue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valModalAccount) return;
    const marketVal = round2(Number(valMarketMXN) || 0);
    if (marketVal < 0) return;
    updateVariableInvestmentValue({
      accountId: valModalAccount.id,
      currentMarketValueMXN: marketVal,
      units: Number(valUnits) > 0 ? Number(valUnits) : undefined,
      unitPrice: Number(valUnitPrice) > 0 ? Number(valUnitPrice) : undefined,
      valuationDate: valDate,
    });
    setValModalAccount(null);
  };

  const handleSubmitRealizedYield = (e: React.FormEvent) => {
    e.preventDefault();
    if (!yieldModalAccount) return;
    const amt = Number(yieldAmount) || 0;
    if (amt <= 0) return;
    recordInvestmentRealizedYield({
      investmentAccountId: yieldModalAccount.id,
      amountMXN: amt,
      date: yieldDate,
      description: yieldDesc.trim() || `Rendimiento obtenido — ${yieldModalAccount.name}`,
      depositToDebitAccountId: yieldDestination === 'reinvest' ? undefined : yieldDestination,
    });
    setYieldModalAccount(null);
  };

  return (
    <div className="space-y-6">
      {/* Actionable Alert Banner for Matured Fixed-Rate Investments */}
      {maturedFixedInvestments.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {maturedFixedInvestments.length === 1
                  ? `Inversión vencida: ${maturedFixedInvestments[0].name}`
                  : `${maturedFixedInvestments.length} inversiones de tasa fija han vencido`}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-0.5">
                Decide si deseas reinvertir capital + rendimiento a un nuevo plazo o retirar el saldo a una cuenta de débito.
              </p>
            </div>
          </div>
          {onOpenMaturityModal && (
            <button
              type="button"
              onClick={() => onOpenMaturityModal(maturedFixedInvestments[0])}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Resolver vencimiento
            </button>
          )}
        </div>
      )}
      {/* KPIs explicitly distinguishing Realized vs Estimated Returns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Valor total del portafolio</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-sky-600 dark:text-sky-400">
            {formatMXN(totals.total)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Capital: {formatMXN(totals.principal, true)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>Rendimientos obtenidos</span>
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            +{formatMXN(totals.realizedReturns)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Efectivamente cobrados / confirmados
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            <Clock className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
            <span>Rendimientos estimados</span>
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
            +{formatMXN(totals.estimatedReturns)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Devengados por tasa (no cobrados aún)
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Rendimiento mensual est.</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            +{formatMXN(totals.monthlyNetProjected)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Neto después de retenciones
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-4">
          <div className="text-xs text-zinc-500">Rendimiento anual neto est.</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            +{formatMXN(totals.annualNetProjected)}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
            Tasa neta {formatPct(totals.weightedNetRate, 2)} · ISR est.{' '}
            {formatMXN(totals.annualTaxEst, true)}
          </div>
        </div>
      </div>

      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Instrumentos de inversión ({items.length})
          </h2>
          <p className="text-xs text-zinc-500">
            Separación explícita entre rendimientos efectivamente obtenidos y rendimientos estimados
            por fórmula (netos de retenciones configuradas)
          </p>
        </div>
        <button
          type="button"
          onClick={onNewInvestmentAccount}
          className="inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> Nuevo instrumento
        </button>
      </div>

      {items.length === 0 ? (
        <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-10 text-center">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Sin instrumentos de inversión registrados
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Registra CETES, pagarés, SOFIPOs, ETFs o fondos con tasa anual, capitalización, plazo,
            vencimiento y retenciones para proyectar tu portafolio.
          </p>
        </div>
      ) : (
        <>
          {/* Detailed Instrument Cards */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {items.map(({ account, breakdown }) => {
              const isVariable = (account.yieldType ?? 'fixed') === 'variable';
              const isMaturedFixed =
                !isVariable &&
                account.status === 'active' &&
                breakdown.daysToMaturity !== null &&
                breakdown.daysToMaturity <= 0;
              const capitalGain = breakdown.capitalGainMXN ?? 0;
              const capitalGainPct = breakdown.capitalGainPct ?? 0;

              return (
                <div
                  key={account.id}
                  className={`kux-card rounded-xl border bg-white dark:bg-[#121215] p-5 space-y-4 ${
                    isMaturedFixed
                      ? 'border-amber-500/60'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                          {account.name}
                        </span>
                        <OwnerTag profile={profileMap.get(account.ownerId ?? '')} compact />
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {account.institution} · {account.instrument} ·{' '}
                        {isVariable ? (
                          <span className="font-medium text-sky-600 dark:text-sky-400">
                            Renta Variable
                          </span>
                        ) : (
                          <>
                            Tasa Fija · Bruta{' '}
                            <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                              {formatPct(account.annualRate, 2)}
                            </span>{' '}
                            → Neta est.{' '}
                            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatPct(breakdown.effectiveNetAnnualRatePct, 2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isVariable ? (
                        <button
                          type="button"
                          onClick={() => openUpdateValueModal(account)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-600/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
                        >
                          <TrendingUp className="h-3.5 w-3.5" /> Actualizar valor
                        </button>
                      ) : isMaturedFixed && onOpenMaturityModal ? (
                        <button
                          type="button"
                          onClick={() => onOpenMaturityModal(account)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Reinvertir / Retirar
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openRealizedYieldModal(account)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                      >
                        <Coins className="h-3.5 w-3.5" />{' '}
                        {isVariable ? 'Dividendo' : 'Registrar cobro'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDepositInvestment(account.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <ArrowDownToLine className="h-3.5 w-3.5" /> Aportar
                      </button>
                      <button
                        type="button"
                        onClick={() => onWithdrawInvestment(account.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <ArrowUpFromLine className="h-3.5 w-3.5" /> Retirar
                      </button>
                      {onEditInvestmentAccount && (
                        <button
                          type="button"
                          onClick={() => onEditInvestmentAccount(account)}
                          aria-label="Editar instrumento"
                          className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isVariable ? (
                    <>
                      {/* Variable Income Metrics Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                        <div>
                          <div className="text-zinc-500">Capital invertido</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(breakdown.principalMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Valor de mercado</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                            {formatMXN(breakdown.marketValueMXN ?? breakdown.totalValueMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Plusvalía / Minusvalía</div>
                          <div
                            className={`mt-0.5 font-mono font-semibold tabular-nums ${
                              capitalGain >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {capitalGain >= 0 ? '+' : ''}
                            {formatMXN(capitalGain)} ({capitalGain >= 0 ? '+' : ''}
                            {formatPct(capitalGainPct, 2)})
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Dividendos cobrados</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{formatMXN(breakdown.realizedReturnsMXN)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 px-3 py-2 text-[11px] text-zinc-500">
                        <span className="font-mono tabular-nums">
                          {account.units && account.units > 0
                            ? `${account.units.toLocaleString('es-MX')} títulos${
                                account.unitPrice
                                  ? ` × ${formatMXN(account.unitPrice)} c/u`
                                  : ''
                              }`
                            : 'Valuación directa por monto de mercado'}
                        </span>
                        <span className="font-mono tabular-nums">
                          Última actualización:{' '}
                          {formatDateES(account.lastValuationDate || account.openingDate)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Fixed Rate: Capital + Realized vs Estimated Separation */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                        <div>
                          <div className="text-zinc-500">Capital aportado</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(breakdown.principalMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Obtenido (real)</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{formatMXN(breakdown.realizedReturnsMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Estimado (devengado)</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                            +{formatMXN(breakdown.estimatedAccruedReturnsMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Valor total actual</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                            {formatMXN(breakdown.totalValueMXN)}
                          </div>
                        </div>
                      </div>

                      {/* Yield Projections & Fiscal Parameters */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090B]/60 p-3 text-xs">
                        <div>
                          <div className="text-zinc-500">Mensual neto est.</div>
                          <div className="mt-0.5 font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                            +{formatMXN(breakdown.monthlyNetProjectedYieldMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Anual neto est.</div>
                          <div className="mt-0.5 font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{formatMXN(breakdown.annualProjectedYieldMXN)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Impuesto / Retención</div>
                          <div className="mt-0.5 font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                            {breakdown.taxWithholdingPct > 0
                              ? `${breakdown.taxWithholdingPct}% (${breakdown.taxBase === 'capital' ? 's/capital' : 's/rend.'})`
                              : 'Exento (0%)'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">ISR anual est.</div>
                          <div className="mt-0.5 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                            {breakdown.annualEstimatedTaxMXN > 0
                              ? `−${formatMXN(breakdown.annualEstimatedTaxMXN)}`
                              : '$0.00'}
                          </div>
                        </div>
                      </div>

                      {/* Metadata Footer */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 pt-1">
                        <span>
                          Capitalización: {COMPOUNDING_LABELS[account.compoundingFrequency]} ·{' '}
                          {account.reinvest
                            ? 'Reinversión automática'
                            : 'Sin reinversión (libera al vencer)'}
                        </span>
                        <span
                          className={`font-mono tabular-nums ${
                            isMaturedFixed ? 'font-semibold text-amber-600 dark:text-amber-400' : ''
                          }`}
                        >
                          Apertura {formatDateES(account.openingDate)}
                          {breakdown.termDays ? ` · Plazo ${breakdown.termDays}d` : ''}
                          {account.maturityDate
                            ? ` · Vence ${formatDateES(account.maturityDate)}${
                                breakdown.daysToMaturity !== null
                                  ? breakdown.daysToMaturity > 0
                                    ? ` (en ${breakdown.daysToMaturity}d)`
                                    : ' (vencido)'
                                  : ''
                              }`
                            : ' · Plazo abierto'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Charts Row: Comparison Between Instruments + Future Projection */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Chart 1: Comparison between instruments */}
            <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Comparativo entre instrumentos
                </h3>
                <p className="text-xs text-zinc-500">
                  Capital aportado, rendimientos obtenidos vs estimados y valor neto +12m
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDark ? '#27272A' : '#E4E4E7'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#71717A', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#71717A', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatMXN(v, true)}
                      width={68}
                    />
                    <Tooltip
                      formatter={(val) => formatMXN(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: isDark ? '#121215' : '#FFFFFF',
                        borderColor: isDark ? '#27272A' : '#E4E4E7',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="capital" name="Capital" fill="#0EA5E9" radius={[3, 3, 0, 0]} maxBarSize={24} />
                    <Bar
                      dataKey="obtenidoReal"
                      name="Obtenido real"
                      fill="#10B981"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="estimadoDevengado"
                      name="Estimado devengado"
                      fill="#818CF8"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="valorEst12m"
                      name="Valor neto +12m"
                      fill="#F59E0B"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 2: Future Portfolio Projection (Compounding vs Simple after Tax) */}
            <div className="kux-card min-w-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Proyección futura del portafolio ({projectionMonths} meses)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Interés compuesto neto con reinversión vs sin reinversión · Aportación mensual{' '}
                    <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                      {formatMXN(monthlyExtraContribution)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#09090B] p-0.5 border border-zinc-200 dark:border-zinc-800">
                  {([12, 24, 36] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setProjectionMonths(m)}
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium ${
                        projectionMonths === m
                          ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                          : 'text-zinc-500'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <span className="text-zinc-500 whitespace-nowrap">Aportación mensual:</span>
                  <input
                    type="range"
                    min={0}
                    max={30000}
                    step={500}
                    value={monthlyExtraContribution}
                    onChange={(e) => setMonthlyExtraContribution(Number(e.target.value))}
                    className="w-full"
                    style={{ accentColor: 'var(--kux-accent)' }}
                  />
                </div>
                {finalProjectionPoint && (
                  <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                    Est. M{projectionMonths}:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {formatMXN(finalProjectionPoint.valorConReinversion)}
                    </strong>{' '}
                    <span className="text-zinc-500">
                      (ISR est. {formatMXN(finalProjectionPoint.impuestosEstimadosAcum, true)})
                    </span>
                  </div>
                )}
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={futureProjection}
                    margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="invReinvGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={activeChartColors.chartPrimary} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={activeChartColors.chartPrimary} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDark ? '#27272A' : '#E4E4E7'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      tick={{ fill: '#71717A', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#71717A', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatMXN(v, true)}
                      width={68}
                    />
                    <Tooltip
                      formatter={(val) => formatMXN(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: isDark ? '#121215' : '#FFFFFF',
                        borderColor: isDark ? '#27272A' : '#E4E4E7',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      dataKey="valorConReinversion"
                      name="Con reinversión (neto)"
                      stroke={activeChartColors.chartPrimary}
                      strokeWidth={2}
                      fill="url(#invReinvGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="valorSinReinversion"
                      name="Sin reinversión (neto)"
                      stroke="#6366F1"
                      strokeWidth={1.6}
                      strokeDasharray="4 4"
                      fill="none"
                    />
                    <Area
                      type="monotone"
                      dataKey="capitalBase"
                      name="Capital aportado"
                      stroke="#0EA5E9"
                      strokeWidth={1.5}
                      fill="none"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal: Record Realized Yield */}
      {yieldModalAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Registrar rendimiento efectivamente obtenido
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 truncate">
                  {yieldModalAccount.name} ({yieldModalAccount.institution})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setYieldModalAccount(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRealizedYield} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Importe neto cobrado (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={yieldAmount}
                    onChange={(e) => setYieldAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fecha de abono
                  </label>
                  <input
                    type="date"
                    required
                    value={yieldDate}
                    onChange={(e) => setYieldDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Destino del rendimiento cobrado
                </label>
                <select
                  value={yieldDestination}
                  onChange={(e) => setYieldDestination(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                >
                  <option value="reinvest">
                    Reinversión / acreditado dentro de {yieldModalAccount.name}
                  </option>
                  {debitAccounts.map((d) => (
                    <option key={d.id} value={d.id}>
                      Depositado a liquidez: {d.name} ({d.bank})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Concepto / referencia
                </label>
                <input
                  type="text"
                  value={yieldDesc}
                  onChange={(e) => setYieldDesc(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 text-sm"
                />
              </div>

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setYieldModalAccount(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Confirmar rendimiento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Quick Update Market Value (Renta Variable) */}
      {valModalAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  Actualizar valor de mercado
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 truncate">
                  {valModalAccount.name} ({valModalAccount.institution})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setValModalAccount(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitUpdateValue} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Títulos / unidades (opc.)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={valUnits}
                    onChange={(e) => {
                      const nextU = e.target.value;
                      setValUnits(nextU);
                      const u = Number(nextU);
                      const p = Number(valUnitPrice);
                      if (u > 0 && p > 0) setValMarketMXN(String(round2(u * p)));
                    }}
                    placeholder="Ej. 12"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Precio actual / unidad (opc.)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={valUnitPrice}
                    onChange={(e) => {
                      const nextP = e.target.value;
                      setValUnitPrice(nextP);
                      const u = Number(valUnits);
                      const p = Number(nextP);
                      if (u > 0 && p > 0) setValMarketMXN(String(round2(u * p)));
                    }}
                    placeholder="Ej. 9866.67"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Valor de mercado total (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valMarketMXN}
                    onChange={(e) => setValMarketMXN(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fecha de valuación
                  </label>
                  <input
                    type="date"
                    required
                    value={valDate}
                    onChange={(e) => setValDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setValModalAccount(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg kux-btn-primary px-4 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Guardar valuación
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
