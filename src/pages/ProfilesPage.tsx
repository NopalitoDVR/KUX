import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Edit3,
  Eye,
  Fingerprint,
  Image as ImageIcon,
  Info,
  KeyRound,
  Link2,
  LogOut,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Sun,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  AccentThemeId,
  CircleRelationship,
  FamilyProfile,
  ProfileGroup,
  ProfileRole,
  TransferNoticeKind,
  WallpaperConfig,
  WallpaperPresetId,
} from '../types/finance';
import {
  ACCENT_THEMES,
  ACCENT_THEME_LIST,
  WALLPAPER_PRESETS,
  WALLPAPER_PRESET_LIST,
} from '../utils/themeEngine';
import { compressAvatarFile, compressWallpaperFile } from '../utils/imageCompression';
import {
  BiometricEnvironment,
  checkBiometricEnvironment,
  registerBiometricForProfile,
} from '../services/biometrics';
import {
  getWebNotificationStatus,
  requestWebNotificationPermission,
  triggerWebNotification,
} from '../services/notifications';
import { computeAccountBalanceMXN, computeInvestmentBreakdown } from '../engine/accounting';
import { getMexicoCityTodayISO } from '../engine/businessDays';
import { formatMXN, round2 } from '../utils/format';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { ConfirmModal } from '../components/ConfirmModal';

type ProfilesTab = 'circle' | 'members' | 'appearance' | 'security';

const RELATIONSHIP_LABELS: Record<CircleRelationship, string> = {
  partner: 'Pareja',
  family: 'Familia',
  friend: 'Amigo',
};

const RELATIONSHIP_PRESETS: Array<{
  id: string;
  label: string;
  relationship: CircleRelationship;
}> = [
  { id: 'Pareja', label: 'Pareja', relationship: 'partner' },
  { id: 'Familia', label: 'Familia', relationship: 'family' },
  { id: 'Amigo', label: 'Amigo', relationship: 'friend' },
  { id: 'Roomie', label: 'Roomie', relationship: 'friend' },
  { id: 'Otro', label: 'Otro', relationship: 'friend' },
];

function getLinkDisplayLabel(link: {
  relationship: CircleRelationship;
  customLabel?: string;
}): string {
  return link.customLabel?.trim() || RELATIONSHIP_LABELS[link.relationship];
}

