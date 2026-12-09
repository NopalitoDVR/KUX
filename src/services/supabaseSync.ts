import type { Session, User } from '@supabase/supabase-js';
import {
  Account,
  AppSettings,
  AutomationOccurrence,
  AutomationRule,
  BankPromotion,
  Category,
  CircleLink,
  CircleRelationship,
  CurrencyCode,
  FamilyProfile,
  FinanceDatabase,
  HolidayEntry,
  InstallmentPlan,
  PhysicalAsset,
  SplitBill,
  Transaction,
  TransferNotice,
  TransferNoticeKind,
  TransferNoticeStatus,
} from '../types/finance';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { normalizeDatabase } from './storage';
import { getDeviceProfileById } from './deviceProfiles';
import { generateDeterministicLinkCode, normalizeLinkCode } from '../utils/linkCode';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_EXCHANGE_RATES,
  ensureSystemCategories,
} from '../utils/format';

export type SupabaseRelationship = 'pareja' | 'familia' | 'amigo';

export interface SupabaseProfileRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  birth_date: string | null;
  pin_code: string | null;
  link_code: string | null;
  created_at?: string;
}

export interface SupabaseConnectionRow {
  id: string;
  requester_id: string;
  target_id: string;
  relationship: string;
  share_finances_requester: boolean;
  share_finances_target: boolean;
  created_at?: string;
}

export interface SupabaseNotificationRow {
  id: string;
  from_user_id: string;
  to_user_id: string;
  kind: string;
  amount_mxn: number;
  concept: string;
  date: string;
  status: string;
  split_bill_id?: string | null;
  resolved_at?: string | null;
  created_at?: string;
}

export interface SupabaseVaultPayload {
  version: number;
  updatedAt: string;
  accounts: Account[];
  transactions: Transaction[];
  installmentPlans: InstallmentPlan[];
  physicalAssets: PhysicalAsset[];
  categories: Category[];
  automations: AutomationRule[];
  automationOccurrences: AutomationOccurrence[];
  holidays: HolidayEntry[];
  bankPromotions: BankPromotion[];
  splitBills: SplitBill[];
  exchangeRates: Record<CurrencyCode, number>;
  settings?: Partial<AppSettings>;
  profilePreferences?: {
    temaColor?: FamilyProfile['temaColor'];
    modoOscuro?: FamilyProfile['modoOscuro'];
    fondoPantalla?: FamilyProfile['fondoPantalla'];
    fotoPerfil?: string;
    colorTag?: string;
    linkLabels?: Record<string, string>;
  };
}

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: string | undefined | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function toSupabaseRelationship(rel: CircleRelationship): SupabaseRelationship {
  if (rel === 'partner') return 'pareja';
  if (rel === 'family') return 'familia';
  return 'amigo';
}

export function fromSupabaseRelationship(rel: string | undefined | null): CircleRelationship {
  const norm = (rel ?? '').trim().toLowerCase();
  if (norm === 'pareja' || norm === 'partner') return 'partner';
  if (norm === 'familia' || norm === 'family') return 'family';
  return 'friend';
}

function groupFromRelationship(rel: CircleRelationship): FamilyProfile['grupo'] {
  if (rel === 'partner') return 'Pareja';
  if (rel === 'family') return 'Familia';
  return 'Amigo';
}

