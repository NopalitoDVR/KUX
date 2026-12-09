import React, { createContext, useCallback, useContext, useState } from 'react';
import { useFinance } from './FinanceContext';
import { ToolExecutionRecord } from '../engine/assistantTools';
import { runLocalFinancialAssistant } from '../engine/localAssistant';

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

      setMessages((prev) => [...prev, userMsg]);
      setError(null);
      setLoading(true);
      setActiveToolLabel('Calculando cifras exactas con el motor local...');

      try {
        // Yield briefly so the UI renders the user message cleanly before computing synchronously
        await new Promise((resolve) => setTimeout(resolve, 60));

        const { reply, toolsUsed } = runLocalFinancialAssistant(trimmed, db, metrics);

        setMessages((prev) => [
          ...prev,
          {
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content: reply,
            timestamp: new Date().toISOString(),
            toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
          },
        ]);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo procesar tu consulta financiera en este momento.'
        );
      } finally {
        setLoading(false);
        setActiveToolLabel(null);
      }
    },
    [db, loading, metrics]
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
