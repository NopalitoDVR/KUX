import {
  BankPromotion,
  BankPromotionCategory,
  CreditAccount,
  PromotionKind,
  PromotionReconciliationStatus,
  PromotionVerificationStatus,
  Transaction,
} from '../types/finance';
import { getMexicoCityTodayISO } from './businessDays';
import { round2 } from '../utils/format';

export const PROMOTION_CATEGORY_LABELS: Record<BankPromotionCategory, string> = {
  buen_fin: 'Buen Fin',
  hot_sale: 'Hot Sale',
  cashback: 'Cashback bancario',
  merchant_bonus: 'Bonificación por comercio',
  double_points: 'Puntos dobles / multiplicador',
  discount: 'Descuento inmediato',
  msi_special: 'MSI especial / bonificación',
  other: 'Otra promoción',
};

export const VERIFICATION_STATUS_LABELS: Record<PromotionVerificationStatus, string> = {
  verified: 'Verificada',
  unverified: 'Pendiente de verificar',
  paused: 'Pausada',
  expired: 'Vencida',
};

export const RECONCILIATION_STATUS_LABELS: Record<PromotionReconciliationStatus, string> = {
  pending: 'Bonificación pendiente',
  credited: 'Acreditada',
  partial: 'Acreditada parcial',
  rejected: 'No aplicada / Rechazada',
};

export function mapBankPromoCategoryToTxKind(category: BankPromotionCategory): PromotionKind {
  switch (category) {
    case 'cashback':
      return 'cashback';
    case 'discount':
      return 'instant_discount';
    case 'double_points':
      return 'points';
    case 'msi_special':
      return 'msi';
    case 'buen_fin':
    case 'hot_sale':
    case 'merchant_bonus':
      return 'bank_bonus';
    default:
      return 'special_promo';
  }
}

export function isPromotionActiveOnDate(
  promo: BankPromotion,
  isoDate: string = getMexicoCityTodayISO()
): boolean {
  if (promo.verificationStatus === 'paused' || promo.verificationStatus === 'expired') {
    return false;
  }
  return isoDate >= promo.startDate && isoDate <= promo.endDate;
}

export function getEffectivePromotionStatus(
  promo: BankPromotion,
  todayISO: string = getMexicoCityTodayISO()
): PromotionVerificationStatus {
  if (promo.verificationStatus === 'paused') return 'paused';
  if (promo.endDate < todayISO) return 'expired';
  return promo.verificationStatus;
}

export function computeEstimatedPromoBenefitMXN(promo: BankPromotion, amountMXN: number): number {
  if (amountMXN <= 0 || promo.bonusPct <= 0) return 0;
  const raw = round2((amountMXN * promo.bonusPct) / 100);
  if (promo.maxCapMXN > 0) {
    return round2(Math.min(raw, promo.maxCapMXN));
  }
  return raw;
}

