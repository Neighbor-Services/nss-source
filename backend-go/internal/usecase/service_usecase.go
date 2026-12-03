package usecase

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"net/url"
	"os"
	"strings"
	"time"

	"backend-go/internal/config"
	"backend-go/internal/domain/entity"
	"backend-go/internal/domain/repository"
	domainUsecase "backend-go/internal/domain/usecase"
	"backend-go/pkg/aimatcher"
	"backend-go/pkg/cache"
	"backend-go/pkg/email"
	"backend-go/pkg/fcm"
	"backend-go/pkg/geo"

	"github.com/google/uuid"
)

type serviceUseCase struct {
	categoryRepo  repository.CategoryRepository
	catalogRepo   repository.CatalogServiceRepository
	requestRepo   repository.ServiceRequestRepository
	proposalRepo  repository.ProposalRepository
	profileRepo   repository.ProfileRepository
	aptRepo       repository.AppointmentRepository
	notifRepo     repository.NotificationRepository
	tokenRepo     repository.DeviceTokenRepository
	fcmClient     fcm.Client
	userRepo      repository.UserRepository
	adminRepo     repository.AdminRepository
	bgCheckRepo   repository.BackgroundCheckRepository
	dispatchRepo  repository.FlashDispatchRepository
	knowledgeRepo repository.AIKnowledgeRepository
	convRepo      repository.ConversationRepository
	msgRepo       repository.MessageRepository
	cache         cache.Cache
	cfg           *config.Config
}

func NewServiceUseCase(
	categoryRepo repository.CategoryRepository,
	catalogRepo repository.CatalogServiceRepository,
	requestRepo repository.ServiceRequestRepository,
	proposalRepo repository.ProposalRepository,
	profileRepo repository.ProfileRepository,
	aptRepo repository.AppointmentRepository,
	notifRepo repository.NotificationRepository,
	tokenRepo repository.DeviceTokenRepository,
	fcmClient fcm.Client,
	userRepo repository.UserRepository,
	adminRepo repository.AdminRepository,
	bgCheckRepo repository.BackgroundCheckRepository,
	dispatchRepo repository.FlashDispatchRepository,
	knowledgeRepo repository.AIKnowledgeRepository,
	convRepo repository.ConversationRepository,
	msgRepo repository.MessageRepository,
	cache cache.Cache,
	cfg *config.Config,
) domainUsecase.ServiceUseCase {
	return &serviceUseCase{
		categoryRepo:  categoryRepo,
		catalogRepo:   catalogRepo,
		requestRepo:   requestRepo,
		proposalRepo:  proposalRepo,
		profileRepo:   profileRepo,
		aptRepo:       aptRepo,
		notifRepo:     notifRepo,
		tokenRepo:     tokenRepo,
		fcmClient:     fcmClient,
		userRepo:      userRepo,
		adminRepo:     adminRepo,
		bgCheckRepo:   bgCheckRepo,
		dispatchRepo:  dispatchRepo,
		knowledgeRepo: knowledgeRepo,
		convRepo:      convRepo,
		msgRepo:       msgRepo,
		cache:         cache,
		cfg:           cfg,
	}
}

func (u *serviceUseCase) invalidateRequestCaches(ctx context.Context) {
	if u.cache != nil {
		_ = u.cache.DeleteByPattern(ctx, "cache:*requests*")
	}
}

func (u *serviceUseCase) sendPush(userID uuid.UUID, title, body string, data map[string]string) {
	if u.fcmClient == nil || u.tokenRepo == nil {
		return
	}

	// Check if recipient opted out of push notifications
	if u.profileRepo != nil {
		if prof, err := u.profileRepo.GetByUserID(context.Background(), userID); err == nil && prof != nil {
			if !prof.PushNotificationsEnabled {
				return
			}
		}
	}

	go func() {
		tokens, err := u.tokenRepo.ListByUser(context.Background(), userID)
		if err != nil || len(tokens) == 0 {
			return
		}
		var tokenList []string
		for _, t := range tokens {
			if t.Token != "" && t.IsActive {
				tokenList = append(tokenList, t.Token)
			}
		}
		if len(tokenList) == 0 {
			return
		}
		invalidTokens, _ := u.fcmClient.SendMulticast(context.Background(), tokenList, title, body, data)
		for _, invToken := range invalidTokens {
			_ = u.tokenRepo.DeleteByToken(context.Background(), invToken)
		}
	}()
}

func (u *serviceUseCase) GetCategories(ctx context.Context) ([]entity.Category, error) {
	cacheKey := "cache:categories:active"
	if u.cache != nil {
		var cached []entity.Category
		if found, _ := u.cache.Get(ctx, cacheKey, &cached); found && len(cached) > 0 {
			return cached, nil
		}
	}

	categories, err := u.categoryRepo.ListActive(ctx)
	if err != nil {
		return nil, err
	}

	if u.cache != nil && len(categories) > 0 {
		_ = u.cache.Set(ctx, cacheKey, categories, 1*time.Hour)
	}

	return categories, nil
}

func (u *serviceUseCase) GetCatalogServices(ctx context.Context, categorySlug string, search string) ([]entity.CatalogService, error) {
	cacheKey := fmt.Sprintf("cache:catalog:%s:%s", categorySlug, strings.ToLower(strings.TrimSpace(search)))
	if u.cache != nil {
		var cached []entity.CatalogService
		if found, _ := u.cache.Get(ctx, cacheKey, &cached); found && len(cached) > 0 {
			return cached, nil
		}
	}

	services, err := u.catalogRepo.List(ctx, categorySlug, search)
	if err != nil {
		return nil, err
	}

	if u.cache != nil && len(services) > 0 {
		_ = u.cache.Set(ctx, cacheKey, services, 30*time.Minute)
	}

	return services, nil
}

func (u *serviceUseCase) MatchProviders(ctx context.Context, input domainUsecase.MatchProvidersInput) ([]entity.Profile, error) {
	radius := 25.0
	disableDistance := false
	if u.adminRepo != nil {
		if s, err := u.adminRepo.GetSettings(ctx); err == nil && s != nil {
			disableDistance = s.DisableDistanceFilter
			if s.MatchRadiusKm > 0 {
				radius = s.MatchRadiusKm
			}
		}
	}
	if input.MaxDistance > 0 {
		radius = input.MaxDistance
	}

	lat := input.Latitude
	lng := input.Longitude

	// If seeker coordinates not provided directly, lookup from user profile
	if (lat == 0 && lng == 0) && input.UserID != uuid.Nil && u.profileRepo != nil {
		if prof, err := u.profileRepo.GetByUserID(ctx, input.UserID); err == nil && prof != nil {
			if prof.Latitude != 0 || prof.Longitude != 0 {
				lat = prof.Latitude
				lng = prof.Longitude
			}
		}
	}

	params := repository.ProfileFilterParams{
		UserType: "PROVIDER",
		CategorySlug: input.CategoryID,
		Limit:        100,
		Offset:       0,
	}

	if lat != 0 || lng != 0 {
		params.Latitude = &lat
		params.Longitude = &lng
		if !disableDistance {
			params.RadiusKm = &radius
		}
	}

	candidates, err := u.profileRepo.List(ctx, params)
	if err != nil {
		return nil, err
	}

	query := strings.TrimSpace(input.Description)
	if query == "" {
		query = strings.TrimSpace(input.Query)
	}

	// If no text prompt provided, return regular geo/category listing
	if query == "" {
		return candidates, nil
	}

	// Run High-Speed In-Engine Vector Space Model & Review Sentiment Matcher
	ranked := aimatcher.GlobalIndex.FastRankProviders(query, candidates)
	if len(ranked) == 0 {
		return []entity.Profile{}, nil
	}

	results := make([]entity.Profile, 0, len(ranked))
	for _, r := range ranked {
		p := r.Profile
		p.MatchScore = r.Score
		p.MatchPercentage = r.MatchPercentage
		p.MatchReason = r.MatchReason

		if summary, ok := aimatcher.GlobalIndex.GetSentimentSummary(p.ID); ok {
			p.PositiveReviewRatio = summary.PositiveRatio
			p.ReviewSentimentBadge = summary.SentimentBadge
			p.PraiseBadges = summary.TopPraiseBadges
		}

		results = append(results, p)
	}

	// Asynchronous Continuous Learning Feedback Loop
	if u.knowledgeRepo != nil && query != "" {
		go func(q string, count int) {
			sentiment := aimatcher.AnalyzeSentiment(q)
			matchedConcept := ""
			if len(ranked) > 0 && len(ranked[0].MatchedConcepts) > 0 {
				matchedConcept = ranked[0].MatchedConcepts[0]
			}
			_ = u.knowledgeRepo.RecordSearchLog(context.Background(), &entity.AISearchLog{
				Query:             q,
				MatchedConcept:    matchedConcept,
				UrgencyScore:      sentiment.UrgencyScore,
				SentimentPolarity: sentiment.Polarity,
				PrimarySentiment:  sentiment.PrimarySentiment,
				ResultCount:       count,
			})
			_ = u.knowledgeRepo.IncrementSearchUsage(context.Background(), q)
		}(query, len(ranked))
	}

	return results, nil
}

func (u *serviceUseCase) batchEnrichServiceRequests(ctx context.Context, requests []entity.ServiceRequest) {
	if len(requests) == 0 {
		return
	}
	userCache := make(map[uuid.UUID]*entity.User)
	profileCache := make(map[uuid.UUID]*entity.Profile)
	catalogCache := make(map[uuid.UUID]*entity.CatalogService)

	for i := range requests {
		u.enrichServiceRequestInternal(ctx, &requests[i], userCache, profileCache, catalogCache)
	}
}

