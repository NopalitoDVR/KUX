import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Account,
  AnnualFeeCycleStatus,
  AuthProviderKind,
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
  InitialMsiDraft,
  InstallmentPlan,
  InvestmentAccount,
  NavigationRoute,
  PeriodMode,
  PhysicalAsset,
  PromotionReconciliationStatus,
  SplitBill,
  Transaction,
  TransferNotice,
  TransferNoticeKind,
  ViewScope,
} from '../types/finance';
import { createEmptyDatabase, storageRepository } from '../services/storage';
import { buildDemoDatabase } from '../services/demoData';
import {
  calculateHistoricalMovementPreview,
  computeFirstChargeDateForCard,
  createInstallmentPlan,
  createPreExistingMsiPlan,
  formatPayUntilLabel,
} from '../engine/installments';
import { computeAccountBalanceMXN } from '../engine/accounting';
import {
  computeDashboardMetrics,
  DashboardMetrics,
  filterDatabaseByViewScope,
  getFinanceVisibleProfileIds,
  getVisibleOwnerIds,
} from '../engine/analytics';
import { generateLinkCode, normalizeLinkCode } from '../utils/linkCode';
import { triggerWebNotification } from '../services/notifications';
import {
  applyKuxAccentTheme,
  getActiveChartColors,
  KuxChartColors,
} from '../utils/themeEngine';
import {
  computeAutomationAlerts,
  makeOccurrenceId,
  ResolvedOccurrence,
  resolveOccurrencesInRange,
} from '../engine/automations';
import {
  addDaysISO,
  applyBusinessDayRule,
  buildActiveHolidaySet,
  generateOfficialMexicoHolidaysForYear,
  getMexicoCityTodayISO,
} from '../engine/businessDays';
import { addMonthsISO, formatMXN, generateId, getTodayISO, round2 } from '../utils/format';
import {
  createCategoryFromImportName,
  ImportAccountDraft,
  ImportTransactionDraft,
} from '../services/excelService';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';
import { authenticateBiometricForProfile } from '../services/biometrics';
import {
  DeviceProfileEntry,
  loadDeviceProfiles,
  rememberDeviceProfile,
  removeRememberedDeviceProfile,
} from '../services/deviceProfiles';
import {
  createOrUpdateConnectionRemote,
  deleteConnectionRemote,
  extractUserVaultPayload,
  findProfileByLinkCodeRemote,
  generateUuid,
  getSupabaseSession,
  hydrateCloudWorkspace,
  insertNotificationRemote,
  isUuid,
  signInManualWithSupabase,
  signInWithGoogleSupabase,
  signOutSupabase,
  signUpManualWithSupabase,
  updateConnectionPermissionRemote,
  updateNotificationStatusRemote,
  updateSupabaseAuthPin,
  upsertFinancialVaultRemote,
  upsertProfileRow,
} from '../services/supabaseSync';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'error' | 'info';
}

export interface LinkedCircleContact {
  link: CircleLink;
  profile: FamilyProfile;
}

export interface UpcomingCardDueAlert {
  accountId: string;
  cardName: string;
  bank: string;
  dueDate: string;
  daysUntilDue: number;
  paymentDueMXN: number;
  usedBalanceMXN: number;
}

export interface RegisterAccountInput {
  nombre: string;
  fechaNacimiento: string;
  email: string;
  celular?: string;
  pin: string;
  password?: string;
  authProvider: AuthProviderKind;
  temaColor?: FamilyProfile['temaColor'];
}

export type CloudSyncState = 'local' | 'idle' | 'syncing' | 'synced' | 'error';

export interface PendingGoogleAuthUser {
  id: string;
  email: string;
  fullName: string;
}

export interface RegisterAccountResult {
  ok: boolean;
  profile?: FamilyProfile;
  needsEmailConfirmation?: boolean;
  message?: string;
}

interface FinanceContextValue {
  /** View-scoped database (filtered by authorized circle & active scope) */
  db: FinanceDatabase;
  /** Full local database (all profiles & circle records, used for backups & Profiles/Circle module) */
  rawDb: FinanceDatabase;
  loading: boolean;
  activeRoute: NavigationRoute;
  setActiveRoute: (route: NavigationRoute) => void;
  metrics: DashboardMetrics;
  availableYears: number[];
  automationAlerts: ResolvedOccurrence[];
  upcomingCardDueAlerts: UpcomingCardDueAlert[];
  pendingTransferNotices: TransferNotice[];
  sentTransferNotices: TransferNotice[];
  totalNotificationsCount: number;
  toast: ToastMessage | null;
  notify: (text: string, tone?: 'success' | 'error' | 'info') => void;

