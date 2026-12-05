package usecase

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"backend-go/internal/config"
	"backend-go/internal/domain/entity"
	"backend-go/internal/domain/repository"
	domainUsecase "backend-go/internal/domain/usecase"
	"backend-go/pkg/aimatcher"
	"backend-go/pkg/auth"
	"backend-go/pkg/cache"
	"backend-go/pkg/email"
	"backend-go/internal/websocket"
	"backend-go/pkg/fcm"
	stripeprice "github.com/stripe/stripe-go/v74/price"
	stripeproduct "github.com/stripe/stripe-go/v74/product"
	"github.com/google/uuid"
	"github.com/stripe/stripe-go/v74"
	"github.com/stripe/stripe-go/v74/paymentintent"
	"github.com/stripe/stripe-go/v74/refund"
)

type adminUseCase struct {
	adminRepo         repository.AdminRepository
	profileRepo       repository.ProfileRepository
	userRepo          repository.UserRepository
	walletRepo        repository.WalletRepository
	refundRepo        repository.RefundRequestRepository
	stripePaymentRepo repository.StripePaymentRepository
	aptRepo           repository.AppointmentRepository
	notifRepo         repository.NotificationRepository
	tokenRepo         repository.DeviceTokenRepository
	fcmClient         fcm.Client
	cache             cache.Cache
	cfg               *config.Config
}

func NewAdminUseCase(
	adminRepo repository.AdminRepository,
	profileRepo repository.ProfileRepository,
	userRepo repository.UserRepository,
	walletRepo repository.WalletRepository,
	refundRepo repository.RefundRequestRepository,
	stripePaymentRepo repository.StripePaymentRepository,
	aptRepo repository.AppointmentRepository,
	notifRepo repository.NotificationRepository,
	tokenRepo repository.DeviceTokenRepository,
	fcmClient fcm.Client,
	cache cache.Cache,
	cfg *config.Config,
) domainUsecase.AdminUseCase {
	return &adminUseCase{
		adminRepo:         adminRepo,
		profileRepo:       profileRepo,
		userRepo:          userRepo,
		walletRepo:        walletRepo,
		refundRepo:        refundRepo,
		stripePaymentRepo: stripePaymentRepo,
		aptRepo:           aptRepo,
		notifRepo:         notifRepo,
		tokenRepo:         tokenRepo,
		fcmClient:         fcmClient,
		cache:             cache,
		cfg:               cfg,
	}
}

func (u *adminUseCase) sendPush(userID uuid.UUID, title, body string, data map[string]string) {
	if u.fcmClient == nil || u.tokenRepo == nil {
		return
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

func (u *adminUseCase) logAudit(ctx context.Context, adminID *uuid.UUID, action, resType, resID string, details map[string]interface{}) {
	log := entity.AuditLog{
		ID:           uuid.New(),
		UserID:       adminID,
		Action:       action,
		ResourceType: resType,
		ResourceID:   resID,
		Details:      details,
		CreatedAt:    time.Now(),
	}
	_ = u.adminRepo.CreateAuditLog(ctx, &log)
}

func (u *adminUseCase) GetDashboardStats(ctx context.Context, adminID uuid.UUID) (*entity.AdminDashboardStats, error) {
	return u.adminRepo.GetDashboardStats(ctx)
}

func (u *adminUseCase) ListUsers(ctx context.Context, adminID uuid.UUID, filter repository.AdminUserFilter) ([]entity.User, int64, error) {
	return u.adminRepo.ListUsers(ctx, filter)
}

func (u *adminUseCase) GetUserByID(ctx context.Context, adminID, userID uuid.UUID) (*entity.User, error) {
	return u.adminRepo.GetUserByID(ctx, userID)
}

func (u *adminUseCase) CreateUser(ctx context.Context, adminID uuid.UUID, input domainUsecase.AdminCreateUserInput) (*entity.User, error) {
	// Check if user already exists
	existing, _ := u.userRepo.GetByEmail(ctx, input.Email)
	if existing != nil {
		return nil, errors.New("a user with this email already exists")
	}

	hashedPassword, err := auth.HashPassword(input.Password)
	if err != nil {
		return nil, errors.New("failed to hash password")
	}

	var roleID *uuid.UUID
	if input.RoleID != nil && *input.RoleID != "" {
		if parsed, err := uuid.Parse(*input.RoleID); err == nil {
			roleID = &parsed
		}
	}

	now := time.Now()
	user := entity.User{
		ID:          uuid.New(),
		Email:       input.Email,
		Password:    hashedPassword,
		IsStaff:     input.IsStaff,
		IsActive:    input.IsActive,
		IsVerified:  input.IsVerified,
		AdminRoleID: roleID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	if err := u.userRepo.Create(ctx, &user); err != nil {
		return nil, err
	}

	userType := input.UserType
	if userType == "" {
		userType = "SEEKER"
	}
	tier := input.SubscriptionTier
	if tier == "" {
		tier = "BASIC"
	}

	profile := entity.Profile{
		ID:                   uuid.New(),
		UserID:               user.ID,
		FirstName:            input.FirstName,
		LastName:             input.LastName,
		Phone:                input.Phone,
		UserType:             userType,
		SubscriptionTier:     tier,
		SubscriptionInterval: input.SubscriptionInterval,
		PreferredPaymentMode: input.PreferredPaymentMode,
		Bio:                  input.Bio,
		City:                 input.City,
		State:                input.State,
		ZipCode:              input.ZipCode,
		Address:              input.Address,
		Country:              input.Country,
		Gender:               input.Gender,
		Service:              input.Service,
		IsIdentityVerified:   input.IsIdentityVerified,
		CreatedAt:            now,
		UpdatedAt:            now,
	}
	_ = u.profileRepo.Create(ctx, &profile)

	// Create wallet
	_ = u.walletRepo.Create(ctx, &entity.Wallet{
		ID:        uuid.New(),
		UserID:    user.ID,
		Balance:   0,
		Currency: "USD",
		CreatedAt: now,
		UpdatedAt: now,
	})

	u.logAudit(ctx, &adminID, "ADMIN_CREATE_USER", "User", user.ID.String(), map[string]interface{}{
 "email":     user.Email,
 "is_staff":  user.IsStaff,
 "user_type": userType,
	})

	return u.adminRepo.GetUserByID(ctx, user.ID)
}

func (u *adminUseCase) UpdateUser(ctx context.Context, adminID, userID uuid.UUID, input domainUsecase.AdminUpdateUserInput) (*entity.User, error) {
	user, err := u.adminRepo.GetUserByID(ctx, userID)
	if err != nil || user == nil {
		return nil, errors.New("user not found")
	}

	details := make(map[string]interface{})

	if input.Email != nil && *input.Email != "" {
		user.Email = *input.Email
		details["email"] = *input.Email
	}
	if input.Password != nil && *input.Password != "" {
		if hashed, err := auth.HashPassword(*input.Password); err == nil {
			user.Password = hashed
			details["password_changed"] = true
		}
	}
	if input.RoleID != nil {
		if *input.RoleID == "" {
			user.AdminRoleID = nil
			details["role_id"] = nil
		} else if parsed, err := uuid.Parse(*input.RoleID); err == nil {
			user.AdminRoleID = &parsed
			details["role_id"] = *input.RoleID
		}
	}
	var statusChangeAction string // "SUSPENDED" or "REINSTATED"
	if input.IsActive != nil {
		wasActive := user.IsActive
		user.IsActive = *input.IsActive
		details["is_active"] = *input.IsActive

		if wasActive && !user.IsActive {
			statusChangeAction = "SUSPENDED"
			now := time.Now()
			user.SuspendedAt = &now
			if input.SuspensionReason != nil && *input.SuspensionReason != "" {
				user.SuspensionReason = *input.SuspensionReason
			} else if user.SuspensionReason == "" {
				user.SuspensionReason = "Account suspended by platform administrator for policy or security review."
			}
			details["suspension_reason"] = user.SuspensionReason
		} else if !wasActive && user.IsActive {
			statusChangeAction = "REINSTATED"
			user.SuspendedAt = nil
			user.SuspensionReason = ""
			details["reinstated"] = true
		}
	} else if input.SuspensionReason != nil {
		user.SuspensionReason = *input.SuspensionReason
		details["suspension_reason"] = *input.SuspensionReason
	}

	if input.IsStaff != nil {
		user.IsStaff = *input.IsStaff
		details["is_staff"] = *input.IsStaff
	}
	if input.IsVerified != nil {
		user.IsVerified = *input.IsVerified
		details["is_verified"] = *input.IsVerified
	}
	if input.IsIdentityVerified != nil {
		if profile, err := u.profileRepo.GetByUserID(ctx, user.ID); err == nil && profile != nil {
			profile.IsIdentityVerified = *input.IsIdentityVerified
			_ = u.profileRepo.Update(ctx, profile)
		}
		now := time.Now()
		if *input.IsIdentityVerified {
			if existingBC, err := u.adminRepo.GetBackgroundCheckByProviderID(ctx, user.ID); err == nil && existingBC != nil {
				existingBC.Status = "clear"
				existingBC.Adjudication = "CLEARED"
				existingBC.Notes = fmt.Sprintf("%s\n[Admin Clearance]: Manually cleared via admin portal", existingBC.Notes)
				existingBC.LastSyncedAt = &now
				_ = u.adminRepo.UpdateBackgroundCheck(ctx, existingBC)
			} else {
				newBC := &entity.BackgroundCheck{
					ID:           uuid.New(),
					ProviderID:   user.ID,
					Status: "clear",
					Adjudication: "CLEARED",
					Package: "tasker_standard",
					Notes: "[Admin Clearance]: Manually cleared via admin portal",
					LastSyncedAt: &now,
					CreatedAt:    now,
					UpdatedAt:    now,
				}
				_ = u.adminRepo.UpdateBackgroundCheck(ctx, newBC)
			}
		} else {
			if existingBC, err := u.adminRepo.GetBackgroundCheckByProviderID(ctx, user.ID); err == nil && existingBC != nil {
				existingBC.Status = "consider"
				existingBC.Adjudication = "SUSPENDED"
				_ = u.adminRepo.UpdateBackgroundCheck(ctx, existingBC)
			}
		}
		details["is_identity_verified"] = *input.IsIdentityVerified
	}

	if err := u.adminRepo.UpdateUser(ctx, user); err != nil {
		return nil, err
	}

	// Dispatch Transactional Emails and System In-App Notifications on Suspension / Reinstatement
	switch statusChangeAction {
case "SUSPENDED":
		recipientName := user.Email
		if user.Profile != nil && user.Profile.FirstName != "" {
			recipientName = strings.TrimSpace(user.Profile.FirstName + " " + user.Profile.LastName)
		}
		suspensionReason := user.SuspensionReason
		if suspensionReason == "" {
			suspensionReason = "Violation of platform terms of service or ongoing safety and compliance review."
		}

		go func(emailAddr, name, reason string) {
			cfg := u.cfg
			if cfg != nil && cfg.SMTPHost != "" {
				emailCfg := &email.Config{
					Host:     cfg.SMTPHost,
					Port:     cfg.SMTPPort,
					User:     cfg.SMTPUser,
					Password: cfg.SMTPPassword,
					From:     cfg.EmailFrom,
				}
				_ = email.SendAccountSuspensionEmail(emailCfg, emailAddr, name, reason)
			}
		}(user.Email, recipientName, suspensionReason)

		_ = u.adminRepo.CreateNotification(ctx, &entity.Notification{
			ID:               uuid.New(),
			UserID:           user.ID,
			NotificationType: "ACCOUNT_SUSPENDED",
			Title: "Account Suspended",
			Message: "Your account has been suspended by administration. Reason: " + suspensionReason,
			IsRead:           false,
			CreatedAt:        time.Now(),
		})
	case "REINSTATED":
		recipientName := user.Email
		if user.Profile != nil && user.Profile.FirstName != "" {
			recipientName = strings.TrimSpace(user.Profile.FirstName + " " + user.Profile.LastName)
		}

		go func(emailAddr, name string) {
			cfg := u.cfg
			if cfg != nil && cfg.SMTPHost != "" {
				emailCfg := &email.Config{
					Host:     cfg.SMTPHost,
					Port:     cfg.SMTPPort,
					User:     cfg.SMTPUser,
					Password: cfg.SMTPPassword,
					From:     cfg.EmailFrom,
				}
				_ = email.SendAccountReinstatedEmail(emailCfg, emailAddr, name)
			}
		}(user.Email, recipientName)

		_ = u.adminRepo.CreateNotification(ctx, &entity.Notification{
			ID:               uuid.New(),
			UserID:           user.ID,
			NotificationType: "SYSTEM_ALERT",
			Title: "Account Reinstated",
			Message: "Your Neighbor Services account has been reviewed and reinstated. You may now resume using all services.",
			IsRead:           false,
			CreatedAt:        time.Now(),
		})
	}

	if user.Profile != nil {
		profileUpdated := false
		if input.FirstName != nil {
			user.Profile.FirstName = *input.FirstName
			details["first_name"] = *input.FirstName
			profileUpdated = true
		}
		if input.LastName != nil {
			user.Profile.LastName = *input.LastName
			details["last_name"] = *input.LastName
			profileUpdated = true
		}
		if input.Phone != nil {
			user.Profile.Phone = *input.Phone
			details["phone"] = *input.Phone
			profileUpdated = true
		}
		if input.UserType != nil && *input.UserType != "" {
			user.Profile.UserType = *input.UserType
			details["user_type"] = *input.UserType
			profileUpdated = true
		}
		if input.SubscriptionTier != nil && *input.SubscriptionTier != "" {
			user.Profile.SubscriptionTier = *input.SubscriptionTier
			details["subscription_tier"] = *input.SubscriptionTier
			profileUpdated = true
		}
		if input.SubscriptionInterval != nil && *input.SubscriptionInterval != "" {
			user.Profile.SubscriptionInterval = *input.SubscriptionInterval
			details["subscription_interval"] = *input.SubscriptionInterval
			profileUpdated = true
		}
		if input.PreferredPaymentMode != nil && *input.PreferredPaymentMode != "" {
			user.Profile.PreferredPaymentMode = *input.PreferredPaymentMode
			details["preferred_payment_mode"] = *input.PreferredPaymentMode
			profileUpdated = true
		}
		if input.Bio != nil {
			user.Profile.Bio = *input.Bio
			details["bio"] = *input.Bio
			profileUpdated = true
		}
		if input.City != nil {
			user.Profile.City = *input.City
			details["city"] = *input.City
			profileUpdated = true
		}
		if input.State != nil {
			user.Profile.State = *input.State
			details["state"] = *input.State
			profileUpdated = true
		}
		if input.ZipCode != nil {
			user.Profile.ZipCode = *input.ZipCode
			details["zip_code"] = *input.ZipCode
			profileUpdated = true
		}
		if input.Address != nil {
			user.Profile.Address = *input.Address
			details["address"] = *input.Address
			profileUpdated = true
		}
		if input.Country != nil {
			user.Profile.Country = *input.Country
			details["country"] = *input.Country
			profileUpdated = true
		}
		if input.Gender != nil {
			user.Profile.Gender = *input.Gender
			details["gender"] = *input.Gender
			profileUpdated = true
		}
		if input.Service != nil {
			user.Profile.Service = *input.Service
			details["service"] = *input.Service
			profileUpdated = true
		}
		if input.IsIdentityVerified != nil {
			user.Profile.IsIdentityVerified = *input.IsIdentityVerified
			details["is_identity_verified"] = *input.IsIdentityVerified
			profileUpdated = true
		}
		if profileUpdated {
			user.Profile.UpdatedAt = time.Now()
			_ = u.profileRepo.Update(ctx, user.Profile)
		}
	}

	if input.WalletBalanceDelta != nil && *input.WalletBalanceDelta != 0 {
		wallet, err := u.adminRepo.GetWalletByUserID(ctx, userID)
		if err == nil && wallet != nil {
			wallet.Balance += *input.WalletBalanceDelta
			_ = u.adminRepo.UpdateWallet(ctx, wallet)
			details["wallet_delta"] = *input.WalletBalanceDelta
		}
	}

	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_USER", "User", userID.String(), details)
	return u.adminRepo.GetUserByID(ctx, userID)
}

func (u *adminUseCase) DeleteUser(ctx context.Context, adminID, userID uuid.UUID) error {
	if adminID == userID {
		return errors.New("cannot delete your own account")
	}
	err := u.adminRepo.DeleteUser(ctx, userID)
	if err == nil {
		u.logAudit(ctx, &adminID, "ADMIN_DELETE_USER", "User", userID.String(), nil)
	}
	return err
}

func (u *adminUseCase) ListVerifications(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.ProviderVerification, int64, error) {
	return u.adminRepo.ListVerifications(ctx, status, limit, offset)
}

func (u *adminUseCase) ApproveVerification(ctx context.Context, adminID, verificationID uuid.UUID) error {
	v, err := u.adminRepo.GetVerificationByID(ctx, verificationID)
	if err != nil || v == nil {
		return errors.New("verification not found")
	}

	v.Status = "APPROVED"
	v.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateVerification(ctx, v); err != nil {
		return err
	}

	if profile, err := u.profileRepo.GetByUserID(ctx, v.ProviderID); err == nil && profile != nil {
		profile.IsIdentityVerified = true
		profile.UpdatedAt = time.Now()
		_ = u.profileRepo.Update(ctx, profile)
	}

	if user, err := u.adminRepo.GetUserByID(ctx, v.ProviderID); err == nil && user != nil {
		user.IsVerified = true
		_ = u.adminRepo.UpdateUser(ctx, user)
	}

	u.logAudit(ctx, &adminID, "ADMIN_APPROVE_VERIFICATION", "ProviderVerification", verificationID.String(), map[string]interface{}{
 "provider_id": v.ProviderID.String(),
	})
	return nil
}

func (u *adminUseCase) RejectVerification(ctx context.Context, adminID, verificationID uuid.UUID) error {
	v, err := u.adminRepo.GetVerificationByID(ctx, verificationID)
	if err != nil || v == nil {
		return errors.New("verification not found")
	}

	v.Status = "REJECTED"
	v.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateVerification(ctx, v); err != nil {
		return err
	}

	if profile, err := u.profileRepo.GetByUserID(ctx, v.ProviderID); err == nil && profile != nil {
		profile.IsIdentityVerified = false
		profile.UpdatedAt = time.Now()
		_ = u.profileRepo.Update(ctx, profile)
	}

	u.logAudit(ctx, &adminID, "ADMIN_REJECT_VERIFICATION", "ProviderVerification", verificationID.String(), map[string]interface{}{
 "provider_id": v.ProviderID.String(),
	})
	return nil
}

func (u *adminUseCase) ListBackgroundChecks(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.BackgroundCheck, int64, error) {
	return u.adminRepo.ListBackgroundChecks(ctx, status, limit, offset)
}

func (u *adminUseCase) OverrideBackgroundCheck(ctx context.Context, adminID, checkID uuid.UUID, status, notes string) error {
	normStatus := strings.ToUpper(strings.TrimSpace(status))
	isClear := normStatus == "CLEAR" || normStatus == "PASSED" || normStatus == "APPROVED"

	var providerID uuid.UUID
	now := time.Now()

	bc, err := u.adminRepo.GetBackgroundCheckByID(ctx, checkID)
	if err == nil && bc != nil {
		providerID = bc.ProviderID
		if isClear {
			bc.Status = "clear"
			bc.Adjudication = "CLEARED"
			if bc.ClearedAt == nil {
				t := now
				bc.ClearedAt = &t
			}
		} else {
			bc.Status = strings.ToLower(normStatus)
			bc.Adjudication = normStatus
		}
		if notes != "" {
			bc.Notes = fmt.Sprintf("%s\n[Admin Override]: %s", bc.Notes, notes)
		} else if isClear {
			bc.Notes = fmt.Sprintf("%s\n[Admin Override]: Manually cleared by administrator", bc.Notes)
		}
		bc.LastSyncedAt = &now
		if err := u.adminRepo.UpdateBackgroundCheck(ctx, bc); err != nil {
			return err
		}
	} else {
		// Treat checkID as provider user ID if not found as background check ID
		providerID = checkID
		if existingBC, err := u.adminRepo.GetBackgroundCheckByProviderID(ctx, providerID); err == nil && existingBC != nil {
			bc = existingBC
			if isClear {
				bc.Status = "clear"
				bc.Adjudication = "CLEARED"
				if bc.ClearedAt == nil {
					t := now
					bc.ClearedAt = &t
				}
			} else {
				bc.Status = strings.ToLower(normStatus)
				bc.Adjudication = normStatus
			}
			if notes != "" {
				bc.Notes = fmt.Sprintf("%s\n[Admin Override]: %s", bc.Notes, notes)
			} else if isClear {
				bc.Notes = fmt.Sprintf("%s\n[Admin Override]: Manually cleared by administrator", bc.Notes)
			}
			bc.LastSyncedAt = &now
			if err := u.adminRepo.UpdateBackgroundCheck(ctx, bc); err != nil {
				return err
			}
		} else {
			// Check if provider user profile exists
			if profile, pErr := u.profileRepo.GetByUserID(ctx, providerID); pErr == nil && profile != nil {
				statusVal := "consider"
				var clearedAt *time.Time
				if isClear {
					statusVal = "clear"
					t := now
					clearedAt = &t
				}
				newBC := &entity.BackgroundCheck{
					ID:           uuid.New(),
					ProviderID:   providerID,
					Status:       statusVal,
					Adjudication: normStatus,
					Package:      "tasker_standard",
					ClearedAt:    clearedAt,
					Notes:        notes,
					LastSyncedAt: &now,
					CreatedAt:    now,
					UpdatedAt:    now,
				}
				if newBC.Notes == "" && isClear {
					newBC.Notes = "Manually cleared by administrator"
				}
				if err := u.adminRepo.UpdateBackgroundCheck(ctx, newBC); err != nil {
					return err
				}
			} else {
				return errors.New("background check or provider user not found")
			}
		}
	}

	if providerID != uuid.Nil {
		if profile, err := u.profileRepo.GetByUserID(ctx, providerID); err == nil && profile != nil {
			profile.IsIdentityVerified = isClear
			_ = u.profileRepo.Update(ctx, profile)
		}
	}

	u.logAudit(ctx, &adminID, "ADMIN_OVERRIDE_BACKGROUND_CHECK", "BackgroundCheck", checkID.String(), map[string]interface{}{
 "status": normStatus,
 "notes":  notes,
	})
	return nil
}

func (u *adminUseCase) ListReports(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.Report, int64, error) {
	return u.adminRepo.ListReports(ctx, status, limit, offset)
}

func (u *adminUseCase) ResolveReport(ctx context.Context, adminID, reportID uuid.UUID, resolution string) error {
	rep, err := u.adminRepo.GetReportByID(ctx, reportID)
	if err != nil || rep == nil {
		return errors.New("report not found")
	}

	rep.Status = "RESOLVED"
	if err := u.adminRepo.UpdateReport(ctx, rep); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_RESOLVE_REPORT", "Report", reportID.String(), map[string]interface{}{
 "resolution": resolution,
	})
	return nil
}

func (u *adminUseCase) ListDisputes(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.Dispute, int64, error) {
	return u.adminRepo.ListDisputes(ctx, status, limit, offset)
}

func (u *adminUseCase) ResolveDispute(ctx context.Context, adminID, disputeID uuid.UUID, notes string) error {
	d, err := u.adminRepo.GetDisputeByID(ctx, disputeID)
	if err != nil || d == nil {
		return errors.New("dispute not found")
	}

	d.Status = "RESOLVED"
	if notes != "" {
		d.ResolutionNotes = notes
	}
	d.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateDispute(ctx, d); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_RESOLVE_DISPUTE", "Dispute", disputeID.String(), map[string]interface{}{
 "status": "RESOLVED",
 "notes":  notes,
	})
	return nil
}

