import { Injectable, inject } from '@angular/core';
import {
  AuthRepository,
  ChatRepository,
  InteractionRepository,
  MarketplaceRepository,
  NotificationRepository,
  PaymentRepository,
  ProfileRepository,
  ProviderSearchFilters,
  RequestQueryFilters
} from '../repositories/contracts.repository';
import {
  AboutInfo,
  Appointment,
  DisputeCase,
  Profile,
  ReportPayload,
  ServicePackage,
  ServiceRequest
} from '../domain/entities/models';

@Injectable({ providedIn: 'root' })
export class AuthUseCases {
  private readonly repo = inject(AuthRepository);
  login(email: string, password: string) { return this.repo.login(email, password); }
  register(payload: Parameters<AuthRepository['register']>[0]) { return this.repo.register(payload); }
  verifyOtp(email: string, otpCode: string) { return this.repo.verifyOtp(email, otpCode); }
  resendOtp(email: string) { return this.repo.resendOtp(email); }
  requestPasswordReset(email: string) { return this.repo.requestPasswordReset(email); }
  confirmPasswordReset(email: string, otp: string, pw: string) { return this.repo.confirmPasswordReset(email, otp, pw); }
  changePassword(oldPw: string, newPw: string) { return this.repo.changePassword(oldPw, newPw); }
  loginWithGoogle(payload: Parameters<AuthRepository['loginWithGoogle']>[0]) { return this.repo.loginWithGoogle(payload); }
  loginWithApple(payload: Parameters<AuthRepository['loginWithApple']>[0]) { return this.repo.loginWithApple(payload); }
  exportAccountData() { return this.repo.exportAccountData(); }
  deleteAccount() { return this.repo.deleteAccount(); }
  logout() { return this.repo.logout(); }
}

@Injectable({ providedIn: 'root' })
export class ProfileUseCases {
  private readonly repo = inject(ProfileRepository);
  getMyProfile() { return this.repo.getMyProfile(); }
  getProfileByUserId(userId: string) { return this.repo.getProfileByUserId(userId); }
  createProfile(profile: Partial<Profile>) { return this.repo.createProfile(profile); }
  updateProfile(profile: Partial<Profile>) { return this.repo.updateProfile(profile); }
  uploadProfilePicture(fileOrUrl: File | string) { return this.repo.uploadProfilePicture(fileOrUrl); }
  getAboutByUser(userId: string) { return this.repo.getAboutByUser(userId); }
  saveAbout(about: AboutInfo) { return this.repo.saveAbout(about); }
  getPortfolio(profileId?: string) { return this.repo.getPortfolio(profileId); }
  addPortfolioItem(fileOrUrl: File | string, description?: string, tags?: string[]) {
    return this.repo.addPortfolioItem(fileOrUrl, description, tags);
  }
  deletePortfolioItem(id: string) { return this.repo.deletePortfolioItem(id); }
  getServicePackages() { return this.repo.getServicePackages(); }
  createServicePackage(pkg: ServicePackage) { return this.repo.createServicePackage(pkg); }
  deleteServicePackage(id: string) { return this.repo.deleteServicePackage(id); }
  getReviews(providerId: string) { return this.repo.getReviews(providerId); }
  addReview(providerId: string, rating: number, comment: string) { return this.repo.addReview(providerId, rating, comment); }
  getAuditLogs(userId?: string) { return this.repo.getAuditLogs(userId); }
  getVerifications() { return this.repo.getVerifications(); }
  submitVerification(payload: FormData | Record<string, unknown>) { return this.repo.submitVerification(payload); }
  getBackgroundCheckConfig() { return this.repo.getBackgroundCheckConfig(); }
  getMyBackgroundCheck() { return this.repo.getMyBackgroundCheck(); }
  initiateBackgroundCheck(paymentIntentId?: string) { return this.repo.initiateBackgroundCheck(paymentIntentId); }
  getNotificationPreferences() { return this.repo.getNotificationPreferences(); }
  updateNotificationPreferences(prefs: { emailNotificationsEnabled?: boolean; pushNotificationsEnabled?: boolean }) {
    return this.repo.updateNotificationPreferences(prefs);
  }
}

