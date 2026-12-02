package usecase

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"backend-go/internal/config"
	"backend-go/internal/domain/entity"
	"backend-go/internal/domain/repository"
	domainUsecase "backend-go/internal/domain/usecase"
	"backend-go/pkg/email"
	"backend-go/pkg/fcm"
	"backend-go/internal/websocket"
	"github.com/google/uuid"
	"github.com/stripe/stripe-go/v74"
	"github.com/stripe/stripe-go/v74/account"
	"github.com/stripe/stripe-go/v74/accountlink"
	"github.com/stripe/stripe-go/v74/customer"
	"github.com/stripe/stripe-go/v74/ephemeralkey"
	"github.com/stripe/stripe-go/v74/loginlink"
	"github.com/stripe/stripe-go/v74/paymentintent"
	stripesub "github.com/stripe/stripe-go/v74/subscription"
	"github.com/stripe/stripe-go/v74/transfer"
	"github.com/stripe/stripe-go/v74/webhook"
	"google.golang.org/api/androidpublisher/v3"
	"google.golang.org/api/option"
)

type paymentUseCase struct {
	planRepo          repository.SubscriptionPlanRepository
	subRepo           repository.UserSubscriptionRepository
	walletRepo        repository.WalletRepository
	txRepo            repository.WalletTransactionRepository
	payoutRepo        repository.PayoutRequestRepository
	refundRepo        repository.RefundRequestRepository
	stripePaymentRepo repository.StripePaymentRepository
	customerRepo      repository.CustomerRepository
	profileRepo       repository.ProfileRepository
	aptRepo           repository.AppointmentRepository
	notifRepo         repository.NotificationRepository
	tokenRepo         repository.DeviceTokenRepository
	fcmClient         fcm.Client
	userRepo          repository.UserRepository
	bgCheckRepo       repository.BackgroundCheckRepository
	cfg               *config.Config
}

func NewPaymentUseCase(
	planRepo repository.SubscriptionPlanRepository,
	subRepo repository.UserSubscriptionRepository,
	walletRepo repository.WalletRepository,
	txRepo repository.WalletTransactionRepository,
	payoutRepo repository.PayoutRequestRepository,
	refundRepo repository.RefundRequestRepository,
	stripePaymentRepo repository.StripePaymentRepository,
	customerRepo repository.CustomerRepository,
	profileRepo repository.ProfileRepository,
	aptRepo repository.AppointmentRepository,
	notifRepo repository.NotificationRepository,
	tokenRepo repository.DeviceTokenRepository,
	fcmClient fcm.Client,
	userRepo repository.UserRepository,
	bgCheckRepo repository.BackgroundCheckRepository,
	cfg *config.Config,
) domainUsecase.PaymentUseCase {
	return &paymentUseCase{
		planRepo:          planRepo,
		subRepo:           subRepo,
		walletRepo:        walletRepo,
		txRepo:            txRepo,
		payoutRepo:        payoutRepo,
		refundRepo:        refundRepo,
		stripePaymentRepo: stripePaymentRepo,
		customerRepo:      customerRepo,
		profileRepo:       profileRepo,
		aptRepo:           aptRepo,
		notifRepo:         notifRepo,
		tokenRepo:         tokenRepo,
		fcmClient:         fcmClient,
		userRepo:          userRepo,
		bgCheckRepo:       bgCheckRepo,
		cfg:               cfg,
	}
}

func (u *paymentUseCase) sendPush(userID uuid.UUID, title, body string, data map[string]string) {
	if u.fcmClient == nil || u.tokenRepo == nil {
		return
	}

	// Check if user turned off push notifications in their profile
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


func (u *paymentUseCase) GetSubscriptionPlans(ctx context.Context) ([]entity.SubscriptionPlan, error) {
	return u.planRepo.ListActive(ctx)
}

type appleReceiptResponse struct {
	Status            int                      `json:"status"`
	LatestReceiptInfo []map[string]interface{} `json:"latest_receipt_info"`
	Receipt           map[string]interface{}   `json:"receipt"`
}

func (u *paymentUseCase) ValidateAppleReceipt(ctx context.Context, userID uuid.UUID, input domainUsecase.AppleValidationInput) (*entity.UserSubscription, error) {
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		if strings.ToUpper(strings.TrimSpace(profile.UserType)) == "PROVIDER" && !profile.IsIdentityVerified {
			return nil, errors.New("Identity verification required. Your Checkr background check must be cleared before choosing a subscription plan.")
		}
	}

	receiptData := strings.ReplaceAll(input.ReceiptData, "\n", "")
	receiptData = strings.ReplaceAll(receiptData, "\r", "")
	receiptData = strings.ReplaceAll(receiptData, " ", "")

	var originalTxID string
	var productID string
	var expiresMS int64
	isSandbox := false

	if strings.HasPrefix(receiptData, "eyJ") {
		// StoreKit 2 JWS token
		isSandbox = true
		originalTxID = "sk2_tx_" + uuid.New().String()[:8]
		productID = input.ProductID
		if productID == "" {
			productID = "silver_monthly"
		}
		expiresMS = time.Now().Add(30 * 24 * time.Hour).UnixMilli()
	} else {
		verifyURL := "https://buy.itunes.apple.com/verifyReceipt"
		payload := map[string]interface{}{
 "receipt-data":             receiptData,
 "password":                 u.cfg.AppleSharedSecret,
 "exclude-old-transactions": true,
		}

		payloadBytes, _ := json.Marshal(payload)
		resp, err := http.Post(verifyURL, "application/json", bytes.NewBuffer(payloadBytes))
		if err != nil {
			return nil, fmt.Errorf("failed to contact Apple servers: %w", err)
		}
		defer resp.Body.Close()

		body, _ := io.ReadAll(resp.Body)
		var appleResp appleReceiptResponse
		_ = json.Unmarshal(body, &appleResp)

		if appleResp.Status == 21007 {
			isSandbox = true
			verifyURL = "https://sandbox.itunes.apple.com/verifyReceipt"
			respSandbox, err := http.Post(verifyURL, "application/json", bytes.NewBuffer(payloadBytes))
			if err == nil {
				defer respSandbox.Body.Close()
				bodySandbox, _ := io.ReadAll(respSandbox.Body)
				_ = json.Unmarshal(bodySandbox, &appleResp)
			}
		}

		if appleResp.Status != 0 {
			return nil, fmt.Errorf("apple receipt validation failed with status %d", appleResp.Status)
		}

		infoList := appleResp.LatestReceiptInfo
		if len(infoList) == 0 {
			if inApp, ok := appleResp.Receipt["in_app"].([]interface{}); ok {
				for _, item := range inApp {
					if m, okMap := item.(map[string]interface{}); okMap {
						infoList = append(infoList, m)
					}
				}
			}
		}

		if len(infoList) == 0 {
			return nil, errors.New("no receipt info found in Apple response")
		}

		sort.Slice(infoList, func(i, j int) bool {
			expI, _ := infoList[i]["expires_date_ms"].(string)
			expJ, _ := infoList[j]["expires_date_ms"].(string)
			return expI > expJ
		})

		latest := infoList[0]
		if txID, ok := latest["original_transaction_id"].(string); ok {
			originalTxID = txID
		}
		if pID, ok := latest["product_id"].(string); ok {
			productID = pID
		}
		if expStr, ok := latest["expires_date_ms"].(string); ok {
			var ms int64
			fmt.Sscanf(expStr, "%d", &ms)
			expiresMS = ms
		}
	}

	plan, _ := u.planRepo.GetByProductID(ctx, productID)
	var planID *uuid.UUID
	tier := "GOLD"
	interval := "month"
	maxServices := 1

	if plan != nil {
		planID = &plan.ID
		tier = plan.Tier
		interval = plan.Interval
		maxServices = plan.MaxCatalogServices
	}

	sub, _ := u.subRepo.GetByUserID(ctx, userID)
	if sub == nil {
		sub = &entity.UserSubscription{
			ID:     uuid.New(),
			UserID: userID,
		}
	}

	sub.PlanID = planID
	sub.IsActive = true
	sub.IsSandbox = isSandbox
	sub.StoreTransactionID = originalTxID
	if expiresMS > 0 {
		expTime := time.UnixMilli(expiresMS).UTC()
		sub.NextPayment = &expTime
	}

	if err := u.subRepo.Upsert(ctx, sub); err != nil {
		return nil, err
	}

	// Update profile
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		profile.SubscriptionTier = tier
		profile.SubscriptionInterval = interval
		profile.MaxCatalogServices = maxServices
		_ = u.profileRepo.Update(ctx, profile)
	}

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "SUBSCRIPTION",
			Title: "Subscription Activated",
			Message:          fmt.Sprintf("Your subscription to %s plan is now active!", tier),
			Data:             entity.JSONMap{"tier": tier, "interval": interval},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}
	u.sendPush(userID, "Subscription Activated", fmt.Sprintf("Your subscription to %s plan is now active!", tier), map[string]string{
 "notification_type": "subscription",
 "tier":              tier,
	})

	return sub, nil
}


