import { Observable } from 'rxjs';
import {
  AboutDetail,
  AboutInfo,
  AIParsedSpeechDraft,
  AISuggestionItem,
  AppNotification,
  Appointment,
  AppointmentItem,
  AuditLogEntry,
  AuthSession,
  CatalogService,
  Category,
  ChatMessage,
  CheckrBackgroundStatus,
  ConversationThread,
  DisputeCase,
  FavoriteProvider,
  FlashDispatch,
  LegalDocument,
  PortfolioItem,
  Profile,
  ProposalAcceptance,
  RefundRequestItem,
  ReportPayload,
  ReviewItem,
  ServicePackage,
  ServiceRequest,
  ServiceRequestItem,
  StripePaymentSheetConfig,
  SubscriptionPlan,
  UserSubscription,
  VerificationSubmission,
  Wallet,
  WalletTransaction
} from '../domain/entities/models';

export abstract class AuthRepository {
  abstract login(email: string, password: string): Observable<AuthSession>;
  abstract register(payload: {
    email: string;
    password: string;
    userType?: 'SEEKER' | 'PROVIDER';
    firstName?: string;
    lastName?: string;
    phone?: string;
  }): Observable<AuthSession>;
  abstract verifyOtp(email: string, otpCode: string): Observable<boolean>;
  abstract resendOtp(email: string): Observable<boolean>;
  abstract requestPasswordReset(email: string): Observable<boolean>;
  abstract confirmPasswordReset(email: string, otpCode: string, newPassword: string): Observable<boolean>;
  abstract changePassword(oldPassword: string, newPassword: string): Observable<boolean>;
  abstract loginWithGoogle(payload: { idToken: string; email: string; name?: string }): Observable<AuthSession>;
  abstract loginWithApple(payload: { idToken: string; email?: string; firstName?: string; lastName?: string; name?: string }): Observable<AuthSession>;
  abstract refreshToken(refresh: string): Observable<string>;
  abstract exportAccountData(): Observable<Record<string, unknown>>;
  abstract deleteAccount(): Observable<boolean>;
  abstract logout(): Observable<boolean>;
}

export abstract class ProfileRepository {
  abstract getMyProfile(): Observable<Profile>;
  abstract getProfileByUserId(userId: string): Observable<Profile | null>;
  abstract createProfile(profile: Partial<Profile>): Observable<Profile>;
  abstract updateProfile(profile: Partial<Profile>): Observable<Profile>;
  abstract uploadProfilePicture(fileOrUrl: File | string): Observable<Profile>;
  abstract getAboutByUser(userId: string): Observable<AboutDetail>;
  abstract saveAbout(about: AboutInfo): Observable<AboutInfo>;
  abstract getPortfolio(profileId?: string): Observable<PortfolioItem[]>;
  abstract addPortfolioItem(fileOrUrl: File | string, description?: string, tags?: string[]): Observable<PortfolioItem>;
  abstract deletePortfolioItem(id: string): Observable<boolean>;
  abstract getServicePackages(): Observable<ServicePackage[]>;
  abstract createServicePackage(pkg: ServicePackage): Observable<ServicePackage>;
  abstract deleteServicePackage(id: string): Observable<boolean>;
  abstract getReviews(providerId: string): Observable<ReviewItem[]>;
  abstract addReview(providerId: string, rating: number, comment: string): Observable<ReviewItem>;
  abstract getAuditLogs(userId?: string): Observable<AuditLogEntry[]>;
  abstract getVerifications(): Observable<VerificationSubmission[]>;
  abstract submitVerification(formData: FormData | Record<string, unknown>): Observable<VerificationSubmission>;
  abstract getBackgroundCheckConfig(): Observable<{ paymentMode: string }>;
  abstract getMyBackgroundCheck(): Observable<CheckrBackgroundStatus>;
  abstract initiateBackgroundCheck(paymentIntentId?: string): Observable<{ id: string; invitationUrl: string; status: string }>;
  abstract getNotificationPreferences(): Observable<{ emailNotificationsEnabled: boolean; pushNotificationsEnabled: boolean }>;
  abstract updateNotificationPreferences(prefs: { emailNotificationsEnabled?: boolean; pushNotificationsEnabled?: boolean }): Observable<{ emailNotificationsEnabled: boolean; pushNotificationsEnabled: boolean }>;
}

