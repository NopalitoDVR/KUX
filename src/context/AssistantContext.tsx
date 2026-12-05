import React, { createContext, useCallback, useContext, useState } from 'react';
import { useFinance } from './FinanceContext';
import {
  ASSISTANT_TOOL_LABELS,
  AssistantToolName,
  buildLightweightAssistantMetadata,
  executeAssistantTool,
  ToolExecutionRecord,
} from '../engine/assistantTools';

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolsUsed?: ToolExecutionRecord[];
}

interface AssistantContextValue {
  messages: AssistantChatMessage[];
  loading: boolean;
  activeToolLabel: string | null;
  error: string | null;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  sendMessage: (text: string) => Promise<void>;
  clearMessages: () => void;
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

const MAX_TOOL_ROUNDS = 5;

export const AssistantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { db, metrics } = useFinance();
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || loading) return;

      const userMsg: AssistantChatMessage = {
        id: `msg_${Date.now()}_u`,
        role: 'user',
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      const historyPayload = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setError(null);
      setLoading(true);
      setActiveToolLabel('Consultando a Gemini...');

      const metadata = buildLightweightAssistantMetadata(db, metrics);
      const executedTools: ToolExecutionRecord[] = [];

      try {
        let round = 0;
        let body: Record<string, unknown> = {
          message: trimmed,
          history: historyPayload,
          metadata,
        };

        while (round < MAX_TOOL_ROUNDS) {
          round += 1;
          const resp = await fetch('/api/gemini/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });

          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data?.error || 'Error al consultar el Asistente Financiero Gemini.');
          }

          if (data.status === 'tool_calls' && Array.isArray(data.functionCalls)) {
            const functionResponseParts: Array<{
              functionResponse: {
                id?: string;
                name: string;
                response: { result: Record<string, unknown> };
              };
            }> = [];

            for (const fc of data.functionCalls) {
              const toolName = String(fc.name ?? '');
              const label =
                ASSISTANT_TOOL_LABELS[toolName as AssistantToolName] ?? toolName;
              setActiveToolLabel(`Calculando: ${label}...`);

              const toolArgs =
                typeof fc.args === 'object' && fc.args !== null
                  ? (fc.args as Record<string, unknown>)
                  : {};
              const result = executeAssistantTool(toolName, toolArgs, db, metrics);

              executedTools.push({
                id: fc.id || `${toolName}_${executedTools.length + 1}`,
                name: toolName as AssistantToolName,
                label,
                args: toolArgs,
                result,
              });

              functionResponseParts.push({
                functionResponse: {
                  id: fc.id,
                  name: toolName,
                  response: { result },
                },
              });
            }

            setActiveToolLabel('Redactando diagnóstico con cifras exactas...');
            body = {
              metadata,
              continuationContents: [
                ...(Array.isArray(data.updatedContents) ? data.updatedContents : []),
                {
                  role: 'user',
                  parts: functionResponseParts,
                },
              ],
            };
            continue;
          }

          // Final answer
          const replyText =
            typeof data.reply === 'string' && data.reply.trim()
              ? data.reply.trim()
              : 'No se pudo generar una respuesta en este momento.';

          setMessages((prev) => [
            ...prev,
            {
              id: `msg_${Date.now()}_a`,
              role: 'assistant',
              content: replyText,
              timestamp: new Date().toISOString(),
              toolsUsed: executedTools.length > 0 ? executedTools : undefined,
            },
          ]);
          return;
        }

        throw new Error(
          'El asistente excedió el límite de consultas internas del motor financiero. Intenta hacer una pregunta más específica.'
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo conectar con el Asistente Financiero Gemini.'
        );
      } finally {
        setLoading(false);
        setActiveToolLabel(null);
      }
    },
    [db, loading, messages, metrics]
  );

  return (
    <AssistantContext.Provider
      value={{
        messages,
        loading,
        activeToolLabel,
        error,
        drawerOpen,
        setDrawerOpen,
        sendMessage,
        clearMessages,
      }}
    >
      {children}
    </AssistantContext.Provider>
  );
};

export function useAssistant(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error('useAssistant must be used inside AssistantProvider');
  return ctx;
}