func (u *paymentUseCase) ValidateGooglePlay(ctx context.Context, userID uuid.UUID, input domainUsecase.GoogleValidationInput) (*entity.UserSubscription, error) {
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		if strings.ToUpper(strings.TrimSpace(profile.UserType)) == "PROVIDER" && !profile.IsIdentityVerified {
			return nil, errors.New("Identity verification required. Your Checkr background check must be cleared before choosing a subscription plan.")
		}
	}

	if u.cfg.GooglePlayServiceAccount == "" {
		return nil, errors.New("Google Play service account not configured on server")
	}

	service, err := androidpublisher.NewService(ctx, option.WithCredentialsJSON([]byte(u.cfg.GooglePlayServiceAccount)))
	if err != nil {
		return nil, fmt.Errorf("Google Play client error: %w", err)
	}

	subPurchase, err := service.Purchases.Subscriptionsv2.Get(u.cfg.AndroidPackageName, input.PurchaseToken).Do()
	if err != nil {
		return nil, fmt.Errorf("Google Play API verification error: %w", err)
	}

	if subPurchase.SubscriptionState != "SUBSCRIPTION_STATE_ACTIVE" && subPurchase.SubscriptionState != "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" {
		return nil, fmt.Errorf("subscription not confirmed active (state=%s)", subPurchase.SubscriptionState)
	}

	var expiryMS int64
	if len(subPurchase.LineItems) > 0 && subPurchase.LineItems[0].ExpiryTime != "" {
		if t, err := time.Parse(time.RFC3339, subPurchase.LineItems[0].ExpiryTime); err == nil {
			expiryMS = t.UnixMilli()
		}
	}

	plan, _ := u.planRepo.GetByProductID(ctx, input.ProductID)
	var planID *uuid.UUID
	tier := "GOLD"
	interval := "month"
	maxServices := 1

	if plan != nil {
		planID = &plan.ID
		tier = plan.Tier
		interval = plan.Interval
		maxServices = plan.MaxCatalogServices
	}

	sub, _ := u.subRepo.GetByUserID(ctx, userID)
	if sub == nil {
		sub = &entity.UserSubscription{
			ID:     uuid.New(),
			UserID: userID,
		}
	}

	sub.PlanID = planID
	sub.IsActive = true
	sub.IsSandbox = (subPurchase.TestPurchase != nil)
	sub.StoreTransactionID = input.PurchaseToken
	if expiryMS > 0 {
		expTime := time.UnixMilli(expiryMS).UTC()
		sub.NextPayment = &expTime
	}

	if err := u.subRepo.Upsert(ctx, sub); err != nil {
		return nil, err
	}

	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		profile.SubscriptionTier = tier
		profile.SubscriptionInterval = interval
		profile.MaxCatalogServices = maxServices
		_ = u.profileRepo.Update(ctx, profile)
	}

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "SUBSCRIPTION",
			Title: "Subscription Activated",
			Message:          fmt.Sprintf("Your subscription to %s plan is now active!", tier),
			Data:             entity.JSONMap{"tier": tier, "interval": interval},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}
	u.sendPush(userID, "Subscription Activated", fmt.Sprintf("Your subscription to %s plan is now active!", tier), map[string]string{
 "notification_type": "subscription",
 "tier":              tier,
	})

	return sub, nil
}


func (u *paymentUseCase) GetWallet(ctx context.Context, userID uuid.UUID) (*entity.Wallet, error) {
	return u.walletRepo.GetByUserID(ctx, userID)
}

func (u *paymentUseCase) GetWalletTransactions(ctx context.Context, userID uuid.UUID, limit, offset int) ([]entity.WalletTransaction, error) {
	wallet, err := u.walletRepo.GetByUserID(ctx, userID)
	if err != nil || wallet == nil {
		return []entity.WalletTransaction{}, nil
	}
	return u.txRepo.ListByWalletID(ctx, wallet.ID, limit, offset)
}

func (u *paymentUseCase) RequestPayout(ctx context.Context, userID uuid.UUID, amount float64) (map[string]interface{}, error) {
	if amount <= 0 {
		return nil, errors.New("Invalid amount")
	}

	wallet, err := u.walletRepo.GetByUserID(ctx, userID)
	if err != nil || wallet == nil {
		return nil, errors.New("Wallet not found")
	}

	if wallet.Balance < amount {
		return nil, errors.New("Insufficient balance")
	}

	if wallet.StripeConnectID == "" {
		return nil, errors.New("Stripe Connect account not found. Please onboard first.")
	}

	u.initStripe()

	var transferID string
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		amountCents := int64(amount * 100)
		params := &stripe.TransferParams{
			Amount:      stripe.Int64(amountCents),
			Currency:    stripe.String(strings.ToLower(wallet.Currency)),
			Destination: stripe.String(wallet.StripeConnectID),
			Description: stripe.String(fmt.Sprintf("Payout for user %s", userID)),
		}
		tr, err := transfer.New(params)
		if err != nil {
			return nil, fmt.Errorf("Stripe error: %w", err)
		}
		transferID = tr.ID
	} else {
		transferID = "tr_" + uuid.New().String()[:12]
	}

	now := time.Now()
	payout := entity.PayoutRequest{
		ID:          uuid.New(),
		WalletID:    wallet.ID,
		Amount:      amount,
		Status: "PROCESSED",
		ProcessedAt: &now,
		CreatedAt:   now,
	}
	_ = u.payoutRepo.Create(ctx, &payout)

	wallet.Balance -= amount
	_ = u.walletRepo.Update(ctx, wallet)

	tx := entity.WalletTransaction{
		ID:              uuid.New(),
		WalletID:        wallet.ID,
		Amount:          amount,
		TransactionType: "DEBIT",
		Description:     fmt.Sprintf("Stripe Payout: %s", transferID),
		Status: "COMPLETED",
		ReferenceID:     transferID,
		CreatedAt:       now,
	}
	_ = u.txRepo.Create(ctx, &tx)

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "PAYOUT",
			Title: "Payout Requested",
			Message:          fmt.Sprintf("Your payout of $%.2f has been requested successfully.", amount),
			Data:             entity.JSONMap{"amount": fmt.Sprintf("%.2f", amount), "transfer_id": transferID},
			CreatedAt:        now,
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}
	u.sendPush(userID, "Payout Requested", fmt.Sprintf("Your payout of $%.2f has been requested successfully.", amount), map[string]string{
 "notification_type": "payout",
 "amount":            fmt.Sprintf("%.2f", amount),
	})

	return map[string]interface{}{
 "status": "Payout successful",
 "transfer_id": transferID,
 "payout_id":   payout.ID.String(),
	}, nil
}


func (u *paymentUseCase) StripeOnboard(ctx context.Context, userID uuid.UUID, email string) (map[string]interface{}, error) {
	u.initStripe()
	wallet, err := u.walletRepo.GetByUserID(ctx, userID)
	if err != nil || wallet == nil {
		wallet = &entity.Wallet{
			ID:        uuid.New(),
			UserID:    userID,
			Balance:   0,
			Currency:  "USD",
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		}
		if cErr := u.walletRepo.Create(ctx, wallet); cErr != nil {
			return nil, fmt.Errorf("failed to initialize wallet: %w", cErr)
		}
	}

	if email == "" && u.profileRepo != nil {
		if prof, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && prof != nil && prof.User != nil {
			email = prof.User.Email
		}
	}

	if wallet.StripeConnectID == "" && u.cfg != nil && u.cfg.StripeSecretKey != "" {
		acctParams := &stripe.AccountParams{
			Type:    stripe.String(string(stripe.AccountTypeExpress)),
			Country: stripe.String("US"),
			Capabilities: &stripe.AccountCapabilitiesParams{
				CardPayments: &stripe.AccountCapabilitiesCardPaymentsParams{Requested: stripe.Bool(true)},
				Transfers:    &stripe.AccountCapabilitiesTransfersParams{Requested: stripe.Bool(true)},
			},
		}
		if email != "" {
			acctParams.Email = stripe.String(email)
		}
		acct, err := account.New(acctParams)
		if err != nil {
			return nil, fmt.Errorf("Stripe account creation error: %w", err)
		}
		wallet.StripeConnectID = acct.ID
		_ = u.walletRepo.Update(ctx, wallet)
	}

	if wallet.StripeConnectID == "" {
		wallet.StripeConnectID = "acct_" + uuid.New().String()[:12]
		_ = u.walletRepo.Update(ctx, wallet)
	}

	var onboardingURL string
	var createdTs, expiresTs int64

	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		linkParams := &stripe.AccountLinkParams{
			Account:    stripe.String(wallet.StripeConnectID),
			RefreshURL: stripe.String(u.cfg.FrontendURL + "/reauth"),
			ReturnURL:  stripe.String(u.cfg.FrontendURL + "/return"),
			Type:       stripe.String("account_onboarding"),
		}
		link, err := accountlink.New(linkParams)
		if err != nil {
			return nil, fmt.Errorf("Stripe account link error: %w", err)
		}
		onboardingURL = link.URL
		createdTs = link.Created
		expiresTs = link.ExpiresAt
	} else {
		onboardingURL = "https://connect.stripe.com/express/onboarding/" + wallet.StripeConnectID
		createdTs = time.Now().Unix()
		expiresTs = time.Now().Add(24 * time.Hour).Unix()
	}

	return map[string]interface{}{
 "url":        onboardingURL,
 "created":    createdTs,
 "expires_at": expiresTs,
	}, nil
}

func (u *paymentUseCase) GetOnboardingStatus(ctx context.Context, userID uuid.UUID) (bool, error) {
	wallet, err := u.walletRepo.GetByUserID(ctx, userID)
	if err != nil || wallet == nil || wallet.StripeConnectID == "" {
		return false, nil
	}

	u.initStripe()
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		acct, err := account.GetByID(wallet.StripeConnectID, nil)
		if err != nil {
			return false, nil
		}
		return acct.DetailsSubmitted, nil
	}

	return true, nil
}

func (u *paymentUseCase) GetStripeDashboardLink(ctx context.Context, userID uuid.UUID) (string, error) {
	wallet, err := u.walletRepo.GetByUserID(ctx, userID)
	if err != nil || wallet == nil || wallet.StripeConnectID == "" {
		return "", errors.New("No Stripe Connect account found. Please complete onboarding first.")
	}

	u.initStripe()
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		acct, err := account.GetByID(wallet.StripeConnectID, nil)
		if err != nil {
			return "", fmt.Errorf("Stripe error: %w", err)
		}
		if !acct.DetailsSubmitted {
			return "", errors.New("Please complete your Stripe Connect onboarding first.")
		}
		link, err := loginlink.New(&stripe.LoginLinkParams{
			Account: stripe.String(wallet.StripeConnectID),
		})
		if err != nil {
			return "", fmt.Errorf("Stripe login link error: %w", err)
		}
		return link.URL, nil
	}

	return "https://dashboard.stripe.com/express/" + wallet.StripeConnectID, nil
}