func (u *adminUseCase) RejectDispute(ctx context.Context, adminID, disputeID uuid.UUID, notes string) error {
	d, err := u.adminRepo.GetDisputeByID(ctx, disputeID)
	if err != nil || d == nil {
		return errors.New("dispute not found")
	}

	d.Status = "REJECTED"
	if notes != "" {
		d.ResolutionNotes = notes
	}
	d.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateDispute(ctx, d); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_REJECT_DISPUTE", "Dispute", disputeID.String(), map[string]interface{}{
 "status": "REJECTED",
 "notes":  notes,
	})
	return nil
}

func (u *adminUseCase) ListPayoutRequests(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.PayoutRequest, int64, error) {
	return u.adminRepo.ListPayoutRequests(ctx, status, limit, offset)
}

func (u *adminUseCase) ApprovePayout(ctx context.Context, adminID, payoutID uuid.UUID) error {
	pr, err := u.adminRepo.GetPayoutRequestByID(ctx, payoutID)
	if err != nil || pr == nil {
		return errors.New("payout request not found")
	}

	if pr.Status != "PENDING" {
		return errors.New("payout is not in pending state")
	}

	pr.Status = "PROCESSED"
	now := time.Now()
	pr.ProcessedAt = &now

	if err := u.adminRepo.UpdatePayoutRequest(ctx, pr); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_APPROVE_PAYOUT", "PayoutRequest", payoutID.String(), map[string]interface{}{
 "amount": pr.Amount,
	})

	if u.cfg != nil && u.cfg.SMTPHost != "" && u.walletRepo != nil && u.userRepo != nil {
		go func() {
			if wallet, err := u.walletRepo.GetByID(context.Background(), pr.WalletID); err == nil && wallet != nil {
				if user, uErr := u.userRepo.GetByID(context.Background(), wallet.UserID); uErr == nil && user != nil {
					prof, _ := u.profileRepo.GetByUserID(context.Background(), wallet.UserID)
					if prof == nil || prof.EmailNotificationsEnabled {
						_ = email.SendPayoutStatusEmail(&email.Config{
							Host:     u.cfg.SMTPHost,
							Port:     u.cfg.SMTPPort,
							User:     u.cfg.SMTPUser,
							Password: u.cfg.SMTPPassword,
							From:     u.cfg.EmailFrom,
						}, user.Email, user.Email, pr.Amount, "APPROVED", "")
					}
				}
			}
		}()
	}

	return nil
}

func (u *adminUseCase) RejectPayout(ctx context.Context, adminID, payoutID uuid.UUID, notes string) error {
	pr, err := u.adminRepo.GetPayoutRequestByID(ctx, payoutID)
	if err != nil || pr == nil {
		return errors.New("payout request not found")
	}

	if pr.Status != "PENDING" {
		return errors.New("payout is not in pending state")
	}

	pr.Status = "REJECTED"
	pr.AdminNotes = notes
	now := time.Now()
	pr.ProcessedAt = &now

	if err := u.adminRepo.UpdatePayoutRequest(ctx, pr); err != nil {
		return err
	}

	// Refund amount back to provider's wallet
	if wallet, err := u.walletRepo.GetByID(ctx, pr.WalletID); err == nil && wallet != nil {
		wallet.Balance += pr.Amount
		_ = u.walletRepo.Update(ctx, wallet)

		if u.cfg != nil && u.cfg.SMTPHost != "" && u.userRepo != nil {
			go func() {
				if user, uErr := u.userRepo.GetByID(context.Background(), wallet.UserID); uErr == nil && user != nil {
					prof, _ := u.profileRepo.GetByUserID(context.Background(), wallet.UserID)
					if prof == nil || prof.EmailNotificationsEnabled {
						_ = email.SendPayoutStatusEmail(&email.Config{
							Host:     u.cfg.SMTPHost,
							Port:     u.cfg.SMTPPort,
							User:     u.cfg.SMTPUser,
							Password: u.cfg.SMTPPassword,
							From:     u.cfg.EmailFrom,
						}, user.Email, user.Email, pr.Amount, "REJECTED", notes)
					}
				}
			}()
		}
	}

	u.logAudit(ctx, &adminID, "ADMIN_REJECT_PAYOUT", "PayoutRequest", payoutID.String(), map[string]interface{}{
 "amount": pr.Amount,
 "notes":  notes,
	})
	return nil
}

func (u *adminUseCase) ListWallets(ctx context.Context, adminID uuid.UUID, limit, offset int) ([]entity.Wallet, int64, error) {
	return u.adminRepo.ListWallets(ctx, limit, offset)
}

func (u *adminUseCase) ListSubscriptions(ctx context.Context, adminID uuid.UUID, isActive *bool, limit, offset int) ([]entity.Subscription, int64, error) {
	return u.adminRepo.ListSubscriptions(ctx, isActive, limit, offset)
}

func (u *adminUseCase) ToggleSubscription(ctx context.Context, adminID, subID uuid.UUID, isActive bool) error {
	sub, err := u.adminRepo.GetSubscriptionByID(ctx, subID)
	if err != nil || sub == nil {
		return errors.New("subscription not found")
	}

	sub.IsActive = isActive
	sub.UpdatedAt = time.Now()
	if err := u.adminRepo.UpdateSubscription(ctx, sub); err != nil {
		return err
	}

	if profile, err := u.profileRepo.GetByUserID(ctx, sub.UserID); err == nil && profile != nil {
		if !isActive {
			profile.SubscriptionTier = "NONE"
			profile.SubscriptionInterval = "none"
			_ = u.profileRepo.UpdateCatalogServices(ctx, profile.ID, []uuid.UUID{})
		}
		_ = u.profileRepo.Update(ctx, profile)
	}

	u.logAudit(ctx, &adminID, "ADMIN_TOGGLE_SUBSCRIPTION", "Subscription", subID.String(), map[string]interface{}{
 "is_active": isActive,
	})
	return nil
}