  // Supabase Hybrid Cloud State & Auth Actions
  supabaseConfigured: boolean;
  cloudSessionUserId: string | null;
  cloudSyncState: CloudSyncState;
  pendingGoogleAuthUser: PendingGoogleAuthUser | null;
  signInWithEmailPassword: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; message?: string }>;
  signInWithGoogleOAuth: () => Promise<{ ok: boolean; message?: string }>;
  completeGoogleProfileSetup: (input: {
    fullName: string;
    email: string;
    birthDate: string;
    phone?: string;
    pin: string;
  }) => Promise<RegisterAccountResult>;
  signOutCloudSession: () => Promise<void>;
  refreshCloudData: () => Promise<void>;

  // Family Profiles, Circle Permissions, View Scope & Lock Security
  activeProfile: FamilyProfile;
  profileMap: Map<string, FamilyProfile>;
  linkedCircleContacts: LinkedCircleContact[];
  financeVisibleProfiles: FamilyProfile[];
  viewScope: ViewScope;
  setViewScope: (scope: ViewScope) => void;
  visibleOwnerIds: Set<string>;
  activeChartColors: KuxChartColors;
  isLocked: boolean;
  deviceProfiles: DeviceProfileEntry[];
  unlockProfile: (profileId: string) => void;
  unlockDeviceProfileWithPin: (
    profileId: string,
    pin: string
  ) => Promise<{ ok: boolean; message?: string }>;
  unlockDeviceProfileWithBiometrics: (
    profileId: string
  ) => Promise<{ ok: boolean; message?: string }>;
  removeDeviceProfile: (profileId: string) => void;
  lockApp: () => void;
  setRequireLockOnStart: (enabled: boolean) => void;
  setWebNotificationsEnabled: (enabled: boolean) => void;
  registerAccount: (input: RegisterAccountInput) => Promise<RegisterAccountResult>;
  addProfile: (profile: Omit<FamilyProfile, 'id' | 'createdAt'>) => FamilyProfile;
  updateProfile: (profile: FamilyProfile) => void;
  deleteProfile: (profileId: string) => void;

  // Circle Links & Transfer / Charge Notices
  linkProfileByCode: (params: {
    code: string;
    relationship: CircleRelationship;
    customLabel?: string;
    canViewFinances: boolean;
    contactNameIfNew?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  updateCircleLink: (
    linkId: string,
    patch: Partial<Pick<CircleLink, 'relationship' | 'customLabel' | 'canViewFinances'>>
  ) => void;
  removeCircleLink: (linkId: string) => void;
  sendTransferNotice: (params: {
    toProfileId: string;
    kind: TransferNoticeKind;
    amountMXN: number;
    concept: string;
    date?: string;
    splitBillId?: string;
  }) => TransferNotice | null;
  acceptTransferNotice: (noticeId: string, targetAccountId: string) => void;
  rejectTransferNotice: (noticeId: string) => void;

  // Expense Splits (División de Gastos)
  addSplitBill: (bill: Omit<SplitBill, 'id' | 'createdAt' | 'ownerId'>) => SplitBill;
  updateSplitBill: (bill: SplitBill) => void;
  deleteSplitBill: (billId: string) => void;

  // Settings & Global Data Controls
  toggleTheme: () => void;
  setSelectedYear: (year: number) => void;
  setSelectedMonth: (monthIndex0: number) => void;
  setPeriodMode: (mode: PeriodMode) => void;
  updateExchangeRate: (currency: CurrencyCode, rate: number) => void;
  loadDemoData: () => void;
  clearAllData: () => Promise<void>;
  importBackupJSON: (rawJSON: string) => void;
  exportBackupJSON: () => string;

  // Accounts CRUD (credit cards may include initial/existing MSI & movement drafts)
  addAccount: (
    account: Omit<Account, 'id' | 'createdAt'>,
    initialMsiItems?: InitialMsiDraft[]
  ) => Account;
  updateAccount: (
    account: Account,
    initialMsiItems?: InitialMsiDraft[],
    syncMeta?: { managedPlanIds: string[]; managedTransactionIds: string[] }
  ) => void;
  deleteAccount: (accountId: string) => void;
  setCardAnnualFeeStatus: (
    cardId: string,
    billingYear: number,
    status: AnnualFeeCycleStatus
  ) => void;

  // Transactions CRUD
  addTransaction: (
    txInput: Omit<Transaction, 'id' | 'createdAt' | 'installmentPlanId'>
  ) => Transaction;
  updateTransaction: (tx: Transaction) => void;
  deleteTransaction: (txId: string) => void;
  toggleTransactionStatus: (txId: string) => void;

  // Credit Card Payment & Audited Adjustment
  recordCardPayment: (params: {
    fromDebitAccountId: string;
    toCreditCardId: string;
    amountMXN: number;
    date: string;
    notes?: string;
    markCurrentMsiPaid?: boolean;
  }) => void;

  recordAuditedAdjustment: (params: {
    accountId: string;
    direction: 'increase' | 'decrease';
    amountMXN: number;
    date: string;
    reason: string;
  }) => void;

  // Installments
  toggleInstallmentEntryStatus: (planId: string, installmentNumber: number) => void;
  updateInstallmentPlan: (planId: string, draft: InitialMsiDraft) => void;
  deleteInstallmentPlan: (planId: string, deleteLinkedTransaction?: boolean) => void;
  prepayInstallmentPlan: (params: {
    planId: string;
    amountMXN: number;
    liquidateAll?: boolean;
    fromDebitAccountId?: string;
    date: string;
    notes?: string;
  }) => void;

  // Categories
  addCategory: (cat: Omit<Category, 'id'>) => Category;
  updateCategory: (cat: Category) => void;
  deleteCategory: (catId: string) => void;

  // Automations CRUD & Idempotent Occurrences Engine
  addAutomation: (rule: Omit<AutomationRule, 'id'>) => AutomationRule;
  updateAutomation: (rule: AutomationRule) => void;
  deleteAutomation: (ruleId: string) => void;
  confirmOccurrence: (ruleId: string, originalDate: string, customEffectiveDate?: string) => void;
  skipOccurrence: (ruleId: string, originalDate: string) => void;
  moveOccurrence: (ruleId: string, originalDate: string, newEffectiveDate: string) => void;
  resetOccurrence: (ruleId: string, originalDate: string) => void;

  // Mexico Holidays Catalog CRUD
  addHoliday: (holiday: Omit<HolidayEntry, 'id'>) => void;
  updateHoliday: (holiday: HolidayEntry) => void;
  deleteHoliday: (holidayId: string) => void;
  seedOfficialHolidaysForYear: (year: number) => void;

  // Bank Promotions Catalog CRUD & Cashback Reconciliation
  addBankPromotion: (promo: Omit<BankPromotion, 'id' | 'createdAt'>) => BankPromotion;
  updateBankPromotion: (promo: BankPromotion) => void;
  deleteBankPromotion: (promoId: string) => void;
  togglePromotionRegistered: (promoId: string) => void;
  reconcileTransactionPromotion: (
    txId: string,
    params: {
      creditedCashbackMXN: number;
      discountMXN?: number;
      reconciliationStatus: PromotionReconciliationStatus;
      creditedDate?: string;
      reconciliationNotes?: string;
      recordCardCreditTx?: boolean;
    }
  ) => void;

  togglePromotionCredited: (txId: string, credited: boolean) => void;

  // Investments Realized Yield, Variable Valuation & Maturity Workflow
  maturedFixedInvestments: InvestmentAccount[];
  recordInvestmentRealizedYield: (params: {
    investmentAccountId: string;
    amountMXN: number;
    date: string;
    description: string;
    depositToDebitAccountId?: string;
  }) => void;
  updateVariableInvestmentValue: (params: {
    accountId: string;
    currentMarketValueMXN: number;
    units?: number;
    unitPrice?: number;
    valuationDate?: string;
  }) => void;
  reinvestMaturedInvestment: (params: {
    accountId: string;
    newPrincipalMXN: number;
    newAnnualRate: number;
    newMaturityDate: string;
    newTermDays?: number;
  }) => void;
  withdrawMaturedInvestment: (params: {
    accountId: string;
    destinationDebitAccountId: string;
    totalWithdrawMXN: number;
    realizedYieldMXN: number;
    date?: string;
  }) => void;

  // Physical Assets (Bienes y Activos) CRUD
  addPhysicalAsset: (asset: Omit<PhysicalAsset, 'id' | 'createdAt'>) => PhysicalAsset;
  updatePhysicalAsset: (asset: PhysicalAsset) => void;
  deletePhysicalAsset: (assetId: string) => void;

  // Bulk atomic Excel import (only after user preview & confirmation)
  importExcelTransactions: (drafts: ImportTransactionDraft[]) => number;
  importExcelAccounts: (drafts: ImportAccountDraft[]) => number;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

const SESSION_LAST_ACTIVITY_KEY = 'kux_last_activity';
const SESSION_ACTIVE_KEY = 'kux_active_session';
const OAUTH_PENDING_KEY = 'kux_oauth_pending';
const SESSION_INACTIVITY_LIMIT_MS = 10 * 60 * 1000; // 10 minutos (600,000 ms)
const ACTIVITY_THROTTLE_MS = 15 * 1000; // 15 segundos
const OAUTH_PENDING_WINDOW_MS = 5 * 60 * 1000;

interface PersistedSessionState {
  active: true;
  profileId: string;
  mode: 'cloud' | 'local';
}

function readPersistedSessionRaw(): {
  session: PersistedSessionState | null;
  lastActivity: number | null;
} {
  try {
    const rawSession = localStorage.getItem(SESSION_ACTIVE_KEY);
    const rawLast = localStorage.getItem(SESSION_LAST_ACTIVITY_KEY);
    const lastActivity = rawLast !== null ? Number(rawLast) : null;
    if (!rawSession) {
      return {
        session: null,
        lastActivity: lastActivity !== null && Number.isFinite(lastActivity) ? lastActivity : null,
      };
    }
    const parsed = JSON.parse(rawSession) as Partial<PersistedSessionState>;
    if (
      parsed &&
      parsed.active === true &&
      typeof parsed.profileId === 'string' &&
      parsed.profileId.length > 0 &&
      (parsed.mode === 'cloud' || parsed.mode === 'local')
    ) {
      return {
        session: {
          active: true,
          profileId: parsed.profileId,
          mode: parsed.mode,
        },
        lastActivity: lastActivity !== null && Number.isFinite(lastActivity) ? lastActivity : null,
      };
    }
    return { session: null, lastActivity: null };
  } catch {
    return { session: null, lastActivity: null };
  }
}

function readValidActiveSession(): PersistedSessionState | null {
  const { session, lastActivity } = readPersistedSessionRaw();
  if (!session || lastActivity === null) return null;
  if (Date.now() - lastActivity >= SESSION_INACTIVITY_LIMIT_MS) return null;
  return session;
}

function markSessionActive(profileId: string, mode: 'cloud' | 'local'): void {
  try {
    const payload: PersistedSessionState = { active: true, profileId, mode };
    localStorage.setItem(SESSION_ACTIVE_KEY, JSON.stringify(payload));
    localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota / private mode issues
  }
}

function touchLastActivity(timestamp = Date.now()): void {
  try {
    localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(timestamp));
  } catch {
    // Ignore storage issues
  }
}

function clearPersistedSession(): void {
  try {
    localStorage.removeItem(SESSION_ACTIVE_KEY);
    localStorage.removeItem(SESSION_LAST_ACTIVITY_KEY);
  } catch {
    // Ignore storage issues
  }
}

function consumeFreshOAuthReturnFlag(): boolean {
  try {
    const raw = sessionStorage.getItem(OAUTH_PENDING_KEY);
    if (!raw) return false;
    sessionStorage.removeItem(OAUTH_PENDING_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < OAUTH_PENDING_WINDOW_MS;
  } catch {
    return false;
  }
}

export const FinanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [rawDb, setRawDb] = useState<FinanceDatabase>(() => createEmptyDatabase('dark'));
  const [loading, setLoading] = useState(true);
  const [isLocked, setIsLocked] = useState<boolean>(() => !readValidActiveSession());
  const [deviceProfiles, setDeviceProfiles] = useState<DeviceProfileEntry[]>(() =>
    loadDeviceProfiles()
  );
  const [activeRoute, setActiveRoute] = useState<NavigationRoute>('dashboard');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Supabase hybrid state
  const [cloudSessionUserId, setCloudSessionUserId] = useState<string | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(
    isSupabaseConfigured ? 'idle' : 'local'
  );
  const [pendingGoogleAuthUser, setPendingGoogleAuthUser] =
    useState<PendingGoogleAuthUser | null>(null);

  const persistDeviceProfile = useCallback(
    (profile: FamilyProfile, options?: { explicitBiometricUpdate?: boolean }) => {
      const next = rememberDeviceProfile(profile, options);
      setDeviceProfiles(next);
    },
    []
  );

  const removeDeviceProfile = useCallback((profileId: string) => {
    const next = removeRememberedDeviceProfile(profileId);
    setDeviceProfiles(next);
  }, []);

  const rawDbRef = useRef<FinanceDatabase>(rawDb);
  rawDbRef.current = rawDb;
  const cloudSessionUserIdRef = useRef<string | null>(cloudSessionUserId);
  cloudSessionUserIdRef.current = cloudSessionUserId;
  const vaultDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = generateId('toast');
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4200);
  }, []);

  const scheduleVaultSync = useCallback((nextDb: FinanceDatabase, explicitUserId?: string) => {
    const uid = explicitUserId ?? cloudSessionUserIdRef.current;
    if (!isSupabaseConfigured || !uid || !isUuid(uid)) return;

    if (vaultDebounceRef.current) {
      clearTimeout(vaultDebounceRef.current);
    }
    setCloudSyncState('syncing');
    vaultDebounceRef.current = setTimeout(async () => {
      const payload = extractUserVaultPayload(nextDb, uid);
      const res = await upsertFinancialVaultRemote(uid, payload);
      setCloudSyncState(res.ok ? 'synced' : 'error');
    }, 800);
  }, []);

  useEffect(() => {
    return () => {
      if (vaultDebounceRef.current) {
        clearTimeout(vaultDebounceRef.current);
      }
    };
  }, []);

  const performFullSignOut = useCallback(
    async (message?: string) => {
      // Preserve the current device profile & linked WebAuthn credential before clearing the active session
      const currentOwnerId =
        cloudSessionUserIdRef.current || rawDbRef.current.settings.activeProfileId;
      const currentOwnerProfile = rawDbRef.current.profiles.find(
        (p) => p.id === currentOwnerId && p.rol !== 'Miembro'
      );
      if (currentOwnerProfile) {
        persistDeviceProfile(currentOwnerProfile);
      }

      clearPersistedSession();
      await signOutSupabase();
      setCloudSessionUserId(null);
      cloudSessionUserIdRef.current = null;
      setPendingGoogleAuthUser(null);
      setCloudSyncState(isSupabaseConfigured ? 'idle' : 'local');
      setIsLocked(true);
      if (message) {
        notify(message, 'info');
      }
    },
    [notify, persistDeviceProfile]
  );

  // Track user interaction (throttled every 15s) and enforce 10-minute inactivity auto-logout
  useEffect(() => {
    if (isLocked) return;

    // Ensure last activity timestamp exists as soon as session is unlocked
    const { lastActivity } = readPersistedSessionRaw();
    const initialNow = Date.now();
    if (lastActivity === null || initialNow - lastActivity >= SESSION_INACTIVITY_LIMIT_MS) {
      touchLastActivity(initialNow);
    }

    let lastThrottledWrite = lastActivity ?? initialNow;

    const handleUserActivity = () => {
      const now = Date.now();
      if (now - lastThrottledWrite >= ACTIVITY_THROTTLE_MS) {
        lastThrottledWrite = now;
        touchLastActivity(now);
      }
    };

    const checkInactivity = () => {
      const { session, lastActivity: storedTs } = readPersistedSessionRaw();
      if (!session || storedTs === null || Date.now() - storedTs >= SESSION_INACTIVITY_LIMIT_MS) {
        void performFullSignOut('Tu sesión se cerró automáticamente tras 10 minutos de inactividad.');
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
    ];
    for (const ev of events) {
      window.addEventListener(ev, handleUserActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const intervalId = window.setInterval(checkInactivity, ACTIVITY_THROTTLE_MS);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, handleUserActivity);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [isLocked, performFullSignOut]);

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      const loaded = await storageRepository.load();
      if (!mounted) return;

      // Seed kux_device_profiles once for existing users on this device (excluding linked circle members)
      if (loadDeviceProfiles().length === 0 && loaded.profiles.length > 0) {
        const ownProfiles = loaded.profiles.filter(
          (p) => p.rol === 'Admin' || p.id === loaded.settings.activeProfileId
        );
        for (const ownProf of ownProfiles) {
          persistDeviceProfile(ownProf);
        }
      }

      const validPersisted = readValidActiveSession();

      if (!isSupabaseConfigured || !supabase) {
        if (
          validPersisted &&
          validPersisted.mode === 'local' &&
          loaded.profiles.some((p) => p.id === validPersisted.profileId)
        ) {
          const syncedLoaded: FinanceDatabase =
            loaded.settings.activeProfileId === validPersisted.profileId
              ? loaded
              : {
                  ...loaded,
                  settings: {
                    ...loaded.settings,
                    activeProfileId: validPersisted.profileId,
                  },
                };
          touchLastActivity();
          setRawDb(syncedLoaded);
          setIsLocked(false);
        } else {
          clearPersistedSession();
          setRawDb(loaded);
          setIsLocked(true);
        }
        setLoading(false);
        return;
      }

      const session = await getSupabaseSession();
      if (!mounted) return;

      const isFreshOAuthReturn = consumeFreshOAuthReturnFlag();

      if (session?.user) {
        const isStillActiveSession =
          (validPersisted &&
            validPersisted.mode === 'cloud' &&
            validPersisted.profileId === session.user.id) ||
          isFreshOAuthReturn;

        if (!isStillActiveSession) {
          // Session expired (>= 10 min inactivity) or was never actively unlocked
          clearPersistedSession();
          await signOutSupabase();
          if (!mounted) return;
          setCloudSessionUserId(null);
          cloudSessionUserIdRef.current = null;
          setRawDb(loaded);
          setCloudSyncState('idle');
          setIsLocked(true);
          setLoading(false);
          return;
        }

        setCloudSessionUserId(session.user.id);
        cloudSessionUserIdRef.current = session.user.id;
        setCloudSyncState('syncing');
        const hydrated = await hydrateCloudWorkspace(session.user, loaded);
        if (!mounted) return;

        if (!hydrated.profileExists) {
          const metaName =
            (session.user.user_metadata?.full_name as string | undefined) ||
            (session.user.user_metadata?.name as string | undefined) ||
            session.user.email?.split('@')[0] ||
            'Usuario KUX';
          setPendingGoogleAuthUser({
            id: session.user.id,
            email: session.user.email ?? '',
            fullName: metaName,
          });
          setRawDb(loaded);
          setCloudSyncState('idle');
          setIsLocked(true);
          setLoading(false);
          return;
        }

        if (hydrated.db) {
          if (hydrated.ownProfile) {
            persistDeviceProfile(hydrated.ownProfile);
          }
          markSessionActive(session.user.id, 'cloud');
          setRawDb(hydrated.db);
          void storageRepository.save(hydrated.db);
          setCloudSyncState('synced');
          setIsLocked(false);
          setLoading(false);
          return;
        }
      }

      // No active Supabase session yet
      clearPersistedSession();
      setRawDb(loaded);
      setCloudSyncState('idle');
      setIsLocked(true);
      setLoading(false);
    };

    void bootstrap();

    if (!isSupabaseConfigured || !supabase) {
      return () => {
        mounted = false;
      };
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        clearPersistedSession();
        setCloudSessionUserId(null);
        cloudSessionUserIdRef.current = null;
        setPendingGoogleAuthUser(null);
        setCloudSyncState('idle');
        setIsLocked(true);
        return;
      }

      if (event === 'SIGNED_IN' && session.user.id !== cloudSessionUserIdRef.current) {
        setCloudSessionUserId(session.user.id);
        cloudSessionUserIdRef.current = session.user.id;
        void hydrateCloudWorkspace(session.user, rawDbRef.current).then((hydrated) => {
          if (!mounted) return;
          if (!hydrated.profileExists) {
            const metaName =
              (session.user.user_metadata?.full_name as string | undefined) ||
              (session.user.user_metadata?.name as string | undefined) ||
              session.user.email?.split('@')[0] ||
              'Usuario KUX';
            setPendingGoogleAuthUser({
              id: session.user.id,
              email: session.user.email ?? '',
              fullName: metaName,
            });
            setIsLocked(true);
          } else if (hydrated.db) {
            if (hydrated.ownProfile) {
              persistDeviceProfile(hydrated.ownProfile);
            }
            markSessionActive(session.user.id, 'cloud');
            setPendingGoogleAuthUser(null);
            setRawDb(hydrated.db);
            void storageRepository.save(hydrated.db);
            setCloudSyncState('synced');
            setIsLocked(false);
          }
        });
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const activeProfile = useMemo<FamilyProfile>(() => {
    const found = rawDb.profiles.find((p) => p.id === rawDb.settings.activeProfileId);
    if (found) return found;
    if (rawDb.profiles[0]) return rawDb.profiles[0];
    return {
      id: 'prof_default',
      nombre: 'Principal',
      grupo: 'Personal',
      rol: 'Admin',
      pin: '1234',
      temaColor: 'emerald',
      modoOscuro: rawDb.settings.theme,
      fondoPantalla: { type: 'preset', value: 'none', opacity: 0.25, blur: 4 },
      colorTag: '#10B981',
      createdAt: new Date().toISOString(),
    };
  }, [rawDb.profiles, rawDb.settings.activeProfileId, rawDb.settings.theme]);

  const profileMap = useMemo(() => {
    const map = new Map<string, FamilyProfile>();
    for (const p of rawDb.profiles) {
      map.set(p.id, p);
    }
    return map;
  }, [rawDb.profiles]);

  const financeVisibleProfileIds = useMemo(
    () => getFinanceVisibleProfileIds(rawDb.profiles, activeProfile.id, rawDb.circleLinks),
    [rawDb.profiles, activeProfile.id, rawDb.circleLinks]
  );

  const financeVisibleProfiles = useMemo(
    () => rawDb.profiles.filter((p) => financeVisibleProfileIds.has(p.id)),
    [rawDb.profiles, financeVisibleProfileIds]
  );

  const linkedCircleContacts = useMemo<LinkedCircleContact[]>(() => {
    const contacts: LinkedCircleContact[] = [];
    for (const link of rawDb.circleLinks ?? []) {
      let otherId: string | null = null;
      if (link.fromProfileId === activeProfile.id) otherId = link.toProfileId;
      else if (link.toProfileId === activeProfile.id) otherId = link.fromProfileId;
      if (!otherId) continue;
      const otherProfile = profileMap.get(otherId);
      if (!otherProfile) continue;
      contacts.push({ link, profile: otherProfile });
    }
    return contacts;
  }, [rawDb.circleLinks, activeProfile.id, profileMap]);

  const viewScope = useMemo<ViewScope>(() => {
    const scope = rawDb.settings.viewScope ?? { mode: 'all' };
    if (scope.mode === 'individual') {
      if (!scope.profileId || !financeVisibleProfileIds.has(scope.profileId)) {
        return { mode: 'individual', profileId: activeProfile.id };
      }
    }
    return scope;
  }, [rawDb.settings.viewScope, financeVisibleProfileIds, activeProfile.id]);

  const visibleOwnerIds = useMemo(
    () =>
      getVisibleOwnerIds(
        rawDb.profiles,
        viewScope,
        activeProfile.id,
        rawDb.circleLinks
      ),
    [rawDb.profiles, viewScope, activeProfile.id, rawDb.circleLinks]
  );

  const db = useMemo(
    () => filterDatabaseByViewScope(rawDb, viewScope, activeProfile.id),
    [rawDb, viewScope, activeProfile.id]
  );

  const defaultOwnerId = useMemo(
    () =>
      viewScope.mode === 'individual' && viewScope.profileId
        ? viewScope.profileId
        : activeProfile.id,
    [viewScope, activeProfile.id]
  );

  const activeChartColors = useMemo(
    () => getActiveChartColors(activeProfile.temaColor, rawDb.settings.theme),
    [activeProfile.temaColor, rawDb.settings.theme]
  );

  useEffect(() => {
    if (rawDb.settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    applyKuxAccentTheme(activeProfile.temaColor, rawDb.settings.theme);
  }, [rawDb.settings.theme, activeProfile.temaColor]);

  const commit = useCallback(
    (updater: (prev: FinanceDatabase) => FinanceDatabase) => {
      setRawDb((prev) => {
        const next = updater(prev);
        void storageRepository.save(next);
        scheduleVaultSync(next);
        return next;
      });
    },
    [scheduleVaultSync]
  );

  const refreshCloudData = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const session = await getSupabaseSession();
    if (!session?.user) return;
    setCloudSyncState('syncing');
    const hydrated = await hydrateCloudWorkspace(session.user, rawDbRef.current);
    if (hydrated.profileExists && hydrated.db) {
      setRawDb(hydrated.db);
      void storageRepository.save(hydrated.db);
      setCloudSyncState('synced');
    } else {
      setCloudSyncState('idle');
    }
  }, []);

  const signInWithEmailPassword = useCallback(
    async (email: string, pin: string): Promise<{ ok: boolean; message?: string }> => {
      if (!isSupabaseConfigured) {
        return { ok: false, message: 'Supabase no está configurado en este entorno.' };
      }
      if (!/^\d{4}$/.test(pin)) {
        return { ok: false, message: 'Ingresa tu PIN de 4 dígitos.' };
      }
      const res = await signInManualWithSupabase(email, pin);
      if (!res.ok || !res.user) {
        return { ok: false, message: res.message || 'Correo o PIN incorrectos.' };
      }
      setCloudSessionUserId(res.user.id);
      cloudSessionUserIdRef.current = res.user.id;
      setCloudSyncState('syncing');

      const hydrated = await hydrateCloudWorkspace(res.user, rawDbRef.current);
      if (!hydrated.profileExists) {
        const metaName =
          (res.user.user_metadata?.full_name as string | undefined) ||
          res.user.email?.split('@')[0] ||
          'Usuario KUX';
        setPendingGoogleAuthUser({
          id: res.user.id,
          email: res.user.email ?? email.trim(),
          fullName: metaName,
        });
        setCloudSyncState('idle');
        return { ok: true, message: 'Completa tu perfil y PIN para continuar.' };
      }

      if (hydrated.db) {
        if (hydrated.ownProfile) {
          persistDeviceProfile(hydrated.ownProfile);
        }
        setRawDb(hydrated.db);
        void storageRepository.save(hydrated.db);
        setCloudSyncState('synced');
      }
      markSessionActive(res.user.id, 'cloud');
      setPendingGoogleAuthUser(null);
      setIsLocked(false);
      notify(`Sesión sincronizada con Supabase (${hydrated.ownProfile?.nombre ?? email}).`);
      return { ok: true };
    },
    [notify, persistDeviceProfile]
  );

  const signInWithGoogleOAuth = useCallback(async (): Promise<{
    ok: boolean;
    message?: string;
  }> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'Supabase no está configurado en este entorno.' };
    }
    try {
      sessionStorage.setItem(OAUTH_PENDING_KEY, String(Date.now()));
    } catch {
      // Ignore sessionStorage restrictions
    }
    return signInWithGoogleSupabase();
  }, []);

  const completeGoogleProfileSetup = useCallback(
    async (input: {
      fullName: string;
      email: string;
      birthDate: string;
      phone?: string;
      pin: string;
    }): Promise<RegisterAccountResult> => {
      if (!isSupabaseConfigured) {
        return { ok: false, message: 'Supabase no está configurado.' };
      }
      const session = await getSupabaseSession();
      const userId = pendingGoogleAuthUser?.id || session?.user?.id;
      if (!userId) {
        return { ok: false, message: 'No se encontró una sesión activa de Google.' };
      }
      const existingCodes = rawDbRef.current.profiles
        .map((p) => p.linkCode)
        .filter((c): c is string => Boolean(c));
      const linkCode = generateLinkCode(input.fullName, existingCodes);

      const upsertRes = await upsertProfileRow({
        id: userId,
        full_name: input.fullName.trim(),
        email: input.email.trim(),
        phone: input.phone ? input.phone.replace(/\D/g, '').slice(0, 10) : null,
        birth_date: input.birthDate || null,
        pin_code: input.pin,
        link_code: linkCode,
      });

      if (!upsertRes.ok) {
        return {
          ok: false,
          message: upsertRes.message || 'No se pudo guardar tu perfil en Supabase.',
        };
      }

      const created: FamilyProfile = {
        id: userId,
        nombre: input.fullName.trim(),
        grupo: 'Personal',
        rol: 'Admin',
        pin: input.pin,
        isDefaultPin: false,
        email: input.email.trim(),
        celular: input.phone ? input.phone.replace(/\D/g, '').slice(0, 10) : undefined,
        fechaNacimiento: input.birthDate,
        authProvider: 'google',
        linkCode,
        temaColor: 'emerald',
        modoOscuro: rawDbRef.current.settings.theme,
        fondoPantalla: {
          type: 'preset',
          value: 'none',
          opacity: 0.25,
          blur: 4,
        },
        colorTag: '#10B981',
        createdAt: new Date().toISOString(),
      };

      setCloudSessionUserId(userId);
      cloudSessionUserIdRef.current = userId;
      setPendingGoogleAuthUser(null);

      setRawDb((prev) => {
        const filtered = prev.profiles.filter((p) => p.id !== created.id);
        const next: FinanceDatabase = {
          ...prev,
          profiles: [created, ...filtered],
          settings: {
            ...prev.settings,
            activeProfileId: created.id,
            viewScope: { mode: 'individual', profileId: created.id },
          },
        };
        void storageRepository.save(next);
        scheduleVaultSync(next, userId);
        return next;
      });

      if (input.email.trim() && /^\d{4}$/.test(input.pin)) {
        void updateSupabaseAuthPin(input.email.trim(), input.pin);
      }

      persistDeviceProfile(created);
      markSessionActive(userId, 'cloud');
      setIsLocked(false);
      notify(`Cuenta vinculada con Google. Tu código de vínculo es ${linkCode}.`);
      return { ok: true, profile: created };
    },
    [notify, pendingGoogleAuthUser?.id, persistDeviceProfile, scheduleVaultSync]
  );

  const signOutCloudSession = useCallback(async () => {
    await performFullSignOut('Sesión cerrada correctamente.');
  }, [performFullSignOut]);

  const setViewScope = useCallback(
    (scope: ViewScope) => {
      commit((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          viewScope: scope,
        },
      }));
    },
    [commit]
  );

  const unlockProfile = useCallback(
    (profileId: string) => {
      const target =
        rawDbRef.current.profiles.find((p) => p.id === profileId) ?? rawDbRef.current.profiles[0];
      if (!target) return;
      commit((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          activeProfileId: target.id,
          theme: target.modoOscuro ?? prev.settings.theme,
        },
      }));
      persistDeviceProfile(target);
      const mode: 'cloud' | 'local' =
        isSupabaseConfigured && cloudSessionUserIdRef.current === target.id ? 'cloud' : 'local';
      markSessionActive(target.id, mode);
      setIsLocked(false);
    },
    [commit, persistDeviceProfile]
  );

  const unlockDeviceProfileWithPin = useCallback(
    async (profileId: string, pin: string): Promise<{ ok: boolean; message?: string }> => {
      if (!/^\d{4}$/.test(pin)) {
        return { ok: false, message: 'Ingresa tu PIN de 4 dígitos.' };
      }
      const savedEntry = loadDeviceProfiles().find((p) => p.id === profileId);
      const localProfile = rawDbRef.current.profiles.find((p) => p.id === profileId);
      const expectedPin = savedEntry?.pin ?? localProfile?.pin;
      const emailToAuth = savedEntry?.email ?? localProfile?.email;
      const provider = savedEntry?.authProvider ?? localProfile?.authProvider ?? 'manual';

      // Local mode or active cloud session already matches this profile
      if (!isSupabaseConfigured || cloudSessionUserIdRef.current === profileId) {
        if (!expectedPin || pin !== expectedPin) {
          return { ok: false, message: 'PIN incorrecto. Intenta de nuevo.' };
        }
        unlockProfile(profileId);
        return { ok: true };
      }

      // Cloud mode with expired/closed Supabase session -> re-authenticate directly with remembered email + PIN
      if (emailToAuth) {
        const cloudRes = await signInWithEmailPassword(emailToAuth, pin);
        if (cloudRes.ok) {
          return { ok: true };
        }
        // Fallback for legacy Google OAuth accounts whose PIN hasn't been synced as Supabase password yet
        if (provider === 'google' && expectedPin && pin === expectedPin && localProfile) {
          unlockProfile(profileId);
          notify(
            'Sesión desbloqueada en este dispositivo. Usa "Continuar con Google" si deseas sincronizar en la nube.',
            'info'
          );
          return { ok: true };
        }
        return { ok: false, message: 'PIN incorrecto. Intenta de nuevo.' };
      }

      if (expectedPin && pin === expectedPin && localProfile) {
        unlockProfile(profileId);
        return { ok: true };
      }

      return { ok: false, message: 'PIN incorrecto. Intenta de nuevo.' };
    },
    [notify, signInWithEmailPassword, unlockProfile]
  );

  const unlockDeviceProfileWithBiometrics = useCallback(
    async (profileId: string): Promise<{ ok: boolean; message?: string }> => {
      const savedEntry = loadDeviceProfiles().find((p) => p.id === profileId);
      const localProfile = rawDbRef.current.profiles.find((p) => p.id === profileId);
      const biometricCredentialId =
        savedEntry?.biometricCredentialId ?? localProfile?.biometricCredentialId;
      const biometricEnabled = Boolean(
        (savedEntry?.biometricEnabled ?? localProfile?.biometricEnabled) && biometricCredentialId
      );
      const displayName = savedEntry?.nombre ?? localProfile?.nombre ?? 'Usuario KUX';

      const bioRes = await authenticateBiometricForProfile({
        biometricEnabled,
        biometricCredentialId,
      });
      if (!bioRes.ok) {
        return { ok: false, message: bioRes.message };
      }

      if (!isSupabaseConfigured || cloudSessionUserIdRef.current === profileId) {
        unlockProfile(profileId);
        notify(`Sesión desbloqueada con biometría (${displayName}).`, 'success');
        return { ok: true };
      }

      const emailToAuth = savedEntry?.email ?? localProfile?.email;
      const savedPin = savedEntry?.pin ?? localProfile?.pin;
      const provider = savedEntry?.authProvider ?? localProfile?.authProvider ?? 'manual';

      if (emailToAuth && savedPin && /^\d{4}$/.test(savedPin)) {
        const cloudRes = await signInWithEmailPassword(emailToAuth, savedPin);
        if (cloudRes.ok) {
          return { ok: true };
        }
      }

      if (localProfile) {
        unlockProfile(profileId);
        notify(
          provider === 'google'
            ? `Sesión desbloqueada con biometría (${displayName}).`
            : `Sesión desbloqueada con biometría (${displayName}) en modo local.`,
          'success'
        );
        return { ok: true };
      }

      if (provider === 'google') {
        return signInWithGoogleOAuth();
      }

      return {
        ok: false,
        message: 'Biometría verificada, pero ingresa tu PIN para reconectar tu sesión en la nube.',
      };
    },
    [notify, signInWithEmailPassword, signInWithGoogleOAuth, unlockProfile]
  );

  const lockApp = useCallback(() => {
    void performFullSignOut('Sesión cerrada.');
  }, [performFullSignOut]);

  const setRequireLockOnStart = useCallback(
    (enabled: boolean) => {
      commit((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          requireLockOnStart: enabled,
        },
      }));
      notify(
        enabled
          ? 'Pantalla de acceso activada al iniciar KUX.'
          : 'Inicio directo activado (puedes bloquear manualmente en cualquier momento).',
        'info'
      );
    },
    [commit, notify]
  );

  const setWebNotificationsEnabled = useCallback(
    (enabled: boolean) => {
      commit((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          webNotificationsEnabled: enabled,
        },
      }));
    },
    [commit]
  );

  const registerAccount = useCallback(
    async (input: RegisterAccountInput): Promise<RegisterAccountResult> => {
      const themeColors: FamilyProfile['temaColor'][] = ['emerald', 'blue', 'purple', 'rose'];
      const chosenTheme =
        input.temaColor ?? themeColors[rawDbRef.current.profiles.length % themeColors.length];
      const existingCodes = rawDbRef.current.profiles
        .map((p) => p.linkCode)
        .filter((c): c is string => Boolean(c));
      const linkCode = generateLinkCode(input.nombre, existingCodes);
      const swatchMap: Record<FamilyProfile['temaColor'], string> = {
        emerald: '#10B981',
        rose: '#F43F5E',
        blue: '#3B82F6',
        purple: '#8B5CF6',
        neutral: '#71717A',
      };

      // Supabase Real Auth Signup when configured
      if (isSupabaseConfigured && input.authProvider === 'manual') {
        const supaRes = await signUpManualWithSupabase({
          email: input.email.trim(),
          fullName: input.nombre.trim(),
          birthDate: input.fechaNacimiento,
          pinCode: input.pin,
          linkCode,
        });

        if (!supaRes.ok || !supaRes.user) {
          return {
            ok: false,
            message: supaRes.message || 'No se pudo crear la cuenta en Supabase.',
          };
        }

        if (supaRes.needsEmailConfirmation) {
          notify(
            supaRes.message ||
              'Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.',
            'info'
          );
          return {
            ok: true,
            needsEmailConfirmation: true,
            message: supaRes.message,
          };
        }

        const createdCloud: FamilyProfile = {
          id: supaRes.user.id,
          nombre: input.nombre.trim(),
          grupo: 'Personal',
          rol: 'Admin',
          pin: input.pin,
          isDefaultPin: false,
          email: input.email.trim(),
          celular: input.celular ? input.celular.replace(/\D/g, '').slice(0, 10) : undefined,
          fechaNacimiento: input.fechaNacimiento,
          authProvider: 'manual',
          linkCode,
          temaColor: chosenTheme,
          modoOscuro: rawDbRef.current.settings.theme,
          fondoPantalla: {
            type: 'preset',
            value: 'none',
            opacity: 0.25,
            blur: 4,
          },
          colorTag: swatchMap[chosenTheme],
          createdAt: new Date().toISOString(),
        };

        setCloudSessionUserId(supaRes.user.id);
        cloudSessionUserIdRef.current = supaRes.user.id;
        setRawDb((prev) => {
          const next: FinanceDatabase = {
            ...prev,
            profiles: [createdCloud, ...prev.profiles.filter((p) => p.id !== createdCloud.id)],
            settings: {
              ...prev.settings,
              activeProfileId: createdCloud.id,
              viewScope: { mode: 'individual', profileId: createdCloud.id },
            },
          };
          void storageRepository.save(next);
          scheduleVaultSync(next, supaRes.user!.id);
          return next;
        });
        persistDeviceProfile(createdCloud);
        markSessionActive(supaRes.user.id, 'cloud');
        setIsLocked(false);
        notify(`Cuenta sincronizada creada para ${createdCloud.nombre} (${linkCode}).`);
        return { ok: true, profile: createdCloud };
      }

      // Local Mode fallback (no Supabase env vars configured)
      const created: FamilyProfile = {
        id: generateId('prof'),
        nombre: input.nombre.trim(),
        grupo: 'Personal',
        rol: 'Admin',
        pin: input.pin,
        isDefaultPin: false,
        email: input.email.trim(),
        celular: input.celular ? input.celular.replace(/\D/g, '').slice(0, 10) : undefined,
        fechaNacimiento: input.fechaNacimiento,
        authProvider: input.authProvider,
        linkCode,
        temaColor: chosenTheme,
        modoOscuro: rawDbRef.current.settings.theme,
        fondoPantalla: {
          type: 'preset',
          value: 'none',
          opacity: 0.25,
          blur: 4,
        },
        colorTag: swatchMap[chosenTheme],
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        profiles: [...prev.profiles, created],
        settings: {
          ...prev.settings,
          activeProfileId: created.id,
          viewScope: { mode: 'individual', profileId: created.id },
        },
      }));
      persistDeviceProfile(created);
      markSessionActive(created.id, 'local');
      setIsLocked(false);
      notify(`Cuenta creada para ${created.nombre}. Tu código de vínculo es ${linkCode}.`);
      return { ok: true, profile: created };
    },
    [commit, notify, persistDeviceProfile, scheduleVaultSync]
  );

  const addProfile = useCallback(
    (input: Omit<FamilyProfile, 'id' | 'createdAt'>): FamilyProfile => {
      const existingCodes = rawDb.profiles
        .map((p) => p.linkCode)
        .filter((c): c is string => Boolean(c));
      const created: FamilyProfile = {
        ...input,
        linkCode: input.linkCode
          ? normalizeLinkCode(input.linkCode)
          : generateLinkCode(input.nombre, existingCodes),
        id: generateId('prof'),
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        profiles: [...prev.profiles, created],
      }));
      notify(`Integrante "${created.nombre}" agregado a KUX (${created.linkCode}).`);
      return created;
    },
    [commit, notify, rawDb.profiles]
  );

  const updateProfile = useCallback(
    (updated: FamilyProfile) => {
      const prevProfile = rawDbRef.current.profiles.find((p) => p.id === updated.id);
      const pinChanged = Boolean(prevProfile && prevProfile.pin !== updated.pin);
      commit((prev) => {
        const isCurrent = prev.settings.activeProfileId === updated.id;
        return {
          ...prev,
          profiles: prev.profiles.map((p) => (p.id === updated.id ? updated : p)),
          settings: isCurrent
            ? {
                ...prev.settings,
                theme: updated.modoOscuro ?? prev.settings.theme,
              }
            : prev.settings,
        };
      });
      const isDeviceOwned =
        updated.id === rawDbRef.current.settings.activeProfileId ||
        updated.id === cloudSessionUserIdRef.current ||
        loadDeviceProfiles().some((p) => p.id === updated.id);
      if (isDeviceOwned) {
        persistDeviceProfile(updated, { explicitBiometricUpdate: true });
      }
      if (isSupabaseConfigured && cloudSessionUserIdRef.current === updated.id) {
        void upsertProfileRow({
          id: updated.id,
          full_name: updated.nombre,
          email: updated.email ?? null,
          phone: updated.celular ?? null,
          birth_date: updated.fechaNacimiento ?? null,
          pin_code: updated.pin,
          link_code: updated.linkCode ?? null,
        });
        if (pinChanged && updated.email && /^\d{4}$/.test(updated.pin)) {
          void updateSupabaseAuthPin(updated.email, updated.pin);
        }
      }
      notify(`Perfil "${updated.nombre}" actualizado.`);
    },
    [commit, notify, persistDeviceProfile]
  );

  const deleteProfile = useCallback(
    (profileId: string) => {
      let deleted = false;
      commit((prev) => {
        if (prev.profiles.length <= 1) return prev;
        const remaining = prev.profiles.filter((p) => p.id !== profileId);
        const fallbackId = remaining[0].id;
        deleted = true;
        return {
          ...prev,
          profiles: remaining,
          circleLinks: (prev.circleLinks ?? []).filter(
            (l) => l.fromProfileId !== profileId && l.toProfileId !== profileId
          ),
          transferNotices: (prev.transferNotices ?? []).filter(
            (n) => n.fromProfileId !== profileId && n.toProfileId !== profileId
          ),
          accounts: prev.accounts.map((a) =>
            a.ownerId === profileId ? { ...a, ownerId: fallbackId } : a
          ),
          transactions: prev.transactions.map((t) => ({
            ...t,
            ownerId: t.ownerId === profileId ? fallbackId : t.ownerId,
            perfilOrigenId: t.perfilOrigenId === profileId ? fallbackId : t.perfilOrigenId,
            perfilDestinoId: t.perfilDestinoId === profileId ? fallbackId : t.perfilDestinoId,
          })),
          installmentPlans: prev.installmentPlans.map((p) =>
            p.ownerId === profileId ? { ...p, ownerId: fallbackId } : p
          ),
          automations: prev.automations.map((r) =>
            r.ownerId === profileId ? { ...r, ownerId: fallbackId } : r
          ),
          bankPromotions: prev.bankPromotions.map((bp) =>
            bp.ownerId === profileId ? { ...bp, ownerId: fallbackId } : bp
          ),
          physicalAssets: (prev.physicalAssets ?? []).map((pa) =>
            pa.ownerId === profileId ? { ...pa, ownerId: fallbackId } : pa
          ),
          settings: {
            ...prev.settings,
            activeProfileId:
              prev.settings.activeProfileId === profileId
                ? fallbackId
                : prev.settings.activeProfileId,
            viewScope:
              prev.settings.viewScope?.mode === 'individual' &&
              prev.settings.viewScope.profileId === profileId
                ? { mode: 'all' }
                : prev.settings.viewScope,
          },
        };
      });
      if (deleted) {
        notify('Perfil eliminado y sus registros reasignados al titular principal.', 'info');
      } else {
        notify('Debe existir al menos un perfil activo en KUX.', 'error');
      }
    },
    [commit, notify]
  );

  // Circle Links CRUD (Supabase RPC + local fallback)
  const linkProfileByCode = useCallback(
    async (params: {
      code: string;
      relationship: CircleRelationship;
      customLabel?: string;
      canViewFinances: boolean;
      contactNameIfNew?: string;
    }): Promise<{ ok: boolean; message: string }> => {
      const normalized = normalizeLinkCode(params.code);
      if (!normalized || normalized.length < 6) {
        return { ok: false, message: 'Ingresa un código de vínculo válido (ej. KUX-7391-AR).' };
      }

      if (activeProfile.linkCode && normalizeLinkCode(activeProfile.linkCode) === normalized) {
        return { ok: false, message: 'No puedes vincularte con tu propio código.' };
      }

      const effectiveCanView =
        params.relationship === 'friend' ? false : Boolean(params.canViewFinances);
      const cleanCustomLabel = params.customLabel?.trim() || undefined;

      // Cloud mode via Supabase RPC find_profile_by_link_code + connections table
      if (isSupabaseConfigured && cloudSessionUserIdRef.current) {
        const uid = cloudSessionUserIdRef.current;
        const lookup = await findProfileByLinkCodeRemote(normalized);
        if (!lookup.ok || !lookup.profile) {
          return {
            ok: false,
            message: lookup.message || 'No se encontró ningún usuario con ese código en KUX.',
          };
        }
        if (lookup.profile.id === uid) {
          return { ok: false, message: 'No puedes vincularte con tu propio código.' };
        }

        const connRes = await createOrUpdateConnectionRemote({
          requesterId: uid,
          targetId: lookup.profile.id,
          relationship: params.relationship,
          canViewFinances: effectiveCanView,
        });

        if (!connRes.ok) {
          return {
            ok: false,
            message: connRes.message || 'No se pudo registrar el vínculo en Supabase.',
          };
        }

        await refreshCloudData();
        if (cleanCustomLabel) {
          const targetId = lookup.profile.id;
          commit((prev) => ({
            ...prev,
            circleLinks: (prev.circleLinks ?? []).map((l) =>
              (l.fromProfileId === uid && l.toProfileId === targetId) ||
              (l.toProfileId === uid && l.fromProfileId === targetId)
                ? { ...l, customLabel: cleanCustomLabel }
                : l
            ),
          }));
        }
        const msg = `${lookup.profile.full_name} se vinculó a tu círculo en la nube.`;
        notify(msg);
        return { ok: true, message: msg };
      }

      // Local Mode fallback
      const existingTarget = rawDbRef.current.profiles.find(
        (p) => p.linkCode && normalizeLinkCode(p.linkCode) === normalized
      );

      if (existingTarget) {
        const duplicate = (rawDbRef.current.circleLinks ?? []).find(
          (l) =>
            (l.fromProfileId === activeProfile.id && l.toProfileId === existingTarget.id) ||
            (l.toProfileId === activeProfile.id && l.fromProfileId === existingTarget.id)
        );

        if (duplicate) {
          commit((prev) => ({
            ...prev,
            circleLinks: (prev.circleLinks ?? []).map((l) =>
              l.id === duplicate.id
                ? {
                    ...l,
                    relationship: params.relationship,
                    customLabel: cleanCustomLabel ?? l.customLabel,
                    canViewFinances: effectiveCanView,
                  }
                : l
            ),
          }));
          const msg = `Vínculo actualizado con ${existingTarget.nombre}.`;
          notify(msg);
          return { ok: true, message: msg };
        }

        const newLink: CircleLink = {
          id: generateId('link'),
          fromProfileId: activeProfile.id,
          toProfileId: existingTarget.id,
          relationship: params.relationship,
          customLabel: cleanCustomLabel,
          canViewFinances: effectiveCanView,
          createdAt: new Date().toISOString(),
        };

        commit((prev) => ({
          ...prev,
          circleLinks: [...(prev.circleLinks ?? []), newLink],
        }));

        const msg = `${existingTarget.nombre} se agregó a tu círculo.`;
        notify(msg);
        return { ok: true, message: msg };
      }

      const contactName = params.contactNameIfNew?.trim();
      if (!contactName) {
        return {
          ok: false,
          message:
            'No encontramos ese código en cuentas locales. Ingresa un nombre de contacto para agregarlo con ese código.',
        };
      }

      const groupMap: Record<CircleRelationship, FamilyProfile['grupo']> = {
        partner: 'Pareja',
        family: 'Familia',
        friend: 'Amigo',
      };
      const newProfile: FamilyProfile = {
        id: generateId('prof'),
        nombre: contactName,
        grupo:
          cleanCustomLabel === 'Roomie' || cleanCustomLabel === 'Otro'
            ? cleanCustomLabel
            : groupMap[params.relationship],
        rol: 'Miembro',
        pin: '1234',
        isDefaultPin: true,
        linkCode: normalized,
        temaColor:
          params.relationship === 'partner'
            ? 'rose'
            : params.relationship === 'friend'
              ? 'blue'
              : 'purple',
        modoOscuro: rawDbRef.current.settings.theme,
        fondoPantalla: { type: 'preset', value: 'none', opacity: 0.25, blur: 4 },
        colorTag:
          params.relationship === 'partner'
            ? '#F43F5E'
            : params.relationship === 'friend'
              ? '#3B82F6'
              : '#8B5CF6',
        createdAt: new Date().toISOString(),
      };

      const newLink: CircleLink = {
        id: generateId('link'),
        fromProfileId: activeProfile.id,
        toProfileId: newProfile.id,
        relationship: params.relationship,
        customLabel: cleanCustomLabel,
        canViewFinances: effectiveCanView,
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        profiles: [...prev.profiles, newProfile],
        circleLinks: [...(prev.circleLinks ?? []), newLink],
      }));

      const msg = `${contactName} (${normalized}) vinculado a tu círculo.`;
      notify(msg);
      return { ok: true, message: msg };
    },
    [activeProfile.id, activeProfile.linkCode, commit, notify, refreshCloudData]
  );

  const updateCircleLink = useCallback(
    (
      linkId: string,
      patch: Partial<Pick<CircleLink, 'relationship' | 'customLabel' | 'canViewFinances'>>
    ) => {
      const existing = (rawDbRef.current.circleLinks ?? []).find((l) => l.id === linkId);
      const nextCustomLabel =
        patch.customLabel !== undefined ? patch.customLabel.trim() || undefined : undefined;
      commit((prev) => ({
        ...prev,
        circleLinks: (prev.circleLinks ?? []).map((l) => {
          if (l.id !== linkId) return l;
          const nextRel = patch.relationship ?? l.relationship;
          const nextCanView =
            nextRel === 'friend'
              ? false
              : patch.canViewFinances !== undefined
                ? patch.canViewFinances
                : l.canViewFinances;
          const isRequester = l.fromProfileId === activeProfile.id;
          return {
            ...l,
            relationship: nextRel,
            customLabel:
              patch.customLabel !== undefined ? nextCustomLabel : l.customLabel,
            canViewFinances: nextCanView,
            ...(isRequester
              ? { shareFinancesRequester: nextCanView }
              : { shareFinancesTarget: nextCanView }),
          };
        }),
      }));

      if (
        isSupabaseConfigured &&
        cloudSessionUserIdRef.current &&
        existing &&
        (patch.relationship !== undefined || patch.canViewFinances !== undefined)
      ) {
        void updateConnectionPermissionRemote({
          connectionId: linkId,
          currentUserId: cloudSessionUserIdRef.current,
          fromProfileId: existing.fromProfileId,
          relationship: patch.relationship,
          canViewFinances: patch.canViewFinances,
        }).then((res) => {
          if (res.ok) {
            void refreshCloudData();
          }
        });
      }

      notify(
        patch.customLabel !== undefined && patch.canViewFinances === undefined
          ? 'Etiqueta del contacto actualizada.'
          : 'Permisos del vínculo actualizados.'
      );
    },
    [activeProfile.id, commit, notify, refreshCloudData]
  );

  const removeCircleLink = useCallback(
    (linkId: string) => {
      commit((prev) => ({
        ...prev,
        circleLinks: (prev.circleLinks ?? []).filter((l) => l.id !== linkId),
      }));
      if (isSupabaseConfigured && cloudSessionUserIdRef.current) {
        void deleteConnectionRemote(linkId);
      }
      notify('Vínculo eliminado de tu círculo.', 'info');
    },
    [commit, notify]
  );

  // Transfer & Charge Notices between Circle contacts (Friends, Family, Partner)
  const sendTransferNotice = useCallback(
    (params: {
      toProfileId: string;
      kind: TransferNoticeKind;
      amountMXN: number;
      concept: string;
      date?: string;
      splitBillId?: string;
    }): TransferNotice | null => {
      const amount = round2(params.amountMXN);
      if (amount <= 0) {
        notify('El monto debe ser mayor a $0.', 'error');
        return null;
      }
      if (!params.toProfileId || params.toProfileId === activeProfile.id) {
        notify('Selecciona un contacto válido de tu círculo.', 'error');
        return null;
      }
      const target = profileMap.get(params.toProfileId);
      const notice: TransferNotice = {
        id: isSupabaseConfigured ? generateUuid() : generateId('notice'),
        fromProfileId: activeProfile.id,
        toProfileId: params.toProfileId,
        kind: params.kind,
        amountMXN: amount,
        concept:
          params.concept.trim() ||
          (params.kind === 'transfer_sent'
            ? `Te transferí ${formatMXN(amount)}`
            : `Cobro de ${formatMXN(amount)}`),
        date: params.date || getMexicoCityTodayISO(),
        status: 'pending',
        splitBillId: params.splitBillId,
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        transferNotices: [notice, ...(prev.transferNotices ?? [])],
      }));

      if (isSupabaseConfigured && cloudSessionUserIdRef.current) {
        void insertNotificationRemote({
          id: notice.id,
          fromUserId: cloudSessionUserIdRef.current,
          toUserId: params.toProfileId,
          kind: notice.kind,
          amountMXN: notice.amountMXN,
          concept: notice.concept,
          date: notice.date,
          splitBillId: notice.splitBillId,
        }).then((res) => {
          if (!res.ok && res.message) {
            notify(`Aviso guardado localmente (sync pendiente: ${res.message})`, 'info');
          }
        });
      }

      notify(`Aviso enviado a ${target?.nombre ?? 'contacto'} por ${formatMXN(amount)}.`);
      if (rawDb.settings.webNotificationsEnabled) {
        triggerWebNotification(
          'KUX · Aviso enviado',
          `Enviaste una actualización por ${formatMXN(amount)} a ${target?.nombre ?? 'tu contacto'}.`,
          notice.id
        );
      }
      return notice;
    },
    [activeProfile.id, commit, notify, profileMap, rawDb.settings.webNotificationsEnabled]
  );

  const acceptTransferNotice = useCallback(
    (noticeId: string, targetAccountId: string) => {
      const notice = (rawDb.transferNotices ?? []).find((n) => n.id === noticeId);
      if (!notice || notice.status !== 'pending') return;

      const targetAcc = rawDb.accounts.find((a) => a.id === targetAccountId);
      if (!targetAcc) {
        notify('Selecciona una cuenta válida para registrar el movimiento.', 'error');
        return;
      }

      const sender = profileMap.get(notice.fromProfileId);
      const isIncomingMoney = notice.kind === 'transfer_sent';
      const nowISO = new Date().toISOString();
      const txId = generateId('tx');

      const newTx: Transaction = {
        id: txId,
        ownerId: notice.toProfileId,
        type: isIncomingMoney ? 'income' : 'expense',
        description: `${notice.concept} (${sender?.nombre ?? 'Contacto KUX'})`,
        amountOriginal: notice.amountMXN,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: notice.amountMXN,
        date: notice.date || getMexicoCityTodayISO(),
        categoryId: isIncomingMoney ? 'cat-other-inc' : 'cat-dining',
        accountId: targetAcc.id,
        paymentMethod: 'Transferencia SPEI',
        merchant: sender?.nombre ?? 'Círculo KUX',
        notes:
          notice.kind === 'transfer_sent'
            ? `Transferencia confirmada desde el Centro de Notificaciones (enviada por ${sender?.nombre ?? 'contacto'}).`
            : `Pago/división de gastos confirmada desde el Centro de Notificaciones (${sender?.nombre ?? 'contacto'}).`,
        tags: [
          'circulo-kux',
          notice.kind === 'split_charge' ? 'division-gastos' : 'aviso-transferencia',
        ],
        status: 'confirmed',
        createdAt: nowISO,
      };

      commit((prev) => ({
        ...prev,
        transactions: [newTx, ...prev.transactions],
        transferNotices: (prev.transferNotices ?? []).map((n) =>
          n.id === noticeId
            ? {
                ...n,
                status: 'accepted' as const,
                acceptedTransactionId: txId,
                resolvedAt: nowISO,
              }
            : n
        ),
      }));

      if (isSupabaseConfigured && cloudSessionUserIdRef.current) {
        void updateNotificationStatusRemote(
          noticeId,
          cloudSessionUserIdRef.current,
          'accepted'
        );
      }

      notify(
        `Movimiento registrado en ${targetAcc.name} (${isIncomingMoney ? '+' : '-'}${formatMXN(notice.amountMXN)}).`
      );
    },
    [commit, notify, profileMap, rawDb.accounts, rawDb.transferNotices]
  );

  const rejectTransferNotice = useCallback(
    (noticeId: string) => {
      const nowISO = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        transferNotices: (prev.transferNotices ?? []).map((n) =>
          n.id === noticeId
            ? { ...n, status: 'rejected' as const, resolvedAt: nowISO }
            : n
        ),
      }));
      if (isSupabaseConfigured && cloudSessionUserIdRef.current) {
        void updateNotificationStatusRemote(
          noticeId,
          cloudSessionUserIdRef.current,
          'rejected'
        );
      }
      notify('Solicitud rechazada sin afectar tus cuentas.', 'info');
    },
    [commit, notify]
  );

  // Expense Splits (División de Gastos) CRUD
  const addSplitBill = useCallback(
    (input: Omit<SplitBill, 'id' | 'createdAt' | 'ownerId'>): SplitBill => {
      const created: SplitBill = {
        ...input,
        id: generateId('split'),
        ownerId: activeProfile.id,
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        splitBills: [created, ...(prev.splitBills ?? [])],
      }));
      notify(`División "${created.name}" guardada.`);
      return created;
    },
    [activeProfile.id, commit, notify]
  );

  const updateSplitBill = useCallback(
    (bill: SplitBill) => {
      commit((prev) => ({
        ...prev,
        splitBills: (prev.splitBills ?? []).map((b) => (b.id === bill.id ? bill : b)),
      }));
    },
    [commit]
  );

  const deleteSplitBill = useCallback(
    (billId: string) => {
      commit((prev) => ({
        ...prev,
        splitBills: (prev.splitBills ?? []).filter((b) => b.id !== billId),
      }));
      notify('División de gastos eliminada.', 'info');
    },
    [commit, notify]
  );

  const toggleTheme = useCallback(() => {
    commit((prev) => {
      const nextTheme = prev.settings.theme === 'dark' ? 'light' : 'dark';
      return {
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === prev.settings.activeProfileId ? { ...p, modoOscuro: nextTheme } : p
        ),
        settings: {
          ...prev.settings,
          theme: nextTheme,
        },
      };
    });
  }, [commit]);

  const setSelectedYear = useCallback(
    (year: number) => {
      commit((prev) => ({
        ...prev,
        settings: { ...prev.settings, selectedYear: year },
      }));
    },
    [commit]
  );

  const setSelectedMonth = useCallback(
    (monthIndex0: number) => {
      const clamped = Math.max(0, Math.min(11, monthIndex0));
      commit((prev) => ({
        ...prev,
        settings: { ...prev.settings, selectedMonth: clamped },
      }));
    },
    [commit]
  );

  const setPeriodMode = useCallback(
    (mode: PeriodMode) => {
      commit((prev) => ({
        ...prev,
        settings: { ...prev.settings, periodMode: mode },
      }));
    },
    [commit]
  );

  const updateExchangeRate = useCallback(
    (currency: CurrencyCode, rate: number) => {
      if (currency === 'MXN' || rate <= 0) return;
      commit((prev) => ({
        ...prev,
        exchangeRates: {
          ...prev.exchangeRates,
          [currency]: round2(rate),
        },
      }));
      notify(`Tipo de cambio ${currency}/MXN actualizado sin alterar registros históricos.`);
    },
    [commit, notify]
  );

  const loadDemoData = useCallback(() => {
    setRawDb((prev) => {
      const demo = buildDemoDatabase(prev.settings.theme, prev.profiles);
      void storageRepository.save(demo);
      scheduleVaultSync(demo);
      return demo;
    });
    notify('Datos de demostración familiares de KUX cargados correctamente.', 'info');
  }, [notify, scheduleVaultSync]);

  const clearAllData = useCallback(async () => {
    const empty = await storageRepository.clear(rawDb.settings.theme, rawDb.profiles);
    setRawDb(empty);
    scheduleVaultSync(empty);
    notify('Todos los registros financieros se limpiaron. Perfiles conservados.', 'info');
  }, [rawDb.settings.theme, rawDb.profiles, notify, scheduleVaultSync]);

  const importBackupJSON = useCallback(
    (rawJSON: string) => {
      const imported = storageRepository.parseBackupJSON(rawJSON);
      setRawDb(imported);
      void storageRepository.save(imported);
      scheduleVaultSync(imported);
      notify('Respaldo JSON de KUX importado y restaurado correctamente.');
    },
    [notify, scheduleVaultSync]
  );

  const exportBackupJSON = useCallback(() => storageRepository.exportJSON(rawDb), [rawDb]);

  // Accounts CRUD (including pre-existing MSI breakdown on credit cards without duplicating total debt)
  const buildNextDueISOForCard = (paymentDueDay: number): string => {
    const todayISO = getMexicoCityTodayISO();
    const [y, m, d] = todayISO.split('-').map(Number);
    const targetMonth = d >= paymentDueDay ? m : m - 1;
    const ny = y + Math.floor(targetMonth / 12);
    const nm = ((targetMonth % 12) + 12) % 12;
    const maxDay = new Date(ny, nm + 1, 0).getDate();
    const day = Math.max(1, Math.min(paymentDueDay || 15, maxDay));
    return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const buildCardMovementRecord = (
    card: Account,
    ownerId: string,
    item: InitialMsiDraft,
    defaultCategoryId: string,
    existing?: { tx?: Transaction; plan?: InstallmentPlan }
  ): { tx: Transaction | null; plan: InstallmentPlan | null } => {
    if (card.type !== 'credit' || (Number(item.amountMXN) || 0) <= 0) {
      return { tx: null, plan: null };
    }
    const todayISO = getMexicoCityTodayISO();

    // Legacy simple MSI draft without purchaseDate/paymentModality
    if (!item.purchaseDate && !item.paymentModality && !existing?.plan && !existing?.tx) {
      if (item.totalMonths >= 1 && item.remainingMonths >= 1) {
        return {
          tx: null,
          plan: createPreExistingMsiPlan({
            id: item.existingPlanId || generateId('plan'),
            ownerId,
            accountId: card.id,
            description: item.description,
            amountMXN: item.amountMXN,
            amountMode: item.amountMode ?? 'remaining',
            totalMonths: item.totalMonths,
            remainingMonths: item.remainingMonths,
            firstNextDueDate: buildNextDueISOForCard(card.paymentDueDay),
            purchaseDate: todayISO,
          }),
        };
      }
      return { tx: null, plan: null };
    }

    const preview = calculateHistoricalMovementPreview(
      item,
      { cutoffDay: card.cutoffDay, paymentDueDay: card.paymentDueDay },
      todayISO
    );
    if (!preview.valid) return { tx: null, plan: null };

    const oldTx = existing?.tx;
    const oldPlan = existing?.plan;
    const txId = oldTx?.id || item.existingTransactionId || generateId('tx');
    const planId = preview.createsPlan
      ? oldPlan?.id || item.existingPlanId || generateId('plan')
      : undefined;
    const modality = item.paymentModality ?? 'msi';
    const payUntilEnabled = Boolean(item.payUntilEnabled && item.payUntilDate);
    const promoParts: string[] = [];
    if (preview.payUntilLabel) promoParts.push(preview.payUntilLabel);
    if (modality === 'msi') promoParts.push(`${preview.totalMonths} MSI`);
    else if (modality === 'deferred_interest')
      promoParts.push(`${preview.totalMonths}m (${item.annualInterestRate ?? 0}% anual)`);
    else if (modality === 'deferred_fee')
      promoParts.push(
        `${preview.totalMonths}m c/comisión${preview.feeBreakdown.includeIVA ? ` + IVA ${preview.feeBreakdown.ivaPct}%` : ''}`
      );
    if (preview.expectedBankBonusMXN > 0) promoParts.push(`Bonif. ${item.bankBonusPct}%`);
    if (preview.expectedCashbackMXN > 0) promoParts.push(`Cashback ${item.cashbackPct}%`);
    if (preview.instantDiscountMXN > 0) promoParts.push(`Desc. ${formatMXN(preview.instantDiscountMXN)}`);
    if ((item.pointsEarned ?? 0) > 0) promoParts.push(`${item.pointsEarned} pts`);
    const promoSummary = item.promoLabel?.trim() || promoParts.join(' + ') || 'Movimiento en tarjeta';

    const nextPlan: InstallmentPlan | null =
      preview.createsPlan && preview.planKind && planId
        ? {
            id: planId,
            ownerId: oldPlan?.ownerId || ownerId,
            transactionId: txId,
            accountId: card.id,
            description: item.description.trim() || 'Movimiento / promoción en tarjeta',
            merchant: item.merchant?.trim() || card.name,
            kind: preview.planKind,
            isPreExistingInitial: oldPlan?.isPreExistingInitial ?? preview.paidCount > 0,
            originalAmountMXN: preview.financedPrincipalMXN,
            totalFinancialCostMXN: preview.totalFinancialCostMXN,
            totalPayableMXN: preview.totalPayableMXN,
            monthlyPaymentMXN: preview.monthlyPaymentMXN,
            totalMonths: preview.totalMonths,
            annualInterestRate:
              preview.planKind === 'deferred_interest'
                ? Math.max(0, Number(item.annualInterestRate) || 0)
                : 0,
            openingFeeMXN: preview.feeBreakdown.totalFeeMXN,
            feeBaseMXN: preview.feeBreakdown.baseFeeMXN,
            feeIvaPct: preview.feeBreakdown.ivaPct,
            feeIVAMXN: preview.feeBreakdown.ivaMXN,
            purchaseDate: item.purchaseDate || todayISO,
            firstChargeDate: preview.firstChargeDate,
            lastChargeDate: preview.lastChargeDate,
            payUntilDate: payUntilEnabled ? item.payUntilDate : undefined,
            payUntilLabel: preview.payUntilLabel || undefined,
            promoSummary,
            expectedBenefitMXN: preview.totalExpectedBenefitMXN,
            entries: preview.entries,
          }
        : null;

    // Determine balance impact:
    // - If user excluded from balance (already inside initialDebt), impact is 0.
    // - If this is a multi-installment / historical import / edited plan with elapsed paid quotas,
    //   use exact remainingBalanceMXN so already-paid quotas are never double-counted.
    // - If it's a normal regular 1-time purchase created via TransactionsPage, keep standard expense charge.
    const isRegularNonPlanTx = Boolean(oldTx && !oldTx.isHistoricalImport && !nextPlan);
    const balanceImpact: number | undefined =
      item.includeInCardBalance === false
        ? 0
        : isRegularNonPlanTx
          ? undefined
          : preview.remainingBalanceMXN;

    const prevPromo = oldTx?.promotion;
    const nextTx: Transaction = {
      id: txId,
      ownerId: oldTx?.ownerId || ownerId,
      type: 'expense',
      description: item.description.trim() || 'Movimiento en tarjeta',
      amountOriginal: preview.originalAmountMXN,
      currency: oldTx?.currency ?? 'MXN',
      exchangeRate: oldTx?.exchangeRate ?? 1,
      amountMXN: preview.originalAmountMXN,
      date: item.purchaseDate || todayISO,
      categoryId: item.categoryId || oldTx?.categoryId || defaultCategoryId,
      accountId: card.id,
      paymentMethod: oldTx?.paymentMethod || 'Tarjeta de crédito',
      merchant: item.merchant?.trim() || card.name,
      notes:
        oldTx?.notes && !oldTx.isHistoricalImport
          ? oldTx.notes
          : preview.paidCount > 0
            ? `Capturado desde configuración de tarjeta (${preview.paidCount}/${preview.totalMonths} cuotas pagadas; saldo remanente ${formatMXN(preview.remainingBalanceMXN)}).`
            : 'Capturado desde configuración de tarjeta.',
      tags: oldTx?.tags?.length ? oldTx.tags : ['tarjeta', 'historico'],
      status: oldTx?.status ?? 'confirmed',
      installmentPlanId: nextPlan?.id,
      isHistoricalImport: oldTx ? oldTx.isHistoricalImport : true,
      historicalBalanceImpactMXN: balanceImpact,
      promotion: {
        kind: modality,
        paymentModality: modality,
        bankPromotionId: prevPromo?.bankPromotionId,
        months: preview.createsPlan ? preview.totalMonths : 1,
        annualInterestRate:
          modality === 'deferred_interest' ? Math.max(0, Number(item.annualInterestRate) || 0) : 0,
        openingFeePct: item.feeType === 'pct' ? Math.max(0, Number(item.feeValue) || 0) : undefined,
        feeBaseMXN: preview.feeBreakdown.baseFeeMXN,
        openingFeeMXN: preview.feeBreakdown.totalFeeMXN,
        feeType: item.feeType ?? 'pct',
        feeIncludeIVA: preview.feeBreakdown.includeIVA,
        feeIvaPct: preview.feeBreakdown.ivaPct,
        feeIVAMXN: preview.feeBreakdown.ivaMXN,
        totalInterestMXN: preview.totalInterestMXN,
        totalFinancialCostMXN: preview.totalFinancialCostMXN,
        monthlyPaymentMXN: preview.monthlyPaymentMXN,
        firstChargeDate: preview.firstChargeDate,
        payUntilEnabled,
        payUntilDate: payUntilEnabled ? item.payUntilDate : undefined,
        payUntilLabel: preview.payUntilLabel || undefined,
        bankBonusPct: item.bankBonusPct || undefined,
        bankBonusCapMXN: item.bankBonusCapMXN || undefined,
        bankBonusMXN: preview.expectedBankBonusMXN || undefined,
        cashbackPct: item.cashbackPct || undefined,
        cashbackCapMXN: item.cashbackCapMXN || undefined,
        cashbackMXN: preview.expectedCashbackMXN || undefined,
        discountType: preview.instantDiscountMXN > 0 ? item.discountType ?? 'mxn' : undefined,
        discountPct:
          preview.instantDiscountMXN > 0 && item.discountType === 'pct'
            ? item.discountValue
            : undefined,
        discountMXN: preview.instantDiscountMXN || undefined,
        expectedCashbackMXN: preview.totalExpectedBenefitMXN || undefined,
        creditedCashbackMXN: prevPromo?.creditedCashbackMXN ?? 0,
        reconciliationStatus:
          preview.totalExpectedBenefitMXN > 0
            ? prevPromo?.reconciliationStatus ?? 'pending'
            : undefined,
        deductedFromCardBalance: prevPromo?.deductedFromCardBalance,
        creditedDate: prevPromo?.creditedDate,
        reconciliationNotes: prevPromo?.reconciliationNotes,
        pointsEarned: item.pointsEarned || undefined,
        promoLabel: promoSummary,
      },
      createdAt: oldTx?.createdAt || new Date().toISOString(),
    };

    return { tx: nextTx, plan: nextPlan };
  };

  const buildHistoricalRecordsForCard = (
    card: Account,
    ownerId: string,
    drafts: InitialMsiDraft[] | undefined,
    defaultCategoryId: string
  ): { extraTransactions: Transaction[]; extraPlans: InstallmentPlan[] } => {
    if (card.type !== 'credit' || !drafts || drafts.length === 0) {
      return { extraTransactions: [], extraPlans: [] };
    }
    const extraTransactions: Transaction[] = [];
    const extraPlans: InstallmentPlan[] = [];

    for (const item of drafts) {
      const built = buildCardMovementRecord(card, ownerId, item, defaultCategoryId);
      if (built.plan) extraPlans.push(built.plan);
      if (built.tx) extraTransactions.push(built.tx);
    }

    return { extraTransactions, extraPlans };
  };

  const addAccount = useCallback(
    (input: Omit<Account, 'id' | 'createdAt'>, initialMsiItems?: InitialMsiDraft[]): Account => {
      const ownerId = input.ownerId || defaultOwnerId;
      const newAcc = {
        ...input,
        ownerId,
        id: generateId('acc'),
        createdAt: new Date().toISOString(),
      } as Account;

      const defaultCatId =
        rawDb.categories.find((c) => c.type === 'expense' || c.type === 'both')?.id ?? 'cat_other';
      const { extraTransactions, extraPlans } = buildHistoricalRecordsForCard(
        newAcc,
        ownerId,
        initialMsiItems,
        defaultCatId
      );

      commit((prev) => ({
        ...prev,
        accounts: [...prev.accounts, newAcc],
        transactions:
          extraTransactions.length > 0
            ? [...extraTransactions, ...prev.transactions]
            : prev.transactions,
        installmentPlans:
          extraPlans.length > 0 ? [...extraPlans, ...prev.installmentPlans] : prev.installmentPlans,
      }));
      const totalAdded = Math.max(extraPlans.length, extraTransactions.length);
      notify(
        totalAdded > 0
          ? `Cuenta "${newAcc.name}" creada con ${totalAdded} movimiento(s)/promoción(es) y saldo calculado automáticamente.`
          : `Cuenta "${newAcc.name}" creada.`
      );
      return newAcc;
    },
    [commit, defaultOwnerId, notify, rawDb.categories]
  );

  const updateAccount = useCallback(
    (
      account: Account,
      initialMsiItems?: InitialMsiDraft[],
      syncMeta?: { managedPlanIds: string[]; managedTransactionIds: string[] }
    ) => {
      const defaultCatId =
        rawDb.categories.find((c) => c.type === 'expense' || c.type === 'both')?.id ?? 'cat_other';
      const resolvedOwner = account.ownerId || defaultOwnerId;

      commit((prev) => {
        const nextAccounts = prev.accounts.map((a) => (a.id === account.id ? account : a));

        // Full reconciliation mode when editing credit card movements/plans from AccountModal
        if (account.type === 'credit' && syncMeta) {
          const managedPlanSet = new Set(syncMeta.managedPlanIds);
          const managedTxSet = new Set(syncMeta.managedTransactionIds);
          const oldTxMap = new Map(prev.transactions.map((t) => [t.id, t]));
          const oldPlanMap = new Map(prev.installmentPlans.map((p) => [p.id, p]));

          const rebuiltTxMap = new Map<string, Transaction>();
          const rebuiltPlanMap = new Map<string, InstallmentPlan>();
          const newTxs: Transaction[] = [];
          const newPlans: InstallmentPlan[] = [];

          for (const draft of initialMsiItems ?? []) {
            const oldPlan = draft.existingPlanId ? oldPlanMap.get(draft.existingPlanId) : undefined;
            const oldTx =
              (draft.existingTransactionId ? oldTxMap.get(draft.existingTransactionId) : undefined) ??
              (oldPlan ? oldTxMap.get(oldPlan.transactionId) : undefined);

            const built = buildCardMovementRecord(
              account,
              resolvedOwner,
              draft,
              defaultCatId,
              { tx: oldTx, plan: oldPlan }
            );

            if (built.tx) {
              if (oldTx) {
                rebuiltTxMap.set(oldTx.id, built.tx);
              } else {
                newTxs.push(built.tx);
              }
            }
            if (built.plan) {
              if (oldPlan) {
                rebuiltPlanMap.set(oldPlan.id, built.plan);
              } else {
                newPlans.push(built.plan);
              }
            }
          }

          // Keep unmanaged transactions, update managed kept ones, drop managed deleted ones
          const keptTxs: Transaction[] = [];
          for (const t of prev.transactions) {
            if (managedTxSet.has(t.id)) {
              const updatedTx = rebuiltTxMap.get(t.id);
              if (updatedTx) keptTxs.push(updatedTx);
            } else {
              keptTxs.push(t);
            }
          }

          const keptPlans: InstallmentPlan[] = [];
          for (const p of prev.installmentPlans) {
            if (managedPlanSet.has(p.id)) {
              const updatedPlan = rebuiltPlanMap.get(p.id);
              if (updatedPlan) keptPlans.push(updatedPlan);
            } else {
              keptPlans.push(p);
            }
          }

          return {
            ...prev,
            accounts: nextAccounts,
            transactions: [...newTxs, ...keptTxs],
            installmentPlans: [...newPlans, ...keptPlans],
          };
        }

        // Legacy append-only path (e.g. non-credit accounts or callers without syncMeta)
        const { extraTransactions, extraPlans } = buildHistoricalRecordsForCard(
          account,
          resolvedOwner,
          initialMsiItems,
          defaultCatId
        );

        return {
          ...prev,
          accounts: nextAccounts,
          transactions:
            extraTransactions.length > 0
              ? [...extraTransactions, ...prev.transactions]
              : prev.transactions,
          installmentPlans:
            extraPlans.length > 0
              ? [...extraPlans, ...prev.installmentPlans]
              : prev.installmentPlans,
        };
      });

      notify(`Cuenta "${account.name}" actualizada y saldos recalculados.`);
    },
    [commit, defaultOwnerId, notify, rawDb.categories]
  );

  const setCardAnnualFeeStatus = useCallback(
    (cardId: string, billingYear: number, status: AnnualFeeCycleStatus) => {
      commit((prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) => {
          if (acc.id !== cardId || acc.type !== 'credit' || !acc.annualFee) return acc;
          const nextSettled = { ...(acc.annualFee.settledYears ?? {}) };
          if (status === 'exempt') {
            nextSettled[String(billingYear)] = 'exempt';
          } else {
            delete nextSettled[String(billingYear)];
          }
          return {
            ...acc,
            annualFee: {
              ...acc.annualFee,
              settledYears: Object.keys(nextSettled).length > 0 ? nextSettled : undefined,
            },
          };
        }),
      }));
      notify(
        status === 'exempt'
          ? `Anualidad ${billingYear} marcada como exenta en este ciclo; saldo y PNGI actualizados.`
          : `Exención retirada; anualidad ${billingYear} aplicada según fecha de corte.`
      );
    },
    [commit, notify]
  );

  const deleteAccount = useCallback(
    (accountId: string) => {
      commit((prev) => {
        const removedRuleIds = new Set(
          prev.automations
            .filter((r) => r.accountId === accountId || r.toAccountId === accountId)
            .map((r) => r.id)
        );
        return {
          ...prev,
          accounts: prev.accounts.filter((a) => a.id !== accountId),
          transactions: prev.transactions.filter(
            (t) => t.accountId !== accountId && t.toAccountId !== accountId
          ),
          installmentPlans: prev.installmentPlans.filter((p) => p.accountId !== accountId),
          automations: prev.automations.filter((r) => !removedRuleIds.has(r.id)),
          automationOccurrences: prev.automationOccurrences.filter(
            (o) => !removedRuleIds.has(o.ruleId)
          ),
        };
      });
      notify('Cuenta y registros vinculados eliminados.', 'info');
    },
    [commit, notify]
  );

  // Transactions CRUD
  const addTransaction = useCallback(
    (txInput: Omit<Transaction, 'id' | 'createdAt' | 'installmentPlanId'>): Transaction => {
      const txId = generateId('tx');
      const srcAcc = rawDb.accounts.find((a) => a.id === txInput.accountId);
      const resolvedOwnerId = txInput.esTransferenciaInterna
        ? txInput.perfilOrigenId || txInput.ownerId || srcAcc?.ownerId || defaultOwnerId
        : txInput.ownerId || srcAcc?.ownerId || defaultOwnerId;
      let newPlan: InstallmentPlan | null = null;

      const promo = txInput.promotion;
      const promoModality = promo?.paymentModality ?? promo?.kind;
      const isPayUntilActive = Boolean(promo?.payUntilEnabled && promo?.payUntilDate);
      const isMultiInstallment =
        (promoModality === 'msi' ||
          promoModality === 'deferred_interest' ||
          promoModality === 'deferred_fee') &&
        (promo?.months ?? 0) >= 1;
      const isOneTimeDeferred = promoModality === 'one_time' && isPayUntilActive;

      if (txInput.type === 'expense' && promo && (isMultiInstallment || isOneTimeDeferred)) {
        const planId = generateId('plan');
        const defaultFirstDate =
          srcAcc?.type === 'credit'
            ? computeFirstChargeDateForCard({
                purchaseDate: txInput.date,
                cutoffDay: srcAcc.cutoffDay,
                paymentDueDay: srcAcc.paymentDueDay,
                payUntilEnabled: isPayUntilActive,
                payUntilDate: promo.payUntilDate,
              })
            : isPayUntilActive && promo.payUntilDate
              ? promo.payUntilDate
              : addMonthsISO(txInput.date, 1);

        const firstDate =
          isPayUntilActive && promo.payUntilDate
            ? promo.payUntilDate
            : promo.firstChargeDate || defaultFirstDate;

        const instantDiscount = Math.max(0, promo.discountMXN ?? 0);
        const financedPrincipal = Math.max(0, round2(txInput.amountMXN - instantDiscount));
        const payUntilLabel = isPayUntilActive
          ? promo.payUntilLabel || formatPayUntilLabel(promo.payUntilDate)
          : undefined;
        const planKind: InstallmentPlan['kind'] = isOneTimeDeferred
          ? 'one_time_deferred'
          : (promoModality as 'msi' | 'deferred_interest' | 'deferred_fee');

        newPlan = {
          ...createInstallmentPlan({
            id: planId,
            transactionId: txId,
            accountId: txInput.accountId,
            description: txInput.description,
            merchant: txInput.merchant,
            kind: planKind,
            originalAmountMXN: financedPrincipal,
            totalMonths: isOneTimeDeferred ? 1 : promo.months!,
            annualInterestRate:
              planKind === 'deferred_interest' ? (promo.annualInterestRate ?? 0) : 0,
            openingFeeMXN:
              planKind === 'deferred_interest' || planKind === 'deferred_fee'
                ? (promo.openingFeeMXN ?? 0)
                : 0,
            feeBaseMXN: promo.feeBaseMXN,
            feeIvaPct: promo.feeIvaPct,
            feeIVAMXN: promo.feeIVAMXN,
            purchaseDate: txInput.date,
            firstChargeDate: firstDate,
            payUntilDate: isPayUntilActive ? promo.payUntilDate : undefined,
            payUntilLabel,
            promoSummary: promo.promoLabel,
            expectedBenefitMXN: promo.expectedCashbackMXN,
          }),
          ownerId: resolvedOwnerId,
        };
      }

      const fullTx: Transaction = {
        ...txInput,
        ownerId: resolvedOwnerId,
        id: txId,
        installmentPlanId: newPlan?.id,
        promotion: newPlan
          ? {
              ...txInput.promotion!,
              monthlyPaymentMXN: newPlan.monthlyPaymentMXN,
              totalFinancialCostMXN: newPlan.totalFinancialCostMXN,
              totalInterestMXN: round2(newPlan.totalFinancialCostMXN - newPlan.openingFeeMXN),
              firstChargeDate: newPlan.firstChargeDate,
              payUntilLabel: newPlan.payUntilLabel ?? txInput.promotion?.payUntilLabel,
            }
          : txInput.promotion,
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        transactions: [fullTx, ...prev.transactions],
        installmentPlans: newPlan ? [newPlan, ...prev.installmentPlans] : prev.installmentPlans,
      }));

      notify(
        newPlan
          ? newPlan.kind === 'one_time_deferred'
            ? `Movimiento diferido registrado (${newPlan.payUntilLabel || 'Pagar hasta fecha elegida'}).`
            : `Movimiento registrado con tabla de ${newPlan.totalMonths} mensualidades${newPlan.payUntilLabel ? ` (${newPlan.payUntilLabel})` : ''}.`
          : fullTx.esTransferenciaInterna
            ? 'Transferencia interna entre miembros de KUX registrada.'
            : 'Movimiento registrado correctamente.'
      );
      return fullTx;
    },
    [commit, defaultOwnerId, notify, rawDb.accounts]
  );

  const updateTransaction = useCallback(
    (updated: Transaction) => {
      commit((prev) => {
        let nextPlans = prev.installmentPlans.filter((p) => p.transactionId !== updated.id);
        let nextTx = { ...updated };

        const promo = updated.promotion;
        const updModality = promo?.paymentModality ?? promo?.kind;
        const isPayUntilActive = Boolean(promo?.payUntilEnabled && promo?.payUntilDate);
        const isMultiInstallment =
          (updModality === 'msi' ||
            updModality === 'deferred_interest' ||
            updModality === 'deferred_fee') &&
          (promo?.months ?? 0) >= 1;
        const isOneTimeDeferred = updModality === 'one_time' && isPayUntilActive;

        if (updated.type === 'expense' && promo && (isMultiInstallment || isOneTimeDeferred)) {
          const existingPlan = prev.installmentPlans.find((p) => p.transactionId === updated.id);
          const planId = existingPlan?.id ?? generateId('plan');
          const firstDate =
            isPayUntilActive && promo.payUntilDate
              ? promo.payUntilDate
              : promo.firstChargeDate ||
                existingPlan?.firstChargeDate ||
                addMonthsISO(updated.date, 1);
          const instantDiscount = Math.max(0, promo.discountMXN ?? 0);
          const financedPrincipal = Math.max(0, round2(updated.amountMXN - instantDiscount));
          const payUntilLabel = isPayUntilActive
            ? promo.payUntilLabel || formatPayUntilLabel(promo.payUntilDate)
            : undefined;
          const planKind: InstallmentPlan['kind'] = isOneTimeDeferred
            ? 'one_time_deferred'
            : (updModality as 'msi' | 'deferred_interest' | 'deferred_fee');

          const rebuilt: InstallmentPlan = {
            ...createInstallmentPlan({
              id: planId,
              transactionId: updated.id,
              accountId: updated.accountId,
              description: updated.description,
              merchant: updated.merchant,
              kind: planKind,
              originalAmountMXN: financedPrincipal,
              totalMonths: isOneTimeDeferred ? 1 : promo.months!,
              annualInterestRate:
                planKind === 'deferred_interest' ? (promo.annualInterestRate ?? 0) : 0,
              openingFeeMXN:
                planKind === 'deferred_interest' || planKind === 'deferred_fee'
                  ? (promo.openingFeeMXN ?? 0)
                  : 0,
              feeBaseMXN: promo.feeBaseMXN,
              feeIvaPct: promo.feeIvaPct,
              feeIVAMXN: promo.feeIVAMXN,
              purchaseDate: updated.date,
              firstChargeDate: firstDate,
              payUntilDate: isPayUntilActive ? promo.payUntilDate : undefined,
              payUntilLabel,
              promoSummary: promo.promoLabel,
              expectedBenefitMXN: promo.expectedCashbackMXN,
            }),
            ownerId: updated.ownerId || existingPlan?.ownerId || defaultOwnerId,
          };

          if (existingPlan) {
            rebuilt.entries = rebuilt.entries.map((entry) => {
              const oldEntry = existingPlan.entries.find(
                (e) => e.installmentNumber === entry.installmentNumber
              );
              return oldEntry?.status === 'paid'
                ? { ...entry, status: 'paid', paidDate: oldEntry.paidDate }
                : entry;
            });
          }

          nextPlans = [rebuilt, ...nextPlans];
          nextTx = {
            ...updated,
            installmentPlanId: rebuilt.id,
            promotion: {
              ...promo,
              monthlyPaymentMXN: rebuilt.monthlyPaymentMXN,
              totalFinancialCostMXN: rebuilt.totalFinancialCostMXN,
              totalInterestMXN: round2(rebuilt.totalFinancialCostMXN - rebuilt.openingFeeMXN),
              firstChargeDate: rebuilt.firstChargeDate,
              payUntilLabel: rebuilt.payUntilLabel ?? promo.payUntilLabel,
            },
          };
        } else {
          nextTx.installmentPlanId = undefined;
        }

        return {
          ...prev,
          transactions: prev.transactions.map((t) => (t.id === updated.id ? nextTx : t)),
          installmentPlans: nextPlans,
        };
      });
      notify('Movimiento actualizado.');
    },
    [commit, defaultOwnerId, notify]
  );

  const deleteTransaction = useCallback(
    (txId: string) => {
      commit((prev) => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== txId),
        installmentPlans: prev.installmentPlans.filter((p) => p.transactionId !== txId),
        automationOccurrences: prev.automationOccurrences.map((occ) =>
          occ.transactionId === txId
            ? { ...occ, status: 'pending', transactionId: undefined, confirmedAt: undefined }
            : occ
        ),
      }));
      notify('Movimiento eliminado.', 'info');
    },
    [commit, notify]
  );

  const toggleTransactionStatus = useCallback(
    (txId: string) => {
      commit((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) =>
          t.id === txId
            ? { ...t, status: t.status === 'confirmed' ? 'pending' : 'confirmed' }
            : t
        ),
      }));
    },
    [commit]
  );

  const recordCardPayment = useCallback(
    (params: {
      fromDebitAccountId: string;
      toCreditCardId: string;
      amountMXN: number;
      date: string;
      notes?: string;
      markCurrentMsiPaid?: boolean;
    }) => {
      const card = rawDb.accounts.find((a) => a.id === params.toCreditCardId);
      const debit = rawDb.accounts.find((a) => a.id === params.fromDebitAccountId);
      const amount = round2(Math.max(0, params.amountMXN));
      if (!card || !debit || amount <= 0) return;

      const isLoan = card.type === 'loan';
      const tx: Transaction = {
        id: generateId('tx'),
        ownerId: debit.ownerId || card.ownerId || defaultOwnerId,
        type: 'card_payment',
        description: isLoan ? `Pago de crédito — ${card.name}` : `Pago de tarjeta — ${card.name}`,
        amountOriginal: amount,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: amount,
        date: params.date,
        categoryId: 'cat-internal',
        accountId: debit.id,
        toAccountId: card.id,
        paymentMethod: 'Transferencia SPEI',
        merchant:
          card.type === 'credit'
            ? card.bank
            : card.type === 'loan'
              ? card.institution
              : card.name,
        notes:
          params.notes?.trim() ||
          (isLoan
            ? 'Abono a crédito revolvente / préstamo registrado como transferencia interna (reduce deuda sin duplicar gasto).'
            : 'Pago de tarjeta registrado como transferencia interna (reduce deuda, no duplica gasto).'),
        tags: [isLoan ? 'pago-credito' : 'pago-tarjeta'],
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      };

      commit((prev) => {
        let nextPlans = prev.installmentPlans;
        if (params.markCurrentMsiPaid) {
          const windowDate = addMonthsISO(params.date, 1);
          nextPlans = prev.installmentPlans.map((plan) => {
            if (plan.accountId !== card.id) return plan;
            let markedOne = false;
            return {
              ...plan,
              entries: plan.entries.map((entry) => {
                if (!markedOne && entry.status === 'pending' && entry.dueDate <= windowDate) {
                  markedOne = true;
                  return { ...entry, status: 'paid', paidDate: params.date };
                }
                return entry;
              }),
            };
          });
        }
        return {
          ...prev,
          transactions: [tx, ...prev.transactions],
          installmentPlans: nextPlans,
        };
      });

      notify(`Pago a ${card.name} registrado sin duplicar gastos.`);
    },
    [commit, defaultOwnerId, notify, rawDb.accounts]
  );

  const recordAuditedAdjustment = useCallback(
    (params: {
      accountId: string;
      direction: 'increase' | 'decrease';
      amountMXN: number;
      date: string;
      reason: string;
    }) => {
      const account = rawDb.accounts.find((a) => a.id === params.accountId);
      const amount = round2(Math.abs(params.amountMXN));
      if (!account || amount <= 0 || !params.reason.trim()) return;

      const tx: Transaction = {
        id: generateId('tx'),
        ownerId: account.ownerId || defaultOwnerId,
        type: 'adjustment',
        description: `Ajuste auditado — ${account.name}`,
        amountOriginal: amount,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: amount,
        date: params.date,
        categoryId: 'cat-adjustment',
        accountId: account.id,
        paymentMethod: 'Movimiento interno',
        merchant: 'Auditoría de saldo',
        notes: params.reason.trim(),
        tags: ['ajuste', 'auditado'],
        status: 'confirmed',
        adjustmentReason: params.reason.trim(),
        adjustmentDirection: params.direction,
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        transactions: [tx, ...prev.transactions],
      }));
      notify(`Ajuste contable auditado registrado en ${account.name}.`);
    },
    [commit, defaultOwnerId, notify, rawDb.accounts]
  );

  const toggleInstallmentEntryStatus = useCallback(
    (planId: string, installmentNumber: number) => {
      const today = getTodayISO();
      commit((prev) => ({
        ...prev,
        installmentPlans: prev.installmentPlans.map((plan) => {
          if (plan.id !== planId) return plan;
          return {
            ...plan,
            entries: plan.entries.map((entry) => {
              if (entry.installmentNumber !== installmentNumber) return entry;
              const nextStatus = entry.status === 'paid' ? 'pending' : 'paid';
              return {
                ...entry,
                status: nextStatus,
                paidDate: nextStatus === 'paid' ? today : undefined,
              };
            }),
          };
        }),
      }));
    },
    [commit]
  );

  const updateInstallmentPlan = useCallback(
    (planId: string, draft: InitialMsiDraft) => {
      const defaultCatId =
        rawDb.categories.find((c) => c.type === 'expense' || c.type === 'both')?.id ?? 'cat_other';

      commit((prev) => {
        const oldPlan = prev.installmentPlans.find((p) => p.id === planId);
        if (!oldPlan) return prev;
        const card = prev.accounts.find((a) => a.id === oldPlan.accountId);
        if (!card || card.type !== 'credit') return prev;
        const oldTx = prev.transactions.find(
          (t) => t.id === oldPlan.transactionId || t.installmentPlanId === oldPlan.id
        );

        const built = buildCardMovementRecord(
          card,
          oldPlan.ownerId || card.ownerId || defaultOwnerId,
          {
            ...draft,
            existingPlanId: oldPlan.id,
            existingTransactionId: oldTx?.id,
          },
          defaultCatId,
          { tx: oldTx, plan: oldPlan }
        );

        const nextPlans = built.plan
          ? prev.installmentPlans.map((p) => (p.id === planId ? built.plan! : p))
          : prev.installmentPlans.filter((p) => p.id !== planId);

        let nextTransactions = prev.transactions;
        if (built.tx) {
          if (oldTx) {
            nextTransactions = prev.transactions.map((t) => (t.id === oldTx.id ? built.tx! : t));
          } else {
            nextTransactions = [built.tx, ...prev.transactions];
          }
        }

        return {
          ...prev,
          installmentPlans: nextPlans,
          transactions: nextTransactions,
        };
      });
      notify('Plan / promoción actualizado y saldos recalculados.');
    },
    [commit, defaultOwnerId, notify, rawDb.categories]
  );

  const deleteInstallmentPlan = useCallback(
    (planId: string, deleteLinkedTransaction = true) => {
      commit((prev) => {
        const plan = prev.installmentPlans.find((p) => p.id === planId);
        return {
          ...prev,
          installmentPlans: prev.installmentPlans.filter((p) => p.id !== planId),
          transactions: deleteLinkedTransaction
            ? prev.transactions.filter(
                (t) => t.installmentPlanId !== planId && (!plan || t.id !== plan.transactionId)
              )
            : prev.transactions.map((t) =>
                t.installmentPlanId === planId ? { ...t, installmentPlanId: undefined } : t
              ),
        };
      });
      notify('Plan de mensualidades eliminado y saldo de tarjeta recalculado.', 'info');
    },
    [commit, notify]
  );

  const prepayInstallmentPlan = useCallback(
    (params: {
      planId: string;
      amountMXN: number;
      liquidateAll?: boolean;
      fromDebitAccountId?: string;
      date: string;
      notes?: string;
    }) => {
      const plan = rawDb.installmentPlans.find((p) => p.id === params.planId);
      if (!plan) return;
      const card = rawDb.accounts.find((a) => a.id === plan.accountId);
      if (!card) return;
      const debit = params.fromDebitAccountId
        ? rawDb.accounts.find((a) => a.id === params.fromDebitAccountId && a.type === 'debit')
        : undefined;

      const pendingEntries = plan.entries.filter((e) => e.status === 'pending');
      const remainingBalanceMXN = round2(
        pendingEntries.reduce((sum, e) => sum + e.amountMXN, 0)
      );
      if (remainingBalanceMXN <= 0) return;

      const effectiveAmount = params.liquidateAll
        ? remainingBalanceMXN
        : Math.min(remainingBalanceMXN, round2(Math.max(0, params.amountMXN)));
      if (effectiveAmount <= 0) return;

      const isFullLiquidation = Boolean(
        params.liquidateAll || effectiveAmount >= remainingBalanceMXN - 0.01
      );

      let remainingToApply = effectiveAmount;
      const updatedEntries = plan.entries.map((entry) => {
        if (entry.status !== 'pending') return entry;
        if (isFullLiquidation) {
          return {
            ...entry,
            status: 'paid' as const,
            paidDate: params.date,
          };
        }
        if (remainingToApply <= 0.005) return entry;
        if (remainingToApply >= entry.amountMXN - 0.005) {
          remainingToApply = round2(Math.max(0, remainingToApply - entry.amountMXN));
          return {
            ...entry,
            status: 'paid' as const,
            paidDate: params.date,
          };
        }
        // Partial reduction of this installment entry
        const nextAmount = round2(Math.max(0.01, entry.amountMXN - remainingToApply));
        const ratio = entry.amountMXN > 0 ? nextAmount / entry.amountMXN : 1;
        const nextInterest = round2(entry.interestMXN * ratio);
        const nextPrincipal = round2(nextAmount - nextInterest);
        remainingToApply = 0;
        return {
          ...entry,
          amountMXN: nextAmount,
          principalMXN: nextPrincipal,
          interestMXN: nextInterest,
        };
      });

      const remainingPendingAfter = updatedEntries.filter((e) => e.status === 'pending');
      const updatedMonthlyPaymentMXN =
        remainingPendingAfter.length === 0
          ? 0
          : remainingPendingAfter.length === 1
            ? remainingPendingAfter[0].amountMXN
            : Math.max(...remainingPendingAfter.map((e) => e.amountMXN));

      const tx: Transaction = {
        id: generateId('tx'),
        ownerId: debit?.ownerId || card.ownerId || plan.ownerId || defaultOwnerId,
        type: 'card_payment',
        description: isFullLiquidation
          ? `Liquidación promo: ${plan.description}`
          : `Abono adelantado promo: ${plan.description}`,
        amountOriginal: effectiveAmount,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: effectiveAmount,
        date: params.date,
        categoryId: 'cat-internal',
        accountId: debit ? debit.id : card.id,
        toAccountId: card.id,
        prepaymentPlanId: plan.id,
        paymentMethod: debit ? 'Transferencia SPEI' : 'Abono directo a tarjeta',
        merchant: card.type === 'credit' ? card.bank : card.name,
        notes:
          params.notes?.trim() ||
          (isFullLiquidation
            ? `Liquidación anticipada total del plan "${plan.description}" en ${card.name}.`
            : `Abono adelantado de ${formatMXN(effectiveAmount)} al plan "${plan.description}" en ${card.name}.`),
        tags: isFullLiquidation
          ? ['liquidacion-promo', 'pago-tarjeta']
          : ['abono-promo', 'pago-tarjeta'],
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      };

      commit((prev) => ({
        ...prev,
        transactions: [tx, ...prev.transactions],
        installmentPlans: prev.installmentPlans.map((p) =>
          p.id === plan.id
            ? {
                ...p,
                entries: updatedEntries,
                monthlyPaymentMXN: updatedMonthlyPaymentMXN,
              }
            : p
        ),
      }));

      notify(
        isFullLiquidation
          ? `Promoción "${plan.description}" liquidada (${formatMXN(effectiveAmount)}). Saldo y proyecciones actualizados.`
          : `Abono de ${formatMXN(effectiveAmount)} aplicado a "${plan.description}". Saldo y cuotas actualizados.`
      );
    },
    [commit, defaultOwnerId, notify, rawDb.accounts, rawDb.installmentPlans]
  );

  const addCategory = useCallback(
    (cat: Omit<Category, 'id'>): Category => {
      const created: Category = { ...cat, id: generateId('cat') };
      commit((prev) => ({
        ...prev,
        categories: [...prev.categories, created],
      }));
      notify(`Categoría "${created.name}" agregada.`);
      return created;
    },
    [commit, notify]
  );

  const updateCategory = useCallback(
    (cat: Category) => {
      commit((prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === cat.id ? cat : c)),
      }));
      notify(`Categoría "${cat.name}" actualizada.`);
    },
    [commit, notify]
  );

  const deleteCategory = useCallback(
    (catId: string) => {
      commit((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== catId),
      }));
      notify('Categoría eliminada.', 'info');
    },
    [commit, notify]
  );

  // ==========================================================
  // AUTOMATIONS CRUD + STRICTLY IDEMPOTENT OCCURRENCE ENGINE
  // ==========================================================
  const addAutomation = useCallback(
    (rule: Omit<AutomationRule, 'id'>): AutomationRule => {
      const srcAcc = rawDb.accounts.find((a) => a.id === rule.accountId);
      const created: AutomationRule = {
        ...rule,
        ownerId: rule.ownerId || srcAcc?.ownerId || defaultOwnerId,
        id: generateId('auto'),
      };
      commit((prev) => ({
        ...prev,
        automations: [created, ...prev.automations],
      }));
      notify(`Automatización "${created.name}" programada (no afecta saldos hasta confirmar).`);
      return created;
    },
    [commit, defaultOwnerId, notify, rawDb.accounts]
  );

  const updateAutomation = useCallback(
    (rule: AutomationRule) => {
      commit((prev) => ({
        ...prev,
        automations: prev.automations.map((r) => (r.id === rule.id ? rule : r)),
      }));
      notify(`Automatización "${rule.name}" actualizada.`);
    },
    [commit, notify]
  );

  const deleteAutomation = useCallback(
    (ruleId: string) => {
      commit((prev) => ({
        ...prev,
        automations: prev.automations
          .filter((r) => r.id !== ruleId)
          .map((r) => (r.dependsOnRuleId === ruleId ? { ...r, dependsOnRuleId: undefined } : r)),
        automationOccurrences: prev.automationOccurrences.filter((o) => o.ruleId !== ruleId),
      }));
      notify('Regla de automatización eliminada.', 'info');
    },
    [commit, notify]
  );

  /**
   * Strictly idempotent confirmation of a single occurrence (ruleId + originalDate).
   * - Never duplicates an already-confirmed occurrence or transaction.
   * - Respects `requireSufficientBalance` on debit accounts (marks 'failed' without corrupting balances).
   * - Cascades to dependent child rules configured with `autoTriggerOnParentConfirm: true`.
   */
  const confirmOccurrence = useCallback(
    (ruleId: string, originalDate: string, customEffectiveDate?: string) => {
      let summaryMsg = '';
      let summaryTone: 'success' | 'error' | 'info' = 'success';

      commit((prev) => {
        const activeHolidays = buildActiveHolidaySet(prev.holidays);
        const nowISO = new Date().toISOString();

        let nextTransactions = [...prev.transactions];
        let nextOccurrences = [...prev.automationOccurrences];
        let nextAutomations = [...prev.automations];

        const upsertOcc = (occ: AutomationOccurrence) => {
          const idx = nextOccurrences.findIndex((o) => o.id === occ.id);
          if (idx >= 0) nextOccurrences[idx] = occ;
          else nextOccurrences.unshift(occ);
        };

        const executeSingle = (
          targetRule: AutomationRule,
          targetOrigDate: string,
          overrideEffDate?: string
        ): { status: 'confirmed' | 'duplicate' | 'failed'; reason?: string } => {
          const occId = makeOccurrenceId(targetRule.id, targetOrigDate);

          // STRICT IDEMPOTENCY GUARD: check both occurrence record and transactions ledger
          const existingOcc = nextOccurrences.find((o) => o.id === occId);
          const existingTx = nextTransactions.find((t) => t.automationOccurrenceId === occId);
          if (existingOcc?.status === 'confirmed' || existingTx) {
            return { status: 'duplicate' };
          }

          const effectiveDate =
            overrideEffDate ||
            existingOcc?.effectiveDate ||
            applyBusinessDayRule(targetOrigDate, targetRule.businessDayRule, activeHolidays);

          const fx = prev.exchangeRates[targetRule.currency] ?? 1;
          const amountMXN = round2(targetRule.amountOriginal * fx);

          // Balance sufficiency guard (for outflows from debit accounts)
          if (targetRule.requireSufficientBalance && targetRule.type !== 'income') {
            const srcAcc = prev.accounts.find((a) => a.id === targetRule.accountId);
            if (srcAcc && srcAcc.type === 'debit') {
              const available = computeAccountBalanceMXN(srcAcc, nextTransactions);
              if (available < amountMXN) {
                const reason = `Saldo insuficiente en ${srcAcc.name} (${formatMXN(available)} disponible vs ${formatMXN(amountMXN)} requerido).`;
                upsertOcc({
                  id: occId,
                  ruleId: targetRule.id,
                  originalDate: targetOrigDate,
                  effectiveDate,
                  isOverriddenDate: existingOcc?.isOverriddenDate,
                  status: 'failed',
                  amountOriginal: targetRule.amountOriginal,
                  currency: targetRule.currency,
                  amountMXN,
                  failureReason: reason,
                });
                return { status: 'failed', reason };
              }
            }
          }

          // Create confirmed double-entry transaction
          const ruleAcc = prev.accounts.find((a) => a.id === targetRule.accountId);
          const newTx: Transaction = {
            id: generateId('tx'),
            ownerId: targetRule.ownerId || ruleAcc?.ownerId || prev.profiles[0]?.id,
            type: targetRule.type,
            description: targetRule.name,
            amountOriginal: targetRule.amountOriginal,
            currency: targetRule.currency,
            exchangeRate: fx,
            amountMXN,
            date: effectiveDate,
            categoryId: targetRule.categoryId,
            accountId: targetRule.accountId,
            toAccountId: targetRule.toAccountId,
            paymentMethod: targetRule.paymentMethod,
            merchant: targetRule.merchant,
            notes: targetRule.notes || 'Confirmado desde automatización programada',
            tags: ['automatización'],
            status: 'confirmed',
            automationOccurrenceId: occId,
            createdAt: nowISO,
          };

          nextTransactions = [newTx, ...nextTransactions];

          upsertOcc({
            id: occId,
            ruleId: targetRule.id,
            originalDate: targetOrigDate,
            effectiveDate,
            isOverriddenDate: existingOcc?.isOverriddenDate,
            status: 'confirmed',
            transactionId: newTx.id,
            amountOriginal: targetRule.amountOriginal,
            currency: targetRule.currency,
            amountMXN,
            confirmedAt: nowISO,
          });

          nextAutomations = nextAutomations.map((r) =>
            r.id === targetRule.id ? { ...r, lastRunDate: effectiveDate } : r
          );

          return { status: 'confirmed' };
        };

        const primaryRule = prev.automations.find((r) => r.id === ruleId);
        if (!primaryRule) return prev;

        const primaryResult = executeSingle(primaryRule, originalDate, customEffectiveDate);
        if (primaryResult.status === 'duplicate') {
          summaryMsg = 'Esta ocurrencia ya estaba confirmada (idempotencia garantizada).';
          summaryTone = 'info';
          return prev;
        }
        if (primaryResult.status === 'failed') {
          summaryMsg = primaryResult.reason || 'Falló la confirmación por saldo insuficiente.';
          summaryTone = 'error';
          return {
            ...prev,
            automationOccurrences: nextOccurrences,
          };
        }

        // Cascade to dependent child rules configured to auto-trigger on parent confirmation
        const childRules = prev.automations.filter(
          (r) => r.active && r.dependsOnRuleId === primaryRule.id && r.autoTriggerOnParentConfirm
        );
        let triggeredCount = 0;
        let failedChildrenCount = 0;

        if (childRules.length > 0) {
          const tempDb: FinanceDatabase = {
            ...prev,
            transactions: nextTransactions,
            automationOccurrences: nextOccurrences,
          };
          const windowStart = addDaysISO(originalDate, -10);
          const windowEnd = addDaysISO(originalDate, 20);
          const candidateOccs = resolveOccurrencesInRange(tempDb, windowStart, windowEnd);

          for (const child of childRules) {
            const matchingChildOcc = candidateOccs.find(
              (o) =>
                o.ruleId === child.id &&
                (o.status === 'scheduled' || o.status === 'pending' || o.status === 'failed')
            );
            const childOrigDate = matchingChildOcc?.originalDate ?? originalDate;
            const childRes = executeSingle(child, childOrigDate);
            if (childRes.status === 'confirmed') triggeredCount++;
            else if (childRes.status === 'failed') failedChildrenCount++;
          }
        }

        if (triggeredCount > 0 && failedChildrenCount === 0) {
          summaryMsg = `"${primaryRule.name}" confirmada y ${triggeredCount} automatización(es) dependiente(s) ejecutada(s).`;
        } else if (failedChildrenCount > 0) {
          summaryMsg = `"${primaryRule.name}" confirmada; ${failedChildrenCount} dependiente(s) marcada(s) como fallida(s) por saldo insuficiente.`;
          summaryTone = 'info';
        } else {
          summaryMsg = `"${primaryRule.name}" confirmada y reflejada en tus saldos.`;
        }

        return {
          ...prev,
          transactions: nextTransactions,
          automationOccurrences: nextOccurrences,
          automations: nextAutomations,
        };
      });

      if (summaryMsg) notify(summaryMsg, summaryTone);
    },
    [commit, notify]
  );

  const skipOccurrence = useCallback(
    (ruleId: string, originalDate: string) => {
      commit((prev) => {
        const rule = prev.automations.find((r) => r.id === ruleId);
        if (!rule) return prev;
        const occId = makeOccurrenceId(ruleId, originalDate);
        const existing = prev.automationOccurrences.find((o) => o.id === occId);
        if (existing?.status === 'confirmed') return prev;

        const activeHolidays = buildActiveHolidaySet(prev.holidays);
        const effectiveDate =
          existing?.effectiveDate ??
          applyBusinessDayRule(originalDate, rule.businessDayRule, activeHolidays);
        const fx = prev.exchangeRates[rule.currency] ?? 1;

        const updatedOcc: AutomationOccurrence = {
          id: occId,
          ruleId,
          originalDate,
          effectiveDate,
          isOverriddenDate: existing?.isOverriddenDate,
          status: 'skipped',
          amountOriginal: rule.amountOriginal,
          currency: rule.currency,
          amountMXN: round2(rule.amountOriginal * fx),
        };

        const exists = prev.automationOccurrences.some((o) => o.id === occId);
        return {
          ...prev,
          automationOccurrences: exists
            ? prev.automationOccurrences.map((o) => (o.id === occId ? updatedOcc : o))
            : [updatedOcc, ...prev.automationOccurrences],
        };
      });
      notify('Ocurrencia omitida sin alterar el resto de la regla.', 'info');
    },
    [commit, notify]
  );

  const moveOccurrence = useCallback(
    (ruleId: string, originalDate: string, newEffectiveDate: string) => {
      if (!newEffectiveDate) return;
      commit((prev) => {
        const rule = prev.automations.find((r) => r.id === ruleId);
        if (!rule) return prev;
        const occId = makeOccurrenceId(ruleId, originalDate);
        const existing = prev.automationOccurrences.find((o) => o.id === occId);
        if (existing?.status === 'confirmed') return prev;

        const todayISO = getMexicoCityTodayISO();
        const fx = prev.exchangeRates[rule.currency] ?? 1;
        const nextStatus = newEffectiveDate <= todayISO ? 'pending' : 'scheduled';

        const updatedOcc: AutomationOccurrence = {
          id: occId,
          ruleId,
          originalDate,
          effectiveDate: newEffectiveDate,
          isOverriddenDate: true,
          status: nextStatus,
          amountOriginal: rule.amountOriginal,
          currency: rule.currency,
          amountMXN: round2(rule.amountOriginal * fx),
        };

        const exists = prev.automationOccurrences.some((o) => o.id === occId);
        return {
          ...prev,
          automationOccurrences: exists
            ? prev.automationOccurrences.map((o) => (o.id === occId ? updatedOcc : o))
            : [updatedOcc, ...prev.automationOccurrences],
        };
      });
      notify('Fecha de esta única ocurrencia reprogramada sin modificar la regla.', 'info');
    },
    [commit, notify]
  );

  const resetOccurrence = useCallback(
    (ruleId: string, originalDate: string) => {
      const occId = makeOccurrenceId(ruleId, originalDate);
      commit((prev) => ({
        ...prev,
        automationOccurrences: prev.automationOccurrences.filter(
          (o) => !(o.id === occId && o.status !== 'confirmed')
        ),
      }));
      notify('Ocurrencia restaurada a su programación original.', 'info');
    },
    [commit, notify]
  );

  // Holidays CRUD
  const addHoliday = useCallback(
    (holiday: Omit<HolidayEntry, 'id'>) => {
      const created: HolidayEntry = { ...holiday, id: generateId('hol') };
      commit((prev) => ({
        ...prev,
        holidays: [...prev.holidays, created].sort((a, b) => a.date.localeCompare(b.date)),
      }));
      notify(`Día festivo "${created.name}" agregado al calendario de México.`);
    },
    [commit, notify]
  );

  const updateHoliday = useCallback(
    (holiday: HolidayEntry) => {
      commit((prev) => ({
        ...prev,
        holidays: prev.holidays
          .map((h) => (h.id === holiday.id ? holiday : h))
          .sort((a, b) => a.date.localeCompare(b.date)),
      }));
    },
    [commit]
  );

  const deleteHoliday = useCallback(
    (holidayId: string) => {
      commit((prev) => ({
        ...prev,
        holidays: prev.holidays.filter((h) => h.id !== holidayId),
      }));
      notify('Día festivo eliminado.', 'info');
    },
    [commit, notify]
  );

  const seedOfficialHolidaysForYear = useCallback(
    (year: number) => {
      const generated = generateOfficialMexicoHolidaysForYear(year);
      commit((prev) => {
        const existingDates = new Set(prev.holidays.map((h) => h.date));
        const toAdd = generated.filter((h) => !existingDates.has(h.date));
        return {
          ...prev,
          holidays: [...prev.holidays, ...toAdd].sort((a, b) => a.date.localeCompare(b.date)),
        };
      });
      notify(`Días festivos oficiales de México (${year}) sincronizados.`);
    },
    [commit, notify]
  );

  // Bank Promotions Catalog CRUD
  const addBankPromotion = useCallback(
    (promoInput: Omit<BankPromotion, 'id' | 'createdAt'>): BankPromotion => {
      const created: BankPromotion = {
        ...promoInput,
        ownerId: promoInput.ownerId || defaultOwnerId,
        id: generateId('promo'),
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        bankPromotions: [created, ...prev.bankPromotions],
      }));
      notify(`Promoción "${created.name}" guardada en el catálogo.`);
      return created;
    },
    [commit, defaultOwnerId, notify]
  );

  const updateBankPromotion = useCallback(
    (promo: BankPromotion) => {
      commit((prev) => ({
        ...prev,
        bankPromotions: prev.bankPromotions.map((p) => (p.id === promo.id ? promo : p)),
      }));
      notify(`Promoción "${promo.name}" actualizada.`);
    },
    [commit, notify]
  );

  const deleteBankPromotion = useCallback(
    (promoId: string) => {
      commit((prev) => ({
        ...prev,
        bankPromotions: prev.bankPromotions.filter((p) => p.id !== promoId),
      }));
      notify('Promoción eliminada del catálogo.', 'info');
    },
    [commit, notify]
  );

  const togglePromotionRegistered = useCallback(
    (promoId: string) => {
      commit((prev) => ({
        ...prev,
        bankPromotions: prev.bankPromotions.map((p) =>
          p.id === promoId ? { ...p, isRegistered: !p.isRegistered } : p
        ),
      }));
    },
    [commit]
  );

  const reconcileTransactionPromotion = useCallback(
    (
      txId: string,
      params: {
        creditedCashbackMXN: number;
        discountMXN?: number;
        reconciliationStatus: PromotionReconciliationStatus;
        creditedDate?: string;
        reconciliationNotes?: string;
        recordCardCreditTx?: boolean;
      }
    ) => {
      const credited = Math.max(0, round2(params.creditedCashbackMXN));
      const creditedDate = params.creditedDate || getMexicoCityTodayISO();
      let creditedTxCreated = false;

      commit((prev) => {
        const target = prev.transactions.find((t) => t.id === txId);
        if (!target || !target.promotion) return prev;

        const prevCredited = target.promotion.creditedCashbackMXN ?? 0;
        const deltaCredited = round2(credited - prevCredited);

        const updatedTransactions = prev.transactions.map((t) => {
          if (t.id !== txId || !t.promotion) return t;
          const applyToBalance =
            params.recordCardCreditTx !== undefined
              ? params.recordCardCreditTx &&
                (params.reconciliationStatus === 'credited' ||
                  params.reconciliationStatus === 'partial')
              : Boolean(t.promotion.deductedFromCardBalance) &&
                params.reconciliationStatus !== 'rejected' &&
                params.reconciliationStatus !== 'pending';
          return {
            ...t,
            promotion: {
              ...t.promotion,
              discountMXN:
                params.discountMXN !== undefined
                  ? Math.max(0, round2(params.discountMXN))
                  : t.promotion.discountMXN,
              creditedCashbackMXN: credited,
              reconciliationStatus: params.reconciliationStatus,
              deductedFromCardBalance: applyToBalance,
              creditedDate:
                params.reconciliationStatus === 'credited' ||
                params.reconciliationStatus === 'partial'
                  ? creditedDate
                  : undefined,
              reconciliationNotes: params.reconciliationNotes ?? t.promotion.reconciliationNotes,
            },
          };
        });

        creditedTxCreated = Boolean(params.recordCardCreditTx && deltaCredited > 0);

        return {
          ...prev,
          transactions: updatedTransactions,
        };
      });

      notify(
        creditedTxCreated
          ? `Bonificación conciliada (${formatMXN(credited)}) y descontada oficialmente del saldo de la tarjeta.`
          : `Conciliación de promoción actualizada (${formatMXN(credited)} acreditado).`
      );
    },
    [commit, notify]
  );

  // One-click switch to mark a bank bonus / cashback as officially credited and deduct it from card debt
  const togglePromotionCredited = useCallback(
    (txId: string, credited: boolean) => {
      const todayISO = getMexicoCityTodayISO();
      let bonusAmt = 0;

      commit((prev) => {
        const updatedTransactions = prev.transactions.map((t) => {
          if (t.id !== txId || !t.promotion) return t;
          const p = t.promotion;
          const expected = round2(
            p.expectedCashbackMXN ??
              ((p.bankBonusMXN ?? 0) + (p.cashbackMXN ?? 0) > 0
                ? (p.bankBonusMXN ?? 0) + (p.cashbackMXN ?? 0)
                : p.benefitValueMXN ?? 0)
          );
          bonusAmt = expected;
          return {
            ...t,
            promotion: {
              ...p,
              expectedCashbackMXN: expected,
              creditedCashbackMXN: credited ? expected : 0,
              reconciliationStatus: credited ? ('credited' as const) : ('pending' as const),
              deductedFromCardBalance: credited && expected > 0,
              creditedDate: credited ? todayISO : undefined,
            },
          };
        });
        return {
          ...prev,
          transactions: updatedTransactions,
        };
      });

      notify(
        credited
          ? `Bonificación (${formatMXN(bonusAmt)}) marcada como abonada y descontada del saldo de la tarjeta.`
          : 'Bonificación devuelta a estado pendiente (saldo de tarjeta recalculado).',
        credited ? 'success' : 'info'
      );
    },
    [commit, notify]
  );

  // Record Realized Investment Yield (distinguishes actual obtained yields from estimated accrued yields)
  const recordInvestmentRealizedYield = useCallback(
    (params: {
      investmentAccountId: string;
      amountMXN: number;
      date: string;
      description: string;
      depositToDebitAccountId?: string;
    }) => {
      const amt = round2(params.amountMXN);
      if (amt <= 0) return;

      commit((prev) => {
        const invAcc = prev.accounts.find(
          (a) => a.id === params.investmentAccountId && a.type === 'investment'
        );
        if (!invAcc || invAcc.type !== 'investment') return prev;

        if (params.depositToDebitAccountId) {
          // Paid out to a debit account: record income on debit + track realized yield on investment note/tx
          const payoutTx: Transaction = {
            id: generateId('tx'),
            ownerId: invAcc.ownerId || prev.profiles[0]?.id,
            type: 'income',
            description: params.description || `Rendimiento cobrado — ${invAcc.name}`,
            amountOriginal: amt,
            currency: 'MXN',
            exchangeRate: 1,
            amountMXN: amt,
            date: params.date,
            categoryId: 'cat-dividends',
            accountId: params.depositToDebitAccountId,
            paymentMethod: 'Transferencia SPEI',
            merchant: invAcc.institution,
            notes: `Rendimiento efectivamente obtenido de ${invAcc.name} y depositado a cuenta de liquidez.`,
            tags: ['rendimiento', 'inversion'],
            status: 'confirmed',
            createdAt: new Date().toISOString(),
          };
          return {
            ...prev,
            transactions: [payoutTx, ...prev.transactions],
          };
        }

        // Retained / reinvested inside the investment instrument -> confirmed income tx on investment account
        const yieldTx: Transaction = {
          id: generateId('tx'),
          ownerId: invAcc.ownerId || prev.profiles[0]?.id,
          type: 'income',
          description: params.description || `Rendimiento obtenido — ${invAcc.name}`,
          amountOriginal: amt,
          currency: 'MXN',
          exchangeRate: 1,
          amountMXN: amt,
          date: params.date,
          categoryId: 'cat-dividends',
          accountId: invAcc.id,
          paymentMethod: 'Movimiento interno',
          merchant: invAcc.institution,
          notes: `Rendimiento efectivamente obtenido acreditado en ${invAcc.name}.`,
          tags: ['rendimiento', 'inversion'],
          status: 'confirmed',
          createdAt: new Date().toISOString(),
        };

        return {
          ...prev,
          transactions: [yieldTx, ...prev.transactions],
        };
      });

      notify(`Rendimiento obtenido de ${formatMXN(amt)} registrado correctamente.`);
    },
    [commit, notify]
  );

  // Update Variable-Income Investment Market Value (Acciones, ETFs, FIBRAs, Cripto)
  const updateVariableInvestmentValue = useCallback(
    (params: {
      accountId: string;
      currentMarketValueMXN: number;
      units?: number;
      unitPrice?: number;
      valuationDate?: string;
    }) => {
      const todayISO = params.valuationDate || getMexicoCityTodayISO();
      const val = Math.max(0, round2(params.currentMarketValueMXN));
      commit((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => {
          if (a.id !== params.accountId || a.type !== 'investment') return a;
          return {
            ...a,
            yieldType: 'variable',
            currentMarketValueMXN: val,
            units: params.units !== undefined ? params.units : a.units,
            unitPrice: params.unitPrice !== undefined ? params.unitPrice : a.unitPrice,
            lastValuationDate: todayISO,
          };
        }),
      }));
      notify(`Valor de mercado actualizado a ${formatMXN(val)}.`);
    },
    [commit, notify]
  );

  // Reinvest a matured fixed-rate investment with new amount, rate, and maturity date
  const reinvestMaturedInvestment = useCallback(
    (params: {
      accountId: string;
      newPrincipalMXN: number;
      newAnnualRate: number;
      newMaturityDate: string;
      newTermDays?: number;
    }) => {
      const todayISO = getMexicoCityTodayISO();
      const newPrincipal = Math.max(0, round2(params.newPrincipalMXN));
      const newRate = Math.max(0, Number(params.newAnnualRate) || 0);

      commit((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => {
          if (a.id !== params.accountId || a.type !== 'investment') return a;
          const fx = a.initialExchangeRate || 1;
          const openMs = new Date(`${todayISO}T00:00:00`).getTime();
          const matMs = new Date(`${params.newMaturityDate}T00:00:00`).getTime();
          const computedDays =
            params.newTermDays && params.newTermDays > 0
              ? params.newTermDays
              : Number.isFinite(matMs) && Number.isFinite(openMs)
                ? Math.max(1, Math.round((matMs - openMs) / (1000 * 60 * 60 * 24)))
                : a.termDays;
          return {
            ...a,
            initialCapital: round2(newPrincipal / fx),
            annualRate: newRate,
            openingDate: todayISO,
            maturityDate: params.newMaturityDate,
            termDays: computedDays,
            realizedReturnsMXN: 0,
            status: 'active',
          };
        }),
        // Keep historical txs on other accounts; neutralize old investment-only inflows/outflows prior to reset date by setting openingDate=todayISO (computeInvestmentBreakdown ignores txs before opening? Wait: let's filter old principal-mutating txs? No, better: adjust initialCapital relative to net tx flows so history is preserved!)
      }));
      notify(
        `Inversión reinvertida por ${formatMXN(newPrincipal)} al ${newRate}% anual con vencimiento ${params.newMaturityDate}.`
      );
    },
    [commit, notify]
  );

  // Withdraw a matured fixed-rate investment (principal + net returns) into a chosen debit account
  const withdrawMaturedInvestment = useCallback(
    (params: {
      accountId: string;
      destinationDebitAccountId: string;
      totalWithdrawMXN: number;
      realizedYieldMXN: number;
      date?: string;
    }) => {
      const txDate = params.date || getMexicoCityTodayISO();
      const totalAmt = Math.max(0, round2(params.totalWithdrawMXN));
      const yieldAmt = Math.max(0, round2(params.realizedYieldMXN));
      const principalPart = Math.max(0, round2(totalAmt - yieldAmt));
      if (totalAmt <= 0) return;

      commit((prev) => {
        const invAcc = prev.accounts.find(
          (a) => a.id === params.accountId && a.type === 'investment'
        );
        if (!invAcc || invAcc.type !== 'investment') return prev;
        const ownerId = invAcc.ownerId || prev.profiles[0]?.id;
        const nowISO = new Date().toISOString();
        const newTxs: Transaction[] = [];

        if (principalPart > 0) {
          newTxs.push({
            id: generateId('tx'),
            ownerId,
            type: 'withdrawal',
            description: `Retiro de capital por vencimiento — ${invAcc.name}`,
            amountOriginal: principalPart,
            currency: 'MXN',
            exchangeRate: 1,
            amountMXN: principalPart,
            date: txDate,
            categoryId: 'cat-internal',
            accountId: invAcc.id,
            toAccountId: params.destinationDebitAccountId,
            paymentMethod: 'Transferencia SPEI',
            merchant: invAcc.institution,
            notes: `Liquidación al vencimiento de ${invAcc.name}.`,
            tags: ['vencimiento', 'retiro-inversion'],
            status: 'confirmed',
            createdAt: nowISO,
          });
        }

        if (yieldAmt > 0) {
          newTxs.push({
            id: generateId('tx'),
            ownerId,
            type: 'income',
            description: `Rendimiento neto al vencimiento — ${invAcc.name}`,
            amountOriginal: yieldAmt,
            currency: 'MXN',
            exchangeRate: 1,
            amountMXN: yieldAmt,
            date: txDate,
            categoryId: 'cat-dividends',
            accountId: params.destinationDebitAccountId,
            paymentMethod: 'Transferencia SPEI',
            merchant: invAcc.institution,
            notes: `Rendimiento neto cobrado al vencer ${invAcc.name}.`,
            tags: ['rendimiento', 'vencimiento'],
            status: 'confirmed',
            createdAt: nowISO,
          });
        }

        return {
          ...prev,
          accounts: prev.accounts.map((a) =>
            a.id === invAcc.id ? { ...a, status: 'closed' as const } : a
          ),
          transactions: [...newTxs, ...prev.transactions],
        };
      });

      notify(`Inversión liquidada: ${formatMXN(totalAmt)} transferidos a tu cuenta de débito.`);
    },
    [commit, notify]
  );

  // Physical Assets (Bienes y Activos) CRUD
  const addPhysicalAsset = useCallback(
    (input: Omit<PhysicalAsset, 'id' | 'createdAt'>): PhysicalAsset => {
      const created: PhysicalAsset = {
        ...input,
        ownerId: input.ownerId || defaultOwnerId,
        id: generateId('asset'),
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        physicalAssets: [created, ...(prev.physicalAssets ?? [])],
      }));
      notify(`Bien patrimonial "${created.name}" registrado.`);
      return created;
    },
    [commit, defaultOwnerId, notify]
  );

  const updatePhysicalAsset = useCallback(
    (asset: PhysicalAsset) => {
      commit((prev) => ({
        ...prev,
        physicalAssets: (prev.physicalAssets ?? []).map((a) => (a.id === asset.id ? asset : a)),
      }));
      notify(`Bien patrimonial "${asset.name}" actualizado.`);
    },
    [commit, notify]
  );

  const deletePhysicalAsset = useCallback(
    (assetId: string) => {
      commit((prev) => ({
        ...prev,
        physicalAssets: (prev.physicalAssets ?? []).filter((a) => a.id !== assetId),
      }));
      notify('Bien patrimonial eliminado.', 'info');
    },
    [commit, notify]
  );

  // Atomic bulk import from validated Excel rows (strictly after user preview & confirmation)
  const importExcelTransactions = useCallback(
    (drafts: ImportTransactionDraft[]): number => {
      if (drafts.length === 0) return 0;
      const nowISO = new Date().toISOString();

      commit((prev) => {
        const nextCategories = [...prev.categories];
        const catNameIndex = new Map(
          nextCategories.map((c) => [
            c.name
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim(),
            c.id,
          ])
        );

        const newTxs: Transaction[] = drafts.map((draft) => {
          let resolvedCategoryId = draft.categoryId;
          if (draft.autoCreateCategoryName && draft.autoCreateCategoryType) {
            const normKey = draft.autoCreateCategoryName
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim();
            const existingId = catNameIndex.get(normKey);
            if (existingId) {
              resolvedCategoryId = existingId;
            } else {
              const createdCat = createCategoryFromImportName(
                draft.autoCreateCategoryName,
                draft.autoCreateCategoryType
              );
              nextCategories.push(createdCat);
              catNameIndex.set(normKey, createdCat.id);
              resolvedCategoryId = createdCat.id;
            }
          }

          const { autoCreateCategoryName: _cName, autoCreateCategoryType: _cType, ...cleanDraft } =
            draft;

          return {
            ...cleanDraft,
            ownerId: cleanDraft.ownerId || defaultOwnerId,
            categoryId: resolvedCategoryId,
            id: generateId('tx'),
            createdAt: nowISO,
          };
        });

        return {
          ...prev,
          categories: nextCategories,
          transactions: [...newTxs, ...prev.transactions],
        };
      });

      notify(`Se importaron ${drafts.length} movimiento(s) desde Excel correctamente.`);
      return drafts.length;
    },
    [commit, defaultOwnerId, notify]
  );

  const importExcelAccounts = useCallback(
    (drafts: ImportAccountDraft[]): number => {
      if (drafts.length === 0) return 0;
      const nowISO = new Date().toISOString();

      commit((prev) => {
        const created: Account[] = drafts.map(
          (d) =>
            ({
              ...d,
              ownerId: d.ownerId || defaultOwnerId,
              id: generateId('acc'),
              createdAt: nowISO,
            }) as Account
        );
        return {
          ...prev,
          accounts: [...prev.accounts, ...created],
        };
      });

      notify(`Se importaron ${drafts.length} cuenta(s)/inversión(es) desde Excel correctamente.`);
      return drafts.length;
    },
    [commit, defaultOwnerId, notify]
  );

  const availableYears = useMemo(() => {
    const currentYear = Number(getMexicoCityTodayISO().slice(0, 4));
    const set = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    for (const tx of rawDb.transactions) {
      const y = Number(tx.date.slice(0, 4));
      if (y >= 2000 && y <= 2100) set.add(y);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [rawDb.transactions]);

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        db,
        db.settings.selectedYear,
        db.settings.selectedMonth,
        db.settings.periodMode,
        visibleOwnerIds
      ),
    [db, visibleOwnerIds]
  );

  const automationAlerts = useMemo(() => computeAutomationAlerts(db), [db]);

  const upcomingCardDueAlerts = useMemo<UpcomingCardDueAlert[]>(() => {
    return metrics.creditCardSummaries
      .filter((s) => s.usedBalanceMXN > 0 && s.daysToPaymentDue <= 5)
      .map((s) => ({
        accountId: s.card.id,
        cardName: s.card.name,
        bank: s.card.bank,
        dueDate: s.nextPaymentDueDate,
        daysUntilDue: s.daysToPaymentDue,
        paymentDueMXN:
          s.estimatedNetPaymentMXN > 0 ? s.estimatedNetPaymentMXN : s.noInterestPaymentMXN,
        usedBalanceMXN: s.usedBalanceMXN,
      }))
      .sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  }, [metrics.creditCardSummaries]);

  const pendingTransferNotices = useMemo(
    () =>
      (rawDb.transferNotices ?? [])
        .filter((n) => n.toProfileId === activeProfile.id && n.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawDb.transferNotices, activeProfile.id]
  );

  const sentTransferNotices = useMemo(
    () =>
      (rawDb.transferNotices ?? [])
        .filter((n) => n.fromProfileId === activeProfile.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawDb.transferNotices, activeProfile.id]
  );

  const totalNotificationsCount =
    pendingTransferNotices.length + upcomingCardDueAlerts.length + automationAlerts.length;

  const maturedFixedInvestments = useMemo(() => {
    const todayISO = getMexicoCityTodayISO();
    return rawDb.accounts.filter(
      (a): a is InvestmentAccount =>
        a.type === 'investment' &&
        (a.yieldType ?? 'fixed') === 'fixed' &&
        a.status === 'active' &&
        Boolean(a.maturityDate) &&
        a.maturityDate! <= todayISO
    );
  }, [rawDb.accounts]);

  const value: FinanceContextValue = {
    db,
    rawDb,
    loading,
    activeRoute,
    setActiveRoute,
    metrics,
    availableYears,
    automationAlerts,
    upcomingCardDueAlerts,
    pendingTransferNotices,
    sentTransferNotices,
    totalNotificationsCount,
    toast,
    notify,
    supabaseConfigured: isSupabaseConfigured,
    cloudSessionUserId,
    cloudSyncState,
    pendingGoogleAuthUser,
    signInWithEmailPassword,
    signInWithGoogleOAuth,
    completeGoogleProfileSetup,
    signOutCloudSession,
    refreshCloudData,
    activeProfile,
    profileMap,
    linkedCircleContacts,
    financeVisibleProfiles,
    viewScope,
    setViewScope,
    visibleOwnerIds,
    activeChartColors,
    isLocked,
    deviceProfiles,
    unlockProfile,
    unlockDeviceProfileWithPin,
    unlockDeviceProfileWithBiometrics,
    removeDeviceProfile,
    lockApp,
    setRequireLockOnStart,
    setWebNotificationsEnabled,
    registerAccount,
    addProfile,
    updateProfile,
    deleteProfile,
    linkProfileByCode,
    updateCircleLink,
    removeCircleLink,
    sendTransferNotice,
    acceptTransferNotice,
    rejectTransferNotice,
    addSplitBill,
    updateSplitBill,
    deleteSplitBill,
    toggleTheme,
    setSelectedYear,
    setSelectedMonth,
    setPeriodMode,
    updateExchangeRate,
    loadDemoData,
    clearAllData,
    importBackupJSON,
    exportBackupJSON,
    addAccount,
    updateAccount,
    deleteAccount,
    setCardAnnualFeeStatus,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    toggleTransactionStatus,
    recordCardPayment,
    recordAuditedAdjustment,
    toggleInstallmentEntryStatus,
    updateInstallmentPlan,
    deleteInstallmentPlan,
    prepayInstallmentPlan,
    addCategory,
    updateCategory,
    deleteCategory,
    addAutomation,
    updateAutomation,
    deleteAutomation,
    confirmOccurrence,
    skipOccurrence,
    moveOccurrence,
    resetOccurrence,
    addHoliday,
    updateHoliday,
    deleteHoliday,
    seedOfficialHolidaysForYear,
    addBankPromotion,
    updateBankPromotion,
    deleteBankPromotion,
    togglePromotionRegistered,
    reconcileTransactionPromotion,
    togglePromotionCredited,
    maturedFixedInvestments,
    recordInvestmentRealizedYield,
    updateVariableInvestmentValue,
    reinvestMaturedInvestment,
    withdrawMaturedInvestment,
    addPhysicalAsset,
    updatePhysicalAsset,
    deletePhysicalAsset,
    importExcelTransactions,
    importExcelAccounts,
  };

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
};

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