export interface ProviderSearchFilters {
  popular?: boolean;
  search?: string;
  category?: string;
  categoryName?: string;
  serviceId?: string;
  serviceName?: string;
  city?: string;
  ratingMin?: number;
  priceMin?: number;
  priceMax?: number;
  lat?: number;
  lng?: number;
  radius?: number;
  limit?: number;
  offset?: number;
}

export interface RequestQueryFilters {
  userMe?: boolean;
  targeted?: boolean;
  status?: string;
  search?: string;
  catalogServiceId?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  page?: number;
}

export abstract class MarketplaceRepository {
  abstract getCategories(): Observable<Category[]>;
  abstract getCatalogServices(categoryId?: string, search?: string): Observable<CatalogService[]>;
  abstract searchProviders(filters: ProviderSearchFilters): Observable<Profile[]>;
  abstract matchProvidersAI(payload: {
    description: string;
    latitude?: number;
    longitude?: number;
    maxDistance?: number;
  }): Observable<Profile[]>;
  abstract getAISuggestions(): Observable<AISuggestionItem[]>;
  abstract parseSpeechDraft(speech: string): Observable<AIParsedSpeechDraft>;
  abstract uploadMedia(file: File, subfolder: string): Observable<string>;

  // Service Requests
  abstract getRequests(filters?: RequestQueryFilters): Observable<ServiceRequestItem[]>;
  abstract getRequestById(id: string): Observable<ServiceRequestItem>;
  abstract createRequest(request: Partial<ServiceRequest>, imageFile?: File, videoFile?: File): Observable<ServiceRequest>;
  abstract updateRequest(id: string, request: Partial<ServiceRequest>, imageFile?: File, videoFile?: File): Observable<ServiceRequest>;
  abstract reopenRequest(id: string): Observable<ServiceRequest>;
  abstract deleteRequest(id: string): Observable<boolean>;
  abstract approveProposal(requestId: string, proposalId: string): Observable<ServiceRequest>;
  abstract cancelProposalApproval(requestId: string): Observable<boolean>;

  // Proposals / Acceptances
  abstract getProposalsForRequest(requestId: string): Observable<ProposalAcceptance[]>;
  abstract getMyProposals(): Observable<ProposalAcceptance[]>;
  abstract submitProposal(requestId: string, scheduledTime: string): Observable<ProposalAcceptance>;
  abstract withdrawProposal(proposalOrRequestId: string): Observable<boolean>;

  // Emergency Flash Dispatch
  abstract createFlashDispatch(payload: {
    tradeConcept: string;
    title: string;
    description: string;
    latitude: number;
    longitude: number;
    radiusKm?: number;
    maxBudget?: number;
  }): Observable<FlashDispatch>;
  abstract getFlashDispatch(id: string): Observable<FlashDispatch>;
  abstract acceptFlashDispatch(id: string): Observable<{ dispatch: FlashDispatch; appointment?: Appointment }>;
  abstract cancelFlashDispatch(id: string): Observable<boolean>;
}

export abstract class InteractionRepository {
  // Favorites
  abstract getFavorites(): Observable<FavoriteProvider[]>;
  abstract addFavorite(providerId: string): Observable<FavoriteProvider>;
  abstract removeFavorite(providerOrFavoriteId: string): Observable<boolean>;

