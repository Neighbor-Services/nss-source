import { resolveMediaUrl } from '../datasources/api.config';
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
  PaymentMode,
  PerformanceBadge,
  PortfolioItem,
  Profile,
  ProposalAcceptance,
  RefundRequestItem,
  ReviewItem,
  ServicePackage,
  ServiceRequest,
  ServiceRequestItem,
  SubscriptionPlan,
  UserAccount,
  UserRoleType,
  UserSubscription,
  VerificationSubmission,
  Wallet,
  WalletTransaction
} from '../../core/domain/entities/models';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function unwrapList(raw: any, ...keys: string[]): any[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (raw && typeof raw === 'object') {
    for (const k of keys) {
      if (Array.isArray(raw[k])) {
        return raw[k];
      }
    }
    if (Array.isArray(raw.results)) return raw.results;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

export function mapUser(raw: any): UserAccount {
  if (!raw || typeof raw !== 'object') {
    return { id: String(raw || ''), email: '', isActive: true, isVerified: false };
  }
  return {
    id: String(raw.id || ''),
    email: String(raw.email || ''),
    isActive: raw.is_active !== false,
    isVerified: Boolean(raw.is_verified),
    isStaff: Boolean(raw.is_staff),
    isSuperuser: Boolean(raw.is_superuser),
    suspensionReason: raw.suspension_reason ? String(raw.suspension_reason) : undefined,
    createdAt: raw.created_at ? String(raw.created_at) : undefined
  };
}

export function mapPortfolioItem(raw: any): PortfolioItem {
  const img = raw?.image_url || raw?.image || '';
  return {
    id: String(raw?.id || ''),
    profileId: raw?.profile_id ? String(raw.profile_id) : undefined,
    imageUrl: resolveMediaUrl(String(img)),
    description: raw?.description ? String(raw.description) : undefined,
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : [],
    createdAt: raw?.created_at ? String(raw.created_at) : undefined
  };
}

export function mapServicePackage(raw: any): ServicePackage {
  return {
    id: raw?.id ? String(raw.id) : undefined,
    profileId: raw?.profile_id || raw?.profile ? String(raw.profile_id || raw.profile) : undefined,
    name: String(raw?.name || ''),
    price: Number(raw?.price ?? 0),
    description: raw?.description ? String(raw.description) : '',
    deliveryTime: raw?.delivery_time != null ? Number(raw.delivery_time) : 1,
    revisions: raw?.revisions != null ? Number(raw.revisions) : 0,
    features: Array.isArray(raw?.features) ? raw.features.map(String) : []
  };
}

export function mapProfile(raw: any): Profile {
  if (!raw || typeof raw !== 'object') {
    return {
      id: '',
      userId: '',
      firstName: '',
      lastName: '',
      userType: 'SEEKER',
      averageRating: 0,
      totalReviews: 0,
      catalogServiceIds: [],
      catalogServiceNames: [],
      isIdentityVerified: false,
      preferredPaymentMode: 'ON_SITE',
      searchRadiusKm: 25,
      distanceUnit: 'MILES',
      emailNotificationsEnabled: true,
      pushNotificationsEnabled: true,
      portfolioItems: [],
      servicePackages: [],
      performanceBadges: []
    };
  }

  let userAccount: UserAccount | undefined;
  let userId = '';
  if (raw.user && typeof raw.user === 'object') {
    userAccount = mapUser(raw.user);
    userId = userAccount.id;
  } else if (raw.user_id) {
    userId = String(raw.user_id);
  } else if (typeof raw.user === 'string') {
    userId = raw.user;
  } else if (raw.id) {
    userId = String(raw.id);
  }

  const rawPic =
    raw.profile_picture_url ||
    raw.profile_picture ||
    raw.image ||
    raw.avatar ||
    raw.photo ||
    '';

  const catalogIds: string[] = Array.isArray(raw.catalog_service_ids)
    ? raw.catalog_service_ids.map(String)
    : [];
  const catalogNames: string[] = Array.isArray(raw.catalog_service_names)
    ? raw.catalog_service_names.map(String)
    : [];

  if (Array.isArray(raw.catalog_services)) {
    for (const item of raw.catalog_services) {
      if (item && typeof item === 'object') {
        if (item.id && !catalogIds.includes(String(item.id))) catalogIds.push(String(item.id));
        if (item.name && !catalogNames.includes(String(item.name))) catalogNames.push(String(item.name));
      } else if (item && !catalogIds.includes(String(item))) {
        catalogIds.push(String(item));
      }
    }
  }

  const singleCatId = raw.catalog_service || raw.catalog_service_id;
  if (singleCatId && typeof singleCatId === 'string' && !catalogIds.includes(singleCatId)) {
    catalogIds.push(singleCatId);
  }
  if (raw.catalog_service_name && !catalogNames.includes(String(raw.catalog_service_name))) {
    catalogNames.push(String(raw.catalog_service_name));
  }
  if (catalogNames.length === 0 && raw.service) {
    String(raw.service)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => catalogNames.push(s));
  }

  const lat = raw.latitude != null && raw.latitude !== '' ? Number(raw.latitude) : null;
  const lng = raw.longitude != null && raw.longitude !== '' ? Number(raw.longitude) : null;
  const roleUpper = String(raw.user_type || 'SEEKER').toUpperCase();
  const userType: UserRoleType = roleUpper === 'PROVIDER' ? 'PROVIDER' : 'SEEKER';
  const payMode: PaymentMode =
    String(raw.preferred_payment_mode || 'ON_SITE').toUpperCase() === 'IN_APP' ? 'IN_APP' : 'ON_SITE';

  const badges: PerformanceBadge[] = Array.isArray(raw.performance_badges)
    ? raw.performance_badges.map((b: any) => ({
        id: b?.id ? String(b.id) : undefined,
        name: String(b?.name || b?.title || b || ''),
        badgeType: b?.badge_type ? String(b.badge_type) : undefined,
        icon: b?.icon ? String(b.icon) : undefined,
        description: b?.description ? String(b.description) : undefined
      }))
    : [];

  return {
    id: String(raw.id || userId || ''),
    userId,
    user: userAccount,
    firstName: String(raw.first_name || ''),
    lastName: String(raw.last_name || ''),
    dateOfBirth: raw.date_of_birth ? String(raw.date_of_birth) : null,
    service: raw.service ? String(raw.service) : catalogNames.join(', '),
    country: raw.country ? String(raw.country) : '',
    state: raw.state ? String(raw.state) : '',
    zipCode: raw.zip_code ? String(raw.zip_code) : '',
    gender: raw.gender ? String(raw.gender) : '',
    countryCode: raw.country_code ? String(raw.country_code) : '+1',
    phone: raw.phone ? String(raw.phone) : '',
    city: raw.city ? String(raw.city) : '',
    address: raw.address ? String(raw.address) : '',
    profilePictureUrl: rawPic ? resolveMediaUrl(String(rawPic)) : '',
    userType,
    latitude: lat != null && !Number.isNaN(lat) ? lat : null,
    longitude: lng != null && !Number.isNaN(lng) ? lng : null,
    averageRating: Number(Number(raw.average_rating ?? raw.rating ?? 0).toFixed(1)),
    totalReviews: Number(raw.total_reviews ?? 0),
    bio: raw.bio || raw.description || raw.about?.description || '',
    catalogServiceId: catalogIds[0] || undefined,
    catalogServiceName: catalogNames[0] || undefined,
    catalogServiceIds: catalogIds,
    catalogServiceNames: catalogNames,
    maxCatalogServices: raw.max_catalog_services != null ? Number(raw.max_catalog_services) : undefined,
    isIdentityVerified: Boolean(raw.is_identity_verified),
    isOnline: Boolean(raw.is_online),
    lastSeen: raw.last_seen ? String(raw.last_seen) : undefined,
    subscriptionTier: raw.subscription_tier ? String(raw.subscription_tier) : 'NONE',
    subscriptionInterval: raw.subscription_interval ? String(raw.subscription_interval) : 'none',
    preferredPaymentMode: payMode,
    streakCount: Number(raw.streak_count ?? 0),
    xp: Number(raw.xp ?? 0),
    level: Number(raw.level ?? 1),
    neighborScore: Number(raw.neighbor_score ?? 0),
    searchRadiusKm: Number(raw.search_radius_km ?? raw.search_radius ?? raw.radius_km ?? 25),
    distanceUnit: String(raw.distance_unit || 'MILES').toUpperCase() === 'KM' ? 'KM' : 'MILES',
    providerType: raw.provider_type ? String(raw.provider_type) : 'INDEPENDENT',
    serviceLocation: raw.service_location ? String(raw.service_location) : 'CUSTOMER_LOCATION',
    availability: raw.availability ? String(raw.availability) : 'SCHEDULED',
    specialties: Array.isArray(raw.specialties) ? raw.specialties.map(String) : [],
    qualifications: raw.qualifications ? String(raw.qualifications) : '',
    emailNotificationsEnabled: raw.email_notifications_enabled !== false,
    pushNotificationsEnabled: raw.push_notifications_enabled !== false,
    portfolioItems: Array.isArray(raw.portfolio_items) ? raw.portfolio_items.map(mapPortfolioItem) : [],
    servicePackages: Array.isArray(raw.service_packages) ? raw.service_packages.map(mapServicePackage) : [],
    performanceBadges: badges,
    matchScore: raw.match_score != null ? Number(raw.match_score) : undefined,
    matchPercentage: raw.match_percentage != null ? Number(raw.match_percentage) : undefined,
    matchReason: raw.match_reason ? String(raw.match_reason) : undefined,
    positiveReviewRatio: raw.positive_review_ratio != null ? Number(raw.positive_review_ratio) : undefined,
    reviewSentimentBadge: raw.review_sentiment_badge ? String(raw.review_sentiment_badge) : undefined,
    praiseBadges: Array.isArray(raw.praise_badges) ? raw.praise_badges.map(String) : [],
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined
  };
}

export function profileToDto(p: Partial<Profile>): Record<string, unknown> {
  const dto: Record<string, unknown> = {};
  if (p.firstName !== undefined) dto['first_name'] = p.firstName;
  if (p.lastName !== undefined) dto['last_name'] = p.lastName;
  if (p.dateOfBirth !== undefined) dto['date_of_birth'] = p.dateOfBirth || null;
  if (p.catalogServiceIds && p.catalogServiceIds.length > 0) {
    dto['catalog_services'] = p.catalogServiceIds;
    dto['catalog_service_ids'] = p.catalogServiceIds;
    dto['catalog_service'] = p.catalogServiceIds[0];
  } else if (p.catalogServiceId) {
    dto['catalog_services'] = [p.catalogServiceId];
    dto['catalog_service_ids'] = [p.catalogServiceId];
    dto['catalog_service'] = p.catalogServiceId;
  }
  if (p.service !== undefined) dto['service'] = p.service;
  if (p.country !== undefined) dto['country'] = p.country;
  if (p.state !== undefined) dto['state'] = p.state;
  if (p.zipCode !== undefined) dto['zip_code'] = p.zipCode;
  if (p.gender !== undefined) dto['gender'] = p.gender?.toUpperCase();
  if (p.countryCode !== undefined) dto['country_code'] = p.countryCode;
  if (p.phone !== undefined) dto['phone'] = p.phone;
  if (p.city !== undefined) dto['city'] = p.city;
  if (p.address !== undefined) dto['address'] = p.address;
  if (p.userType !== undefined) dto['user_type'] = p.userType.toUpperCase();
  if (p.latitude !== undefined) dto['latitude'] = p.latitude;
  if (p.longitude !== undefined) dto['longitude'] = p.longitude;
  if (p.bio !== undefined) dto['bio'] = p.bio;
  if (p.preferredPaymentMode !== undefined) dto['preferred_payment_mode'] = p.preferredPaymentMode;
  if (p.distanceUnit !== undefined) dto['distance_unit'] = p.distanceUnit;
  if (p.searchRadiusKm !== undefined) {
    dto['search_radius_km'] = p.searchRadiusKm;
    dto['search_radius'] = p.searchRadiusKm;
    dto['radius_km'] = p.searchRadiusKm;
  }
  if (p.providerType !== undefined) dto['provider_type'] = p.providerType;
  if (p.serviceLocation !== undefined) dto['service_location'] = p.serviceLocation;
  if (p.availability !== undefined) dto['availability'] = p.availability;
  if (p.specialties !== undefined) dto['specialties'] = p.specialties;
  if (p.qualifications !== undefined) dto['qualifications'] = p.qualifications;
  if (p.emailNotificationsEnabled !== undefined) {
    dto['email_notifications_enabled'] = p.emailNotificationsEnabled;
  }
  if (p.pushNotificationsEnabled !== undefined) {
    dto['push_notifications_enabled'] = p.pushNotificationsEnabled;
  }
  return dto;
}

export function mapAuthSession(raw: any): AuthSession {
  const payload = raw?.data && raw?.access == null ? raw.data : raw;
  return {
    access: String(payload?.access || ''),
    refresh: payload?.refresh ? String(payload.refresh) : undefined,
    user: payload?.user ? mapUser(payload.user) : undefined,
    profile: payload?.profile ? mapProfile(payload.profile) : undefined
  };
}

export function mapCatalogService(raw: any): CatalogService {
  let categoryId = '';
  let categoryName = '';
  if (raw?.category && typeof raw.category === 'object') {
    categoryId = String(raw.category.id || raw.category_id || '');
    categoryName = String(raw.category.name || raw.category_name || '');
  } else {
    categoryId = String(raw?.category_id || raw?.category || '');
    categoryName = String(raw?.category_name || '');
  }
  return {
    id: String(raw?.id || ''),
    categoryId,
    categoryName,
    name: String(raw?.name || ''),
    description: raw?.description ? String(raw.description) : '',
    basePrice: raw?.base_price != null ? Number(raw.base_price) : undefined,
    specialties: Array.isArray(raw?.specialties) ? raw.specialties.map(String) : [],
    defaultServiceLocation: raw?.default_service_location ? String(raw.default_service_location) : undefined
  };
}

export function mapCategory(raw: any): Category {
  return {
    id: String(raw?.id || ''),
    name: String(raw?.name || ''),
    description: raw?.description ? String(raw.description) : '',
    imageUrl: raw?.image_url || raw?.image ? resolveMediaUrl(String(raw.image_url || raw.image)) : '',
    services: Array.isArray(raw?.services) ? raw.services.map(mapCatalogService) : undefined
  };
}

export function mapAboutDetail(raw: any): AboutDetail {
  const aboutRaw = raw?.about || (raw?.id && raw?.description !== undefined ? raw : null);
  const about: AboutInfo | null = aboutRaw
    ? {
        id: aboutRaw.id ? String(aboutRaw.id) : undefined,
        userId: aboutRaw.user_id ? String(aboutRaw.user_id) : undefined,
        name: aboutRaw.name ? String(aboutRaw.name) : '',
        address: aboutRaw.address ? String(aboutRaw.address) : '',
        countryCode: aboutRaw.country_code ? String(aboutRaw.country_code) : '',
        specification: aboutRaw.specification ? String(aboutRaw.specification) : '',
        description: aboutRaw.description ? String(aboutRaw.description) : '',
        imageUrls: Array.isArray(aboutRaw.image_urls)
          ? aboutRaw.image_urls.map((u: any) => resolveMediaUrl(String(u)))
          : [],
        experienceYears: aboutRaw.experience_years != null ? Number(aboutRaw.experience_years) : 0,
        skills: Array.isArray(aboutRaw.skills) ? aboutRaw.skills.map(String) : [],
        education: aboutRaw.education ? String(aboutRaw.education) : '',
        languages: Array.isArray(aboutRaw.languages) ? aboutRaw.languages.map(String) : []
      }
    : null;
  const user = raw?.user ? mapProfile(raw.user) : null;
  return { about, user };
}

export function mapReview(raw: any): ReviewItem {
  const r = raw?.review || raw;
  const fromRaw =
    raw?.from ||
    raw?.reviewer_profile ||
    (raw?.reviewer_details?.profile ? raw.reviewer_details.profile : null);
  const toRaw =
    raw?.to ||
    raw?.provider_profile ||
    (raw?.provider_details?.profile ? raw.provider_details.profile : null);
  return {
    id: r?.id ? String(r.id) : undefined,
    rating: Number(r?.rating ?? 5),
    comment: String(r?.comment || ''),
    providerId: String(r?.provider || r?.provider_id || ''),
    reviewerId: r?.reviewer || r?.reviewer_id ? String(r.reviewer || r.reviewer_id) : undefined,
    createdAt: r?.created_at ? String(r.created_at) : undefined,
    reviewerProfile: fromRaw ? mapProfile(fromRaw) : null,
    providerProfile: toRaw ? mapProfile(toRaw) : null
  };
}

export function mapServiceRequest(raw: any): ServiceRequest {
  let service: CatalogService | null = null;
  let serviceId = '';
  let serviceName = String(raw?.catalog_service_name || raw?.service_name || '');
  if (raw?.catalog_service_details && typeof raw.catalog_service_details === 'object') {
    service = mapCatalogService(raw.catalog_service_details);
    serviceId = service.id;
    serviceName = service.name || serviceName;
  } else if (raw?.service && typeof raw.service === 'object') {
    service = mapCatalogService(raw.service);
    serviceId = service.id;
    serviceName = service.name || serviceName;
  } else {
    serviceId = String(raw?.catalog_service || raw?.service || '');
    if (serviceName) {
      service = { id: serviceId, name: serviceName };
    }
  }

  let approvedUserId = '';
  if (raw?.approved_user && typeof raw.approved_user === 'object') {
    approvedUserId = String(
      raw.approved_user.user_id ||
        raw.approved_user.user?.id ||
        raw.approved_user.id ||
        ''
    );
  } else if (raw?.approved_user || raw?.approved_user_id) {
    approvedUserId = String(raw.approved_user || raw.approved_user_id);
  }

  const rawImg = raw?.image_url || raw?.image || '';
  const rawVid =
    raw?.video_url ||
    raw?.video ||
    (Array.isArray(raw?.videos) && raw.videos.length > 0 ? raw.videos[0] : '');

  const done = Boolean(raw?.done) || String(raw?.status || '').toUpperCase() === 'DONE';

  return {
    id: raw?.id ? String(raw.id) : undefined,
    title: String(raw?.title || ''),
    description: String(raw?.description || ''),
    userId: String(raw?.user_id || raw?.user || ''),
    serviceId: serviceId || undefined,
    serviceName: serviceName || undefined,
    service,
    approved: Boolean(raw?.approved),
    approvedUserId: approvedUserId || undefined,
    address: raw?.address ? String(raw.address) : '',
    scheduledTime: raw?.scheduled_time ? String(raw.scheduled_time) : null,
    latitude: raw?.latitude != null ? Number(raw.latitude) : null,
    longitude: raw?.longitude != null ? Number(raw.longitude) : null,
    withImage: Boolean(raw?.with_image || rawImg),
    imageUrl: rawImg ? resolveMediaUrl(String(rawImg)) : '',
    videoUrl: rawVid ? resolveMediaUrl(String(rawVid)) : '',
    done,
    status: String(raw?.status || (done ? 'DONE' : 'OPEN')).toUpperCase(),
    distance: raw?.distance != null ? Number(raw.distance) : null,
    proposalsCount: Number(raw?.proposals_count ?? (Array.isArray(raw?.proposals) ? raw.proposals.length : 0)),
    appointmentId: raw?.appointment_id ? String(raw.appointment_id) : null,
    isFunded: Boolean(raw?.is_funded),
    price: raw?.price != null ? Number(raw.price) : null,
    targetProviderId: raw?.target_provider_id || raw?.target_provider ? String(raw.target_provider_id || raw.target_provider) : null,
    paymentMode: String(raw?.preferred_payment_mode || raw?.payment_mode || 'ON_SITE').toUpperCase() === 'IN_APP' ? 'IN_APP' : 'ON_SITE',
    specialty: raw?.specialty ? String(raw.specialty) : undefined,
    serviceLocation: raw?.service_location ? String(raw.service_location) : undefined,
    urgency: raw?.urgency ? String(raw.urgency) : undefined,
    createdAt: raw?.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw?.updated_at ? String(raw.updated_at) : undefined
  };
}

export function mapServiceRequestItem(raw: any): ServiceRequestItem {
  const reqPayload = raw?.request && typeof raw.request === 'object' ? raw.request : raw;
  const request = mapServiceRequest(reqPayload);

  let seeker: Profile | null = null;
  if (raw?.user_profile && typeof raw.user_profile === 'object') {
    seeker = mapProfile(raw.user_profile);
  } else if (raw?.user && typeof raw.user === 'object') {
    seeker = mapProfile(raw.user);
  } else if (raw?.user_details && typeof raw.user_details === 'object') {
    seeker = mapProfile(raw.user_details.profile || raw.user_details);
  } else if (raw?.client && typeof raw.client === 'object') {
    seeker = mapProfile(raw.client);
  }
  if (seeker && !seeker.firstName && raw?.user_email) {
    seeker.firstName = String(raw.user_email).split('@')[0];
  }

  let approvedProvider: Profile | null = null;
  if (raw?.approved_user && typeof raw.approved_user === 'object') {
    approvedProvider = mapProfile(raw.approved_user);
  }

  return { request, seeker, approvedProvider };
}

export function mapProposalAcceptance(raw: any): ProposalAcceptance {
  const acc = raw?.acceptance && typeof raw.acceptance === 'object' ? raw.acceptance : raw;
  const reqObj =
    acc?.request_details && typeof acc.request_details === 'object'
      ? acc.request_details
      : acc?.request && typeof acc.request === 'object'
        ? acc.request
        : acc?.service_request && typeof acc.service_request === 'object'
          ? acc.service_request
          : null;
  const reqId =
    reqObj?.id ||
    acc?.request_id ||
    (typeof acc?.request === 'string' ? acc.request : '') ||
    (typeof acc?.service_request === 'string' ? acc.service_request : '');

  return {
    id: String(acc?.id || ''),
    providerId: String(acc?.provider || raw?.provider?.user_id || raw?.provider?.id || ''),
    isApproved: Boolean(acc?.is_approved),
    requestId: reqId ? String(reqId) : undefined,
    request: reqObj ? mapServiceRequest(reqObj) : null,
    scheduledTime: acc?.scheduled_time || acc?.available_time || acc?.proposed_time || null,
    createdAt: acc?.created_at ? String(acc.created_at) : undefined,
    provider: raw?.provider && typeof raw.provider === 'object' ? mapProfile(raw.provider) : null,
    seeker: raw?.user && typeof raw.user === 'object' ? mapProfile(raw.user) : null
  };
}

export function mapFlashDispatch(raw: any): FlashDispatch {
  const d = raw?.data && raw?.id == null ? raw.data : raw;
  return {
    id: String(d?.id || ''),
    seekerId: String(d?.seeker_id || ''),
    tradeConcept: d?.trade_concept ? String(d.trade_concept) : '',
    title: String(d?.title || ''),
    description: d?.description ? String(d.description) : '',
    latitude: Number(d?.latitude ?? 0),
    longitude: Number(d?.longitude ?? 0),
    radiusKm: Number(d?.radius_km ?? 15),
    maxBudget: d?.max_budget != null ? Number(d.max_budget) : undefined,
    status: String(d?.status || 'DISPATCHED').toUpperCase(),
    acceptedProviderId: d?.accepted_provider_id ? String(d.accepted_provider_id) : undefined,
    acceptedProvider: d?.accepted_provider && typeof d.accepted_provider === 'object' ? mapProfile(d.accepted_provider) : null,
    matchedProvidersCount: Number(d?.matched_providers_count ?? d?.matched_count ?? 0),
    expiresAt: d?.expires_at ? String(d.expires_at) : undefined,
    createdAt: d?.created_at ? String(d.created_at) : undefined
  };
}

export function mapAppointment(raw: any): Appointment {
  return {
    id: raw?.id ? String(raw.id) : undefined,
    title: String(raw?.title || ''),
    description: raw?.description ? String(raw.description) : '',
    seekerId: String(raw?.seeker || raw?.seeker_id || raw?.user_id || ''),
    providerId: String(raw?.provider || raw?.provider_id || ''),
    appointmentDate: raw?.appointment_date || raw?.appointmentDate || null,
    status: String(raw?.status || 'SCHEDULED').toUpperCase(),
    paymentMode: String(raw?.payment_mode || 'ON_SITE').toUpperCase() === 'IN_APP' ? 'IN_APP' : 'ON_SITE',
    isConsultation: Boolean(raw?.is_consultation),
    consultationChannel: raw?.consultation_channel ? String(raw.consultation_channel) : undefined,
    isFunded: Boolean(raw?.is_funded),
    paymentIntentId: raw?.payment_intent_id ? String(raw.payment_intent_id) : undefined,
    totalPrice: Number(raw?.total_price ?? raw?.totalPrice ?? 0),
    proposalId: raw?.proposal || raw?.proposal_id ? String(raw.proposal || raw.proposal_id) : undefined,
    serviceRequestId: raw?.service_request ? String(raw.service_request) : undefined,
    serviceRequest:
      raw?.service_request_details && typeof raw.service_request_details === 'object'
        ? mapServiceRequest(raw.service_request_details)
        : null,
    secretCode: raw?.secret_code || raw?.secretCode ? String(raw.secret_code || raw.secretCode) : undefined,
    createdAt: raw?.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw?.updated_at ? String(raw.updated_at) : undefined
  };
}

export function mapAppointmentItem(raw: any): AppointmentItem {
  const unwrapped = raw?.data && raw?.appointment == null && raw?.data?.appointment ? raw.data : raw;
  const aptRaw = unwrapped?.appointment && typeof unwrapped.appointment === 'object' ? unwrapped.appointment : unwrapped;
  const appointment = mapAppointment(aptRaw);

  const otherRaw =
    unwrapped?.user ||
    aptRaw?.provider_profile ||
    aptRaw?.seeker_profile ||
    aptRaw?.provider_details?.profile ||
    aptRaw?.seeker_details?.profile ||
    null;

  const role: 'seeker' | 'provider' =
    String(unwrapped?.role || 'seeker').toLowerCase() === 'provider' ? 'provider' : 'seeker';

  return {
    appointment,
    counterpart: otherRaw && typeof otherRaw === 'object' ? mapProfile(otherRaw) : null,
    role
  };
}

export function mapFavorite(raw: any): FavoriteProvider {
  let providerProfile: Profile;
  if (raw?.favorite_user_details && typeof raw.favorite_user_details === 'object') {
    const details = raw.favorite_user_details;
    if (details.profile && typeof details.profile === 'object') {
      providerProfile = mapProfile({ ...details.profile, user: details });
    } else {
      providerProfile = mapProfile(details);
    }
  } else if (raw?.favorite_user && typeof raw.favorite_user === 'object') {
    providerProfile = mapProfile(raw.favorite_user);
  } else {
    providerProfile = mapProfile({ id: String(raw?.favorite_user || ''), user_id: String(raw?.favorite_user || '') });
  }
  return {
    id: String(raw?.id || providerProfile.userId || providerProfile.id),
    provider: providerProfile,
    createdAt: raw?.created_at ? String(raw.created_at) : undefined
  };
}

export function mapChatMessage(raw: any): ChatMessage {
  const m = raw?.message && typeof raw.message === 'object' ? raw.message : raw;
  const mediaRaw = m?.media_url || m?.mediaUrl || m?.file_url || m?.file || m?.image || '';
  const imgRaw = m?.image || m?.image_url || mediaRaw || '';
  return {
    id: String(m?.id || ''),
    chatRoomId: m?.chat_room_id ? String(m.chat_room_id) : undefined,
    conversationId: m?.conversation ? String(m.conversation) : undefined,
    senderId: String(m?.sender || ''),
    receiverId: m?.receiver ? String(m.receiver) : undefined,
    message: String(m?.message ?? m?.content ?? ''),
    withImage: Boolean(m?.with_image),
    isCalendar: Boolean(m?.is_calender),
    calendarDate: m?.calender_date ? String(m.calender_date) : null,
    mediaUrl: mediaRaw ? resolveMediaUrl(String(mediaRaw)) : '',
    imageUrl: imgRaw ? resolveMediaUrl(String(imgRaw)) : '',
    fileName: m?.file_name || m?.filename ? String(m.file_name || m.filename) : '',
    read: Boolean(m?.read ?? m?.is_seen),
    isDelivered: Boolean(m?.is_delivered ?? true),
    createdAt: m?.created_at ? String(m.created_at) : undefined,
    senderProfile: raw?.sender && typeof raw.sender === 'object' ? mapProfile(raw.sender) : null
  };
}

export function mapConversation(raw: any): ConversationThread {
  const c = raw?.chat && typeof raw.chat === 'object' ? raw.chat : raw;
  return {
    id: String(c?.id || ''),
    chatRoom: String(c?.chat_room || c?.id || ''),
    user1: String(c?.user1 || ''),
    user2: String(c?.user2 || ''),
    unreadCount: Number(c?.unread_count ?? 0),
    isBlocked: Boolean(c?.is_blocked),
    isBlockedByMe: Boolean(c?.is_blocked_by_me),
    lastMessage: c?.last_message ? mapChatMessage(c.last_message) : null,
    me: raw?.me && typeof raw.me === 'object' ? mapProfile(raw.me) : null,
    other: raw?.other && typeof raw.other === 'object' ? mapProfile(raw.other) : null,
    updatedAt: c?.updated_at ? String(c.updated_at) : undefined
  };
}

export function mapNotification(raw: any): AppNotification {
  const n = raw?.notification && typeof raw.notification === 'object' ? raw.notification : raw;
  let dataObj: Record<string, unknown> = {};
  if (n?.data && typeof n.data === 'object') {
    dataObj = n.data as Record<string, unknown>;
  } else if (typeof n?.data === 'string') {
    try {
      dataObj = JSON.parse(n.data);
    } catch {
      dataObj = {};
    }
  }
  const senderRaw = raw?.from || raw?.sender_profile || n?.sender_profile || null;
  return {
    id: String(n?.id || ''),
    notificationType: String(n?.notification_type || n?.type || 'SYSTEM'),
    title: String(n?.title || ''),
    message: String(n?.message || n?.content || n?.body || ''),
    data: dataObj,
    isRead: Boolean(n?.is_read ?? n?.isRead),
    createdAt: n?.created_at ? String(n.created_at) : undefined,
    senderProfile: senderRaw && typeof senderRaw === 'object' ? mapProfile(senderRaw) : null
  };
}

export function mapWalletTransaction(raw: any): WalletTransaction {
  return {
    id: String(raw?.id || ''),
    amount: Number(raw?.amount ?? 0),
    transactionType: String(raw?.transaction_type || 'CREDIT').toUpperCase(),
    description: String(raw?.description || ''),
    status: String(raw?.status || 'COMPLETED').toUpperCase(),
    referenceId: raw?.reference_id ? String(raw.reference_id) : undefined,
    createdAt: raw?.created_at ? String(raw.created_at) : undefined
  };
}

export function mapWallet(raw: any): Wallet {
  return {
    id: String(raw?.id || ''),
    userId: String(raw?.user || raw?.user_id || ''),
    balance: Number(raw?.balance ?? 0),
    currency: String(raw?.currency || 'USD').toUpperCase(),
    stripeConnectId: raw?.stripe_connect_id || raw?.stripe_account_id || '',
    transactions: Array.isArray(raw?.transactions) ? raw.transactions.map(mapWalletTransaction) : [],
    payoutRequests: Array.isArray(raw?.payout_requests)
      ? raw.payout_requests.map((p: any) => ({
          id: String(p?.id || ''),
          amount: Number(p?.amount ?? 0),
          status: String(p?.status || 'PENDING').toUpperCase(),
          createdAt: p?.created_at ? String(p.created_at) : undefined
        }))
      : []
  };
}

export function mapSubscriptionPlan(raw: any): SubscriptionPlan {
  const appleId = raw?.apple_product_id ? String(raw.apple_product_id) : undefined;
  const googleId = raw?.google_product_id ? String(raw.google_product_id) : undefined;
  const prodId = appleId || googleId || raw?.product_id || raw?.id || '';

  return {
    id: String(raw?.id || ''),
    name: String(raw?.name || ''),
    description: String(raw?.description || ''),
    price: Number(raw?.price ?? 0),
    currency: String(raw?.currency || 'USD').toUpperCase(),
    formattedPrice: raw?.formatted_price ? String(raw.formatted_price) : undefined,
    features: Array.isArray(raw?.features) ? raw.features.map(String) : [],
    displayOrder: Number(raw?.display_order ?? 0),
    tier: String(raw?.tier || 'PRO').toUpperCase(),
    interval: String(raw?.interval || 'month').toLowerCase(),
    appleProductId: appleId,
    googleProductId: googleId,
    productId: prodId,
    maxCatalogServices: raw?.max_catalog_services != null ? Number(raw.max_catalog_services) : undefined
  };
}

export function mapUserSubscription(raw: any): UserSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const sub = raw.subscription !== undefined ? raw.subscription : raw;
  if (!sub) return null;
  return {
    id: sub.id ? String(sub.id) : undefined,
    userId: sub.user ? String(sub.user) : undefined,
    stripeSubscriptionId: sub.stripe_subscription_id || sub.store_transaction_id || undefined,
    stripePlanId: sub.stripe_plan_id ? String(sub.stripe_plan_id) : undefined,
    nextPayment: sub.next_payment ? String(sub.next_payment) : null,
    isActive: Boolean(sub.is_active ?? raw.is_active),
    isTrial: Boolean(sub.is_trial ?? raw.is_trial),
    trialEndsAt: sub.trial_ends_at || raw.trial_ends_at || null,
    planDetails: sub.plan_details ? mapSubscriptionPlan(sub.plan_details) : null
  };
}

