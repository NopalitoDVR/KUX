export type CurrencyCode = 'MXN' | 'USD' | 'EUR' | 'CAD' | 'GBP';

export type AccountType = 'credit' | 'debit' | 'investment' | 'loan';

export type LoanPaymentFrequency = 'weekly' | 'biweekly' | 'monthly';

export type AccountStatus = 'active' | 'frozen' | 'closed' | 'matured';

export type CompoundingFrequency =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'maturity';

export type ProfileGroup = 'Personal' | 'Pareja' | 'Familia' | 'Amigo' | 'Roomie' | 'Otro';

export type ProfileRole = 'Admin' | 'Miembro';

export type AccentThemeId = 'emerald' | 'rose' | 'blue' | 'purple' | 'neutral';

export type WallpaperPresetId = 'none' | 'aurora' | 'sunset' | 'ocean' | 'obsidian' | 'lavender';

export interface WallpaperConfig {
  type: 'none' | 'preset' | 'custom';
  value: string; // preset id or compressed JPEG data URL
  opacity: number; // 0.08 - 0.85
  blur: number; // 0 - 24 px
}

export type AuthProviderKind = 'manual' | 'google';

export interface FamilyProfile {
  id: string;
  nombre: string;
  grupo: ProfileGroup;
  rol: ProfileRole;
  pin: string; // 4 dígitos obligatorios
  isDefaultPin?: boolean;
  email?: string;
  celular?: string; // 10 dígitos
  fechaNacimiento?: string; // YYYY-MM-DD
  password?: string; // opcional en registro manual
  authProvider?: AuthProviderKind;
  linkCode?: string; // Código único ej. KUX-8492-DG
  fotoPerfil?: string; // base64 comprimido <= 256px
  temaColor: AccentThemeId;
  modoOscuro?: 'dark' | 'light';
  fondoPantalla?: WallpaperConfig;
  biometricCredentialId?: string;
  biometricEnabled?: boolean;
  colorTag?: string;
  createdAt: string;
}

export type CircleRelationship = 'partner' | 'family' | 'friend';

export interface CircleLink {
  id: string;
  fromProfileId: string;
  toProfileId: string;
  relationship: CircleRelationship;
  customLabel?: string; // Etiqueta personalizada (ej. "Pareja", "Familia", "Amigo", "Roomie", "Otro")
  canViewFinances: boolean; // Siempre false cuando relationship === 'friend'
  shareFinancesRequester?: boolean;
  shareFinancesTarget?: boolean;
  createdAt: string;
}

export type TransferNoticeKind = 'transfer_sent' | 'charge_request' | 'split_charge';
export type TransferNoticeStatus = 'pending' | 'accepted' | 'rejected';

export interface TransferNotice {
  id: string;
  fromProfileId: string;
  toProfileId: string;
  kind: TransferNoticeKind;
  amountMXN: number;
  concept: string;
  date: string; // YYYY-MM-DD
  status: TransferNoticeStatus;
  splitBillId?: string;
  acceptedTransactionId?: string;
  resolvedAt?: string;
  createdAt: string;
}

export type SplitMode = 'equal' | 'itemized';
export type TipMode = 'percent' | 'fixed';
export type TipDistribution = 'proportional' | 'equal';

export interface SplitParticipant {
  id: string;
  name: string;
  profileId?: string;
  isGuest: boolean;
}

export interface SplitItem {
  id: string;
  name: string;
  priceMXN: number;
  consumerIds: string[];
}

export interface SplitBill {
  id: string;
  ownerId: string;
  name: string;
  date: string; // YYYY-MM-DD
  payerParticipantId: string;
  mode: SplitMode;
  equalTotalMXN: number;
  participants: SplitParticipant[];
  items: SplitItem[];
  tipMode: TipMode;
  tipValue: number;
  tipDistribution: TipDistribution;
  myShareRegisteredTxId?: string;
  noticesSent?: boolean;
  createdAt: string;
}

export type ViewScopeMode = 'all' | 'couple' | 'individual';

export interface ViewScope {
  mode: ViewScopeMode;
  profileId?: string;
}

