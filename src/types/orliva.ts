export type Language = 'en' | 'bn';

export type AdminRole =
  | 'super_admin'
  | 'order_manager'
  | 'inventory_manager'
  | 'accountant'
  | 'customer_support';

export type AdminPermission =
  | 'view_dashboard'
  | 'manage_inventory'
  | 'manage_orders'
  | 'manage_customers'
  | 'manage_verification'
  | 'manage_couriers'
  | 'manage_payments'
  | 'manage_accounting'
  | 'manage_suppliers'
  | 'manage_marketing'
  | 'manage_reports'
  | 'manage_website'
  | 'manage_landing_page'
  | 'manage_notifications'
  | 'manage_settings_credentials'
  | 'manage_roles_audit';

export const PRODUCT_CATEGORIES = [
  'Skincare',
  'Haircare',
  'Makeup & Cosmetics',
  'Face Wash & Cleanser',
  'Moisturizer & Sunscreen',
  'Serum & Toner',
  'Hair Oil & Shampoo',
  'Body Care',
  'Beauty Accessories',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number] | (string & {});

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  imageUrl: string;
  description: string;
  subcategories: string[];
  active: boolean;
  showOnHomepage: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVariant {
  id: string;
  size?: string;
  color?: string;
  sku?: string;
  stock: number;
  priceOverride?: number;
}

export type TranslationStatus =
  | 'not_translated'
  | 'translation_generated'
  | 'needs_review'
  | 'approved';

export interface LocalizedText {
  en: string;
  bn: string;
}

export interface ProductUsageDetail {
  howToUse: string;
  whenToUse?: string;
  recommendedFrequency?: string;
  importantNotes?: string;
}

export interface LocalizedUsageInstructions {
  en: ProductUsageDetail;
  bn: ProductUsageDetail;
}

export interface ProductSuitability {
  skinType?: string;
  skinTypeBn?: string;
  hairType?: string;
  hairTypeBn?: string;
  purpose?: string;
  purposeBn?: string;
  texture?: string;
  textureBn?: string;
}

export interface ProductResearchSource {
  title: string;
  url: string;
}

export interface ProductResearchMatchCandidate {
  id: string;
  brand: string;
  productName: string;
  variant?: string;
  category?: string;
  size?: string;
  reason?: string;
}