export function profileRowToFamilyProfile(
  row: SupabaseProfileRow,
  options?: {
    grupo?: FamilyProfile['grupo'];
    rol?: FamilyProfile['rol'];
    prefs?: SupabaseVaultPayload['profilePreferences'];
    existingLocal?: FamilyProfile;
    theme?: 'dark' | 'light';
    authProvider?: FamilyProfile['authProvider'];
  }
): FamilyProfile {
  const existing = options?.existingLocal;
  const prefs = options?.prefs;
  const temaColor = prefs?.temaColor ?? existing?.temaColor ?? 'emerald';
  const swatchMap: Record<FamilyProfile['temaColor'], string> = {
    emerald: '#10B981',
    rose: '#F43F5E',
    blue: '#3B82F6',
    purple: '#8B5CF6',
    neutral: '#71717A',
  };

  return {
    id: row.id,
    nombre: row.full_name?.trim() || existing?.nombre || 'Usuario KUX',
    grupo: options?.grupo ?? existing?.grupo ?? 'Personal',
    rol: options?.rol ?? existing?.rol ?? 'Admin',
    pin:
      typeof row.pin_code === 'string' && /^\d{4}$/.test(row.pin_code)
        ? row.pin_code
        : existing?.pin && /^\d{4}$/.test(existing.pin)
          ? existing.pin
          : '1234',
    isDefaultPin: false,
    email: row.email ?? existing?.email,
    celular: row.phone ? row.phone.replace(/\D/g, '').slice(0, 10) : existing?.celular,
    fechaNacimiento: row.birth_date ?? existing?.fechaNacimiento,
    authProvider: options?.authProvider ?? existing?.authProvider ?? 'manual',
    linkCode: row.link_code
      ? normalizeLinkCode(row.link_code)
      : existing?.linkCode || generateDeterministicLinkCode(row.id, row.full_name || 'KUX'),
    fotoPerfil: prefs?.fotoPerfil ?? existing?.fotoPerfil,
    temaColor,
    modoOscuro: prefs?.modoOscuro ?? existing?.modoOscuro ?? options?.theme ?? 'dark',
    fondoPantalla: prefs?.fondoPantalla ??
      existing?.fondoPantalla ?? {
        type: 'preset',
        value: 'none',
        opacity: 0.25,
        blur: 4,
      },
    biometricCredentialId: existing?.biometricCredentialId,
    biometricEnabled: existing?.biometricEnabled,
    colorTag: prefs?.colorTag ?? existing?.colorTag ?? swatchMap[temaColor],
    createdAt: row.created_at ?? existing?.createdAt ?? new Date().toISOString(),
  };
}

// ======================================================
// AUTH & PROFILE OPERATIONS
// ======================================================

export async function getSupabaseSession(): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function fetchProfileRow(userId: string): Promise<SupabaseProfileRow | null> {
  if (!isSupabaseConfigured || !supabase || !isUuid(userId)) return null;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, birth_date, pin_code, link_code, created_at')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return data as SupabaseProfileRow;
  } catch {
    return null;
  }
}

export async function upsertProfileRow(
  row: Omit<SupabaseProfileRow, 'created_at'>
): Promise<{ ok: boolean; profile?: SupabaseProfileRow; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  try {
    const cleanRow = {
      id: row.id,
      full_name: row.full_name.trim(),
      email: row.email?.trim() || null,
      phone: row.phone ? row.phone.replace(/\D/g, '').slice(0, 10) : null,
      birth_date: row.birth_date || null,
      pin_code: row.pin_code && /^\d{4}$/.test(row.pin_code) ? row.pin_code : null,
      link_code: row.link_code ? normalizeLinkCode(row.link_code) : null,
    };

    const { data, error } = await supabase
      .from('profiles')
      .upsert(cleanRow, { onConflict: 'id' })
      .select('id, full_name, email, phone, birth_date, pin_code, link_code, created_at')
      .maybeSingle();

    if (error) {
      return { ok: false, message: error.message };
    }
    return {
      ok: true,
      profile: (data as SupabaseProfileRow) ?? cleanRow,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error al guardar el perfil en la nube.',
    };
  }
}

function formatPinAuthPassword(pinCode: string): string {
  const cleanPin = pinCode.trim();
  return `KUX-${cleanPin}`;
}

export async function signUpManualWithSupabase(params: {
  email: string;
  fullName: string;
  birthDate: string;
  pinCode: string;
  linkCode: string;
}): Promise<{
  ok: boolean;
  user?: User;
  session?: Session | null;
  profileRow?: SupabaseProfileRow;
  needsEmailConfirmation?: boolean;
  message?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  try {
    const authPassword = formatPinAuthPassword(params.pinCode);
    const { data, error } = await supabase.auth.signUp({
      email: params.email.trim(),
      password: authPassword,
      options: {
        data: {
          full_name: params.fullName.trim(),
        },
      },
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    const user = data.user;
    if (!user) {
      return { ok: false, message: 'No se pudo crear el usuario en Supabase.' };
    }

    const rowPayload: Omit<SupabaseProfileRow, 'created_at'> = {
      id: user.id,
      full_name: params.fullName.trim(),
      email: params.email.trim(),
      phone: null,
      birth_date: params.birthDate || null,
      pin_code: params.pinCode,
      link_code: normalizeLinkCode(params.linkCode),
    };

    const upsertRes = await upsertProfileRow(rowPayload);
    const needsEmailConfirmation = !data.session;

    if (!upsertRes.ok && !needsEmailConfirmation) {
      return {
        ok: false,
        message: upsertRes.message || 'Usuario creado pero no se pudo guardar su perfil.',
      };
    }

    return {
      ok: true,
      user,
      session: data.session,
      profileRow: upsertRes.profile ?? rowPayload,
      needsEmailConfirmation,
      message: needsEmailConfirmation
        ? 'Cuenta creada. Revisa tu correo para confirmar tu cuenta y luego inicia sesión con tu PIN.'
        : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error de conexión con Supabase Auth.',
    };
  }
}

export async function signInManualWithSupabase(
  email: string,
  pinCode: string
): Promise<{ ok: boolean; session?: Session | null; user?: User | null; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  try {
    const authPassword = formatPinAuthPassword(pinCode);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password: authPassword,
    });
    if (error) {
      return { ok: false, message: 'Correo o PIN incorrectos.' };
    }
    return { ok: true, session: data.session, user: data.user };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'No se pudo iniciar sesión.',
    };
  }
}

