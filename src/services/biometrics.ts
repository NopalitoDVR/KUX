import { FamilyProfile } from '../types/finance';

export interface BiometricEnvironment {
  supported: boolean;
  isIframe: boolean;
  isSecureContext: boolean;
  platformAuthenticatorAvailable: boolean;
  canUseWebAuthn: boolean;
  notice?: string;
}

function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function randomChallenge(length = 32): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

export async function checkBiometricEnvironment(): Promise<BiometricEnvironment> {
  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials);

  let isIframe = false;
  try {
    isIframe = typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    isIframe = true;
  }

  const isSecureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;

  let platformAuthenticatorAvailable = false;
  if (supported && typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
    try {
      platformAuthenticatorAvailable =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      platformAuthenticatorAvailable = false;
    }
  }

  if (isIframe) {
    return {
      supported,
      isIframe: true,
      isSecureContext,
      platformAuthenticatorAvailable,
      canUseWebAuthn: false,
      notice:
        'La vista previa embebida (iframe) restringe el acceso biométrico. Tu huella / Face ID funcionará automáticamente al abrir KUX publicada en HTTPS; mientras tanto usa tu PIN de 4 dígitos.',
    };
  }

  if (!isSecureContext) {
    return {
      supported,
      isIframe: false,
      isSecureContext: false,
      platformAuthenticatorAvailable,
      canUseWebAuthn: false,
      notice:
        'La biometría requiere conexión segura HTTPS. Usa tu PIN de 4 dígitos para desbloquear.',
    };
  }

  if (!supported || !platformAuthenticatorAvailable) {
    return {
      supported,
      isIframe: false,
      isSecureContext,
      platformAuthenticatorAvailable: false,
      canUseWebAuthn: false,
      notice:
        'Este dispositivo o navegador no expone un sensor biométrico (Huella / Face ID). El acceso con PIN de 4 dígitos está habilitado.',
    };
  }

  return {
    supported: true,
    isIframe: false,
    isSecureContext: true,
    platformAuthenticatorAvailable: true,
    canUseWebAuthn: true,
  };
}

export interface BiometricResult {
  ok: boolean;
  credentialId?: string;
  fallbackToPin?: boolean;
  message: string;
}

export async function registerBiometricForProfile(
  profile: FamilyProfile
): Promise<BiometricResult> {
  const env = await checkBiometricEnvironment();
  if (!env.canUseWebAuthn) {
    return {
      ok: false,
      fallbackToPin: true,
      message:
        env.notice ||
        'La huella / Face ID no está disponible en este entorno. Usa tu PIN de 4 dígitos.',
    };
  }

  try {
    const encoder = new TextEncoder();
    const challenge = randomChallenge(32);
    const userId = encoder.encode(profile.id).slice(0, 64);

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge as BufferSource,
        rp: {
          name: 'KUX Finanzas Familiares',
          id: window.location.hostname || undefined,
        },
        user: {
          id: userId as BufferSource,
          name: `${profile.nombre.toLowerCase().replace(/\s+/g, '_')}@kux.local`,
          displayName: profile.nombre,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' }, // ES256
          { alg: -257, type: 'public-key' }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential || !credential.rawId) {
      return {
        ok: false,
        fallbackToPin: true,
        message: 'No se completó el registro biométrico. Puedes intentar de nuevo o usar tu PIN.',
      };
    }

    const credentialId = uint8ToBase64Url(new Uint8Array(credential.rawId));
    return {
      ok: true,
      credentialId,
      message: `Huella / Face ID vinculada correctamente para ${profile.nombre}.`,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : '';
    if (name === 'NotAllowedError' && msg.toLowerCase().includes('publickey-credentials')) {
      return {
        ok: false,
        fallbackToPin: true,
        message:
          'El entorno actual (iframe/política de permisos) bloquea WebAuthn. La huella / Face ID funcionará al abrir KUX publicada en HTTPS.',
      };
    }
    if (name === 'NotAllowedError') {
      return {
        ok: false,
        fallbackToPin: true,
        message: 'Operación biométrica cancelada por el usuario. Puedes usar tu PIN de 4 dígitos.',
      };
    }
    return {
      ok: false,
      fallbackToPin: true,
      message:
        'No fue posible activar la huella / Face ID en este entorno. El desbloqueo por PIN de 4 dígitos sigue activo.',
    };
  }
}

export async function authenticateBiometricForProfile(
  profile: Pick<FamilyProfile, 'biometricEnabled' | 'biometricCredentialId'>
): Promise<BiometricResult> {
  if (!profile.biometricEnabled || !profile.biometricCredentialId) {
    return {
      ok: false,
      fallbackToPin: true,
      message: 'Este perfil no tiene biometría vinculada. Ingresa tu PIN de 4 dígitos.',
    };
  }

  const env = await checkBiometricEnvironment();
  if (!env.canUseWebAuthn) {
    return {
      ok: false,
      fallbackToPin: true,
      message:
        env.notice ||
        'La huella / Face ID funcionará al abrir KUX publicada en HTTPS. Usa tu PIN de 4 dígitos.',
    };
  }

  try {
    const challenge = randomChallenge(32);
    const credIdBytes = base64UrlToUint8(profile.biometricCredentialId);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challenge as BufferSource,
        allowCredentials: [
          {
            id: credIdBytes as BufferSource,
            type: 'public-key',
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });

    if (!assertion) {
      return {
        ok: false,
        fallbackToPin: true,
        message: 'Verificación biométrica no completada. Usa tu PIN de 4 dígitos.',
      };
    }

    return {
      ok: true,
      message: 'Identidad verificada con biometría.',
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError') {
      return {
        ok: false,
        fallbackToPin: true,
        message:
          'Biometría cancelada o restringida por el entorno. Ingresa tu PIN de 4 dígitos para continuar.',
      };
    }
    return {
      ok: false,
      fallbackToPin: true,
      message:
        'No se pudo validar la huella / Face ID. El acceso por PIN de 4 dígitos está listo.',
    };
  }
}