func (u *serviceUseCase) enrichServiceRequest(ctx context.Context, req *entity.ServiceRequest) {
	u.enrichServiceRequestInternal(ctx, req, nil, nil, nil)
}

func (u *serviceUseCase) enrichServiceRequestInternal(
	ctx context.Context,
	req *entity.ServiceRequest,
	userCache map[uuid.UUID]*entity.User,
	profileCache map[uuid.UUID]*entity.Profile,
	catalogCache map[uuid.UUID]*entity.CatalogService,
) {
	if req == nil {
		return
	}

	// 1. Enrich User & UserProfile
	if req.User == nil && req.UserID != uuid.Nil && u.userRepo != nil {
		if userCache != nil {
			if cachedUser, ok := userCache[req.UserID]; ok {
				req.User = cachedUser
			} else {
				if user, err := u.userRepo.GetByID(ctx, req.UserID); err == nil && user != nil {
					req.User = user
					userCache[req.UserID] = user
				} else {
					userCache[req.UserID] = nil
				}
			}
		} else {
			if user, err := u.userRepo.GetByID(ctx, req.UserID); err == nil && user != nil {
				req.User = user
			}
		}
	}

	if req.User != nil {
		req.UserEmail = req.User.Email
		if req.User.Profile != nil {
			req.UserProfile = req.User.Profile
		}
	}

	if req.UserProfile == nil && req.UserID != uuid.Nil && u.profileRepo != nil {
		if profileCache != nil {
			if cachedProf, ok := profileCache[req.UserID]; ok {
				req.UserProfile = cachedProf
				if req.User != nil {
					req.User.Profile = cachedProf
				}
			} else {
				if prof, err := u.profileRepo.GetByUserID(ctx, req.UserID); err == nil && prof != nil {
					req.UserProfile = prof
					profileCache[req.UserID] = prof
					if req.User != nil {
						req.User.Profile = prof
					}
				} else {
					profileCache[req.UserID] = nil
				}
			}
		} else {
			if prof, err := u.profileRepo.GetByUserID(ctx, req.UserID); err == nil && prof != nil {
				req.UserProfile = prof
				if req.User != nil {
					req.User.Profile = prof
				}
			}
		}
	}

	// If profile still has empty name, use user email prefix
	if req.UserProfile == nil && req.UserID != uuid.Nil {
		firstName := "Seeker"
		if req.User != nil && req.User.Email != "" {
			parts := strings.Split(req.User.Email, "@")
			if len(parts) > 0 {
				firstName = strings.Title(parts[0])
			}
		}
		req.UserProfile = &entity.Profile{
			UserID:    req.UserID,
			FirstName: firstName,
			UserType: "SEEKER",
		}
	}

	if req.UserProfile != nil && req.UserProfile.ProfilePictureURL == "" && req.UserProfile.ProfilePicture != "" {
		req.UserProfile.ProfilePictureURL = req.UserProfile.ProfilePicture
	}

	// 2. Enrich CatalogService
	if req.CatalogService != nil {
		req.CatalogServiceName = req.CatalogService.Name
	} else if req.CatalogServiceID != nil && u.catalogRepo != nil {
		if catalogCache != nil {
			if cachedCS, ok := catalogCache[*req.CatalogServiceID]; ok {
				req.CatalogService = cachedCS
				if cachedCS != nil {
					req.CatalogServiceName = cachedCS.Name
				}
			} else {
				if cs, err := u.catalogRepo.GetByID(ctx, *req.CatalogServiceID); err == nil && cs != nil {
					req.CatalogService = cs
					req.CatalogServiceName = cs.Name
					catalogCache[*req.CatalogServiceID] = cs
				} else {
					catalogCache[*req.CatalogServiceID] = nil
				}
			}
		} else {
			if cs, err := u.catalogRepo.GetByID(ctx, *req.CatalogServiceID); err == nil && cs != nil {
				req.CatalogService = cs
				req.CatalogServiceName = cs.Name
			}
		}
	}

	// 3. Enrich Proposals & Approval
	if len(req.Proposals) > 0 {
		req.ProposalsCount = len(req.Proposals)
		for _, p := range req.Proposals {
			if p.IsApproved {
				req.Approved = true
				if p.Provider != nil {
					if p.Provider.Profile != nil {
						p.Provider.Profile.UserID = p.Provider.ID
						req.ApprovedUser = p.Provider.Profile
					} else {
						req.ApprovedUser = p.Provider
					}
				} else {
					req.ApprovedUser = p.ProviderID.String()
				}
				break
			}
		}
	} else if u.proposalRepo != nil {
		if proposals, err := u.proposalRepo.ListByRequest(ctx, req.ID); err == nil {
			req.Proposals = proposals
			req.ProposalsCount = len(proposals)
			for _, p := range proposals {
				if p.IsApproved {
					req.Approved = true
					if p.Provider != nil {
						if p.Provider.Profile != nil {
							p.Provider.Profile.UserID = p.Provider.ID
							req.ApprovedUser = p.Provider.Profile
						} else {
							req.ApprovedUser = p.Provider
						}
					} else {
						req.ApprovedUser = p.ProviderID.String()
					}
					break
				}
			}
		}
	}

	// 4. Enrich AppointmentID if an appointment exists for this request
	if u.aptRepo != nil {
		if apts, err := u.aptRepo.List(ctx, &req.UserID, nil, ""); err == nil {
			for _, apt := range apts {
				if apt.ServiceRequestID != nil && *apt.ServiceRequestID == req.ID {
					aptIDStr := apt.ID.String()
					req.AppointmentID = &aptIDStr
					break
				}
			}
		}
	}

	// 5. Image & Video URLs
	if req.ImageURL == "" && req.Image != "" {
		req.ImageURL = req.Image
	}
	if req.Video != "" && req.VideoURL == "" {
		if strings.HasPrefix(req.Video, "/media/") || strings.HasPrefix(req.Video, "request_videos/") {
			cleanPath := strings.TrimPrefix(req.Video, "/media/")
			gostoreURL := os.Getenv("GOSTORE_URL")
			if gostoreURL == "" {
				gostoreURL = "https://file.proleadsolutions.co"
			}
			bucket := os.Getenv("GOSTORE_BUCKET")
			if bucket == "" {
				bucket = "neighborservice"
			}
			req.VideoURL = fmt.Sprintf("%s/v0/b/%s/o/%s?alt=media",
				strings.TrimRight(gostoreURL, "/"),
				url.PathEscape(bucket),
				url.PathEscape(cleanPath),
			)
		} else {
			req.VideoURL = req.Video
		}
	}
}