export interface ProductResearchMeta {
  identifiedBrand: string;
  identifiedProduct: string;
  detectedVariant?: string;
  manufacturer?: string;
  detectedCategory?: string;
  detectedSize?: string;
  brandCountryOfOrigin?: string;
  countryOfManufacture?: string;
  countryVerificationStatus?: 'verified' | 'unverified' | 'brand_origin_only';
  ingredientsVerificationStatus?: 'verified' | 'partial' | 'unverified';
  researchConfidence: 'high' | 'medium' | 'low';
  verificationStatus: 'verified' | 'needs_review' | 'unverified';
  identityStatus: 'verified' | 'ambiguous_matches' | 'mismatch' | 'unclear_image';
  mismatchWarning?: string;
  unclearImageReason?: string;
  possibleMatches?: ProductResearchMatchCandidate[];
  confirmedFacts?: string[];
  unverifiedFields?: string[];
  sourceUrls: ProductResearchSource[];
  searchQueries?: string[];
  visionSummary?: string;
  visionModel: string;
  searchIntegration: string;
  searchStatus?: 'google_search_grounded' | 'public_web_fallback' | 'vision_only_search_failed';
  searchWarning?: string;
  imageSourceKind?: 'firebase_storage' | 'data_uri' | 'remote_https' | 'local_asset';
  researchedAt: string;
  fingerprint: string;
  approvedByAdmin?: boolean;
  approvedAt?: string;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  nameBn: string;
  nameI18n?: LocalizedText;
  title?: string;
  titleBn?: string;
  titleI18n?: LocalizedText;
  tags?: string[];
  tagsBn?: string[];
  tagsI18n?: {
    en: string[];
    bn: string[];
  };
  brand: string;
  category: ProductCategory;
  productType?: string;
  regularPrice: number;
  sellingPrice: number;
  discountPrice?: number;
  purchasePrice: number;
  currentStock: number;
  minStockAlert: number;
  variants?: ProductVariant[];
  supplierName: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  imageUrl: string;
  mainImageUrl?: string;
  gallery?: string[];
  galleryImageUrls?: string[];
  imageStoragePath?: string;
  imageUpdatedAt?: string;
  shortDescription?: string;
  shortDescriptionBn?: string;
  shortDescriptionI18n?: LocalizedText;
  description: string;
  descriptionBn: string;
  descriptionI18n?: LocalizedText;
  aboutProduct?: string;
  aboutProductBn?: string;
  aboutProductI18n?: LocalizedText;
  ingredients: string;
  ingredientsBn?: string;
  ingredientsI18n?: LocalizedText;
  ingredientBenefits?: string;
  ingredientBenefitsBn?: string;
  ingredientBenefitsI18n?: LocalizedText;
  benefits: string;
  benefitsBn?: string;
  benefitsI18n?: LocalizedText;
  benefitsList?: {
    en: string[];
    bn: string[];
  };
  features?: string;
  featuresBn?: string;
  featuresI18n?: LocalizedText;
  featuresList?: {
    en: string[];
    bn: string[];
  };
  howToUse: string;
  howToUseBn?: string;
  importantNotes?: string;
  importantNotesBn?: string;
  importantNotesI18n?: LocalizedText;
  whyChooseThis?: string;
  whyChooseThisBn?: string;
  whyChooseThisI18n?: LocalizedText;
  usageInstructions?: LocalizedUsageInstructions;
  suitability?: ProductSuitability;
  researchMeta?: ProductResearchMeta;
  size: string;
  countryOfOrigin: string;
  rating: number;
  reviewCount: number;
  featured: boolean;
  bestSeller: boolean;
  newArrival: boolean;
  trending: boolean;
  seoTitle?: string;
  seoDescription?: string;
  seoSummary?: LocalizedText;
  slug?: string;
  translationStatus?: TranslationStatus;
  translationUpdatedAt?: string;
  englishContentUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'stock_in'
  | 'order_deduction'
  | 'cancel_restore'
  | 'return_restore'
  | 'adjustment';

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  unitPurchasePrice?: number;
  batchNumber?: string;
  supplierName?: string;
  orderId?: string;
  reason: string;
  performedBy: string;
  createdAt: string;
}

export type OrderStatus =
  | 'awaiting_payment'
  | 'awaiting_payment_verification'
  | 'payment_failed'
  | 'new'
  | 'confirmed'
  | 'processing'
  | 'ready_to_ship'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type DeliveryMethod = 'inside_dhaka' | 'outside_dhaka' | 'express_dhaka';

export type PaymentMethod =
  | 'cod'
  | 'bkash'
  | 'nagad'
  | 'card'
  | 'internet_banking'
  | 'mfs_other'
  | 'online_gateway';

export type PaymentGatewayId = 'bkash' | 'nagad' | 'sslcommerz' | 'cod';

export type PaymentPurpose = 'ADVANCE_DELIVERY_CHARGE' | 'FULL_ORDER_PAYMENT';

export type AdvancePaymentStatus =
  | 'unpaid'
  | 'pending_verification'
  | 'paid'
  | 'rejected';

export type PaymentStatus =
  | 'pending'
  | 'pending_verification'
  | 'initiated'
  | 'processing'
  | 'paid'
  | 'partially_paid'
  | 'failed'
  | 'rejected'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'unpaid'
  | 'partial';

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  nameBn?: string;
  title?: string;
  titleBn?: string;
  brand: string;
  imageUrl: string;
  quantity: number;
  unitPrice: number;
  unitPurchasePrice: number;
  lineTotal: number;
}