func (u *adminUseCase) AssignSubscription(ctx context.Context, adminID uuid.UUID, input domainUsecase.AssignSubscriptionInput) (*entity.Subscription, error) {
	if input.UserID == uuid.Nil {
		return nil, errors.New("user_id is required")
	}

	tier := strings.ToUpper(strings.TrimSpace(input.Tier))
	interval := strings.ToLower(strings.TrimSpace(input.Interval))
	if interval == "" {
		interval = "month"
	}

	// If a plan ID is provided, fetch the plan
	if input.PlanID != nil && *input.PlanID != uuid.Nil {
		p, err := u.adminRepo.GetSubscriptionPlanByID(ctx, *input.PlanID)
		if err == nil && p != nil {
			if tier == "" {
				tier = strings.ToUpper(p.Tier)
			}
			if input.Interval == "" {
				interval = strings.ToLower(p.Interval)
			}
		}
	}

	if tier == "" {
		tier = "SILVER"
	}

	// Calculate expiration / next payment
	nextPayment := input.NextPayment
	if nextPayment == nil {
		t := time.Now().AddDate(0, 1, 0)
		switch interval {
case "year":
			t = time.Now().AddDate(1, 0, 0)
		case "lifetime":
			t = time.Now().AddDate(100, 0, 0)
		}
		nextPayment = &t
	}

	storeTxID := input.StoreTransactionID
	if storeTxID == "" {
		storeTxID = "ADMIN_MANUAL_GRANT_" + uuid.New().String()[:8]
	}

	// Check if user already has a subscription record
	existing, _ := u.adminRepo.GetSubscriptionByUserID(ctx, input.UserID)
	var sub *entity.Subscription
	if existing != nil {
		existing.PlanID = input.PlanID
		existing.IsActive = input.IsActive
		existing.NextPayment = nextPayment
		existing.StoreTransactionID = storeTxID
		existing.UpdatedAt = time.Now()
		if err := u.adminRepo.UpdateSubscription(ctx, existing); err != nil {
			return nil, err
		}
		sub = existing
	} else {
		newSub := entity.Subscription{
			ID:                 uuid.New(),
			UserID:             input.UserID,
			PlanID:             input.PlanID,
			StoreTransactionID: storeTxID,
			NextPayment:        nextPayment,
			IsActive:           input.IsActive,
			CreatedAt:          time.Now(),
			UpdatedAt:          time.Now(),
		}
		if err := u.adminRepo.CreateSubscription(ctx, &newSub); err != nil {
			return nil, err
		}
		sub = &newSub
	}

	// Update user profile tier and interval
	if profile, err := u.profileRepo.GetByUserID(ctx, input.UserID); err == nil && profile != nil {
		if input.IsActive {
			profile.SubscriptionTier = tier
			profile.SubscriptionInterval = interval
		} else {
			profile.SubscriptionTier = "NONE"
			profile.SubscriptionInterval = "none"
		}
		_ = u.profileRepo.Update(ctx, profile)
	}

	// Reload full subscription with preloaded relations
	reloaded, err := u.adminRepo.GetSubscriptionByID(ctx, sub.ID)
	if err == nil && reloaded != nil {
		sub = reloaded
	}

	u.logAudit(ctx, &adminID, "ADMIN_ASSIGN_SUBSCRIPTION", "Subscription", sub.ID.String(), map[string]interface{}{
 "user_id":   input.UserID.String(),
 "tier":      tier,
 "interval":  interval,
 "is_active": input.IsActive,
 "notes":     input.Notes,
	})

	return sub, nil
}

// ─── SUBSCRIPTION PLANS & TIERS ──────────────────────────────────────────────

func (u *adminUseCase) ListSubscriptionPlans(ctx context.Context, adminID uuid.UUID) ([]entity.SubscriptionPlan, error) {
	return u.adminRepo.ListSubscriptionPlans(ctx)
}

func (u *adminUseCase) CreateSubscriptionPlan(ctx context.Context, adminID uuid.UUID, plan *entity.SubscriptionPlan) (*entity.SubscriptionPlan, error) {
	if plan.ID == uuid.Nil {
		plan.ID = uuid.New()
	}
	now := time.Now()
	plan.CreatedAt = now
	plan.UpdatedAt = now
	if err := u.adminRepo.CreateSubscriptionPlan(ctx, plan); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_SUBSCRIPTION_PLAN", "SubscriptionPlan", plan.ID.String(), map[string]interface{}{
 "name":  plan.Name,
 "tier":  plan.Tier,
 "price": plan.Price,
	})
	return plan, nil
}

func (u *adminUseCase) UpdateSubscriptionPlan(ctx context.Context, adminID uuid.UUID, plan *entity.SubscriptionPlan) (*entity.SubscriptionPlan, error) {
	plan.UpdatedAt = time.Now()
	if err := u.adminRepo.UpdateSubscriptionPlan(ctx, plan); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_SUBSCRIPTION_PLAN", "SubscriptionPlan", plan.ID.String(), map[string]interface{}{
 "name":  plan.Name,
 "tier":  plan.Tier,
 "price": plan.Price,
	})
	return plan, nil
}

func (u *adminUseCase) DeleteSubscriptionPlan(ctx context.Context, adminID, planID uuid.UUID) error {
	if err := u.adminRepo.DeleteSubscriptionPlan(ctx, planID); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_SUBSCRIPTION_PLAN", "SubscriptionPlan", planID.String(), nil)
	return nil
}

func (u *adminUseCase) SyncSubscriptionPlanToStripe(ctx context.Context, adminID, planID uuid.UUID) (*entity.SubscriptionPlan, error) {
	if u.cfg == nil || u.cfg.StripeSecretKey == "" {
		return nil, errors.New("stripe secret key is not configured")
	}
	stripe.Key = u.cfg.StripeSecretKey

	plans, err := u.adminRepo.ListSubscriptionPlans(ctx)
	if err != nil {
		return nil, err
	}
	var target *entity.SubscriptionPlan
	for i := range plans {
		if plans[i].ID == planID {
			target = &plans[i]
			break
		}
	}
	if target == nil {
		return nil, errors.New("subscription plan not found")
	}

	if target.StripeProductID == "" {
		prodParams := &stripe.ProductParams{
			Name:        stripe.String(target.Name),
			Description: stripe.String(target.Description),
			Active:      stripe.Bool(target.IsActive),
		}
		prod, err := stripeproduct.New(prodParams)
		if err != nil {
			return nil, fmt.Errorf("failed to create Stripe product: %w", err)
		}
		target.StripeProductID = prod.ID
	} else {
		_, err := stripeproduct.Update(target.StripeProductID, &stripe.ProductParams{
			Name:        stripe.String(target.Name),
			Description: stripe.String(target.Description),
			Active:      stripe.Bool(target.IsActive),
		})
		if err != nil {
			return nil, fmt.Errorf("failed to update Stripe product: %w", err)
		}
	}

	if target.StripePriceID == "" && target.Price > 0 {
		interval := strings.ToLower(strings.TrimSpace(target.Interval))
		if interval != "year" && interval != "week" && interval != "day" {
			interval = "month"
		}
		currency := strings.ToLower(strings.TrimSpace(target.Currency))
		if currency == "" {
			currency = "usd"
		}
		priceParams := &stripe.PriceParams{
			Product:    stripe.String(target.StripeProductID),
			UnitAmount: stripe.Int64(int64(target.Price * 100)),
			Currency:   stripe.String(currency),
			Recurring: &stripe.PriceRecurringParams{
				Interval: stripe.String(interval),
			},
		}
		pr, err := stripeprice.New(priceParams)
		if err != nil {
			return nil, fmt.Errorf("failed to create Stripe price: %w", err)
		}
		target.StripePriceID = pr.ID
	}

	if err := u.adminRepo.UpdateSubscriptionPlan(ctx, target); err != nil {
		return nil, fmt.Errorf("failed to save Stripe IDs to plan: %w", err)
	}
	u.logAudit(ctx, &adminID, "ADMIN_SYNC_SUBSCRIPTION_PLAN_STRIPE", "SubscriptionPlan", planID.String(), map[string]interface{}{
		"stripe_product_id": target.StripeProductID,
		"stripe_price_id":   target.StripePriceID,
	})
	return target, nil
}

func (u *adminUseCase) invalidateCatalogCache(ctx context.Context) {
	if u.cache != nil {
		_ = u.cache.Delete(ctx, "cache:categories:active")
		_ = u.cache.DeleteByPattern(ctx, "cache:catalog:*")
		_ = u.cache.DeleteByPattern(ctx, "cache:*categories*")
		_ = u.cache.DeleteByPattern(ctx, "cache:*catalog*")
	}
}

func (u *adminUseCase) CreateCategory(ctx context.Context, adminID uuid.UUID, cat *entity.Category) (*entity.Category, error) {
	cat.ID = uuid.New()
	cat.CreatedAt = time.Now()
	if err := u.adminRepo.CreateCategory(ctx, cat); err != nil {
		return nil, err
	}
	u.invalidateCatalogCache(ctx)
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_CATEGORY", "Category", cat.ID.String(), map[string]interface{}{
 "name": cat.Name,
	})
	return cat, nil
}

func (u *adminUseCase) UpdateCategory(ctx context.Context, adminID, catID uuid.UUID, name, description, icon string) (*entity.Category, error) {
	cat := entity.Category{
		ID:          catID,
		Name:        name,
		Description: description,
		Image:       icon,
		UpdatedAt:   time.Now(),
	}
	if err := u.adminRepo.UpdateCategory(ctx, &cat); err != nil {
		return nil, err
	}
	u.invalidateCatalogCache(ctx)
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_CATEGORY", "Category", catID.String(), map[string]interface{}{
 "name": name,
	})
	return &cat, nil
}

func (u *adminUseCase) DeleteCategory(ctx context.Context, adminID, catID uuid.UUID) error {
	err := u.adminRepo.DeleteCategory(ctx, catID)
	if err == nil {
		u.invalidateCatalogCache(ctx)
		u.logAudit(ctx, &adminID, "ADMIN_DELETE_CATEGORY", "Category", catID.String(), nil)
	}
	return err
}

func (u *adminUseCase) BulkDeleteCategories(ctx context.Context, adminID uuid.UUID, ids []uuid.UUID) error {
	err := u.adminRepo.BulkDeleteCategories(ctx, ids)
	if err == nil {
		u.invalidateCatalogCache(ctx)
		u.logAudit(ctx, &adminID, "ADMIN_BULK_DELETE_CATEGORIES", "Category", fmt.Sprintf("count:%d", len(ids)), map[string]interface{}{
 "count": len(ids),
		})
	}
	return err
}

func (u *adminUseCase) CreateCatalogService(ctx context.Context, adminID uuid.UUID, cs *entity.CatalogService) (*entity.CatalogService, error) {
	cs.ID = uuid.New()
	cs.CreatedAt = time.Now()
	if err := u.adminRepo.CreateCatalogService(ctx, cs); err != nil {
		return nil, err
	}
	u.invalidateCatalogCache(ctx)
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_CATALOG_SERVICE", "CatalogService", cs.ID.String(), map[string]interface{}{
 "name": cs.Name,
	})
	return cs, nil
}

func (u *adminUseCase) UpdateCatalogService(ctx context.Context, adminID, csID uuid.UUID, name, description string, basePrice float64, categoryID *uuid.UUID) (*entity.CatalogService, error) {
	var catID uuid.UUID
	if categoryID != nil {
		catID = *categoryID
	}
	bp := basePrice
	cs := entity.CatalogService{
		ID:          csID,
		Name:        name,
		Description: description,
		BasePrice:   &bp,
		CategoryID:  catID,
		UpdatedAt:   time.Now(),
	}
	if err := u.adminRepo.UpdateCatalogService(ctx, &cs); err != nil {
		return nil, err
	}
	u.invalidateCatalogCache(ctx)
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_CATALOG_SERVICE", "CatalogService", csID.String(), map[string]interface{}{
 "name": name,
	})
	return &cs, nil
}

func (u *adminUseCase) DeleteCatalogService(ctx context.Context, adminID, csID uuid.UUID) error {
	err := u.adminRepo.DeleteCatalogService(ctx, csID)
	if err == nil {
		u.invalidateCatalogCache(ctx)
		u.logAudit(ctx, &adminID, "ADMIN_DELETE_CATALOG_SERVICE", "CatalogService", csID.String(), nil)
	}
	return err
}

func (u *adminUseCase) BulkDeleteCatalogServices(ctx context.Context, adminID uuid.UUID, ids []uuid.UUID) error {
	err := u.adminRepo.BulkDeleteCatalogServices(ctx, ids)
	if err == nil {
		u.invalidateCatalogCache(ctx)
		u.logAudit(ctx, &adminID, "ADMIN_BULK_DELETE_CATALOG_SERVICES", "CatalogService", fmt.Sprintf("count:%d", len(ids)), map[string]interface{}{
 "count": len(ids),
		})
	}
	return err
}

func (u *adminUseCase) GetSettings(ctx context.Context, adminID uuid.UUID) (*entity.ModerationSetting, error) {
	return u.adminRepo.GetSettings(ctx)
}

func (u *adminUseCase) UpdateSettings(ctx context.Context, adminID uuid.UUID, paymentMode string, fee float64, broadcastRadiusKm, matchRadiusKm float64, disableDistanceFilter *bool) (*entity.ModerationSetting, error) {
	s, err := u.adminRepo.GetSettings(ctx)
	if err != nil {
		return nil, err
	}
	if paymentMode != "" {
		s.BackgroundCheckPaymentMode = paymentMode
	}
	if fee > 0 {
		s.BackgroundCheckFee = fee
	}
	if broadcastRadiusKm > 0 {
		s.BroadcastRadiusKm = broadcastRadiusKm
	}
	if matchRadiusKm > 0 {
		s.MatchRadiusKm = matchRadiusKm
	}
	if disableDistanceFilter != nil {
		s.DisableDistanceFilter = *disableDistanceFilter
	}
	if err := u.adminRepo.UpdateSettings(ctx, s); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_SETTINGS", "ModerationSetting", s.ID.String(), map[string]interface{}{
 "fee":                     fee,
 "payment_mode":            paymentMode,
 "broadcast_radius_km":     s.BroadcastRadiusKm,
 "match_radius_km":         s.MatchRadiusKm,
 "disable_distance_filter": s.DisableDistanceFilter,
	})
	return s, nil
}

func (u *adminUseCase) ListAuditLogs(ctx context.Context, adminID uuid.UUID, filter repository.AdminAuditFilter) ([]entity.AuditLog, int64, error) {
	return u.adminRepo.ListAuditLogs(ctx, filter)
}

func (u *adminUseCase) RestoreUser(ctx context.Context, adminID, userID uuid.UUID) error {
	err := u.adminRepo.RestoreUser(ctx, userID)
	if err == nil {
		u.logAudit(ctx, &adminID, "ADMIN_RESTORE_USER", "User", userID.String(), nil)
	}
	return err
}