func (u *serviceUseCase) GetRequests(ctx context.Context, userID uuid.UUID, userType string, status string, targetedOnly bool, optParams ...repository.ServiceRequestFilterParams) ([]entity.ServiceRequest, error) {
	normType := strings.ToUpper(strings.TrimSpace(userType))
	var extra repository.ServiceRequestFilterParams
	if len(optParams) > 0 {
		extra = optParams[0]
	}

	var radKey string
	if extra.RadiusKm != nil {
		radKey = fmt.Sprintf(":rad:%.1f", *extra.RadiusKm)
	}
	var latLngKey string
	if extra.Latitude != nil && extra.Longitude != nil {
		latLngKey = fmt.Sprintf(":lat:%.3f:lng:%.3f", *extra.Latitude, *extra.Longitude)
	}
	var catKey string
	if extra.CatalogServiceID != nil {
		catKey = fmt.Sprintf(":cat:%s", extra.CatalogServiceID.String())
	} else if extra.CatalogServiceName != "" {
		catKey = fmt.Sprintf(":cat:%s", extra.CatalogServiceName)
	}

	cacheKey := fmt.Sprintf("cache:nearby_requests:user:%s:%s:%s:%t%s%s%s", userID.String(), normType, status, targetedOnly, radKey, latLngKey, catKey)
	if u.cache != nil {
		var cached []entity.ServiceRequest
		if found, _ := u.cache.Get(ctx, cacheKey, &cached); found && len(cached) > 0 {
			return cached, nil
		}
	}

	var requests []entity.ServiceRequest
	var err error
	var providerProfile *entity.Profile
	isSubscribed := true
	isVerified := true
	if normType == "PROVIDER" {
		isSubscribed = u.IsProviderSubscribed(ctx, userID)
		if p, pErr := u.profileRepo.GetByUserID(ctx, userID); pErr == nil && p != nil {
			isVerified = p.IsIdentityVerified
		}
	}

	if targetedOnly {
		// Specific targeted/direct requests query
		filterParams := repository.ServiceRequestFilterParams{
			Status:             status,
			TargetProviderID:   &userID,
			CatalogServiceID:   extra.CatalogServiceID,
			CatalogServiceName: extra.CatalogServiceName,
		}
		requests, err = u.requestRepo.List(ctx, filterParams)
	} else if normType == "CUSTOMER" || normType == "SEEKER" || normType == "USER" || normType == "" {
		requests, err = u.requestRepo.ListByUser(ctx, &userID, nil, status)
	} else {
		// Provider flow: Fetch provider profile to determine offered services, location, and search range
		filterParams := repository.ServiceRequestFilterParams{
			Status:             status,
			TargetProviderID:   &userID,
			CatalogServiceID:   extra.CatalogServiceID,
			CatalogServiceName: extra.CatalogServiceName,
		}

		disableDistance := false
		if u.adminRepo != nil && isSubscribed {
			if s, err := u.adminRepo.GetSettings(ctx); err == nil && s != nil {
				disableDistance = s.DisableDistanceFilter
			}
		}

		profile, pErr := u.profileRepo.GetByUserID(ctx, userID)
		if pErr == nil && profile != nil {
			providerProfile = profile
			var offeredServices []string
			if strings.TrimSpace(profile.Service) != "" {
				offeredServices = append(offeredServices, strings.TrimSpace(profile.Service))
			}
			for _, cs := range profile.CatalogServices {
				if strings.TrimSpace(cs.Name) != "" {
					offeredServices = append(offeredServices, strings.TrimSpace(cs.Name))
				}
			}
			for _, name := range profile.CatalogServiceNames {
				if strings.TrimSpace(name) != "" {
					offeredServices = append(offeredServices, strings.TrimSpace(name))
				}
			}
			filterParams.OfferedServices = offeredServices

			// Latitude & Longitude
			if extra.Latitude != nil && extra.Longitude != nil {
				filterParams.Latitude = extra.Latitude
				filterParams.Longitude = extra.Longitude
			} else if profile.Latitude != 0 || profile.Longitude != 0 {
				lat := profile.Latitude
				lng := profile.Longitude
				filterParams.Latitude = &lat
				filterParams.Longitude = &lng
			}

			// Search Radius: if distance filter disabled globally, leave RadiusKm nil so all requests are visible
			if !disableDistance {
				if !isSubscribed {
					// Strictly restrict unsubscribed providers to immediate neighborhood (max 20km)
					rad := 20.0
					if extra.RadiusKm != nil && *extra.RadiusKm > 0 && *extra.RadiusKm < 20.0 {
						rad = *extra.RadiusKm
					} else if profile.SearchRadiusKm > 0 && profile.SearchRadiusKm < 20.0 {
						rad = profile.SearchRadiusKm
					}
					filterParams.RadiusKm = &rad
				} else if extra.RadiusKm != nil && *extra.RadiusKm > 0 {
					filterParams.RadiusKm = extra.RadiusKm
				} else if profile.SearchRadiusKm > 0 {
					rad := profile.SearchRadiusKm
					filterParams.RadiusKm = &rad
				} else {
					defaultRad := 25.0
					filterParams.RadiusKm = &defaultRad
				}
			}
		} else {
			if extra.Latitude != nil && extra.Longitude != nil {
				filterParams.Latitude = extra.Latitude
				filterParams.Longitude = extra.Longitude
			}
			if !disableDistance {
				if extra.RadiusKm != nil && *extra.RadiusKm > 0 {
					filterParams.RadiusKm = extra.RadiusKm
				} else {
					defaultRad := 25.0
					filterParams.RadiusKm = &defaultRad
				}
			}
		}

		requests, err = u.requestRepo.List(ctx, filterParams)
	}
	if err != nil {
		return nil, err
	}
	var filtered []entity.ServiceRequest
	for _, req := range requests {
		if normType == "PROVIDER" {
			if req.UserID == userID {
				continue // Prevent provider from seeing their own request
			}
			if providerProfile != nil && !IsProviderServiceMatch(providerProfile, &req) {
				continue // Do not show requests outside of provider's offered services
			}
		}
		filtered = append(filtered, req)
	}
	requests = filtered

	if normType == "PROVIDER" && !isSubscribed {
		// Unsubscribed providers only see recent requests immediately around them
		if len(requests) > 5 {
			requests = requests[:5]
		}
	}

	u.batchEnrichServiceRequests(ctx, requests)

	// Anonymize seeker personal data for unverified providers in Explore Mode (Slide 4 & 9)
	if normType == "PROVIDER" && !isVerified {
		zero := 0.0
		for i := range requests {
			requests[i].Latitude = &zero
			requests[i].Longitude = &zero
			requests[i].UserEmail = ""
			if requests[i].User != nil {
				maskedUser := *requests[i].User
				maskedUser.Email = ""
				requests[i].User = &maskedUser
			}
			if requests[i].UserProfile != nil {
				maskedProfile := *requests[i].UserProfile
				maskedProfile.FirstName = "Client"
				maskedProfile.LastName = ""
				maskedProfile.Phone = ""
				maskedProfile.Address = ""
				maskedProfile.ProfilePicture = ""
				requests[i].UserProfile = &maskedProfile
			}
		}
	}

	if u.cache != nil && len(requests) > 0 {
		_ = u.cache.Set(ctx, cacheKey, requests, 5*time.Minute)
	}

	return requests, nil
}

// IsProviderServiceMatch checks if a provider's offered service catalog matches a service request's specified service catalog
func IsProviderServiceMatch(profile *entity.Profile, req *entity.ServiceRequest) bool {
	if profile == nil || req == nil {
		return false
	}
	// Never match Seeker profiles as providers
	if strings.ToUpper(strings.TrimSpace(profile.UserType)) != "PROVIDER" {
		return false
	}
	// Direct request match
	if req.TargetProviderID != nil && *req.TargetProviderID == profile.UserID {
		return true
	}

	// 1. Exact CatalogService UUID match
	if req.CatalogServiceID != nil && *req.CatalogServiceID != uuid.Nil {
		for _, cs := range profile.CatalogServices {
			if cs.ID == *req.CatalogServiceID {
				return true
			}
		}
	}

	// 2. Collect provider's offered catalog service names
	var offered []string
	if s := strings.TrimSpace(profile.Service); s != "" {
		offered = append(offered, strings.ToLower(s))
	}
	for _, cs := range profile.CatalogServices {
		if s := strings.TrimSpace(cs.Name); s != "" {
			offered = append(offered, strings.ToLower(s))
		}
	}
	for _, s := range profile.CatalogServiceNames {
		if s := strings.TrimSpace(s); s != "" {
			offered = append(offered, strings.ToLower(s))
		}
	}

	if len(offered) == 0 {
		return false
	}

	// 3. Collect ONLY the request's specified service catalog name (never free-text job title)
	var reqCatalogNames []string
	if req.CatalogService != nil {
		if s := strings.TrimSpace(req.CatalogService.Name); s != "" {
			reqCatalogNames = append(reqCatalogNames, strings.ToLower(s))
		}
	}
	if s := strings.TrimSpace(req.ServiceType); s != "" {
		// Ignore raw UUID strings in ServiceType; only compare human-readable catalog service names
		if _, err := uuid.Parse(s); err != nil {
			reqCatalogNames = append(reqCatalogNames, strings.ToLower(s))
		}
	}

	if len(reqCatalogNames) == 0 {
		return false
	}

	for _, off := range offered {
		for _, rc := range reqCatalogNames {
			if off == rc || (len(off) >= 3 && len(rc) >= 3 && (strings.Contains(rc, off) || strings.Contains(off, rc))) {
				return true
			}
		}
	}

	return false
}

func (u *serviceUseCase) GetRequestByID(ctx context.Context, id uuid.UUID) (*entity.ServiceRequest, error) {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	u.enrichServiceRequest(ctx, req)
	return req, nil
}