export interface OrderActivity {
  timestamp: string;
  actor: string;
  action: string;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  customerId: string;
  customerName: string;
  phone: string;
  altPhone?: string;
  district: string;
  upazila: string;
  address: string;
  deliveryMethod: DeliveryMethod;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentPurpose?: PaymentPurpose;
  advancePaymentRequired?: boolean;
  requiredAdvanceAmount?: number;
  advancePaymentStatus?: AdvancePaymentStatus;
  advancePaidAmount?: number;
  remainingCODAmount?: number;
  paymentId?: string;
  paymentSubmissionId?: string;
  merchantInvoice?: string;
  gatewayName?: PaymentGatewayId;
  verifiedTransactionId?: string;
  paidAt?: string;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  totalAmount: number;
  cogsTotal: number;
  couponCode?: string;
  courierName?: 'pathao' | 'steadfast' | 'redx' | 'paperfly';
  courierTrackingId?: string;
  courierStatus?: string;
  courierMode?: 'live' | 'demo' | 'simulation';
  stockDeducted?: boolean;
  stockReserved?: boolean;
  stockFinalized?: boolean;
  orderNotes?: string;
  items: OrderItem[];
  activityLog: OrderActivity[];
  createdAt: string;
  updatedAt: string;
}

export type CustomerType = 'new' | 'regular' | 'vip' | 'repeat' | 'high_risk' | 'blocked';