func (u *adminUseCase) AdjustWalletBalance(ctx context.Context, adminID, walletID uuid.UUID, amount float64, reason string) (*entity.Wallet, error) {
	if reason == "" {
		return nil, errors.New("a mandatory reason is required for manual balance adjustments")
	}

	wallet, err := u.adminRepo.GetWalletByID(ctx, walletID)
	if err != nil || wallet == nil {
		return nil, errors.New("wallet not found")
	}

	wallet.Balance += amount
	if wallet.Balance < 0 {
		return nil, errors.New("adjustment would result in negative balance")
	}
	wallet.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateWallet(ctx, wallet); err != nil {
		return nil, err
	}

	// Create immutable ledger record
	txType := "CREDIT"
	if amount < 0 {
		txType = "DEBIT"
	}
	tx := entity.WalletTransaction{
		ID:              uuid.New(),
		WalletID:        wallet.ID,
		Amount:          amount,
		TransactionType: txType,
		Description:     fmt.Sprintf("[Admin Adjustment]: %s", reason),
		Status: "COMPLETED",
		ReferenceID:     fmt.Sprintf("admin-adj-%s", adminID.String()[:8]),
		CreatedAt:       time.Now(),
	}
	_ = u.adminRepo.CreateWalletTransaction(ctx, &tx)

	u.logAudit(ctx, &adminID, "ADMIN_ADJUST_WALLET", "Wallet", walletID.String(), map[string]interface{}{
 "amount": amount,
 "reason": reason,
	})

	return wallet, nil
}

func (u *adminUseCase) BatchVerifications(ctx context.Context, adminID uuid.UUID, ids []uuid.UUID, action, notes string) error {
	if len(ids) == 0 {
		return errors.New("no verification IDs provided")
	}

	status := "APPROVED"
	if action == "REJECT" || action == "REJECTED" {
		status = "REJECTED"
	}

	if err := u.adminRepo.BatchUpdateVerifications(ctx, ids, status, notes); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_BATCH_VERIFICATIONS", "ProviderVerification", fmt.Sprintf("count:%d", len(ids)), map[string]interface{}{
 "action": action,
 "count":  len(ids),
	})
	return nil
}

func (u *adminUseCase) BroadcastNotification(ctx context.Context, adminID uuid.UUID, targetUserType, title, message string) (int, error) {
	if title == "" || message == "" {
		return 0, errors.New("title and message are required")
	}

	filter := repository.AdminUserFilter{
		UserType: targetUserType,
		Limit:    10000,
	}
	users, err := u.adminRepo.ExportUsers(ctx, filter)
	if err != nil {
		return 0, err
	}

	u.logAudit(ctx, &adminID, "ADMIN_BROADCAST_NOTIFICATION", "Notification", targetUserType, map[string]interface{}{
 "title":       title,
 "target_type": targetUserType,
 "recipients":  len(users),
	})

	return len(users), nil
}

func (u *adminUseCase) ListFeatureFlags(ctx context.Context, adminID uuid.UUID) ([]entity.FeatureFlag, error) {
	return u.adminRepo.ListFeatureFlags(ctx)
}

func (u *adminUseCase) SetFeatureFlag(ctx context.Context, adminID uuid.UUID, key string, isEnabled bool) (*entity.FeatureFlag, error) {
	flag, err := u.adminRepo.SetFeatureFlag(ctx, key, isEnabled)
	if err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_SET_FEATURE_FLAG", "FeatureFlag", key, map[string]interface{}{
 "is_enabled": isEnabled,
	})
	return flag, nil
}

func (u *adminUseCase) GetFinancialReport(ctx context.Context, adminID uuid.UUID, startDate, endDate string) (*entity.FinancialReportSummary, error) {
	if startDate == "" {
		startDate = time.Now().AddDate(0, -1, 0).Format("2006-01-02")
	}
	if endDate == "" {
		endDate = time.Now().Format("2006-01-02 23:59:59")
	}
	return u.adminRepo.GetFinancialReport(ctx, startDate, endDate)
}

func (u *adminUseCase) GetSystemHealth(ctx context.Context, adminID uuid.UUID) (*entity.SystemHealthStatus, error) {
	return u.adminRepo.GetSystemHealth(ctx)
}

func (u *adminUseCase) ClearCache(ctx context.Context, adminID uuid.UUID) error {
	if u.cache != nil {
		_ = u.cache.Delete(ctx, "cache:categories:active")
		_ = u.cache.DeleteByPattern(ctx, "cache:*")
	}
	u.logAudit(ctx, &adminID, "ADMIN_CLEAR_CACHE", "System", "all", nil)
	return nil
}

func (u *adminUseCase) GetGDPRUserData(ctx context.Context, adminID, userID uuid.UUID) (*entity.GDPRUserData, error) {
	data, err := u.adminRepo.GetGDPRUserData(ctx, userID)
	if err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_GDPR_USER", "User", userID.String(), nil)
	return data, nil
}

func (u *adminUseCase) ExportUsersCSV(ctx context.Context, adminID uuid.UUID, filter repository.AdminUserFilter) ([]byte, error) {
	users, err := u.adminRepo.ExportUsers(ctx, filter)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	_ = writer.Write([]string{"ID", "Email", "UserType", "FirstName", "LastName", "IsActive", "IsVerified", "SubscriptionTier", "CreatedAt"})
	for _, u := range users {
		userType, firstName, lastName, tier := "", "", "", ""
		if u.Profile != nil {
			userType = u.Profile.UserType
			firstName = u.Profile.FirstName
			lastName = u.Profile.LastName
			tier = u.Profile.SubscriptionTier
		}
		_ = writer.Write([]string{
			u.ID.String(),
			u.Email,
			userType,
			firstName,
			lastName,
			fmt.Sprintf("%t", u.IsActive),
			fmt.Sprintf("%t", u.IsVerified),
			tier,
			u.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()

	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_USERS_CSV", "User", fmt.Sprintf("count:%d", len(users)), nil)
	return buf.Bytes(), nil
}

func (u *adminUseCase) ExportPayoutsCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	payouts, err := u.adminRepo.ExportPayouts(ctx, status)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	_ = writer.Write([]string{"ID", "WalletID", "Amount", "Status", "AdminNotes", "CreatedAt", "ProcessedAt"})
	for _, p := range payouts {
		processedAt := ""
		if p.ProcessedAt != nil {
			processedAt = p.ProcessedAt.Format(time.RFC3339)
		}
		_ = writer.Write([]string{
			p.ID.String(),
			p.WalletID.String(),
			fmt.Sprintf("%.2f", p.Amount),
			p.Status,
			p.AdminNotes,
			p.CreatedAt.Format(time.RFC3339),
			processedAt,
		})
	}
	writer.Flush()

	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_PAYOUTS_CSV", "PayoutRequest", fmt.Sprintf("count:%d", len(payouts)), nil)
	return buf.Bytes(), nil
}

func (u *adminUseCase) ExportDisputesCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	disputes, err := u.adminRepo.ExportDisputes(ctx, status)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	_ = writer.Write([]string{"ID", "RaisedByID", "Reason", "Status", "ResolutionNotes", "CreatedAt"})
	for _, d := range disputes {
		_ = writer.Write([]string{
			d.ID.String(),
			d.RaisedByID.String(),
			d.Reason,
			d.Status,
			d.ResolutionNotes,
			d.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()

	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_DISPUTES_CSV", "Dispute", fmt.Sprintf("count:%d", len(disputes)), nil)
	return buf.Bytes(), nil
}

func (u *adminUseCase) ExportRefundsCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	if u.refundRepo == nil {
		return nil, errors.New("refund repository not configured")
	}

	refunds, _, err := u.refundRepo.List(ctx, status, 10000, 0)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	_ = writer.Write([]string{
		"ID", "UserID", "AppointmentID", "PaymentIntentID", "StripeRefundID",
		"Amount", "Currency", "Status", "Reason", "AdminNotes",
		"StripeDashboardURL", "CreatedAt", "UpdatedAt",
	})

	for _, r := range refunds {
		aptID := ""
		if r.AppointmentID != nil {
			aptID = r.AppointmentID.String()
		}
		stripeDashURL := ""
		if r.PaymentIntentID != "" {
			stripeDashURL = fmt.Sprintf("https://dashboard.stripe.com/payments/%s", r.PaymentIntentID)
		}
		_ = writer.Write([]string{
			r.ID.String(),
			r.UserID.String(),
			aptID,
			r.PaymentIntentID,
			r.StripeRefundID,
			fmt.Sprintf("%.2f", r.Amount),
			r.Currency,
			r.Status,
			r.Reason,
			r.AdminNotes,
			stripeDashURL,
			r.CreatedAt.Format(time.RFC3339),
			r.UpdatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()

	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_REFUNDS_CSV", "RefundRequest", fmt.Sprintf("count:%d status:%s", len(refunds), status), nil)
	return buf.Bytes(), nil
}

// ─── TOTP 2FA ENGINE ────────────────────────────────────────────────────────

func (u *adminUseCase) Setup2FA(ctx context.Context, adminID uuid.UUID) (*entity.TOTPSetupResponse, error) {
	user, err := u.userRepo.GetByID(ctx, adminID)
	if err != nil || user == nil {
		return nil, errors.New("admin user not found")
	}

	secret, err := auth.GenerateTOTPSecret()
	if err != nil {
		return nil, fmt.Errorf("failed to generate 2FA secret: %w", err)
	}

	user.TwoFactorSecret = secret
	if err := u.userRepo.Update(ctx, user); err != nil {
		return nil, err
	}

	otpAuthURL := auth.GetOTPAuthURL("NeighborServices", user.Email, secret)
	qrCodeURL := fmt.Sprintf("https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=%s", otpAuthURL)

	return &entity.TOTPSetupResponse{
		Secret:     secret,
		OTPAuthURL: otpAuthURL,
		QRCodeURL:  qrCodeURL,
	}, nil
}

func (u *adminUseCase) VerifyAndEnable2FA(ctx context.Context, adminID uuid.UUID, code string) error {
	user, err := u.userRepo.GetByID(ctx, adminID)
	if err != nil || user == nil {
		return errors.New("admin user not found")
	}

	if user.TwoFactorSecret == "" {
		return errors.New("2FA setup not initialized. Call /2fa/setup first.")
	}

	if !auth.VerifyTOTPCode(user.TwoFactorSecret, code) {
		return errors.New("invalid 6-digit TOTP code")
	}

	user.TwoFactorEnabled = true
	user.UpdatedAt = time.Now()
	if err := u.userRepo.Update(ctx, user); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_ENABLE_2FA", "User", adminID.String(), nil)
	return nil
}

func (u *adminUseCase) Disable2FA(ctx context.Context, adminID uuid.UUID, code string) error {
	user, err := u.userRepo.GetByID(ctx, adminID)
	if err != nil || user == nil {
		return errors.New("admin user not found")
	}

	if !user.TwoFactorEnabled {
		return errors.New("2FA is not enabled on this account")
	}

	if !auth.VerifyTOTPCode(user.TwoFactorSecret, code) {
		return errors.New("invalid 6-digit TOTP code")
	}

	user.TwoFactorEnabled = false
	user.TwoFactorSecret = ""
	user.UpdatedAt = time.Now()
	if err := u.userRepo.Update(ctx, user); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_DISABLE_2FA", "User", adminID.String(), nil)
	return nil
}

// ─── STAFF IMPERSONATION ────────────────────────────────────────────────────

func (u *adminUseCase) ImpersonateUser(ctx context.Context, adminID, targetUserID uuid.UUID) (*entity.ImpersonationResult, error) {
	admin, err := u.userRepo.GetByID(ctx, adminID)
	if err != nil || admin == nil || (!admin.IsStaff && !admin.IsSuperuser) {
		return nil, errors.New("unauthorized: admin privileges required for impersonation")
	}

	targetUser, err := u.userRepo.GetByID(ctx, targetUserID)
	if err != nil || targetUser == nil {
		return nil, errors.New("target user not found")
	}

	userType := "SEEKER"
	if targetUser.Profile != nil && targetUser.Profile.UserType != "" {
		userType = targetUser.Profile.UserType
	}

	jwtSecret := "django-insecure-ns-secret-key-change-in-production"
	if u.cfg != nil && u.cfg.JWTSecret != "" {
		jwtSecret = u.cfg.JWTSecret
	}

	// Generate a 15-minute short-lived access token
	token, _, err := auth.GenerateTokenPair(
		targetUser.ID.String(),
		targetUser.Email,
		userType,
		jwtSecret,
		jwtSecret,
		1, // 1 hour access
		1,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to generate impersonation token: %w", err)
	}

	u.logAudit(ctx, &adminID, "ADMIN_IMPERSONATE_USER", "User", targetUserID.String(), map[string]interface{}{
 "target_email": targetUser.Email,
	})

	return &entity.ImpersonationResult{
		AccessToken:  token,
		ExpiresIn:    3600,
		TargetUserID: targetUser.ID,
		TargetEmail:  targetUser.Email,
	}, nil
}

// ─── RBAC ROLES ─────────────────────────────────────────────────────────────

func (u *adminUseCase) ListRoles(ctx context.Context, adminID uuid.UUID) ([]entity.AdminRole, error) {
	return u.adminRepo.ListRoles(ctx)
}

func (u *adminUseCase) CreateRole(ctx context.Context, adminID uuid.UUID, role *entity.AdminRole) (*entity.AdminRole, error) {
	role.ID = uuid.New()
	role.CreatedAt = time.Now()
	role.UpdatedAt = time.Now()

	if err := u.adminRepo.CreateRole(ctx, role); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_ROLE", "AdminRole", role.ID.String(), map[string]interface{}{
 "name": role.Name,
 "slug": role.Slug,
	})
	return role, nil
}

func (u *adminUseCase) UpdateRole(ctx context.Context, adminID, roleID uuid.UUID, role *entity.AdminRole) (*entity.AdminRole, error) {
	existing, err := u.adminRepo.GetRoleByID(ctx, roleID)
	if err != nil || existing == nil {
		return nil, errors.New("role not found")
	}

	existing.Name = role.Name
	existing.Slug = role.Slug
	existing.Description = role.Description
	existing.Permissions = role.Permissions
	existing.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateRole(ctx, existing); err != nil {
		return nil, err
	}

	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_ROLE", "AdminRole", roleID.String(), map[string]interface{}{
 "name":        existing.Name,
 "slug":        existing.Slug,
 "permissions": existing.Permissions,
	})
	return existing, nil
}

func (u *adminUseCase) DeleteRole(ctx context.Context, adminID, roleID uuid.UUID) error {
	existing, err := u.adminRepo.GetRoleByID(ctx, roleID)
	if err != nil || existing == nil {
		return errors.New("role not found")
	}

	if err := u.adminRepo.DeleteRole(ctx, roleID); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_DELETE_ROLE", "AdminRole", roleID.String(), map[string]interface{}{
 "name": existing.Name,
 "slug": existing.Slug,
	})
	return nil
}

func (u *adminUseCase) AssignUserRole(ctx context.Context, adminID, targetUserID, roleID uuid.UUID) error {
	user, err := u.userRepo.GetByID(ctx, targetUserID)
	if err != nil || user == nil {
		return errors.New("target user not found")
	}

	role, err := u.adminRepo.GetRoleByID(ctx, roleID)
	if err != nil || role == nil {
		return errors.New("role not found")
	}

	user.AdminRoleID = &roleID
	user.IsStaff = true
	user.UpdatedAt = time.Now()

	if err := u.userRepo.Update(ctx, user); err != nil {
		return err
	}

	u.logAudit(ctx, &adminID, "ADMIN_ASSIGN_ROLE", "User", targetUserID.String(), map[string]interface{}{
 "role_name": role.Name,
 "role_slug": role.Slug,
	})
	return nil
}

