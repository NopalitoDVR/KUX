import { FamilyProfile } from '../types/finance';

export const DEVICE_PROFILES_STORAGE_KEY = 'kux_device_profiles';

export interface DeviceProfileEntry {
  id: string;
  nombre: string;
  email?: string;
  linkCode?: string;
  pin: string;
  authProvider?: 'manual' | 'google';
  fotoPerfil?: string;
  temaColor?: FamilyProfile['temaColor'];
  colorTag?: string;
  biometricEnabled?: boolean;
  biometricCredentialId?: string;
  lastUsedAt: string;
}

function isValidDeviceProfile(raw: unknown): raw is DeviceProfileEntry {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<DeviceProfileEntry>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.nombre === 'string' &&
    candidate.nombre.trim().length > 0 &&
    typeof candidate.pin === 'string' &&
    /^\d{4}$/.test(candidate.pin)
  );
}

export function loadDeviceProfiles(): DeviceProfileEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DEVICE_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidDeviceProfile)
      .sort((a, b) => (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''));
  } catch {
    return [];
  }
}

export function saveDeviceProfiles(profiles: DeviceProfileEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function getDeviceProfileById(profileId: string): DeviceProfileEntry | undefined {
  return loadDeviceProfiles().find((p) => p.id === profileId);
}

export function rememberDeviceProfile(
  profile: FamilyProfile,
  options?: { explicitBiometricUpdate?: boolean }
): DeviceProfileEntry[] {
  const existingList = loadDeviceProfiles();
  const normalizedEmail = profile.email?.trim().toLowerCase();
  const prev = existingList.find(
    (p) => p.id === profile.id || (normalizedEmail && p.email?.trim().toLowerCase() === normalizedEmail)
  );

  const biometricCredentialId = options?.explicitBiometricUpdate
    ? profile.biometricCredentialId
    : (profile.biometricCredentialId ?? prev?.biometricCredentialId);
  const biometricEnabled = options?.explicitBiometricUpdate
    ? Boolean(profile.biometricEnabled && profile.biometricCredentialId)
    : Boolean(
        (profile.biometricEnabled ?? prev?.biometricEnabled) && biometricCredentialId
      );

  const entry: DeviceProfileEntry = {
    id: profile.id,
    nombre: profile.nombre.trim() || prev?.nombre || 'Usuario KUX',
    email: profile.email?.trim() || prev?.email,
    linkCode: profile.linkCode || prev?.linkCode,
    pin: /^\d{4}$/.test(profile.pin) ? profile.pin : (prev?.pin ?? '1234'),
    authProvider: profile.authProvider ?? prev?.authProvider ?? 'manual',
    fotoPerfil: profile.fotoPerfil ?? prev?.fotoPerfil,
    temaColor: profile.temaColor ?? prev?.temaColor ?? 'emerald',
    colorTag: profile.colorTag ?? prev?.colorTag ?? '#10B981',
    biometricEnabled,
    biometricCredentialId,
    lastUsedAt: new Date().toISOString(),
  };

  const remaining = existingList.filter(
    (p) =>
      p.id !== profile.id &&
      !(normalizedEmail && p.email?.trim().toLowerCase() === normalizedEmail)
  );
  const next = [entry, ...remaining];
  saveDeviceProfiles(next);
  return next;
}

export function removeRememberedDeviceProfile(profileId: string): DeviceProfileEntry[] {
  const next = loadDeviceProfiles().filter((p) => p.id !== profileId);
  saveDeviceProfiles(next);
  return next;
}