export const ProfilesPage: React.FC = () => {
  const {
    rawDb,
    activeProfile,
    profileMap,
    linkedCircleContacts,
    financeVisibleProfiles,
    sentTransferNotices,
    setViewScope,
    setActiveRoute,
    unlockProfile,
    setRequireLockOnStart,
    setWebNotificationsEnabled,
    addProfile,
    updateProfile,
    deleteProfile,
    linkProfileByCode,
    updateCircleLink,
    removeCircleLink,
    sendTransferNotice,
    notify,
    supabaseConfigured,
    cloudSessionUserId,
    cloudSyncState,
    refreshCloudData,
    signOutCloudSession,
  } = useFinance();

  const [tab, setTab] = useState<ProfilesTab>('circle');
  const [editingMemberModal, setEditingMemberModal] = useState<{
    open: boolean;
    profile?: FamilyProfile;
  }>({ open: false });
  const [deleteTarget, setDeleteTarget] = useState<FamilyProfile | null>(null);

  // Circle & Link by Code state
  const [copiedCode, setCopiedCode] = useState(false);
  const [linkCodeInput, setLinkCodeInput] = useState('');
  const [linkNameInput, setLinkNameInput] = useState('');
  const [linkPreset, setLinkPreset] = useState<string>('Amigo');
  const [linkRelationship, setLinkRelationship] = useState<CircleRelationship>('friend');
  const [linkCustomLabel, setLinkCustomLabel] = useState('');
  const [linkCanViewFinances, setLinkCanViewFinances] = useState(false);
  const [linkFeedback, setLinkFeedback] = useState<{ tone: 'error' | 'ok'; text: string } | null>(
    null
  );
  const [linkBusy, setLinkBusy] = useState(false);

  // Inline custom relationship label editor for linked contacts
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editLinkPreset, setEditLinkPreset] = useState<string>('Amigo');
  const [editLinkRelationship, setEditLinkRelationship] = useState<CircleRelationship>('friend');
  const [editLinkCustomLabel, setEditLinkCustomLabel] = useState<string>('');

  // Send Transfer / Charge Notice Modal state
  const [noticeModalTarget, setNoticeModalTarget] = useState<FamilyProfile | null>(null);
  const [noticeKind, setNoticeKind] = useState<TransferNoticeKind>('transfer_sent');
  const [noticeAmount, setNoticeAmount] = useState('');
  const [noticeConcept, setNoticeConcept] = useState('');
  const [noticeDate, setNoticeDate] = useState(() => getMexicoCityTodayISO());

  // Web Notification permission status
  const [webNotifStatus, setWebNotifStatus] = useState(() => getWebNotificationStatus());

  // Member Modal Form State
  const [mNombre, setMNombre] = useState('');
  const [mGrupo, setMGrupo] = useState<ProfileGroup>('Personal');
  const [mRol, setMRol] = useState<ProfileRole>('Miembro');
  const [mPin, setMPin] = useState('1234');
  const [mTema, setMTema] = useState<AccentThemeId>('emerald');
  const [mFoto, setMFoto] = useState<string | undefined>(undefined);
  const [mCompressing, setMCompressing] = useState(false);

  // Appearance tab target profile (defaults to activeProfile)
  const [appearanceProfileId, setAppearanceProfileId] = useState<string>(activeProfile.id);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);
  const modalAvatarInputRef = useRef<HTMLInputElement>(null);

  // Security tab state
  const [secProfileId, setSecProfileId] = useState<string>(activeProfile.id);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [bioEnv, setBioEnv] = useState<BiometricEnvironment | null>(null);
  const [bioBusy, setBioBusy] = useState(false);

  useEffect(() => {
    setAppearanceProfileId(activeProfile.id);
    setSecProfileId(activeProfile.id);
  }, [activeProfile.id]);

  useEffect(() => {
    let mounted = true;
    checkBiometricEnvironment().then((res) => {
      if (mounted) setBioEnv(res);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const appearanceProfile = useMemo(
    () => rawDb.profiles.find((p) => p.id === appearanceProfileId) ?? activeProfile,
    [rawDb.profiles, appearanceProfileId, activeProfile]
  );

  const secProfile = useMemo(
    () => rawDb.profiles.find((p) => p.id === secProfileId) ?? activeProfile,
    [rawDb.profiles, secProfileId, activeProfile]
  );

  // Financial snapshot per family member
  const memberSnapshots = useMemo(() => {
    const map = new Map<
      string,
      { liquidMXN: number; investedMXN: number; debtMXN: number; accountsCount: number }
    >();
    for (const p of rawDb.profiles) {
      map.set(p.id, { liquidMXN: 0, investedMXN: 0, debtMXN: 0, accountsCount: 0 });
    }
    for (const acc of rawDb.accounts) {
      const ownerId = acc.ownerId || rawDb.profiles[0]?.id;
      const entry = map.get(ownerId);
      if (!entry) continue;
      entry.accountsCount += 1;
      if (acc.type === 'debit') {
        entry.liquidMXN = round2(
          entry.liquidMXN + computeAccountBalanceMXN(acc, rawDb.transactions)
        );
      } else if (acc.type === 'investment') {
        const br = computeInvestmentBreakdown(acc, rawDb.transactions);
        entry.investedMXN = round2(entry.investedMXN + br.totalValueMXN);
      } else if (acc.type === 'credit') {
        entry.debtMXN = round2(
          entry.debtMXN + Math.max(0, computeAccountBalanceMXN(acc, rawDb.transactions))
        );
      }
    }
    return map;
  }, [rawDb.accounts, rawDb.transactions, rawDb.profiles]);

  const openCreateMember = () => {
    setMNombre('');
    setMGrupo('Familia');
    setMRol('Miembro');
    setMPin('1234');
    setMTema('blue');
    setMFoto(undefined);
    setEditingMemberModal({ open: true });
  };

  const openEditMember = (profile: FamilyProfile) => {
    setMNombre(profile.nombre);
    setMGrupo(profile.grupo);
    setMRol(profile.rol);
    setMPin(profile.pin);
    setMTema(profile.temaColor);
    setMFoto(profile.fotoPerfil);
    setEditingMemberModal({ open: true, profile });
  };

  const handleModalAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMCompressing(true);
    try {
      const dataUrl = await compressAvatarFile(file);
      setMFoto(dataUrl);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo procesar la foto.', 'error');
    } finally {
      setMCompressing(false);
      e.target.value = '';
    }
  };

  const handleSaveMember = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mNombre.trim();
    if (!trimmed) {
      notify('Ingresa el nombre del integrante.', 'error');
      return;
    }
    if (!/^\d{4}$/.test(mPin)) {
      notify('El PIN debe tener exactamente 4 dígitos numéricos.', 'error');
      return;
    }
    const swatchHex = ACCENT_THEMES[mTema]?.swatchHex ?? '#10B981';

    if (editingMemberModal.profile) {
      const existing = editingMemberModal.profile;
      updateProfile({
        ...existing,
        nombre: trimmed,
        grupo: mGrupo,
        rol: mRol,
        pin: mPin,
        isDefaultPin: mPin === existing.pin ? existing.isDefaultPin : false,
        temaColor: mTema,
        colorTag: swatchHex,
        fotoPerfil: mFoto,
      });
    } else {
      addProfile({
        nombre: trimmed,
        grupo: mGrupo,
        rol: mRol,
        pin: mPin,
        isDefaultPin: mPin === '1234',
        temaColor: mTema,
        modoOscuro: rawDb.settings.theme,
        fondoPantalla: {
          type: 'preset',
          value: 'none',
          opacity: 0.25,
          blur: 4,
        },
        colorTag: swatchHex,
        fotoPerfil: mFoto,
      });
    }
    setEditingMemberModal({ open: false });
  };

  const handleAppearanceAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarBusy(true);
    try {
      const compressed = await compressAvatarFile(file);
      updateProfile({ ...appearanceProfile, fotoPerfil: compressed });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al comprimir imagen.', 'error');
    } finally {
      setAvatarBusy(false);
      e.target.value = '';
    }
  };

  const handleWallpaperUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setWallpaperBusy(true);
    try {
      const compressed = await compressWallpaperFile(file);
      const nextWp: WallpaperConfig = {
        type: 'custom',
        value: compressed,
        opacity: Math.max(0.18, appearanceProfile.fondoPantalla?.opacity ?? 0.3),
        blur: appearanceProfile.fondoPantalla?.blur ?? 4,
      };
      updateProfile({ ...appearanceProfile, fondoPantalla: nextWp });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al procesar el fondo.', 'error');
    } finally {
      setWallpaperBusy(false);
      e.target.value = '';
    }
  };

  const updateWallpaperConfig = (patch: Partial<WallpaperConfig>) => {
    const current: WallpaperConfig = appearanceProfile.fondoPantalla ?? {
      type: 'preset',
      value: 'none',
      opacity: 0.25,
      blur: 4,
    };
    updateProfile({
      ...appearanceProfile,
      fondoPantalla: { ...current, ...patch },
    });
  };

  const handleSelectWallpaperPreset = (presetId: WallpaperPresetId) => {
    updateWallpaperConfig({
      type: 'preset',
      value: presetId,
      opacity: presetId === 'none' ? 0 : Math.max(0.2, appearanceProfile.fondoPantalla?.opacity ?? 0.35),
    });
  };

  const handleChangePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin)) {
      notify('El nuevo PIN debe tener exactamente 4 números.', 'error');
      return;
    }
    if (newPin !== confirmPin) {
      notify('Los PIN ingresados no coinciden.', 'error');
      return;
    }
    updateProfile({
      ...secProfile,
      pin: newPin,
      isDefaultPin: false,
    });
    setNewPin('');
    setConfirmPin('');
  };

  const handleEnrollBiometric = async () => {
    setBioBusy(true);
    const res = await registerBiometricForProfile(secProfile);
    setBioBusy(false);
    if (res.ok && res.credentialId) {
      updateProfile({
        ...secProfile,
        biometricCredentialId: res.credentialId,
        biometricEnabled: true,
      });
      notify(res.message, 'success');
    } else {
      notify(res.message, 'info');
    }
  };

  const handleDisableBiometric = () => {
    updateProfile({
      ...secProfile,
      biometricCredentialId: undefined,
      biometricEnabled: false,
    });
    notify('Acceso biométrico desvinculado. El PIN de 4 dígitos sigue activo.', 'info');
  };

  const wp = appearanceProfile.fondoPantalla ?? {
    type: 'preset' as const,
    value: 'none',
    opacity: 0.25,
    blur: 4,
  };

  const previewBgStyle = useMemo<React.CSSProperties>(() => {
    if (wp.type === 'custom' && wp.value) {
      return {
        backgroundImage: `url(${wp.value})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    const preset = WALLPAPER_PRESETS[wp.value as WallpaperPresetId] ?? WALLPAPER_PRESETS.none;
    const bg =
      rawDb.settings.theme === 'dark' ? preset.darkBackground : preset.lightBackground;
    return bg === 'none' ? {} : { backgroundImage: bg };
  }, [wp, rawDb.settings.theme]);

  const financeVisibleIdSet = useMemo(
    () => new Set(financeVisibleProfiles.map((p) => p.id)),
    [financeVisibleProfiles]
  );

  const linkedLinkByProfileId = useMemo(() => {
    const map = new Map<string, (typeof linkedCircleContacts)[number]['link']>();
    for (const item of linkedCircleContacts) {
      map.set(item.profile.id, item.link);
    }
    return map;
  }, [linkedCircleContacts]);

  const visibleMemberProfiles = useMemo(() => {
    const seen = new Set<string>([activeProfile.id]);
    const list: FamilyProfile[] = [activeProfile];
    for (const { profile } of linkedCircleContacts) {
      if (!seen.has(profile.id)) {
        seen.add(profile.id);
        list.push(profile);
      }
    }
    return list;
  }, [activeProfile, linkedCircleContacts]);

  const handleCopyLinkCode = async () => {
    const code = activeProfile.linkCode || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      notify(`Código ${code} copiado al portapapeles.`);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      notify(`Tu código es ${code}`, 'info');
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkFeedback(null);
    setLinkBusy(true);
    const chosenLabel =
      linkPreset === 'Otro'
        ? linkCustomLabel.trim() || 'Otro'
        : linkCustomLabel.trim() || linkPreset;
    const res = await linkProfileByCode({
      code: linkCodeInput,
      relationship: linkRelationship,
      customLabel: chosenLabel,
      canViewFinances: linkRelationship === 'friend' ? false : linkCanViewFinances,
      contactNameIfNew: linkNameInput,
    });
    setLinkBusy(false);
    if (res.ok) {
      setLinkCodeInput('');
      setLinkNameInput('');
      setLinkCustomLabel('');
      setLinkFeedback({ tone: 'ok', text: res.message });
    } else {
      setLinkFeedback({ tone: 'error', text: res.message });
    }
  };

  const startEditingLinkLabel = (link: (typeof linkedCircleContacts)[number]['link']) => {
    const currentLabel = getLinkDisplayLabel(link);
    const matchedPreset = RELATIONSHIP_PRESETS.find(
      (p) => p.label.toLowerCase() === currentLabel.toLowerCase() && p.id !== 'Otro'
    );
    setEditingLinkId(link.id);
    setEditLinkPreset(matchedPreset ? matchedPreset.id : 'Otro');
    setEditLinkRelationship(link.relationship);
    setEditLinkCustomLabel(matchedPreset ? '' : currentLabel);
  };

  const handleSaveLinkLabel = (linkId: string) => {
    const finalLabel =
      editLinkPreset === 'Otro'
        ? editLinkCustomLabel.trim() || 'Otro'
        : editLinkCustomLabel.trim() || editLinkPreset;
    updateCircleLink(linkId, {
      relationship: editLinkRelationship,
      customLabel: finalLabel,
    });
    setEditingLinkId(null);
  };

  const openNoticeModal = (target: FamilyProfile) => {
    setNoticeModalTarget(target);
    setNoticeKind('transfer_sent');
    setNoticeAmount('');
    setNoticeConcept('');
    setNoticeDate(getMexicoCityTodayISO());
  };

  const handleSendNoticeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeModalTarget) return;
    const amt = Number(noticeAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Ingresa un monto válido mayor a $0.', 'error');
      return;
    }
    const sent = sendTransferNotice({
      toProfileId: noticeModalTarget.id,
      kind: noticeKind,
      amountMXN: amt,
      concept:
        noticeConcept.trim() ||
        (noticeKind === 'transfer_sent'
          ? `Te transferí ${formatMXN(amt)}`
          : `Te corresponde ${formatMXN(amt)}`),
      date: noticeDate,
    });
    if (sent) {
      setNoticeModalTarget(null);
    }
  };

  const handleToggleWebNotifications = async () => {
    const currentlyEnabled = Boolean(rawDb.settings.webNotificationsEnabled);
    if (currentlyEnabled) {
      setWebNotificationsEnabled(false);
      notify('Notificaciones del navegador desactivadas.', 'info');
      return;
    }
    const res = await requestWebNotificationPermission();
    setWebNotifStatus(getWebNotificationStatus());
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
      'Tus notificaciones del navegador están activas para avisos, tarjetas y automatizaciones.',
      'kux-test-alert'
    );
    notify(res.message, res.ok ? 'success' : 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Mi Círculo, Perfiles y Personalización
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Comparte tu código de vínculo, controla quién puede ver tus finanzas, envía avisos a amigos y personaliza KUX.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void signOutCloudSession()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-zinc-800 dark:bg-[#111113] dark:text-rose-400 dark:hover:bg-rose-950/30"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cerrar sesión
          </button>
          <button
            type="button"
            onClick={openCreateMember}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg kux-btn-primary px-3.5 py-2 text-xs font-semibold shadow-sm"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Agregar perfil local
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100/70 p-1 dark:border-zinc-800 dark:bg-zinc-900/70">
        {(
          [
            { id: 'circle', label: 'Mi Círculo y Vínculos', icon: Link2 },
            { id: 'members', label: 'Cuentas y Perfiles', icon: Users },
            { id: 'appearance', label: 'Apariencia y Fondos', icon: Palette },
            { id: 'security', label: 'PIN, Huella y Alertas', icon: Shield },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-initial ${
                active
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================
          TAB 0: MI CÍRCULO Y VÍNCULOS
      =================================================== */}
      {tab === 'circle' && (
        <div className="space-y-6">
          {/* Top Grid: My Personal Link Code + Link By Code Form */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Personal Link Code Card */}
            <div className="lg:col-span-5 kux-card flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <div>
                <div className="flex items-center gap-3">
                  <ProfileAvatar profile={activeProfile} size="lg" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Cuenta personal · {activeProfile.rol}
                    </p>
                    <h3 className="truncate text-base font-bold text-zinc-900 dark:text-zinc-50">
                      {activeProfile.nombre}
                    </h3>
                    {(activeProfile.email || activeProfile.celular) && (
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {[activeProfile.email, activeProfile.celular].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Tu Código de Vínculo único
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-lg font-bold tracking-wider tabular-nums text-zinc-900 dark:text-zinc-50">
                      {activeProfile.linkCode || 'KUX-0000-KX'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLinkCode}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-semibold"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar
                        </>
                      )}
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Compártelo con tu pareja, familia o amigos para vincularse en KUX. Tú decides quién puede ver tus finanzas.
                  </p>
                </div>
              </div>

              <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                <span>Vínculos activos</span>
                <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {linkedCircleContacts.length} contacto(s)
                </span>
              </div>
            </div>

            {/* Link Someone By Code Form */}
            <div className="lg:col-span-7 kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Agregar o vincular por código
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Ingresa el código de vínculo KUX de tu pareja, familiar o amigo para conectarlo a tu círculo.
              </p>

              <form onSubmit={handleLinkSubmit} className="mt-4 space-y-4">
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    supabaseConfigured && cloudSessionUserId ? '' : 'sm:grid-cols-2'
                  }`}
                >
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Código de vínculo *
                    </label>
                    <input
                      type="text"
                      required
                      value={linkCodeInput}
                      onChange={(e) => setLinkCodeInput(e.target.value.toUpperCase())}
                      placeholder="Ej. KUX-7391-AR"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm uppercase tracking-wider text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  {!(supabaseConfigured && cloudSessionUserId) && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Nombre (si es código nuevo)
                      </label>
                      <input
                        type="text"
                        value={linkNameInput}
                        onChange={(e) => setLinkNameInput(e.target.value)}
                        placeholder="Opcional si ya existe en KUX"
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  )}
                </div>

                {/* Relationship Label Presets & Custom Tag */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Etiqueta de relación
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {RELATIONSHIP_PRESETS.map((preset) => {
                      const selected = linkPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setLinkPreset(preset.id);
                            setLinkRelationship(preset.relationship);
                            if (preset.relationship === 'friend') setLinkCanViewFinances(false);
                            if (preset.id !== 'Otro') setLinkCustomLabel('');
                          }}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            selected
                              ? 'kux-nav-active'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  {linkPreset === 'Otro' && (
                    <input
                      type="text"
                      maxLength={32}
                      value={linkCustomLabel}
                      onChange={(e) => setLinkCustomLabel(e.target.value)}
                      placeholder="Escribe una etiqueta personalizada (ej. Socio, Hermano, Novia...)"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  )}
                </div>

                {/* Direct Finance Visibility Question for Partner / Family ONLY */}
                {linkRelationship !== 'friend' ? (
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        ¿Deseas permitir que vea todas tus finanzas?
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        Si activas Sí, aparecerá en tu selector superior (En Conjunto / Individual).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={linkCanViewFinances}
                      onClick={() => setLinkCanViewFinances((v) => !v)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        linkCanViewFinances ? '' : 'bg-zinc-300 dark:bg-zinc-700'
                      }`}
                      style={
                        linkCanViewFinances
                          ? { backgroundColor: 'var(--kux-accent)' }
                          : undefined
                      }
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          linkCanViewFinances ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 text-xs text-zinc-600 dark:text-zinc-400">
                    Privacidad activa: los contactos con relación{' '}
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {linkPreset === 'Otro' ? linkCustomLabel.trim() || 'Otro' : linkPreset}
                    </span>{' '}
                    no ven tus saldos ni movimientos; únicamente sirven para avisos de transferencia y división de gastos.
                  </div>
                )}

                {linkFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      linkFeedback.tone === 'error'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {linkFeedback.text}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={linkBusy}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {linkBusy ? 'Buscando código...' : 'Vincular a mi círculo'}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Active Circle Contacts List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Personas vinculadas con {activeProfile.nombre.split(' ')[0]}
              </h3>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Envía avisos de transferencia o cobro sin exponer tus saldos
              </span>
            </div>

            {linkedCircleContacts.length === 0 ? (
              <div className="kux-card rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Aún no tienes personas vinculadas en tu círculo. Comparte tu código o agrega uno arriba.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {linkedCircleContacts.map(({ link, profile }) => {
                  const isFriend = link.relationship === 'friend';
                  const isEditingLabel = editingLinkId === link.id;
                  const displayLabel = getLinkDisplayLabel(link);
                  return (
                    <div
                      key={link.id}
                      className="kux-card flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#111113]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <ProfileAvatar profile={profile} size="md" />
                          <div className="min-w-0">
                            <h4 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {profile.nombre}
                            </h4>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                                {displayLabel}
                              </span>
                              {profile.linkCode && (
                                <span className="ml-1.5 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                                  · {profile.linkCode}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              isEditingLabel
                                ? setEditingLinkId(null)
                                : startEditingLinkLabel(link)
                            }
                            title="Editar etiqueta de relación"
                            aria-label={`Editar etiqueta de ${profile.nombre}`}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCircleLink(link.id)}
                            aria-label={`Desvincular a ${profile.nombre}`}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                          >
                            <Unlink className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {isEditingLabel && (
                        <div className="mt-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-3 space-y-2.5">
                          <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                            Etiqueta personalizada para {profile.nombre.split(' ')[0]}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {RELATIONSHIP_PRESETS.map((preset) => {
                              const selected = editLinkPreset === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => {
                                    setEditLinkPreset(preset.id);
                                    setEditLinkRelationship(preset.relationship);
                                    if (preset.id !== 'Otro') setEditLinkCustomLabel('');
                                  }}
                                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                    selected
                                      ? 'kux-nav-active'
                                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                          </div>
                          <input
                            type="text"
                            maxLength={32}
                            value={editLinkCustomLabel}
                            onChange={(e) => setEditLinkCustomLabel(e.target.value)}
                            placeholder={
                              editLinkPreset === 'Otro'
                                ? 'Escribe tu etiqueta (ej. Socio, Roomie, Hermano...)'
                                : `Opcional: personalizar "${editLinkPreset}"`
                            }
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingLinkId(null)}
                              className="rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveLinkLabel(link.id)}
                              className="rounded-md kux-btn-primary px-3 py-1 text-[11px] font-semibold"
                            >
                              Guardar
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Permission Control */}
                      <div className="mt-4 flex items-center justify-between gap-3 border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
                        <div>
                          <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                            {isFriend
                              ? 'Acceso a finanzas bloqueado'
                              : 'Ver todas las finanzas'}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {isFriend
                              ? 'Solo transferencias y división de gastos'
                              : link.canViewFinances
                                ? 'Visible en tu selector superior En Conjunto'
                                : 'Finanzas privadas (oculto del selector superior)'}
                          </p>
                        </div>

                        {!isFriend && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={link.canViewFinances}
                            onClick={() =>
                              updateCircleLink(link.id, {
                                canViewFinances: !link.canViewFinances,
                              })
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                              link.canViewFinances ? '' : 'bg-zinc-300 dark:bg-zinc-700'
                            }`}
                            style={
                              link.canViewFinances
                                ? { backgroundColor: 'var(--kux-accent)' }
                                : undefined
                            }
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                link.canViewFinances ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
                        <button
                          type="button"
                          onClick={() => openNoticeModal(profile)}
                          className="inline-flex flex-1 min-h-[36px] items-center justify-center gap-1.5 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-semibold"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Enviar aviso
                        </button>
                        {!isFriend && link.canViewFinances && (
                          <button
                            type="button"
                            onClick={() => {
                              setViewScope({ mode: 'individual', profileId: profile.id });
                              setActiveRoute('dashboard');
                            }}
                            className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Finanzas
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sent Transfer Notices Recent History */}
          {sentTransferNotices.length > 0 && (
            <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Avisos enviados recientemente
              </h3>
              <div className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {sentTransferNotices.slice(0, 6).map((n) => {
                  const recipient = profileMap.get(n.toProfileId);
                  return (
                    <div
                      key={n.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          Para {recipient?.nombre ?? 'Contacto'}: {n.concept}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {n.date} ·{' '}
                          {n.kind === 'transfer_sent'
                            ? 'Transferencia enviada'
                            : n.kind === 'split_charge'
                              ? 'División de gastos'
                              : 'Solicitud de cobro'}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatMXN(n.amountMXN)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            n.status === 'accepted'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : n.status === 'rejected'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {n.status === 'accepted'
                            ? 'Aceptado'
                            : n.status === 'rejected'
                              ? 'Rechazado'
                              : 'Pendiente'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================
          TAB 1: INTEGRANTES Y CUENTAS LOCALES
      =================================================== */}
      {tab === 'members' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleMemberProfiles.map((profile) => {
              const snap = memberSnapshots.get(profile.id) ?? {
                liquidMXN: 0,
                investedMXN: 0,
                debtMXN: 0,
                accountsCount: 0,
              };
              const netWorth = round2(snap.liquidMXN + snap.investedMXN - snap.debtMXN);
              const isCurrent = profile.id === activeProfile.id;
              const linkedEntry = linkedLinkByProfileId.get(profile.id);
              const palette = ACCENT_THEMES[profile.temaColor] ?? ACCENT_THEMES.emerald;

              return (
                <div
                  key={profile.id}
                  className="kux-card flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <ProfileAvatar profile={profile} size="lg" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {profile.nombre}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                            {isCurrent
                              ? `Cuenta personal · ${profile.rol}`
                              : linkedEntry
                                ? getLinkDisplayLabel(linkedEntry)
                                : 'Contacto vinculado'}
                            {isCurrent && (
                              <span className="ml-1 font-medium kux-accent-text">· Sesión activa</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditMember(profile)}
                          aria-label={`Editar ${profile.nombre}`}
                          className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {rawDb.profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(profile)}
                            aria-label={`Eliminar ${profile.nombre}`}
                            className="rounded-lg p-2 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Member Financial Summary (Only shown if authorized to view finances) */}
                    {financeVisibleIdSet.has(profile.id) ? (
                      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
                        <div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Patrimonio propio
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                            {formatMXN(netWorth)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Deuda tarjetas
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                            {formatMXN(snap.debtMXN)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Liquidez + Inversión
                          </p>
                          <p className="mt-0.5 font-mono text-xs font-medium tabular-nums text-zinc-700 dark:text-zinc-300">
                            {formatMXN(round2(snap.liquidMXN + snap.investedMXN))}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Tema y código
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: palette.swatchHex }}
                            />
                            <span className="font-mono text-[11px] truncate">
                              {profile.linkCode || palette.label}
                            </span>
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 text-xs text-zinc-500 dark:text-zinc-400">
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">
                          Finanzas privadas
                        </p>
                        <p className="mt-0.5 text-[11px]">
                          Este contacto no comparte sus saldos contigo. Código:{' '}
                          <span className="font-mono">{profile.linkCode}</span>
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
                    {financeVisibleIdSet.has(profile.id) && (
                      <button
                        type="button"
                        onClick={() => {
                          setViewScope({ mode: 'individual', profileId: profile.id });
                          setActiveRoute('dashboard');
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Ver finanzas
                      </button>
                    )}
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => {
                          unlockProfile(profile.id);
                          notify(`Sesión cambiada a ${profile.nombre}.`, 'info');
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg kux-btn-primary px-2.5 py-2 text-xs font-medium"
                      >
                        Usar cuenta
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="kux-card rounded-xl border border-zinc-200 bg-white p-4 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-400">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              Transparencia familiar y transferencias internas
            </p>
            <p className="mt-1 leading-relaxed">
              Todos los integrantes pueden consultar el resumen en conjunto, solo pareja o individual desde el selector global superior. Al registrar una{' '}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                Transferencia interna entre miembros de KUX
              </span>
              , la vista Individual contabiliza la salida/entrada de cada persona, mientras que En Conjunto o Solo Pareja la excluyen automáticamente de Ingresos y Gastos totales para no duplicar flujos.
            </p>
          </div>
        </div>
      )}

      {/* ===================================================
          TAB 2: APARIENCIA Y PERSONALIZACIÓN
      =================================================== */}
      {tab === 'appearance' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            {/* Profile Target Selector */}
            <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Perfil a personalizar
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Cada integrante guarda su propia foto, tema de color y fondo de pantalla.
                  </p>
                </div>
                <select
                  value={appearanceProfile.id}
                  onChange={(e) => setAppearanceProfileId(e.target.value)}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {visibleMemberProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} {p.id === activeProfile.id ? '(Activo)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Avatar Upload */}
              <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-zinc-100 pt-5 dark:border-zinc-800/80">
                <ProfileAvatar profile={appearanceProfile} size="xl" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Foto de perfil
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Se recorta y comprime automáticamente a máx. 256px para proteger el almacenamiento local.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAppearanceAvatarUpload}
                    />
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {avatarBusy ? 'Comprimiendo...' : 'Subir foto'}
                    </button>
                    {appearanceProfile.fotoPerfil && (
                      <button
                        type="button"
                        onClick={() =>
                          updateProfile({ ...appearanceProfile, fotoPerfil: undefined })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                      >
                        Quitar foto
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Interface Color Theme */}
            <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Tema de color y modo
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Actualiza botones, menú activo, acentos y gráficas en tiempo real.
                  </p>
                </div>

                {/* Light / Dark segmented toggle */}
                <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                  <button
                    type="button"
                    onClick={() =>
                      updateProfile({ ...appearanceProfile, modoOscuro: 'light' })
                    }
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                      appearanceProfile.modoOscuro === 'light'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    Claro
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateProfile({ ...appearanceProfile, modoOscuro: 'dark' })
                    }
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                      appearanceProfile.modoOscuro !== 'light'
                        ? 'bg-zinc-800 text-zinc-50 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    Oscuro
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ACCENT_THEME_LIST.map((palette) => {
                  const selected = appearanceProfile.temaColor === palette.id;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      onClick={() =>
                        updateProfile({
                          ...appearanceProfile,
                          temaColor: palette.id,
                          colorTag: palette.swatchHex,
                        })
                      }
                      className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? 'kux-nav-active'
                          : 'border-zinc-200 bg-zinc-50/50 hover:bg-zinc-100/70 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:bg-zinc-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                          style={{ backgroundColor: palette.swatchHex }}
                        >
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {palette.label}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {palette.description}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Wallpaper Gallery + Upload + Opacity/Blur Sliders */}
            <div className="kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Fondo de pantalla y desenfoque
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Elige un preset sutil o sube una imagen propia (compresión automática máx. 1280px).
                  </p>
                </div>

                <div>
                  <input
                    ref={wallpaperInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleWallpaperUpload}
                  />
                  <button
                    type="button"
                    disabled={wallpaperBusy}
                    onClick={() => wallpaperInputRef.current?.click()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg kux-btn-primary px-3 py-1.5 text-xs font-semibold"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {wallpaperBusy ? 'Optimizando...' : 'Subir fondo'}
                  </button>
                </div>
              </div>

              {/* Presets Grid */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {WALLPAPER_PRESET_LIST.map((preset) => {
                  const isSelected = wp.type === 'preset' && wp.value === preset.id;
                  const bg =
                    rawDb.settings.theme === 'dark'
                      ? preset.darkBackground
                      : preset.lightBackground;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectWallpaperPreset(preset.id)}
                      className={`group overflow-hidden rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'ring-2 ring-offset-1 dark:ring-offset-[#111113]'
                          : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                      }`}
                      style={
                        isSelected
                          ? {
                              borderColor: 'var(--kux-accent)',
                              boxShadow: '0 0 0 1px var(--kux-accent)',
                            }
                          : undefined
                      }
                    >
                      <div
                        className="h-14 w-full bg-zinc-100 dark:bg-zinc-900"
                        style={bg !== 'none' ? { backgroundImage: bg } : undefined}
                      />
                      <div className="flex items-center justify-between px-2.5 py-2">
                        <span className="truncate text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                          {preset.label}
                        </span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 kux-accent-text" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              {wp.type === 'custom' && wp.value && (
                <div className="mt-3 flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
                  <span className="inline-flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
                    <ImageIcon className="h-4 w-4 kux-accent-text" />
                    Imagen personalizada activa (comprimida)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectWallpaperPreset('none')}
                    className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                  >
                    Quitar imagen
                  </button>
                </div>
              )}

              {/* Opacity & Blur Sliders */}
              {(wp.type === 'custom' || wp.value !== 'none') && (
                <div className="mt-5 grid grid-cols-1 gap-4 border-t border-zinc-100 pt-4 sm:grid-cols-2 dark:border-zinc-800/80">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Opacidad del fondo
                      </span>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        {Math.round((wp.opacity ?? 0.3) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.08}
                      max={0.85}
                      step={0.02}
                      value={wp.opacity ?? 0.3}
                      onChange={(e) =>
                        updateWallpaperConfig({ opacity: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-500"
                      style={{ accentColor: 'var(--kux-accent)' }}
                    />
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Desenfoque (blur)
                      </span>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        {wp.blur ?? 4}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={wp.blur ?? 4}
                      onChange={(e) =>
                        updateWallpaperConfig({ blur: Number(e.target.value) })
                      }
                      className="w-full"
                      style={{ accentColor: 'var(--kux-accent)' }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Live Readability & Glassmorphism Preview */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Vista previa en vivo
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Verifica el contraste y la legibilidad de tarjetas y cifras financieras.
              </p>

              <div className="relative mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-[#F8FAFC] p-4 dark:border-zinc-800 dark:bg-[#09090B]">
                {/* Background Layer */}
                {(wp.type === 'custom' || wp.value !== 'none') && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      ...previewBgStyle,
                      opacity: wp.opacity ?? 0.3,
                      filter: `blur(${wp.blur ?? 4}px)`,
                      transform: 'scale(1.06)',
                    }}
                  />
                )}

                {/* Glassmorphism Card Preview */}
                <div className="relative space-y-3">
                  <div className="rounded-xl border border-zinc-200/80 bg-white/85 p-4 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#111113]/85">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <ProfileAvatar profile={appearanceProfile} size="sm" />
                        <div>
                          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {appearanceProfile.nombre}
                          </p>
                          <p className="text-[11px] text-zinc-500">Patrimonio neto</p>
                        </div>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                        $184,520.00
                      </span>
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <span className="rounded-lg kux-btn-primary px-3 py-1.5 text-[11px] font-semibold">
                        + Nuevo movimiento
                      </span>
                      <span className="rounded-lg kux-nav-active border px-2.5 py-1.5 text-[11px] font-semibold">
                        Menú activo
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {appearanceProfile.id !== activeProfile.id && (
                <button
                  type="button"
                  onClick={() => unlockProfile(appearanceProfile.id)}
                  className="mt-4 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Cambiar a {appearanceProfile.nombre} para ver este tema aplicado
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================
          TAB 3: SEGURIDAD, PIN Y BIOMETRÍA (WebAuthn)
      =================================================== */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* PIN & Lock Settings */}
          <div className="kux-card space-y-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  PIN de acceso de 4 dígitos
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Siempre disponible como método principal o respaldo automático.
                </p>
              </div>
              <select
                value={secProfile.id}
                onChange={(e) => setSecProfileId(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {visibleMemberProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleChangePin} className="space-y-3 border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Nuevo PIN (4 dígitos)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Confirmar PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="••••"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Actualizar PIN de {secProfile.nombre}
              </button>
            </form>

            {/* Lock on start toggle */}
            <div className="flex items-center justify-between gap-4 border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Pedir perfil y PIN al iniciar KUX
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Muestra la pantalla de selección de perfil cada vez que abras la aplicación.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={rawDb.settings.requireLockOnStart !== false}
                onClick={() =>
                  setRequireLockOnStart(!(rawDb.settings.requireLockOnStart !== false))
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  rawDb.settings.requireLockOnStart !== false
                    ? ''
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
                style={
                  rawDb.settings.requireLockOnStart !== false
                    ? { backgroundColor: 'var(--kux-accent)' }
                    : undefined
                }
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    rawDb.settings.requireLockOnStart !== false
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* WebAuthn Biometrics Card */}
          <div className="kux-card space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Huella Digital / Face ID (WebAuthn)
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Vincula el sensor biométrico del dispositivo al perfil de{' '}
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {secProfile.nombre}
                  </span>
                  .
                </p>
              </div>
              <Fingerprint className="h-6 w-6 shrink-0 kux-accent-text" />
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Estado en este perfil</span>
                <span
                  className={`font-semibold ${
                    secProfile.biometricEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {secProfile.biometricEnabled ? 'Vinculada' : 'No vinculada'}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Sensor del navegador</span>
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  {bioEnv === null
                    ? 'Comprobando...'
                    : bioEnv.canUseWebAuthn
                      ? 'Disponible (HTTPS)'
                      : bioEnv.isIframe
                        ? 'En espera de HTTPS (preview embebido)'
                        : 'No disponible (usando PIN)'}
                </span>
              </div>
            </div>

            {bioEnv?.notice && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 p-3 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="leading-relaxed">{bioEnv.notice}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={bioBusy}
                onClick={handleEnrollBiometric}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <Fingerprint className="h-4 w-4" />
                {bioBusy
                  ? 'Esperando sensor...'
                  : secProfile.biometricEnabled
                    ? 'Volver a vincular Huella / Face ID'
                    : 'Vincular Huella / Face ID'}
              </button>

              {secProfile.biometricEnabled && (
                <button
                  type="button"
                  onClick={handleDisableBiometric}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-zinc-800 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  Desvincular
                </button>
              )}
            </div>
          </div>

          {/* Configuración de Alertas (Single Switch: Web Notification API + Test Button) */}
          <div className="lg:col-span-2 kux-card rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 kux-accent-text">
                  <Bell className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Configuración de Alertas
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Activa las notificaciones del navegador (Web Notification API) para recibir recordatorios de tarjetas, automatizaciones y avisos de tu círculo.
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                    Estado del permiso:{' '}
                    <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                      {webNotifStatus.permission === 'granted'
                        ? 'Concedido'
                        : webNotifStatus.permission === 'denied'
                          ? 'Bloqueado'
                          : webNotifStatus.permission === 'default'
                            ? 'Sin solicitar'
                            : 'No compatible'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleTestWebNotification}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Probar alerta
                </button>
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
            </div>
          </div>

          {/* Discrete Cloud / Local Sync Status Card */}
          <div className="lg:col-span-2 kux-card rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300">
                  {supabaseConfigured ? (
                    <Cloud className="h-4 w-4 kux-accent-text" />
                  ) : (
                    <CloudOff className="h-4 w-4 text-zinc-400" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Almacenamiento y Sincronización
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {!supabaseConfigured
                      ? 'Modo Local (conecta Supabase para sincronizar en la nube)'
                      : cloudSessionUserId
                        ? cloudSyncState === 'syncing'
                          ? 'Sincronizando bóveda financiera con Supabase...'
                          : cloudSyncState === 'error'
                            ? 'Conectado a Supabase · Reintentando sincronización automática con respaldo local.'
                            : 'Conectado a Supabase · Bóveda financiera, vínculos y avisos sincronizados en la nube.'
                        : 'Supabase configurado · Inicia sesión para sincronizar tu bóveda en la nube.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {supabaseConfigured && cloudSessionUserId && (
                  <button
                    type="button"
                    onClick={() => void refreshCloudData()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${cloudSyncState === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    Sincronizar ahora
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signOutCloudSession()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Cerrar sesión
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================
          CREATE / EDIT MEMBER MODAL
      =================================================== */}
      {editingMemberModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-[#121215]">
            {/* Fixed Header */}
            <div className="shrink-0 flex items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {editingMemberModal.profile ? 'Editar integrante' : 'Nuevo integrante familiar'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMemberModal({ open: false })}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="flex flex-1 flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {/* Avatar preview + upload */}
              <div className="flex items-center gap-3.5">
                <ProfileAvatar
                  profile={{
                    id: 'preview',
                    nombre: mNombre || 'Nuevo',
                    grupo: mGrupo,
                    rol: mRol,
                    pin: mPin,
                    temaColor: mTema,
                    modoOscuro: rawDb.settings.theme,
                    fondoPantalla: { type: 'preset', value: 'none', opacity: 0.25, blur: 4 },
                    colorTag: ACCENT_THEMES[mTema].swatchHex,
                    fotoPerfil: mFoto,
                    createdAt: '',
                  }}
                  size="lg"
                />
                <div>
                  <input
                    ref={modalAvatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleModalAvatarUpload}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={mCompressing}
                      onClick={() => modalAvatarInputRef.current?.click()}
                      className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      {mCompressing ? 'Procesando...' : 'Foto de perfil'}
                    </button>
                    {mFoto && (
                      <button
                        type="button"
                        onClick={() => setMFoto(undefined)}
                        className="text-xs text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nombre
                </label>
                <input
                  type="text"
                  required
                  value={mNombre}
                  onChange={(e) => setMNombre(e.target.value)}
                  placeholder="Ej. Sofía (Novia), Mamá, Carlos..."
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                {editingMemberModal.profile?.id !== activeProfile.id ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Etiqueta / Relación
                    </label>
                    <select
                      value={mGrupo}
                      onChange={(e) => setMGrupo(e.target.value as ProfileGroup)}
                      className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      <option value="Pareja">Pareja</option>
                      <option value="Familia">Familia</option>
                      <option value="Amigo">Amigo</option>
                      <option value="Roomie">Roomie</option>
                      <option value="Otro">Otro</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Tipo de cuenta
                    </label>
                    <div className="w-full rounded-lg border border-zinc-200 bg-zinc-100/70 px-3 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
                      Cuenta personal
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Rol
                  </label>
                  <select
                    value={mRol}
                    onChange={(e) => setMRol(e.target.value as ProfileRole)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <option value="Admin">Admin</option>
                    <option value="Miembro">Miembro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    PIN de acceso (4 dígitos)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={mPin}
                    onChange={(e) => setMPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Color de tema
                  </label>
                  <select
                    value={mTema}
                    onChange={(e) => setMTema(e.target.value as AccentThemeId)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {ACCENT_THEME_LIST.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setEditingMemberModal({ open: false })}
                  className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {editingMemberModal.profile ? 'Guardar cambios' : 'Crear integrante'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Transfer / Charge Notice Modal */}
      {noticeModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-[#121215]">
            <div className="shrink-0 flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                  Enviar aviso a {noticeModalTarget.nombre}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Llegará a su Centro de Notificaciones para aceptarlo y registrarlo en su cuenta.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNoticeModalTarget(null)}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSendNoticeSubmit}
              className="flex flex-1 flex-col min-h-0 overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Tipo de actualización
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNoticeKind('transfer_sent')}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        noticeKind === 'transfer_sent'
                          ? 'kux-nav-active'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      Te transferí dinero
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoticeKind('charge_request')}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        noticeKind === 'charge_request'
                          ? 'kux-nav-active'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      Te corresponde pagar
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Monto ($ MXN) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={noticeAmount}
                      onChange={(e) => setNoticeAmount(e.target.value)}
                      placeholder="500.00"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Fecha
                    </label>
                    <input
                      type="date"
                      value={noticeDate}
                      onChange={(e) => setNoticeDate(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Concepto / mensaje
                  </label>
                  <input
                    type="text"
                    value={noticeConcept}
                    onChange={(e) => setNoticeConcept(e.target.value)}
                    placeholder={
                      noticeKind === 'transfer_sent'
                        ? 'Ej. Te transferí $500 de los boletos'
                        : 'Ej. Te corresponde $350 de la cena'
                    }
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="shrink-0 flex justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setNoticeModalTarget(null)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg kux-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar aviso
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Profile Confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Eliminar perfil "${deleteTarget?.nombre ?? ''}"`}
        description="Las cuentas y movimientos asignados a este integrante se conservarán y se reasignarán al titular principal para evitar pérdida de datos."
        confirmLabel="Eliminar integrante"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteProfile(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