  // Appointments
  abstract getAppointments(role?: 'seeker' | 'provider' | 'ALL', status?: string): Observable<AppointmentItem[]>;
  abstract getAppointmentById(id: string): Observable<AppointmentItem>;
  abstract createAppointment(appointment: Partial<Appointment>): Observable<AppointmentItem>;
  abstract updateAppointment(id: string, appointment: Partial<Appointment>): Observable<AppointmentItem>;
  abstract cancelAppointment(id: string): Observable<boolean>;
  abstract notifyOnTheWay(id: string): Observable<AppointmentItem>;
  abstract notifyArrived(id: string, latitude?: number, longitude?: number): Observable<AppointmentItem>;
  abstract verifyArrivalCode(id: string, code: string): Observable<AppointmentItem>;
  abstract completeAppointment(id: string, amount?: number): Observable<{ fundsReleased: number; commissionDeducted: number }>;

  // Disputes & Reports & Legal
  abstract getDisputes(): Observable<DisputeCase[]>;
  abstract createDispute(dispute: DisputeCase, evidenceFile?: File): Observable<DisputeCase>;
  abstract uploadDisputeEvidence(disputeId: string, file: File): Observable<string>;
  abstract submitReport(report: ReportPayload, files?: File[]): Observable<boolean>;
  abstract getLegalDocuments(docType?: string): Observable<LegalDocument[]>;
}

export abstract class ChatRepository {
  abstract getConversations(): Observable<ConversationThread[]>;
  abstract createConversation(recipientId: string): Observable<{ id: string }>;
  abstract getMessages(conversationOrUserId: string, limit?: number, offset?: number): Observable<ChatMessage[]>;
  abstract sendMessageHttp(conversationId: string, content: string, mediaUrl?: string, messageType?: string): Observable<ChatMessage>;
  abstract uploadChatAttachment(file: File): Observable<{ mediaUrl: string; fileName: string }>;
  abstract markConversationSeen(receiverId: string): Observable<boolean>;
  abstract blockUser(userId: string, conversationId?: string): Observable<boolean>;
  abstract unblockUser(userId: string): Observable<boolean>;
  abstract getBlockedUsers(): Observable<string[]>;
}

export abstract class NotificationRepository {
  abstract getNotifications(limit?: number): Observable<AppNotification[]>;
  abstract markAsRead(id: string): Observable<boolean>;
  abstract markAllAsRead(): Observable<boolean>;
  abstract registerDeviceToken(token: string, platform?: string, deviceId?: string): Observable<boolean>;
  abstract unregisterDeviceToken(token?: string): Observable<boolean>;
}

export abstract class PaymentRepository {
  abstract getMyWallet(): Observable<Wallet>;
  abstract getTransactions(limit?: number, offset?: number): Observable<WalletTransaction[]>;
  abstract requestPayout(amount: number): Observable<boolean>;
  abstract startStripeConnectOnboarding(): Observable<{ url: string }>;
  abstract getOnboardingStatus(): Observable<boolean>;
  abstract getStripeDashboardUrl(): Observable<string>;
  abstract getSubscriptionPlans(): Observable<SubscriptionPlan[]>;
  abstract getMySubscription(): Observable<UserSubscription | null>;
  abstract startFreeTrial(): Observable<UserSubscription>;
  abstract cancelSubscription(): Observable<boolean>;
  abstract activateSubscription(payload: { receiptData: string; productId?: string }): Observable<UserSubscription>;
  abstract createSubscriptionPaymentSheet(planId: string): Observable<StripePaymentSheetConfig>;
  abstract confirmStripeSubscription(payload: { paymentIntentId: string; planId: string }): Observable<UserSubscription>;
  abstract createPaymentSheet(amount: number): Observable<StripePaymentSheetConfig>;
  abstract fundAppointment(appointmentId: string, amount: number): Observable<StripePaymentSheetConfig>;
  abstract fundBackgroundCheck(): Observable<StripePaymentSheetConfig>;
  abstract tipProvider(providerId: string, appointmentId: string, amount: number): Observable<boolean>;
  abstract requestRefund(payload: { appointmentId?: string; paymentIntentId?: string; amount?: number; reason: string }): Observable<RefundRequestItem>;
  abstract getMyRefundRequests(): Observable<RefundRequestItem[]>;
}