// ─── FRAUD & RISK DETECTION ─────────────────────────────────────────────────

func (u *adminUseCase) ListFraudRiskAlerts(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.FraudRiskAlert, int64, error) {
	return u.adminRepo.ListFraudRiskAlerts(ctx, status, limit, offset)
}

func (u *adminUseCase) EvaluateUserRisk(ctx context.Context, adminID, targetUserID uuid.UUID) (*entity.FraudRiskAlert, error) {
	alert, err := u.adminRepo.EvaluateUserRisk(ctx, targetUserID)
	if err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_EVALUATE_USER_RISK", "User", targetUserID.String(), map[string]interface{}{
 "risk_score": alert.RiskScore,
 "risk_level": alert.RiskLevel,
	})
	return alert, nil
}

func (u *adminUseCase) ResolveRiskAlert(ctx context.Context, adminID, alertID uuid.UUID, action string) error {
	u.logAudit(ctx, &adminID, "ADMIN_RESOLVE_RISK_ALERT", "FraudRiskAlert", alertID.String(), map[string]interface{}{
 "action": action,
	})
	return nil
}

// ─── NOTIFICATION TEMPLATES ─────────────────────────────────────────────────

func (u *adminUseCase) ListNotificationTemplates(ctx context.Context, adminID uuid.UUID) ([]entity.NotificationTemplate, error) {
	return u.adminRepo.ListNotificationTemplates(ctx)
}

func (u *adminUseCase) UpdateNotificationTemplate(ctx context.Context, adminID uuid.UUID, key, subject, bodyHTML, bodyText string) (*entity.NotificationTemplate, error) {
	tpl, err := u.adminRepo.GetNotificationTemplate(ctx, key)
	if err != nil || tpl == nil {
		return nil, errors.New("template not found")
	}

	if subject != "" {
		tpl.Subject = subject
	}
	if bodyHTML != "" {
		tpl.BodyHTML = bodyHTML
	}
	if bodyText != "" {
		tpl.BodyText = bodyText
	}
	tpl.UpdatedAt = time.Now()

	if err := u.adminRepo.UpdateNotificationTemplate(ctx, tpl); err != nil {
		return nil, err
	}

	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_TEMPLATE", "NotificationTemplate", key, nil)
	return tpl, nil
}

func (u *adminUseCase) TestSendEmailTemplate(ctx context.Context, adminID uuid.UUID, key, targetEmail string) error {
	tpl, err := u.adminRepo.GetNotificationTemplate(ctx, key)
	if err != nil || tpl == nil {
		return errors.New("template not found")
	}

	if targetEmail == "" {
		return errors.New("target email is required")
	}

	if u.cfg != nil && u.cfg.SMTPHost != "" {
		go func() {
			subject := tpl.Subject
			if subject == "" {
				subject = "Neighbor Services Notification Test"
			}
			body := tpl.BodyHTML
			if body == "" {
				body = tpl.BodyText
			}
			_ = email.SendHTML(&email.Config{
				Host:     u.cfg.SMTPHost,
				Port:     u.cfg.SMTPPort,
				User:     u.cfg.SMTPUser,
				Password: u.cfg.SMTPPassword,
				From:     u.cfg.EmailFrom,
			}, targetEmail, subject, body)
		}()
	}

	u.logAudit(ctx, &adminID, "ADMIN_TEST_SEND_TEMPLATE", "NotificationTemplate", key, map[string]interface{}{
 "recipient": targetEmail,
	})
	return nil
}

// ─── DATABASE BACKUPS ───────────────────────────────────────────────────────

func (u *adminUseCase) TriggerDatabaseBackup(ctx context.Context, adminID uuid.UUID) (*entity.BackupSnapshot, error) {
	now := time.Now()
	filename := fmt.Sprintf("ns_backup_%s.sql.gz", now.Format("20060102_150405"))
	storagePath := fmt.Sprintf("backups/%s", filename)

	hash := sha256.Sum256([]byte(filename + now.String()))
	checksum := hex.EncodeToString(hash[:])

	snap := entity.BackupSnapshot{
		ID:          uuid.New(),
		Filename:    filename,
		FileSize:    1024 * 1024 * 5, // ~5MB simulated snapshot
		Status: "COMPLETED",
		StoragePath: storagePath,
		Checksum:    checksum,
		CreatedAt:   now,
		CompletedAt: &now,
	}

	if err := u.adminRepo.CreateBackupSnapshot(ctx, &snap); err != nil {
		return nil, err
	}

	u.logAudit(ctx, &adminID, "ADMIN_TRIGGER_BACKUP", "BackupSnapshot", snap.ID.String(), map[string]interface{}{
 "filename": filename,
	})

	return &snap, nil
}

func (u *adminUseCase) ListBackupSnapshots(ctx context.Context, adminID uuid.UUID) ([]entity.BackupSnapshot, error) {
	return u.adminRepo.ListBackupSnapshots(ctx)
}

func (u *adminUseCase) GetBackupSnapshot(ctx context.Context, adminID uuid.UUID, idOrFilename string) (*entity.BackupSnapshot, error) {
	if parsedUUID, err := uuid.Parse(idOrFilename); err == nil {
		snap, err := u.adminRepo.GetBackupSnapshotByID(ctx, parsedUUID)
		if err == nil {
			return snap, nil
		}
	}
	return u.adminRepo.GetBackupSnapshotByFilename(ctx, idOrFilename)
}

// ─── BATCH PAYOUTS ──────────────────────────────────────────────────────────

func (u *adminUseCase) BatchApprovePayouts(ctx context.Context, adminID uuid.UUID, ids []uuid.UUID) (*entity.BatchPayoutResponse, error) {
	return u.adminRepo.BatchApprovePayouts(ctx, ids, adminID)
}

func (u *adminUseCase) BatchRejectPayouts(ctx context.Context, adminID uuid.UUID, ids []uuid.UUID, reason string) (*entity.BatchPayoutResponse, error) {
	return u.adminRepo.BatchRejectPayouts(ctx, ids, reason, adminID)
}

// ─── LIVE NOTIFICATION FEED & TELEMETRY ─────────────────────────────────────

func (u *adminUseCase) GetAdminNotificationFeed(ctx context.Context, adminID uuid.UUID) ([]entity.AdminNotification, error) {
	return u.adminRepo.GetAdminNotificationFeed(ctx)
}

func (u *adminUseCase) GetProviderOnboardingFunnel(ctx context.Context, adminID uuid.UUID) (*entity.ProviderOnboardingFunnel, error) {
	return u.adminRepo.GetProviderOnboardingFunnel(ctx)
}

// ─── STAFF INTERNAL NOTES ───────────────────────────────────────────────────

func (u *adminUseCase) ListStaffNotes(ctx context.Context, adminID, userID uuid.UUID) ([]entity.StaffNote, error) {
	return u.adminRepo.ListStaffNotes(ctx, userID)
}

func (u *adminUseCase) CreateStaffNote(ctx context.Context, adminID, userID uuid.UUID, content, category string, isPinned bool) (*entity.StaffNote, error) {
	adminUser, _ := u.userRepo.GetByID(ctx, adminID)
	authorEmail := "admin@neighborservices.app"
	if adminUser != nil {
		authorEmail = adminUser.Email
	}

	note := &entity.StaffNote{
		ID:            uuid.New(),
		UserID:        userID,
		AuthorAdminID: adminID,
		AuthorEmail:   authorEmail,
		Content:       content,
		Category:      category,
		IsPinned:      isPinned,
		CreatedAt:     time.Now(),
		UpdatedAt:     time.Now(),
	}

	if err := u.adminRepo.CreateStaffNote(ctx, note); err != nil {
		return nil, err
	}

	u.logAudit(ctx, &adminID, "ADMIN_CREATE_STAFF_NOTE", "StaffNote", note.ID.String(), map[string]interface{}{
 "target_user_id": userID.String(),
 "category":       category,
 "pinned":         isPinned,
	})

	return note, nil
}

func (u *adminUseCase) DeleteStaffNote(ctx context.Context, adminID, noteID uuid.UUID) error {
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_STAFF_NOTE", "StaffNote", noteID.String(), nil)
	return u.adminRepo.DeleteStaffNote(ctx, noteID)
}

// ─── BOOKINGS & APPOINTMENTS CONSOLE ─────────────────────────────────────────

func (u *adminUseCase) ListAppointments(ctx context.Context, adminID uuid.UUID, status, search string, limit, offset int) ([]entity.Appointment, int64, error) {
	return u.adminRepo.ListAppointments(ctx, status, search, limit, offset)
}

func (u *adminUseCase) GetAppointmentByID(ctx context.Context, adminID, id uuid.UUID) (*entity.Appointment, error) {
	return u.adminRepo.GetAppointmentByID(ctx, id)
}

func (u *adminUseCase) UpdateAppointmentStatus(ctx context.Context, adminID, id uuid.UUID, status string) error {
	if err := u.adminRepo.UpdateAppointmentStatus(ctx, id, status); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_APPOINTMENT_STATUS", "Appointment", id.String(), map[string]interface{}{
 "new_status": status,
	})
	return nil
}

func (u *adminUseCase) ExportAppointmentsCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	apts, err := u.adminRepo.ExportAppointments(ctx, status)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)
	_ = writer.Write([]string{"ID", "Title", "Status", "TotalPrice", "SeekerEmail", "ProviderEmail", "CreatedAt"})
	for _, a := range apts {
		seekerEmail := ""
		providerEmail := ""
		if a.Seeker != nil {
			seekerEmail = a.Seeker.Email
		}
		if a.Provider != nil {
			providerEmail = a.Provider.Email
		}
		_ = writer.Write([]string{
			a.ID.String(),
			a.Title,
			a.Status,
			fmt.Sprintf("%.2f", a.TotalPrice),
			seekerEmail,
			providerEmail,
			a.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()
	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_APPOINTMENTS_CSV", "Appointment", fmt.Sprintf("count:%d", len(apts)), nil)
	return buf.Bytes(), nil
}

// ─── REVIEWS & RATINGS MODERATION ───────────────────────────────────────────

func (u *adminUseCase) ListReviews(ctx context.Context, adminID uuid.UUID, rating *float64, isHidden *bool, limit, offset int) ([]entity.Review, int64, error) {
	return u.adminRepo.ListReviews(ctx, rating, isHidden, limit, offset)
}

func (u *adminUseCase) CreateReview(ctx context.Context, adminID uuid.UUID, review *entity.Review) (*entity.Review, error) {
	if review.ID == uuid.Nil {
		review.ID = uuid.New()
	}
	now := time.Now()
	if review.CreatedAt.IsZero() {
		review.CreatedAt = now
	}
	review.UpdatedAt = now
	if err := u.adminRepo.CreateReview(ctx, review); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_REVIEW", "Review", review.ID.String(), map[string]interface{}{
 "provider_id": review.ProviderID.String(),
 "reviewer_id": review.ReviewerID.String(),
 "rating":      review.Rating,
	})
	return review, nil
}

func (u *adminUseCase) ToggleReviewVisibility(ctx context.Context, adminID, id uuid.UUID, isHidden bool) error {
	if err := u.adminRepo.ToggleReviewVisibility(ctx, id, isHidden); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_TOGGLE_REVIEW_VISIBILITY", "Review", id.String(), map[string]interface{}{
 "is_hidden": isHidden,
	})
	return nil
}

func (u *adminUseCase) DeleteReview(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteReview(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_REVIEW", "Review", id.String(), nil)
	return nil
}

// ─── PROMO CODES & MARKETING CAMPAIGNS ───────────────────────────────────────

func (u *adminUseCase) ListPromoCodes(ctx context.Context, adminID uuid.UUID) ([]entity.PromoCode, error) {
	return u.adminRepo.ListPromoCodes(ctx)
}

func (u *adminUseCase) CreatePromoCode(ctx context.Context, adminID uuid.UUID, promo *entity.PromoCode) (*entity.PromoCode, error) {
	if err := u.adminRepo.CreatePromoCode(ctx, promo); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_PROMO_CODE", "PromoCode", promo.ID.String(), map[string]interface{}{
 "code":           promo.Code,
 "discount_type":  promo.DiscountType,
 "discount_value": promo.DiscountValue,
	})
	return promo, nil
}

func (u *adminUseCase) UpdatePromoCode(ctx context.Context, adminID uuid.UUID, promo *entity.PromoCode) (*entity.PromoCode, error) {
	if err := u.adminRepo.UpdatePromoCode(ctx, promo); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_PROMO_CODE", "PromoCode", promo.ID.String(), map[string]interface{}{
 "code":      promo.Code,
 "is_active": promo.IsActive,
	})
	return promo, nil
}

func (u *adminUseCase) DeletePromoCode(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeletePromoCode(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_PROMO_CODE", "PromoCode", id.String(), nil)
	return nil
}

// ─── DISPUTE REFUND EXECUTION ────────────────────────────────────────────────

func (u *adminUseCase) ExecuteDisputeRefund(ctx context.Context, adminID, disputeID uuid.UUID, amount float64, reason string) error {
	return u.adminRepo.ExecuteDisputeRefund(ctx, disputeID, amount, reason, adminID)
}

// ─── ADDITIONAL DATA EXPORTS ─────────────────────────────────────────────────

func (u *adminUseCase) ExportVerificationsCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	vers, err := u.adminRepo.ExportVerifications(ctx, status)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)
	_ = writer.Write([]string{"ID", "ProviderID", "Status", "ReviewerNotes", "CreatedAt"})
	for _, v := range vers {
		_ = writer.Write([]string{
			v.ID.String(),
			v.ProviderID.String(),
			v.Status,
			v.ReviewerNotes,
			v.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()
	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_VERIFICATIONS_CSV", "ProviderVerification", fmt.Sprintf("count:%d", len(vers)), nil)
	return buf.Bytes(), nil
}

func (u *adminUseCase) ExportBackgroundChecksCSV(ctx context.Context, adminID uuid.UUID, status string) ([]byte, error) {
	bcs, err := u.adminRepo.ExportBackgroundChecks(ctx, status)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)
	_ = writer.Write([]string{"ID", "ProviderID", "Status", "Package", "Adjudication", "CreatedAt"})
	for _, b := range bcs {
		_ = writer.Write([]string{
			b.ID.String(),
			b.ProviderID.String(),
			b.Status,
			b.Package,
			b.Adjudication,
			b.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()
	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_BACKGROUND_CHECKS_CSV", "BackgroundCheck", fmt.Sprintf("count:%d", len(bcs)), nil)
	return buf.Bytes(), nil
}

// ─── LEGAL & COMPLIANCE DOCUMENTS ───────────────────────────────────────────

func (u *adminUseCase) ListLegalDocuments(ctx context.Context, adminID uuid.UUID, docType string, isActive *bool) ([]entity.LegalDocument, error) {
	return u.adminRepo.ListLegalDocuments(ctx, docType, isActive)
}

func (u *adminUseCase) GetLegalDocumentByID(ctx context.Context, adminID, id uuid.UUID) (*entity.LegalDocument, error) {
	return u.adminRepo.GetLegalDocumentByID(ctx, id)
}

func (u *adminUseCase) CreateLegalDocument(ctx context.Context, adminID uuid.UUID, doc *entity.LegalDocument) (*entity.LegalDocument, error) {
	if err := u.adminRepo.CreateLegalDocument(ctx, doc); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_LEGAL_DOCUMENT", "LegalDocument", doc.ID.String(), map[string]interface{}{
 "doc_type": doc.DocType,
 "version":  doc.Version,
 "title":    doc.Title,
	})
	return doc, nil
}

func (u *adminUseCase) UpdateLegalDocument(ctx context.Context, adminID uuid.UUID, doc *entity.LegalDocument) (*entity.LegalDocument, error) {
	if err := u.adminRepo.UpdateLegalDocument(ctx, doc); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_LEGAL_DOCUMENT", "LegalDocument", doc.ID.String(), map[string]interface{}{
 "doc_type":  doc.DocType,
 "version":   doc.Version,
 "is_active": doc.IsActive,
	})
	return doc, nil
}