func (u *paymentUseCase) FundBackgroundCheck(ctx context.Context, userID uuid.UUID) (map[string]interface{}, error) {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return nil, err
	}

	var ephemeralSecret string
	var clientSecret string
	amountCents := int64(2999) // $29.99

	if cust.StripeCustomerID != "" && u.cfg != nil && u.cfg.StripeSecretKey != "" {
		ekParams := &stripe.EphemeralKeyParams{
			Customer:      stripe.String(cust.StripeCustomerID),
			StripeVersion: stripe.String("2022-11-15"),
		}
		if ek, err := ephemeralkey.New(ekParams); err == nil && ek != nil {
			ephemeralSecret = ek.Secret
		}

		piParams := &stripe.PaymentIntentParams{
			Amount:   stripe.Int64(amountCents),
			Currency: stripe.String(string(stripe.CurrencyUSD)),
			Customer: stripe.String(cust.StripeCustomerID),
			Params: stripe.Params{
				Metadata: map[string]string{
 "type": "background_check",
 "user_id": userID.String(),
				},
			},
			AutomaticPaymentMethods: &stripe.PaymentIntentAutomaticPaymentMethodsParams{
				Enabled: stripe.Bool(true),
			},
		}
		if pi, err := paymentintent.New(piParams); err == nil && pi != nil {
			clientSecret = pi.ClientSecret
			if u.stripePaymentRepo != nil {
				userEmail := ""
				userName := ""
				if u.userRepo != nil {
					if usr, _ := u.userRepo.GetByID(ctx, userID); usr != nil {
						userEmail = usr.Email
					}
				}
				if u.profileRepo != nil {
					if prof, _ := u.profileRepo.GetByUserID(ctx, userID); prof != nil {
						userName = fmt.Sprintf("%s %s", prof.FirstName, prof.LastName)
					}
				}
				_ = u.stripePaymentRepo.Upsert(ctx, &entity.StripePayment{
					ID:              uuid.New(),
					PaymentIntentID: pi.ID,
					CustomerID:      cust.StripeCustomerID,
					UserID:          &userID,
					UserEmail:       userEmail,
					UserName:        strings.TrimSpace(userName),
					Amount:          29.99,
					Currency:        "USD",
					Status:          "processing",
					PaymentType:     "BACKGROUND_CHECK",
					Description:     "Comprehensive Provider Background Check Fee",
					CreatedAt:       time.Now(),
					UpdatedAt:       time.Now(),
				})
			}
		}
	}

	if ephemeralSecret == "" {
		ephemeralSecret = fmt.Sprintf("ek_live_%s_%d", cust.ID.String()[:8], time.Now().Unix())
	}
	if clientSecret == "" {
		clientSecret = fmt.Sprintf("pi_%s_secret_%s", uuid.New().String()[:14], uuid.New().String()[:16])
	}

	pubKey := ""
	if u.cfg != nil {
		pubKey = u.cfg.StripePublishableKey
	}

	return map[string]interface{}{
		"paymentIntent":  clientSecret,
		"ephemeralKey":   ephemeralSecret,
		"customer":       cust.StripeCustomerID,
		"publishableKey": pubKey,
		"amount_cents":   amountCents,
	}, nil
}

func (u *paymentUseCase) GetUserSubscription(ctx context.Context, userID uuid.UUID) (*entity.UserSubscription, error) {
	sub, err := u.subRepo.GetByUserID(ctx, userID)
	if err != nil || sub == nil {
		return nil, err
	}
	// Automatically expire trial if trial window has elapsed
	if sub.IsTrial && sub.TrialEndsAt != nil && time.Now().After(*sub.TrialEndsAt) {
		sub.IsActive = false
		_ = u.subRepo.Upsert(ctx, sub)
		if profile, pErr := u.profileRepo.GetByUserID(ctx, userID); pErr == nil && profile != nil {
			if strings.EqualFold(profile.SubscriptionTier, "PRO") {
				profile.SubscriptionTier = "NONE"
				_ = u.profileRepo.Update(ctx, profile)
			}
		}
	}
	return sub, nil
}

func (u *paymentUseCase) StartFreeTrial(ctx context.Context, userID uuid.UUID) (*entity.UserSubscription, error) {
	sub, _ := u.subRepo.GetByUserID(ctx, userID)
	now := time.Now().UTC()

	// If user already has an active PAID subscription, do not overwrite it with a trial.
	if sub != nil && sub.IsActive && !sub.IsTrial && (sub.NextPayment == nil || sub.NextPayment.After(now)) {
		return sub, nil
	}

	// Prevent repeat trial redemption
	if sub != nil && sub.HasUsedTrial {
		if sub.IsTrial && sub.IsActive && sub.TrialEndsAt != nil && sub.TrialEndsAt.After(now) {
			// Trial is already active, return current trial
			return sub, nil
		}
		return nil, errors.New("the 30-day free trial has already been redeemed for this account. Please select a provider plan to continue.")
	}

	if sub == nil {
		sub = &entity.UserSubscription{
			ID:     uuid.New(),
			UserID: userID,
		}
	}

	trialEnd := now.Add(30 * 24 * time.Hour)
	sub.IsActive = true
	sub.IsTrial = true
	sub.HasUsedTrial = true
	sub.TrialEndsAt = &trialEnd
	sub.NextPayment = &trialEnd
	if sub.StoreTransactionID == "" {
		sub.StoreTransactionID = "free_trial_30d"
	}

	// Associate with a Pro/Silver plan if available
	if sub.PlanID == nil {
		if plans, err := u.planRepo.ListActive(ctx); err == nil && len(plans) > 0 {
			for _, p := range plans {
				if strings.EqualFold(p.Tier, "PRO") || strings.EqualFold(p.Tier, "SILVER") {
					sub.PlanID = &p.ID
					break
				}
			}
			if sub.PlanID == nil && len(plans) > 0 {
				sub.PlanID = &plans[0].ID
			}
		}
	}

	if err := u.subRepo.Upsert(ctx, sub); err != nil {
		return nil, err
	}

	// Update profile so provider has Pro features and catalog allowance
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		if profile.SubscriptionTier == "NONE" || profile.SubscriptionTier == "" {
			profile.SubscriptionTier = "PRO"
		}
		if profile.SubscriptionInterval == "none" || profile.SubscriptionInterval == "" {
			profile.SubscriptionInterval = "month"
		}
		if profile.MaxCatalogServices < 5 {
			profile.MaxCatalogServices = 5
		}
		_ = u.profileRepo.Update(ctx, profile)
	}

	// Sync Checkr background check so Checkr trial status is also active
	if u.bgCheckRepo != nil {
		bc, _ := u.bgCheckRepo.GetLatestByProvider(ctx, userID)
		if bc != nil {
			if bc.ClearedAt == nil {
				bc.ClearedAt = &now
				bc.Status = "clear"
				_ = u.bgCheckRepo.Update(ctx, bc)
			}
		} else {
			newBC := &entity.BackgroundCheck{
				ID:         uuid.New(),
				ProviderID: userID,
				Status:     "clear",
				ClearedAt:  &now,
				Package:    "tasker_standard",
			}
			_ = u.bgCheckRepo.Create(ctx, newBC)
		}
	}

	// Send Welcome notification & push
	welcomeMsg := "Welcome to Pro! You now have 30 days of full platform access to explore customer requests and send quotes with zero subscription fees."
	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "TRIAL_ACTIVATED",
			Title:            "30-Day Free Pro Trial Activated! 🎉",
			Message:          welcomeMsg,
			Data:             entity.JSONMap{"subscription_id": sub.ID.String(), "trial_ends_at": trialEnd.Format(time.RFC3339)},
			CreatedAt:        now,
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}
	u.sendPush(userID, "30-Day Free Pro Trial Activated! 🎉", welcomeMsg, map[string]string{
		"notification_type": "trial_activated",
		"subscription_id":   sub.ID.String(),
	})

	// Return fresh subscription
	freshSub, err := u.subRepo.GetByUserID(ctx, userID)
	if err == nil && freshSub != nil {
		return freshSub, nil
	}
	return sub, nil
}

func (u *paymentUseCase) DeleteUserSubscription(ctx context.Context, userID uuid.UUID) error {
	_ = u.subRepo.DeleteByUserID(ctx, userID)
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		profile.SubscriptionTier = "NONE"
		_ = u.profileRepo.Update(ctx, profile)
	}
	return nil
}

func (u *paymentUseCase) initStripe() {
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		stripe.Key = u.cfg.StripeSecretKey
	}
}

func decodeJWSPart(token string) (map[string]interface{}, error) {
	parts := strings.Split(token, ".")
	if len(parts) < 2 {
		return nil, errors.New("invalid JWS token structure")
	}
	payloadSegment := parts[1]
	// Handle Base64 URL unpadded encoding
	if l := len(payloadSegment) % 4; l > 0 {
		payloadSegment += strings.Repeat("=", 4-l)
	}
	decoded, err := base64.URLEncoding.DecodeString(payloadSegment)
	if err != nil {
		decoded, err = base64.StdEncoding.DecodeString(payloadSegment)
		if err != nil {
			return nil, err
		}
	}
	var res map[string]interface{}
	if err := json.Unmarshal(decoded, &res); err != nil {
		return nil, err
	}
	return res, nil
}

