import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  LayoutGrid,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  computeAnnualCalendarSummaries,
  computeMonthlyCalendarDetail,
} from '../engine/calendar';
import { computeMonthlyStackedInstallments } from '../engine/installments';
import { getDayOfWeekISO, formatISOParts } from '../engine/businessDays';
import { formatDateES, formatMXN, MONTHS_FULL_ES } from '../utils/format';

const WEEKDAYS_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export const CalendarPage: React.FC = () => {
  const {
    db,
    setSelectedMonth,
    setSelectedYear,
    setPeriodMode,
    confirmOccurrence,
    skipOccurrence,
  } = useFinance();

  const year = db.settings.selectedYear;
  const selectedMonth0 = db.settings.selectedMonth;
  const isDark = db.settings.theme === 'dark';

  // Sync initial view with global periodMode, allowing fluid toggle between Annual (12 months) and Monthly (day-by-day)
  const [viewMode, setViewMode] = useState<'annual' | 'monthly'>(
    db.settings.periodMode === 'annual' ? 'annual' : 'monthly'
  );
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [showEmptyDays, setShowEmptyDays] = useState(false);

  // Sync if user toggles global periodMode in header
  React.useEffect(() => {
    setViewMode(db.settings.periodMode === 'annual' ? 'annual' : 'monthly');
    setSelectedDay(null);
  }, [db.settings.periodMode, selectedMonth0, year]);

  const annualMonths = useMemo(() => computeAnnualCalendarSummaries(db, year), [db, year]);

  const annualTotals = useMemo(() => {
    return annualMonths.reduce(
      (acc, m) => ({
        ingresos: acc.ingresos + m.ingresosMXN,
        gastos: acc.gastos + m.gastosMXN,
        pagosTarjetas: acc.pagosTarjetas + m.pagosTarjetasMXN,
        msi: acc.msi + m.mensualidadesMsiMXN,
        anualidades: acc.anualidades + m.anualidadesMXN,
        inversiones: acc.inversiones + m.inversionesMXN,
        compromisos: acc.compromisos + m.compromisosProgramadosMXN,
      }),
      {
        ingresos: 0,
        gastos: 0,
        pagosTarjetas: 0,
        msi: 0,
        anualidades: 0,
        inversiones: 0,
        compromisos: 0,
      }
    );
  }, [annualMonths]);

  const monthlyDetail = useMemo(
    () => computeMonthlyCalendarDetail(db, year, selectedMonth0),
    [db, year, selectedMonth0]
  );

  const selectedMonthKey = `${year}-${String(selectedMonth0 + 1).padStart(2, '0')}`;
  const monthlyStackedPlans = useMemo(() => {
    const buckets = computeMonthlyStackedInstallments(db.installmentPlans, db.accounts, {
      fromMonthKey: selectedMonthKey,
    });
    return buckets.find((b) => b.monthKey === selectedMonthKey) ?? null;
  }, [db.installmentPlans, db.accounts, selectedMonthKey]);

  const activeMonthSummary = annualMonths[selectedMonth0] ?? annualMonths[0];

  // Leading empty grid cells so Monday = column 0
  const leadingBlankCells = useMemo(() => {
    const firstISO = formatISOParts(year, selectedMonth0 + 1, 1);
    const dow = getDayOfWeekISO(firstISO); // 0=Sun, 1=Mon..6=Sat
    return (dow + 6) % 7;
  }, [year, selectedMonth0]);

  const handleOpenMonth = (mIdx: number) => {
    setSelectedMonth(mIdx);
    setPeriodMode('monthly');
    setViewMode('monthly');
    setSelectedDay(null);
  };

  const handleStepMonth = (delta: number) => {
    let nextM = selectedMonth0 + delta;
    let nextY = year;
    if (nextM < 0) {
      nextM = 11;
      nextY = year - 1;
    } else if (nextM > 11) {
      nextM = 0;
      nextY = year + 1;
    }
    setSelectedYear(nextY);
    setSelectedMonth(nextM);
    setSelectedDay(null);
  };

  const dailyChartData = useMemo(
    () =>
      monthlyDetail.days.map((d) => ({
        dia: `${d.day}`,
        saldoProyectado: d.projectedClosingBalanceMXN,
        entradas: d.inflowsMXN,
        salidas: d.outflowsMXN,
      })),
    [monthlyDetail.days]
  );

  const visibleDaysList = useMemo(() => {
    if (selectedDay !== null) {
      return monthlyDetail.days.filter((d) => d.day === selectedDay);
    }
    if (showEmptyDays) return monthlyDetail.days;
    return monthlyDetail.days.filter((d) => d.events.length > 0);
  }, [monthlyDetail.days, selectedDay, showEmptyDays]);

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {viewMode === 'annual'
              ? `Calendario financiero anual — ${year}`
              : `Detalle diario — ${MONTHS_FULL_ES[selectedMonth0]} ${year}`}
          </h2>
          <p className="text-xs text-zinc-500">
            {viewMode === 'annual'
              ? 'Haz clic en cualquier mes para inspeccionar cortes, vencimientos, ocurrencias programadas y flujo diario'
              : 'Cortes de tarjetas, fechas límite de pago, mensualidades MSI, automatizaciones y saldo líquido proyectado día por día'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-[#121215] p-1 border border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setViewMode('monthly');
                setPeriodMode('monthly');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                viewMode === 'monthly'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" /> Mensual (Día a día)
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('annual');
                setPeriodMode('annual');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                viewMode === 'annual'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Anual (Ene–Dic)
            </button>
          </div>
        </div>
      </div>

      {/* ANNUAL VIEW: JANUARY TO DECEMBER */}
      {viewMode === 'annual' && (
        <>
          {/* Annual Totals 6-Metric Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Ingresos {year}</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(annualTotals.ingresos, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Gastos {year}</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(annualTotals.gastos, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Pagos tarjetas</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                {formatMXN(annualTotals.pagosTarjetas, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Mensualidades MSI</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatMXN(annualTotals.msi, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Inversiones</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                {formatMXN(annualTotals.inversiones, true)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-3.5">
              <div className="text-[11px] text-zinc-500">Compromisos prog.</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {formatMXN(annualTotals.compromisos, true)}
              </div>
            </div>
          </div>

          {/* 12-Month Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {annualMonths.map((m) => {
              const isSelectedMonth = m.monthIndex === selectedMonth0;
              return (
                <button
                  key={m.name}
                  type="button"
                  onClick={() => handleOpenMonth(m.monthIndex)}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    isSelectedMonth
                      ? 'border-emerald-500 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06]'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:border-zinc-400 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {m.name}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                      {m.eventsCount} ev.
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="font-sans text-zinc-500">Ingresos</span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {formatMXN(m.ingresosMXN, true)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-zinc-500">Gastos</span>
                      <span className="text-zinc-900 dark:text-zinc-100">
                        {formatMXN(m.gastosMXN, true)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-zinc-500">Pagos tarjetas</span>
                      <span className="text-sky-600 dark:text-sky-400">
                        {formatMXN(m.pagosTarjetasMXN, true)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-zinc-500">Mensualidades MSI</span>
                      <span className="text-indigo-600 dark:text-indigo-400">
                        {formatMXN(m.mensualidadesMsiMXN, true)}
                      </span>
                    </div>
                    {m.anualidadesMXN > 0 && (
                      <div className="flex justify-between">
                        <span className="font-sans text-zinc-500">Anualidades TDC</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          {formatMXN(m.anualidadesMXN, true)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="font-sans text-zinc-500">Inversiones</span>
                      <span className="text-teal-600 dark:text-teal-400">
                        {formatMXN(m.inversionesMXN, true)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800/70">
                      <span className="font-sans text-zinc-500">Compromisos prog.</span>
                      <span className="text-amber-600 dark:text-amber-400">
                        {formatMXN(m.compromisosProgramadosMXN, true)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* MONTHLY VIEW: DAY-BY-DAY DETAIL + DAILY PROJECTED CASHFLOW */}
      {viewMode === 'monthly' && (
        <div className="space-y-6">
          {/* Month Stepper & 6-Metric Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="Mes anterior"
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[140px] text-center text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {MONTHS_FULL_ES[selectedMonth0]} {year}
              </span>
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="Mes siguiente"
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
              <span>
                Ingresos:{' '}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                  {formatMXN(activeMonthSummary.ingresosMXN, true)}
                </strong>
              </span>
              <span>
                Gastos:{' '}
                <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                  {formatMXN(activeMonthSummary.gastosMXN, true)}
                </strong>
              </span>
              <span>
                Pagos TDC:{' '}
                <strong className="font-mono text-sky-600 dark:text-sky-400">
                  {formatMXN(activeMonthSummary.pagosTarjetasMXN, true)}
                </strong>
              </span>
              <span>
                MSI:{' '}
                <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                  {formatMXN(activeMonthSummary.mensualidadesMsiMXN, true)}
                </strong>
              </span>
              {activeMonthSummary.anualidadesMXN > 0 && (
                <span>
                  Anualidad TDC:{' '}
                  <strong className="font-mono text-rose-600 dark:text-rose-400">
                    {formatMXN(activeMonthSummary.anualidadesMXN, true)}
                  </strong>
                </span>
              )}
              <span>
                Inversiones:{' '}
                <strong className="font-mono text-teal-600 dark:text-teal-400">
                  {formatMXN(activeMonthSummary.inversionesMXN, true)}
                </strong>
              </span>
              <span>
                Programado:{' '}
                <strong className="font-mono text-amber-600 dark:text-amber-400">
                  {formatMXN(activeMonthSummary.compromisosProgramadosMXN, true)}
                </strong>
              </span>
            </div>
          </div>

          {/* Interactive Calendar Grid (Mon-Sun) */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] overflow-hidden">
            <div className="grid grid-cols-7 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0D0D10]">
              {WEEKDAYS_ES.map((wd) => (
                <div
                  key={wd}
                  className="px-2 py-2 text-center text-[11px] font-medium text-zinc-500"
                >
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {Array.from({ length: leadingBlankCells }).map((_, i) => (
                <div key={`blank_${i}`} className="min-h-[82px] bg-zinc-50/40 dark:bg-[#09090B]/40" />
              ))}

              {monthlyDetail.days.map((d) => {
                const isSelected = selectedDay === d.day;
                const hasCutoff = d.events.some((e) => e.kind === 'cutoff');
                const hasDue = d.events.some((e) => e.kind === 'payment_due');
                const hasAuto = d.events.some((e) => e.kind === 'automation');
                const hasMsi = d.events.some((e) => e.kind === 'msi');
                const hasAnnualFee = d.events.some((e) => e.kind === 'annual_fee');

                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => setSelectedDay(isSelected ? null : d.day)}
                    className={`min-h-[82px] p-2 text-left transition-colors flex flex-col justify-between ${
                      isSelected
                        ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                        {d.day}
                      </span>
                      {d.events.length > 0 && (
                        <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                          {d.events.length}
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5 text-[10px] leading-tight">
                      {hasCutoff && (
                        <div className="truncate text-sky-600 dark:text-sky-400">Corte TDC</div>
                      )}
                      {hasDue && (
                        <div className="truncate text-red-600 dark:text-red-400">Límite pago</div>
                      )}
                      {hasAnnualFee && (
                        <div className="truncate text-rose-600 dark:text-rose-400">Anualidad TDC</div>
                      )}
                      {hasAuto && (
                        <div className="truncate text-amber-600 dark:text-amber-400">Programado</div>
                      )}
                      {hasMsi && (
                        <div className="truncate text-indigo-600 dark:text-indigo-400">Cuota MSI</div>
                      )}
                    </div>

                    <div className="pt-1 font-mono text-[10px] tabular-nums text-zinc-500 truncate">
                      {formatMXN(d.projectedClosingBalanceMXN, true)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stacked Overlapping Plans for Selected Month */}
          {monthlyStackedPlans && monthlyStackedPlans.items.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Empalme de planes y promociones — {monthlyStackedPlans.monthFullLabel}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {monthlyStackedPlans.plansCount}{' '}
                    {monthlyStackedPlans.plansCount === 1
                      ? 'plan activo en este mes'
                      : 'planes/promociones que coinciden este mes'}
                    {monthlyStackedPlans.byCard.length > 1
                      ? ` · ${monthlyStackedPlans.byCard
                          .map((c) => `${c.cardName}: ${formatMXN(c.totalMXN, true)}`)
                          .join(' · ')}`
                      : ''}
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-zinc-500">Total acumulado del mes</div>
                  <div className="font-mono text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                    {formatMXN(monthlyStackedPlans.totalAmountMXN)}
                  </div>
                </div>
              </div>
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70 border-t border-zinc-200 dark:border-zinc-800 pt-2">
                {monthlyStackedPlans.items.map((item) => (
                  <div
                    key={`${item.planId}_${item.installmentNumber}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {item.description}
                      </span>
                      <span className="text-zinc-500">
                        {' '}
                        · {item.cardName} · Cuota {item.installmentNumber}/{item.totalMonths} ·{' '}
                        {item.kind === 'one_time_deferred'
                          ? item.payUntilLabel || 'Pagar hasta…'
                          : item.kind === 'msi'
                            ? 'MSI'
                            : item.kind === 'deferred_fee'
                              ? 'Comisión + IVA'
                              : 'Con intereses'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className="text-[11px] text-zinc-500">
                        {formatDateES(item.dueDate)}
                      </span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMXN(item.amountMXN)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Daily Projected Cashflow Chart */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Flujo líquido proyectado día por día ({MONTHS_FULL_ES[selectedMonth0]} {year})
                </h3>
                <p className="text-xs text-zinc-500">
                  Saldo inicial del mes:{' '}
                  <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatMXN(monthlyDetail.openingLiquidBalanceMXN)}
                  </span>{' '}
                  · Incluye movimientos confirmados y compromisos programados
                </p>
              </div>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyChartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dailyCashGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? '#27272A' : '#E4E4E7'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="dia"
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
                    labelFormatter={(label) => `Día ${label} de ${MONTHS_FULL_ES[selectedMonth0]}`}
                    contentStyle={{
                      backgroundColor: isDark ? '#121215' : '#FFFFFF',
                      borderColor: isDark ? '#27272A' : '#E4E4E7',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="saldoProyectado"
                    name="Saldo proyectado"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#dailyCashGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Day-by-Day Chronological Detail Table */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedDay !== null
                    ? `Eventos del día ${selectedDay} de ${MONTHS_FULL_ES[selectedMonth0]}`
                    : `Desglose diario — ${MONTHS_FULL_ES[selectedMonth0]} ${year}`}
                </h3>
                {selectedDay !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Ver todo el mes
                  </button>
                )}
              </div>

              {selectedDay === null && (
                <label className="flex items-center gap-2 text-xs text-zinc-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showEmptyDays}
                    onChange={(e) => setShowEmptyDays(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-600"
                  />
                  Incluir días sin eventos
                </label>
              )}
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {visibleDaysList.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  No hay eventos registrados en {selectedDay ? `el día ${selectedDay}` : 'este mes'}.
                </div>
              ) : (
                visibleDaysList.map((dayObj) => (
                  <div key={dayObj.date} className="px-5 py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatDateES(dayObj.date)}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                        {dayObj.netDeltaMXN !== 0 && (
                          <span
                            className={
                              dayObj.netDeltaMXN > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-700 dark:text-zinc-300'
                            }
                          >
                            Flujo del día: {dayObj.netDeltaMXN > 0 ? '+' : ''}
                            {formatMXN(dayObj.netDeltaMXN)}
                          </span>
                        )}
                        <span className="text-zinc-500">
                          Saldo cierre proyectado:{' '}
                          <strong className="text-zinc-900 dark:text-zinc-100">
                            {formatMXN(dayObj.projectedClosingBalanceMXN)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {dayObj.events.length === 0 ? (
                      <div className="text-xs text-zinc-500">Sin movimientos ni compromisos.</div>
                    ) : (
                      <div className="space-y-2 pl-3 border-l border-zinc-200 dark:border-zinc-800">
                        {dayObj.events.map((ev) => (
                          <div
                            key={ev.id}
                            className="flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                {ev.title}
                              </span>
                              <span className="text-zinc-500">
                                {' '}
                                · {ev.subtitle}
                                {ev.statusLabel ? ` · ${ev.statusLabel}` : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {ev.amountMXN !== undefined && (
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    ev.kind === 'income'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : ev.kind === 'annual_fee'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : ev.kind === 'automation'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-zinc-900 dark:text-zinc-100'
                                  }`}
                                >
                                  {formatMXN(ev.amountMXN)}
                                </span>
                              )}

                              {ev.occurrence && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      confirmOccurrence(
                                        ev.occurrence!.ruleId,
                                        ev.occurrence!.originalDate
                                      )
                                    }
                                    title="Confirmar ocurrencia"
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                  >
                                    <CheckCircle2 className="h-3 w-3" /> Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      skipOccurrence(
                                        ev.occurrence!.ruleId,
                                        ev.occurrence!.originalDate
                                      )
                                    }
                                    title="Omitir ocurrencia"
                                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                  >
                                    <XCircle className="h-3 w-3" /> Omitir
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