export async function updateSupabaseAuthPin(
  _email: string,
  newPinCode: string
): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  try {
    const authPassword = formatPinAuthPassword(newPinCode);
    const { error } = await supabase.auth.updateUser({ password: authPassword });
    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'No se pudo actualizar el PIN en la nube.',
    };
  }
}

export async function signInWithGoogleSupabase(): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error al iniciar autenticación con Google.',
    };
  }
}

export async function signOutSupabase(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    await supabase.auth.signOut();
  } catch {
    // ignore sign-out network failures
  }
}

// ======================================================
// CIRCLE CONNECTIONS & LINK CODE RPC
// ======================================================

export async function findProfileByLinkCodeRemote(
  searchCode: string
): Promise<{ ok: boolean; profile?: SupabaseProfileRow; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  const normalized = normalizeLinkCode(searchCode);
  if (!normalized || normalized.length < 6) {
    return { ok: false, message: 'Código de vínculo inválido.' };
  }
  try {
    const { data, error } = await supabase.rpc('find_profile_by_link_code', {
      search_code: normalized,
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.id) {
      return { ok: false, message: 'No se encontró ningún usuario en KUX con ese código.' };
    }
    return { ok: true, profile: row as SupabaseProfileRow };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error buscando el código de vínculo.',
    };
  }
}

export async function fetchConnectionsForUser(userId: string): Promise<SupabaseConnectionRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(userId)) return [];
  try {
    const [asRequester, asTarget] = await Promise.all([
      supabase
        .from('connections')
        .select(
          'id, requester_id, target_id, relationship, share_finances_requester, share_finances_target, created_at'
        )
        .eq('requester_id', userId),
      supabase
        .from('connections')
        .select(
          'id, requester_id, target_id, relationship, share_finances_requester, share_finances_target, created_at'
        )
        .eq('target_id', userId),
    ]);

    const merged = new Map<string, SupabaseConnectionRow>();
    for (const row of (asRequester.data ?? []) as SupabaseConnectionRow[]) {
      merged.set(row.id, row);
    }
    for (const row of (asTarget.data ?? []) as SupabaseConnectionRow[]) {
      merged.set(row.id, row);
    }
    return Array.from(merged.values());
  } catch {
    return [];
  }
}

export async function fetchProfilesByIds(userIds: string[]): Promise<SupabaseProfileRow[]> {
  if (!isSupabaseConfigured || !supabase) return [];
  const validIds = Array.from(new Set(userIds.filter((id) => isUuid(id))));
  if (validIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, birth_date, pin_code, link_code, created_at')
      .in('id', validIds);
    if (error || !Array.isArray(data)) return [];
    return data as SupabaseProfileRow[];
  } catch {
    return [];
  }
}