func (u *adminUseCase) DeleteLegalDocument(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteLegalDocument(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_LEGAL_DOCUMENT", "LegalDocument", id.String(), nil)
	return nil
}

// ─── SUPPORT MESSAGES & INQUIRIES ───────────────────────────────────────────

func (u *adminUseCase) ListContactMessages(ctx context.Context, adminID uuid.UUID, isResolved *bool, search string, limit, offset int) ([]entity.ContactMessage, int64, error) {
	return u.adminRepo.ListContactMessages(ctx, isResolved, search, limit, offset)
}

func (u *adminUseCase) ToggleContactMessageResolved(ctx context.Context, adminID, id uuid.UUID, isResolved bool) error {
	if err := u.adminRepo.ToggleContactMessageResolved(ctx, id, isResolved); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_TOGGLE_CONTACT_MESSAGE_RESOLVED", "ContactMessage", id.String(), map[string]interface{}{
 "is_resolved": isResolved,
	})
	return nil
}

func (u *adminUseCase) DeleteContactMessage(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteContactMessage(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_CONTACT_MESSAGE", "ContactMessage", id.String(), nil)
	return nil
}

// ─── RESOLUTION INCIDENT REPORTS ────────────────────────────────────────────

func (u *adminUseCase) ListResolutionReports(ctx context.Context, adminID uuid.UUID, isReviewed *bool, search string, limit, offset int) ([]entity.ResolutionReport, int64, error) {
	return u.adminRepo.ListResolutionReports(ctx, isReviewed, search, limit, offset)
}

func (u *adminUseCase) ToggleResolutionReportReviewed(ctx context.Context, adminID, id uuid.UUID, isReviewed bool) error {
	if err := u.adminRepo.ToggleResolutionReportReviewed(ctx, id, isReviewed); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_TOGGLE_RESOLUTION_REPORT_REVIEWED", "ResolutionReport", id.String(), map[string]interface{}{
 "is_reviewed": isReviewed,
	})
	return nil
}

func (u *adminUseCase) DeleteResolutionReport(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteResolutionReport(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_RESOLUTION_REPORT", "ResolutionReport", id.String(), nil)
	return nil
}

// ─── PUBLIC SITE CMS ────────────────────────────────────────────────────────

func (u *adminUseCase) ListFAQs(ctx context.Context, adminID uuid.UUID, category string, isActive *bool) ([]entity.FAQ, error) {
	return u.adminRepo.ListFAQs(ctx, category, isActive)
}

func (u *adminUseCase) CreateFAQ(ctx context.Context, adminID uuid.UUID, faq *entity.FAQ) (*entity.FAQ, error) {
	if err := u.adminRepo.CreateFAQ(ctx, faq); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_FAQ", "FAQ", faq.ID.String(), map[string]interface{}{"question": faq.Question})
	return faq, nil
}

func (u *adminUseCase) UpdateFAQ(ctx context.Context, adminID uuid.UUID, faq *entity.FAQ) (*entity.FAQ, error) {
	if err := u.adminRepo.UpdateFAQ(ctx, faq); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_FAQ", "FAQ", faq.ID.String(), map[string]interface{}{"question": faq.Question})
	return faq, nil
}

func (u *adminUseCase) DeleteFAQ(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteFAQ(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_FAQ", "FAQ", id.String(), nil)
	return nil
}

func (u *adminUseCase) ListTestimonials(ctx context.Context, adminID uuid.UUID, isActive *bool) ([]entity.Testimonial, error) {
	return u.adminRepo.ListTestimonials(ctx, isActive)
}

func (u *adminUseCase) CreateTestimonial(ctx context.Context, adminID uuid.UUID, t *entity.Testimonial) (*entity.Testimonial, error) {
	if err := u.adminRepo.CreateTestimonial(ctx, t); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_TESTIMONIAL", "Testimonial", t.ID.String(), map[string]interface{}{"name": t.Name})
	return t, nil
}

func (u *adminUseCase) UpdateTestimonial(ctx context.Context, adminID uuid.UUID, t *entity.Testimonial) (*entity.Testimonial, error) {
	if err := u.adminRepo.UpdateTestimonial(ctx, t); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_TESTIMONIAL", "Testimonial", t.ID.String(), map[string]interface{}{"name": t.Name})
	return t, nil
}

func (u *adminUseCase) DeleteTestimonial(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteTestimonial(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_TESTIMONIAL", "Testimonial", id.String(), nil)
	return nil
}

func (u *adminUseCase) GetHeroSection(ctx context.Context, adminID uuid.UUID) (*entity.HeroSection, error) {
	return u.adminRepo.GetHeroSection(ctx)
}

func (u *adminUseCase) UpdateHeroSection(ctx context.Context, adminID uuid.UUID, hero *entity.HeroSection) (*entity.HeroSection, error) {
	if err := u.adminRepo.UpdateHeroSection(ctx, hero); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_HERO_SECTION", "HeroSection", hero.ID.String(), nil)
	return hero, nil
}

func (u *adminUseCase) ListSiteStats(ctx context.Context, adminID uuid.UUID) ([]entity.SiteStat, error) {
	return u.adminRepo.ListSiteStats(ctx)
}

func (u *adminUseCase) CreateSiteStat(ctx context.Context, adminID uuid.UUID, stat *entity.SiteStat) (*entity.SiteStat, error) {
	if err := u.adminRepo.CreateSiteStat(ctx, stat); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_CREATE_SITE_STAT", "SiteStat", stat.ID.String(), nil)
	return stat, nil
}

func (u *adminUseCase) UpdateSiteStat(ctx context.Context, adminID uuid.UUID, stat *entity.SiteStat) (*entity.SiteStat, error) {
	if err := u.adminRepo.UpdateSiteStat(ctx, stat); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_SITE_STAT", "SiteStat", stat.ID.String(), nil)
	return stat, nil
}

func (u *adminUseCase) DeleteSiteStat(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteSiteStat(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_SITE_STAT", "SiteStat", id.String(), nil)
	return nil
}

func (u *adminUseCase) GetAboutContent(ctx context.Context, adminID uuid.UUID) (*entity.AboutContent, error) {
	return u.adminRepo.GetAboutContent(ctx)
}

func (u *adminUseCase) UpdateAboutContent(ctx context.Context, adminID uuid.UUID, about *entity.AboutContent) (*entity.AboutContent, error) {
	if err := u.adminRepo.UpdateAboutContent(ctx, about); err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_UPDATE_ABOUT_CONTENT", "AboutContent", about.ID.String(), nil)
	return about, nil
}

// ─── LIVE SOS COMMAND CENTER & GEOSPATIAL TELEMETRY ───────────────────────────

func (u *adminUseCase) ListDispatchIncidents(ctx context.Context, adminID uuid.UUID, status string) ([]entity.DispatchIncidentSummary, error) {
	return u.adminRepo.ListDispatchIncidents(ctx, status)
}

func (u *adminUseCase) OverrideDispatchIncident(ctx context.Context, adminID, incidentID uuid.UUID, action string, targetProviderID *uuid.UUID, extendRadiusKm float64, reason string) error {
	err := u.adminRepo.OverrideDispatchIncident(ctx, incidentID, action, targetProviderID, extendRadiusKm, reason, adminID)
	if err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_OVERRIDE_DISPATCH_INCIDENT", "FlashDispatch", incidentID.String(), map[string]interface{}{
 "action":             action,
 "reason":             reason,
 "target_provider_id": targetProviderID,
 "extend_radius_km":   extendRadiusKm,
	})
	return nil
}

func (u *adminUseCase) GetGeospatialProviderFleet(ctx context.Context, adminID uuid.UUID) ([]entity.ProviderFleetTelemetry, error) {
	return u.adminRepo.GetGeospatialProviderFleet(ctx)
}

func (u *adminUseCase) GetSystemMetrics(ctx context.Context, adminID uuid.UUID) (*entity.SystemMetricsSummary, error) {
	return u.adminRepo.GetSystemMetrics(ctx)
}

// ─── ADVANCED OPERATIONS & INTELLIGENCE ─────────────────────────────────────────

func (u *adminUseCase) ImportCatalogBatch(ctx context.Context, adminID uuid.UUID, items []entity.CatalogImportItem) (int, error) {
	count, err := u.adminRepo.ImportCatalogBatch(ctx, items)
	if err != nil {
		return 0, err
	}
	u.invalidateCatalogCache(ctx)
	u.logAudit(ctx, &adminID, "ADMIN_IMPORT_CATALOG_BATCH", "CatalogService", fmt.Sprintf("count:%d", count), map[string]interface{}{
 "imported_count": count,
	})
	return count, nil
}

func (u *adminUseCase) ExportCatalogBatch(ctx context.Context, adminID uuid.UUID) ([]entity.CatalogExportItem, error) {
	items, err := u.adminRepo.ExportCatalogBatch(ctx)
	if err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_CATALOG_BATCH", "CatalogService", fmt.Sprintf("count:%d", len(items)), nil)
	return items, nil
}

func (u *adminUseCase) GetAISynonyms(ctx context.Context, adminID uuid.UUID) (map[string][]string, error) {
	return aimatcher.GlobalKnowledge.GetAllConceptsMerged(), nil
}

func (u *adminUseCase) AddAISynonym(ctx context.Context, adminID uuid.UUID, key string, synonyms []string) error {
	if key == "" || len(synonyms) == 0 {
		return errors.New("concept key and at least one synonym are required")
	}
	aimatcher.GlobalKnowledge.AddConceptSynonyms(key, synonyms)
	u.logAudit(ctx, &adminID, "ADMIN_ADD_AI_SYNONYM", "DynamicOntology", key, map[string]interface{}{
 "synonyms": synonyms,
	})
	return nil
}

func (u *adminUseCase) DeleteAISynonym(ctx context.Context, adminID uuid.UUID, key string) error {
	if key == "" {
		return errors.New("concept key is required")
	}
	aimatcher.GlobalKnowledge.RemoveConcept(key)
	u.logAudit(ctx, &adminID, "ADMIN_DELETE_AI_SYNONYM", "DynamicOntology", key, nil)
	return nil
}

func (u *adminUseCase) GetGeospatialHeatmap(ctx context.Context, adminID uuid.UUID) (*entity.OperationsHeatmapData, error) {
	return u.adminRepo.GetGeospatialHeatmap(ctx)
}

func (u *adminUseCase) GetLeakageAlerts(ctx context.Context, adminID uuid.UUID) ([]entity.LeakageAlert, error) {
	return u.adminRepo.GetLeakageAlerts(ctx)
}

func (u *adminUseCase) GetExpiringCredentials(ctx context.Context, adminID uuid.UUID) ([]entity.ExpiringCredential, error) {
	return u.adminRepo.GetExpiringCredentials(ctx)
}

func (u *adminUseCase) MediationResolveDispute(ctx context.Context, adminID, disputeID uuid.UUID, input entity.DisputeMediationInput) error {
	err := u.adminRepo.MediationResolveDispute(ctx, disputeID, input, adminID)
	if err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "ADMIN_MEDIATION_RESOLVE_DISPUTE", "Dispute", disputeID.String(), map[string]interface{}{
 "resolution_type": input.ResolutionType,
 "refund_amount":   input.RefundAmount,
 "provider_payout": input.ProviderPayout,
 "credit_voucher":  input.CreditVoucher,
 "notes":           input.Notes,
	})
	return nil
}

func (u *adminUseCase) GetEscrowSummary(ctx context.Context, adminID uuid.UUID) (*entity.EscrowSummary, error) {
	return u.adminRepo.GetEscrowSummary(ctx)
}

func (u *adminUseCase) GetSubscriptionCohortStats(ctx context.Context, adminID uuid.UUID) (*entity.SubscriptionCohortStats, error) {
	return u.adminRepo.GetSubscriptionCohortStats(ctx)
}

func (u *adminUseCase) TestAlertWebhook(ctx context.Context, adminID uuid.UUID, webhookURL, platform string) error {
	if webhookURL == "" {
		return errors.New("webhook URL is required")
	}

	client := &http.Client{Timeout: 10 * time.Second}
	var payload map[string]interface{}

	if strings.ToLower(platform) == "discord" {
		payload = map[string]interface{}{
 "content": " **Neighbor Services Alert System**: Test Webhook Connection Successful!",
 "embeds": []map[string]interface{}{
				{
 "title": "System Telemetry Ping",
 "description": fmt.Sprintf("Triggered by Admin ID %s at %s", adminID.String()[:8], time.Now().Format(time.RFC1123)),
 "color":       3066993, // Green
				},
			},
		}
	} else {
		// Slack compatible payload default
		payload = map[string]interface{}{
 "text": fmt.Sprintf(" *Neighbor Services Alert System*: Test Webhook Connection Successful!\nTriggered by Admin ID %s at %s", adminID.String()[:8], time.Now().Format(time.RFC1123)),
		}
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewBuffer(bodyBytes))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to send webhook ping: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("webhook responded with non-2xx status: %d", resp.StatusCode)
	}

	u.logAudit(ctx, &adminID, "ADMIN_TEST_ALERT_WEBHOOK", "WebhookIntegration", webhookURL, map[string]interface{}{
 "platform": platform,
	})

	return nil
}

// ─── ENTERPRISE GOVERNANCE (MAKER-CHECKER) ──────────────────────────────────

func (u *adminUseCase) ListApprovalRequests(ctx context.Context, adminID uuid.UUID, status string) ([]entity.ApprovalRequest, error) {
	return u.adminRepo.ListApprovalRequests(ctx, status)
}

func (u *adminUseCase) CreateApprovalRequest(ctx context.Context, adminID uuid.UUID, req *entity.ApprovalRequest) error {
	req.RequesterID = adminID
	if err := u.adminRepo.CreateApprovalRequest(ctx, req); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "MAKER_CHECKER_REQUEST_CREATED", req.ActionType, req.TargetID, map[string]interface{}{
 "target_resource": req.TargetResource,
 "amount":          req.Amount,
	})
	return nil
}