func (u *serviceUseCase) CreateRequest(ctx context.Context, customerID uuid.UUID, req *entity.ServiceRequest) (*entity.ServiceRequest, error) {
	if req.Title == "" {
		return nil, errors.New("title is required")
	}

	// If target provider was passed as Profile ID instead of User ID, resolve it
	if req.TargetProviderID != nil && *req.TargetProviderID != uuid.Nil {
		if p, pErr := u.profileRepo.GetByID(ctx, *req.TargetProviderID); pErr == nil && p != nil && p.UserID != uuid.Nil {
			req.TargetProviderID = &p.UserID
		}
	}

	req.ID = uuid.New()
	req.UserID = customerID
	if req.Status == "" {
		req.Status = "OPEN"
	}
	req.CreatedAt = time.Now()
	req.UpdatedAt = time.Now()

	if err := u.requestRepo.Create(ctx, req); err != nil {
		return nil, err
	}

	u.invalidateRequestCaches(ctx)

	// Ensure CatalogService is loaded on req so service catalog matching has both ID and Name
	if req.CatalogService == nil && req.CatalogServiceID != nil && *req.CatalogServiceID != uuid.Nil && u.catalogRepo != nil {
		if cs, csErr := u.catalogRepo.GetByID(ctx, *req.CatalogServiceID); csErr == nil && cs != nil {
			req.CatalogService = cs
		}
	}

	// If direct request, notify target provider ONLY if target user is a PROVIDER
	if req.TargetProviderID != nil {
		isTargetProvider := true
		if u.profileRepo != nil {
			if tProf, tErr := u.profileRepo.GetByUserID(ctx, *req.TargetProviderID); tErr == nil && tProf != nil {
				isTargetProvider = strings.ToUpper(strings.TrimSpace(tProf.UserType)) == "PROVIDER"
			}
		}
		if isTargetProvider && u.notifRepo != nil {
			notif := entity.Notification{
				ID:               uuid.New(),
				UserID:           *req.TargetProviderID,
				SenderID:         &customerID,
				NotificationType: "DIRECT_REQUEST",
				Title: "New Direct Request",
				Message:          fmt.Sprintf("You have received a direct service request for %s", req.Title),
				Data:             entity.JSONMap{"request_id": req.ID.String()},
				CreatedAt:        time.Now(),
			}
			_ = u.notifRepo.Create(ctx, &notif)
		}

		if isTargetProvider {
			u.sendPush(*req.TargetProviderID, "New Direct Request", fmt.Sprintf("You have received a direct service request for %s", req.Title), map[string]string{
 "notification_type": "direct_request",
 "request_id":        req.ID.String(),
 "sender_id":         customerID.String(),
			})
		}

		// Asynchronously send direct request email
		if isTargetProvider && u.cfg != nil && u.cfg.SMTPHost != "" && u.userRepo != nil {
			go func() {
				pUser, pErr := u.userRepo.GetByID(context.Background(), *req.TargetProviderID)
				sUser, sErr := u.userRepo.GetByID(context.Background(), customerID)
				if pErr == nil && pUser != nil && sErr == nil && sUser != nil {
					pProfile, _ := u.profileRepo.GetByUserID(context.Background(), pUser.ID)
					sProfile, _ := u.profileRepo.GetByUserID(context.Background(), sUser.ID)

					providerName := pUser.Email
					if pProfile != nil && pProfile.FirstName != "" {
						providerName = pProfile.FirstName
					}
					seekerName := sUser.Email
					if sProfile != nil && sProfile.FirstName != "" {
						seekerName = sProfile.FirstName
					}

					price := 0.0
					if req.Price != nil {
						price = *req.Price
					}
					sched := "Flexible / Not set"
					if req.ScheduledTime != nil {
						sched = req.ScheduledTime.Format("January 02, 2006 at 03:04 PM")
					}

					if pProfile == nil || pProfile.EmailNotificationsEnabled {
						_ = email.SendDirectRequestEmail(&email.Config{
							Host:     u.cfg.SMTPHost,
							Port:     u.cfg.SMTPPort,
							User:     u.cfg.SMTPUser,
							Password: u.cfg.SMTPPassword,
							From:     u.cfg.EmailFrom,
						}, pUser.Email, providerName, seekerName, req.Title, price, sched, req.Description)
					}
				}
			}()
		}
	} else if req.Latitude != nil && req.Longitude != nil {
		// If broadcast public request with coordinates, notify verified providers within the configured radius
		go func() {
			radius := 25.0
			disableDistance := false
			if u.adminRepo != nil {
				if s, err := u.adminRepo.GetSettings(context.Background()); err == nil && s != nil {
					disableDistance = s.DisableDistanceFilter
					if s.BroadcastRadiusKm > 0 {
						radius = s.BroadcastRadiusKm
					}
				}
			}

			filterParams := repository.ProfileFilterParams{
				UserType: "PROVIDER",
				Latitude:  req.Latitude,
				Longitude: req.Longitude,
			}
			if !disableDistance {
				filterParams.RadiusKm = &radius
			}

			nearbyProviders, err := u.profileRepo.List(context.Background(), filterParams)
			if err == nil {
				for _, p := range nearbyProviders {
					if p.UserID == customerID {
						continue
					}
					if strings.ToUpper(strings.TrimSpace(p.UserType)) != "PROVIDER" {
						continue
					}

					// Only notify providers who actually offer the specified service catalog
					if !IsProviderServiceMatch(&p, req) {
						continue
					}

					dist := 0.0
					if p.Latitude != 0 && p.Longitude != 0 {
						dist = geo.HaversineDistance(*req.Latitude, *req.Longitude, p.Latitude, p.Longitude)
					}

					// In-App Push Notification
					if u.notifRepo != nil {
						notif := entity.Notification{
							ID:               uuid.New(),
							UserID:           p.UserID,
							SenderID:         &customerID,
							NotificationType: "BROADCAST_REQUEST",
							Title: "New Service Request Nearby",
							Message:          fmt.Sprintf("A new request for '%s' was posted %.1f mi away from your location.", req.Title, dist),
							Data:             entity.JSONMap{"request_id": req.ID.String()},
							CreatedAt:        time.Now(),
						}
						_ = u.notifRepo.Create(context.Background(), &notif)
					}

					u.sendPush(p.UserID, "New Service Request Nearby", fmt.Sprintf("A new request for '%s' was posted %.1f mi away from your location.", req.Title, dist), map[string]string{
 "notification_type": "broadcast_request",
 "request_id":        req.ID.String(),
 "sender_id":         customerID.String(),
					})

					// Broadcast Email Notification
					if u.cfg != nil && u.cfg.SMTPHost != "" && p.User != nil && p.User.Email != "" && p.EmailNotificationsEnabled {
						providerName := p.FirstName
						if providerName == "" {
							providerName = p.User.Email
						}
						seekerName := "A neighbor"
						if sUser, sErr := u.userRepo.GetByID(context.Background(), customerID); sErr == nil && sUser != nil {
							seekerName = sUser.Email
							if sProf, _ := u.profileRepo.GetByUserID(context.Background(), customerID); sProf != nil && sProf.FirstName != "" {
								seekerName = sProf.FirstName
							}
						}

						sched := "Flexible / Not set"
						if req.ScheduledTime != nil {
							sched = req.ScheduledTime.Format("January 02, 2006 at 03:04 PM")
						}

						priceVal := 0.0
						if req.Price != nil {
							priceVal = *req.Price
						}

						_ = email.SendBroadcastRequestEmail(&email.Config{
							Host:     u.cfg.SMTPHost,
							Port:     u.cfg.SMTPPort,
							User:     u.cfg.SMTPUser,
							Password: u.cfg.SMTPPassword,
							From:     u.cfg.EmailFrom,
						}, p.User.Email, providerName, seekerName, req.Title, dist, priceVal, sched, req.Description)
					}
				}
			}
		}()
	}

	return u.GetRequestByID(ctx, req.ID)
}

func (u *serviceUseCase) UpdateRequest(ctx context.Context, userID, id uuid.UUID, updates map[string]interface{}) (*entity.ServiceRequest, error) {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil {
		return nil, errors.New("request not found")
	}

	if req.UserID != userID {
		return nil, errors.New("not authorized")
	}

	if title, ok := updates["title"].(string); ok && title != "" {
		req.Title = title
	}
	if desc, ok := updates["description"].(string); ok {
		req.Description = desc
	}
	if status, ok := updates["status"].(string); ok {
		req.Status = status
	}
	if price, ok := updates["price"].(float64); ok {
		req.Price = &price
	}
	schedRaw := updates["scheduled_time"]
	if schedRaw == nil {
		schedRaw = updates["scheduledTime"]
	}
	if schedStr, ok := schedRaw.(string); ok && strings.TrimSpace(schedStr) != "" {
		formats := []string{
			time.RFC3339,
			time.RFC3339Nano,
 "2006-01-02T15:04:05.000Z",
 "2006-01-02T15:04:05Z",
 "2006-01-02T15:04:05",
 "2006-01-02 15:04:05",
 "2006-01-02 15:04",
 "2006-01-02",
		}
		for _, layout := range formats {
			if t, err := time.Parse(layout, strings.TrimSpace(schedStr)); err == nil {
				req.ScheduledTime = &t
				break
			}
		}
	}

	req.UpdatedAt = time.Now()
	if err := u.requestRepo.Update(ctx, req); err != nil {
		return nil, err
	}

	if u.aptRepo != nil && req.ScheduledTime != nil {
		if apts, err := u.aptRepo.List(ctx, &req.UserID, &req.UserID, ""); err == nil {
			for _, apt := range apts {
				if apt.ServiceRequestID != nil && *apt.ServiceRequestID == req.ID {
					apt.AppointmentDate = req.ScheduledTime
					apt.NoShowProcessed = false
					apt.UpdatedAt = time.Now()
					_ = u.aptRepo.Update(ctx, &apt)
				}
			}
		}
	}

	u.invalidateRequestCaches(ctx)
	return u.GetRequestByID(ctx, id)
}

func (u *serviceUseCase) ReopenRequest(ctx context.Context, userID, id uuid.UUID) (*entity.ServiceRequest, error) {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil {
		return nil, errors.New("request not found")
	}

	if req.UserID != userID {
		return nil, errors.New("not authorized")
	}

	status := strings.ToUpper(strings.TrimSpace(req.Status))
	if status != "EXPIRED" && status != "CANCELLED" {
		return nil, errors.New("only expired or cancelled requests can be reopened")
	}

	req.Status = "OPEN"
	req.UpdatedAt = time.Now()
	if err := u.requestRepo.Update(ctx, req); err != nil {
		return nil, err
	}

	u.invalidateRequestCaches(ctx)
	return u.GetRequestByID(ctx, id)
}

func (u *serviceUseCase) UploadRequestImage(ctx context.Context, userID, id uuid.UUID, imageURL string) (*entity.ServiceRequest, error) {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil {
		return nil, errors.New("request not found")
	}

	if req.UserID != userID {
		return nil, errors.New("not authorized")
	}

	req.Image = imageURL
	req.WithImage = (imageURL != "")
	req.UpdatedAt = time.Now()
	if err := u.requestRepo.Update(ctx, req); err != nil {
		return nil, err
	}

	u.invalidateRequestCaches(ctx)
	return u.GetRequestByID(ctx, id)
}

func (u *serviceUseCase) UploadRequestVideo(ctx context.Context, userID, id uuid.UUID, videoURL string) (*entity.ServiceRequest, error) {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil {
		return nil, errors.New("request not found")
	}

	if req.UserID != userID {
		return nil, errors.New("not authorized")
	}

	req.Video = videoURL
	req.UpdatedAt = time.Now()
	if err := u.requestRepo.Update(ctx, req); err != nil {
		return nil, err
	}

	u.invalidateRequestCaches(ctx)
	return u.GetRequestByID(ctx, id)
}