export interface Customer {
  id: string;
  userId?: string;
  fullName: string;
  phone: string;
  altPhone?: string;
  email?: string;
  address: string;
  district: string;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  totalSpending: number;
  customerType: CustomerType;
  manualRiskNote?: string;
  blocked?: boolean;
  blockedReason?: string;
  blockedAt?: string;
  firstPurchaseDate: string;
  lastPurchaseDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationCode {
  id: string;
  code: string;
  productId: string;
  productName: string;
  productImage: string;
  sku: string;
  batchNumber: string;
  scanCount: number;
  flaggedSuspicious: boolean;
  firstScannedAt?: string;
  lastScannedAt?: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  companyName: string;
  phone: string;
  address: string;
  productsSupplied: string;
  totalPurchaseAmount: number;
  outstandingPayment: number;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber?: string;
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  paidAmount: number;
  dueAmount?: number;
  batchNumber: string;
  status: 'pending' | 'partial' | 'paid';
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus | 'reconciled';
  transactionId?: string;
  courierSettlementRef?: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'product_purchase'
  | 'advertising'
  | 'courier'
  | 'packaging'
  | 'refunds'
  | 'operations'
  | 'other';

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  finalized: boolean;
  date: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: 'percentage' | 'fixed' | 'free_delivery';
  value: number;
  minOrderAmount: number;
  active: boolean;
  usageCount: number;
  expiresAt?: string;
  createdAt: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  approved: boolean;
  createdAt: string;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  orderNumber: string;
  userId: string;
  type: 'return' | 'exchange';
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'completed';
  createdAt: string;
}

export interface FooterSocialLink {
  platform: 'facebook' | 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'linkedin';
  url: string;
  enabled: boolean;
  displayOrder: number;
}

export interface FooterCollectionLink {
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  displayOrder: number;
}

export interface FooterServiceClientLink {
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  displayOrder: number;
}

export interface HeroSlide {
  id: string;
  imageUrl: string;
  title?: string;
  subtitle?: string;
  offerLabel?: string;
  ctaText?: string;
  ctaUrl?: string;
  enabled: boolean;
  displayOrder: number;
}

export interface HeroSlideshowSettings {
  autoplay: boolean;
  duration: number;
  transitionEffect: 'fade' | 'slide';
  showArrows: boolean;
  showDots: boolean;
  pauseOnHover: boolean;
  loop: boolean;
}

export interface HeroVideoSettings {
  videoUrl: string;
  posterUrl: string;
  title?: string;
  description?: string;
  autoplay: boolean;
  muted: boolean;
  loop: boolean;
  controls: boolean;
  enabled: boolean;
}

export interface HeroOfferSettings {
  enabled: boolean;
  label: string;
  heading: string;
  description: string;
  ctaText: string;
  ctaUrl: string;
  discountText?: string;
}

export type CampaignType =
  | 'special_offer'
  | 'new_arrival'
  | 'best_seller'
  | 'product_highlight'
  | 'customer_review'
  | 'upcoming_product'
  | 'seasonal'
  | 'brand_awareness';

export type CampaignMediaType = 'image' | 'video' | 'slideshow';

export type CampaignStatus = 'draft' | 'scheduled' | 'published' | 'paused' | 'expired';

export type CampaignPriority = 'high' | 'normal' | 'low';

export interface CampaignProductHighlightData {
  productId: string;
  productName: string;
  productImage: string;
  productPrice: number;
  productRegularPrice?: number;
  productCategory?: string;
  productUrl: string;
}

export interface CampaignCustomerReviewData {
  reviewerName: string;
  reviewerLocation?: string;
  rating: number;
  comment: string;
  reviewerAvatar?: string;
  verifiedBuyer?: boolean;
}

export interface CampaignUpcomingProductData {
  productName: string;
  previewImage: string;
  expectedLaunchDate: string;
  shortDescription: string;
  comingSoonLabel?: string;
  notifyEnabled?: boolean;
}

export interface HomepageCampaign {
  id: string;
  campaignName: string;
  campaignType: CampaignType;
  mediaType: CampaignMediaType;
  imageUrl?: string;
  galleryImageUrls?: string[];
  videoUrl?: string;
  mobileVideoUrl?: string;
  posterUrl?: string;
  title: string;
  description: string;
  offerLabel?: string;
  discountText?: string;
  ctaText?: string;
  ctaUrl?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  displayOrder: number;
  priority: CampaignPriority;
  status: CampaignStatus;
  productHighlight?: CampaignProductHighlightData;
  customerReview?: CampaignCustomerReviewData;
  upcomingProduct?: CampaignUpcomingProductData;
  videoSettings?: {
    autoplay: boolean;
    muted: boolean;
    loop: boolean;
    showControls: boolean;
  };
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
}

export type HomepageHeroDisplayMode = 'slideshow' | 'video' | 'mixed_campaigns' | 'disabled';

export interface HomepageAdvertisingSettings {
  activeDisplayMode: HomepageHeroDisplayMode;
  slideshowAutoplay: boolean;
  slideshowDuration: number;
  transitionEffect: 'fade' | 'slide';
  showNavigationArrows: boolean;
  showPaginationDots: boolean;
  pauseOnHover: boolean;
  loopSlideshow: boolean;
  offerOverlayCard: HeroOfferSettings;
  updatedAt?: string;
  updatedBy?: string;
}

export type HomepagePromoSlotId = 'campaign_01' | 'campaign_02' | 'campaign_03';
export type PromoImageFit = 'cover' | 'contain' | 'fill';
export type PromoLinkType = 'none' | 'product' | 'category' | 'custom';
export type PromoSlotStatus = 'published' | 'draft' | 'disabled';

export interface HomepagePromoSlide {
  id: string;
  imageUrl: string;
  altText?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  linkType?: PromoLinkType;
  productId?: string;
  categorySlug?: string;
  customUrl?: string;
  displayOrder: number;
}

export interface HomepagePromoSlideshowSettings {
  autoplay: boolean;
  intervalSeconds: number;
  transitionEffect: 'fade' | 'slide';
  showArrows: boolean;
  showDots: boolean;
  pauseOnHover: boolean;
  loop: boolean;
}

export interface HomepagePromoAdSettings {
  title: string;
  subtitle: string;
  discountBadge: string;
  offerPercentage: string;
  ctaText: string;
  showText: boolean;
  showCta: boolean;
  imageOnlyMode: boolean;
  linkType: PromoLinkType;
  productId?: string;
  categorySlug?: string;
  customUrl?: string;
}

export interface HomepagePromoSchedule {
  startDateTime?: string;
  endDateTime?: string;
}

export interface HomepagePromoSlotSnapshot {
  id: HomepagePromoSlotId;
  slotId: HomepagePromoSlotId;
  campaignName: string;
  active: boolean;
  status: PromoSlotStatus;
  displayMode: 'single' | 'slideshow';
  slides: HomepagePromoSlide[];
  slideshowSettings: HomepagePromoSlideshowSettings;
  imageFit: PromoImageFit;
  adSettings: HomepagePromoAdSettings;
  schedule: HomepagePromoSchedule;
  publishedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface HomepagePromoSlotConfig extends HomepagePromoSlotSnapshot {
  publishedSnapshot?: HomepagePromoSlotSnapshot | null;
}

export interface StoreSettings {
  id: string;
  heroTitle: string;
  heroSubtitle: string;
  announcement: string;
  flashSaleActive: boolean;
  flashSaleLabel: string;
  seoTitle: string;
  seoDescription: string;