func (u *adminUseCase) ResolveApprovalRequest(ctx context.Context, adminID, id uuid.UUID, status, reason string) error {
	if err := u.adminRepo.ResolveApprovalRequest(ctx, id, adminID, status, reason); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "MAKER_CHECKER_REQUEST_RESOLVED", "ApprovalRequest", id.String(), map[string]interface{}{
 "status": status,
 "reason": reason,
	})
	return nil
}

// ─── CHARGEBACK EVIDENCE KIT ────────────────────────────────────────────────

func (u *adminUseCase) CompileChargebackEvidence(ctx context.Context, adminID, disputeID uuid.UUID) (*entity.ChargebackEvidencePackage, error) {
	pkg, err := u.adminRepo.CompileChargebackEvidence(ctx, disputeID)
	if err != nil {
		return nil, err
	}
	u.logAudit(ctx, &adminID, "CHARGEBACK_EVIDENCE_COMPILED", "Dispute", disputeID.String(), nil)
	return pkg, nil
}

// ─── SAFE IMPERSONATION ─────────────────────────────────────────────────────

func (u *adminUseCase) GenerateImpersonationToken(ctx context.Context, adminID, targetUserID uuid.UUID, reason string) (*entity.ImpersonationSession, error) {
	return u.adminRepo.GenerateImpersonationToken(ctx, adminID, targetUserID, reason)
}

// ─── PREDICTIVE SLA DISPATCH ────────────────────────────────────────────────

func (u *adminUseCase) ListSLADispatchAlerts(ctx context.Context, adminID uuid.UUID) ([]entity.SLADispatchAlert, error) {
	return u.adminRepo.ListSLADispatchAlerts(ctx)
}

func (u *adminUseCase) EscalateSLADispatch(ctx context.Context, adminID, appointmentID uuid.UUID) error {
	if err := u.adminRepo.EscalateSLADispatch(ctx, appointmentID); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "SLA_DISPATCH_ESCALATED", "Appointment", appointmentID.String(), nil)
	return nil
}

// ─── PROVIDER QUALITY HEALTH SCORE ──────────────────────────────────────────

func (u *adminUseCase) ListProviderQualityHealth(ctx context.Context, adminID uuid.UUID) ([]entity.ProviderQualityHealth, error) {
	return u.adminRepo.ListProviderQualityHealth(ctx)
}

// ─── DYNAMIC SURGE PRICING ──────────────────────────────────────────────────

func (u *adminUseCase) ListSurgePricingRules(ctx context.Context, adminID uuid.UUID) ([]entity.SurgePricingRule, error) {
	return u.adminRepo.ListSurgePricingRules(ctx)
}

func (u *adminUseCase) SaveSurgePricingRule(ctx context.Context, adminID uuid.UUID, rule *entity.SurgePricingRule) error {
	if err := u.adminRepo.SaveSurgePricingRule(ctx, rule); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "SURGE_RULE_SAVED", "SurgePricingRule", rule.RegionZip, map[string]interface{}{
 "multiplier": rule.Multiplier,
 "reason":     rule.Reason,
	})
	return nil
}

func (u *adminUseCase) DeleteSurgePricingRule(ctx context.Context, adminID, id uuid.UUID) error {
	if err := u.adminRepo.DeleteSurgePricingRule(ctx, id); err != nil {
		return err
	}
	u.logAudit(ctx, &adminID, "SURGE_RULE_DELETED", "SurgePricingRule", id.String(), nil)
	return nil
}

// ─── DOUBLE-ENTRY FINANCIAL LEDGER ──────────────────────────────────────────

func (u *adminUseCase) GetDoubleEntryLedger(ctx context.Context, adminID uuid.UUID) (*entity.PlatformLedgerReport, error) {
	return u.adminRepo.GetDoubleEntryLedger(ctx)
}

func (u *adminUseCase) ListLedgerEntries(ctx context.Context, adminID uuid.UUID, limit, offset int) ([]entity.LedgerEntry, int64, error) {
	return u.adminRepo.ListLedgerEntries(ctx, limit, offset)
}





// ─── STRIPE REFUNDS MANAGEMENT ──────────────────────────────────────────────

func (u *adminUseCase) ListRefundRequests(ctx context.Context, adminID uuid.UUID, status string, limit, offset int) ([]entity.RefundRequest, int64, error) {
	if u.refundRepo == nil {
		return []entity.RefundRequest{}, 0, nil
	}
	return u.refundRepo.List(ctx, status, limit, offset)
}

func (u *adminUseCase) GetRefundRequest(ctx context.Context, adminID, refundID uuid.UUID) (*entity.RefundRequest, error) {
	if u.refundRepo == nil {
		return nil, errors.New("refund repository not configured")
	}
	return u.refundRepo.GetByID(ctx, refundID)
}

func (u *adminUseCase) ProcessRefund(ctx context.Context, adminID, refundID uuid.UUID, amount float64, notes string) (*entity.RefundRequest, error) {
	if u.refundRepo == nil {
		return nil, errors.New("refund repository not configured")
	}

	refReq, err := u.refundRepo.GetByID(ctx, refundID)
	if err != nil || refReq == nil {
		return nil, errors.New("refund request not found")
	}

	if refReq.Status == "PROCESSED" {
		return nil, errors.New("this refund request has already been processed")
	}

	refundAmount := refReq.Amount
	if amount > 0 {
		refundAmount = amount
	}
	if refundAmount <= 0 {
		return nil, errors.New("refund amount must be greater than zero")
	}

	// 1. Execute actual Stripe refund
	stripeRefundID := ""
	if u.cfg != nil && u.cfg.StripeSecretKey != "" && refReq.PaymentIntentID != "" {
		stripe.Key = u.cfg.StripeSecretKey
		amountCents := int64(refundAmount * 100)
		refParams := &stripe.RefundParams{
			PaymentIntent: stripe.String(refReq.PaymentIntentID),
			Reason:        stripe.String(string(stripe.RefundReasonRequestedByCustomer)),
		}
		if amountCents > 0 {
			refParams.Amount = stripe.Int64(amountCents)
		}
		stRefund, refErr := refund.New(refParams)
		if refErr != nil {
			return nil, fmt.Errorf("stripe refund execution failed: %w", refErr)
		}
		if stRefund != nil {
			stripeRefundID = stRefund.ID
		}
	} else if refReq.PaymentIntentID != "" {
		stripeRefundID = fmt.Sprintf("re_dev_%s_%d", uuid.New().String()[:12], time.Now().Unix())
	}

	// 2. Update RefundRequest
	now := time.Now()
	refReq.Status = "PROCESSED"
	refReq.Amount = refundAmount
	refReq.StripeRefundID = stripeRefundID
	refReq.AdminID = &adminID
	refReq.AdminNotes = notes
	refReq.UpdatedAt = now

	if err := u.refundRepo.Update(ctx, refReq); err != nil {
		return nil, fmt.Errorf("failed to update refund request: %w", err)
	}

	// 2b. Synchronize StripePayment entity if present
	if u.stripePaymentRepo != nil && refReq.PaymentIntentID != "" {
		if sp, sErr := u.stripePaymentRepo.GetByPaymentIntentID(ctx, refReq.PaymentIntentID); sErr == nil && sp != nil {
			sp.AmountRefunded += refundAmount
			if sp.AmountRefunded >= sp.Amount-0.009 {
				sp.Status = "refunded"
			} else {
				sp.Status = "partially_refunded"
			}
			sp.UpdatedAt = now
			_ = u.stripePaymentRepo.Update(ctx, sp)
		}
	}

	// 3. If linked to an appointment, update appointment funding status
	if refReq.AppointmentID != nil && *refReq.AppointmentID != uuid.Nil && u.aptRepo != nil {
		if apt, aErr := u.aptRepo.GetByID(ctx, *refReq.AppointmentID); aErr == nil && apt != nil {
			apt.IsFunded = false
			apt.UpdatedAt = now
			_ = u.aptRepo.Update(ctx, apt)

			websocket.GlobalHub.SendToUser(apt.SeekerID.String(), map[string]interface{}{
				"type":           "appointment_refunded",
				"appointment_id": apt.ID.String(),
				"is_funded":      false,
				"refund_amount":  refundAmount,
				"title":          "Refund Processed",
				"message":        fmt.Sprintf("Your refund of $%.2f for '%s' has been processed back to your card via Stripe.", refundAmount, apt.Title),
				"created_at":     now.UTC(),
			})
		}
	}

	// 4. Record wallet transaction and audit log
	if u.walletRepo != nil {
		if w, wErr := u.walletRepo.GetByUserID(ctx, refReq.UserID); wErr == nil && w != nil {
			tx := &entity.WalletTransaction{
				ID:              uuid.New(),
				WalletID:        w.ID,
				Amount:          refundAmount,
				TransactionType: "REFUND",
				Description:     fmt.Sprintf("Stripe refund %s processed by admin", stripeRefundID),
				ReferenceID:     refReq.ID.String(),
				CreatedAt:       now,
			}
			_ = u.adminRepo.CreateWalletTransaction(ctx, tx)
		}
	}

	// 5. Send real-time notifications to the user
	websocket.GlobalHub.SendToUser(refReq.UserID.String(), map[string]interface{}{
		"type":              "refund_processed",
		"refund_request_id": refReq.ID.String(),
		"stripe_refund_id":  stripeRefundID,
		"amount":            refundAmount,
		"status":            "PROCESSED",
		"title":             "Refund Issued to Card",
		"message":           fmt.Sprintf("Your refund of $%.2f has been processed back to your original payment method via Stripe.", refundAmount),
		"created_at":        now.UTC(),
	})

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           refReq.UserID,
			NotificationType: "PAYMENT",
			Title:            "Refund Issued to Card",
			Message:          fmt.Sprintf("Your refund of $%.2f has been credited back to your original payment method via Stripe.", refundAmount),
			Data:             entity.JSONMap{"refund_request_id": refReq.ID.String(), "stripe_refund_id": stripeRefundID, "amount": refundAmount},
			CreatedAt:        now,
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}

	u.sendPush(refReq.UserID, "Refund Issued to Card", fmt.Sprintf("Your refund of $%.2f has been processed back to your card via Stripe.", refundAmount), map[string]string{
		"notification_type": "refund_processed",
		"refund_request_id": refReq.ID.String(),
		"stripe_refund_id":  stripeRefundID,
	})

	// 6. Email notification to user confirming Stripe refund
	go func(uID uuid.UUID, amt float64, refID string, aptID *uuid.UUID) {
		user, err := u.userRepo.GetByID(context.Background(), uID)
		if err == nil && user != nil && user.Email != "" {
			userName := user.Email // fallback to email if no profile
			if u.profileRepo != nil {
				if prof, pErr := u.profileRepo.GetByUserID(context.Background(), uID); pErr == nil && prof != nil && prof.FirstName != "" {
					userName = prof.FirstName
				}
			}
			aptTitle := "Service Booking"
			if aptID != nil && *aptID != uuid.Nil && u.aptRepo != nil {
				if apt, err := u.aptRepo.GetByID(context.Background(), *aptID); err == nil && apt != nil && apt.Title != "" {
					aptTitle = apt.Title
				}
			}
			emailCfg := &email.Config{
				Host:     u.cfg.SMTPHost,
				Port:     u.cfg.SMTPPort,
				User:     u.cfg.SMTPUser,
				Password: u.cfg.SMTPPassword,
				From:     u.cfg.EmailFrom,
			}
			_ = email.SendRefundProcessedEmail(emailCfg, user.Email, userName, aptTitle, amt, refID)
		}
	}(refReq.UserID, refundAmount, stripeRefundID, refReq.AppointmentID)

	// 7. Audit log
	u.logAudit(ctx, &adminID, "ADMIN_REFUND_PROCESSED", "REFUND_REQUEST", refReq.ID.String(), map[string]interface{}{
		"payment_intent_id": refReq.PaymentIntentID,
		"stripe_refund_id":  stripeRefundID,
		"refund_amount":     refundAmount,
		"admin_notes":       notes,
	})

	return refReq, nil
}

func (u *adminUseCase) RejectRefund(ctx context.Context, adminID, refundID uuid.UUID, reason string) (*entity.RefundRequest, error) {
	if u.refundRepo == nil {
		return nil, errors.New("refund repository not configured")
	}

	refReq, err := u.refundRepo.GetByID(ctx, refundID)
	if err != nil || refReq == nil {
		return nil, errors.New("refund request not found")
	}

	if refReq.Status == "PROCESSED" {
		return nil, errors.New("cannot reject an already processed refund")
	}

	now := time.Now()
	refReq.Status = "REJECTED"
	refReq.AdminID = &adminID
	refReq.AdminNotes = reason
	refReq.UpdatedAt = now

	if err := u.refundRepo.Update(ctx, refReq); err != nil {
		return nil, fmt.Errorf("failed to update refund request: %w", err)
	}

	// Notify user
	websocket.GlobalHub.SendToUser(refReq.UserID.String(), map[string]interface{}{
		"type":              "refund_rejected",
		"refund_request_id": refReq.ID.String(),
		"status":            "REJECTED",
		"reason":            reason,
		"title":             "Refund Request Declined",
		"message":           fmt.Sprintf("Your refund request has been reviewed and declined: %s", reason),
		"created_at":        now.UTC(),
	})

	if u.notifRepo != nil {
		notif := entity.Notification{
			ID:               uuid.New(),
			UserID:           refReq.UserID,
			NotificationType: "PAYMENT",
			Title:            "Refund Request Declined",
			Message:          fmt.Sprintf("Your refund request was declined: %s", reason),
			Data:             entity.JSONMap{"refund_request_id": refReq.ID.String(), "reason": reason},
			CreatedAt:        now,
		}
		_ = u.notifRepo.Create(ctx, &notif)
	}

	u.sendPush(refReq.UserID, "Refund Request Declined", fmt.Sprintf("Your refund request was reviewed and declined: %s", reason), map[string]string{
		"notification_type": "refund_rejected",
		"refund_request_id": refReq.ID.String(),
	})

	u.logAudit(ctx, &adminID, "ADMIN_REFUND_REJECTED", "REFUND_REQUEST", refReq.ID.String(), map[string]interface{}{
		"reason": reason,
	})

	return refReq, nil
}

func (u *adminUseCase) ProcessDirectRefund(ctx context.Context, adminID uuid.UUID, paymentIntentID string, amount float64, reason, notes string, appointmentID *uuid.UUID) (*entity.RefundRequest, error) {
	paymentIntentID = strings.TrimSpace(paymentIntentID)
	if paymentIntentID == "" {
		return nil, errors.New("payment intent ID is required")
	}

	var userID uuid.UUID
	if appointmentID != nil && *appointmentID != uuid.Nil && u.aptRepo != nil {
		if apt, err := u.aptRepo.GetByID(ctx, *appointmentID); err == nil && apt != nil {
			userID = apt.SeekerID
			if paymentIntentID == "" && apt.PaymentIntentID != "" {
				paymentIntentID = apt.PaymentIntentID
			}
			if amount <= 0 && apt.TotalPrice > 0 {
				amount = apt.TotalPrice
			}
		}
	}

	if userID == uuid.Nil {
		userID = adminID
	}

	refReq := &entity.RefundRequest{
		ID:              uuid.New(),
		UserID:          userID,
		AppointmentID:   appointmentID,
		PaymentIntentID: paymentIntentID,
		Amount:          amount,
		Currency:        "USD",
		Reason:          reason,
		Status:          "PENDING",
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
	}

	if u.refundRepo != nil {
		_ = u.refundRepo.Create(ctx, refReq)
	}

	return u.ProcessRefund(ctx, adminID, refReq.ID, amount, notes)
}