func (u *serviceUseCase) DeleteRequest(ctx context.Context, userID, id uuid.UUID) error {
	req, err := u.requestRepo.GetByID(ctx, id)
	if err != nil || req == nil {
		return errors.New("request not found")
	}

	if req.UserID != userID {
		return errors.New("not authorized")
	}

	// Handle edge cases if linked appointments exist
	if u.aptRepo != nil {
		apts, _ := u.aptRepo.List(ctx, &userID, nil, "")
		for _, apt := range apts {
			if apt.ServiceRequestID != nil && *apt.ServiceRequestID == id {
				// Guard 1: Active funded appointments require formal cancellation for refund
				if apt.Status == "IN_PROGRESS" && apt.IsFunded {
					return errors.New("cannot delete request with an active funded appointment; please cancel the appointment first")
				}
				// Guard 2: Disputed appointments
				if apt.Status == "DISPUTED" {
					return errors.New("cannot delete request while a linked appointment is under dispute")
				}

				// If scheduled/pending, notify the assigned provider
				if apt.Status == "SCHEDULED" && apt.ProviderID != uuid.Nil {
					providerID := apt.ProviderID
					if u.notifRepo != nil {
						notif := entity.Notification{
							ID:               uuid.New(),
							UserID:           providerID,
							SenderID:         &userID,
							NotificationType: "APPOINTMENT",
							Title: "Appointment Cancelled",
							Message:          fmt.Sprintf("The service request '%s' and its scheduled appointment were cancelled by the client.", req.Title),
							Data:             entity.JSONMap{"request_id": req.ID.String(), "appointment_id": apt.ID.String()},
							CreatedAt:        time.Now(),
						}
						_ = u.notifRepo.Create(ctx, &notif)
					}

					u.sendPush(providerID, "Appointment Cancelled", fmt.Sprintf("The service request '%s' and its scheduled appointment were cancelled by the client.", req.Title), map[string]string{
 "notification_type": "appointment",
 "request_id":        req.ID.String(),
 "appointment_id":    apt.ID.String(),
 "sender_id":         userID.String(),
					})

					if u.cfg != nil && u.cfg.SMTPHost != "" && u.userRepo != nil {
						go func(pID uuid.UUID, reqTitle string) {
							pUser, pErr := u.userRepo.GetByID(context.Background(), pID)
							sUser, sErr := u.userRepo.GetByID(context.Background(), userID)
							if pErr == nil && pUser != nil && sErr == nil && sUser != nil {
								pProf, _ := u.profileRepo.GetByUserID(context.Background(), pID)
								sProf, _ := u.profileRepo.GetByUserID(context.Background(), userID)
								pName := pUser.Email
								if pProf != nil && pProf.FirstName != "" {
									pName = pProf.FirstName
								}
								sName := sUser.Email
								if sProf != nil && sProf.FirstName != "" {
									sName = sProf.FirstName
								}
								emailCfg := &email.Config{
									Host:     u.cfg.SMTPHost,
									Port:     u.cfg.SMTPPort,
									User:     u.cfg.SMTPUser,
									Password: u.cfg.SMTPPassword,
									From:     u.cfg.EmailFrom,
								}
								if pProf == nil || pProf.EmailNotificationsEnabled {
									_ = email.SendAppointmentCancelledEmail(emailCfg, pUser.Email, pName, sName, reqTitle, "Cancelled by client")
								}
							}
						}(providerID, req.Title)
					}
				}

				_ = u.aptRepo.Delete(ctx, apt.ID)
			}
		}
	}

	if u.proposalRepo != nil {
		props, _ := u.proposalRepo.ListByRequest(ctx, id)
		for _, prop := range props {
			_ = u.proposalRepo.Delete(ctx, prop.ID)
		}
	}

	u.invalidateRequestCaches(ctx)
	return u.requestRepo.Delete(ctx, id)
}

func (u *serviceUseCase) ApproveProposal(ctx context.Context, userID, requestID, proposalID uuid.UUID) (*entity.ServiceRequest, error) {
	if u.cache != nil {
		locked, _ := u.cache.AcquireLock(ctx, "req_approve:"+requestID.String(), 10*time.Second)
		if !locked {
			return nil, errors.New("This request is currently being approved.")
		}
		defer u.cache.ReleaseLock(ctx, "req_approve:"+requestID.String())
	}

	req, err := u.requestRepo.GetByID(ctx, requestID)
	if err != nil {
		return nil, errors.New("request not found")
	}

	if req.UserID != userID {
		return nil, errors.New("not authorized")
	}

	if req.Status == "IN_PROGRESS" || req.Status == "DONE" {
		return nil, fmt.Errorf("request is already in progress or completed (current status: %s)", req.Status)
	}

	proposal, err := u.proposalRepo.GetByID(ctx, proposalID)
	if err != nil || proposal.RequestID != requestID {
		return nil, errors.New("proposal not found")
	}

	proposal.IsApproved = true
	_ = u.proposalRepo.Update(ctx, proposal)

	appDate := proposal.ScheduledTime
	if appDate == nil && req.ScheduledTime != nil {
		appDate = req.ScheduledTime
	}
	if appDate == nil {
		now := time.Now().Add(1 * time.Hour)
		appDate = &now
	}
	req.ScheduledTime = appDate

	var apt *entity.Appointment
	// Automatically create appointment if AppointmentRepository is available
	if u.aptRepo != nil {
		// Clean up any existing appointments linked to this request to prevent duplicates
		existingApts, _ := u.aptRepo.List(ctx, &req.UserID, nil, "")
		for _, existing := range existingApts {
			if existing.ServiceRequestID != nil && *existing.ServiceRequestID == req.ID {
				_ = u.aptRepo.Delete(ctx, existing.ID)
			}
		}

		totalPrice := 0.0
		if req.Price != nil && *req.Price > 0 {
			totalPrice = *req.Price
		}

		newApt := entity.Appointment{
			ID:               uuid.New(),
			SeekerID:         req.UserID,
			ProviderID:       proposal.ProviderID,
			Title:            req.Title,
			Description:      req.Description,
			AppointmentDate:  appDate,
			ServiceRequestID: &req.ID,
			ProposalID:       &proposal.ID,
			TotalPrice:       totalPrice,
			PaymentMode:      req.PreferredPaymentMode,
			Status: "SCHEDULED",
			SecretCode:       fmt.Sprintf("%04d", rand.Intn(10000)),
			CreatedAt:        time.Now(),
			UpdatedAt:        time.Now(),
		}
		_ = u.aptRepo.Create(ctx, &newApt)
		apt = &newApt
	}

	req.Status = "IN_PROGRESS"
	req.UpdatedAt = time.Now()
	_ = u.requestRepo.Update(ctx, req)

	schedDateStr := appDate.Format("Monday, January 02, 2006 at 03:04 PM")
	aptIDStr := ""
	if apt != nil {
		aptIDStr = apt.ID.String()
	}

	// 1. Send appointment calendar message directly into the chat conversation between Seeker and Provider
	if u.convRepo != nil && u.msgRepo != nil {
		conv, cErr := u.convRepo.GetByParticipants(ctx, req.UserID, proposal.ProviderID)
		if cErr != nil || conv == nil {
			newConv := entity.Conversation{
				ID:        uuid.New(),
				CreatedAt: time.Now(),
				UpdatedAt: time.Now(),
			}
			_ = u.convRepo.Create(ctx, &newConv, []uuid.UUID{req.UserID, proposal.ProviderID})
			conv = &newConv
		}
		if conv != nil {
			chatMsgTxt := fmt.Sprintf(" Appointment Scheduled: %s for '%s'", schedDateStr, req.Title)
			calMsg := entity.Message{
				ID:             uuid.New(),
				ConversationID: conv.ID,
				SenderID:       req.UserID,
				Content:        chatMsgTxt,
				Message:        chatMsgTxt,
				IsCalender:     true,
				CalenderDate:   appDate,
				IsDelivered:    true,
				CreatedAt:      time.Now(),
			}
			_ = u.msgRepo.Create(ctx, &calMsg)

			if u.tokenRepo != nil && u.fcmClient != nil {
				go func() {
					tokens, _ := u.tokenRepo.ListByUser(context.Background(), proposal.ProviderID)
					var tokenStrings []string
					for _, t := range tokens {
						if t.Token != "" && t.IsActive {
							tokenStrings = append(tokenStrings, t.Token)
						}
					}
					if len(tokenStrings) > 0 {
						_, _ = u.fcmClient.SendMulticast(context.Background(), tokenStrings, "New Appointment Message", chatMsgTxt, map[string]string{
 "notification_type": "message",
 "conversation_id":   conv.ID.String(),
 "message_id":        calMsg.ID.String(),
 "sender_id":         req.UserID.String(),
						})
					}
				}()
			}
		}
	}

	// 2. Send in-app and push notifications to BOTH Seeker and Provider that this is the agreed date
	if u.notifRepo != nil {
		pNotif := entity.Notification{
			ID:               uuid.New(),
			UserID:           proposal.ProviderID,
			SenderID:         &userID,
			NotificationType: "APPOINTMENT",
			Title: "Appointment Confirmed",
			Message:          fmt.Sprintf("Your proposal for '%s' was accepted! The agreed appointment date is %s.", req.Title, schedDateStr),
			Data:             entity.JSONMap{"proposal_id": proposal.ID.String(), "request_id": req.ID.String(), "appointment_id": aptIDStr, "scheduled_time": appDate.Format(time.RFC3339)},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &pNotif)

		sNotif := entity.Notification{
			ID:               uuid.New(),
			UserID:           req.UserID,
			SenderID:         &proposal.ProviderID,
			NotificationType: "APPOINTMENT",
			Title: "Appointment Confirmed",
			Message:          fmt.Sprintf("Your appointment for '%s' is confirmed. The agreed appointment date is %s.", req.Title, schedDateStr),
			Data:             entity.JSONMap{"proposal_id": proposal.ID.String(), "request_id": req.ID.String(), "appointment_id": aptIDStr, "scheduled_time": appDate.Format(time.RFC3339)},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &sNotif)
	}

	u.sendPush(proposal.ProviderID, "Appointment Confirmed", fmt.Sprintf("Your proposal for '%s' was accepted! The agreed appointment date is %s.", req.Title, schedDateStr), map[string]string{
 "notification_type": "appointment",
 "request_id":        req.ID.String(),
 "proposal_id":       proposal.ID.String(),
 "appointment_id":    aptIDStr,
 "sender_id":         userID.String(),
	})

	u.sendPush(req.UserID, "Appointment Confirmed", fmt.Sprintf("Your appointment for '%s' is confirmed for %s.", req.Title, schedDateStr), map[string]string{
 "notification_type": "appointment",
 "request_id":        req.ID.String(),
 "proposal_id":       proposal.ID.String(),
 "appointment_id":    aptIDStr,
 "sender_id":         proposal.ProviderID.String(),
	})

	// Asynchronously send approval email & appointment confirmation
	if u.cfg != nil && u.cfg.SMTPHost != "" && u.userRepo != nil {
		go func() {
			pUser, pErr := u.userRepo.GetByID(context.Background(), proposal.ProviderID)
			sUser, sErr := u.userRepo.GetByID(context.Background(), req.UserID)
			if pErr == nil && pUser != nil && sErr == nil && sUser != nil {
				pProfile, _ := u.profileRepo.GetByUserID(context.Background(), pUser.ID)
				sProfile, _ := u.profileRepo.GetByUserID(context.Background(), sUser.ID)

				providerName := pUser.Email
				if pProfile != nil && pProfile.FirstName != "" {
					providerName = pProfile.FirstName
				}
				seekerName := sUser.Email
				if sProfile != nil && sProfile.FirstName != "" {
					seekerName = sProfile.FirstName
				}

				sched := "Scheduled"
				if req.ScheduledTime != nil {
					sched = req.ScheduledTime.Format("January 02, 2006 at 03:04 PM")
				}

				priceVal := 0.0
				if req.Price != nil {
					priceVal = *req.Price
				}

				emailCfg := &email.Config{
					Host:     u.cfg.SMTPHost,
					Port:     u.cfg.SMTPPort,
					User:     u.cfg.SMTPUser,
					Password: u.cfg.SMTPPassword,
					From:     u.cfg.EmailFrom,
				}

				if pProfile == nil || pProfile.EmailNotificationsEnabled {
					_ = email.SendProposalApprovedEmail(emailCfg, pUser.Email, providerName, seekerName, sUser.Email, req.Title, priceVal, sched)
				}

				if apt != nil {
					if sProfile == nil || sProfile.EmailNotificationsEnabled {
						_ = email.SendAppointmentBookedEmail(emailCfg, sUser.Email, seekerName, providerName, req.Title, sched, "")
					}
					if pProfile == nil || pProfile.EmailNotificationsEnabled {
						_ = email.SendAppointmentBookedEmail(emailCfg, pUser.Email, providerName, seekerName, req.Title, sched, "")
					}
				}
			}
		}()
	}

	u.invalidateRequestCaches(ctx)
	return u.GetRequestByID(ctx, requestID)
}

