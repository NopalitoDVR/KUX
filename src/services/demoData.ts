import {
  Account,
  AutomationOccurrence,
  AutomationRule,
  BankPromotion,
  CircleLink,
  FamilyProfile,
  FinanceDatabase,
  InstallmentPlan,
  PhysicalAsset,
  SplitBill,
  Transaction,
  TransferNotice,
} from '../types/finance';
import { createInstallmentPlan } from '../engine/installments';
import {
  addDaysISO,
  generateDefaultMexicoHolidays,
  getMexicoCityTodayISO,
  parseISOParts,
} from '../engine/businessDays';
import { DEFAULT_CATEGORIES, DEFAULT_EXCHANGE_RATES, round2 } from '../utils/format';

export const DEFAULT_PROFILE_IDS = {
  diego: 'prof_diego',
  novia: 'prof_novia',
  ariday: 'prof_novia',
  familiar: 'prof_familiar',
  amigo: 'prof_familiar',
} as const;

export function createDefaultFamilyProfiles(
  theme: 'dark' | 'light' = 'dark'
): FamilyProfile[] {
  const createdAt = new Date().toISOString();
  return [
    {
      id: DEFAULT_PROFILE_IDS.diego,
      nombre: 'Titular Demo',
      grupo: 'Pareja',
      rol: 'Admin',
      pin: '1234',
      isDefaultPin: true,
      email: 'titular@kux.app',
      celular: '5512345678',
      fechaNacimiento: '1997-04-12',
      authProvider: 'manual',
      linkCode: 'KUX-2048-TD',
      temaColor: 'emerald',
      modoOscuro: theme,
      fondoPantalla: {
        type: 'preset',
        value: 'none',
        opacity: 0.25,
        blur: 4,
      },
      colorTag: '#10B981',
      createdAt,
    },
    {
      id: DEFAULT_PROFILE_IDS.ariday,
      nombre: 'Pareja Demo',
      grupo: 'Pareja',
      rol: 'Miembro',
      pin: '1234',
      isDefaultPin: true,
      email: 'pareja@kux.app',
      celular: '5587654321',
      fechaNacimiento: '1998-09-23',
      authProvider: 'google',
      linkCode: 'KUX-7391-PD',
      temaColor: 'rose',
      modoOscuro: theme,
      fondoPantalla: {
        type: 'preset',
        value: 'sunset',
        opacity: 0.28,
        blur: 6,
      },
      colorTag: '#F43F5E',
      createdAt,
    },
    {
      id: DEFAULT_PROFILE_IDS.amigo,
      nombre: 'Amigo Demo',
      grupo: 'Amigo',
      rol: 'Miembro',
      pin: '1234',
      isDefaultPin: true,
      email: 'amigo@kux.app',
      celular: '5533221100',
      fechaNacimiento: '1996-11-05',
      authProvider: 'manual',
      linkCode: 'KUX-5190-AD',
      temaColor: 'blue',
      modoOscuro: theme,
      fondoPantalla: {
        type: 'preset',
        value: 'ocean',
        opacity: 0.25,
        blur: 4,
      },
      colorTag: '#3B82F6',
      createdAt,
    },
  ];
}

export function createDefaultCircleLinks(profiles: FamilyProfile[]): CircleLink[] {
  const createdAt = new Date().toISOString();
  const links: CircleLink[] = [];
  const diego = profiles.find((p) => p.id === DEFAULT_PROFILE_IDS.diego) ?? profiles[0];
  const ariday = profiles.find((p) => p.id === DEFAULT_PROFILE_IDS.ariday) ?? profiles[1];
  const amigo = profiles.find((p) => p.id === DEFAULT_PROFILE_IDS.amigo) ?? profiles[2];

  if (diego && ariday && diego.id !== ariday.id) {
    links.push({
      id: 'link_diego_ariday',
      fromProfileId: diego.id,
      toProfileId: ariday.id,
      relationship: 'partner',
      canViewFinances: true,
      createdAt,
    });
  }

  if (diego && amigo && diego.id !== amigo.id) {
    links.push({
      id: 'link_diego_amigo',
      fromProfileId: diego.id,
      toProfileId: amigo.id,
      relationship: 'friend',
      canViewFinances: false,
      createdAt,
    });
  }

  if (ariday && amigo && ariday.id !== amigo.id) {
    links.push({
      id: 'link_ariday_amigo',
      fromProfileId: ariday.id,
      toProfileId: amigo.id,
      relationship: 'friend',
      canViewFinances: false,
      createdAt,
    });
  }

  return links;
}