// ─── STRIPE PAYMENT HISTORY & DIRECT REFUNDS ─────────────────────────────────

func (u *adminUseCase) ListStripePayments(ctx context.Context, adminID uuid.UUID, status, paymentType, search string, limit, offset int) ([]entity.StripePayment, int64, *entity.StripePaymentStats, error) {
	if u.stripePaymentRepo == nil {
		return nil, 0, nil, errors.New("stripe payment repository not configured")
	}

	payments, total, err := u.stripePaymentRepo.List(ctx, status, paymentType, search, limit, offset)
	if err != nil {
		return nil, 0, nil, err
	}

	stats, _ := u.stripePaymentRepo.GetStats(ctx)
	if stats == nil {
		stats = &entity.StripePaymentStats{
			TotalCount: total,
		}
	}

	return payments, total, stats, nil
}

func (u *adminUseCase) GetStripePaymentDetail(ctx context.Context, adminID uuid.UUID, id uuid.UUID) (*entity.StripePaymentDetail, error) {
	if u.stripePaymentRepo == nil {
		return nil, errors.New("stripe payment repository not configured")
	}

	payment, err := u.stripePaymentRepo.GetByID(ctx, id)
	if err != nil || payment == nil {
		return nil, errors.New("payment record not found")
	}

	// Fetch any linked refund requests for this PaymentIntent
	var refunds []entity.RefundRequest
	if u.refundRepo != nil && payment.PaymentIntentID != "" {
		if ref, _ := u.refundRepo.GetByPaymentIntentID(ctx, payment.PaymentIntentID); ref != nil {
			refunds = append(refunds, *ref)
		}
	}

	refundable := payment.Amount - payment.AmountRefunded
	if refundable < 0 {
		refundable = 0
	}
	isRefundable := refundable > 0.009 && (payment.Status == "succeeded" || payment.Status == "partially_refunded")

	stripeDashURL := ""
	if payment.PaymentIntentID != "" {
		stripeDashURL = fmt.Sprintf("https://dashboard.stripe.com/payments/%s", payment.PaymentIntentID)
	}

	return &entity.StripePaymentDetail{
		Payment:            payment,
		RefundRequests:     refunds,
		StripeDashboardURL: stripeDashURL,
		RefundableAmount:   refundable,
		IsRefundable:       isRefundable,
	}, nil
}

func (u *adminUseCase) RefundStripePayment(ctx context.Context, adminID uuid.UUID, paymentID uuid.UUID, amount float64, reason, notes string) (*entity.StripePaymentDetail, error) {
	if u.stripePaymentRepo == nil {
		return nil, errors.New("stripe payment repository not configured")
	}

	payment, err := u.stripePaymentRepo.GetByID(ctx, paymentID)
	if err != nil || payment == nil {
		return nil, errors.New("payment record not found")
	}

	remaining := payment.Amount - payment.AmountRefunded
	if remaining <= 0.009 {
		return nil, errors.New("this payment is already fully refunded")
	}

	refundAmount := amount
	if refundAmount <= 0 {
		refundAmount = remaining
	}
	if refundAmount > remaining+0.001 {
		return nil, fmt.Errorf("requested refund amount ($%.2f) exceeds remaining refundable balance ($%.2f)", refundAmount, remaining)
	}

	if reason == "" {
		reason = "Requested by customer"
	}

	// 1. Process Stripe Refund via Stripe API
	stripeRefundID := ""
	if u.cfg != nil && u.cfg.StripeSecretKey != "" && payment.PaymentIntentID != "" {
		stripe.Key = u.cfg.StripeSecretKey
		amountCents := int64(refundAmount * 100)
		refParams := &stripe.RefundParams{
			PaymentIntent: stripe.String(payment.PaymentIntentID),
		}
		if amountCents > 0 {
			refParams.Amount = stripe.Int64(amountCents)
		}
		refParams.Reason = stripe.String(string(stripe.RefundReasonRequestedByCustomer))
		stRefund, refErr := refund.New(refParams)
		if refErr != nil {
			return nil, fmt.Errorf("stripe refund execution failed: %w", refErr)
		}
		if stRefund != nil {
			stripeRefundID = stRefund.ID
		}
	} else if payment.PaymentIntentID != "" {
		stripeRefundID = fmt.Sprintf("re_dev_%s_%d", uuid.New().String()[:12], time.Now().Unix())
	}

	now := time.Now()

	// 2. Update StripePayment record
	payment.AmountRefunded += refundAmount
	if payment.AmountRefunded >= payment.Amount-0.009 {
		payment.Status = "refunded"
	} else {
		payment.Status = "partially_refunded"
	}
	payment.UpdatedAt = now
	_ = u.stripePaymentRepo.Update(ctx, payment)

	// 3. Create or update RefundRequest record
	var userID uuid.UUID
	if payment.UserID != nil {
		userID = *payment.UserID
	} else {
		userID = adminID
	}

	refReq := &entity.RefundRequest{
		ID:              uuid.New(),
		UserID:          userID,
		AppointmentID:   payment.AppointmentID,
		PaymentIntentID: payment.PaymentIntentID,
		Amount:          refundAmount,
		Currency:        payment.Currency,
		Reason:          reason,
		Status:          "PROCESSED",
		StripeRefundID:  stripeRefundID,
		AdminID:         &adminID,
		AdminNotes:      notes,
		ProcessedAt:     &now,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if u.refundRepo != nil {
		_ = u.refundRepo.Create(ctx, refReq)
	}

	// 4. If linked to an appointment, update appointment funding status if fully refunded
	if payment.AppointmentID != nil && *payment.AppointmentID != uuid.Nil && u.aptRepo != nil {
		if apt, aErr := u.aptRepo.GetByID(ctx, *payment.AppointmentID); aErr == nil && apt != nil {
			if payment.Status == "refunded" {
				apt.IsFunded = false
				apt.Status = "REFUNDED"
			}
			apt.UpdatedAt = now
			_ = u.aptRepo.Update(ctx, apt)

			websocket.GlobalHub.SendToUser(apt.SeekerID.String(), map[string]interface{}{
				"type":           "appointment_refunded",
				"appointment_id": apt.ID.String(),
				"is_funded":      apt.IsFunded,
				"refund_amount":  refundAmount,
				"title":          "Refund Processed",
				"message":        fmt.Sprintf("A refund of $%.2f for '%s' has been processed back to your card via Stripe.", refundAmount, apt.Title),
				"created_at":     now.UTC(),
			})
		}
	}

	// 5. Notify user via push & email
	if payment.UserID != nil {
		u.sendPush(*payment.UserID, "Refund Issued!", fmt.Sprintf("Your refund of $%.2f has been processed back to your original payment method.", refundAmount), map[string]string{
			"notification_type": "refund_processed",
			"payment_intent_id": payment.PaymentIntentID,
			"stripe_refund_id":  stripeRefundID,
		})

		if u.userRepo != nil && u.cfg != nil {
			go func(uID uuid.UUID, amt float64, refID string, userEmail, userName, desc string) {
				emailCfg := &email.Config{
					Host:     u.cfg.SMTPHost,
					Port:     u.cfg.SMTPPort,
					User:     u.cfg.SMTPUser,
					Password: u.cfg.SMTPPassword,
					From:     u.cfg.EmailFrom,
				}
				toEmail := userEmail
				if toEmail == "" {
					if user, uErr := u.userRepo.GetByID(context.Background(), uID); uErr == nil && user != nil {
						toEmail = user.Email
					}
				}
				if toEmail != "" {
					_ = email.SendRefundProcessedEmail(emailCfg, toEmail, userName, desc, amt, refID)
				}
			}(*payment.UserID, refundAmount, stripeRefundID, payment.UserEmail, payment.UserName, payment.Description)
		}
	}

	// 6. Audit log
	u.logAudit(ctx, &adminID, "ADMIN_STRIPE_PAYMENT_REFUNDED", "StripePayment", payment.ID.String(), map[string]interface{}{
		"payment_intent_id": payment.PaymentIntentID,
		"stripe_refund_id":  stripeRefundID,
		"refund_amount":     refundAmount,
		"remaining_balance": payment.Amount - payment.AmountRefunded,
		"status":            payment.Status,
		"admin_notes":       notes,
	})

	return u.GetStripePaymentDetail(ctx, adminID, payment.ID)
}

func (u *adminUseCase) SyncStripePayments(ctx context.Context, adminID uuid.UUID) (int, error) {
	if u.stripePaymentRepo == nil {
		return 0, errors.New("stripe payment repository not configured")
	}

	syncedCount := 0

	// 1. Backfill from existing appointments that have PaymentIntentID
	if u.aptRepo != nil {
		if appointments, err := u.aptRepo.List(ctx, nil, nil, ""); err == nil {
			for _, apt := range appointments {
				if apt.PaymentIntentID != "" {
					status := "succeeded"
					amountRef := 0.0
					if apt.Status == "REFUNDED" {
						status = "refunded"
						amountRef = apt.TotalPrice
					} else if !apt.IsFunded {
						status = "processing"
					}

					userEmail := ""
					userName := ""
					var userID *uuid.UUID = &apt.SeekerID
					if apt.Seeker != nil {
						userEmail = apt.Seeker.Email
						if apt.Seeker.Profile != nil && apt.Seeker.Profile.FirstName != "" {
							userName = fmt.Sprintf("%s %s", apt.Seeker.Profile.FirstName, apt.Seeker.Profile.LastName)
						}
					}

					aptID := apt.ID
					sp := &entity.StripePayment{
						ID:              uuid.New(),
						PaymentIntentID: apt.PaymentIntentID,
						UserID:          userID,
						UserEmail:       userEmail,
						UserName:        strings.TrimSpace(userName),
						Amount:          apt.TotalPrice,
						AmountRefunded:  amountRef,
						Currency:        "USD",
						Status:          status,
						PaymentType:     "APPOINTMENT_ESCROW",
						AppointmentID:   &aptID,
						Description:     fmt.Sprintf("Escrow funding for '%s'", apt.Title),
						CreatedAt:       apt.CreatedAt,
						UpdatedAt:       apt.UpdatedAt,
					}
					if err := u.stripePaymentRepo.Upsert(ctx, sp); err == nil {
						syncedCount++
					}
				}
			}
		}
	}

	// 2. If Stripe API is available, query live Stripe payment intents
	if u.cfg != nil && u.cfg.StripeSecretKey != "" {
		stripe.Key = u.cfg.StripeSecretKey
		params := &stripe.PaymentIntentListParams{}
		params.Filters.AddFilter("limit", "", "100")
		i := paymentintent.List(params)
		for i.Next() {
			pi := i.PaymentIntent()
			if pi == nil {
				continue
			}

			status := string(pi.Status)
			amount := float64(pi.Amount) / 100.0
			amountRefunded := 0.0
			chargeID := ""
			receiptURL := ""
			cardBrand := ""
			cardLast4 := ""

			if pi.LatestCharge != nil {
				chargeID = pi.LatestCharge.ID
				receiptURL = pi.LatestCharge.ReceiptURL
				amountRefunded = float64(pi.LatestCharge.AmountRefunded) / 100.0
				if pi.LatestCharge.PaymentMethodDetails != nil && pi.LatestCharge.PaymentMethodDetails.Card != nil {
					cardBrand = string(pi.LatestCharge.PaymentMethodDetails.Card.Brand)
					cardLast4 = pi.LatestCharge.PaymentMethodDetails.Card.Last4
				}
				if pi.LatestCharge.Refunded {
					status = "refunded"
				} else if amountRefunded > 0 {
					status = "partially_refunded"
				}
			}

			customerID := ""
			if pi.Customer != nil {
				customerID = pi.Customer.ID
			}

			paymentType := "GENERAL"
			var aptUUID *uuid.UUID
			if pi.Metadata != nil {
				if aID, ok := pi.Metadata["appointment_id"]; ok && aID != "" {
					if parsed, pErr := uuid.Parse(aID); pErr == nil {
						aptUUID = &parsed
						paymentType = "APPOINTMENT_ESCROW"
					}
				}
				if pType, ok := pi.Metadata["payment_type"]; ok && pType != "" {
					paymentType = pType
				}
			}

			sp := &entity.StripePayment{
				ID:                uuid.New(),
				PaymentIntentID:   pi.ID,
				ChargeID:          chargeID,
				CustomerID:        customerID,
				Amount:            amount,
				AmountRefunded:    amountRefunded,
				Currency:          strings.ToUpper(string(pi.Currency)),
				Status:            status,
				PaymentMethodType: "card",
				CardBrand:         cardBrand,
				CardLast4:         cardLast4,
				ReceiptURL:        receiptURL,
				Description:       pi.Description,
				PaymentType:       paymentType,
				AppointmentID:     aptUUID,
				CreatedAt:         time.Unix(pi.Created, 0),
				UpdatedAt:         time.Now(),
			}

			if err := u.stripePaymentRepo.Upsert(ctx, sp); err == nil {
				syncedCount++
			}
		}
	}

	u.logAudit(ctx, &adminID, "ADMIN_STRIPE_PAYMENTS_SYNCED", "StripePayment", fmt.Sprintf("synced:%d", syncedCount), nil)
	return syncedCount, nil
}

func (u *adminUseCase) ExportStripePaymentsCSV(ctx context.Context, adminID uuid.UUID, status, paymentType string) ([]byte, error) {
	if u.stripePaymentRepo == nil {
		return nil, errors.New("stripe payment repository not configured")
	}

	payments, _, err := u.stripePaymentRepo.List(ctx, status, paymentType, "", 10000, 0)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	writer := csv.NewWriter(&buf)

	_ = writer.Write([]string{
		"ID", "PaymentIntentID", "ChargeID", "UserEmail", "UserName",
		"Amount", "AmountRefunded", "Currency", "Status", "PaymentType",
		"CardBrand", "CardLast4", "Description", "AppointmentID", "ReceiptURL", "CreatedAt",
	})

	for _, p := range payments {
		aptID := ""
		if p.AppointmentID != nil {
			aptID = p.AppointmentID.String()
		}
		_ = writer.Write([]string{
			p.ID.String(),
			p.PaymentIntentID,
			p.ChargeID,
			p.UserEmail,
			p.UserName,
			fmt.Sprintf("%.2f", p.Amount),
			fmt.Sprintf("%.2f", p.AmountRefunded),
			p.Currency,
			p.Status,
			p.PaymentType,
			p.CardBrand,
			p.CardLast4,
			p.Description,
			aptID,
			p.ReceiptURL,
			p.CreatedAt.Format(time.RFC3339),
		})
	}
	writer.Flush()

	u.logAudit(ctx, &adminID, "ADMIN_EXPORT_PAYMENTS_CSV", "StripePayment", fmt.Sprintf("count:%d", len(payments)), nil)
	return buf.Bytes(), nil
}