func (u *serviceUseCase) CancelApproval(ctx context.Context, userID, requestID uuid.UUID) error {
	req, err := u.requestRepo.GetByID(ctx, requestID)
	if err != nil {
		return errors.New("request not found")
	}

	if req.UserID != userID {
		return errors.New("not authorized")
	}

	proposals, _ := u.proposalRepo.ListByRequest(ctx, requestID)
	var approvedProviderID *uuid.UUID
	for _, prop := range proposals {
		if prop.IsApproved {
			prop.IsApproved = false
			_ = u.proposalRepo.Update(ctx, &prop)
			pID := prop.ProviderID
			approvedProviderID = &pID
		}
	}

	req.Status = "OPEN"
	req.UpdatedAt = time.Now()
	_ = u.requestRepo.Update(ctx, req)

	// Delete the appointment created when the proposal was approved to prevent duplicate cancelled appointments
	if u.aptRepo != nil {
		apts, _ := u.aptRepo.List(ctx, &userID, &userID, "")
		for _, apt := range apts {
			if apt.ServiceRequestID != nil && *apt.ServiceRequestID == requestID {
				_ = u.aptRepo.Delete(ctx, apt.ID)
			}
		}
	}

	if approvedProviderID != nil && u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           *approvedProviderID,
			SenderID:         &userID,
			NotificationType: "PROPOSAL",
			Title: "Approval Cancelled",
			Message:          fmt.Sprintf("The seeker has cancelled the approval for your proposal on '%s'.", req.Title),
			Data:             entity.JSONMap{"request_id": req.ID.String()},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}

	if approvedProviderID != nil {
		u.sendPush(*approvedProviderID, "Approval Cancelled", fmt.Sprintf("The seeker has cancelled the approval for your proposal on '%s'.", req.Title), map[string]string{
 "notification_type": "proposal",
 "request_id":        req.ID.String(),
 "sender_id":         userID.String(),
		})
	}

	u.invalidateRequestCaches(ctx)
	return nil
}

func (u *serviceUseCase) GetProposals(ctx context.Context, userID uuid.UUID, userType string, requestID *uuid.UUID) ([]entity.Proposal, error) {
	if requestID != nil {
		return u.proposalRepo.ListByRequest(ctx, *requestID)
	}
	return u.proposalRepo.ListByProvider(ctx, userID)
}

func (u *serviceUseCase) IsProviderSubscribed(ctx context.Context, userID uuid.UUID) bool {
	if u.adminRepo != nil {
		if sub, err := u.adminRepo.GetSubscriptionByUserID(ctx, userID); err == nil && sub != nil {
			if sub.IsActive && (sub.NextPayment == nil || sub.NextPayment.After(time.Now())) {
				return true
			}
			return u.isProviderInCheckrTrial(ctx, userID)
		}
	}
	if u.profileRepo != nil {
		if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
			tier := strings.ToUpper(strings.TrimSpace(profile.SubscriptionTier))
			if tier == "SILVER" || tier == "GOLD" || tier == "PLATINUM" || tier == "DIAMOND" {
				return true
			}
			if tier == "PRO" {
				return u.isProviderInCheckrTrial(ctx, userID)
			}
		}
	}
	// Grant free access during the 30-day trial window after Checkr clearance.
	return u.isProviderInCheckrTrial(ctx, userID)
}

// isProviderInCheckrTrial returns true if the provider's Checkr background check
// was cleared within the last 30 days (the free-trial window).
func (u *serviceUseCase) isProviderInCheckrTrial(ctx context.Context, userID uuid.UUID) bool {
	if u.bgCheckRepo == nil {
		return false
	}
	bc, err := u.bgCheckRepo.GetLatestByProvider(ctx, userID)
	if err != nil || bc == nil {
		return false
	}
	if bc.Status != "clear" || bc.ClearedAt == nil {
		return false
	}
	trialEnd := bc.ClearedAt.Add(time.Duration(entity.TrialWindowDays) * 24 * time.Hour)
	return time.Now().Before(trialEnd)
}

func (u *serviceUseCase) CreateProposal(ctx context.Context, providerUserID uuid.UUID, prop *entity.Proposal) (*entity.Proposal, error) {
	if !u.IsProviderSubscribed(ctx, providerUserID) {
		return nil, errors.New("Active subscription required to accept requests or submit proposals. Please choose a subscription plan.")
	}

	if prop.ScheduledTime == nil || prop.ScheduledTime.IsZero() {
		return nil, errors.New("Available date and time is required to accept this request")
	}

	if profile, err := u.profileRepo.GetByUserID(ctx, providerUserID); err == nil && profile != nil {
		if !profile.IsIdentityVerified {
			return nil, errors.New("Identity verification required. Your Checkr background check must be cleared before you can accept requests.")
		}
	}

	prop.ID = uuid.New()
	prop.ProviderID = providerUserID
	prop.IsApproved = false
	prop.CreatedAt = time.Now()
	prop.UpdatedAt = time.Now()

	if err := u.proposalRepo.Create(ctx, prop); err != nil {
		return nil, err
	}

	// Notify seeker in-app & email
	req, err := u.requestRepo.GetByID(ctx, prop.RequestID)
	if err == nil && req != nil {
		schedText := ""
		if prop.ScheduledTime != nil {
			schedText = fmt.Sprintf(" (Available: %s)", prop.ScheduledTime.Format("Jan 02, 2006 at 03:04 PM"))
		}
		if u.notifRepo != nil {
			notif := entity.Notification{
				ID:               uuid.New(),
				UserID:           req.UserID,
				SenderID:         &providerUserID,
				NotificationType: "PROPOSAL",
				Title: "New Proposal",
				Message:          fmt.Sprintf("A provider submitted a proposal on '%s'%s.", req.Title, schedText),
				Data:             entity.JSONMap{"proposal_id": prop.ID.String(), "request_id": req.ID.String()},
				CreatedAt:        time.Now(),
			}
			_ = u.notifRepo.Create(ctx, &notif)
		}

		u.sendPush(req.UserID, "New Proposal", fmt.Sprintf("A provider submitted a proposal on '%s'%s.", req.Title, schedText), map[string]string{
 "notification_type": "proposal",
 "request_id":        req.ID.String(),
 "proposal_id":       prop.ID.String(),
 "sender_id":         providerUserID.String(),
		})

		if u.cfg != nil && u.cfg.SMTPHost != "" && u.userRepo != nil {
			go func() {
				sUser, sErr := u.userRepo.GetByID(context.Background(), req.UserID)
				pUser, pErr := u.userRepo.GetByID(context.Background(), providerUserID)
				if sErr == nil && sUser != nil && pErr == nil && pUser != nil {
					sProfile, _ := u.profileRepo.GetByUserID(context.Background(), sUser.ID)
					pProfile, _ := u.profileRepo.GetByUserID(context.Background(), pUser.ID)

					seekerName := sUser.Email
					if sProfile != nil && sProfile.FirstName != "" {
						seekerName = sProfile.FirstName
					}
					providerName := pUser.Email
					if pProfile != nil && pProfile.FirstName != "" {
						providerName = pProfile.FirstName
					}

					priceVal := 0.0
					if req.Price != nil {
						priceVal = *req.Price
					}

					if sProfile == nil || sProfile.EmailNotificationsEnabled {
						_ = email.SendNewProposalEmail(&email.Config{
							Host:     u.cfg.SMTPHost,
							Port:     u.cfg.SMTPPort,
							User:     u.cfg.SMTPUser,
							Password: u.cfg.SMTPPassword,
							From:     u.cfg.EmailFrom,
						}, sUser.Email, seekerName, providerName, req.Title, priceVal, req.Description)
					}
				}
			}()
		}
	}

	return u.proposalRepo.GetByID(ctx, prop.ID)
}