export interface BaseAccount {
  id: string;
  ownerId?: string;
  type: AccountType;
  name: string;
  currency: CurrencyCode;
  initialExchangeRate: number;
  status: AccountStatus;
  notes?: string;
  createdAt: string;
}

export type CardRewardBenefitType = 'cashback' | 'points' | 'bank_bonus';
export type CardRewardAutomationRule = 'one_time_only' | 'all_purchases' | 'manual';

export interface CreditCardRewardsProgram {
  enabled: boolean;
  benefitType: CardRewardBenefitType;
  ratePct: number; // Porcentaje base (%)
  monthlyCapMXN?: number; // Tope máximo mensual opcional ($ MXN, 0 o undefined = sin tope)
  automationRule: CardRewardAutomationRule;
}

export type AnnualFeeCycleStatus = 'pending' | 'paid' | 'exempt';

export interface CreditCardAnnualFee {
  enabled: boolean;
  amountWithoutIVAMXN: number;
  includeIVA: boolean;
  ivaPct: number; // default 16
  ivaMXN: number;
  totalWithIVAMXN: number;
  chargeMonth: number; // 1..12
  chargeDay?: number; // 1..31 (optional, defaults to 1)
  /** Optional simulation: defer subtotal across N monthly installments while charging 100% of IVA in 1st applicable cutoff */
  deferSubtotalEnabled?: boolean;
  deferSubtotalMonths?: number;
  /** Status per billing year (e.g. { "2026": "paid" | "exempt" }). Missing = pending */
  settledYears?: Record<string, AnnualFeeCycleStatus>;
}

export interface CreditAccount extends BaseAccount {
  type: 'credit';
  bank: string;
  creditLimit: number; // in account currency
  initialDebt: number; // opening balance in account currency
  cutoffDay: number; // 1 - 31
  paymentDueDay: number; // 1 - 31
  ordinaryAnnualRate: number; // % annual
  cat: number; // % CAT
  minPaymentPct: number; // e.g., 5 (%)
  rewardsProgram?: CreditCardRewardsProgram;
  annualFee?: CreditCardAnnualFee;
}

export interface DebitAccount extends BaseAccount {
  type: 'debit';
  bank: string;
  initialBalance: number; // in account currency
  openingDate: string; // YYYY-MM-DD
}

export type InvestmentYieldType = 'fixed' | 'variable';

export interface InvestmentAccount extends BaseAccount {
  type: 'investment';
  yieldType?: InvestmentYieldType; // defaults to 'fixed' for backward compatibility
  institution: string;
  instrument: string;
  initialCapital: number; // cost basis / capital invertido in account currency
  annualRate: number; // % annual (used for 'fixed')
  compoundingFrequency: CompoundingFrequency;
  openingDate: string; // YYYY-MM-DD
  maturityDate?: string; // YYYY-MM-DD (used for 'fixed')
  termDays?: number; // plazo en días (opcional)
  taxWithholdingPct?: number; // % retención / impuesto configurable
  taxBase?: 'returns' | 'capital'; // retención sobre rendimientos o sobre capital anualizado
  reinvest: boolean;
  realizedReturnsMXN: number; // rendimientos o dividendos efectivamente obtenidos / cobrados
  // Renta variable (Acciones, ETFs, FIBRAs, Cripto)
  currentMarketValueMXN?: number; // valor de mercado actual en MXN
  units?: number; // número de títulos / unidades (opcional)
  unitPrice?: number; // precio actual por unidad en moneda de la cuenta (opcional)
  lastValuationDate?: string; // YYYY-MM-DD última actualización de valor de mercado
}

export interface LoanAccount extends BaseAccount {
  type: 'loan';
  institution: string; // Banco o fintech (ej. DiDi Préstamos, Mercado Crédito, Kueski)
  creditLimit: number; // Límite o monto autorizado en moneda de la cuenta
  initialDebt: number; // Saldo / deuda actual inicial en moneda de la cuenta
  ordinaryAnnualRate: number; // Tasa ordinaria anual (%)
  paymentFrequency: LoanPaymentFrequency; // Semanal, Quincenal, Mensual
  paymentDueDay: number; // Día de pago (1-31 mensual/quincenal, 1-7 semanal)
}

