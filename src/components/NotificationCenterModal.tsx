import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Check,
  CreditCard,
  Repeat,
  Settings2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  getWebNotificationStatus,
  requestWebNotificationPermission,
  triggerWebNotification,
} from '../services/notifications';
import { formatMXN } from '../utils/format';

interface NotificationCenterModalProps {
  open: boolean;
  onClose: () => void;
}

type CenterTab = 'alerts' | 'settings';

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  open,
  onClose,
}) => {
  const {
    rawDb,
    activeProfile,
    profileMap,
    pendingTransferNotices,
    upcomingCardDueAlerts,
    automationAlerts,
    totalNotificationsCount,
    acceptTransferNotice,
    rejectTransferNotice,
    confirmOccurrence,
    setActiveRoute,
    setWebNotificationsEnabled,
    notify,
    supabaseConfigured,
    cloudSessionUserId,
    refreshCloudData,
  } = useFinance();

  const [tab, setTab] = useState<CenterTab>('alerts');
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, string>>({});
  const [webStatus, setWebStatus] = useState(() => getWebNotificationStatus());

  const myAccounts = useMemo(
    () =>
      rawDb.accounts.filter(
        (a) =>
          (a.ownerId === activeProfile.id ||
            (!a.ownerId && rawDb.profiles[0]?.id === activeProfile.id)) &&
          a.status === 'active' &&
          (a.type === 'debit' || a.type === 'credit' || a.type === 'loan')
      ),
    [rawDb.accounts, rawDb.profiles, activeProfile.id]
  );

  useEffect(() => {
    if (!open) return;
    setWebStatus(getWebNotificationStatus());
    if (supabaseConfigured && cloudSessionUserId) {
      void refreshCloudData();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, supabaseConfigured, cloudSessionUserId, refreshCloudData]);

  if (!open) return null;

  const getAccountForNotice = (noticeId: string) =>
    selectedAccounts[noticeId] || myAccounts[0]?.id || '';

  const handleToggleWebNotifications = async () => {
    const enabled = Boolean(rawDb.settings.webNotificationsEnabled);
    if (enabled) {
      setWebNotificationsEnabled(false);
      notify('Notificaciones del navegador desactivadas.', 'info');
      return;
    }
    const res = await requestWebNotificationPermission();
    setWebStatus(getWebNotificationStatus());
    if (res.ok) {
      setWebNotificationsEnabled(true);
      notify(res.message, 'success');
    } else {
      setWebNotificationsEnabled(false);
      notify(res.message, 'info');
    }
  };

  const handleTestWebNotification = () => {
    const res = triggerWebNotification(
      'KUX · Alerta de prueba',
      'Notificaciones activas para vencimientos de tarjetas, automatizaciones y avisos de tu círculo.',
      'kux-test-alert'
    );
    notify(res.message, res.ok ? 'success' : 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Centro de Notificaciones"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-[#121215]">
        {/* Fixed Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="h-5 w-5 shrink-0 kux-accent-text" />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                Centro de Notificaciones
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Sesión de {activeProfile.nombre}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar notificaciones"
            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Fixed Tabs */}
        <div className="shrink-0 flex items-center gap-1 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 px-4 py-2 sm:px-6">
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'alerts'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            Pendientes ({totalNotificationsCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'settings'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Configuración de Alertas
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {tab === 'alerts' && (
            <>
              {totalNotificationsCount === 0 && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-8 text-center">
                  <Bell className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                  <p className="mt-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Todo al día
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    No tienes solicitudes pendientes, pagos de tarjeta próximos ni automatizaciones por confirmar.
                  </p>
                </div>
              )}

              {/* 1. Solicitudes de transferencia y división de gastos */}
              {pendingTransferNotices.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Solicitudes de transferencia y división ({pendingTransferNotices.length})
                  </h4>
                  <div className="space-y-3">
                    {pendingTransferNotices.map((notice) => {
                      const sender = profileMap.get(notice.fromProfileId);
                      const isIncoming = notice.kind === 'transfer_sent';
                      const chosenAccId = getAccountForNotice(notice.id);
                      return (
                        <div
                          key={notice.id}
                          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                  isIncoming
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isIncoming ? (
                                  <ArrowDownLeft className="h-4 w-4" />
                                ) : (
                                  <ArrowUpRight className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {sender?.nombre ?? 'Contacto KUX'}
                                </p>
                                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                                  {notice.concept}
                                </p>
                                <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                                  {notice.date} ·{' '}
                                  {isIncoming
                                    ? 'Entrada a tu cuenta'
                                    : 'Salida / pago por división'}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                                isIncoming
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {isIncoming ? '+' : '-'}
                              {formatMXN(notice.amountMXN)}
                            </span>
                          </div>

                          {/* Account selector + Accept / Reject */}
                          <div className="space-y-2 border-t border-zinc-200/70 dark:border-zinc-800 pt-2.5">
                            {myAccounts.length > 0 ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <label className="text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                                    Cuenta:
                                  </label>
                                  <select
                                    value={chosenAccId}
                                    onChange={(e) =>
                                      setSelectedAccounts((prev) => ({
                                        ...prev,
                                        [notice.id]: e.target.value,
                                      }))
                                    }
                                    className="min-w-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                                  >
                                    {myAccounts.map((acc) => (
                                      <option key={acc.id} value={acc.id}>
                                        {acc.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => acceptTransferNotice(notice.id, chosenAccId)}
                                    className="inline-flex flex-1 min-h-[36px] items-center justify-center gap-1.5 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-semibold"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Aceptar y registrar en mi cuenta
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => rejectTransferNotice(notice.id)}
                                    className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                  >
                                    Rechazar
                                  </button>
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                                <span>Crea una cuenta tuya para registrar este movimiento.</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveRoute('accounts');
                                    onClose();
                                  }}
                                  className="font-semibold kux-accent-text hover:underline shrink-0"
                                >
                                  Ir a Cuentas
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 2. Fechas límite de pago de tarjetas próximas */}
              {upcomingCardDueAlerts.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Tarjetas próximas a fecha límite ({upcomingCardDueAlerts.length})
                  </h4>
                  <div className="space-y-2">
                    {upcomingCardDueAlerts.map((alert) => (
                      <div
                        key={alert.accountId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 p-3.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CreditCard className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {alert.cardName} ({alert.bank})
                            </p>
                            <p className="text-[11px] text-amber-700 dark:text-amber-300">
                              Fecha límite: {alert.dueDate} ·{' '}
                              {alert.daysUntilDue === 0
                                ? 'Vence hoy'
                                : alert.daysUntilDue === 1
                                  ? 'Vence mañana'
                                  : `En ${alert.daysUntilDue} días`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(alert.paymentDueMXN)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRoute('accounts');
                              onClose();
                            }}
                            className="rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-amber-100/50 dark:hover:bg-zinc-800"
                          >
                            Ir a pagar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 3. Automatizaciones que requieren confirmación manual */}
              {automationAlerts.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Automatizaciones por confirmar ({automationAlerts.length})
                  </h4>
                  <div className="space-y-2">
                    {automationAlerts.slice(0, 6).map((occ) => (
                      <div
                        key={occ.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Repeat className="h-4 w-4 shrink-0 kux-accent-text" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {occ.rule.name}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              Programada: {occ.effectiveDate}
                              {occ.alertBucket === 'overdue' && (
                                <span className="ml-1.5 font-semibold text-rose-600 dark:text-rose-400">
                                  · Pendiente vencida
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(occ.amountMXN)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              confirmOccurrence(occ.rule.id, occ.originalDate, occ.effectiveDate)
                            }
                            className="rounded-lg kux-btn-primary px-2.5 py-1 text-[11px] font-semibold"
                          >
                            Confirmar
                          </button>
                        </div>
                      </div>
                    ))}
                    {automationAlerts.length > 6 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRoute('automations');
                          onClose();
                        }}
                        className="text-xs font-semibold kux-accent-text hover:underline"
                      >
                        Ver todas las automatizaciones ({automationAlerts.length})
                      </button>
                    )}
                  </div>
                </section>
              )}
            </>
          )}

          {/* TAB 2: CONFIGURACIÓN DE ALERTAS (SINGLE SWITCH ONLY) */}
          {tab === 'settings' && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Notificaciones del navegador (Web Notification API)
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Recibe alertas en tu dispositivo cuando tengas fechas límite de tarjetas próximas, automatizaciones por confirmar o nuevos avisos de transferencia y división de gastos.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Activar notificaciones del navegador"
                  aria-checked={Boolean(rawDb.settings.webNotificationsEnabled)}
                  onClick={handleToggleWebNotifications}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    rawDb.settings.webNotificationsEnabled
                      ? ''
                      : 'bg-zinc-300 dark:bg-zinc-700'
                  }`}
                  style={
                    rawDb.settings.webNotificationsEnabled
                      ? { backgroundColor: 'var(--kux-accent)' }
                      : undefined
                  }
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      rawDb.settings.webNotificationsEnabled
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 dark:border-zinc-800 pt-3.5 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Permiso actual:{' '}
                  <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                    {webStatus.permission === 'granted'
                      ? 'Concedido'
                      : webStatus.permission === 'denied'
                        ? 'Bloqueado'
                        : webStatus.permission === 'default'
                          ? 'Sin solicitar'
                          : 'No compatible'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleTestWebNotification}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Probar alerta
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="shrink-0 flex justify-end border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