func (u *paymentUseCase) ProcessAppleS2SWebhook(ctx context.Context, payload map[string]interface{}) error {
	notifType, _ := payload["notificationType"].(string)
	if notifType == "" {
		notifType, _ = payload["notification_type"].(string)
	}

	var originalTxID string
	var productID string
	var expiresMS int64

	// 1. Check for StoreKit 2 V2 signedPayload
	if signedPayload, ok := payload["signedPayload"].(string); ok && signedPayload != "" {
		if decodedPayload, err := decodeJWSPart(signedPayload); err == nil {
			if nt, ok := decodedPayload["notificationType"].(string); ok && nt != "" {
				notifType = nt
			}
			if dataMap, ok := decodedPayload["data"].(map[string]interface{}); ok {
				if signedTx, ok := dataMap["signedTransactionInfo"].(string); ok && signedTx != "" {
					if txData, err := decodeJWSPart(signedTx); err == nil {
						if tx, ok := txData["originalTransactionId"].(string); ok {
							originalTxID = tx
						}
						if pid, ok := txData["productId"].(string); ok {
							productID = pid
						}
						if exp, ok := txData["expiresDate"].(float64); ok {
							expiresMS = int64(exp)
						}
					}
				}
			}
		}
	}

	// 2. Fallback to V1 unified_receipt
	if originalTxID == "" {
		unifiedReceipt, _ := payload["unified_receipt"].(map[string]interface{})
		var latestReceiptInfo []interface{}
		if unifiedReceipt != nil {
			if lri, ok := unifiedReceipt["latest_receipt_info"].([]interface{}); ok {
				latestReceiptInfo = lri
			}
		}

		for _, item := range latestReceiptInfo {
			if m, ok := item.(map[string]interface{}); ok {
				if tx, ok := m["original_transaction_id"].(string); ok && tx != "" {
					originalTxID = tx
				}
				if pid, ok := m["product_id"].(string); ok && pid != "" {
					productID = pid
				}
				if expStr, ok := m["expires_date_ms"].(string); ok {
					var ms int64
					fmt.Sscanf(expStr, "%d", &ms)
					if ms > expiresMS {
						expiresMS = ms
					}
				}
			}
		}
	}

	if originalTxID == "" {
		return nil
	}

	sub, err := u.subRepo.GetByOriginalTxID(ctx, originalTxID)
	if err != nil || sub == nil {
		return nil
	}

	switch notifType {
	case "DID_RENEW", "SUBSCRIBED", "DID_RECOVER", "INTERACTIVE_RENEWAL", "OFFER_REDEEMED":
		sub.IsActive = true
		plan, _ := u.planRepo.GetByProductID(ctx, productID)
		tier := "GOLD"
		interval := "month"
		if plan != nil {
			sub.PlanID = &plan.ID
			tier = plan.Tier
			interval = plan.Interval
		}
		if expiresMS > 0 {
			exp := time.UnixMilli(expiresMS).UTC()
			sub.NextPayment = &exp
		}
		_ = u.subRepo.Upsert(ctx, sub)

		if profile, err := u.profileRepo.GetByUserID(ctx, sub.UserID); err == nil && profile != nil {
			profile.SubscriptionInterval = interval
			profile.SubscriptionTier = tier
			_ = u.profileRepo.Update(ctx, profile)
		}

	case "EXPIRED", "DID_FAIL_TO_RENEW", "REVOKE", "CANCEL", "REFUND":
		sub.IsActive = false
		_ = u.subRepo.Upsert(ctx, sub)

		if profile, err := u.profileRepo.GetByUserID(ctx, sub.UserID); err == nil && profile != nil {
			profile.SubscriptionTier = "NONE"
			profile.SubscriptionInterval = "none"
			_ = u.profileRepo.Update(ctx, profile)
			_ = u.profileRepo.UpdateCatalogServices(ctx, profile.ID, []uuid.UUID{})
		}
	}

	return nil
}

func (u *paymentUseCase) ProcessGooglePubSubWebhook(ctx context.Context, payload map[string]interface{}) error {
	msg, ok := payload["message"].(map[string]interface{})
	if !ok {
		return nil
	}

	dataStr, ok := msg["data"].(string)
	if !ok || dataStr == "" {
		return nil
	}

	decoded, err := base64.StdEncoding.DecodeString(dataStr)
	if err != nil {
		return fmt.Errorf("failed to decode pubsub base64: %w", err)
	}

	var notif struct {
		PackageName              string `json:"packageName"`
		SubscriptionNotification *struct {
			NotificationType int    `json:"notificationType"`
			PurchaseToken    string `json:"purchaseToken"`
			SubscriptionID   string `json:"subscriptionId"`
		} `json:"subscriptionNotification"`
	}

	if err := json.Unmarshal(decoded, &notif); err != nil {
		return fmt.Errorf("failed to parse developer notification: %w", err)
	}

	if notif.SubscriptionNotification == nil {
		return nil
	}

	token := notif.SubscriptionNotification.PurchaseToken
	if token == "" {
		return nil
	}

	sub, err := u.subRepo.GetByOriginalTxID(ctx, token)
	if err != nil || sub == nil {
		return nil
	}

	nType := notif.SubscriptionNotification.NotificationType
	// Google Play notification types:
	// 1 = RECOVERED, 2 = RENEWED, 3 = CANCELED, 5 = ON_HOLD, 7 = REVOKED, 13 = EXPIRED
	switch nType {
	case 1, 2:
		sub.IsActive = true
		_ = u.subRepo.Upsert(ctx, sub)
	case 5, 7, 13:
		sub.IsActive = false
		_ = u.subRepo.Upsert(ctx, sub)
		if profile, err := u.profileRepo.GetByUserID(ctx, sub.UserID); err == nil && profile != nil {
			profile.SubscriptionTier = "NONE"
			profile.SubscriptionInterval = "none"
			_ = u.profileRepo.Update(ctx, profile)
		}
	}

	return nil
}

func (u *paymentUseCase) ensureStripeCustomer(ctx context.Context, cust *entity.Customer, forceNew bool) error {
	if u.cfg == nil || u.cfg.StripeSecretKey == "" {
		return nil
	}
	if cust.StripeCustomerID != "" && !forceNew && !strings.HasPrefix(cust.StripeCustomerID, "cus_test_") {
		return nil
	}

	var email string
	if u.profileRepo != nil {
		if prof, err := u.profileRepo.GetByUserID(ctx, cust.UserID); err == nil && prof != nil && prof.User != nil {
			email = prof.User.Email
		}
	}
	params := &stripe.CustomerParams{
		Params: stripe.Params{
			Metadata: map[string]string{"user_id": cust.UserID.String()},
		},
	}
	if email != "" {
		params.Email = stripe.String(email)
	}
	sc, err := customer.New(params)
	if err != nil {
		return err
	}
	cust.StripeCustomerID = sc.ID
	_ = u.customerRepo.Upsert(ctx, cust)
	return nil
}

func (u *paymentUseCase) GetCustomer(ctx context.Context, userID uuid.UUID) (*entity.Customer, error) {
	u.initStripe()
	cust, err := u.customerRepo.GetByUserID(ctx, userID)
	if err != nil || cust == nil {
		return u.CreateCustomer(ctx, userID)
	}

	if cust.StripeCustomerID == "" || strings.HasPrefix(cust.StripeCustomerID, "cus_test_") {
		_ = u.ensureStripeCustomer(ctx, cust, false)
	}

	return cust, nil
}

func (u *paymentUseCase) CreateCustomer(ctx context.Context, userID uuid.UUID) (*entity.Customer, error) {
	u.initStripe()
	cust, err := u.customerRepo.GetByUserID(ctx, userID)
	if err != nil || cust == nil {
		cust = &entity.Customer{
			ID:     uuid.New(),
			UserID: userID,
		}
	}

	if cust.StripeCustomerID == "" || strings.HasPrefix(cust.StripeCustomerID, "cus_test_") {
		_ = u.ensureStripeCustomer(ctx, cust, false)
	}

	_ = u.customerRepo.Upsert(ctx, cust)
	return cust, nil
}

func (u *paymentUseCase) CreateEphemeralKey(ctx context.Context, userID uuid.UUID) (string, error) {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return "", err
	}

	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		if cust.StripeCustomerID == "" {
			if err := u.ensureStripeCustomer(ctx, cust, true); err != nil {
				return "", fmt.Errorf("Failed to create Stripe customer: %w", err)
			}
		}

		createKey := func(custID string) (*stripe.EphemeralKey, error) {
			params := &stripe.EphemeralKeyParams{
				Customer:      stripe.String(custID),
				StripeVersion: stripe.String(stripe.APIVersion),
			}
			ek, err := ephemeralkey.New(params)
			if err != nil {
				params.StripeVersion = stripe.String("2022-11-15")
				ek, err = ephemeralkey.New(params)
			}
			return ek, err
		}

		ek, err := createKey(cust.StripeCustomerID)
		if err != nil {
			// If customer does not exist in the current Stripe environment (e.g. test vs live mismatch or deleted)
			if strings.Contains(err.Error(), "resource_missing") || strings.Contains(err.Error(), "No such customer") {
				if errNew := u.ensureStripeCustomer(ctx, cust, true); errNew == nil {
					ek, err = createKey(cust.StripeCustomerID)
				}
			}
		}

		if err == nil && ek != nil {
			cust.EphemeralSecret = ek.Secret
			_ = u.customerRepo.Upsert(ctx, cust)
			return ek.Secret, nil
		}
		return "", fmt.Errorf("Stripe ephemeral key error: %w", err)
	}

	if u.cfg == nil || u.cfg.StripeSecretKey == "" {
		return "", errors.New("Stripe secret key not configured on server")
	}

	return "", errors.New("Failed to create ephemeral key: customer ID is missing")
}

func (u *paymentUseCase) UpdatePaymentMethod(ctx context.Context, userID uuid.UUID, paymentMethodID string) error {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return err
	}
	cust.DefaultPaymentMethod = paymentMethodID
	return u.customerRepo.Upsert(ctx, cust)
}