export function mapCheckrStatus(raw: any): CheckrBackgroundStatus {
  const bc = raw?.background_check || {};
  return {
    hasCheck: Boolean(raw?.has_check),
    isInTrial: Boolean(raw?.is_in_trial ?? bc?.is_in_trial),
    trialDaysLeft: Number(raw?.trial_days_left ?? bc?.trial_days_left ?? 0),
    trialEndsAt: raw?.trial_ends_at || bc?.trial_ends_at || null,
    status: bc?.status ? String(bc.status).toUpperCase() : undefined,
    invitationUrl: bc?.invitation_url ? String(bc.invitation_url) : undefined,
    checkId: bc?.id ? String(bc.id) : undefined
  };
}

export function mapVerification(raw: any): VerificationSubmission {
  const v = raw?.data && raw?.document_type == null ? raw.data : raw;
  return {
    id: v?.id ? String(v.id) : undefined,
    documentType: String(v?.document_type || "Driver's License"),
    documentFrontUrl: v?.document_front_url || v?.document_front ? resolveMediaUrl(String(v.document_front_url || v.document_front)) : '',
    documentBackUrl: v?.document_back_url || v?.document_back ? resolveMediaUrl(String(v.document_back_url || v.document_back)) : '',
    selfieUrl: v?.selfie_url || v?.selfie ? resolveMediaUrl(String(v.selfie_url || v.selfie)) : '',
    tradeLicenseUrl: v?.trade_license_url || v?.trade_license ? resolveMediaUrl(String(v.trade_license_url || v.trade_license)) : '',
    licenseNumber: v?.license_number ? String(v.license_number) : undefined,
    licenseExpiry: v?.license_expiry ? String(v.license_expiry) : undefined,
    status: String(v?.status || 'PENDING').toUpperCase(),
    rejectionReason: v?.rejection_reason ? String(v.rejection_reason) : undefined,
    createdAt: v?.created_at ? String(v.created_at) : undefined
  };
}