export function buildDemoDatabase(
  theme: 'dark' | 'light' = 'dark',
  existingProfiles?: FamilyProfile[]
): FinanceDatabase {
  const todayISO = getMexicoCityTodayISO();
  const todayParts = parseISOParts(todayISO);
  const year = todayParts.year;
  const currentMonth = todayParts.month; // 1..12
  const currentDay = todayParts.day;

  const profiles =
    existingProfiles && existingProfiles.length >= 3
      ? existingProfiles
      : createDefaultFamilyProfiles(theme);

  const diegoId = profiles[0]?.id ?? DEFAULT_PROFILE_IDS.diego;
  const noviaId = profiles[1]?.id ?? diegoId;
  const familiarId = profiles[2]?.id ?? diegoId;

  const fmtDate = (y: number, m: number, d: number) => {
    const clampedM = Math.max(1, Math.min(12, m));
    const maxD = new Date(y, clampedM, 0).getDate();
    const clampedD = Math.min(d, maxD);
    return `${y}-${String(clampedM).padStart(2, '0')}-${String(clampedD).padStart(2, '0')}`;
  };

  const accounts: Account[] = [
    {
      id: 'acc_debit_bbva',
      ownerId: diegoId,
      type: 'debit',
      name: 'Nómina BBVA',
      bank: 'BBVA México',
      initialBalance: 42500,
      currency: 'MXN',
      initialExchangeRate: 1,
      openingDate: `${year - 2}-01-15`,
      status: 'active',
      notes: 'Cuenta principal para depósitos de nómina y pagos SPEI.',
      createdAt: `${year - 2}-01-15T10:00:00.000Z`,
    },
    {
      id: 'acc_debit_nu',
      ownerId: noviaId,
      type: 'debit',
      name: 'Cuenta Nu Cajita',
      bank: 'Nu México',
      initialBalance: 28000,
      currency: 'MXN',
      initialExchangeRate: 1,
      openingDate: `${year - 1}-04-10`,
      status: 'active',
      notes: 'Fondo de liquidez inmediata y gastos diarios de pareja.',
      createdAt: `${year - 1}-04-10T10:00:00.000Z`,
    },
    {
      id: 'acc_debit_familiar',
      ownerId: familiarId,
      type: 'debit',
      name: 'Débito Santander Familia',
      bank: 'Santander México',
      initialBalance: 18500,
      currency: 'MXN',
      initialExchangeRate: 1,
      openingDate: `${year - 1}-02-01`,
      status: 'active',
      notes: 'Cuenta para gastos y reservas familiares.',
      createdAt: `${year - 1}-02-01T10:00:00.000Z`,
    },
    {
      id: 'acc_cc_banamex',
      ownerId: diegoId,
      type: 'credit',
      name: 'Banamex Oro',
      bank: 'Citibanamex',
      creditLimit: 95000,
      initialDebt: 0,
      currency: 'MXN',
      initialExchangeRate: 1,
      cutoffDay: 14,
      paymentDueDay: 4,
      ordinaryAnnualRate: 48.5,
      cat: 64.2,
      minPaymentPct: 5,
      rewardsProgram: {
        enabled: true,
        benefitType: 'points',
        ratePct: 1.5,
        monthlyCapMXN: 0,
        automationRule: 'one_time_only',
      },
      status: 'active',
      notes: 'Tarjeta principal para compras a MSI y gastos fijos domiciliados.',
      createdAt: `${year - 2}-05-01T10:00:00.000Z`,
    },
    {
      id: 'acc_cc_amex',
      ownerId: noviaId,
      type: 'credit',
      name: 'AMEX Gold Elite',
      bank: 'American Express',
      creditLimit: 120000,
      initialDebt: 0,
      currency: 'MXN',
      initialExchangeRate: 1,
      cutoffDay: 22,
      paymentDueDay: 12,
      ordinaryAnnualRate: 52.0,
      cat: 71.8,
      minPaymentPct: 5,
      rewardsProgram: {
        enabled: true,
        benefitType: 'cashback',
        ratePct: 2,
        monthlyCapMXN: 1500,
        automationRule: 'all_purchases',
      },
      status: 'active',
      notes: 'Viajes, restaurantes, tecnología y compras en dólares.',
      createdAt: `${year - 1}-08-20T10:00:00.000Z`,
    },
    {
      id: 'acc_inv_cetes',
      ownerId: diegoId,
      type: 'investment',
      yieldType: 'fixed',
      name: 'CETES 28 Días',
      institution: 'CETESDirecto',
      instrument: 'CETES 28D / BONDDIA',
      initialCapital: 115000,
      currency: 'MXN',
      initialExchangeRate: 1,
      annualRate: 9.85,
      compoundingFrequency: 'monthly',
      openingDate: `${year}-01-05`,
      maturityDate: `${year + 1}-01-05`,
      termDays: 365,
      taxWithholdingPct: 0.5,
      taxBase: 'capital',
      reinvest: true,
      realizedReturnsMXN: 3420,
      status: 'active',
      notes: 'Reserva patrimonial de bajo riesgo con retención ISR anual sobre capital y reinversión automática.',
      createdAt: `${year}-01-05T10:00:00.000Z`,
    },
    {
      id: 'acc_inv_gbm',
      ownerId: diegoId,
      type: 'investment',
      yieldType: 'variable',
      name: 'Portafolio S&P 500 (VOO)',
      institution: 'GBM+',
      instrument: 'ETF VOO + Fibras MX',
      initialCapital: 85000,
      currency: 'MXN',
      initialExchangeRate: 1,
      annualRate: 0,
      compoundingFrequency: 'quarterly',
      openingDate: `${year}-01-10`,
      taxWithholdingPct: 10,
      taxBase: 'returns',
      reinvest: true,
      realizedReturnsMXN: 1850,
      currentMarketValueMXN: 118400,
      units: 12,
      unitPrice: 9866.67,
      lastValuationDate: todayISO,
      status: 'active',
      notes: 'Portafolio de renta variable (ETF S&P 500) valuado a mercado con dividendos trimestrales.',
      createdAt: `${year}-01-10T10:00:00.000Z`,
    },
    {
      id: 'acc_inv_pagare',
      ownerId: noviaId,
      type: 'investment',
      yieldType: 'fixed',
      name: 'Pagaré Plazo 90D Nu',
      institution: 'Nu México (SOFIPO)',
      instrument: 'Cajita Congelada 90 días',
      initialCapital: 40000,
      currency: 'MXN',
      initialExchangeRate: 1,
      annualRate: 12.25,
      compoundingFrequency: 'maturity',
      openingDate: addDaysISO(todayISO, -30),
      maturityDate: addDaysISO(todayISO, 60),
      termDays: 90,
      taxWithholdingPct: 0,
      taxBase: 'returns',
      reinvest: false,
      realizedReturnsMXN: 0,
      status: 'active',
      notes: 'Exento ISR bajo límite 5 UMAs SOFIPO · vence en 60 días y libera liquidez.',
      createdAt: `${year}-01-15T10:00:00.000Z`,
    },
    {
      id: 'acc_loan_mc',
      ownerId: diegoId,
      type: 'loan',
      name: 'Línea Mercado Crédito',
      institution: 'Mercado Pago',
      creditLimit: 35000,
      initialDebt: 6800,
      currency: 'MXN',
      initialExchangeRate: 1,
      ordinaryAnnualRate: 38.5,
      paymentFrequency: 'monthly',
      paymentDueDay: 18,
      status: 'active',
      notes: 'Línea de crédito revolvente personal para compras puntuales.',
      createdAt: `${year}-02-01T10:00:00.000Z`,
    },
  ];

  const accountOwnerMap = new Map(accounts.map((a) => [a.id, a.ownerId ?? diegoId]));
  const transactions: Transaction[] = [];
  const installmentPlans: InstallmentPlan[] = [];
  let txSeq = 1;

  const pushTx = (tx: Omit<Transaction, 'id' | 'createdAt'>): Transaction => {
    const full: Transaction = {
      ...tx,
      ownerId: tx.ownerId ?? accountOwnerMap.get(tx.accountId) ?? diegoId,
      id: `tx_demo_${String(txSeq++).padStart(4, '0')}`,
      createdAt: `${tx.date}T12:00:00.000Z`,
    };
    transactions.push(full);
    return full;
  };

  const monthsToPopulate = Math.max(currentMonth, 6);

  for (let m = 1; m <= monthsToPopulate; m++) {
    // Diego's payroll
    pushTx({
      ownerId: diegoId,
      type: 'income',
      description: `Nómina quincena 1 — ${m}/${year}`,
      amountOriginal: 28500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 28500,
      date: fmtDate(year, m, 1),
      categoryId: 'cat-salary',
      accountId: 'acc_debit_bbva',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Empresa Tecnológica MX',
      notes: 'Pago quincenal neto',
      tags: ['nómina', 'fijo'],
      status: 'confirmed',
    });

    if (m !== currentMonth || currentDay >= 15) {
      pushTx({
        ownerId: diegoId,
        type: 'income',
        description: `Nómina quincena 2 — ${m}/${year}`,
        amountOriginal: 28500,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: 28500,
        date: fmtDate(year, m, 15),
        categoryId: 'cat-salary',
        accountId: 'acc_debit_bbva',
        paymentMethod: 'Transferencia SPEI',
        merchant: 'Empresa Tecnológica MX',
        notes: 'Pago quincenal neto',
        tags: ['nómina', 'fijo'],
        status: 'confirmed',
      });
    }

    // Sofía's monthly income
    pushTx({
      ownerId: noviaId,
      type: 'income',
      description: `Honorarios diseño UX — ${m}/${year}`,
      amountOriginal: 24000,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 24000,
      date: fmtDate(year, m, 4),
      categoryId: 'cat-salary',
      accountId: 'acc_debit_nu',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Estudio Creativo CDMX',
      notes: 'Ingreso mensual Sofía',
      tags: ['honorarios', 'pareja'],
      status: 'confirmed',
    });

    // Carlos (Familiar) income
    pushTx({
      ownerId: familiarId,
      type: 'income',
      description: `Pensión / Ingreso familiar — ${m}/${year}`,
      amountOriginal: 14500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 14500,
      date: fmtDate(year, m, 2),
      categoryId: 'cat-salary',
      accountId: 'acc_debit_familiar',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Ingreso Familiar',
      notes: 'Depósito mensual familiar',
      tags: ['familia'],
      status: 'confirmed',
    });

    // INTERNAL TRANSFER #1 (Pareja): Diego -> Sofía ($5,500 MXN)
    // Excluded in "En Conjunto" & "Solo Pareja"; counts as outflow for Diego & inflow for Sofía in Individual!
    pushTx({
      ownerId: diegoId,
      type: 'transfer',
      description: `Aporte hogar Diego → Sofía (${m}/${year})`,
      amountOriginal: 5500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 5500,
      date: fmtDate(year, m, 6),
      categoryId: 'cat-internal',
      accountId: 'acc_debit_bbva',
      toAccountId: 'acc_debit_nu',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Transferencia interna KUX',
      notes: 'Transferencia interna entre pareja (no infla totales consolidados).',
      tags: ['transferencia-interna', 'pareja'],
      status: 'confirmed',
      esTransferenciaInterna: true,
      perfilOrigenId: diegoId,
      perfilDestinoId: noviaId,
    });

    // INTERNAL TRANSFER #2 (Familia): Diego -> Carlos ($2,500 MXN)
    // Excluded in "En Conjunto"; counts as outflow in "Solo Pareja" & "Diego", and inflow in "Carlos"!
    pushTx({
      ownerId: diegoId,
      type: 'transfer',
      description: `Apoyo familiar Diego → Carlos (${m}/${year})`,
      amountOriginal: 2500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 2500,
      date: fmtDate(year, m, 8),
      categoryId: 'cat-internal',
      accountId: 'acc_debit_bbva',
      toAccountId: 'acc_debit_familiar',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Transferencia interna KUX',
      notes: 'Apoyo familiar mensual entre integrantes de KUX.',
      tags: ['transferencia-interna', 'familia'],
      status: 'confirmed',
      esTransferenciaInterna: true,
      perfilOrigenId: diegoId,
      perfilDestinoId: familiarId,
    });

    if (m % 2 === 0 && m <= monthsToPopulate) {
      pushTx({
        ownerId: diegoId,
        type: 'income',
        description: 'Consultoría arquitectura cloud',
        amountOriginal: 450,
        currency: 'USD',
        exchangeRate: round2(19.3 + m * 0.06),
        amountMXN: round2(450 * round2(19.3 + m * 0.06)),
        date: fmtDate(year, m, 18),
        categoryId: 'cat-freelance',
        accountId: 'acc_debit_bbva',
        paymentMethod: 'Transferencia SPEI',
        merchant: 'Northstar Advisory LLC',
        notes: 'Ingreso en USD con tipo de cambio histórico congelado',
        tags: ['usd', 'consultoría'],
        status: 'confirmed',
      });
    }

    pushTx({
      ownerId: diegoId,
      type: 'expense',
      description: 'Renta departamento',
      amountOriginal: 14500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 14500,
      date: fmtDate(year, m, 3),
      categoryId: 'cat-housing',
      accountId: 'acc_debit_bbva',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'Inmobiliaria Roma Norte',
      notes: 'Renta mensual',
      tags: ['esencial', 'vivienda'],
      status: 'confirmed',
    });

    pushTx({
      ownerId: noviaId,
      type: 'expense',
      description: 'Internet Fibra + CFE + Agua',
      amountOriginal: 1680 + (m % 3) * 140,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 1680 + (m % 3) * 140,
      date: fmtDate(year, m, 7),
      categoryId: 'cat-utilities',
      accountId: 'acc_debit_nu',
      paymentMethod: 'Domiciliación',
      merchant: 'Totalplay / CFE',
      notes: 'Servicios básicos del hogar',
      tags: ['servicios', 'esencial'],
      status: 'confirmed',
    });

    // Familiar expense
    pushTx({
      ownerId: familiarId,
      type: 'expense',
      description: 'Despensa y farmacia familiar',
      amountOriginal: 4200 + (m % 2) * 350,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 4200 + (m % 2) * 350,
      date: fmtDate(year, m, 10),
      categoryId: 'cat-groceries',
      accountId: 'acc_debit_familiar',
      paymentMethod: 'Tarjeta de débito',
      merchant: 'Superama / Farmacia San Pablo',
      notes: 'Gastos básicos familiares',
      tags: ['familia', 'esencial'],
      status: 'confirmed',
    });

    const groceryAmt = 5200 + ((m * 370) % 950);
    pushTx({
      ownerId: diegoId,
      type: 'expense',
      description: 'Supermercado mensual (HEB / Costco)',
      amountOriginal: groceryAmt,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: groceryAmt,
      date: fmtDate(year, m, 9),
      categoryId: 'cat-groceries',
      accountId: 'acc_cc_banamex',
      paymentMethod: 'Tarjeta de crédito',
      merchant: 'Costco México',
      notes: 'Despensa quincenal y básicos',
      tags: ['despensa', 'esencial'],
      status: 'confirmed',
      promotion: {
        kind: 'cashback',
        benefitPct: 2,
        benefitValueMXN: round2(groceryAmt * 0.02),
        promoLabel: '2% Cashback supermercados',
      },
    });

    const transportAmt = 2450 + ((m * 190) % 500);
    pushTx({
      ownerId: diegoId,
      type: 'expense',
      description: 'Gasolina y movilidad',
      amountOriginal: transportAmt,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: transportAmt,
      date: fmtDate(year, m, 11),
      categoryId: 'cat-transport',
      accountId: 'acc_cc_banamex',
      paymentMethod: 'Tarjeta de crédito',
      merchant: 'Shell / Uber',
      notes: 'Combustible y traslados',
      tags: ['transporte'],
      status: 'confirmed',
      promotion: { kind: 'one_time' },
    });

    const diningAmt = 3100 + ((m * 420) % 1400);
    pushTx({
      ownerId: noviaId,
      type: 'expense',
      description: 'Restaurantes y cafeterías',
      amountOriginal: diningAmt,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: diningAmt,
      date: fmtDate(year, m, 17),
      categoryId: 'cat-dining',
      accountId: 'acc_cc_amex',
      paymentMethod: 'Tarjeta de crédito',
      merchant: 'Restaurantes CDMX',
      notes: 'Comidas y cafés del mes',
      tags: ['restaurantes'],
      status: 'confirmed',
      promotion: {
        kind: 'points',
        pointsEarned: Math.round(diningAmt * 1.5),
        promoLabel: '1.5x Membership Rewards',
      },
    });

    const fxUSD = round2(19.45 + (m % 4) * 0.14);
    pushTx({
      ownerId: noviaId,
      type: 'expense',
      description: 'Suscripciones software y nube (USD)',
      amountOriginal: 49,
      currency: 'USD',
      exchangeRate: fxUSD,
      amountMXN: round2(49 * fxUSD),
      date: fmtDate(year, m, 20),
      categoryId: 'cat-subscriptions',
      accountId: 'acc_cc_amex',
      paymentMethod: 'Tarjeta de crédito',
      merchant: 'Apple / Cloud Tools',
      notes: 'Cobro recurrente en dólares estadounidenses',
      tags: ['usd', 'software'],
      status: 'confirmed',
      promotion: { kind: 'one_time' },
    });

    pushTx({
      ownerId: diegoId,
      type: 'investment',
      description: `Aportación mensual CETESDirecto — ${m}/${year}`,
      amountOriginal: 6500,
      currency: 'MXN',
      exchangeRate: 1,
      amountMXN: 6500,
      date: fmtDate(year, m, 5),
      categoryId: 'cat-internal',
      accountId: 'acc_debit_bbva',
      toAccountId: 'acc_inv_cetes',
      paymentMethod: 'Transferencia SPEI',
      merchant: 'CETESDirecto',
      notes: 'Ahorro automatizado mensual',
      tags: ['inversión', 'cetes'],
      status: 'confirmed',
    });

    if (m % 2 === 1) {
      pushTx({
        ownerId: diegoId,
        type: 'investment',
        description: `Compra mensual ETF VOO — ${m}/${year}`,
        amountOriginal: 4000,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: 4000,
        date: fmtDate(year, m, 16),
        categoryId: 'cat-internal',
        accountId: 'acc_debit_bbva',
        toAccountId: 'acc_inv_gbm',
        paymentMethod: 'Transferencia SPEI',
        merchant: 'GBM+',
        notes: 'Inversión periódica S&P 500',
        tags: ['inversión', 'etf'],
        status: 'confirmed',
      });
    }

    if (m > 1) {
      pushTx({
        ownerId: diegoId,
        type: 'card_payment',
        description: `Pago Banamex Oro — ciclo ${m - 1}/${year}`,
        amountOriginal: 9600,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: 9600,
        date: fmtDate(year, m, 2),
        categoryId: 'cat-internal',
        accountId: 'acc_debit_bbva',
        toAccountId: 'acc_cc_banamex',
        paymentMethod: 'Transferencia SPEI',
        merchant: 'Citibanamex',
        notes: 'Pago para no generar intereses (transferencia interna, no gasto)',
        tags: ['pago-tarjeta'],
        status: 'confirmed',
      });

      pushTx({
        ownerId: noviaId,
        type: 'card_payment',
        description: `Pago AMEX Gold — ciclo ${m - 1}/${year}`,
        amountOriginal: 6200,
        currency: 'MXN',
        exchangeRate: 1,
        amountMXN: 6200,
        date: fmtDate(year, m, 10),
        categoryId: 'cat-internal',
        accountId: 'acc_debit_nu',
        toAccountId: 'acc_cc_amex',
        paymentMethod: 'Transferencia SPEI',
        merchant: 'American Express',
        notes: 'Liquidación de saldo revolvente + mensualidad MSI',
        tags: ['pago-tarjeta'],
        status: 'confirmed',
      });
    }
  }

  // MSI Purchase #1 (Sofía)
  const msi1Month = Math.max(1, currentMonth - 3);
  const msi1Date = fmtDate(year, msi1Month, 12);
  const msi1Plan = createInstallmentPlan({
    id: 'plan_demo_macbook',
    transactionId: 'tx_demo_msi_macbook',
    accountId: 'acc_cc_amex',
    description: 'MacBook Pro 14" M4 — 12 MSI',
    merchant: 'Apple Store México',
    kind: 'msi',
    originalAmountMXN: 36000,
    totalMonths: 12,
    annualInterestRate: 0,
    openingFeeMXN: 0,
    purchaseDate: msi1Date,
    firstChargeDate: fmtDate(year, Math.min(12, msi1Month + 1), 12),
    markPaidThroughDate: todayISO,
  });
  msi1Plan.ownerId = noviaId;
  installmentPlans.push(msi1Plan);
  transactions.push({
    id: 'tx_demo_msi_macbook',
    ownerId: noviaId,
    type: 'expense',
    description: 'MacBook Pro 14" M4 — 12 MSI',
    amountOriginal: 36000,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 36000,
    date: msi1Date,
    categoryId: 'cat-tech',
    accountId: 'acc_cc_amex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'Apple Store México',
    notes: 'Equipo de trabajo comprado a 12 meses sin intereses',
    tags: ['msi', 'tecnología'],
    status: 'confirmed',
    installmentPlanId: msi1Plan.id,
    promotion: {
      kind: 'msi',
      months: 12,
      monthlyPaymentMXN: msi1Plan.monthlyPaymentMXN,
      firstChargeDate: msi1Plan.firstChargeDate,
      promoLabel: '12 MSI Directo Apple',
    },
    createdAt: `${msi1Date}T14:00:00.000Z`,
  });

  // MSI Purchase #2 (Diego)
  const msi2Month = Math.max(1, currentMonth - 1);
  const msi2Date = fmtDate(year, msi2Month, 18);
  const msi2Plan = createInstallmentPlan({
    id: 'plan_demo_seguro',
    transactionId: 'tx_demo_msi_seguro',
    accountId: 'acc_cc_banamex',
    description: 'Seguro anual cobertura amplia — 6 MSI',
    merchant: 'GNP Seguros',
    kind: 'msi',
    originalAmountMXN: 13800,
    totalMonths: 6,
    annualInterestRate: 0,
    openingFeeMXN: 0,
    purchaseDate: msi2Date,
    firstChargeDate: fmtDate(year, Math.min(12, msi2Month + 1), 4),
    markPaidThroughDate: todayISO,
  });
  msi2Plan.ownerId = diegoId;
  installmentPlans.push(msi2Plan);
  transactions.push({
    id: 'tx_demo_msi_seguro',
    ownerId: diegoId,
    type: 'expense',
    description: 'Seguro anual cobertura amplia — 6 MSI',
    amountOriginal: 13800,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 13800,
    date: msi2Date,
    categoryId: 'cat-health',
    accountId: 'acc_cc_banamex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'GNP Seguros',
    notes: 'Póliza anual diferida a 6 MSI',
    tags: ['msi', 'seguro', 'esencial'],
    status: 'confirmed',
    installmentPlanId: msi2Plan.id,
    promotion: {
      kind: 'msi',
      months: 6,
      monthlyPaymentMXN: msi2Plan.monthlyPaymentMXN,
      firstChargeDate: msi2Plan.firstChargeDate,
      promoLabel: '6 MSI Seguros',
    },
    createdAt: `${msi2Date}T16:00:00.000Z`,
  });

  // Deferred purchase with interest (Diego)
  const defDate = fmtDate(year, currentMonth, Math.max(1, Math.min(20, currentDay)));
  const defPlan = createInstallmentPlan({
    id: 'plan_demo_deferred',
    transactionId: 'tx_demo_deferred_vuelo',
    accountId: 'acc_cc_banamex',
    description: 'Vuelos vacaciones Europa — Diferido 9 meses',
    merchant: 'Aeroméxico',
    kind: 'deferred_interest',
    originalAmountMXN: 18500,
    totalMonths: 9,
    annualInterestRate: 24,
    openingFeeMXN: 370,
    purchaseDate: defDate,
    firstChargeDate: fmtDate(year, Math.min(12, currentMonth + 1), 4),
  });
  defPlan.ownerId = diegoId;
  installmentPlans.push(defPlan);
  transactions.push({
    id: 'tx_demo_deferred_vuelo',
    ownerId: diegoId,
    type: 'expense',
    description: 'Vuelos vacaciones Europa — Diferido 9 meses',
    amountOriginal: 18500,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 18500,
    date: defDate,
    categoryId: 'cat-travel',
    accountId: 'acc_cc_banamex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'Aeroméxico',
    notes: 'Compra diferida con tasa preferencial 24% anual + 2% comisión apertura',
    tags: ['diferido', 'viajes'],
    status: 'confirmed',
    installmentPlanId: defPlan.id,
    promotion: {
      kind: 'deferred_interest',
      months: 9,
      annualInterestRate: 24,
      openingFeePct: 2,
      openingFeeMXN: 370,
      totalInterestMXN: round2(defPlan.totalFinancialCostMXN - 370),
      totalFinancialCostMXN: defPlan.totalFinancialCostMXN,
      monthlyPaymentMXN: defPlan.monthlyPaymentMXN,
      firstChargeDate: defPlan.firstChargeDate,
      promoLabel: 'Plan Diferido 24% anual',
    },
    createdAt: `${defDate}T18:00:00.000Z`,
  });

  const postCutoffDay = Math.min(28, Math.max(15, currentDay));
  pushTx({
    ownerId: diegoId,
    type: 'expense',
    description: 'Farmacia y consulta médica',
    amountOriginal: 1450,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 1450,
    date: fmtDate(year, currentMonth, postCutoffDay),
    categoryId: 'cat-health',
    accountId: 'acc_cc_banamex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'Farmacias del Ahorro',
    notes: 'Gasto posterior a fecha de corte',
    tags: ['salud', 'esencial'],
    status: 'confirmed',
    promotion: { kind: 'one_time' },
  });

  const todayMinus1 = addDaysISO(todayISO, -1);
  const todayPlus1 = addDaysISO(todayISO, 1);
  const todayPlus3 = addDaysISO(todayISO, 3);

  const automations: AutomationRule[] = [
    {
      id: 'auto_demo_nomina',
      ownerId: diegoId,
      name: 'Nómina quincenal BBVA',
      kind: 'payroll',
      type: 'income',
      amountOriginal: 28500,
      currency: 'MXN',
      categoryId: 'cat-salary',
      accountId: 'acc_debit_bbva',
      frequency: 'biweekly_15_last',
      dayOfMonth: 15,
      startDate: todayISO,
      nextRunDate: todayISO,
      businessDayRule: 'previous_business_day',
      active: true,
      merchant: 'Empresa Tecnológica MX',
      paymentMethod: 'Transferencia SPEI',
      notes: 'Quincenal: día 15 y último día del mes (ajuste a día hábil anterior).',
    },
    {
      id: 'auto_demo_cetes',
      ownerId: diegoId,
      name: 'Ahorro programado CETES',
      kind: 'investment_contribution',
      type: 'investment',
      amountOriginal: 6500,
      currency: 'MXN',
      categoryId: 'cat-internal',
      accountId: 'acc_debit_bbva',
      toAccountId: 'acc_inv_cetes',
      frequency: 'monthly',
      dayOfMonth: parseISOParts(todayPlus1).day,
      startDate: todayPlus1,
      nextRunDate: todayPlus1,
      businessDayRule: 'previous_business_day',
      dependsOnRuleId: 'auto_demo_nomina',
      autoTriggerOnParentConfirm: true,
      requireSufficientBalance: true,
      active: true,
      merchant: 'CETESDirecto',
      paymentMethod: 'Transferencia SPEI',
      notes: 'Se dispara automáticamente al confirmar nómina, solo si hay saldo suficiente.',
    },
    {
      id: 'auto_demo_renta',
      ownerId: diegoId,
      name: 'Renta mensual departamento',
      kind: 'rent',
      type: 'expense',
      amountOriginal: 14500,
      currency: 'MXN',
      categoryId: 'cat-housing',
      accountId: 'acc_debit_bbva',
      frequency: 'monthly',
      dayOfMonth: parseISOParts(todayPlus3).day,
      startDate: todayPlus3,
      nextRunDate: todayPlus3,
      businessDayRule: 'previous_business_day',
      dependsOnRuleId: 'auto_demo_nomina',
      autoTriggerOnParentConfirm: false,
      requireSufficientBalance: true,
      active: true,
      merchant: 'Inmobiliaria Roma Norte',
      paymentMethod: 'Transferencia SPEI',
      notes: 'Se habilita al confirmar nómina; si cae fin de semana se mueve al día hábil anterior.',
    },
    {
      id: 'auto_demo_servicios',
      ownerId: noviaId,
      name: 'Servicios Internet + CFE',
      kind: 'utilities',
      type: 'expense',
      amountOriginal: 1850,
      currency: 'MXN',
      categoryId: 'cat-utilities',
      accountId: 'acc_debit_nu',
      frequency: 'monthly',
      dayOfMonth: parseISOParts(todayMinus1).day,
      startDate: todayMinus1,
      nextRunDate: todayMinus1,
      businessDayRule: 'previous_business_day',
      requireSufficientBalance: true,
      active: true,
      merchant: 'Totalplay / CFE',
      paymentMethod: 'Domiciliación',
      notes: 'Pendiente de confirmación (ejemplo de alerta vencida sin alterar saldo real).',
    },
    {
      id: 'auto_demo_tdc_banamex',
      ownerId: diegoId,
      name: 'Pago recurrente Banamex Oro',
      kind: 'card_payment',
      type: 'card_payment',
      amountOriginal: 9500,
      currency: 'MXN',
      categoryId: 'cat-internal',
      accountId: 'acc_debit_bbva',
      toAccountId: 'acc_cc_banamex',
      frequency: 'monthly',
      dayOfMonth: 4,
      startDate:
        fmtDate(year, currentMonth, 4) >= todayISO
          ? fmtDate(year, currentMonth, 4)
          : fmtDate(year + (currentMonth === 12 ? 1 : 0), currentMonth === 12 ? 1 : currentMonth + 1, 4),
      nextRunDate:
        fmtDate(year, currentMonth, 4) >= todayISO
          ? fmtDate(year, currentMonth, 4)
          : fmtDate(year + (currentMonth === 12 ? 1 : 0), currentMonth === 12 ? 1 : currentMonth + 1, 4),
      businessDayRule: 'previous_business_day',
      requireSufficientBalance: true,
      active: true,
      merchant: 'Citibanamex',
      paymentMethod: 'Transferencia SPEI',
      notes: 'Transferencia interna de débito hacia Banamex Oro (no duplica gastos).',
    },
    {
      id: 'auto_demo_cloud',
      ownerId: noviaId,
      name: 'Suscripciones Cloud (USD)',
      kind: 'subscription',
      type: 'expense',
      amountOriginal: 49,
      currency: 'USD',
      categoryId: 'cat-subscriptions',
      accountId: 'acc_cc_amex',
      frequency: 'monthly',
      dayOfMonth: 20,
      startDate: fmtDate(year, currentMonth, 20),
      nextRunDate: fmtDate(year, currentMonth, 20),
      businessDayRule: 'exact',
      active: true,
      merchant: 'Apple / Cloud Tools',
      paymentMethod: 'Tarjeta de crédito',
      notes: 'Cobro mensual en USD con fecha original exacta.',
    },
  ];

  const automationOccurrences: AutomationOccurrence[] = [];

  const bankPromotions: BankPromotion[] = [
    {
      id: 'promo_demo_buenfin_bnx',
      ownerId: diegoId,
      name: 'Buen Fin 15% Bonificación Citibanamex',
      category: 'buen_fin',
      bank: 'Citibanamex',
      eligibleCardId: 'acc_cc_banamex',
      eligibleCardLabel: 'Banamex Oro',
      merchant: 'Amazon, Liverpool, Mercado Libre, Palacio de Hierro',
      startDate: addDaysISO(todayISO, -20),
      endDate: addDaysISO(todayISO, 25),
      bonusPct: 15,
      maxCapMXN: 5000,
      minPurchaseMXN: 7000,
      requirements: 'Compras acumuladas a partir de $7,000 MXN a 6 o más MSI. Requiere registro en app Citibanamex Móvil.',
      requiresRegistration: true,
      isRegistered: true,
      verificationStatus: 'verified',
      termsUrl: 'https://www.banamex.com/promociones',
      notes: 'Bonificación estimada en estado de cuenta dentro de 60 días hábiles.',
      createdAt: `${todayISO}T09:00:00.000Z`,
    },
    {
      id: 'promo_demo_amex_dining',
      ownerId: noviaId,
      name: 'AMEX Cashback Restaurantes y Viajes 10%',
      category: 'cashback',
      bank: 'American Express',
      eligibleCardId: 'acc_cc_amex',
      eligibleCardLabel: 'AMEX Gold Elite',
      merchant: 'Restaurantes participantes, Aeroméxico, Uber Eats',
      startDate: addDaysISO(todayISO, -15),
      endDate: addDaysISO(todayISO, 45),
      bonusPct: 10,
      maxCapMXN: 1500,
      minPurchaseMXN: 1500,
      requirements: 'Activar la oferta en AMEX Offers antes de realizar el consumo en una sola exhibición.',
      requiresRegistration: true,
      isRegistered: false,
      verificationStatus: 'verified',
      termsUrl: 'https://www.americanexpress.com/es-mx/beneficios',
      notes: 'Pendiente de activar en AMEX Offers.',
      createdAt: `${todayISO}T09:00:00.000Z`,
    },
    {
      id: 'promo_demo_amazon_bnx',
      ownerId: diegoId,
      name: 'Bonificación Digital 5% Compras en Línea',
      category: 'merchant_bonus',
      bank: 'Citibanamex',
      eligibleCardId: 'acc_cc_banamex',
      eligibleCardLabel: 'Banamex Oro',
      merchant: 'Todos los comercios en línea (CVV Digital)',
      startDate: addDaysISO(todayISO, -30),
      endDate: addDaysISO(todayISO, 60),
      bonusPct: 5,
      maxCapMXN: 800,
      minPurchaseMXN: 2000,
      requirements: 'Usar tarjeta digital con CVV dinámico en compras nacionales.',
      requiresRegistration: false,
      isRegistered: false,
      verificationStatus: 'unverified',
      termsUrl: 'https://www.banamex.com/promociones',
      notes: 'Verificar exclusiones de pagos de servicios y wallets.',
      createdAt: `${todayISO}T09:00:00.000Z`,
    },
    {
      id: 'promo_demo_amex_pts',
      ownerId: noviaId,
      name: 'Puntos Dobles Membership Rewards en Tecnología',
      category: 'double_points',
      bank: 'American Express',
      eligibleCardId: 'acc_cc_amex',
      eligibleCardLabel: 'AMEX Gold Elite',
      merchant: 'Apple Store, Best Buy, Amazon',
      startDate: addDaysISO(todayISO, -10),
      endDate: addDaysISO(todayISO, 50),
      bonusPct: 2,
      pointsMultiplier: 2,
      maxCapMXN: 3000,
      minPurchaseMXN: 3500,
      requirements: 'Válido en compras nacionales e internacionales. Aplica tope de 20,000 puntos extra.',
      requiresRegistration: true,
      isRegistered: true,
      verificationStatus: 'verified',
      termsUrl: 'https://www.americanexpress.com/es-mx/rewards',
      createdAt: `${todayISO}T09:00:00.000Z`,
    },
  ];

  // Two demo transactions showcasing pending vs accredited promotion reconciliation
  pushTx({
    ownerId: diegoId,
    type: 'expense',
    description: 'Compra Buen Fin — Monitor 4K Dell',
    amountOriginal: 9800,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 9800,
    date: addDaysISO(todayISO, -9),
    categoryId: 'cat-tech',
    accountId: 'acc_cc_banamex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'Amazon México',
    notes: 'Aplicó promoción Buen Fin Citibanamex · en espera de acreditación en corte.',
    tags: ['buen-fin', 'tecnologia'],
    status: 'confirmed',
    promotion: {
      kind: 'bank_bonus',
      bankPromotionId: 'promo_demo_buenfin_bnx',
      benefitPct: 15,
      benefitValueMXN: 1470,
      discountMXN: 500,
      expectedCashbackMXN: 1470,
      creditedCashbackMXN: 0,
      reconciliationStatus: 'pending',
      promoLabel: 'Buen Fin 15% Bonificación Citibanamex',
    },
  });

  pushTx({
    ownerId: noviaId,
    type: 'expense',
    description: 'Supermercado mensual con Cashback acreditado',
    amountOriginal: 4200,
    currency: 'MXN',
    exchangeRate: 1,
    amountMXN: 4200,
    date: addDaysISO(todayISO, -24),
    categoryId: 'cat-groceries',
    accountId: 'acc_cc_amex',
    paymentMethod: 'Tarjeta de crédito',
    merchant: 'Costco México',
    notes: 'Cashback verificado y reflejado en estado de cuenta.',
    tags: ['cashback'],
    status: 'confirmed',
    promotion: {
      kind: 'cashback',
      benefitPct: 5,
      benefitValueMXN: 210,
      discountMXN: 0,
      expectedCashbackMXN: 210,
      creditedCashbackMXN: 210,
      reconciliationStatus: 'credited',
      creditedDate: addDaysISO(todayISO, -14),
      promoLabel: 'Cashback 5% Supermercados',
    },
  });

  const physicalAssets: PhysicalAsset[] = [
    {
      id: 'asset_demo_auto',
      ownerId: diegoId,
      name: 'Mazda CX-30 2023',
      assetType: 'vehicle',
      estimatedValueMXN: 365000,
      valuationDate: todayISO,
      hasAssociatedDebt: true,
      associatedDebtMXN: 85000,
      notes: 'Valor comercial estimado Libro Azul · crédito automotriz con saldo restante.',
      createdAt: `${year}-01-10T10:00:00.000Z`,
    },
    {
      id: 'asset_demo_terreno',
      ownerId: noviaId,
      name: 'Terreno residencial Querétaro',
      assetType: 'land',
      estimatedValueMXN: 540000,
      valuationDate: todayISO,
      hasAssociatedDebt: false,
      notes: 'Lote 180 m² liquidado al 100% — patrimonio conjunto.',
      createdAt: `${year}-01-15T10:00:00.000Z`,
    },
  ];

  const circleLinks = createDefaultCircleLinks(profiles);

  const transferNotices: TransferNotice[] = [
    {
      id: 'notice_demo_mateo_diego',
      fromProfileId: familiarId,
      toProfileId: diegoId,
      kind: 'transfer_sent',
      amountMXN: 480,
      concept: 'Te transferí $480 de mi parte de la cena de tacos',
      date: todayISO,
      status: 'pending',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'notice_demo_diego_ariday',
      fromProfileId: diegoId,
      toProfileId: noviaId,
      kind: 'transfer_sent',
      amountMXN: 1200,
      concept: 'Aporte para el súper de la semana',
      date: todayISO,
      status: 'pending',
      createdAt: new Date().toISOString(),
    },
  ];

  const splitBills: SplitBill[] = [
    {
      id: 'split_demo_cena',
      ownerId: diegoId,
      name: 'Cena tacos y bebidas (viernes)',
      date: addDaysISO(todayISO, -2),
      payerParticipantId: `part_${diegoId}`,
      mode: 'itemized',
      equalTotalMXN: 1320,
      participants: [
        { id: `part_${diegoId}`, name: profiles[0]?.nombre ?? 'Titular Demo', profileId: diegoId, isGuest: false },
        { id: `part_${noviaId}`, name: profiles[1]?.nombre ?? 'Pareja Demo', profileId: noviaId, isGuest: false },
        { id: `part_${familiarId}`, name: profiles[2]?.nombre ?? 'Amigo Demo', profileId: familiarId, isGuest: false },
      ],
      items: [
        {
          id: 'item_demo_1',
          name: 'Orden de tacos al pastor y bistec',
          priceMXN: 540,
          consumerIds: [`part_${diegoId}`, `part_${noviaId}`, `part_${familiarId}`],
        },
        {
          id: 'item_demo_2',
          name: 'Mezcales y cervezas',
          priceMXN: 480,
          consumerIds: [`part_${diegoId}`, `part_${familiarId}`],
        },
        {
          id: 'item_demo_3',
          name: 'Mocktail de frutos rojos y postre',
          priceMXN: 300,
          consumerIds: [`part_${noviaId}`],
        },
      ],
      tipMode: 'percent',
      tipValue: 15,
      tipDistribution: 'proportional',
      createdAt: new Date().toISOString(),
    },
  ];

  return {
    version: 7,
    updatedAt: new Date().toISOString(),
    profiles,
    circleLinks,
    transferNotices,
    splitBills,
    accounts,
    transactions,
    installmentPlans,
    physicalAssets,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    automations,
    automationOccurrences,
    holidays: generateDefaultMexicoHolidays(year),
    bankPromotions,
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
    settings: {
      theme,
      selectedYear: year,
      selectedMonth: currentMonth - 1,
      periodMode: 'monthly',
      defaultCurrency: 'MXN',
      activeProfileId: diegoId,
      viewScope: { mode: 'all' },
      requireLockOnStart: true,
      webNotificationsEnabled: false,
    },
  };
}