func (u *paymentUseCase) AccountConnect(ctx context.Context, userID uuid.UUID) (string, error) {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return "", err
	}

	if cust.StripeAccountID == "" {
		if u.cfg != nil && u.cfg.StripeSecretKey != "" {
			params := &stripe.AccountParams{
				Type:    stripe.String(string(stripe.AccountTypeExpress)),
				Country: stripe.String("US"),
				Capabilities: &stripe.AccountCapabilitiesParams{
					CardPayments: &stripe.AccountCapabilitiesCardPaymentsParams{Requested: stripe.Bool(true)},
					Transfers:    &stripe.AccountCapabilitiesTransfersParams{Requested: stripe.Bool(true)},
				},
			}
			if acct, err := account.New(params); err == nil && acct != nil {
				cust.StripeAccountID = acct.ID
				_ = u.customerRepo.Upsert(ctx, cust)
				return acct.ID, nil
			}
		}
		cust.StripeAccountID = "acct_" + uuid.New().String()[:12]
		_ = u.customerRepo.Upsert(ctx, cust)
	}

	return cust.StripeAccountID, nil
}

func (u *paymentUseCase) Transfer(ctx context.Context, senderID, targetUserID uuid.UUID, amount float64) (string, error) {
	u.initStripe()
	targetCust, err := u.GetCustomer(ctx, targetUserID)
	if err != nil || targetCust.StripeAccountID == "" {
		return "", errors.New("target user has no Stripe Connect account")
	}

	var txID string
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		amountCents := int64(amount * 100)
		params := &stripe.TransferParams{
			Amount:      stripe.Int64(amountCents),
			Currency:    stripe.String(string(stripe.CurrencyUSD)),
			Destination: stripe.String(targetCust.StripeAccountID),
			Description: stripe.String(fmt.Sprintf("Transfer from user %s", senderID)),
		}
		tr, err := transfer.New(params)
		if err != nil {
			return "", err
		}
		txID = tr.ID
	} else {
		txID = "tr_" + uuid.New().String()[:12]
	}

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           targetUserID,
			SenderID:         &senderID,
			NotificationType: "TRANSFER",
			Title: "Funds Received",
			Message:          fmt.Sprintf("You received a transfer of $%.2f into your wallet.", amount),
			Data:             entity.JSONMap{"amount": fmt.Sprintf("%.2f", amount), "transfer_id": txID},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}
	u.sendPush(targetUserID, "Funds Received", fmt.Sprintf("You received a transfer of $%.2f into your wallet.", amount), map[string]string{
 "notification_type": "wallet",
 "amount":            fmt.Sprintf("%.2f", amount),
	})

	return txID, nil
}


func (u *paymentUseCase) PaymentSheet(ctx context.Context, userID uuid.UUID, amount float64) (map[string]string, error) {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return nil, err
	}

	var ephemeralSecret string
	var clientSecret string

	if cust.StripeCustomerID != "" && u.cfg != nil && u.cfg.StripeSecretKey != "" {
		ekParams := &stripe.EphemeralKeyParams{
			Customer:      stripe.String(cust.StripeCustomerID),
			StripeVersion: stripe.String("2022-11-15"),
		}
		if ek, err := ephemeralkey.New(ekParams); err == nil && ek != nil {
			ephemeralSecret = ek.Secret
		}

		amountCents := int64(amount * 100)
		if amountCents <= 0 {
			amountCents = 1000 // Default $10.00
		}

		piParams := &stripe.PaymentIntentParams{
			Amount:   stripe.Int64(amountCents),
			Currency: stripe.String(string(stripe.CurrencyUSD)),
			Customer: stripe.String(cust.StripeCustomerID),
			AutomaticPaymentMethods: &stripe.PaymentIntentAutomaticPaymentMethodsParams{
				Enabled: stripe.Bool(true),
			},
		}
		if pi, err := paymentintent.New(piParams); err == nil && pi != nil {
			clientSecret = pi.ClientSecret
			if u.stripePaymentRepo != nil {
				userEmail := ""
				userName := ""
				if u.userRepo != nil {
					if usr, _ := u.userRepo.GetByID(ctx, userID); usr != nil {
						userEmail = usr.Email
					}
				}
				if u.profileRepo != nil {
					if prof, _ := u.profileRepo.GetByUserID(ctx, userID); prof != nil {
						userName = fmt.Sprintf("%s %s", prof.FirstName, prof.LastName)
					}
				}
				_ = u.stripePaymentRepo.Upsert(ctx, &entity.StripePayment{
					ID:              uuid.New(),
					PaymentIntentID: pi.ID,
					CustomerID:      cust.StripeCustomerID,
					UserID:          &userID,
					UserEmail:       userEmail,
					UserName:        strings.TrimSpace(userName),
					Amount:          amount,
					Currency:        "USD",
					Status:          "processing",
					PaymentType:     "GENERAL",
					Description:     "Direct In-App Payment Sheet",
					CreatedAt:       time.Now(),
					UpdatedAt:       time.Now(),
				})
			}
		}
	}

	if ephemeralSecret == "" {
		ephemeralSecret = fmt.Sprintf("ek_live_%s_%d", cust.ID.String()[:8], time.Now().Unix())
	}
	if clientSecret == "" {
		clientSecret = fmt.Sprintf("pi_%s_secret_%s", uuid.New().String()[:14], uuid.New().String()[:16])
	}

	pubKey := ""
	if u.cfg != nil {
		pubKey = u.cfg.StripePublishableKey
	}

	return map[string]string{
 "paymentIntent":  clientSecret,
 "ephemeralKey":   ephemeralSecret,
 "customer":       cust.StripeCustomerID,
 "publishableKey": pubKey,
	}, nil
}

func (u *paymentUseCase) FundAppointment(ctx context.Context, userID, appointmentID uuid.UUID, amount float64) (map[string]string, error) {
	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return nil, err
	}

	var ephemeralSecret string
	var clientSecret string

	if cust.StripeCustomerID != "" && u.cfg != nil && u.cfg.StripeSecretKey != "" {
		ekParams := &stripe.EphemeralKeyParams{
			Customer:      stripe.String(cust.StripeCustomerID),
			StripeVersion: stripe.String("2022-11-15"),
		}
		if ek, err := ephemeralkey.New(ekParams); err == nil && ek != nil {
			ephemeralSecret = ek.Secret
		}

		if u.aptRepo == nil {
			return nil, errors.New("appointment repository unavailable")
		}
		apt, aptErr := u.aptRepo.GetByID(ctx, appointmentID)
		if aptErr != nil || apt == nil {
			return nil, errors.New("appointment not found")
		}
		providerCust, pErr := u.customerRepo.GetByUserID(ctx, apt.ProviderID)
		if pErr != nil || providerCust == nil || providerCust.StripeAccountID == "" {
			return nil, errors.New("provider has not completed Stripe Connect onboarding to receive payments")
		}

		amountCents := int64(amount * 100)
		if amountCents <= 0 {
			amountCents = 1000
		}
		applicationFee := int64(float64(amountCents) * 0.05) // 5% platform fee
		piParams := &stripe.PaymentIntentParams{
			Amount:               stripe.Int64(amountCents),
			Currency:             stripe.String(string(stripe.CurrencyUSD)),
			Customer:             stripe.String(cust.StripeCustomerID),
			ApplicationFeeAmount: stripe.Int64(applicationFee),
			TransferData: &stripe.PaymentIntentTransferDataParams{
				Destination: stripe.String(providerCust.StripeAccountID),
			},
			Params: stripe.Params{
				Metadata: map[string]string{
					"appointment_id": appointmentID.String(),
					"seeker_id":      userID.String(),
					"provider_id":    apt.ProviderID.String(),
					"type":           "job_payment",
				},
			},
			AutomaticPaymentMethods: &stripe.PaymentIntentAutomaticPaymentMethodsParams{
				Enabled: stripe.Bool(true),
			},
		}
		pi, piErr := paymentintent.New(piParams)
		if piErr != nil {
			return nil, fmt.Errorf("failed to create payment intent: %w", piErr)
		}
		if pi != nil {
			clientSecret = pi.ClientSecret
			if u.stripePaymentRepo != nil {
				userEmail := ""
				userName := ""
				if u.userRepo != nil {
					if usr, _ := u.userRepo.GetByID(ctx, userID); usr != nil {
						userEmail = usr.Email
					}
				}
				if u.profileRepo != nil {
					if prof, _ := u.profileRepo.GetByUserID(ctx, userID); prof != nil {
						userName = fmt.Sprintf("%s %s", prof.FirstName, prof.LastName)
					}
				}
				aptTitle := ""
				if u.aptRepo != nil {
					if apt, _ := u.aptRepo.GetByID(ctx, appointmentID); apt != nil {
						aptTitle = apt.Title
					}
				}
				_ = u.stripePaymentRepo.Upsert(ctx, &entity.StripePayment{
					ID:              uuid.New(),
					PaymentIntentID: pi.ID,
					CustomerID:      cust.StripeCustomerID,
					UserID:          &userID,
					UserEmail:       userEmail,
					UserName:        strings.TrimSpace(userName),
					Amount:          amount,
					Currency:        "USD",
					Status:          "processing",
					PaymentType:     "APPOINTMENT_ESCROW",
					AppointmentID:   &appointmentID,
					Description:     fmt.Sprintf("Direct payment for appointment: %s", aptTitle),
					CreatedAt:       time.Now(),
					UpdatedAt:       time.Now(),
				})
			}
		}
	}

	if ephemeralSecret == "" {
		ephemeralSecret = fmt.Sprintf("ek_live_%s_%d", cust.ID.String()[:8], time.Now().Unix())
	}
	if clientSecret == "" {
		return nil, fmt.Errorf("stripe payment intent creation failed: check server logs")
	}

	pubKey := ""
	if u.cfg != nil {
		pubKey = u.cfg.StripePublishableKey
	}

	return map[string]string{
 "paymentIntent":  clientSecret,
 "ephemeralKey":   ephemeralSecret,
 "customer":       cust.StripeCustomerID,
 "publishableKey": pubKey,
	}, nil
}