export function mapDispute(raw: any): DisputeCase {
  const ev = raw?.evidence_url || raw?.evidence || '';
  return {
    id: raw?.id ? String(raw.id) : undefined,
    raisedBy: raw?.raised_by ? String(raw.raised_by) : undefined,
    defendant: raw?.defendant ? String(raw.defendant) : undefined,
    appointment: raw?.appointment ? String(raw.appointment) : undefined,
    reason: String(raw?.reason || ''),
    description: String(raw?.description || ''),
    evidenceUrl: ev ? resolveMediaUrl(String(ev)) : '',
    status: String(raw?.status || 'OPEN').toUpperCase(),
    resolutionNotes: raw?.resolution_notes ? String(raw.resolution_notes) : undefined,
    isOverdue: Boolean(raw?.is_overdue),
    createdAt: raw?.created_at ? String(raw.created_at) : undefined,
    raisedByDetails: raw?.raised_by_details ? mapProfile(raw.raised_by_details) : null,
    defendantDetails: raw?.defendant_details ? mapProfile(raw.defendant_details) : null
  };
}

export function mapRefund(raw: any): RefundRequestItem {
  const r = raw?.data && raw?.reason == null ? raw.data : raw;
  return {
    id: String(r?.id || ''),
    userId: String(r?.user_id || ''),
    appointmentId: r?.appointment_id ? String(r.appointment_id) : undefined,
    paymentIntentId: String(r?.payment_intent_id || ''),
    amount: Number(r?.amount ?? 0),
    currency: String(r?.currency || 'USD').toUpperCase(),
    reason: String(r?.reason || ''),
    status: String(r?.status || 'PENDING').toUpperCase(),
    adminNotes: r?.admin_notes ? String(r.admin_notes) : undefined,
    createdAt: r?.created_at ? String(r.created_at) : undefined
  };
}