export interface PromotionSuggestion {
  promotion: BankPromotion;
  estimatedBenefitMXN: number;
  matchesCard: boolean;
  matchesMerchant: boolean;
  meetsMinimum: boolean;
  missingForMinimumMXN: number;
  warnings: string[];
  recommendedKind: PromotionKind;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isUniversalMerchant(merchantText: string): boolean {
  const n = normalizeText(merchantText);
  if (!n) return true;
  return (
    n.includes('todos') ||
    n.includes('cualquier') ||
    n.includes('participantes') ||
    n.includes('general') ||
    n.includes('compras digitales') ||
    n.includes('en linea')
  );
}

/**
 * Evaluates active catalog promotions that match a credit card purchase by card/bank,
 * merchant, validity dates, and minimum spend — WITHOUT ever asserting guaranteed applicability
 * before user verification of terms & registration.
 */
export function suggestPromotionsForPurchase(
  promotions: BankPromotion[],
  params: {
    account?: CreditAccount;
    merchant: string;
    amountMXN: number;
    date: string;
  }
): PromotionSuggestion[] {
  const { account, merchant, amountMXN, date } = params;
  if (!account) return [];

  const normBank = normalizeText(account.bank);
  const normCardName = normalizeText(account.name);
  const normMerchant = normalizeText(merchant);

  const suggestions: PromotionSuggestion[] = [];

  for (const promo of promotions) {
    if (!isPromotionActiveOnDate(promo, date)) continue;

    // 1. Card / Bank matching
    let matchesCard = false;
    if (promo.eligibleCardId) {
      matchesCard = promo.eligibleCardId === account.id;
    } else {
      const pBank = normalizeText(promo.bank);
      const pCardLabel = normalizeText(promo.eligibleCardLabel);
      matchesCard =
        (pBank.length > 0 && (normBank.includes(pBank) || pBank.includes(normBank))) ||
        (pCardLabel.length > 0 &&
          (normCardName.includes(pCardLabel) ||
            pCardLabel.includes(normCardName) ||
            pCardLabel.includes('todas')));
    }
    if (!matchesCard) continue;

    // 2. Merchant matching
    const universal = isUniversalMerchant(promo.merchant);
    let matchesMerchant = universal;
    if (!universal && normMerchant.length >= 2) {
      const pMerch = normalizeText(promo.merchant);
      const tokens = pMerch
        .split(/[,/|·]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2);
      matchesMerchant = tokens.some(
        (tok) => normMerchant.includes(tok) || tok.includes(normMerchant)
      );
    }

    // If user typed a merchant and it doesn't match a merchant-specific promo, skip it
    if (!universal && normMerchant.length >= 2 && !matchesMerchant) continue;

    // 3. Minimum purchase evaluation
    const meetsMinimum = amountMXN >= promo.minPurchaseMXN;
    const missingForMinimumMXN = meetsMinimum ? 0 : round2(promo.minPurchaseMXN - amountMXN);

    // Only suggest if it meets minimum OR is within 25% of minimum so user gets helpful warning
    if (!meetsMinimum && amountMXN < promo.minPurchaseMXN * 0.75) continue;

    const estimatedBenefitMXN = meetsMinimum
      ? computeEstimatedPromoBenefitMXN(promo, amountMXN)
      : 0;

    const warnings: string[] = [];
    if (!meetsMinimum) {
      warnings.push(
        `No alcanza la compra mínima (${promo.minPurchaseMXN.toLocaleString('es-MX')} MXN).`
      );
    }
    if (promo.requiresRegistration && !promo.isRegistered) {
      warnings.push('Requiere registro previo y aún no está marcada como registrada.');
    }
    if (promo.verificationStatus === 'unverified') {
      warnings.push('Promoción pendiente de verificar en términos oficiales del banco.');
    }
    if (!universal && normMerchant.length < 2) {
      warnings.push(`Aplica solo en comercio "${promo.merchant}" — verifica tu comercio.`);
    }
    if (promo.requirements.trim()) {
      warnings.push(`Valida requisitos: ${promo.requirements.trim()}`);
    }

    suggestions.push({
      promotion: promo,
      estimatedBenefitMXN,
      matchesCard,
      matchesMerchant,
      meetsMinimum,
      missingForMinimumMXN,
      warnings,
      recommendedKind: mapBankPromoCategoryToTxKind(promo.category),
    });
  }

  return suggestions.sort((a, b) => {
    if (a.meetsMinimum !== b.meetsMinimum) return a.meetsMinimum ? -1 : 1;
    if (a.matchesMerchant !== b.matchesMerchant) return a.matchesMerchant ? -1 : 1;
    return b.estimatedBenefitMXN - a.estimatedBenefitMXN;
  });
}

export interface PromotionReconciliationRow {
  transaction: Transaction;
  purchaseAmountMXN: number;
  discountMXN: number;
  expectedCashbackMXN: number;
  creditedCashbackMXN: number;
  pendingCashbackMXN: number;
  financialCostMXN: number;
  netBenefitRealMXN: number;
  netBenefitProjectedMXN: number;
  realSavingsMXN: number;
  pointsEarned: number;
  status: PromotionReconciliationStatus;
  hasCashbackOrBonus: boolean;
}

/**
 * Computes full financial reconciliation of a transaction with promotion/discount/cashback/financing.
 * Clearly separates pending vs actually credited bonuses.
 */
export function computePromotionReconciliation(tx: Transaction): PromotionReconciliationRow | null {
  const p = tx.promotion;
  if (!p) return null;

  const purchaseAmountMXN = tx.amountMXN;
  const discountMXN = round2(
    p.discountMXN ?? (p.kind === 'instant_discount' ? (p.benefitValueMXN ?? 0) : 0)
  );

  const combinableBonusSum = round2((p.bankBonusMXN ?? 0) + (p.cashbackMXN ?? 0));
  const expectedCashbackMXN = round2(
    p.expectedCashbackMXN !== undefined
      ? p.expectedCashbackMXN
      : combinableBonusSum > 0
        ? combinableBonusSum
        : p.kind === 'cashback' || p.kind === 'bank_bonus' || p.kind === 'special_promo'
          ? (p.benefitValueMXN ?? 0)
          : 0
  );

  const hasAnyBenefitOrFinancing =
    p.kind !== 'one_time' ||
    discountMXN > 0 ||
    expectedCashbackMXN > 0 ||
    (p.creditedCashbackMXN ?? 0) > 0 ||
    (p.pointsEarned ?? 0) > 0 ||
    (p.totalFinancialCostMXN ?? 0) > 0;

  if (!hasAnyBenefitOrFinancing) return null;

  const hasCashbackOrBonus = expectedCashbackMXN > 0 || (p.creditedCashbackMXN ?? 0) > 0;

  let status: PromotionReconciliationStatus;
  if (p.reconciliationStatus) {
    status = p.reconciliationStatus;
  } else if (!hasCashbackOrBonus && discountMXN > 0) {
    status = 'credited';
  } else if (hasCashbackOrBonus) {
    status = 'pending';
  } else {
    status = 'credited';
  }

  const creditedCashbackMXN = round2(
    p.creditedCashbackMXN !== undefined
      ? p.creditedCashbackMXN
      : status === 'credited'
        ? expectedCashbackMXN
        : 0
  );

  const pendingCashbackMXN =
    status === 'rejected' ? 0 : Math.max(0, round2(expectedCashbackMXN - creditedCashbackMXN));

  const financialCostMXN = round2(p.totalFinancialCostMXN ?? 0);
  const realSavingsMXN = round2(discountMXN + creditedCashbackMXN);
  const netBenefitRealMXN = round2(discountMXN + creditedCashbackMXN - financialCostMXN);
  const netBenefitProjectedMXN = round2(discountMXN + expectedCashbackMXN - financialCostMXN);

  return {
    transaction: tx,
    purchaseAmountMXN,
    discountMXN,
    expectedCashbackMXN,
    creditedCashbackMXN,
    pendingCashbackMXN,
    financialCostMXN,
    netBenefitRealMXN,
    netBenefitProjectedMXN,
    realSavingsMXN,
    pointsEarned: p.pointsEarned ?? 0,
    status,
    hasCashbackOrBonus,
  };
}