  heroMediaType?: 'slideshow' | 'video' | 'disabled';
  heroSlides?: HeroSlide[];
  heroSlideshowSettings?: HeroSlideshowSettings;
  heroVideo?: HeroVideoSettings;
  heroOffer?: HeroOfferSettings;
  advertisingSettings?: HomepageAdvertisingSettings;
  homepageCampaigns?: HomepageCampaign[];
  homepagePromoSlots?: Record<HomepagePromoSlotId, HomepagePromoSlotConfig>;

  // Footer & Branding Settings
  brandName: string;
  brandDescription: string;
  footerTagline: string;

  // Contact Info
  phone: string;
  phoneEnabled: boolean;
  whatsapp: string;
  whatsappEnabled: boolean;
  supportEmail: string;
  supportEmailEnabled: boolean;
  businessGmail: string;
  businessGmailEnabled: boolean;
  customerSupportEmail: string;
  customerSupportEmailEnabled: boolean;

  // Address
  addressLine1: string;
  addressLine2: string;
  area: string;
  city: string;
  postalCode: string;
  country: string;

  // Delivery & COD Advance Payment Configuration
  insideDhakaDeliveryCharge?: number;
  outsideDhakaDeliveryCharge?: number;
  expressDhakaDeliveryCharge?: number;
  codAdvancePaymentRequired?: boolean;
  codAdvanceNumber?: string;
  codAdvanceInstruction?: string;

  // Order Notifications (Sound & Telegram Bot API — secrets are server-only)
  telegramAlertsEnabled?: boolean;
  adminTelegramChatId?: string;
  telegramBotTokenConfigured?: boolean;
  telegramBotTokenMasked?: string;
  adminSoundEnabled?: boolean;
  adminSoundVolume?: number;

  googleMapsUrl: string;

  // Social Links
  socialLinks: FooterSocialLink[];

  // Collections & Services
  collections: FooterCollectionLink[];
  clientServices: FooterServiceClientLink[];

  // Newsletter
  newsletterHeading: string;
  newsletterSubtitle: string;
  newsletterPlaceholder: string;
  newsletterButtonText: string;
  newsletterEnabled: boolean;

  // Copyright
  copyrightText: string;
  copyrightYear: string;
  copyrightBrand: string;
  currencyDisplay: string;
  paymentMethodsText: string;

  // Floating Contact Widget & Multi-Channel Support Settings
  floatingContactWidgetEnabled?: boolean;
  contactWidgetHeading?: string;
  contactWidgetWelcomeMessage?: string;
  bubblePosition?: 'bottom-right' | 'bottom-left';
  bubbleSize?: 'normal' | 'large';
  showContactLabels?: boolean;
  mobileVisibility?: boolean;
  desktopVisibility?: boolean;
  widgetTheme?: 'emerald' | 'gold' | 'lavender';
  whatsappCountryCode?: string;
  whatsappGreeting?: string;
  messengerEnabled?: boolean;
  facebookPageName?: string;
  messengerUrl?: string;
  emailEnabled?: boolean;
  defaultEmailSubject?: string;

  // Website Management & CMS Pages
  logoUrl?: string;
  faviconUrl?: string;
  aboutUsContent?: string;
  privacyPolicyContent?: string;
  termsContent?: string;
  refundPolicyContent?: string;
  websiteFaqs?: WebsiteFaqItem[];
  currencyCode?: string;
  currencySymbol?: string;
  freeDeliveryThreshold?: number;
  invoiceSettings?: InvoiceSettings;
  notificationEvents?: Record<NotificationEventKey, boolean>;