export async function createOrUpdateConnectionRemote(params: {
  requesterId: string;
  targetId: string;
  relationship: CircleRelationship;
  canViewFinances: boolean;
}): Promise<{ ok: boolean; connection?: SupabaseConnectionRow; message?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' };
  }
  if (!isUuid(params.requesterId) || !isUuid(params.targetId)) {
    return { ok: false, message: 'Identificadores de usuario inválidos.' };
  }
  const supaRel = toSupabaseRelationship(params.relationship);
  const shareFlag = params.relationship === 'friend' ? false : Boolean(params.canViewFinances);

  try {
    const existingList = await fetchConnectionsForUser(params.requesterId);
    const existing = existingList.find(
      (c) =>
        (c.requester_id === params.requesterId && c.target_id === params.targetId) ||
        (c.requester_id === params.targetId && c.target_id === params.requesterId)
    );

    if (existing) {
      const patch =
        existing.requester_id === params.requesterId
          ? {
              relationship: supaRel,
              share_finances_requester: shareFlag,
              ...(supaRel === 'amigo' ? { share_finances_target: false } : {}),
            }
          : {
              relationship: supaRel,
              share_finances_target: shareFlag,
              ...(supaRel === 'amigo' ? { share_finances_requester: false } : {}),
            };
      const { data, error } = await supabase
        .from('connections')
        .update(patch)
        .eq('id', existing.id)
        .select(
          'id, requester_id, target_id, relationship, share_finances_requester, share_finances_target, created_at'
        )
        .maybeSingle();
      if (error) return { ok: false, message: error.message };
      return { ok: true, connection: (data as SupabaseConnectionRow) ?? { ...existing, ...patch } };
    }

    const { data, error } = await supabase
      .from('connections')
      .insert({
        requester_id: params.requesterId,
        target_id: params.targetId,
        relationship: supaRel,
        share_finances_requester: shareFlag,
        share_finances_target: false,
      })
      .select(
        'id, requester_id, target_id, relationship, share_finances_requester, share_finances_target, created_at'
      )
      .maybeSingle();

    if (error) return { ok: false, message: error.message };
    return { ok: true, connection: data as SupabaseConnectionRow };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'No se pudo guardar el vínculo en Supabase.',
    };
  }
}

export async function updateConnectionPermissionRemote(params: {
  connectionId: string;
  currentUserId: string;
  fromProfileId: string;
  relationship?: CircleRelationship;
  canViewFinances?: boolean;
}): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase || !isUuid(params.connectionId)) {
    return { ok: false };
  }
  try {
    const patch: Record<string, unknown> = {};
    if (params.relationship) {
      patch.relationship = toSupabaseRelationship(params.relationship);
      if (params.relationship === 'friend') {
        patch.share_finances_requester = false;
        patch.share_finances_target = false;
      }
    }
    if (params.canViewFinances !== undefined && params.relationship !== 'friend') {
      if (params.fromProfileId === params.currentUserId) {
        patch.share_finances_requester = Boolean(params.canViewFinances);
      } else {
        patch.share_finances_target = Boolean(params.canViewFinances);
      }
    }
    if (Object.keys(patch).length === 0) return { ok: true };

    const { error } = await supabase
      .from('connections')
      .update(patch)
      .eq('id', params.connectionId);
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error al actualizar permisos en la nube.',
    };
  }
}

export async function deleteConnectionRemote(connectionId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !isUuid(connectionId)) return;
  try {
    await supabase.from('connections').delete().eq('id', connectionId);
  } catch {
    // non-fatal
  }
}

// ======================================================
// FINANCIAL VAULTS (JSONB PER USER)
// ======================================================

export function extractUserVaultPayload(db: FinanceDatabase, userId: string): SupabaseVaultPayload {
  const userAccounts = db.accounts.filter((a) => a.ownerId === userId);
  const userAccountIds = new Set(userAccounts.map((a) => a.id));

  const userTransactions = db.transactions.filter(
    (t) =>
      t.ownerId === userId ||
      t.perfilOrigenId === userId ||
      userAccountIds.has(t.accountId)
  );
  const userPlans = db.installmentPlans.filter(
    (p) => p.ownerId === userId || userAccountIds.has(p.accountId)
  );
  const userAssets = (db.physicalAssets ?? []).filter((a) => a.ownerId === userId);
  const userAutomations = db.automations.filter(
    (r) => r.ownerId === userId || userAccountIds.has(r.accountId)
  );
  const userRuleIds = new Set(userAutomations.map((r) => r.id));
  const userOccurrences = db.automationOccurrences.filter((o) => userRuleIds.has(o.ruleId));
  const userBankPromos = db.bankPromotions.filter((p) => p.ownerId === userId);
  const userSplitBills = (db.splitBills ?? []).filter((s) => s.ownerId === userId);
  const userProfile = db.profiles.find((p) => p.id === userId);

  const linkLabels: Record<string, string> = {};
  for (const link of db.circleLinks ?? []) {
    if (!link.customLabel?.trim()) continue;
    if (link.fromProfileId === userId) {
      linkLabels[link.toProfileId] = link.customLabel.trim();
    } else if (link.toProfileId === userId) {
      linkLabels[link.fromProfileId] = link.customLabel.trim();
    }
  }

  return {
    version: db.version,
    updatedAt: new Date().toISOString(),
    accounts: userAccounts,
    transactions: userTransactions,
    installmentPlans: userPlans,
    physicalAssets: userAssets,
    categories: db.categories,
    automations: userAutomations,
    automationOccurrences: userOccurrences,
    holidays: db.holidays,
    bankPromotions: userBankPromos,
    splitBills: userSplitBills,
    exchangeRates: db.exchangeRates,
    settings: {
      theme: db.settings.theme,
      selectedYear: db.settings.selectedYear,
      selectedMonth: db.settings.selectedMonth,
      periodMode: db.settings.periodMode,
      defaultCurrency: db.settings.defaultCurrency,
      requireLockOnStart: db.settings.requireLockOnStart,
      webNotificationsEnabled: db.settings.webNotificationsEnabled,
    },
    profilePreferences: userProfile
      ? {
          temaColor: userProfile.temaColor,
          modoOscuro: userProfile.modoOscuro,
          fondoPantalla: userProfile.fondoPantalla,
          fotoPerfil: userProfile.fotoPerfil,
          colorTag: userProfile.colorTag,
          linkLabels,
        }
      : { linkLabels },
  };
}

