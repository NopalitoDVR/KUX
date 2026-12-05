import React from 'react';
import { Calculator, ShieldCheck } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { AssistantChatPanel } from '../components/AssistantChatPanel';
import { ASSISTANT_TOOL_LABELS, AssistantToolName } from '../engine/assistantTools';
import { formatMXN, formatPct } from '../utils/format';

const DETERMINISTIC_TOOLS_LIST: Array<{ name: AssistantToolName; desc: string }> = [
  {
    name: 'getMonthlyExpenses',
    desc: 'Gastos confirmados por mes, esenciales vs no esenciales y variación mensual',
  },
  {
    name: 'getDebtSummary',
    desc: 'Deuda revolvente, MSI, utilización %, tasa anual, CAT y PNGI por tarjeta',
  },
  {
    name: 'getCardPayoffPriority',
    desc: 'Prioridad Avalancha / Bola de Nieve, intereses estimados y urgencia de pago',
  },
  {
    name: 'getNextMonthCommitments',
    desc: 'Automatizaciones activas, cuotas MSI exigibles y pagos programados',
  },
  {
    name: 'getNetWorth',
    desc: 'Patrimonio neto, liquidez en débito e inversiones (obtenido vs estimado)',
  },
  {
    name: 'evaluatePurchaseCapacity',
    desc: 'Veredicto de solvencia basado en ingresos estables, gastos y fondo de emergencia',
  },
  {
    name: 'getUpcomingStressMonths',
    desc: 'Detección de meses críticos o con presión de liquidez en los próximos 12 meses',
  },
];

export const AssistantPage: React.FC = () => {
  const { db, metrics } = useFinance();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* Main Conversational Interface */}
      <div className="lg:col-span-2">
        <AssistantChatPanel />
      </div>

      {/* Right Column: Live Verified Metrics + Deterministic Tools Catalog */}
      <div className="space-y-4">
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Cifras base del motor ({metrics.periodLabel})
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">MXN</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">Patrimonio neto</span>
              <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                {formatMXN(metrics.netWorthMXN)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">Débito disponible</span>
              <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMXN(metrics.availableDebitMXN)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">Deuda total (Rev + MSI)</span>
              <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatMXN(metrics.totalDebtMXN)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">Total invertido</span>
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {formatMXN(metrics.totalInvestedMXN)}
              </span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <span className="text-zinc-500">Capacidad de ahorro</span>
              <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatPct(metrics.savingsCapacityPct)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">Endeudamiento</span>
              <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatPct(metrics.debtRatioPct)}
              </span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
              <span>Registros activos</span>
              <span className="font-mono tabular-nums">
                {db.accounts.length} ctas · {db.transactions.length} movs ·{' '}
                {db.automations.filter((a) => a.active).length} auto
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-emerald-500 shrink-0" />
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Funciones deterministas conectadas
            </h3>
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Gemini nunca inventa números: cada pregunta dispara funciones exactas del motor
            financiero en modo solo lectura.
          </p>
          <div className="space-y-2">
            {DETERMINISTIC_TOOLS_LIST.map((tool) => (
              <div
                key={tool.name}
                className="rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#09090B] px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    {tool.name}
                  </span>
                  <span className="text-[10px] text-zinc-500 truncate">
                    {ASSISTANT_TOOL_LABELS[tool.name]}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500 leading-snug">{tool.desc}</p>
              </div>
            ))}
          </div>
          <div className="flex items-start gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              Todas las consultas se procesan en el servidor y el asistente no puede crear ni
              modificar movimientos sin tu confirmación manual.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
