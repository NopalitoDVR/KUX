import {
  AutomationFrequency,
  AutomationRule,
  CircleLink,
  FamilyProfile,
  FinanceDatabase,
  SplitBill,
  TransferNotice,
  ViewScope,
} from '../types/finance';
import {
  generateDefaultMexicoHolidays,
  getMexicoCityTodayISO,
  parseISOParts,
} from '../engine/businessDays';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_EXCHANGE_RATES,
  ensureSystemCategories,
} from '../utils/format';
import { generateDeterministicLinkCode, normalizeLinkCode } from '../utils/linkCode';
import { DEFAULT_PROFILE_IDS } from './demoData';

// KUX storage keys + legacy Finanzas 360 keys for zero-data-loss migration
const DB_NAME = 'kux_finance_idb';
const LEGACY_DB_NAME = 'finanzas360_idb';
const DB_VERSION = 1;
const STORE_NAME = 'ledger';
const RECORD_KEY = 'primary_state';
const LS_PRIMARY_KEY = 'kux_state_v1';
const LS_LEGACY_KEY = 'finanzas360_state_v1';
const THEME_KEY = 'kux_theme';
const LEGACY_THEME_KEY = 'finanzas360_theme';

export function createEmptyDatabase(
  theme: 'dark' | 'light' = 'dark',
  existingProfiles?: FamilyProfile[],
  existingCircleLinks?: CircleLink[]
): FinanceDatabase {
  const todayMX = parseISOParts(getMexicoCityTodayISO());
  const profiles = existingProfiles && existingProfiles.length > 0 ? existingProfiles : [];
  const circleLinks =
    existingCircleLinks && existingCircleLinks.length > 0 ? existingCircleLinks : [];
  return {
    version: 7,
    updatedAt: new Date().toISOString(),
    profiles,
    circleLinks,
    transferNotices: [],
    splitBills: [],
    accounts: [],
    transactions: [],
    installmentPlans: [],
    physicalAssets: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    automations: [],
    automationOccurrences: [],
    holidays: generateDefaultMexicoHolidays(todayMX.year),
    bankPromotions: [],
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
    settings: {
      theme,
      selectedYear: todayMX.year,
      selectedMonth: todayMX.month - 1,
      periodMode: 'monthly',
      defaultCurrency: 'MXN',
      activeProfileId: profiles[0]?.id,
      viewScope: { mode: 'all' },
      requireLockOnStart: true,
      webNotificationsEnabled: false,
    },
  };
}

function openIndexedDB(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(dbName, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open error'));
  });
}