export interface InitialMsiDraft {
  id: string;
  existingPlanId?: string;
  existingTransactionId?: string;
  categoryId?: string;
  description: string;
  merchant?: string;
  purchaseDate?: string; // YYYY-MM-DD
  amountMXN: number; // Monto total original o saldo pendiente según amountMode
  amountMode?: 'remaining' | 'total';
  paymentModality?: PaymentModality; // 'one_time' | 'msi' | 'deferred_interest' | 'deferred_fee'
  totalMonths: number;
  remainingMonths: number;
  paidCountOverride?: number;
  useManualProgress?: boolean;
  annualInterestRate?: number;
  feeType?: 'pct' | 'fixed';
  feeValue?: number; // comisión sin IVA (% o $ MXN)
  feeIncludeIVA?: boolean;
  feeIvaPct?: number; // default 16
  payUntilEnabled?: boolean;
  payUntilDate?: string; // YYYY-MM-DD
  // Beneficios acumulables opcionales
  bankBonusPct?: number;
  bankBonusCapMXN?: number;
  cashbackPct?: number;
  cashbackCapMXN?: number;
  discountType?: 'mxn' | 'pct';
  discountValue?: number;
  pointsEarned?: number;
  promoLabel?: string;
  includeInCardBalance?: boolean;
}

export type Account = CreditAccount | DebitAccount | InvestmentAccount | LoanAccount;

export type TransactionType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'card_payment'
  | 'cash_withdrawal'
  | 'investment'
  | 'withdrawal'
  | 'adjustment';

export interface CashWithdrawalFeeDetails {
  feeType: 'pct' | 'fixed';
  feeValue: number;
  feeBaseMXN: number;
  includeIVA: boolean;
  ivaPct: number;
  ivaMXN: number;
  totalFeeMXN: number;
  totalCardChargeMXN: number;
}

export type TransactionStatus = 'confirmed' | 'pending';

export type PromotionKind =
  | 'one_time'
  | 'msi'
  | 'deferred_interest'
  | 'deferred_fee'
  | 'cashback'
  | 'bank_bonus'
  | 'points'
  | 'instant_discount'
  | 'special_promo';

export type PaymentModality = 'one_time' | 'msi' | 'deferred_interest' | 'deferred_fee';

export type PromotionReconciliationStatus = 'pending' | 'credited' | 'partial' | 'rejected';

export interface TransactionPromotion {
  kind: PromotionKind;
  paymentModality?: PaymentModality;
  bankPromotionId?: string;
  months?: number;
  annualInterestRate?: number;
  openingFeePct?: number;
  openingFeeMXN?: number;
  feeBaseMXN?: number; // comisión sin IVA
  feeType?: 'pct' | 'fixed';
  feeIncludeIVA?: boolean;
  feeIvaPct?: number; // default 16
  feeIVAMXN?: number;
  totalInterestMXN?: number;
  totalFinancialCostMXN?: number;
  monthlyPaymentMXN?: number;
  firstChargeDate?: string;
  payUntilEnabled?: boolean;
  payUntilDate?: string; // YYYY-MM-DD (fecha límite / primer cobro diferido tipo Buen Fin / Hot Sale)
  payUntilLabel?: string; // ej. "Paga hasta Marzo 2027"
  benefitPct?: number;
  benefitValueMXN?: number;
  // Combinable benefits
  bankBonusPct?: number;
  bankBonusCapMXN?: number;
  bankBonusMXN?: number;
  cashbackPct?: number;
  cashbackCapMXN?: number;
  cashbackMXN?: number;
  discountType?: 'mxn' | 'pct';
  discountPct?: number;
  discountMXN?: number;
  expectedCashbackMXN?: number;
  creditedCashbackMXN?: number;
  reconciliationStatus?: PromotionReconciliationStatus;
  deductedFromCardBalance?: boolean;
  creditedDate?: string;
  reconciliationNotes?: string;
  pointsEarned?: number;
  promoLabel?: string;
}