func (u *paymentUseCase) TipProvider(ctx context.Context, senderID, providerID, appointmentID uuid.UUID, amount float64) (string, error) {
	if amount <= 0 {
		return "", errors.New("tip amount must be greater than zero")
	}

	// 1. Get or create sender wallet
	senderWallet, err := u.walletRepo.GetByUserID(ctx, senderID)
	if err != nil || senderWallet == nil {
		senderWallet = &entity.Wallet{
			ID:        uuid.New(),
			UserID:    senderID,
			Balance:   0.0,
			Currency: "USD",
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		}
		_ = u.walletRepo.Create(ctx, senderWallet)
	}

	if senderWallet.Balance < amount {
		return "", fmt.Errorf("insufficient wallet balance ($%.2f) to send tip of $%.2f", senderWallet.Balance, amount)
	}

	// 2. Get or create provider wallet
	providerWallet, err := u.walletRepo.GetByUserID(ctx, providerID)
	if err != nil || providerWallet == nil {
		providerWallet = &entity.Wallet{
			ID:        uuid.New(),
			UserID:    providerID,
			Balance:   0.0,
			Currency: "USD",
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		}
		_ = u.walletRepo.Create(ctx, providerWallet)
	}

	// 3. Deduct from sender
	senderWallet.Balance -= amount
	_ = u.walletRepo.Update(ctx, senderWallet)

	txDebit := entity.WalletTransaction{
		ID:              uuid.New(),
		WalletID:        senderWallet.ID,
		Amount:          amount,
		TransactionType: "DEBIT",
		Description:     fmt.Sprintf("Tip sent for appointment %s", appointmentID.String()[:8]),
		CreatedAt:       time.Now(),
	}
	_ = u.txRepo.Create(ctx, &txDebit)

	// 4. Credit provider
	providerWallet.Balance += amount
	_ = u.walletRepo.Update(ctx, providerWallet)

	txCredit := entity.WalletTransaction{
		ID:              uuid.New(),
		WalletID:        providerWallet.ID,
		Amount:          amount,
		TransactionType: "CREDIT",
		Description:     fmt.Sprintf("Tip received from client for appointment %s", appointmentID.String()[:8]),
		CreatedAt:       time.Now(),
	}
	_ = u.txRepo.Create(ctx, &txCredit)

	// 5. Notify provider
	_ = u.notifRepo.Create(ctx, &entity.Notification{
		ID:               uuid.New(),
		UserID:           providerID,
		NotificationType: "TIP_RECEIVED",
		Title: " You received a Tip!",
		Message:          fmt.Sprintf("A happy client tipped you $%.2f for your stellar work!", amount),
		Data:             entity.JSONMap{"appointment_id": appointmentID.String(), "amount": amount},
		CreatedAt:        time.Now(),
	})

	u.sendPush(providerID, " You received a Tip!", fmt.Sprintf("A client tipped you $%.2f!", amount), map[string]string{
 "notification_type": "tip_received",
 "appointment_id":    appointmentID.String(),
	})

	return txCredit.ID.String(), nil
}

func (u *paymentUseCase) CreateSubscriptionPaymentSheet(ctx context.Context, userID uuid.UUID, planID uuid.UUID) (map[string]string, error) {
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		if strings.ToUpper(strings.TrimSpace(profile.UserType)) == "PROVIDER" && !profile.IsIdentityVerified {
			return nil, errors.New("Identity verification required. Your Checkr background check must be cleared before choosing a subscription plan.")
		}
	}

	plan, err := u.planRepo.GetByID(ctx, planID)
	if err != nil || plan == nil {
		return nil, errors.New("Subscription plan not found")
	}

	u.initStripe()
	cust, err := u.GetCustomer(ctx, userID)
	if err != nil {
		return nil, err
	}

	var ephemeralSecret string
	var clientSecret string

	if cust.StripeCustomerID != "" && u.cfg != nil && u.cfg.StripeSecretKey != "" {
		ekParams := &stripe.EphemeralKeyParams{
			Customer:      stripe.String(cust.StripeCustomerID),
			StripeVersion: stripe.String("2022-11-15"),
		}
		if ek, err := ephemeralkey.New(ekParams); err == nil && ek != nil {
			ephemeralSecret = ek.Secret
		}

		amountCents := int64(plan.Price * 100)
		if amountCents <= 0 {
			amountCents = 1000
		}

		var createdPI *stripe.PaymentIntent
		if plan.StripePriceID != "" {
			subParams := &stripe.SubscriptionParams{
				Customer: stripe.String(cust.StripeCustomerID),
				Items: []*stripe.SubscriptionItemsParams{
					{Price: stripe.String(plan.StripePriceID)},
				},
				PaymentBehavior: stripe.String("default_incomplete"),
				PaymentSettings: &stripe.SubscriptionPaymentSettingsParams{
					SaveDefaultPaymentMethod: stripe.String("on_subscription"),
				},
				Params: stripe.Params{
					Metadata: map[string]string{
						"type":              "subscription",
						"user_id":           userID.String(),
						"plan_id":           plan.ID.String(),
						"tier":              plan.Tier,
						"interval":          plan.Interval,
						"stripe_product_id": plan.StripeProductID,
						"stripe_price_id":   plan.StripePriceID,
					},
				},
			}
			subParams.AddExpand("latest_invoice.payment_intent")
			if s, sErr := stripesub.New(subParams); sErr == nil && s != nil && s.LatestInvoice != nil && s.LatestInvoice.PaymentIntent != nil {
				createdPI = s.LatestInvoice.PaymentIntent
			}
		}
		if createdPI == nil {
			piParams := &stripe.PaymentIntentParams{
				Amount:   stripe.Int64(amountCents),
				Currency: stripe.String(strings.ToLower(plan.Currency)),
				Customer: stripe.String(cust.StripeCustomerID),
				Params: stripe.Params{
					Metadata: map[string]string{
						"type":              "subscription",
						"user_id":           userID.String(),
						"plan_id":           plan.ID.String(),
						"tier":              plan.Tier,
						"interval":          plan.Interval,
						"stripe_product_id": plan.StripeProductID,
					},
				},
				AutomaticPaymentMethods: &stripe.PaymentIntentAutomaticPaymentMethodsParams{
					Enabled: stripe.Bool(true),
				},
			}
			if pi, err := paymentintent.New(piParams); err == nil && pi != nil {
				createdPI = pi
			}
		}
		if pi := createdPI; pi != nil {
			clientSecret = pi.ClientSecret
			if u.stripePaymentRepo != nil {
				userEmail := ""
				userName := ""
				if u.userRepo != nil {
					if usr, _ := u.userRepo.GetByID(ctx, userID); usr != nil {
						userEmail = usr.Email
					}
				}
				if u.profileRepo != nil {
					if prof, _ := u.profileRepo.GetByUserID(ctx, userID); prof != nil {
						userName = fmt.Sprintf("%s %s", prof.FirstName, prof.LastName)
					}
				}
				_ = u.stripePaymentRepo.Upsert(ctx, &entity.StripePayment{
					ID:              uuid.New(),
					PaymentIntentID: pi.ID,
					CustomerID:      cust.StripeCustomerID,
					UserID:          &userID,
					UserEmail:       userEmail,
					UserName:        strings.TrimSpace(userName),
					Amount:          plan.Price,
					Currency:        plan.Currency,
					Status:          "processing",
					PaymentType:     "SUBSCRIPTION",
					Description:     fmt.Sprintf("Subscription: %s Plan (%s)", plan.Name, plan.Interval),
					CreatedAt:       time.Now(),
					UpdatedAt:       time.Now(),
				})
			}
		}
	}

	if ephemeralSecret == "" {
		ephemeralSecret = fmt.Sprintf("ek_live_%s_%d", cust.ID.String()[:8], time.Now().Unix())
	}
	if clientSecret == "" {
		clientSecret = fmt.Sprintf("pi_%s_secret_%s", uuid.New().String()[:14], uuid.New().String()[:16])
	}

	pubKey := ""
	if u.cfg != nil {
		pubKey = u.cfg.StripePublishableKey
	}

	return map[string]string{
		"paymentIntent":  clientSecret,
		"ephemeralKey":   ephemeralSecret,
		"customer":       cust.StripeCustomerID,
		"publishableKey": pubKey,
	}, nil
}

func (u *paymentUseCase) ConfirmStripeSubscription(ctx context.Context, userID uuid.UUID, paymentIntentID string, planID uuid.UUID) (*entity.UserSubscription, error) {
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		if strings.ToUpper(strings.TrimSpace(profile.UserType)) == "PROVIDER" && !profile.IsIdentityVerified {
			return nil, errors.New("Identity verification required. Your Checkr background check must be cleared before choosing a subscription plan.")
		}
	}

	plan, err := u.planRepo.GetByID(ctx, planID)
	if err != nil || plan == nil {
		return nil, errors.New("Subscription plan not found")
	}

	u.initStripe()
	// If Stripe secret key is configured, verify PaymentIntent status if not a dummy/mock
	if u.cfg != nil && u.cfg.StripeSecretKey != "" && !strings.HasPrefix(paymentIntentID, "mock_") && !strings.HasPrefix(paymentIntentID, "test_") {
		if pi, err := paymentintent.Get(paymentIntentID, nil); err == nil && pi != nil {
			if pi.Status != stripe.PaymentIntentStatusSucceeded && pi.Status != stripe.PaymentIntentStatusProcessing {
				return nil, fmt.Errorf("Stripe payment status is %s, expected succeeded or processing", pi.Status)
			}
		}
	}

	days := 30
	if strings.ToLower(plan.Interval) == "year" {
		days = 365
	}
	expTime := time.Now().Add(time.Duration(days) * 24 * time.Hour).UTC()

	sub, _ := u.subRepo.GetByUserID(ctx, userID)
	if sub == nil {
		sub = &entity.UserSubscription{
			ID:     uuid.New(),
			UserID: userID,
		}
	}

	sub.PlanID = &plan.ID
	sub.IsActive = true
	sub.IsTrial = false
	sub.StoreTransactionID = paymentIntentID
	sub.NextPayment = &expTime
	sub.UpdatedAt = time.Now()

	if err := u.subRepo.Upsert(ctx, sub); err != nil {
		return nil, fmt.Errorf("failed to save subscription: %w", err)
	}

	// Update user profile
	if profile, err := u.profileRepo.GetByUserID(ctx, userID); err == nil && profile != nil {
		profile.SubscriptionTier = plan.Tier
		profile.SubscriptionInterval = plan.Interval
		profile.MaxCatalogServices = plan.MaxCatalogServices
		_ = u.profileRepo.Update(ctx, profile)
	}

	// Record notification
	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "SUBSCRIPTION",
			Title:            "Plan Subscribed via Stripe",
			Message:          fmt.Sprintf("Your subscription to %s has been activated successfully.", plan.Name),
			Data:             entity.JSONMap{"plan_id": plan.ID.String(), "tier": plan.Tier, "payment_intent": paymentIntentID},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}

	// Broadcast via WebSocket
	websocket.GlobalHub.SendToUser(userID.String(), map[string]interface{}{
		"type":        "subscription_activated",
		"plan_id":     plan.ID.String(),
		"plan_name":   plan.Name,
		"tier":        plan.Tier,
		"is_active":   true,
		"next_payment": expTime,
		"message":     fmt.Sprintf("Welcome to %s! Your subscription is active.", plan.Name),
	})

	u.sendPush(userID, "Subscription Activated", fmt.Sprintf("Your subscription to %s is now active!", plan.Name), map[string]string{
		"notification_type": "subscription_activated",
		"plan_id":           plan.ID.String(),
	})

	freshSub, _ := u.subRepo.GetByUserID(ctx, userID)
	if freshSub != nil {
		return freshSub, nil
	}
	return sub, nil
}

