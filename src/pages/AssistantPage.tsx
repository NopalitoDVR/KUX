import React from 'react';
import { Calculator, ShieldCheck } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useAssistant } from '../context/AssistantContext';
import { AssistantChatPanel } from '../components/AssistantChatPanel';
import { ASSISTANT_TOOL_LABELS, AssistantToolName } from '../engine/assistantTools';
import { formatMXN, formatPct } from '../utils/format';

const DETERMINISTIC_TOOLS_LIST: Array<{
  name: AssistantToolName;
  desc: string;
  samplePrompt: string;
}> = [
  {
    name: 'getMonthlyExpenses',
    desc: 'Gastos confirmados por mes, desglose por categoría (incluyendo Mascotas) y variación mensual',
    samplePrompt: '¿Cuánto gasté este mes y cuál es el desglose por categoría?',
  },
  {
    name: 'getDebtSummary',
    desc: 'Deuda revolvente, MSI, promociones vigentes, anualidades con IVA y PNGI por tarjeta',
    samplePrompt: '¿Cuál es el resumen actual de mis deudas, tarjetas y promociones?',
  },
  {
    name: 'getCardPayoffPriority',
    desc: 'Prioridad Avalancha / Bola de Nieve, intereses estimados y urgencia por fecha límite',
    samplePrompt: '¿Qué tarjeta me conviene pagar primero con el método Avalancha?',
  },
  {
    name: 'getNextMonthCommitments',
    desc: 'Automatizaciones activas, cuotas MSI, promociones "Pagar hasta…" y anualidades del mes',
    samplePrompt: '¿Qué pagos y compromisos tengo el próximo mes?',
  },
  {
    name: 'getNetWorth',
    desc: 'Patrimonio neto, liquidez en débito, bienes/activos e inversiones (obtenido vs estimado)',
    samplePrompt: '¿Cuál es mi patrimonio neto, liquidez e inversiones?',
  },
  {
    name: 'evaluatePurchaseCapacity',
    desc: 'Veredicto de solvencia basado en ingresos estables, gastos, utilización y fondo de emergencia',
    samplePrompt: '¿Puedo comprar algo de $20,000 a 12 meses sin intereses?',
  },
  {
    name: 'getUpcomingStressMonths',
    desc: 'Detección de meses críticos o con presión de liquidez en los próximos 12 meses',
    samplePrompt: '¿Qué meses serán financieramente más complejos en los próximos 12 meses?',
  },
];

export const AssistantPage: React.FC = () => {
  const { db, metrics } = useFinance();
  const { sendMessage, loading } = useAssistant();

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
            Haz clic en cualquier análisis para consultarlo al instante. Todo corre 100% gratis y
            de forma local sobre tus datos reales, sin requerir API Key.
          </p>
          <div className="space-y-2">
            {DETERMINISTIC_TOOLS_LIST.map((tool) => (
              <button
                key={tool.name}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(tool.samplePrompt)}
                className="w-full text-left rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#09090B] px-3 py-2.5 hover:border-emerald-500 transition-colors disabled:opacity-50"
              >
                <h4 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 leading-snug">
                  {ASSISTANT_TOOL_LABELS[tool.name]}
                </h4>
                <p className="mt-0.5 text-[11px] text-zinc-500 leading-snug">{tool.desc}</p>
              </button>
            ))}
          </div>
          <div className="flex items-start gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              Todas las consultas se calculan localmente en tu dispositivo en modo solo lectura: tus
              datos no salen a servidores externos ni se modifican sin tu confirmación.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