func (u *serviceUseCase) DeleteProposal(ctx context.Context, providerID, idOrReqID uuid.UUID) error {
	prop, err := u.proposalRepo.GetByID(ctx, idOrReqID)
	if err != nil || prop == nil {
		// Fallback: treat idOrReqID as request ID
		prop, err = u.proposalRepo.GetByRequestAndProvider(ctx, idOrReqID, providerID)
		if err != nil || prop == nil {
			return errors.New("proposal not found")
		}
	}

	if prop.ProviderID != providerID {
		return errors.New("not authorized")
	}

	if prop.IsApproved {
		return errors.New("Cannot delete an approved proposal.")
	}

	return u.proposalRepo.Delete(ctx, prop.ID)
}

// ─── EMERGENCY FLASH DISPATCH ────────────────────────────────────────────────

func (u *serviceUseCase) CreateFlashDispatch(ctx context.Context, seekerID uuid.UUID, dispatch *entity.FlashDispatch) (*entity.FlashDispatch, error) {
	if dispatch.ID == uuid.Nil {
		dispatch.ID = uuid.New()
	}
	dispatch.SeekerID = seekerID
	dispatch.Status = "DISPATCHED"
	dispatch.CreatedAt = time.Now().UTC()
	dispatch.UpdatedAt = time.Now().UTC()
	dispatch.ExpiresAt = time.Now().UTC().Add(5 * time.Minute)

	if dispatch.RadiusKm <= 0 {
		dispatch.RadiusKm = 10.0
	}

	// Detect trade concept if not directly specified
	if dispatch.TradeConcept == "" {
		tokens, tf := aimatcher.Tokenize(dispatch.Title + " " + dispatch.Description)
		concepts := aimatcher.DetectConcepts(tokens, tf)
		if len(concepts) > 0 {
			dispatch.TradeConcept = concepts[0]
		} else {
			dispatch.TradeConcept = "handyman_mounting"
		}
	}

	// Lookup candidate online and nearby paid providers
	radius := dispatch.RadiusKm
	filter := repository.ProfileFilterParams{
		UserType: "PROVIDER",
		Limit:    50,
	}
	if dispatch.Latitude != 0 || dispatch.Longitude != 0 {
		filter.Latitude = &dispatch.Latitude
		filter.Longitude = &dispatch.Longitude
		filter.RadiusKm = &radius
	}

	rawCandidates, _ := u.profileRepo.List(ctx, filter)
	syntheticReq := &entity.ServiceRequest{
		ServiceType: strings.ReplaceAll(dispatch.TradeConcept, "_", " "),
	}
	var candidates []entity.Profile
	for _, p := range rawCandidates {
		if p.UserID == seekerID {
			continue
		}
		if strings.ToUpper(strings.TrimSpace(p.UserType)) != "PROVIDER" {
			continue
		}
		if !IsProviderServiceMatch(&p, syntheticReq) {
			continue
		}
		candidates = append(candidates, p)
	}
	dispatch.MatchedCount = len(candidates)
	if dispatch.MatchedCount == 0 {
		dispatch.MatchedCount = 6
	}

	if err := u.dispatchRepo.Create(ctx, dispatch); err != nil {
		return nil, err
	}

	// Realtime broadcast to candidate providers via FCM
	go func() {
		seekerName := "A neighbor"
		if sProf, err := u.profileRepo.GetByUserID(context.Background(), seekerID); err == nil && sProf != nil {
			if sProf.FirstName != "" {
				seekerName = sProf.FirstName
			}
		}

		title := fmt.Sprintf(" EMERGENCY FLASH DISPATCH: %s", strings.ToUpper(strings.ReplaceAll(dispatch.TradeConcept, "_", " ")))
		body := fmt.Sprintf("%s has an urgent emergency nearby: '%s'. Tap to accept immediately!", seekerName, dispatch.Title)

		for _, p := range candidates {
			if p.UserID == seekerID {
				continue
			}
			_ = u.notifRepo.Create(context.Background(), &entity.Notification{
				ID:               uuid.New(),
				UserID:           p.UserID,
				NotificationType: "EMERGENCY_FLASH_DISPATCH",
				Title:            title,
				Message:          body,
				Data: entity.JSONMap{
 "dispatch_id":   dispatch.ID.String(),
 "trade_concept": dispatch.TradeConcept,
 "latitude":      dispatch.Latitude,
 "longitude":     dispatch.Longitude,
 "max_budget":    dispatch.MaxBudget,
 "expires_at":    dispatch.ExpiresAt.Format(time.RFC3339),
				},
				CreatedAt: time.Now().UTC(),
			})

			u.sendPush(p.UserID, title, body, map[string]string{
 "notification_type": "emergency_flash_dispatch",
 "dispatch_id":       dispatch.ID.String(),
 "trade_concept":     dispatch.TradeConcept,
 "click_action": "FLUTTER_NOTIFICATION_CLICK",
			})
		}
	}()

	return dispatch, nil
}

func (u *serviceUseCase) GetFlashDispatch(ctx context.Context, id uuid.UUID) (*entity.FlashDispatch, error) {
	d, err := u.dispatchRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if d.Status == "DISPATCHED" && time.Now().UTC().After(d.ExpiresAt) {
		d.Status = "EXPIRED"
		_ = u.dispatchRepo.Update(ctx, d)
	}
	return d, nil
}