export type BankPromotionCategory =
  | 'buen_fin'
  | 'hot_sale'
  | 'cashback'
  | 'merchant_bonus'
  | 'double_points'
  | 'discount'
  | 'msi_special'
  | 'other';

export type PromotionVerificationStatus = 'verified' | 'unverified' | 'paused' | 'expired';

export interface BankPromotion {
  id: string;
  ownerId?: string;
  name: string;
  category: BankPromotionCategory;
  bank: string;
  eligibleCardId?: string; // specific CreditAccount id or undefined for bank-wide
  eligibleCardLabel: string;
  merchant: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  bonusPct: number; // % bonificación / cashback / descuento
  pointsMultiplier?: number; // ej. 2 para puntos dobles
  maxCapMXN: number; // tope máximo MXN (0 = sin tope)
  minPurchaseMXN: number; // compra mínima MXN
  requirements: string;
  requiresRegistration: boolean;
  isRegistered: boolean;
  verificationStatus: PromotionVerificationStatus;
  termsUrl: string;
  notes?: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  ownerId?: string;
  type: TransactionType;
  description: string;
  amountOriginal: number; // positive amount in original currency
  currency: CurrencyCode;
  exchangeRate: number; // frozen FX rate to MXN on transaction date
  amountMXN: number; // frozen MXN equivalent (amountOriginal * exchangeRate)
  date: string; // YYYY-MM-DD
  categoryId: string;
  accountId: string; // source account
  toAccountId?: string; // destination account
  paymentMethod: string;
  merchant: string;
  notes: string;
  tags: string[];
  status: TransactionStatus;
  promotion?: TransactionPromotion;
  cashWithdrawalFee?: CashWithdrawalFeeDetails;
  installmentPlanId?: string;
  /** Linked installment plan ID when a card_payment prepays or liquidates a specific promo/MSI */
  prepaymentPlanId?: string;
  automationOccurrenceId?: string; // links back to confirmed automation occurrence for strict idempotency
  adjustmentReason?: string;
  adjustmentDirection?: 'increase' | 'decrease';
  // Transferencia interna entre miembros de KUX
  esTransferenciaInterna?: boolean;
  perfilOrigenId?: string;
  perfilDestinoId?: string;
  // Importación histórica desde configuración de tarjeta (evita duplicar cuotas ya pagadas en el saldo)
  isHistoricalImport?: boolean;
  historicalBalanceImpactMXN?: number;
  createdAt: string;
}

export interface InstallmentEntry {
  installmentNumber: number;
  dueDate: string; // YYYY-MM-DD
  amountMXN: number;
  principalMXN: number;
  interestMXN: number;
  status: 'paid' | 'pending';
  paidDate?: string;
}

export interface InstallmentPlan {
  id: string;
  ownerId?: string;
  transactionId: string;
  accountId: string; // credit card ID
  description: string;
  merchant: string;
  kind: 'msi' | 'deferred_interest' | 'deferred_fee' | 'one_time_deferred';
  isPreExistingInitial?: boolean;
  originalAmountMXN: number;
  totalFinancialCostMXN: number;
  totalPayableMXN: number;
  monthlyPaymentMXN: number;
  totalMonths: number;
  annualInterestRate: number;
  openingFeeMXN: number;
  feeBaseMXN?: number;
  feeIvaPct?: number;
  feeIVAMXN?: number;
  purchaseDate: string;
  firstChargeDate: string;
  lastChargeDate?: string;
  payUntilDate?: string;
  payUntilLabel?: string;
  promoSummary?: string;
  expectedBenefitMXN?: number;
  entries: InstallmentEntry[];
}

export interface Category {
  id: string;
  name: string;
  type: 'income' | 'expense' | 'both';
  isEssential: boolean;
  color: string;
}

// ==========================================
// ADVANCED FINANCIAL AUTOMATIONS & HOLIDAYS
// ==========================================

export type AutomationKind =
  | 'payroll'
  | 'recurring_income'
  | 'rent'
  | 'utilities'
  | 'tuition'
  | 'insurance'
  | 'subscription'
  | 'loan'
  | 'card_payment'
  | 'investment_contribution'
  | 'scheduled_savings'
  | 'custom_expense';