@Injectable({ providedIn: 'root' })
export class MarketplaceUseCases {
  private readonly repo = inject(MarketplaceRepository);
  getCategories() { return this.repo.getCategories(); }
  getCatalogServices(categoryId?: string, search?: string) { return this.repo.getCatalogServices(categoryId, search); }
  searchProviders(filters: ProviderSearchFilters) { return this.repo.searchProviders(filters); }
  matchProvidersAI(payload: Parameters<MarketplaceRepository['matchProvidersAI']>[0]) { return this.repo.matchProvidersAI(payload); }
  getAISuggestions() { return this.repo.getAISuggestions(); }
  parseSpeechDraft(speech: string) { return this.repo.parseSpeechDraft(speech); }
  uploadMedia(file: File, subfolder: string) { return this.repo.uploadMedia(file, subfolder); }

  getRequests(filters?: RequestQueryFilters) { return this.repo.getRequests(filters); }
  getRequestById(id: string) { return this.repo.getRequestById(id); }
  createRequest(request: Partial<ServiceRequest>, imageFile?: File, videoFile?: File) {
    return this.repo.createRequest(request, imageFile, videoFile);
  }
  updateRequest(id: string, request: Partial<ServiceRequest>, imageFile?: File, videoFile?: File) {
    return this.repo.updateRequest(id, request, imageFile, videoFile);
  }
  reopenRequest(id: string) { return this.repo.reopenRequest(id); }
  deleteRequest(id: string) { return this.repo.deleteRequest(id); }
  approveProposal(requestId: string, proposalId: string) { return this.repo.approveProposal(requestId, proposalId); }
  cancelProposalApproval(requestId: string) { return this.repo.cancelProposalApproval(requestId); }

  getProposalsForRequest(requestId: string) { return this.repo.getProposalsForRequest(requestId); }
  getMyProposals() { return this.repo.getMyProposals(); }
  submitProposal(requestId: string, scheduledTime: string) { return this.repo.submitProposal(requestId, scheduledTime); }
  withdrawProposal(id: string) { return this.repo.withdrawProposal(id); }

  createFlashDispatch(payload: Parameters<MarketplaceRepository['createFlashDispatch']>[0]) {
    return this.repo.createFlashDispatch(payload);
  }
  getFlashDispatch(id: string) { return this.repo.getFlashDispatch(id); }
  acceptFlashDispatch(id: string) { return this.repo.acceptFlashDispatch(id); }
  cancelFlashDispatch(id: string) { return this.repo.cancelFlashDispatch(id); }
}

@Injectable({ providedIn: 'root' })
export class InteractionUseCases {
  private readonly repo = inject(InteractionRepository);
  getFavorites() { return this.repo.getFavorites(); }
  addFavorite(providerId: string) { return this.repo.addFavorite(providerId); }
  removeFavorite(id: string) { return this.repo.removeFavorite(id); }

  getAppointments(role?: 'seeker' | 'provider' | 'ALL', status?: string) {
    return this.repo.getAppointments(role, status);
  }
  getAppointmentById(id: string) { return this.repo.getAppointmentById(id); }
  createAppointment(apt: Partial<Appointment>) { return this.repo.createAppointment(apt); }
  updateAppointment(id: string, apt: Partial<Appointment>) { return this.repo.updateAppointment(id, apt); }
  cancelAppointment(id: string) { return this.repo.cancelAppointment(id); }
  notifyOnTheWay(id: string) { return this.repo.notifyOnTheWay(id); }
  notifyArrived(id: string, lat?: number, lng?: number) { return this.repo.notifyArrived(id, lat, lng); }
  verifyArrivalCode(id: string, code: string) { return this.repo.verifyArrivalCode(id, code); }
  completeAppointment(id: string, amount?: number) { return this.repo.completeAppointment(id, amount); }