export function mapAuditLog(raw: any): AuditLogEntry {
  return {
    id: String(raw?.id || ''),
    action: String(raw?.action || ''),
    resourceType: String(raw?.resource_type || ''),
    resourceId: String(raw?.resource_id || ''),
    details: raw?.details && typeof raw.details === 'object' ? raw.details : undefined,
    ipAddress: raw?.ip_address ? String(raw.ip_address) : undefined,
    userEmail: raw?.user_email ? String(raw.user_email) : undefined,
    createdAt: raw?.created_at ? String(raw.created_at) : undefined
  };
}

export function mapLegalDocument(raw: any): LegalDocument {
  return {
    id: String(raw?.id || ''),
    docType: String(raw?.doc_type || ''),
    title: String(raw?.title || ''),
    content: String(raw?.content || ''),
    version: String(raw?.version || '1.0'),
    updatedAt: raw?.updated_at ? String(raw.updated_at) : undefined
  };
}

export function mapAISuggestion(raw: any): AISuggestionItem {
  return {
    title: String(raw?.title || raw?.text || raw?.query || raw?.name || ''),
    tradeConcept: String(raw?.trade_concept || raw?.concept || ''),
    categoryName: String(raw?.category_name || raw?.category || ''),
    queryPattern: raw?.query_pattern ? String(raw.query_pattern) : undefined
  };
}

export function mapAIParsedSpeech(raw: any): AIParsedSpeechDraft {
  return {
    parsedTitle: String(raw?.parsed_title || ''),
    parsedDescription: String(raw?.parsed_description || ''),
    serviceType: raw?.service_type || raw?.catalog_service?.name || undefined,
    catalogServiceId: raw?.catalog_service_id ? String(raw.catalog_service_id) : null,
    suggestedBudget: raw?.suggested_budget != null ? Number(raw.suggested_budget) : null,
    budgetType: String(raw?.budget_type || 'fixed'),
    urgency: String(raw?.urgency || 'STANDARD').toUpperCase(),
    sentiment: String(raw?.sentiment || 'NEUTRAL').toUpperCase(),
    keywords: Array.isArray(raw?.keywords) ? raw.keywords.map(String) : []
  };
}