export type AutomationFrequency =
  | 'daily'
  | 'weekly'
  | 'every_14_days'
  | 'biweekly_15_last'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'custom';

export type BusinessDayRule =
  | 'exact'
  | 'previous_business_day'
  | 'next_business_day';

export type OccurrenceStatus =
  | 'scheduled'
  | 'pending'
  | 'confirmed'
  | 'skipped'
  | 'failed';

export interface HolidayEntry {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  official: boolean;
  active: boolean;
}

export interface AutomationRule {
  id: string;
  ownerId?: string;
  name: string;
  kind: AutomationKind;
  type: 'income' | 'expense' | 'transfer' | 'card_payment' | 'investment';
  amountOriginal: number;
  currency: CurrencyCode;
  categoryId: string;
  accountId: string;
  toAccountId?: string;
  frequency: AutomationFrequency;
  customIntervalValue?: number; // e.g., every 10 days or every 4 months
  customIntervalUnit?: 'days' | 'months';
  dayOfMonth: number;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD optional
  nextRunDate: string; // YYYY-MM-DD
  businessDayRule: BusinessDayRule;
  dependsOnRuleId?: string;
  autoTriggerOnParentConfirm?: boolean;
  requireSufficientBalance?: boolean;
  active: boolean;
  merchant: string;
  paymentMethod: string;
  notes: string;
  lastRunDate?: string;
}

export interface AutomationOccurrence {
  id: string; // deterministic idempotency key: `${ruleId}::${originalDate}`
  ruleId: string;
  originalDate: string; // YYYY-MM-DD (immutable schedule identity)
  effectiveDate: string; // YYYY-MM-DD (after business-day adjustment or single-occurrence move)
  isOverriddenDate?: boolean;
  status: OccurrenceStatus;
  transactionId?: string;
  amountOriginal: number;
  currency: CurrencyCode;
  amountMXN: number;
  confirmedAt?: string;
  failureReason?: string;
  notes?: string;
}

export type PeriodMode = 'monthly' | 'annual';

export interface AppSettings {
  theme: 'dark' | 'light';
  selectedYear: number;
  selectedMonth: number; // 0 (Enero) - 11 (Diciembre)
  periodMode: PeriodMode;
  defaultCurrency: CurrencyCode;
  activeProfileId?: string;
  viewScope?: ViewScope;
  requireLockOnStart?: boolean;
  webNotificationsEnabled?: boolean;
}

export type PhysicalAssetType = 'real_estate' | 'land' | 'vehicle' | 'equipment' | 'other';

export interface PhysicalAsset {
  id: string;
  ownerId?: string;
  name: string;
  assetType: PhysicalAssetType;
  estimatedValueMXN: number;
  valuationDate: string; // YYYY-MM-DD
  hasAssociatedDebt: boolean;
  linkedDebtAccountId?: string; // optional link to an existing LoanAccount or CreditAccount
  associatedDebtMXN?: number; // manual pending balance if not linked to an account
  notes?: string;
  createdAt: string;
}

export interface FinanceDatabase {
  version: number;
  updatedAt: string;
  profiles: FamilyProfile[];
  circleLinks: CircleLink[];
  transferNotices: TransferNotice[];
  splitBills: SplitBill[];
  accounts: Account[];
  transactions: Transaction[];
  installmentPlans: InstallmentPlan[];
  physicalAssets: PhysicalAsset[];
  categories: Category[];
  automations: AutomationRule[];
  automationOccurrences: AutomationOccurrence[];
  holidays: HolidayEntry[];
  bankPromotions: BankPromotion[];
  exchangeRates: Record<CurrencyCode, number>;
  settings: AppSettings;
}

export type NavigationRoute =
  | 'dashboard'
  | 'transactions'
  | 'splits'
  | 'accounts'
  | 'installments'
  | 'automations'
  | 'projections'
  | 'investments'
  | 'assets'
  | 'calendar'
  | 'excel'
  | 'assistant'
  | 'profiles';
