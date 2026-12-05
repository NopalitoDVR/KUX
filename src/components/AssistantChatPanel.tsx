import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  AlertCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Trash2,
  Calculator,
  Maximize2,
  X,
} from 'lucide-react';
import { AssistantChatMessage, useAssistant } from '../context/AssistantContext';
import { ToolExecutionRecord } from '../engine/assistantTools';

export const QUICK_FINANCIAL_QUESTIONS = [
  '¿Cuánto gasté este mes?',
  '¿Qué tarjeta debo pagar primero?',
  '¿Cuánto pagaré el siguiente mes?',
  '¿Puedo comprar algo de $20,000 a 12 meses?',
  '¿Qué meses serán financieramente complicados?',
  '¿Cuál es mi patrimonio neto, liquidez e inversiones?',
];

/**
 * Safe lightweight inline text formatter (supports **bold** strictly as React nodes, zero HTML injection).
 */
function renderInlineSafe(text: string): React.ReactNode[] {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-900 dark:text-zinc-100">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{seg}</React.Fragment>;
  });
}

function SafeMessageBody({ content, isUser }: { content: string; isUser: boolean }) {
  if (isUser) {
    return <div className="whitespace-pre-wrap">{content}</div>;
  }

  const lines = content.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
              <span>{renderInlineSafe(trimmed.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }

        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <p key={i} className="font-semibold text-zinc-900 dark:text-zinc-100 pt-1">
              {renderInlineSafe(trimmed.replace(/^#{1,3}\s+/, ''))}
            </p>
          );
        }

        return <p key={i}>{renderInlineSafe(trimmed)}</p>;
      })}
    </div>
  );
}

function ToolAuditAccordion({ tools }: { tools: ToolExecutionRecord[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-2.5 pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
      >
        <Calculator className="h-3 w-3 shrink-0" />
        <span>
          Calculado con motor determinista ({tools.map((t) => t.name).join(', ')})
        </span>
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {tools.map((tool) => (
            <div
              key={tool.id}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] p-2.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {tool.name}()
                </span>
                <span className="text-zinc-500">{tool.label}</span>
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[10px] leading-relaxed text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap break-all">
                {JSON.stringify(tool.result, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface AssistantChatPanelProps {
  compact?: boolean;
  onExpandFullPage?: () => void;
  onCloseDrawer?: () => void;
}

export const AssistantChatPanel: React.FC<AssistantChatPanelProps> = ({
  compact = false,
  onExpandFullPage,
  onCloseDrawer,
}) => {
  const { messages, loading, activeToolLabel, error, sendMessage, clearMessages } = useAssistant();
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    void sendMessage(text);
  };

  return (
    <div
      className={`flex flex-col bg-white dark:bg-[#121215] ${
        compact
          ? 'h-full'
          : 'rounded-xl border border-zinc-200 dark:border-zinc-800 min-h-[600px] max-h-[78vh]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Asistente Financiero Gemini
            </h2>
            <p className="text-[11px] text-zinc-500 truncate">
              Function Calling determinista · Cifras exactas en MXN
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearMessages}
              title="Limpiar conversación"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          {compact && onExpandFullPage && (
            <button
              type="button"
              onClick={onExpandFullPage}
              title="Abrir vista completa"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {compact && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Cerrar asistente"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Safety Bar */}
      <div className="flex items-center gap-2 px-4 sm:px-5 py-2 border-b border-zinc-200/70 dark:border-zinc-800/70 bg-zinc-50 dark:bg-[#09090B] text-[11px] text-zinc-500 shrink-0">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
        <span className="truncate">
          Solo lectura · Nunca inventa cifras ni ejecuta movimientos sin tu confirmación.
        </span>
      </div>

      {/* Messages Viewport */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-2">
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              Consulta tus finanzas reales con precisión contable. Gemini consulta directamente las
              funciones del motor financiero antes de responder:
            </p>
            <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {QUICK_FINANCIAL_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3 py-2.5 text-left text-xs text-zinc-700 dark:text-zinc-300 hover:border-emerald-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg: AssistantChatMessage) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-4 py-3 text-xs sm:text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] text-zinc-800 dark:text-zinc-200'
                }`}
              >
                <SafeMessageBody content={msg.content} isUser={msg.role === 'user'} />
                {msg.role === 'assistant' && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                  <ToolAuditAccordion tools={msg.toolsUsed} />
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3.5 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <Calculator className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>{activeToolLabel || 'Calculando cifras exactas con el motor financiero...'}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-zinc-200 dark:border-zinc-800 p-3 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ej. ¿Puedo comprar algo de $20,000 a 12 meses?"
          className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-3.5 py-2 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap transition-colors"
        >
          <Send className="h-3.5 w-3.5" />
          <span className={compact ? 'hidden sm:inline' : ''}>Enviar</span>
        </button>
      </form>
    </div>
  );
};
