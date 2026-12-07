import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ onAction }) => {
  const { canInstallNatively, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstallNatively && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canInstallNatively) {
      await promptInstall();
      onAction?.();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="flex w-full items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">Instalar app KUX</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kux-ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#0D0D10]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
                  <Smartphone className="h-4 w-4" />
                </div>
                <h3
                  id="kux-ios-install-title"
                  className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Instalar KUX en iPhone / iPad
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Cerrar instrucciones"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 text-xs text-zinc-600 dark:text-zinc-300">
              <p className="leading-relaxed">
                Agrega KUX a tu pantalla de inicio en Safari para abrirla en pantalla completa como app nativa:
              </p>
              <ol className="space-y-2.5">
                <li className="flex items-start gap-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    1
                  </span>
                  <span className="leading-relaxed">
                    Toca el botón <strong className="text-zinc-900 dark:text-zinc-100">Compartir</strong>{' '}
                    <Share className="inline h-3.5 w-3.5 text-emerald-500 align-text-bottom" /> en la barra inferior de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    2
                  </span>
                  <span className="leading-relaxed">
                    Desliza hacia abajo y selecciona{' '}
                    <strong className="text-zinc-900 dark:text-zinc-100">Agregar a inicio</strong>{' '}
                    <PlusSquare className="inline h-3.5 w-3.5 text-emerald-500 align-text-bottom" />.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    3
                  </span>
                  <span className="leading-relaxed">
                    Pulsa <strong className="text-zinc-900 dark:text-zinc-100">Agregar</strong> en la esquina superior derecha.
                  </span>
                </li>
              </ol>
            </div>

            <div className="shrink-0 border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