  getDisputes() { return this.repo.getDisputes(); }
  createDispute(dispute: DisputeCase, file?: File) { return this.repo.createDispute(dispute, file); }
  uploadDisputeEvidence(disputeId: string, file: File) { return this.repo.uploadDisputeEvidence(disputeId, file); }
  submitReport(report: ReportPayload, files?: File[]) { return this.repo.submitReport(report, files); }
  getLegalDocuments(docType?: string) { return this.repo.getLegalDocuments(docType); }
}

@Injectable({ providedIn: 'root' })
export class ChatUseCases {
  private readonly repo = inject(ChatRepository);
  getConversations() { return this.repo.getConversations(); }
  createConversation(recipientId: string) { return this.repo.createConversation(recipientId); }
  getMessages(conversationOrUserId: string, limit?: number, offset?: number) {
    return this.repo.getMessages(conversationOrUserId, limit, offset);
  }
  sendMessageHttp(conversationId: string, content: string, mediaUrl?: string, type?: string) {
    return this.repo.sendMessageHttp(conversationId, content, mediaUrl, type);
  }
  uploadAttachment(file: File) { return this.repo.uploadChatAttachment(file); }
  markSeen(receiverId: string) { return this.repo.markConversationSeen(receiverId); }
  blockUser(userId: string, conversationId?: string) { return this.repo.blockUser(userId, conversationId); }
  unblockUser(userId: string) { return this.repo.unblockUser(userId); }
  getBlockedUsers() { return this.repo.getBlockedUsers(); }
}

@Injectable({ providedIn: 'root' })
export class NotificationUseCases {
  private readonly repo = inject(NotificationRepository);
  getNotifications(limit?: number) { return this.repo.getNotifications(limit); }
  markAsRead(id: string) { return this.repo.markAsRead(id); }
  markAllAsRead() { return this.repo.markAllAsRead(); }
  registerDeviceToken(token: string, platform?: string, deviceId?: string) { return this.repo.registerDeviceToken(token, platform, deviceId); }
  unregisterDeviceToken(token?: string) { return this.repo.unregisterDeviceToken(token); }
}

@Injectable({ providedIn: 'root' })
export class PaymentUseCases {
  private readonly repo = inject(PaymentRepository);
  getMyWallet() { return this.repo.getMyWallet(); }
  getTransactions(limit?: number, offset?: number) { return this.repo.getTransactions(limit, offset); }
  requestPayout(amount: number) { return this.repo.requestPayout(amount); }
  startStripeConnectOnboarding() { return this.repo.startStripeConnectOnboarding(); }
  getOnboardingStatus() { return this.repo.getOnboardingStatus(); }
  getStripeDashboardUrl() { return this.repo.getStripeDashboardUrl(); }
  getSubscriptionPlans() { return this.repo.getSubscriptionPlans(); }
  getMySubscription() { return this.repo.getMySubscription(); }
  startFreeTrial() { return this.repo.startFreeTrial(); }
  cancelSubscription() { return this.repo.cancelSubscription(); }
  activateSubscription(payload: { receiptData: string; productId?: string }) {
    return this.repo.activateSubscription(payload);
  }
  createSubscriptionPaymentSheet(planId: string) {
    return this.repo.createSubscriptionPaymentSheet(planId);
  }
  confirmStripeSubscription(payload: { paymentIntentId: string; planId: string }) {
    return this.repo.confirmStripeSubscription(payload);
  }
  createPaymentSheet(amount: number) { return this.repo.createPaymentSheet(amount); }
  fundAppointment(appointmentId: string, amount: number) { return this.repo.fundAppointment(appointmentId, amount); }
  fundBackgroundCheck() { return this.repo.fundBackgroundCheck(); }
  tipProvider(providerId: string, appointmentId: string, amount: number) {
    return this.repo.tipProvider(providerId, appointmentId, amount);
  }
  requestRefund(payload: Parameters<PaymentRepository['requestRefund']>[0]) { return this.repo.requestRefund(payload); }
  getMyRefundRequests() { return this.repo.getMyRefundRequests(); }
}