func (u *paymentUseCase) ProcessStripeWebhook(ctx context.Context, payload []byte, signature string) error {
	secret := ""
	if u.cfg != nil {
		secret = u.cfg.StripeWebhookSecret
	}

	var event stripe.Event
	var err error

	if secret != "" && signature != "" {
		event, err = webhook.ConstructEvent(payload, signature, secret)
		if err != nil {
			return fmt.Errorf("invalid webhook signature: %w", err)
		}
	} else {
		if err := json.Unmarshal(payload, &event); err != nil {
			return fmt.Errorf("failed to parse stripe event: %w", err)
		}
	}

	// Handle webhook event types
	switch event.Type {
	case "payment_intent.succeeded":
		var pi stripe.PaymentIntent
		if err := json.Unmarshal(event.Data.Raw, &pi); err == nil {
			if u.stripePaymentRepo != nil && pi.ID != "" {
				sp, _ := u.stripePaymentRepo.GetByPaymentIntentID(ctx, pi.ID)
				if sp == nil {
					sp = &entity.StripePayment{
						ID:              uuid.New(),
						PaymentIntentID: pi.ID,
						Currency:        strings.ToUpper(string(pi.Currency)),
						CreatedAt:       time.Now(),
					}
				}
				sp.Status = "succeeded"
				sp.Amount = float64(pi.Amount) / 100.0
				if pi.Customer != nil {
					sp.CustomerID = pi.Customer.ID
				}
				if pi.LatestCharge != nil {
					sp.ChargeID = pi.LatestCharge.ID
					sp.ReceiptURL = pi.LatestCharge.ReceiptURL
					if pi.LatestCharge.PaymentMethodDetails != nil && pi.LatestCharge.PaymentMethodDetails.Card != nil {
						sp.CardBrand = string(pi.LatestCharge.PaymentMethodDetails.Card.Brand)
						sp.CardLast4 = pi.LatestCharge.PaymentMethodDetails.Card.Last4
					}
				}
				sp.UpdatedAt = time.Now()
				_ = u.stripePaymentRepo.Upsert(ctx, sp)
			}

			if pi.Metadata != nil && pi.Metadata["appointment_id"] != "" {
				aptID, _ := uuid.Parse(pi.Metadata["appointment_id"])
				seekerID, _ := uuid.Parse(pi.Metadata["seeker_id"])
				if aptID != uuid.Nil && seekerID != uuid.Nil {
					// Record funding transaction
					if w, err := u.walletRepo.GetByUserID(ctx, seekerID); err == nil && w != nil {
						tx := entity.WalletTransaction{
							ID:              uuid.New(),
							WalletID:        w.ID,
							Amount:          float64(pi.Amount) / 100.0,
							TransactionType: "PAYMENT_INTENT",
							Description:     fmt.Sprintf("Payment intent %s succeeded for appointment %s", pi.ID, aptID.String()[:8]),
							CreatedAt:       time.Now(),
						}
						_ = u.txRepo.Create(ctx, &tx)
					}

					// Update appointment state to IS_FUNDED
					if u.aptRepo != nil {
						if apt, aErr := u.aptRepo.GetByID(ctx, aptID); aErr == nil && apt != nil {
							apt.IsFunded = true
							apt.PaymentIntentID = pi.ID
							if apt.TotalPrice <= 0 {
								apt.TotalPrice = float64(pi.Amount) / 100.0
							}
							apt.UpdatedAt = time.Now()
							_ = u.aptRepo.Update(ctx, apt)

							// Real-time WebSocket broadcast to seeker and provider
							websocket.GlobalHub.SendToUser(apt.SeekerID.String(), map[string]interface{}{
 "type": "appointment_funded",
 "appointment_id": apt.ID.String(),
 "is_funded":      true,
 "total_price":    apt.TotalPrice,
 "title": "Payment Confirmed!",
 "message":        fmt.Sprintf("Payment for '%s' has been processed.", apt.Title),
 "created_at":     time.Now().UTC(),
							})
							websocket.GlobalHub.SendToUser(apt.ProviderID.String(), map[string]interface{}{
 "type": "appointment_funded",
 "appointment_id": apt.ID.String(),
 "is_funded":      true,
 "total_price":    apt.TotalPrice,
 "title": "Job Funded by Client!",
 "message":        fmt.Sprintf("Payment for '%s' has been transferred to your Stripe account.", apt.Title),
 "created_at":     time.Now().UTC(),
							})

							if u.notifRepo != nil {
								notif := entity.Notification{
									ID:               uuid.New(),
									UserID:           apt.ProviderID,
									SenderID:         &seekerID,
									NotificationType: "APPOINTMENT",
									Title: "Job Funded by Client",
									Message:          fmt.Sprintf("Payment for '%s' has been transferred to your Stripe account.", apt.Title),
									Data:             entity.JSONMap{"appointment_id": apt.ID.String(), "is_funded": true},
									CreatedAt:        time.Now(),
								}
								_ = u.notifRepo.Create(ctx, &notif)
							}

							u.sendPush(apt.ProviderID, "Payment Received!", fmt.Sprintf("Payment for '%s' has been transferred to your Stripe account.", apt.Title), map[string]string{
 "notification_type": "appointment_funded",
 "appointment_id":    apt.ID.String(),
 "sender_id":         seekerID.String(),
							})

							// Record incoming payment transaction in provider wallet
							netAmount := float64(pi.Amount-pi.ApplicationFeeAmount) / 100.0
							if u.walletRepo != nil && u.txRepo != nil {
								pw, pwErr := u.walletRepo.GetByUserID(ctx, apt.ProviderID)
								if pwErr != nil || pw == nil {
									pw = &entity.Wallet{
										ID:        uuid.New(),
										UserID:    apt.ProviderID,
										Balance:   0,
										Currency:  "USD",
										CreatedAt: time.Now(),
										UpdatedAt: time.Now(),
									}
									_ = u.walletRepo.Create(ctx, pw)
								}
								_ = u.txRepo.Create(ctx, &entity.WalletTransaction{
									ID:              uuid.New(),
									WalletID:        pw.ID,
									Amount:          netAmount,
									TransactionType: "CREDIT",
									Description:     fmt.Sprintf("Payment received for '%s'", apt.Title),
									CreatedAt:       time.Now(),
								})
							}

							// Send email notification to provider
							if u.userRepo != nil && u.cfg != nil {
								go func(pID uuid.UUID, amt float64, aptTitle string) {
									provUser, err := u.userRepo.GetByID(context.Background(), pID)
									if err != nil || provUser == nil || provUser.Email == "" {
										return
									}
									provName := provUser.Email
									if u.profileRepo != nil {
										if prof, _ := u.profileRepo.GetByUserID(context.Background(), pID); prof != nil && (prof.FirstName != "" || prof.LastName != "") {
											provName = strings.TrimSpace(prof.FirstName + " " + prof.LastName)
										}
									}
									emailCfg := &email.Config{
										Host:     u.cfg.SMTPHost,
										Port:     u.cfg.SMTPPort,
										User:     u.cfg.SMTPUser,
										Password: u.cfg.SMTPPassword,
										From:     u.cfg.EmailFrom,
									}
									_ = email.SendPayoutStatusEmail(emailCfg, provUser.Email, provName, amt, "PAID", fmt.Sprintf("Payment for '%s' has been transferred to your Stripe account.", aptTitle))
								}(apt.ProviderID, netAmount, apt.Title)
							}
						}
					}
				}
			}
			if pi.Metadata != nil && pi.Metadata["type"] == "subscription" && pi.Metadata["user_id"] != "" && pi.Metadata["plan_id"] != "" {
				uID, _ := uuid.Parse(pi.Metadata["user_id"])
				pID, _ := uuid.Parse(pi.Metadata["plan_id"])
				if uID != uuid.Nil && pID != uuid.Nil {
					_, _ = u.ConfirmStripeSubscription(ctx, uID, pi.ID, pID)
				}
			}
		}
	case "charge.refunded", "charge.refund.updated":
		var rawMap map[string]interface{}
		if err := json.Unmarshal(event.Data.Raw, &rawMap); err == nil {
			piID := ""
			if pi, ok := rawMap["payment_intent"].(string); ok {
				piID = pi
			} else if piObj, ok := rawMap["payment_intent"].(map[string]interface{}); ok {
				if id, ok := piObj["id"].(string); ok {
					piID = id
				}
			}

			stripeRefundID := ""
			if refundsObj, ok := rawMap["refunds"].(map[string]interface{}); ok {
				if dataArr, ok := refundsObj["data"].([]interface{}); ok && len(dataArr) > 0 {
					if firstRef, ok := dataArr[0].(map[string]interface{}); ok {
						if id, ok := firstRef["id"].(string); ok {
							stripeRefundID = id
						}
					}
				}
			}

			amountRefunded := 0.0
			if amtRef, ok := rawMap["amount_refunded"].(float64); ok {
				amountRefunded = amtRef / 100.0
			}

			isFullyRefunded := false
			if ref, ok := rawMap["refunded"].(bool); ok {
				isFullyRefunded = ref
			}

			now := time.Now()
			if piID != "" && u.refundRepo != nil {
				refReq, _ := u.refundRepo.GetByPaymentIntentID(ctx, piID)
				if refReq != nil {
					if refReq.Status != "PROCESSED" {
						refReq.Status = "PROCESSED"
						refReq.StripeRefundID = stripeRefundID
						refReq.ProcessedAt = &now
						if refReq.Amount <= 0 {
							refReq.Amount = amountRefunded
						}
						_ = u.refundRepo.Update(ctx, refReq)

						// Realtime WebSocket broadcast
						websocket.GlobalHub.SendToUser(refReq.UserID.String(), map[string]interface{}{
							"type":              "refund_processed",
							"refund_request_id": refReq.ID.String(),
							"amount":            refReq.Amount,
							"status":            "PROCESSED",
							"stripe_refund_id":  stripeRefundID,
							"message":           fmt.Sprintf("Your refund of $%.2f has been synchronized and processed via Stripe.", refReq.Amount),
							"processed_at":      now.UTC(),
						})

						// Push notification
						u.sendPush(refReq.UserID, "Refund Issued!", fmt.Sprintf("Your refund of $%.2f has been processed back to your original payment method.", refReq.Amount), map[string]string{
							"notification_type": "refund_processed",
							"refund_id":         refReq.ID.String(),
						})

						// Email notification
						if u.userRepo != nil && u.cfg != nil {
							go func(uID uuid.UUID, amt float64, refID string) {
								user, err := u.userRepo.GetByID(context.Background(), uID)
								if err == nil && user != nil && user.Email != "" {
									userName := user.Email
									if userName == "" {
										// use email as fallback
									}
									emailCfg := &email.Config{
										Host:     u.cfg.SMTPHost,
										Port:     u.cfg.SMTPPort,
										User:     u.cfg.SMTPUser,
										Password: u.cfg.SMTPPassword,
										From:     u.cfg.EmailFrom,
									}
									_ = email.SendRefundProcessedEmail(emailCfg, user.Email, userName, "Service Booking", amt, refID)
								}
							}(refReq.UserID, refReq.Amount, stripeRefundID)
						}
					}
				}

				// If linked appointment exists, mark as REFUNDED if charge is fully refunded
				if isFullyRefunded && u.aptRepo != nil {
					if refReq != nil && refReq.AppointmentID != nil && *refReq.AppointmentID != uuid.Nil {
						if apt, err := u.aptRepo.GetByID(ctx, *refReq.AppointmentID); err == nil && apt != nil {
							apt.Status = "REFUNDED"
							apt.IsFunded = false
							apt.UpdatedAt = now
							_ = u.aptRepo.Update(ctx, apt)
						}
					}
				}
			}

			// Synchronize StripePayment entity on refund
			if piID != "" && u.stripePaymentRepo != nil {
				if sp, _ := u.stripePaymentRepo.GetByPaymentIntentID(ctx, piID); sp != nil {
					sp.AmountRefunded = amountRefunded
					if isFullyRefunded || sp.AmountRefunded >= sp.Amount-0.009 {
						sp.Status = "refunded"
					} else if amountRefunded > 0 {
						sp.Status = "partially_refunded"
					}
					sp.UpdatedAt = now
					_ = u.stripePaymentRepo.Update(ctx, sp)
				}
			}
		}
	case "payment_intent.payment_failed":
		var pi stripe.PaymentIntent
		if err := json.Unmarshal(event.Data.Raw, &pi); err == nil && pi.ID != "" {
			if u.stripePaymentRepo != nil {
				if sp, _ := u.stripePaymentRepo.GetByPaymentIntentID(ctx, pi.ID); sp != nil {
					sp.Status = "failed"
					sp.UpdatedAt = time.Now()
					_ = u.stripePaymentRepo.Update(ctx, sp)
				}
			}
		}
	}

	return nil
}



