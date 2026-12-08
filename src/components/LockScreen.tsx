import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Delete,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { FamilyProfile } from '../types/finance';
import { DeviceProfileEntry } from '../services/deviceProfiles';
import {
  BiometricEnvironment,
  checkBiometricEnvironment,
  registerBiometricForProfile,
} from '../services/biometrics';
import { ProfileAvatar } from './ProfileAvatar';

type AuthScreenMode = 'login' | 'signup_manual' | 'signup_google_pick' | 'signup_google_complete';

const DEMO_GOOGLE_ACCOUNTS = [
  { name: 'Alejandro Ramírez', email: 'alejandro.ramirez@gmail.com' },
  { name: 'Andrés Salazar', email: 'andres.salazar@gmail.com' },
];

export const LockScreen: React.FC = () => {
  const {
    rawDb,
    activeProfile,
    deviceProfiles,
    unlockProfile,
    unlockDeviceProfileWithPin,
    unlockDeviceProfileWithBiometrics,
    registerAccount,
    updateProfile,
    notify,
    supabaseConfigured,
    cloudSessionUserId,
    pendingGoogleAuthUser,
    signInWithEmailPassword,
    signInWithGoogleOAuth,
    completeGoogleProfileSetup,
    signOutCloudSession,
  } = useFinance();

  const [mode, setMode] = useState<AuthScreenMode>(() => {
    if (pendingGoogleAuthUser) return 'signup_google_complete';
    return 'login';
  });
  const [selectedId, setSelectedId] = useState<string>(
    deviceProfiles[0]?.id ?? activeProfile?.id ?? rawDb.profiles[0]?.id ?? ''
  );
  const [pinInput, setPinInput] = useState('');
  const [pinUnlockBusy, setPinUnlockBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [bioEnv, setBioEnv] = useState<BiometricEnvironment | null>(null);
  const [showOtherEmailForm, setShowOtherEmailForm] = useState(false);

  // Supabase Email + PIN Login state (when using another email or no saved device profiles)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [googleAuthBusy, setGoogleAuthBusy] = useState(false);

  // Direct Name + PIN Login state (when entering credentials manually in Iniciar sesión)
  const [quickLoginName, setQuickLoginName] = useState('');
  const [quickLoginPin, setQuickLoginPin] = useState('');

  // Manual Signup state
  const [fullName, setFullName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [email, setEmail] = useState('');
  const [signupPin, setSignupPin] = useState('');
  const [enrollBiometricsOnSignup, setEnrollBiometricsOnSignup] = useState(false);
  const [signupBusy, setSignupBusy] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);

  // Google Signup state (OAuth return in Supabase mode, or simulated 2-step in Local mode)
  const [googleName, setGoogleName] = useState(
    pendingGoogleAuthUser?.fullName || DEMO_GOOGLE_ACCOUNTS[0].name
  );
  const [googleEmail, setGoogleEmail] = useState(
    pendingGoogleAuthUser?.email || DEMO_GOOGLE_ACCOUNTS[0].email
  );
  const [googleBirthDate, setGoogleBirthDate] = useState('');
  const [googlePin, setGooglePin] = useState('');

  useEffect(() => {
    if (pendingGoogleAuthUser) {
      setGoogleName(pendingGoogleAuthUser.fullName);
      setGoogleEmail(pendingGoogleAuthUser.email);
      setMode('signup_google_complete');
      setSignupError(null);
    }
  }, [pendingGoogleAuthUser]);

  useEffect(() => {
    let mounted = true;
    checkBiometricEnvironment().then((env) => {
      if (mounted) setBioEnv(env);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const hasCloudSessionUnlock = Boolean(supabaseConfigured && cloudSessionUserId);

  const loginProfiles: DeviceProfileEntry[] = useMemo(() => {
    if (hasCloudSessionUnlock && cloudSessionUserId) {
      const ownSaved = deviceProfiles.filter((p) => p.id === cloudSessionUserId);
      if (ownSaved.length > 0) return ownSaved;
      const ownRaw = rawDb.profiles.filter((p) => p.id === cloudSessionUserId);
      if (ownRaw.length > 0) {
        return ownRaw.map((p) => ({
          id: p.id,
          nombre: p.nombre,
          email: p.email,
          linkCode: p.linkCode,
          pin: p.pin,
          authProvider: p.authProvider,
          fotoPerfil: p.fotoPerfil,
          temaColor: p.temaColor,
          colorTag: p.colorTag,
          biometricEnabled: p.biometricEnabled,
          biometricCredentialId: p.biometricCredentialId,
          lastUsedAt: p.createdAt,
        }));
      }
    }
    if (deviceProfiles.length > 0) {
      return deviceProfiles;
    }
    if (!supabaseConfigured && rawDb.profiles.length > 0) {
      return rawDb.profiles
        .filter((p) => p.rol !== 'Miembro')
        .map((p) => ({
          id: p.id,
          nombre: p.nombre,
          email: p.email,
          linkCode: p.linkCode,
          pin: p.pin,
          authProvider: p.authProvider,
          fotoPerfil: p.fotoPerfil,
          temaColor: p.temaColor,
          colorTag: p.colorTag,
          biometricEnabled: p.biometricEnabled,
          biometricCredentialId: p.biometricCredentialId,
          lastUsedAt: p.createdAt,
        }));
    }
    return [];
  }, [hasCloudSessionUnlock, cloudSessionUserId, deviceProfiles, supabaseConfigured, rawDb.profiles]);

  const selectedProfile: DeviceProfileEntry | undefined = useMemo(
    () => loginProfiles.find((p) => p.id === selectedId) ?? loginProfiles[0],
    [loginProfiles, selectedId]
  );

  // Keyboard support for 4-digit PIN in login mode whenever saved device profiles exist
  useEffect(() => {
    if (mode !== 'login' || loginProfiles.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!selectedProfile || pinUnlockBusy || biometricLoading) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinInput((prev) => prev.slice(0, -1));
        setErrorMsg(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProfile, pinInput, mode, loginProfiles.length, pinUnlockBusy, biometricLoading]);

  const handleSelectProfile = (id: string) => {
    setSelectedId(id);
    setPinInput('');
    setErrorMsg(null);
  };

  const handleDigit = (digit: string) => {
    if (!selectedProfile || pinUnlockBusy || biometricLoading) return;
    if (pinInput.length >= 4) return;
    const next = `${pinInput}${digit}`;
    setPinInput(next);
    setErrorMsg(null);

    if (next.length === 4) {
      setPinUnlockBusy(true);
      void (async () => {
        const res = await unlockDeviceProfileWithPin(selectedProfile.id, next);
        setPinUnlockBusy(false);
        if (!res.ok) {
          setErrorMsg(res.message || 'PIN incorrecto. Intenta de nuevo.');
          setPinInput('');
        }
      })();
    }
  };

  const handleBiometricUnlock = async (targetProfile?: DeviceProfileEntry) => {
    const target = targetProfile ?? selectedProfile;
    if (!target || pinUnlockBusy || biometricLoading) return;
    setSelectedId(target.id);
    setBiometricLoading(true);
    setErrorMsg(null);
    const result = await unlockDeviceProfileWithBiometrics(target.id);
    setBiometricLoading(false);
    if (!result.ok) {
      setErrorMsg(result.message || 'No se pudo verificar la biometría.');
    }
  };

  const finalizeBiometricEnrollmentIfRequested = async (created: FamilyProfile) => {
    if (!enrollBiometricsOnSignup) return;
    const res = await registerBiometricForProfile(created);
    if (res.ok && res.credentialId) {
      updateProfile({
        ...created,
        biometricCredentialId: res.credentialId,
        biometricEnabled: true,
      });
      notify('Huella / Face ID vinculada correctamente a tu cuenta.', 'success');
    } else {
      notify(res.message, 'info');
    }
  };

  const handleStartGoogleAuth = async () => {
    setSignupError(null);
    setErrorMsg(null);
    if (supabaseConfigured) {
      setGoogleAuthBusy(true);
      const res = await signInWithGoogleOAuth();
      setGoogleAuthBusy(false);
      if (!res.ok) {
        const msg = res.message || 'No se pudo iniciar autenticación con Google.';
        setErrorMsg(msg);
        setSignupError(msg);
      }
      return;
    }
    setMode('signup_google_pick');
  };

  const handleCloudEmailLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!loginEmail.trim() || !loginEmail.includes('@')) {
      setErrorMsg('Ingresa un correo electrónico válido.');
      return;
    }
    if (!/^\d{4}$/.test(loginPin)) {
      setErrorMsg('Ingresa tu PIN de 4 dígitos.');
      return;
    }
    setLoginBusy(true);
    const res = await signInWithEmailPassword(loginEmail.trim(), loginPin);
    setLoginBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message || 'No se pudo iniciar sesión.');
      setLoginPin('');
    }
  };

  const handleQuickNamePinLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const query = quickLoginName.trim().toLowerCase();
    if (!query) {
      setErrorMsg('Ingresa tu nombre o correo para iniciar sesión.');
      return;
    }
    if (!/^\d{4}$/.test(quickLoginPin)) {
      setErrorMsg('Ingresa tu PIN de 4 dígitos.');
      return;
    }
    const matched = rawDb.profiles.find(
      (p) =>
        p.nombre.trim().toLowerCase() === query ||
        p.nombre.trim().toLowerCase().split(' ')[0] === query ||
        (p.email && p.email.trim().toLowerCase() === query)
    );
    if (!matched) {
      setErrorMsg(
        'No encontramos una cuenta con ese nombre en este dispositivo. Crea tu cuenta o continúa con Google.'
      );
      return;
    }
    if (matched.pin !== quickLoginPin) {
      setErrorMsg('PIN incorrecto. Intenta de nuevo.');
      setQuickLoginPin('');
      return;
    }
    unlockProfile(matched.id);
    notify(`Bienvenido de vuelta, ${matched.nombre}.`, 'success');
  };

  const handleManualSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);
    if (!fullName.trim()) {
      setSignupError('Ingresa tu nombre completo.');
      return;
    }
    if (!birthDate) {
      setSignupError('Selecciona tu fecha de nacimiento.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setSignupError('Ingresa un correo electrónico válido.');
      return;
    }
    if (!/^\d{4}$/.test(signupPin)) {
      setSignupError('Crea un PIN obligatorio de 4 dígitos numéricos.');
      return;
    }

    setSignupBusy(true);
    const res = await registerAccount({
      nombre: fullName.trim(),
      fechaNacimiento: birthDate,
      email: email.trim(),
      pin: signupPin,
      authProvider: 'manual',
    });

    if (!res.ok) {
      setSignupError(res.message || 'No se pudo crear la cuenta.');
      setSignupBusy(false);
      return;
    }

    if (res.needsEmailConfirmation) {
      setSignupBusy(false);
      setLoginEmail(email.trim());
      setMode('login');
      setErrorMsg(
        res.message ||
          'Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.'
      );
      return;
    }

    if (res.profile) {
      await finalizeBiometricEnrollmentIfRequested(res.profile);
    }
    setSignupBusy(false);
  };

  const handleGoogleContinueToStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);
    if (!googleName.trim() || !googleEmail.trim() || !googleEmail.includes('@')) {
      setSignupError('Selecciona o ingresa un nombre y correo de Google válidos.');
      return;
    }
    // Check if an existing local profile already uses this Google email -> quick select in login
    const existingByEmail = rawDb.profiles.find(
      (p) => p.email?.toLowerCase() === googleEmail.trim().toLowerCase()
    );
    if (existingByEmail) {
      setSelectedId(existingByEmail.id);
      setPinInput('');
      setMode('login');
      notify(
        `Cuenta ${existingByEmail.nombre} encontrada. Ingresa tu PIN o usa huella para entrar.`,
        'info'
      );
      return;
    }
    setMode('signup_google_complete');
  };

  const handleGoogleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);
    if (!googleBirthDate) {
      setSignupError('Completa tu fecha de nacimiento.');
      return;
    }
    if (!/^\d{4}$/.test(googlePin)) {
      setSignupError('Crea tu PIN obligatorio de 4 dígitos para desbloqueo rápido.');
      return;
    }

    setSignupBusy(true);
    if (supabaseConfigured && pendingGoogleAuthUser) {
      const res = await completeGoogleProfileSetup({
        fullName: googleName.trim(),
        email: googleEmail.trim(),
        birthDate: googleBirthDate,
        pin: googlePin,
      });
      if (!res.ok) {
        setSignupError(res.message || 'No se pudo completar tu perfil en Supabase.');
        setSignupBusy(false);
        return;
      }
      if (res.profile) {
        await finalizeBiometricEnrollmentIfRequested(res.profile);
      }
      setSignupBusy(false);
      return;
    }

    const res = await registerAccount({
      nombre: googleName.trim(),
      fechaNacimiento: googleBirthDate,
      email: googleEmail.trim(),
      pin: googlePin,
      authProvider: 'google',
    });
    if (res.ok && res.profile) {
      await finalizeBiometricEnrollmentIfRequested(res.profile);
    } else if (!res.ok) {
      setSignupError(res.message || 'No se pudo finalizar el registro.');
    }
    setSignupBusy(false);
  };

  const isSignupTab = mode !== 'login';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-[#F8FAFC] dark:bg-[#09090B] p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Acceso y registro KUX"
    >
      {/* Subtle Accent Ambient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-35 dark:opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 18% 18%, var(--kux-accent-soft), transparent 46%), radial-gradient(circle at 82% 82%, var(--kux-accent-soft), transparent 48%)',
        }}
      />

      <div className="relative my-auto w-full max-w-2xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-5 sm:p-7 shadow-xl">
        {/* Brand Header & Mode Switcher */}
        <div className="flex flex-col gap-4 border-b border-zinc-200/80 dark:border-zinc-800/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl kux-btn-primary text-sm font-bold tracking-tight">
              K
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-none">
                KUX
              </h1>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Finanzas personales, en pareja y con tu círculo
              </p>
            </div>
          </div>

          {/* Segmented Mode Switch: Iniciar Sesión | Crear Cuenta */}
          <div className="inline-flex rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/80 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setSignupError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                !isSignupTab
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup_manual');
                setSignupError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                isSignupTab
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Crear cuenta
            </button>
          </div>
        </div>

        {/* ============================================================
            MODE 1A: CUENTAS EN ESTE DISPOSITIVO (SIEMPRE ARRIBA SI HAY PERFILES GUARDADOS)
        ============================================================ */}
        {mode === 'login' && loginProfiles.length > 0 && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
              {/* Left: Saved Device Accounts List */}
              <div className="md:col-span-5 flex flex-col justify-between gap-4">
                <div>
                  <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Cuentas en este dispositivo
                  </p>
                  <div className="space-y-2 max-h-[290px] overflow-y-auto pr-0.5">
                    {loginProfiles.map((prof) => {
                      const isSelected = prof.id === selectedProfile?.id;
                      return (
                        <div
                          key={prof.id}
                          className={`rounded-xl border p-2.5 transition-all ${
                            isSelected
                              ? 'kux-nav-active shadow-xs'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectProfile(prof.id)}
                            className="flex w-full items-center gap-3 text-left"
                          >
                            <ProfileAvatar profile={prof} size="md" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {prof.nombre}
                              </p>
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {prof.email || 'Cuenta personal'}
                              </p>
                              {prof.linkCode && (
                                <p className="mt-0.5 font-mono text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                                  {prof.linkCode}
                                </p>
                              )}
                            </div>
                            {isSelected && (
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full kux-btn-primary">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </button>

                          <div className="mt-2.5 flex items-center gap-1.5 border-t border-zinc-200/70 dark:border-zinc-800/70 pt-2">
                            <button
                              type="button"
                              disabled={biometricLoading || pinUnlockBusy}
                              onClick={() => void handleBiometricUnlock(prof)}
                              className="flex flex-1 min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 transition-colors disabled:opacity-60"
                            >
                              <Fingerprint className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">Usar Huella / Face ID</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-zinc-200/80 dark:border-zinc-800/80 pt-3">
                  {hasCloudSessionUnlock ? (
                    <button
                      type="button"
                      onClick={() => void signOutCloudSession()}
                      className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Cerrar sesión / Cambiar cuenta
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={googleAuthBusy}
                        onClick={() => void handleStartGoogleAuth()}
                        className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-60"
                      >
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-900">
                          G
                        </span>
                        {googleAuthBusy ? 'Conectando...' : 'Continuar con Google'}
                      </button>
                      {supabaseConfigured && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowOtherEmailForm((prev) => !prev);
                            setErrorMsg(null);
                          }}
                          className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {showOtherEmailForm ? 'Ocultar otro correo' : 'Usar otro correo y PIN'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSignupError(null);
                          setErrorMsg(null);
                          setMode('signup_manual');
                        }}
                        className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Crear cuenta nueva
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: PIN Keypad & Biometric Quick Unlock */}
              <div className="md:col-span-7 md:border-l md:border-zinc-200/80 md:dark:border-zinc-800/80 md:pl-6">
                {selectedProfile && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ProfileAvatar profile={selectedProfile} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            Hola, {selectedProfile.nombre.split(' ')[0]}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {pinUnlockBusy
                              ? 'Verificando PIN y sincronizando sesión...'
                              : 'PIN rápido de 4 dígitos o Huella / Face ID'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* PIN Indicator Dots */}
                    <div className="flex items-center justify-center gap-3.5 py-2">
                      {[0, 1, 2, 3].map((idx) => {
                        const filled = idx < pinInput.length;
                        return (
                          <div
                            key={idx}
                            className={`h-3.5 w-3.5 rounded-full border transition-all ${
                              filled
                                ? 'scale-110 border-transparent'
                                : 'border-zinc-300 dark:border-zinc-700 bg-transparent'
                            }`}
                            style={filled ? { backgroundColor: 'var(--kux-accent)' } : undefined}
                          />
                        );
                      })}
                    </div>

                    {errorMsg && (
                      <p className="mt-2 text-center text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errorMsg}
                      </p>
                    )}

                    {/* Numeric Keypad */}
                    <div className="mx-auto mt-4 grid max-w-[260px] grid-cols-3 gap-2">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                        <button
                          key={digit}
                          type="button"
                          disabled={pinUnlockBusy || biometricLoading}
                          onClick={() => handleDigit(digit)}
                          className="flex h-12 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 font-mono text-base font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all disabled:opacity-50"
                        >
                          {digit}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={pinUnlockBusy || biometricLoading}
                        onClick={() => {
                          setPinInput('');
                          setErrorMsg(null);
                        }}
                        className="flex h-12 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 text-xs font-medium text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                      >
                        Limpiar
                      </button>
                      <button
                        type="button"
                        disabled={pinUnlockBusy || biometricLoading}
                        onClick={() => handleDigit('0')}
                        className="flex h-12 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 font-mono text-base font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all disabled:opacity-50"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        disabled={pinUnlockBusy || biometricLoading}
                        aria-label="Borrar último dígito"
                        onClick={() => {
                          setPinInput((prev) => prev.slice(0, -1));
                          setErrorMsg(null);
                        }}
                        className="flex h-12 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                      >
                        <Delete className="h-4 w-4" />
                      </button>
                    </div>

                    {/* WebAuthn Biometric Button */}
                    <div className="mx-auto mt-4 max-w-[260px]">
                      <button
                        type="button"
                        disabled={biometricLoading || pinUnlockBusy}
                        onClick={() => void handleBiometricUnlock(selectedProfile)}
                        className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-60"
                      >
                        <Fingerprint className="h-4 w-4 kux-accent-text shrink-0" />
                        <span>
                          {biometricLoading
                            ? 'Verificando sensor...'
                            : selectedProfile.biometricEnabled
                              ? 'Desbloquear con Huella / Face ID'
                              : 'Usar Huella / Face ID'}
                        </span>
                      </button>
                      {bioEnv && !bioEnv.canUseWebAuthn && (
                        <p className="mt-1.5 text-center text-[10px] leading-snug text-zinc-500 dark:text-zinc-400">
                          Biometría activa en HTTPS fuera de vista embebida; el PIN funciona siempre.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Secondary Email + PIN Form for Switching to Another Cloud Account */}
            {supabaseConfigured && !hasCloudSessionUnlock && showOtherEmailForm && (
              <form
                onSubmit={handleCloudEmailLoginSubmit}
                className="space-y-4 border-t border-zinc-200/80 dark:border-zinc-800/80 pt-4"
              >
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Iniciar sesión con otro correo y PIN
                </p>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      <Mail className="h-3.5 w-3.5 text-zinc-400" />
                      Correo electrónico *
                    </label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nombre@correo.com"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                      PIN de 4 dígitos *
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={loginPin}
                      onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={loginBusy}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl kux-btn-primary px-5 py-2 text-xs font-semibold shadow-sm disabled:opacity-60"
                  >
                    <Lock className="h-4 w-4" />
                    {loginBusy ? 'Iniciando sesión...' : 'Entrar con este correo'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ============================================================
            MODE 1B: INICIAR SESIÓN SIN CUENTAS GUARDADAS EN ESTE DISPOSITIVO
        ============================================================ */}
        {mode === 'login' && loginProfiles.length === 0 && supabaseConfigured && !cloudSessionUserId && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Acceso rápido con Google
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Inicia sesión con tu cuenta de Google y sincroniza tu bóveda en la nube.
                </p>
              </div>
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={() => void handleStartGoogleAuth()}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors disabled:opacity-60"
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-900">
                  G
                </span>
                {googleAuthBusy ? 'Conectando...' : 'Continuar con Google'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
              <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                o inicia sesión con tu correo y PIN
              </span>
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
            </div>

            <form onSubmit={handleCloudEmailLoginSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Mail className="h-3.5 w-3.5 text-zinc-400" />
                    Correo electrónico *
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="nombre@correo.com"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                    PIN de 4 dígitos *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={loginPin}
                    onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setSignupError(null);
                    setMode('signup_manual');
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Crear cuenta
                </button>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl kux-btn-primary px-5 py-2.5 text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  <Lock className="h-4 w-4" />
                  {loginBusy ? 'Iniciando sesión...' : 'Entrar a KUX'}
                </button>
              </div>
            </form>
          </div>
        )}

        {mode === 'login' && loginProfiles.length === 0 && (!supabaseConfigured || hasCloudSessionUnlock) && (
          <div className="mt-5 space-y-5">
            <form onSubmit={handleQuickNamePinLogin} className="space-y-4">
              <div>
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Inicia sesión con tu nombre y PIN
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Ingresa el nombre de tu cuenta y tu PIN de 4 dígitos, o continúa con Google o crea una cuenta nueva.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <User className="h-3.5 w-3.5 text-zinc-400" />
                    Nombre o correo *
                  </label>
                  <input
                    type="text"
                    required
                    value={quickLoginName}
                    onChange={(e) => {
                      setQuickLoginName(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="Ej. Alejandro Ramírez"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                    PIN de 4 dígitos *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={quickLoginPin}
                    onChange={(e) => {
                      setQuickLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                      setErrorMsg(null);
                    }}
                    placeholder="••••"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl kux-btn-primary px-5 py-2.5 text-xs font-semibold shadow-sm"
                >
                  <Lock className="h-4 w-4" />
                  Iniciar sesión
                </button>
              </div>
            </form>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
              <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                o también puedes
              </span>
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={() => void handleStartGoogleAuth()}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-900">
                  G
                </span>
                {googleAuthBusy ? 'Conectando...' : 'Continuar con Google'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSignupError(null);
                  setErrorMsg(null);
                  if (quickLoginName.trim() && !fullName) {
                    setFullName(quickLoginName.trim());
                  }
                  if (quickLoginPin && !signupPin) {
                    setSignupPin(quickLoginPin);
                  }
                  setMode('signup_manual');
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Crear cuenta
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            MODE 2: CREAR CUENTA (REGISTRO MANUAL + BOTÓN GOOGLE)
        ============================================================ */}
        {mode === 'signup_manual' && (
          <div className="mt-5 space-y-5">
            {/* Google Quick Auth Option */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Registro rápido con Google
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Toma tu nombre y correo automáticamente y solo completas fecha de nacimiento, PIN y biométricos.
                </p>
              </div>
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={() => void handleStartGoogleAuth()}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors disabled:opacity-60"
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-900">
                  G
                </span>
                {googleAuthBusy ? 'Conectando...' : 'Continuar con Google'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
              <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                o registro manual completo
              </span>
              <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
            </div>

            <form onSubmit={handleManualSignupSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <User className="h-3.5 w-3.5 text-zinc-400" />
                    Nombre completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Alejandro Ramírez"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                    Fecha de nacimiento *
                  </label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Mail className="h-3.5 w-3.5 text-zinc-400" />
                    Correo electrónico *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@correo.com"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                    PIN de 4 dígitos (obligatorio) *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={signupPin}
                    onChange={(e) => setSignupPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
                  />
                </div>
              </div>

              {/* Biometrics Enrollment Button */}
              <button
                type="button"
                onClick={() => setEnrollBiometricsOnSignup((prev) => !prev)}
                className={`flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  enrollBiometricsOnSignup
                    ? 'kux-nav-active'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Fingerprint className="h-4 w-4 kux-accent-text shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Vincular acceso biométrico (Huella / Face ID)
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {enrollBiometricsOnSignup
                        ? 'Activado · Se vinculará tu huella o Face ID al crear la cuenta.'
                        : 'Opcional · Actívalo para desbloquear más rápido además de tu PIN.'}
                    </p>
                  </div>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    enrollBiometricsOnSignup
                      ? 'kux-btn-primary border-transparent'
                      : 'border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  {enrollBiometricsOnSignup && <Check className="h-3 w-3" />}
                </span>
              </button>

              {signupError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {signupError}
                </p>
              )}

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5 kux-accent-text shrink-0" />
                  Se generará tu Código de Vínculo único automáticamente (ej. KUX-8492-AR).
                </p>
                <button
                  type="submit"
                  disabled={signupBusy}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl kux-btn-primary px-5 py-2.5 text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  <UserPlus className="h-4 w-4" />
                  {signupBusy ? 'Creando cuenta...' : 'Crear mi cuenta en KUX'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ============================================================
            MODE 3A: CONTINUAR CON GOOGLE — SELECCIÓN DE CUENTA (SIMULADO)
        ============================================================ */}
        {mode === 'signup_google_pick' && (
          <form onSubmit={handleGoogleContinueToStep2} className="mt-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSignupError(null);
                  setMode('login');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver
              </button>
              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                Paso 1 de 2 · Google Auth (listo para Supabase)
              </span>
            </div>

            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Continuar con Google
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Elige o personaliza tu cuenta de Google. Tomaremos tu nombre y correo automáticamente.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_GOOGLE_ACCOUNTS.map((acc) => {
                const selected = googleEmail === acc.email;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setGoogleName(acc.name);
                      setGoogleEmail(acc.email);
                    }}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? 'kux-nav-active'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
                      {acc.name[0]}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {acc.name}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {acc.email}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-zinc-200/80 dark:border-zinc-800/80 pt-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nombre de Google
                </label>
                <input
                  type="text"
                  required
                  value={googleName}
                  onChange={(e) => setGoogleName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Correo de Google
                </label>
                <input
                  type="email"
                  required
                  value={googleEmail}
                  onChange={(e) => setGoogleEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {signupError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{signupError}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl kux-btn-primary px-5 py-2 text-xs font-semibold"
              >
                Continuar al paso 2
              </button>
            </div>
          </form>
        )}

        {/* ============================================================
            MODE 3B: CONTINUAR CON GOOGLE — PASO 2 OBLIGATORIO (NACIMIENTO Y PIN)
        ============================================================ */}
        {mode === 'signup_google_complete' && (
          <form onSubmit={handleGoogleCompleteSubmit} className="mt-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              {pendingGoogleAuthUser ? (
                <button
                  type="button"
                  onClick={() => void signOutCloudSession()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Usar otra cuenta
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSignupError(null);
                    setMode('signup_google_pick');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Cambiar cuenta Google
                </button>
              )}
              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                Paso 2 de 2 · Completa tu perfil
              </span>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-3.5 flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full kux-btn-primary text-xs font-bold">
                {googleName.trim()[0]?.toUpperCase() || 'G'}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {googleName}
                </p>
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  {googleEmail} · Verificado con Google
                </p>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Para terminar tu registro y activar el desbloqueo rápido (y respaldo de huella), completa estos datos:
            </p>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Fecha de nacimiento *
                </label>
                <input
                  type="date"
                  required
                  value={googleBirthDate}
                  onChange={(e) => setGoogleBirthDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Crear PIN (4 dígitos) *
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={googlePin}
                  onChange={(e) => setGooglePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 font-mono text-sm tracking-widest text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEnrollBiometricsOnSignup((prev) => !prev)}
              className={`flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                enrollBiometricsOnSignup
                  ? 'kux-nav-active'
                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Fingerprint className="h-4 w-4 kux-accent-text shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Vincular acceso biométrico (Huella / Face ID)
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {enrollBiometricsOnSignup
                      ? 'Activado · Se vinculará al finalizar tu registro.'
                      : 'Opcional · Actívalo para desbloquear con huella o rostro.'}
                  </p>
                </div>
              </div>
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  enrollBiometricsOnSignup
                    ? 'kux-btn-primary border-transparent'
                    : 'border-zinc-300 dark:border-zinc-700'
                }`}
              >
                {enrollBiometricsOnSignup && <Check className="h-3 w-3" />}
              </span>
            </button>

            {signupError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{signupError}</p>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={signupBusy}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl kux-btn-primary px-5 py-2.5 text-xs font-semibold shadow-sm disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                {signupBusy ? 'Finalizando...' : 'Finalizar y entrar a KUX'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