export async function upsertFinancialVaultRemote(
  userId: string,
  payload: SupabaseVaultPayload
): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase || !isUuid(userId)) {
    return { ok: false };
  }
  try {
    const { error } = await supabase.from('financial_vaults').upsert(
      {
        user_id: userId,
        data: payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error sincronizando bóveda financiera.',
    };
  }
}

function parseVaultPayloadSafe(raw: unknown): SupabaseVaultPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  return {
    version: typeof obj.version === 'number' ? obj.version : 7,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    accounts: Array.isArray(obj.accounts) ? (obj.accounts as Account[]) : [],
    transactions: Array.isArray(obj.transactions) ? (obj.transactions as Transaction[]) : [],
    installmentPlans: Array.isArray(obj.installmentPlans)
      ? (obj.installmentPlans as InstallmentPlan[])
      : [],
    physicalAssets: Array.isArray(obj.physicalAssets)
      ? (obj.physicalAssets as PhysicalAsset[])
      : [],
    categories: ensureSystemCategories(
      Array.isArray(obj.categories) && obj.categories.length > 0
        ? (obj.categories as Category[])
        : DEFAULT_CATEGORIES.map((c) => ({ ...c }))
    ),
    automations: Array.isArray(obj.automations) ? (obj.automations as AutomationRule[]) : [],
    automationOccurrences: Array.isArray(obj.automationOccurrences)
      ? (obj.automationOccurrences as AutomationOccurrence[])
      : [],
    holidays: Array.isArray(obj.holidays) ? (obj.holidays as HolidayEntry[]) : [],
    bankPromotions: Array.isArray(obj.bankPromotions)
      ? (obj.bankPromotions as BankPromotion[])
      : [],
    splitBills: Array.isArray(obj.splitBills) ? (obj.splitBills as SplitBill[]) : [],
    exchangeRates:
      obj.exchangeRates && typeof obj.exchangeRates === 'object'
        ? { ...DEFAULT_EXCHANGE_RATES, ...(obj.exchangeRates as Record<CurrencyCode, number>), MXN: 1 }
        : { ...DEFAULT_EXCHANGE_RATES },
    settings:
      obj.settings && typeof obj.settings === 'object'
        ? (obj.settings as Partial<AppSettings>)
        : undefined,
    profilePreferences:
      obj.profilePreferences && typeof obj.profilePreferences === 'object'
        ? (obj.profilePreferences as SupabaseVaultPayload['profilePreferences'])
        : undefined,
  };
}

export async function fetchFinancialVaultsRemote(
  userIds: string[]
): Promise<Map<string, SupabaseVaultPayload>> {
  const result = new Map<string, SupabaseVaultPayload>();
  if (!isSupabaseConfigured || !supabase) return result;
  const validIds = Array.from(new Set(userIds.filter((id) => isUuid(id))));
  if (validIds.length === 0) return result;
  try {
    const { data, error } = await supabase
      .from('financial_vaults')
      .select('user_id, data, updated_at')
      .in('user_id', validIds);

    if (error || !Array.isArray(data)) return result;

    for (const row of data as Array<{ user_id: string; data?: unknown }>) {
      if (!row?.user_id) continue;
      const parsed = parseVaultPayloadSafe(row.data);
      if (parsed) {
        result.set(row.user_id, parsed);
      }
    }
    return result;
  } catch {
    return result;
  }
}

// ======================================================
// NOTIFICATIONS (kux_notifications)
// ======================================================