  updatedAt: string;
}

export interface WebsiteFaqItem {
  id: string;
  question: string;
  answer: string;
  enabled: boolean;
  displayOrder: number;
}

export interface InvoiceSettings {
  companyName: string;
  address: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  footerNote: string;
  logoUrl?: string;
}

export type NotificationEventKey =
  | 'new_order'
  | 'new_customer'
  | 'payment_received'
  | 'payment_verification'
  | 'low_stock'
  | 'cancelled_order'
  | 'delivered_order';

export interface NotificationPreferences {
  soundEnabled: boolean;
  soundVolume: number;
  telegramEnabled: boolean;
  events: Record<NotificationEventKey, boolean>;
  updatedAt?: string;
}

export interface AdminNotificationItem {
  id: string;
  eventType: NotificationEventKey;
  title: string;
  message: string;
  targetModule: string;
  targetSubmenu?: string;
  entityId?: string;
  read: boolean;
  createdAt: string;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  name?: string;
  source: string;
  subscribedAt: string;
}

export interface LoginHistoryRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: 'success' | 'denied' | '2fa_failed' | 'revoked';
  provider?: string;
  twoFactorUsed?: boolean;
  ipAddress?: string;
  eventType?: string;
  userAgent?: string;
  createdAt: string;
}

export interface LandingHeroConfig {
  enabled: boolean;
  badgeText: string;
  heading: string;
  subheading: string;
  description: string;
  primaryButtonText: string;
  primaryButtonLink: string;
  secondaryButtonText: string;
  secondaryButtonLink: string;
  heroImageUrl: string;
  mobileHeroImageUrl?: string;
}

export interface LandingBannerItem {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  buttonText: string;
  buttonLink: string;
  enabled: boolean;
  displayOrder: number;
}

export interface LandingContentSection {
  id: string;
  type: 'content' | 'promo' | 'cta' | 'trust' | 'testimonial';
  title: string;
  subtitle: string;
  description: string;
  imageUrl?: string;
  buttonText?: string;
  buttonLink?: string;
  backgroundColor?: string;
  enabled: boolean;
  displayOrder: number;
}

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
  enabled: boolean;
  displayOrder: number;
}

export interface LandingPageData {
  hero: LandingHeroConfig;
  banners: LandingBannerItem[];
  sections: LandingContentSection[];
  featuredSection: {
    enabled: boolean;
    title: string;
    subtitle: string;
    productIds: string[];
  };
  categorySection: {
    enabled: boolean;
    title: string;
    subtitle: string;
    categoryIds: string[];
  };
  promoSection: {
    enabled: boolean;
    badge: string;
    heading: string;
    description: string;
    imageUrl: string;
    ctaText: string;
    ctaLink: string;
  };
  ctaSection: {
    enabled: boolean;
    heading: string;
    description: string;
    buttonText: string;
    buttonLink: string;
  };
  faqSection: {
    enabled: boolean;
    title: string;
    items: LandingFaqItem[];
  };
  seo: {
    title: string;
    description: string;
    keywords?: string;
  };
  settings: {
    enableFloatingCta: boolean;
    showUrgencyBanner: boolean;
    urgencyText: string;
    customSlug: string;
  };
}

export interface LandingPageConfig {
  id: string;
  status: 'draft' | 'published';
  draft: LandingPageData;
  published?: LandingPageData | null;
  updatedAt: string;
  publishedAt?: string;
  updatedBy?: string;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  twoFactorEnabled?: boolean;
  updatedAt?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetCollection: string;
  targetId: string;
  details?: string;
  createdAt: string;
}