async function readFromIDB(dbName: string): Promise<Partial<FinanceDatabase> | null> {
  try {
    const db = await openIndexedDB(dbName);
    return await new Promise((resolve, reject) => {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        resolve(null);
        return;
      }
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve((req.result as Partial<FinanceDatabase>) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function writeToIDB(data: FinanceDatabase): Promise<void> {
  try {
    const db = await openIndexedDB(DB_NAME);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(data, RECORD_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // localStorage mirror handles persistence cleanly if IndexedDB is blocked
  }
}

function migrateAutomationRule(
  raw: Omit<Partial<AutomationRule>, 'frequency'> & { frequency?: string },
  defaultOwnerId: string
): AutomationRule {
  const legacyFreq: string | undefined = raw.frequency;
  let freq: AutomationFrequency = 'monthly';
  let migratedBusinessRule = raw.businessDayRule;
  if (legacyFreq === 'biweekly' || legacyFreq === 'biweekly_15_last') {
    freq = 'biweekly_15_last';
  } else if (legacyFreq === 'biweekly_14_last_business') {
    freq = 'biweekly_15_last';
    if (!migratedBusinessRule || migratedBusinessRule === 'exact') {
      migratedBusinessRule = 'previous_business_day';
    }
  } else if (
    legacyFreq === 'daily' ||
    legacyFreq === 'weekly' ||
    legacyFreq === 'every_14_days' ||
    legacyFreq === 'monthly' ||
    legacyFreq === 'bimonthly' ||
    legacyFreq === 'quarterly' ||
    legacyFreq === 'semiannual' ||
    legacyFreq === 'annual' ||
    legacyFreq === 'custom'
  ) {
    freq = legacyFreq;
  }

  const todayISO = getMexicoCityTodayISO();
  const nextRun = raw.nextRunDate || todayISO;
  return {
    id: raw.id || `auto_${Date.now()}`,
    ownerId: raw.ownerId || defaultOwnerId,
    name: raw.name || 'Automatización',
    kind:
      raw.kind ||
      (raw.type === 'income'
        ? 'payroll'
        : raw.type === 'investment'
          ? 'investment_contribution'
          : raw.type === 'card_payment'
            ? 'card_payment'
            : raw.type === 'transfer'
              ? 'scheduled_savings'
              : 'custom_expense'),
    type: raw.type || 'expense',
    amountOriginal: Number(raw.amountOriginal) || 0,
    currency: raw.currency || 'MXN',
    categoryId: raw.categoryId || 'cat-other-exp',
    accountId: raw.accountId || '',
    toAccountId: raw.toAccountId,
    frequency: freq,
    customIntervalValue: raw.customIntervalValue,
    customIntervalUnit: raw.customIntervalUnit,
    dayOfMonth: Number(raw.dayOfMonth) || Number(nextRun.slice(8, 10)) || 1,
    startDate: raw.startDate || nextRun,
    endDate: raw.endDate,
    nextRunDate: nextRun,
    businessDayRule: migratedBusinessRule || 'exact',
    dependsOnRuleId: raw.dependsOnRuleId,
    autoTriggerOnParentConfirm: Boolean(raw.autoTriggerOnParentConfirm),
    requireSufficientBalance: Boolean(raw.requireSufficientBalance),
    active: raw.active !== false,
    merchant: raw.merchant || '',
    paymentMethod: raw.paymentMethod || 'Domiciliación',
    notes: raw.notes || '',
    lastRunDate: raw.lastRunDate,
  };
}

function normalizeProfile(raw: Partial<FamilyProfile>, idx: number, theme: 'dark' | 'light'): FamilyProfile {
  const paletteOrder: Array<FamilyProfile['temaColor']> = [
    'emerald',
    'rose',
    'blue',
    'purple',
    'neutral',
  ];
  const colorTags = ['#10B981', '#F43F5E', '#3B82F6', '#8B5CF6', '#71717A'];
  const id = raw.id || `prof_${Date.now()}_${idx}`;
  const nombre = raw.nombre?.trim() || `Integrante ${idx + 1}`;
  const validGroups: Array<FamilyProfile['grupo']> = [
    'Personal',
    'Pareja',
    'Familia',
    'Amigo',
    'Roomie',
    'Otro',
  ];
  const grupo: FamilyProfile['grupo'] =
    raw.grupo && validGroups.includes(raw.grupo) ? raw.grupo : 'Personal';

  const linkCode = raw.linkCode?.trim()
    ? normalizeLinkCode(raw.linkCode)
    : generateDeterministicLinkCode(id, nombre);

  return {
    id,
    nombre,
    grupo,
    rol: raw.rol === 'Admin' ? 'Admin' : 'Miembro',
    pin: typeof raw.pin === 'string' && /^\d{4}$/.test(raw.pin) ? raw.pin : '1234',
    isDefaultPin: raw.isDefaultPin,
    email: raw.email?.trim() || undefined,
    celular: raw.celular?.replace(/\D/g, '').slice(0, 10) || undefined,
    fechaNacimiento: raw.fechaNacimiento || undefined,
    password: raw.password || undefined,
    authProvider: raw.authProvider === 'google' ? 'google' : 'manual',
    linkCode,
    fotoPerfil: raw.fotoPerfil,
    temaColor:
      raw.temaColor && ['emerald', 'rose', 'blue', 'purple', 'neutral'].includes(raw.temaColor)
        ? raw.temaColor
        : paletteOrder[idx % paletteOrder.length],
    modoOscuro: raw.modoOscuro === 'light' || raw.modoOscuro === 'dark' ? raw.modoOscuro : theme,
    fondoPantalla: raw.fondoPantalla ?? {
      type: 'preset',
      value: 'none',
      opacity: 0.25,
      blur: 4,
    },
    biometricCredentialId: raw.biometricCredentialId,
    biometricEnabled: Boolean(raw.biometricEnabled && raw.biometricCredentialId),
    colorTag: raw.colorTag || colorTags[idx % colorTags.length],
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

function getSavedTheme(): 'dark' | 'light' {
  try {
    const t = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
    return t === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function normalizeDatabase(raw: Partial<FinanceDatabase> | null): FinanceDatabase {
  const savedTheme = getSavedTheme();
  const base = createEmptyDatabase(savedTheme);
  if (!raw || typeof raw !== 'object') return base;

  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : undefined;
  const theme: 'dark' | 'light' =
    rawSettings?.theme === 'light' || rawSettings?.theme === 'dark'
      ? rawSettings.theme
      : savedTheme;

  const isPreV7 = (raw.version ?? 0) < 7;
  const rawProfilesList = Array.isArray(raw.profiles) ? raw.profiles : [];
  const filteredRawProfiles = isPreV7
    ? rawProfilesList.filter((p) => {
        const pid = p?.id;
        const pname = (p?.nombre ?? '').trim().toLowerCase();
        // Remove previously auto-seeded Diego, Ariday & untouched demo profiles on v6 -> v7 cleanup
        if (pid === DEFAULT_PROFILE_IDS.diego || pid === DEFAULT_PROFILE_IDS.ariday) return false;
        if (pname === 'diego' || pname === 'ariday') return false;
        if (
          pid === DEFAULT_PROFILE_IDS.amigo &&
          (p?.email === 'mateo@kux.app' || pname === 'mateo (amigo)' || pname === 'carlos (familiar)')
        ) {
          return false;
        }
        return true;
      })
    : rawProfilesList;

  const profiles: FamilyProfile[] = filteredRawProfiles.map((p, idx) =>
    normalizeProfile(p, idx, theme)
  );

  // If v6 -> v7 cleanup removed all demo accounts and the user had not created any real account yet,
  // reset to a clean empty database so they start fresh on Crear Cuenta.
  if (isPreV7 && profiles.length === 0) {
    return createEmptyDatabase(theme);
  }

  const defaultOwnerId = profiles[0]?.id ?? '';

  const selectedMonth =
    typeof rawSettings?.selectedMonth === 'number' &&
    rawSettings.selectedMonth >= 0 &&
    rawSettings.selectedMonth <= 11
      ? rawSettings.selectedMonth
      : base.settings.selectedMonth;

  const periodMode =
    rawSettings?.periodMode === 'annual' || rawSettings?.periodMode === 'monthly'
      ? rawSettings.periodMode
      : base.settings.periodMode;

  // Migrate existing accounts/transactions/plans/automations without ownerId -> first profile
  const accounts = Array.isArray(raw.accounts)
    ? raw.accounts.map((acc) => {
        const withOwner = {
          ...acc,
          ownerId: acc.ownerId || defaultOwnerId,
        };
        if (withOwner.type === 'investment' && !withOwner.yieldType) {
          return { ...withOwner, yieldType: 'fixed' as const };
        }
        return withOwner;
      })
    : [];

  const accountOwnerLookup = new Map(accounts.map((a) => [a.id, a.ownerId || defaultOwnerId]));

  const transactions = Array.isArray(raw.transactions)
    ? raw.transactions.map((tx) => ({
        ...tx,
        ownerId: tx.ownerId || accountOwnerLookup.get(tx.accountId) || defaultOwnerId,
      }))
    : [];

  const installmentPlans = Array.isArray(raw.installmentPlans)
    ? raw.installmentPlans.map((plan) => ({
        ...plan,
        ownerId: plan.ownerId || accountOwnerLookup.get(plan.accountId) || defaultOwnerId,
      }))
    : [];

  const automations = Array.isArray(raw.automations)
    ? raw.automations.map((r) =>
        migrateAutomationRule(
          r as Partial<AutomationRule>,
          accountOwnerLookup.get(r.accountId ?? '') || defaultOwnerId
        )
      )
    : [];

  const bankPromotions = Array.isArray(raw.bankPromotions)
    ? raw.bankPromotions.map((p) => ({
        ...p,
        ownerId:
          p.ownerId ||
          (p.eligibleCardId ? accountOwnerLookup.get(p.eligibleCardId) : undefined) ||
          defaultOwnerId,
      }))
    : [];

  const activeProfileId =
    rawSettings?.activeProfileId && profiles.some((p) => p.id === rawSettings.activeProfileId)
      ? rawSettings.activeProfileId
      : defaultOwnerId;

  let viewScope: ViewScope = { mode: 'all' };
  if (rawSettings?.viewScope) {
    if (
      rawSettings.viewScope.mode === 'individual' &&
      rawSettings.viewScope.profileId &&
      profiles.some((p) => p.id === rawSettings.viewScope?.profileId)
    ) {
      viewScope = { mode: 'individual', profileId: rawSettings.viewScope.profileId };
    } else if (rawSettings.viewScope.mode === 'couple') {
      viewScope = { mode: 'couple' };
    }
  }

  const physicalAssets = Array.isArray(raw.physicalAssets)
    ? raw.physicalAssets.map((asset) => ({
        ...asset,
        ownerId: asset.ownerId || defaultOwnerId,
      }))
    : [];

  const profileIdSet = new Set(profiles.map((p) => p.id));

  const circleLinks: CircleLink[] = Array.isArray(raw.circleLinks)
    ? raw.circleLinks
        .filter(
          (l) =>
            l &&
            typeof l.fromProfileId === 'string' &&
            typeof l.toProfileId === 'string' &&
            l.fromProfileId !== l.toProfileId &&
            profileIdSet.has(l.fromProfileId) &&
            profileIdSet.has(l.toProfileId)
        )
        .map((l) => ({
          ...l,
          relationship:
            l.relationship === 'partner' || l.relationship === 'family' || l.relationship === 'friend'
              ? l.relationship
              : 'family',
          customLabel: typeof l.customLabel === 'string' && l.customLabel.trim() ? l.customLabel.trim() : undefined,
          canViewFinances: l.relationship === 'friend' ? false : Boolean(l.canViewFinances),
        }))
    : [];

  const transferNotices: TransferNotice[] = Array.isArray(raw.transferNotices)
    ? raw.transferNotices.filter(
        (n) =>
          n &&
          typeof n.id === 'string' &&
          profileIdSet.has(n.fromProfileId) &&
          profileIdSet.has(n.toProfileId)
      )
    : [];

  const splitBills: SplitBill[] = Array.isArray(raw.splitBills)
    ? raw.splitBills.map((sb) => ({
        ...sb,
        ownerId: sb.ownerId || defaultOwnerId,
      }))
    : [];

  return {
    version: 7,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    profiles,
    circleLinks,
    transferNotices,
    splitBills,
    accounts,
    transactions,
    installmentPlans,
    physicalAssets,
    categories: ensureSystemCategories(
      Array.isArray(raw.categories) && raw.categories.length > 0 ? raw.categories : base.categories
    ),
    automations,
    automationOccurrences: Array.isArray(raw.automationOccurrences)
      ? raw.automationOccurrences
      : [],
    holidays:
      Array.isArray(raw.holidays) && raw.holidays.length > 0 ? raw.holidays : base.holidays,
    bankPromotions,
    exchangeRates: {
      ...DEFAULT_EXCHANGE_RATES,
      ...(raw.exchangeRates && typeof raw.exchangeRates === 'object' ? raw.exchangeRates : {}),
      MXN: 1,
    },
    settings: {
      ...base.settings,
      ...rawSettings,
      theme,
      selectedMonth,
      periodMode,
      activeProfileId,
      viewScope,
      requireLockOnStart: rawSettings?.requireLockOnStart !== false,
      webNotificationsEnabled: Boolean(rawSettings?.webNotificationsEnabled),
    },
  };
}

/**
 * Clean async/await storage repository ready to swap/sync with Supabase later
 * without changing UI components.
 */
export const storageRepository = {
  async load(): Promise<FinanceDatabase> {
    // 1. Try KUX IndexedDB
    const kuxIdb = await readFromIDB(DB_NAME);
    if (kuxIdb) {
      const normalized = normalizeDatabase(kuxIdb);
      if ((kuxIdb.version ?? 0) < 7) {
        await this.save(normalized);
      }
      return normalized;
    }

    // 2. Try KUX localStorage
    try {
      const rawKuxLS = localStorage.getItem(LS_PRIMARY_KEY);
      if (rawKuxLS) {
        const parsed = JSON.parse(rawKuxLS) as Partial<FinanceDatabase>;
        const normalized = normalizeDatabase(parsed);
        await this.save(normalized);
        return normalized;
      }
    } catch {
      // ignore corrupted storage
    }

    // 3. Migrate seamlessly from legacy Finanzas 360 IndexedDB or localStorage
    const legacyIdb = await readFromIDB(LEGACY_DB_NAME);
    if (legacyIdb) {
      const migrated = normalizeDatabase(legacyIdb);
      await this.save(migrated);
      return migrated;
    }

    try {
      const rawLegacyLS = localStorage.getItem(LS_LEGACY_KEY);
      if (rawLegacyLS) {
        const parsed = JSON.parse(rawLegacyLS) as Partial<FinanceDatabase>;
        const migrated = normalizeDatabase(parsed);
        await this.save(migrated);
        return migrated;
      }
    } catch {
      // ignore corrupted storage
    }

    // 4. First-ever launch: start clean with no preloaded accounts so user registers their own account
    const initialEmpty = createEmptyDatabase(getSavedTheme());
    await this.save(initialEmpty);
    return initialEmpty;
  },

  async save(db: FinanceDatabase): Promise<void> {
    const payload: FinanceDatabase = {
      ...db,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(LS_PRIMARY_KEY, JSON.stringify(payload));
      localStorage.setItem(THEME_KEY, payload.settings.theme);
    } catch {
      // If quota exceeded in localStorage (e.g., many high-res assets), IndexedDB still persists cleanly
    }
    await writeToIDB(payload);
  },

  async clear(
    theme: 'dark' | 'light' = 'dark',
    preserveProfiles?: FamilyProfile[]
  ): Promise<FinanceDatabase> {
    const empty = createEmptyDatabase(theme, preserveProfiles);
    await this.save(empty);
    return empty;
  },

  exportJSON(db: FinanceDatabase): string {
    return JSON.stringify(
      {
        app: 'KUX',
        exportedAt: new Date().toISOString(),
        schemaVersion: db.version,
        data: db,
      },
      null,
      2
    );
  },

  parseBackupJSON(jsonString: string): FinanceDatabase {
    const parsed = JSON.parse(jsonString);
    const candidate = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (
      !candidate ||
      !Array.isArray(candidate.accounts) ||
      !Array.isArray(candidate.transactions)
    ) {
      throw new Error(
        'El archivo JSON no tiene una estructura válida de respaldo de KUX (faltan cuentas o movimientos).'
      );
    }
    return normalizeDatabase(candidate);
  },
};
