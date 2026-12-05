/**
 * Browser Web Notification API wrapper with graceful iframe/permission fallbacks.
 */

export interface WebNotificationStatus {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  inIframe: boolean;
}

export function getWebNotificationStatus(): WebNotificationStatus {
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      supported: false,
      permission: 'unsupported',
      inIframe,
    };
  }

  return {
    supported: true,
    permission: window.Notification.permission,
    inIframe,
  };
}

export async function requestWebNotificationPermission(): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  const status = getWebNotificationStatus();
  if (!status.supported) {
    return {
      ok: false,
      permission: 'unsupported',
      message: 'Tu navegador no soporta la API de Notificaciones Web.',
    };
  }

  if (status.permission === 'granted') {
    return {
      ok: true,
      permission: 'granted',
      message: 'Notificaciones del navegador activadas correctamente.',
    };
  }

  if (status.permission === 'denied') {
    return {
      ok: false,
      permission: 'denied',
      message:
        'El permiso de notificaciones está bloqueado en tu navegador. Habilítalo en la configuración del sitio.',
    };
  }

  try {
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      return {
        ok: true,
        permission: 'granted',
        message: 'Permiso concedido. Ahora recibirás alertas del navegador.',
      };
    }
    return {
      ok: false,
      permission: result,
      message:
        result === 'denied'
          ? 'Permiso rechazado. Puedes activarlo después desde la barra de dirección del navegador.'
          : 'No se otorgó permiso de notificaciones del navegador.',
    };
  } catch {
    return {
      ok: false,
      permission: status.permission,
      message:
        'El navegador restringió la solicitud en vista embebida. Ábrelo en pestaña completa para activar notificaciones nativas.',
    };
  }
}

export function triggerWebNotification(
  title: string,
  body: string,
  tag = 'kux-alert'
): { ok: boolean; message: string } {
  const status = getWebNotificationStatus();
  if (!status.supported) {
    return {
      ok: false,
      message: 'Tu navegador no soporta Notificaciones Web; se mostró alerta interna.',
    };
  }
  if (status.permission !== 'granted') {
    return {
      ok: false,
      message: 'Activa el permiso del navegador para recibir notificaciones externas.',
    };
  }
  try {
    new window.Notification(title, {
      body,
      tag,
    });
    return {
      ok: true,
      message: 'Alerta enviada a las notificaciones del navegador.',
    };
  } catch {
    return {
      ok: false,
      message: 'No se pudo disparar la notificación del sistema en este entorno.',
    };
  }
}
