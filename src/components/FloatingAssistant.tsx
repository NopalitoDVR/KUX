import React from 'react';
import { Sparkles } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useAssistant } from '../context/AssistantContext';
import { AssistantChatPanel } from './AssistantChatPanel';

export const FloatingAssistant: React.FC = () => {
  const { activeRoute, setActiveRoute } = useFinance();
  const { drawerOpen, setDrawerOpen } = useAssistant();

  // Hide floating widget when the user is already inside the dedicated Assistant view
  if (activeRoute === 'assistant') {
    return null;
  }

  return (
    <>
      {/* Floating Quick-Access Button */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir Asistente Financiero Gemini"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-zinc-900 dark:bg-[#121215] px-4 py-3 text-xs font-medium text-white shadow-xl hover:border-emerald-500 hover:bg-zinc-800 dark:hover:bg-zinc-900 transition-colors"
        >
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <span>Asistente Gemini</span>
        </button>
      )}

      {/* Compact Floating Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-label="Asistente Financiero Gemini"
          className="fixed bottom-4 right-4 z-50 flex h-[min(600px,82vh)] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-2xl"
        >
          <AssistantChatPanel
            compact
            onExpandFullPage={() => {
              setDrawerOpen(false);
              setActiveRoute('assistant');
            }}
            onCloseDrawer={() => setDrawerOpen(false)}
          />
        </div>
      )}
    </>
  );
};