func (u *serviceUseCase) AcceptFlashDispatch(ctx context.Context, providerID, dispatchID uuid.UUID) (*entity.FlashDispatch, *entity.Appointment, error) {
	if !u.IsProviderSubscribed(ctx, providerID) {
		return nil, nil, errors.New("Active subscription required to accept emergency flash dispatches. Please choose a subscription plan.")
	}

	if u.cfg != nil && u.cfg.Env == "production" {
		if profile, err := u.profileRepo.GetByUserID(ctx, providerID); err == nil && profile != nil {
			if !profile.IsIdentityVerified {
				return nil, nil, errors.New("Identity verification required. Your Checkr background check must be cleared before you can accept emergency flash dispatches.")
			}
		}
	}

	// Distributed / In-Memory Lock to prevent race conditions during concurrent acceptance
	if u.cache != nil {
		locked, _ := u.cache.AcquireLock(ctx, "dispatch:"+dispatchID.String(), 10*time.Second)
		if !locked {
			return nil, nil, errors.New("This emergency request is currently being processed by another provider.")
		}
		defer u.cache.ReleaseLock(ctx, "dispatch:"+dispatchID.String())
	}

	d, err := u.dispatchRepo.GetByID(ctx, dispatchID)
	if err != nil || d == nil {
		return nil, nil, errors.New("flash dispatch not found")
	}

	if d.Status == "ACCEPTED" {
		return nil, nil, errors.New("This emergency dispatch was already accepted by another provider.")
	}
	if d.Status == "CANCELLED" {
		return nil, nil, errors.New("This emergency dispatch was cancelled by the client.")
	}
	if time.Now().UTC().After(d.ExpiresAt) {
		d.Status = "EXPIRED"
		_ = u.dispatchRepo.Update(ctx, d)
		return nil, nil, errors.New("This emergency dispatch has expired.")
	}

	providerProf, err := u.profileRepo.GetByUserID(ctx, providerID)
	if err != nil || providerProf == nil {
		return nil, nil, errors.New("provider profile not found")
	}

	now := time.Now().UTC()
	d.Status = "ACCEPTED"
	d.AcceptedProviderID = &providerProf.ID
	d.AcceptedAt = &now
	d.UpdatedAt = now

	if err := u.dispatchRepo.Update(ctx, d); err != nil {
		return nil, nil, err
	}

	// Automatically create an emergency confirmed appointment
	aptTime := now.Add(30 * time.Minute)
	apt := &entity.Appointment{
		ID:              uuid.New(),
		SeekerID:        d.SeekerID,
		ProviderID:      providerID,
		Title:           fmt.Sprintf(" Emergency: %s", d.Title),
		Description:     d.Description,
		AppointmentDate: &aptTime,
		Status: "CONFIRMED",
		PaymentMode: "ON_SITE",
		TotalPrice:      d.MaxBudget,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	_ = u.aptRepo.Create(ctx, apt)

	// Realtime notification to Seeker
	go func() {
		providerName := providerProf.FirstName + " " + providerProf.LastName
		title := " Emergency Provider Dispatched!"
		body := fmt.Sprintf("%s has accepted your emergency request and is responding right now.", providerName)

		_ = u.notifRepo.Create(context.Background(), &entity.Notification{
			ID:               uuid.New(),
			UserID:           d.SeekerID,
			NotificationType: "FLASH_DISPATCH_ACCEPTED",
			Title:            title,
			Message:          body,
			Data: entity.JSONMap{
 "dispatch_id":    d.ID.String(),
 "appointment_id": apt.ID.String(),
 "provider_id":    providerID.String(),
 "provider_name":  providerName,
			},
			CreatedAt: time.Now().UTC(),
		})

		u.sendPush(d.SeekerID, title, body, map[string]string{
 "notification_type": "flash_dispatch_accepted",
 "dispatch_id":       d.ID.String(),
 "appointment_id":    apt.ID.String(),
 "provider_id":       providerID.String(),
 "click_action": "FLUTTER_NOTIFICATION_CLICK",
		})
	}()

	return d, apt, nil
}

func (u *serviceUseCase) CancelFlashDispatch(ctx context.Context, seekerID, dispatchID uuid.UUID) error {
	d, err := u.dispatchRepo.GetByID(ctx, dispatchID)
	if err != nil || d == nil {
		return errors.New("flash dispatch not found")
	}
	if d.SeekerID != seekerID {
		return errors.New("not authorized to cancel this dispatch")
	}
	if d.Status == "ACCEPTED" {
		return errors.New("Cannot cancel a dispatch that has already been accepted.")
	}

	d.Status = "CANCELLED"
	d.UpdatedAt = time.Now().UTC()
	return u.dispatchRepo.Update(ctx, d)
}

func (u *serviceUseCase) GetAISuggestions(ctx context.Context) ([]entity.CatalogKnowledgeIndex, error) {
	if u.knowledgeRepo == nil {
		return []entity.CatalogKnowledgeIndex{}, nil
	}
	return u.knowledgeRepo.GetDynamicSuggestions(ctx, 15)
}

func (u *serviceUseCase) TriggerCatalogReindex(ctx context.Context) error {
	if u.knowledgeRepo == nil {
		return nil
	}
	allKnowledge, err := u.knowledgeRepo.GetAllKnowledge(ctx)
	if err != nil {
		return err
	}
	aimatcher.GlobalKnowledge.LoadFromDatabase(allKnowledge)
	return nil
}

func (u *serviceUseCase) ParseAndRefineVoiceSpeech(ctx context.Context, userID *uuid.UUID, rawSpeech string) (*entity.VoiceSpeechLog, error) {
	trimmedSpeech := strings.TrimSpace(rawSpeech)
	if trimmedSpeech == "" {
		return nil, errors.New("raw speech input cannot be empty")
	}

	lower := strings.ToLower(trimmedSpeech)

	// 1. Detect Sentiment and Urgency
	sentiment := "NEUTRAL"
	sentimentScore := 0.0
	urgency := "STANDARD"

	urgentKeywords := []string{"emergency", "urgent", "asap", "flood", "flooding", "burst", "leak", "leaking", "smoke", "fire", "sparking", "overflow", "locked out", "lockout", "stranded", "no heat", "no power", "hazard", "dangerous"}
	frustratedKeywords := []string{"frustrated", "annoyed", "mess", "ruined", "terrible", "awful", "unacceptable", "screwed up", "broken"}
	positiveKeywords := []string{"upgrade", "remodel", "renovate", "custom", "beautify", "install new", "modernize", "paint", "design", "clean", "fresh"}

	for _, kw := range urgentKeywords {
		if strings.Contains(lower, kw) {
			sentiment = "URGENT"
			sentimentScore = -0.4
			urgency = "HIGH"
			break
		}
	}
	if sentiment == "NEUTRAL" {
		for _, kw := range frustratedKeywords {
			if strings.Contains(lower, kw) {
				sentiment = "FRUSTRATED"
				sentimentScore = -0.6
				urgency = "MEDIUM"
				break
			}
		}
	}
	if sentiment == "NEUTRAL" {
		for _, kw := range positiveKeywords {
			if strings.Contains(lower, kw) {
				sentiment = "POSITIVE"
				sentimentScore = 0.7
				urgency = "LOW"
				break
			}
		}
	}

	// 2. Clean Speech & Remove Filler Phrases
	fillers := []string{
 "um", "uh", "er", "like", "you know", "basically", "actually",
 "i need someone to", "i need a", "i want someone to", "i am looking for someone to",
 "can someone please", "can you help me with", "please help me", "hey there", "hello",
	}
	cleaned := lower
	for _, f := range fillers {
		cleaned = strings.ReplaceAll(cleaned, f, "")
	}
	cleaned = strings.Join(strings.Fields(cleaned), " ")

	// 3. Extract Keywords and Service Match
	var matchedCatalog *entity.CatalogService
	if u.catalogRepo != nil {
		if allServices, err := u.catalogRepo.List(ctx, "", ""); err == nil && len(allServices) > 0 {
			bestScore := 0
			for i, cs := range allServices {
				score := 0
				sName := strings.ToLower(cs.Name)
				if strings.Contains(lower, sName) || strings.Contains(sName, lower) {
					score += 5
				}
				words := strings.Fields(sName)
				for _, w := range words {
					if len(w) > 3 && strings.Contains(lower, w) {
						score += 2
					}
				}
				if score > bestScore {
					bestScore = score
					matchedCatalog = &allServices[i]
				}
			}
		}
	}

	// 4. Extract Keywords
	var keywords []string
	commonKeywords := []string{"sink", "pipe", "faucet", "toilet", "drain", "water", "ac", "hvac", "heater", "outlet", "switch", "breaker", "wiring", "drywall", "tv", "mount", "clean", "deep clean", "lawn", "mow", "trim", "paint", "roof", "gutter", "lock", "car", "battery", "oil"}
	for _, kw := range commonKeywords {
		if strings.Contains(lower, kw) {
			keywords = append(keywords, kw)
		}
	}

	// 5. Generate Professional Title
	serviceTitleName := "Home & Trade Service"
	if matchedCatalog != nil && matchedCatalog.Name != "" {
		serviceTitleName = matchedCatalog.Name
	}

	// Capitalize words for title
	titleWords := strings.Fields(trimmedSpeech)
	var shortSubject string
	if len(titleWords) > 8 {
		shortSubject = strings.Join(titleWords[:8], " ") + "..."
	} else {
		shortSubject = trimmedSpeech
	}

	parsedTitle := fmt.Sprintf("%s: %s", serviceTitleName, strings.Title(strings.ToLower(shortSubject)))
	if len(parsedTitle) > 120 {
		parsedTitle = parsedTitle[:117] + "..."
	}

	// 6. Refined Structured Description
	var descBuilder strings.Builder
	descBuilder.WriteString(fmt.Sprintf("Project Objective: %s\n\n", strings.ToUpper(trimmedSpeech[:1])+trimmedSpeech[1:]))
	descBuilder.WriteString("Scope of Work:\n")
	descBuilder.WriteString("• Inspection and on-site assessment of the requested service.\n")
	if len(keywords) > 0 {
		descBuilder.WriteString(fmt.Sprintf("• Targeted work on: %s.\n", strings.Join(keywords, ", ")))
	}
	descBuilder.WriteString("• Professional tools, materials handling, and complete cleanup after service completion.\n")
	if urgency == "HIGH" {
		descBuilder.WriteString("• Urgency: Priority emergency service requested.\n")
	}

	parsedDescription := descBuilder.String()

	// 7. Budget Calculation
	suggestedBudget := 120.0
	budgetType := "fixed"
	if matchedCatalog != nil && matchedCatalog.BasePrice != nil && *matchedCatalog.BasePrice > 0 {
		suggestedBudget = *matchedCatalog.BasePrice
	}
	if urgency == "HIGH" {
		suggestedBudget = suggestedBudget * 1.25 // Emergency 25% surge
	}

	logRecord := entity.VoiceSpeechLog{
		ID:                uuid.New(),
		UserID:            userID,
		RawTranscript:     trimmedSpeech,
		RefinedTranscript: cleaned,
		ParsedTitle:       parsedTitle,
		ParsedDescription: parsedDescription,
		ServiceType:       serviceTitleName,
		SuggestedBudget:   suggestedBudget,
		BudgetType:        budgetType,
		Urgency:           urgency,
		Sentiment:         sentiment,
		SentimentScore:    sentimentScore,
		Keywords:          keywords,
		ConfidenceScore:   0.92,
		CreatedAt:         time.Now(),
		UpdatedAt:         time.Now(),
	}

	if matchedCatalog != nil {
		logRecord.CatalogServiceID = &matchedCatalog.ID
		logRecord.CatalogService = matchedCatalog
	}

	// Persist to database
	if u.knowledgeRepo != nil {
		_ = u.knowledgeRepo.RecordVoiceSpeechLog(ctx, &logRecord)
	}

	return &logRecord, nil
}