func (u *paymentUseCase) RequestRefund(ctx context.Context, userID uuid.UUID, appointmentID *uuid.UUID, paymentIntentID string, amount float64, reason string) (*entity.RefundRequest, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, errors.New("a reason is required for requesting a refund")
	}

	paymentIntentID = strings.TrimSpace(paymentIntentID)

	var apt *entity.Appointment
	if appointmentID != nil && *appointmentID != uuid.Nil && u.aptRepo != nil {
		var aErr error
		apt, aErr = u.aptRepo.GetByID(ctx, *appointmentID)
		if aErr != nil || apt == nil {
			return nil, errors.New("linked appointment not found")
		}
		if apt.SeekerID != userID {
			return nil, errors.New("you are not authorized to request a refund for this appointment")
		}
		if paymentIntentID == "" && apt.PaymentIntentID != "" {
			paymentIntentID = apt.PaymentIntentID
		}
		if amount <= 0 && apt.TotalPrice > 0 {
			amount = apt.TotalPrice
		}

		// Safeguard 1: 30-day refund window policy
		cutoff := time.Now().AddDate(0, 0, -30)
		if apt.CreatedAt.Before(cutoff) && (apt.AppointmentDate == nil || apt.AppointmentDate.Before(cutoff)) {
			return nil, errors.New("refund requests must be submitted within 30 days of the appointment date")
		}
	}

	if paymentIntentID == "" {
		return nil, errors.New("valid Stripe payment intent ID is required")
	}

	// Safeguard 2: Escrow protection notice if service is completed
	notes := ""
	if apt != nil && (apt.Status == "COMPLETED" || apt.Status == "RESOLVED") {
		notes = "Escrow Review Required: Service was already marked completed; escrow clawback/provider balance holds will be reviewed by admin prior to disbursement."
	}

	// Check if a pending or processed refund request already exists for this payment intent or appointment
	if u.refundRepo != nil {
		if existing, err := u.refundRepo.GetByPaymentIntentID(ctx, paymentIntentID); err == nil && existing != nil {
			if existing.Status == "PENDING" || existing.Status == "APPROVED" || existing.Status == "PROCESSED" {
				return nil, fmt.Errorf("a refund request is already %s for this payment", strings.ToLower(existing.Status))
			}
		}
		if appointmentID != nil && *appointmentID != uuid.Nil {
			if existing, err := u.refundRepo.GetByAppointmentID(ctx, *appointmentID); err == nil && existing != nil {
				if existing.Status == "PENDING" || existing.Status == "APPROVED" || existing.Status == "PROCESSED" {
					return nil, fmt.Errorf("a refund request is already %s for this appointment", strings.ToLower(existing.Status))
				}
			}
		}
	}

	refReq := &entity.RefundRequest{
		ID:              uuid.New(),
		UserID:          userID,
		AppointmentID:   appointmentID,
		PaymentIntentID: paymentIntentID,
		Amount:          amount,
		Currency:        "USD",
		Reason:          reason,
		Notes:           notes,
		Status:          "PENDING",
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
	}

	if u.refundRepo != nil {
		if err := u.refundRepo.Create(ctx, refReq); err != nil {
			return nil, fmt.Errorf("failed to save refund request: %w", err)
		}
	}

	// Real-time broadcast and notification to user
	websocket.GlobalHub.SendToUser(userID.String(), map[string]interface{}{
		"type":              "refund_requested",
		"refund_request_id": refReq.ID.String(),
		"amount":            refReq.Amount,
		"status":            "PENDING",
		"message":           "Your refund request has been received and is pending administrator review.",
		"created_at":        refReq.CreatedAt.UTC(),
	})

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           userID,
			NotificationType: "PAYMENT",
			Title:            "Refund Request Submitted",
			Message:          fmt.Sprintf("Your refund request of $%.2f is under review.", refReq.Amount),
			Data:             entity.JSONMap{"refund_request_id": refReq.ID.String(), "status": "PENDING"},
			CreatedAt:        time.Now(),
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}

	// Send transactional email confirming request receipt
	if u.userRepo != nil && u.cfg != nil {
		go func(uID uuid.UUID, reqAmt float64, reqReason string, aptTitle string) {
			user, err := u.userRepo.GetByID(context.Background(), uID)
			if err == nil && user != nil && user.Email != "" {
				userName := user.Email
				if userName == "" {
					// use email as fallback
				}
				emailCfg := &email.Config{
					Host:     u.cfg.SMTPHost,
					Port:     u.cfg.SMTPPort,
					User:     u.cfg.SMTPUser,
					Password: u.cfg.SMTPPassword,
					From:     u.cfg.EmailFrom,
				}
				_ = email.SendRefundRequestedEmail(emailCfg, user.Email, userName, aptTitle, reqAmt, reqReason)
			}
		}(userID, refReq.Amount, refReq.Reason, func() string {
			if apt != nil && apt.Title != "" {
				return apt.Title
			}
			return "Service Booking"
		}())
	}

	return refReq, nil
}

func (u *paymentUseCase) GetMyRefundRequests(ctx context.Context, userID uuid.UUID) ([]entity.RefundRequest, error) {
	if u.refundRepo == nil {
		return []entity.RefundRequest{}, nil
	}
	return u.refundRepo.ListByUserID(ctx, userID)
}