function mapNotificationRow(row: SupabaseNotificationRow): TransferNotice {
  const kind: TransferNoticeKind =
    row.kind === 'transfer_sent' || row.kind === 'charge_request' || row.kind === 'split_charge'
      ? row.kind
      : 'transfer_sent';
  const status: TransferNoticeStatus =
    row.status === 'accepted' || row.status === 'rejected' ? row.status : 'pending';
  return {
    id: row.id,
    fromProfileId: row.from_user_id,
    toProfileId: row.to_user_id,
    kind,
    amountMXN: Number(row.amount_mxn) || 0,
    concept: row.concept || '',
    date: row.date || new Date().toISOString().slice(0, 10),
    status,
    splitBillId: row.split_bill_id ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

export async function fetchNotificationsRemote(userId: string): Promise<TransferNotice[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(userId)) return [];
  try {
    const [incomingPending, sentRecent] = await Promise.all([
      supabase
        .from('kux_notifications')
        .select(
          'id, from_user_id, to_user_id, kind, amount_mxn, concept, date, status, split_bill_id, created_at'
        )
        .eq('to_user_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false }),
      supabase
        .from('kux_notifications')
        .select(
          'id, from_user_id, to_user_id, kind, amount_mxn, concept, date, status, split_bill_id, created_at'
        )
        .eq('from_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    const map = new Map<string, TransferNotice>();
    for (const row of (incomingPending.data ?? []) as SupabaseNotificationRow[]) {
      map.set(row.id, mapNotificationRow(row));
    }
    for (const row of (sentRecent.data ?? []) as SupabaseNotificationRow[]) {
      if (!map.has(row.id)) {
        map.set(row.id, mapNotificationRow(row));
      }
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function insertNotificationRemote(params: {
  id: string;
  fromUserId: string;
  toUserId: string;
  kind: TransferNoticeKind;
  amountMXN: number;
  concept: string;
  date: string;
  splitBillId?: string;
}): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false };
  if (!isUuid(params.fromUserId) || !isUuid(params.toUserId)) return { ok: false };
  try {
    const { error } = await supabase.from('kux_notifications').insert({
      id: isUuid(params.id) ? params.id : generateUuid(),
      from_user_id: params.fromUserId,
      to_user_id: params.toUserId,
      kind: params.kind,
      amount_mxn: params.amountMXN,
      concept: params.concept,
      date: params.date,
      status: 'pending',
      split_bill_id: params.splitBillId ?? null,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error enviando notificación en Supabase.',
    };
  }
}

export async function updateNotificationStatusRemote(
  noticeId: string,
  userId: string,
  status: 'accepted' | 'rejected'
): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured || !supabase || !isUuid(noticeId) || !isUuid(userId)) {
    return { ok: false };
  }
  try {
    const { error } = await supabase
      .from('kux_notifications')
      .update({ status })
      .eq('id', noticeId)
      .eq('to_user_id', userId);
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error actualizando notificación.',
    };
  }
}

// ======================================================
// FULL CLOUD WORKSPACE HYDRATION
// ======================================================

function dedupeById<T extends { id: string }>(lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) {
    for (const item of list) {
      if (item && typeof item.id === 'string' && !map.has(item.id)) {
        map.set(item.id, item);
      }
    }
  }
  return Array.from(map.values());
}

export async function hydrateCloudWorkspace(
  sessionUser: User,
  currentLocalDb: FinanceDatabase
): Promise<{
  profileExists: boolean;
  db?: FinanceDatabase;
  ownProfile?: FamilyProfile;
}> {
  const ownRow = await fetchProfileRow(sessionUser.id);
  if (!ownRow) {
    return { profileExists: false };
  }

  const connections = await fetchConnectionsForUser(sessionUser.id);
  const otherIds = connections.map((c) =>
    c.requester_id === sessionUser.id ? c.target_id : c.requester_id
  );

  // Also fetch sender profiles for any pending notifications if not in connections yet
  const remoteNotices = await fetchNotificationsRemote(sessionUser.id);
  const noticeUserIds = remoteNotices.flatMap((n) => [n.fromProfileId, n.toProfileId]);
  const allOtherProfileIds = Array.from(
    new Set([...otherIds, ...noticeUserIds].filter((id) => id !== sessionUser.id))
  );

  const otherProfileRows = await fetchProfilesByIds(allOtherProfileIds);
  const otherProfileRowMap = new Map(otherProfileRows.map((r) => [r.id, r]));

  // Determine which contacts allow viewing their finances (never 'amigo')
  const permittedVaultUserIds: string[] = [sessionUser.id];
  const circleLinks: CircleLink[] = [];

  for (const conn of connections) {
    const rel = fromSupabaseRelationship(conn.relationship);
    const isRequester = conn.requester_id === sessionUser.id;
    const otherId = isRequester ? conn.target_id : conn.requester_id;
    const myShare = isRequester ? conn.share_finances_requester : conn.share_finances_target;
    const theirShare = isRequester ? conn.share_finances_target : conn.share_finances_requester;
    const canViewFinances = rel !== 'friend' && Boolean(myShare || theirShare);

    if (rel !== 'friend' && canViewFinances) {
      permittedVaultUserIds.push(otherId);
    }

    circleLinks.push({
      id: conn.id,
      fromProfileId: conn.requester_id,
      toProfileId: conn.target_id,
      relationship: rel,
      canViewFinances,
      shareFinancesRequester: Boolean(conn.share_finances_requester),
      shareFinancesTarget: Boolean(conn.share_finances_target),
      createdAt: conn.created_at ?? new Date().toISOString(),
    });
  }

  const vaultsMap = await fetchFinancialVaultsRemote(permittedVaultUserIds);
  const ownVault = vaultsMap.get(sessionUser.id);

  // Restore saved custom relationship labels (from vault preferences or local cache)
  const localLabelByOtherId = new Map<string, string>();
  for (const localLink of currentLocalDb.circleLinks ?? []) {
    if (!localLink.customLabel?.trim()) continue;
    const oid =
      localLink.fromProfileId === sessionUser.id ? localLink.toProfileId : localLink.fromProfileId;
    localLabelByOtherId.set(oid, localLink.customLabel.trim());
  }
  const savedVaultLabels = ownVault?.profilePreferences?.linkLabels ?? {};
  for (const link of circleLinks) {
    const oid = link.fromProfileId === sessionUser.id ? link.toProfileId : link.fromProfileId;
    const customLabel = savedVaultLabels[oid]?.trim() || localLabelByOtherId.get(oid);
    if (customLabel) {
      link.customLabel = customLabel;
    }
  }

  // Keep any local biometric credentials saved on this device (rawDb + kux_device_profiles)
  const localProfileMap = new Map(currentLocalDb.profiles.map((p) => [p.id, p]));
  const rememberedOwn = getDeviceProfileById(ownRow.id);
  const existingLocalOwn = localProfileMap.get(ownRow.id);
  const mergedExistingOwn: FamilyProfile | undefined = existingLocalOwn
    ? {
        ...existingLocalOwn,
        biometricCredentialId:
          existingLocalOwn.biometricCredentialId ?? rememberedOwn?.biometricCredentialId,
        biometricEnabled:
          existingLocalOwn.biometricEnabled ?? rememberedOwn?.biometricEnabled,
      }
    : rememberedOwn
      ? {
          id: rememberedOwn.id,
          nombre: rememberedOwn.nombre,
          grupo: 'Personal',
          rol: 'Admin',
          pin: rememberedOwn.pin,
          email: rememberedOwn.email,
          linkCode: rememberedOwn.linkCode,
          fotoPerfil: rememberedOwn.fotoPerfil,
          temaColor: rememberedOwn.temaColor ?? 'emerald',
          modoOscuro: currentLocalDb.settings.theme,
          fondoPantalla: { type: 'preset', value: 'none', opacity: 0.25, blur: 4 },
          biometricCredentialId: rememberedOwn.biometricCredentialId,
          biometricEnabled: rememberedOwn.biometricEnabled,
          colorTag: rememberedOwn.colorTag ?? '#10B981',
          createdAt: new Date().toISOString(),
        }
      : undefined;

  const authProvider: FamilyProfile['authProvider'] =
    sessionUser.app_metadata?.provider === 'google' ? 'google' : 'manual';

  const ownProfile = profileRowToFamilyProfile(ownRow, {
    grupo: 'Personal',
    rol: 'Admin',
    prefs: ownVault?.profilePreferences,
    existingLocal: mergedExistingOwn,
    theme: ownVault?.settings?.theme ?? currentLocalDb.settings.theme,
    authProvider,
  });

  const profiles: FamilyProfile[] = [ownProfile];
  const relByOtherId = new Map<string, CircleRelationship>();
  for (const link of circleLinks) {
    const oid = link.fromProfileId === sessionUser.id ? link.toProfileId : link.fromProfileId;
    relByOtherId.set(oid, link.relationship);
  }

  for (const oid of allOtherProfileIds) {
    const row = otherProfileRowMap.get(oid);
    if (!row) continue;
    const contactVault = vaultsMap.get(oid);
    const rel = relByOtherId.get(oid) ?? 'friend';
    profiles.push(
      profileRowToFamilyProfile(row, {
        grupo: groupFromRelationship(rel),
        rol: 'Miembro',
        prefs: contactVault?.profilePreferences,
        existingLocal: localProfileMap.get(oid),
        theme: ownProfile.modoOscuro ?? currentLocalDb.settings.theme,
      })
    );
  }

  // Merge vaults (own vault first so own records always take priority)
  const orderedVaults: Array<{ ownerId: string; vault: SupabaseVaultPayload }> = [];
  if (ownVault) {
    orderedVaults.push({ ownerId: sessionUser.id, vault: ownVault });
  }
  for (const [uid, vault] of vaultsMap.entries()) {
    if (uid !== sessionUser.id) {
      orderedVaults.push({ ownerId: uid, vault });
    }
  }

  // If user has no remote vault yet, keep any local data already owned by them (or start clean)
  const ownHasLocalData =
    !ownVault &&
    (currentLocalDb.accounts.some((a) => a.ownerId === sessionUser.id) ||
      currentLocalDb.transactions.some((t) => t.ownerId === sessionUser.id));

  const accounts = ownHasLocalData
    ? dedupeById([
        currentLocalDb.accounts.filter((a) => a.ownerId === sessionUser.id),
        ...orderedVaults.map((v) => v.vault.accounts.map((a) => ({ ...a, ownerId: a.ownerId || v.ownerId }))),
      ])
    : dedupeById(
        orderedVaults.map((v) =>
          v.vault.accounts.map((a) => ({ ...a, ownerId: a.ownerId || v.ownerId }))
        )
      );

  const transactions = ownHasLocalData
    ? dedupeById([
        currentLocalDb.transactions.filter((t) => t.ownerId === sessionUser.id),
        ...orderedVaults.map((v) =>
          v.vault.transactions.map((t) => ({ ...t, ownerId: t.ownerId || v.ownerId }))
        ),
      ])
    : dedupeById(
        orderedVaults.map((v) =>
          v.vault.transactions.map((t) => ({ ...t, ownerId: t.ownerId || v.ownerId }))
        )
      );

  const installmentPlans = dedupeById(
    orderedVaults.map((v) =>
      v.vault.installmentPlans.map((p) => ({ ...p, ownerId: p.ownerId || v.ownerId }))
    )
  );
  const physicalAssets = dedupeById(
    orderedVaults.map((v) =>
      v.vault.physicalAssets.map((a) => ({ ...a, ownerId: a.ownerId || v.ownerId }))
    )
  );
  const automations = dedupeById(
    orderedVaults.map((v) =>
      v.vault.automations.map((r) => ({ ...r, ownerId: r.ownerId || v.ownerId }))
    )
  );
  const automationOccurrences = dedupeById(orderedVaults.map((v) => v.vault.automationOccurrences));
  const bankPromotions = dedupeById(
    orderedVaults.map((v) =>
      v.vault.bankPromotions.map((bp) => ({ ...bp, ownerId: bp.ownerId || v.ownerId }))
    )
  );
  const splitBills = dedupeById(
    orderedVaults.map((v) =>
      v.vault.splitBills.map((sb) => ({ ...sb, ownerId: sb.ownerId || v.ownerId }))
    )
  );

  const mergedCategories =
    ownVault && ownVault.categories.length > 0
      ? ownVault.categories
      : currentLocalDb.categories;

  const mergedHolidays =
    ownVault && ownVault.holidays.length > 0
      ? ownVault.holidays
      : currentLocalDb.holidays;

  const mergedRates = ownVault?.exchangeRates ?? currentLocalDb.exchangeRates;

  const hydrated = normalizeDatabase({
    version: 7,
    updatedAt: ownVault?.updatedAt ?? new Date().toISOString(),
    profiles,
    circleLinks,
    transferNotices: remoteNotices,
    splitBills,
    accounts,
    transactions,
    installmentPlans,
    physicalAssets,
    categories: mergedCategories,
    automations,
    automationOccurrences,
    holidays: mergedHolidays,
    bankPromotions,
    exchangeRates: mergedRates,
    settings: {
      ...currentLocalDb.settings,
      ...(ownVault?.settings ?? {}),
      activeProfileId: ownProfile.id,
      theme: ownProfile.modoOscuro ?? ownVault?.settings?.theme ?? currentLocalDb.settings.theme,
      viewScope: currentLocalDb.settings.viewScope ?? { mode: 'all' },
    },
  });

  return {
    profileExists: true,
    db: hydrated,
    ownProfile,
  };
}
