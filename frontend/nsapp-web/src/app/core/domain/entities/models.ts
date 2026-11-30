export type UserRoleType = 'SEEKER' | 'PROVIDER';
export type PaymentMode = 'IN_APP' | 'ON_SITE';
export type DistanceUnit = 'MILES' | 'KM';

export interface UserAccount {
  id: string;
  email: string;
  isActive: boolean;
  isVerified: boolean;
  isStaff?: boolean;
  isSuperuser?: boolean;
  suspensionReason?: string;
  createdAt?: string;
}

export interface PerformanceBadge {
  id?: string;
  name: string;
  badgeType?: string;
  icon?: string;
  description?: string;
}

export interface PortfolioItem {
  id: string;
  profileId?: string;
  imageUrl: string;
  description?: string;
  tags?: string[];
  createdAt?: string;
}

export interface ServicePackage {
  id?: string;
  profileId?: string;
  name: string;
  price: number;
  description?: string;
  deliveryTime?: number;
  revisions?: number;
  features?: string[];
}

export interface Profile {
  id: string;
  userId: string;
  user?: UserAccount;
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
  service?: string;
  country?: string;
  state?: string;
  zipCode?: string;
  gender?: string;
  countryCode?: string;
  phone?: string;
  city?: string;
  address?: string;
  profilePictureUrl?: string;
  userType: UserRoleType;
  latitude?: number | null;
  longitude?: number | null;
  averageRating: number;
  totalReviews: number;
  bio?: string;
  catalogServiceId?: string;
  catalogServiceName?: string;
  catalogServiceIds: string[];
  catalogServiceNames: string[];
  maxCatalogServices?: number;
  isIdentityVerified: boolean;
  isOnline?: boolean;
  lastSeen?: string;
  subscriptionTier?: string;
  subscriptionInterval?: string;
  preferredPaymentMode: PaymentMode;
  streakCount?: number;
  xp?: number;
  level?: number;
  neighborScore?: number;
  searchRadiusKm: number;
  distanceUnit: DistanceUnit;
  providerType?: string;
  serviceLocation?: string;
  availability?: string;
  specialties?: string[];
  qualifications?: string;
  emailNotificationsEnabled: boolean;
  pushNotificationsEnabled: boolean;
  portfolioItems: PortfolioItem[];
  servicePackages: ServicePackage[];
  performanceBadges: PerformanceBadge[];
  matchScore?: number;
  matchPercentage?: number;
  matchReason?: string;
  positiveReviewRatio?: number;
  reviewSentimentBadge?: string;
  praiseBadges?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthSession {
  access: string;
  refresh?: string;
  user?: UserAccount;
  profile?: Profile;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  services?: CatalogService[];
}

export interface CatalogService {
  id: string;
  categoryId?: string;
  categoryName?: string;
  name: string;
  description?: string;
  basePrice?: number;
  specialties?: string[];
  defaultServiceLocation?: string;
}

export interface AboutInfo {
  id?: string;
  userId?: string;
  name?: string;
  address?: string;
  countryCode?: string;
  specification?: string;
  description?: string;
  imageUrls?: string[];
  experienceYears?: number;
  skills?: string[];
  education?: string;
  languages?: string[];
}

export interface AboutDetail {
  about: AboutInfo | null;
  user: Profile | null;
}

export interface ReviewItem {
  id?: string;
  rating: number;
  comment: string;
  providerId: string;
  reviewerId?: string;
  createdAt?: string;
  reviewerProfile?: Profile | null;
  providerProfile?: Profile | null;
}

export interface ServiceRequest {
  id?: string;
  title: string;
  description: string;
  userId?: string;
  serviceId?: string;
  serviceName?: string;
  service?: CatalogService | null;
  approved: boolean;
  approvedUserId?: string;
  address?: string;
  scheduledTime?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  withImage: boolean;
  imageUrl?: string;
  videoUrl?: string;
  done: boolean;
  status: string;
  distance?: number | null;
  proposalsCount: number;
  appointmentId?: string | null;
  isFunded: boolean;
  price?: number | null;
  targetProviderId?: string | null;
  paymentMode?: PaymentMode;
  specialty?: string;
  serviceLocation?: string;
  urgency?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ServiceRequestItem {
  request: ServiceRequest;
  seeker: Profile | null;
  approvedProvider: Profile | null;
}

export interface ProposalAcceptance {
  id: string;
  providerId: string;
  isApproved: boolean;
  requestId?: string;
  request?: ServiceRequest | null;
  scheduledTime?: string | null;
  createdAt?: string;
  provider?: Profile | null;
  seeker?: Profile | null;
}

export interface FlashDispatch {
  id: string;
  seekerId: string;
  tradeConcept?: string;
  title: string;
  description?: string;
  latitude: number;
  longitude: number;
  radiusKm: number;
  maxBudget?: number;
  status: string;
  acceptedProviderId?: string;
  acceptedProvider?: Profile | null;
  matchedProvidersCount: number;
  expiresAt?: string;
  createdAt?: string;
}

export interface Appointment {
  id?: string;
  title: string;
  description?: string;
  seekerId?: string;
  providerId?: string;
  appointmentDate?: string | null;
  status: string;
  paymentMode?: PaymentMode;
  isConsultation?: boolean;
  consultationChannel?: string;
  isFunded: boolean;
  paymentIntentId?: string;
  totalPrice: number;
  proposalId?: string;
  serviceRequestId?: string;
  serviceRequest?: ServiceRequest | null;
  secretCode?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppointmentItem {
  appointment: Appointment;
  counterpart: Profile | null;
  role: 'seeker' | 'provider';
}

export interface FavoriteProvider {
  id: string;
  provider: Profile;
  createdAt?: string;
}

export interface ChatMessage {
  id: string;
  chatRoomId?: string;
  conversationId?: string;
  senderId: string;
  receiverId?: string;
  message: string;
  withImage: boolean;
  isCalendar: boolean;
  calendarDate?: string | null;
  mediaUrl?: string;
  imageUrl?: string;
  fileName?: string;
  read: boolean;
  isDelivered: boolean;
  createdAt?: string;
  senderProfile?: Profile | null;
}

export interface ConversationThread {
  id: string;
  chatRoom: string;
  user1: string;
  user2: string;
  unreadCount: number;
  isBlocked: boolean;
  isBlockedByMe: boolean;
  lastMessage: ChatMessage | null;
  me: Profile | null;
  other: Profile | null;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  notificationType: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  isRead: boolean;
  createdAt?: string;
  senderProfile?: Profile | null;
}

export interface WalletTransaction {
  id: string;
  amount: number;
  transactionType: string;
  description: string;
  status: string;
  referenceId?: string;
  createdAt?: string;
}

export interface PayoutRequestItem {
  id: string;
  amount: number;
  status: string;
  createdAt?: string;
}

export interface Wallet {
  id: string;
  userId: string;
  balance: number;
  currency: string;
  stripeConnectId?: string;
  transactions: WalletTransaction[];
  payoutRequests: PayoutRequestItem[];
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  formattedPrice?: string;
  features: string[];
  displayOrder: number;
  tier: string;
  interval: string;
  appleProductId?: string;
  googleProductId?: string;
  productId?: string;
  maxCatalogServices?: number;
}

export interface UserSubscription {
  id?: string;
  userId?: string;
  stripeSubscriptionId?: string;
  stripePlanId?: string;
  nextPayment?: string | null;
  isActive: boolean;
  isTrial?: boolean;
  trialEndsAt?: string | null;
  planDetails?: SubscriptionPlan | null;
}

export interface CheckrBackgroundStatus {
  hasCheck: boolean;
  isInTrial: boolean;
  trialDaysLeft: number;
  trialEndsAt?: string | null;
  status?: string;
  invitationUrl?: string;
  checkId?: string;
}

export interface VerificationSubmission {
  id?: string;
  documentType: string;
  documentFrontUrl?: string;
  documentBackUrl?: string;
  selfieUrl?: string;
  tradeLicenseUrl?: string;
  licenseNumber?: string;
  licenseExpiry?: string;
  status?: string;
  rejectionReason?: string;
  createdAt?: string;
}

export interface DisputeCase {
  id?: string;
  raisedBy?: string;
  defendant?: string;
  appointment?: string;
  reason: string;
  description: string;
  evidenceUrl?: string;
  status?: string;
  resolutionNotes?: string;
  isOverdue?: boolean;
  createdAt?: string;
  raisedByDetails?: Profile | null;
  defendantDetails?: Profile | null;
}

export interface ReportPayload {
  reportedUserId?: string;
  resourceType?: string;
  resourceId?: string;
  reason: string;
  title?: string;
  description: string;
  evidenceUrls?: string[];
}

export interface RefundRequestItem {
  id: string;
  userId: string;
  appointmentId?: string;
  paymentIntentId: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  adminNotes?: string;
  createdAt?: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userEmail?: string;
  createdAt?: string;
}

export interface LegalDocument {
  id: string;
  docType: string;
  title: string;
  content: string;
  version: string;
  updatedAt?: string;
}

export interface AISuggestionItem {
  title: string;
  tradeConcept: string;
  categoryName: string;
  queryPattern?: string;
}

export interface AIParsedSpeechDraft {
  parsedTitle: string;
  parsedDescription: string;
  serviceType?: string;
  catalogServiceId?: string | null;
  suggestedBudget?: number | null;
  budgetType: string;
  urgency: string;
  sentiment: string;
  keywords: string[];
}

export interface StripePaymentSheetConfig {
  customer?: string;
  paymentIntent: string;
  ephemeralKey?: string;
  publishableKey?: string;
}