export interface SavedAddress {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  district: string;
  upazila: string;
  address: string;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export type DateFilterPreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'last90'
  | 'all'
  | 'custom';

export type CourierCarrier = 'pathao' | 'steadfast' | 'redx' | 'paperfly';

export interface CarrierOperationalPreference {
  enabled: boolean;
  defaultWeightKg: number;
  storeIdLabel: string;
  defaultNote: string;
}

export interface CourierOperationalSettings {
  defaultCarrier: CourierCarrier;
  pickupStoreName: string;
  pickupPhone: string;
  pickupAddress: string;
  autoMarkCodPaidOnDelivery: boolean;
  autoRestoreStockOnReturn: boolean;
  carriers: Record<CourierCarrier, CarrierOperationalPreference>;
}

export interface PaymentVerificationLog {
  timestamp: string;
  source: 'initiate' | 'callback' | 'ipn' | 'server_verify' | 'cancel' | 'expiry' | 'manual_reconcile';
  outcome: 'info' | 'verified' | 'rejected' | 'flagged';
  message: string;
  gatewayStatus?: string;
  reportedAmount?: number;
  reportedCurrency?: string;
}

export interface PaymentTransaction {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  userId?: string;
  gatewayName: PaymentGatewayId;
  method: PaymentMethod;
  merchantInvoice: string;
  transactionId?: string;
  gatewayReference?: string;
  requestedAmount: number;
  verifiedAmount?: number;
  currency: 'BDT';
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  mode: 'sandbox' | 'production' | 'cod';
  gatewayResponse?: Record<string, unknown>;
  verificationLogs: PaymentVerificationLog[];
  flaggedForInvestigation?: boolean;
  investigationReason?: string;
  reconciledManually?: boolean;
  reconciledBy?: string;
  reconciliationReason?: string;
  settlementRef?: string;
  initiatedAt: string;
  completedAt?: string;
  verifiedAt?: string;
  expiresAt?: string;
  updatedAt: string;
}

export interface PaymentGatewaySettingItem {
  id: PaymentGatewayId;
  gatewayName: string;
  enabled: boolean;
  mode: 'sandbox' | 'production';
  merchantIdLabel: string;
  supportedMethods: PaymentMethod[];
  callbackUrl: string;
  webhookUrl: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PaymentGatewaySettings {
  gateways: Record<PaymentGatewayId, PaymentGatewaySettingItem>;
  updatedAt: string;
}

export interface PaymentGatewayRuntimeStatus {
  id: PaymentGatewayId;
  name: string;
  configured: boolean;
  enabled: boolean;
  mode: 'sandbox' | 'production';
  statusLabel: 'Configured' | 'Payment Gateway Not Configured' | 'Cash on Delivery Active';
  requiredKeys: string[];
  missingKeys: string[];
  merchantIdMasked?: string;
  supportedMethods: PaymentMethod[];
  callbackUrl: string;
  webhookUrl: string;
  baseUrl?: string;
  docsUrl?: string;
}

export interface IntegrationStatusResponse {
  couriers: Array<{
    id: CourierCarrier;
    name: string;
    configured: boolean;
    mode: 'live' | 'simulation';
    requiredKeys: string[];
    missingKeys: string[];
    baseUrl: string;
    docsUrl: string;
  }>;
  payments: PaymentGatewayRuntimeStatus[];
}

// --- Manual Mobile Payment Collection System (bKash / Nagad Personal & Merchant + Super Admin Verification) ---

export type ManualPaymentMethodId = 'bkash' | 'nagad';

export type BkashAccountType = 'personal' | 'personal_retail' | 'merchant';
export type NagadAccountType = 'personal' | 'merchant';
export type ManualAccountType = BkashAccountType | NagadAccountType;

export interface ManualPaymentMethodConfig {
  id: ManualPaymentMethodId;
  enabled: boolean;
  receivingNumber: string;
  accountType: ManualAccountType;
  instruction: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ManualPaymentSettings {
  bkash: ManualPaymentMethodConfig;
  nagad: ManualPaymentMethodConfig;
  codEnabled: boolean;
  codAdvanceNumber?: string;
  updatedAt: string;
}

export type PaymentSubmissionStatus = 'pending_verification' | 'paid' | 'rejected';

export interface PaymentSubmission {
  paymentSubmissionId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  userId?: string;
  customerName: string;
  customerPhone?: string;
  paymentMethod: ManualPaymentMethodId;
  paymentPurpose?: PaymentPurpose;
  deliveryMethod?: DeliveryMethod;
  senderNumber: string;
  receivingNumber: string;
  transactionId: string;
  normalizedTransactionId: string;
  submittedAmount: number;
  requiredAmount?: number;
  requiredAdvanceAmount?: number;
  remainingCODAmount?: number;
  orderAmount: number;
  currency: 'BDT';
  screenshotUrl?: string;
  paymentStatus: PaymentSubmissionStatus;
  orderStatus: OrderStatus;
  submittedAt: string;
  verifiedBy?: string;
  verifiedByEmail?: string;
  verifiedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  inventoryFinalized?: boolean;
  updatedAt: string;
}

export interface PaymentVerificationRecord {
  id: string;
  paymentSubmissionId: string;
  orderId: string;
  orderNumber: string;
  paymentMethod: ManualPaymentMethodId;
  paymentPurpose?: PaymentPurpose;
  transactionId: string;
  normalizedTransactionId: string;
  senderNumber: string;
  receivingNumber: string;
  submittedAmount: number;
  requiredAmount?: number;
  remainingCODAmount?: number;
  orderAmount: number;
  decision: 'verified' | 'rejected';
  verifiedBy: string;
  verifiedByEmail?: string;
  adminConfirmedActualReceipt: boolean;
  note?: string;
  rejectionReason?: string;
  createdAt: string;
}

export type TelegramNotificationStatus = 'pending' | 'sent' | 'failed';

export interface TelegramNotificationRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  chatIdMasked: string;
  sentAt: string;
  telegramMessageId?: number | string;
  status: TelegramNotificationStatus;
  errorMessage?: string;
  kind?: 'test' | 'order';
}

// --- Admin Account & Security Settings (2FA, Sessions, Security Alerts, Hosting Migration) ---

export interface AdminSessionRecord {
  sessionId: string;
  uid: string;
  email: string;
  role: AdminRole;
  provider: string;
  deviceLabel: string;
  browser: string;
  os: string;
  ipAddress: string;
  hostOrigin: string;
  twoFactorVerified: boolean;
  revoked: boolean;
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent?: boolean;
}

export interface AdminTwoFactorStatus {
  enabled: boolean;
  method: 'totp' | 'none';
  enrolledAt?: string;
  lastVerifiedAt?: string;
  recoveryCodesRemaining: number;
  pendingSetup?: boolean;
}

export interface AdminSecurityNotificationPrefs {
  emailChanged: boolean;
  passwordChanged: boolean;
  twoFactorChanged: boolean;
  newLogin: boolean;
  failedLogin: boolean;
  sessionsRevoked: boolean;
  providerChanged: boolean;
  deliverViaTelegram: boolean;
  updatedAt: string;
}

export interface HostingMigrationEnvCheck {
  key: string;
  category: 'Core' | 'Security' | 'Telegram' | 'AI' | 'Payments' | 'Couriers';
  configured: boolean;
  requiredForProduction: boolean;
  description: string;
}

export interface HostingMigrationReadiness {
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  authDomain: string;
  currentHost: string;
  uidRoleVerified: boolean;
  uidRoleSource: 'firestore_uid' | 'bootstrap_fallback' | 'none';
  activeRole: AdminRole | 'none';
  envChecks: HostingMigrationEnvCheck[];
  authorizedDomainsChecklist: string[];
  generatedAt: string;
}

export interface AdminSecurityStatusPayload {
  uid: string;
  email: string;
  role: AdminRole;
  uidRoleVerified: boolean;
  uidRoleSource: 'firestore_uid' | 'bootstrap_fallback';
  twoFactor: AdminTwoFactorStatus;
  sessions: AdminSessionRecord[];
  notificationPrefs: AdminSecurityNotificationPrefs;
  migration: HostingMigrationReadiness;
}


