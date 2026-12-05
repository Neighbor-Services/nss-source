package database

import (
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"

	"backend-go/internal/config"
	"backend-go/internal/domain/entity"

	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var DB *gorm.DB

func Connect(cfg *config.Config) (*gorm.DB, error) {
	var dialector gorm.Dialector

	logLevel := logger.Info
	switch cfg.Env {
	case "production":
		logLevel = logger.Error
	case "staging":
		logLevel = logger.Warn
	}

	// Use a custom logger with a 2-second slow-query threshold so normal
	// GORM schema-introspection queries (information_schema / pg_catalog)
	// that run during AutoMigrate never appear as "SLOW SQL" warnings.
	gormLogger := logger.New(
		log.Default(),
		logger.Config{
			SlowThreshold:             2 * time.Second,
			LogLevel:                  logLevel,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		},
	)

	gormConfig := &gorm.Config{
		Logger: gormLogger,
	}

	switch cfg.DBDriver {
	case "sqlite":
		dialector = sqlite.Open(cfg.DBDSN)
	case "postgres":
		fallthrough
	default:
		dialector = postgres.Open(cfg.DBDSN)
	}

	db, err := gorm.Open(dialector, gormConfig)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to database: %w", err)
	}

	DB = db

	// Configure database connection pooling to prevent connection leaks and starvation
	if sqlDB, err := db.DB(); err == nil {
		maxOpen := 10
		if cfg != nil && cfg.DBMaxOpenConns > 0 {
			maxOpen = cfg.DBMaxOpenConns
		}
		maxIdle := 5
		if cfg != nil && cfg.DBMaxIdleConns > 0 {
			maxIdle = cfg.DBMaxIdleConns
		}
		sqlDB.SetMaxOpenConns(maxOpen)
		sqlDB.SetMaxIdleConns(maxIdle)
		sqlDB.SetConnMaxLifetime(15 * time.Minute)
		sqlDB.SetConnMaxIdleTime(5 * time.Minute)
		log.Printf(" Database connection pool configured (MaxOpen: %d, MaxIdle: %d)", maxOpen, maxIdle)
	}

	log.Printf(" Database connected successfully (%s)", cfg.DBDriver)

	return db, nil
}

// AutoMigrate migrates all models matching Django and Go database table schemas.
func AutoMigrate(db *gorm.DB) error {
	// Use a silent logger during AutoMigrate: the information_schema and
	// pg_catalog introspection queries that GORM fires per model are
	// expected to take 200-400ms on a loaded Postgres instance and should
	// not appear as "SLOW SQL" warnings in production logs.
	silentLogger := logger.New(
		log.Default(),
		logger.Config{
			SlowThreshold:             0, // 0 = never log slow queries
			LogLevel:                  logger.Error,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		},
	)
	migrateDB := db.Session(&gorm.Session{
		Logger: silentLogger,
	})

	// 1. Ensure required flash dispatch & AI index tables are created with explicit DDL first
	ensureExplicitTables(migrateDB)

	// 2. Clean up dangling orphan records to prevent foreign key constraint violations
	cleanOrphanRecords(migrateDB)

	// 3. Resilient per-model AutoMigrate so that legacy table conflicts never abort new table creation
	models := []interface{}{
		// Accounts & Profiles
		&entity.User{},
		&entity.Profile{},
		&entity.About{},
		&entity.PortfolioItem{},
		&entity.ServicePackage{},
		&entity.PerformanceBadge{},
		&entity.LegalDocument{},
		&entity.OTPVerification{},

		// Services & Proposals
		&entity.Category{},
		&entity.CatalogService{},
		&entity.ServiceRequest{},
		&entity.Proposal{},
		&entity.FlashDispatch{},
		&entity.CatalogKnowledgeIndex{},
		&entity.AISearchLog{},
		&entity.VoiceSpeechLog{},

		// Interactions & Appointments
		&entity.Favorite{},
		&entity.Review{},
		&entity.Appointment{},
		&entity.Dispute{},

		// Chat & Messaging
		&entity.Conversation{},
		&entity.Message{},
		&entity.ChatBlock{},

		// Notifications
		&entity.Notification{},
		&entity.DeviceToken{},

		// Payments, Wallets & Subscriptions
		&entity.Customer{},
		&entity.Wallet{},
		&entity.WalletTransaction{},
		&entity.PayoutRequest{},
		&entity.RefundRequest{},
		&entity.StripePayment{},
		&entity.LedgerAccount{},
		&entity.LedgerEntry{},
		&entity.SubscriptionPlan{},
		&entity.Subscription{},

		// Moderation & Audit
		&entity.Report{},
		&entity.ProviderVerification{},
		&entity.BackgroundCheck{},
		&entity.ModerationSetting{},
		&entity.AuditLog{},

		// Core Admin, Enterprise & Security
		&entity.FeatureFlag{},
		&entity.AdminRole{},
		&entity.FraudRiskAlert{},
		&entity.NotificationTemplate{},
		&entity.BackupSnapshot{},
		&entity.StaffNote{},
		&entity.PromoCode{},
		&entity.ApprovalRequest{},
		&entity.SurgePricingRule{},

		// Public Landing Site CMS
		&entity.HeroSection{},
		&entity.Feature{},
		&entity.Testimonial{},
		&entity.FAQ{},
		&entity.AboutContent{},
		&entity.HowItWorksStep{},
		&entity.SiteStat{},
		&entity.SiteSetting{},
		&entity.ContactMessage{},
		&entity.ResolutionReport{},
		&entity.EmailCampaignLog{},
	}

	for _, m := range models {
		if err := migrateDB.AutoMigrate(m); err != nil {
			log.Printf(" AutoMigrate model (%T) note: %v", m, err)
		}
	}

	createCompositeIndexes(migrateDB)
	seedDefaultSubscriptionPlans(migrateDB)
	seedDefaultCategoriesAndServices(migrateDB)
	seedDefaultLegalDocuments(migrateDB)
	migrateDomainReferences(migrateDB)
	return nil
}

func ensureExplicitTables(db *gorm.DB) {
	ddls := []string{
		`CREATE TABLE IF NOT EXISTS services_flashdispatch (
			id UUID PRIMARY KEY,
			seeker_id UUID NOT NULL,
			trade_concept VARCHAR(100) NOT NULL,
			title VARCHAR(255) NOT NULL,
			description TEXT,
			latitude NUMERIC(100, 50) DEFAULT 0,
			longitude NUMERIC(100, 50) DEFAULT 0,
			radius_km DOUBLE PRECISION DEFAULT 10.0,
			max_budget DOUBLE PRECISION DEFAULT 0.00,
			status VARCHAR(20) DEFAULT 'DISPATCHED',
			accepted_provider_id UUID,
			accepted_at TIMESTAMPTZ,
			expires_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS services_catalog_knowledge_index (
			id UUID PRIMARY KEY,
			trade_concept VARCHAR(100) NOT NULL,
			keyword VARCHAR(255) NOT NULL,
			category_name VARCHAR(100),
			service_id UUID,
			service_name VARCHAR(255),
			search_query_pattern VARCHAR(500),
			sentiment_intent VARCHAR(50) DEFAULT 'STANDARD',
			praise_signals TEXT[],
			complaint_signals TEXT[],
			confidence_score DOUBLE PRECISION DEFAULT 1.0,
			search_count INTEGER DEFAULT 0,
			source VARCHAR(50) DEFAULT 'CATALOG_ANALYZER',
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS services_ai_search_log (
			id UUID PRIMARY KEY,
			query TEXT NOT NULL,
			matched_concept VARCHAR(100),
			urgency_score DOUBLE PRECISION DEFAULT 0,
			sentiment_polarity VARCHAR(20),
			primary_sentiment VARCHAR(50),
			result_count INTEGER DEFAULT 0,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS payments_refundrequest (
			id UUID PRIMARY KEY,
			user_id UUID NOT NULL,
			appointment_id UUID,
			payment_intent_id VARCHAR(255) NOT NULL,
			amount DOUBLE PRECISION DEFAULT 0.00,
			currency VARCHAR(10) DEFAULT 'USD',
			reason TEXT NOT NULL,
			notes TEXT,
			status VARCHAR(30) DEFAULT 'PENDING',
			stripe_refund_id VARCHAR(255),
			admin_id UUID,
			admin_notes TEXT,
			processed_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`ALTER TABLE payments_refundrequest ADD COLUMN IF NOT EXISTS notes TEXT`,
		`ALTER TABLE payments_refundrequest ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ`,
		`ALTER TABLE payments_subscription ADD COLUMN IF NOT EXISTS is_trial BOOLEAN DEFAULT FALSE`,
		`ALTER TABLE payments_subscription ADD COLUMN IF NOT EXISTS has_used_trial BOOLEAN DEFAULT FALSE`,
		`ALTER TABLE payments_subscription ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ`,
		`CREATE INDEX IF NOT EXISTS idx_payments_refundrequest_user ON payments_refundrequest (user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_payments_refundrequest_status ON payments_refundrequest (status)`,
		`CREATE INDEX IF NOT EXISTS idx_payments_refundrequest_pi ON payments_refundrequest (payment_intent_id)`,
		// Performance indexes for spatial queries, feeds, and messaging
		`CREATE INDEX IF NOT EXISTS idx_accounts_profile_user_coords ON accounts_profile (user_type, latitude, longitude)`,
		`CREATE INDEX IF NOT EXISTS idx_services_servicerequest_user_status ON services_servicerequest (user_id, status)`,
		`CREATE INDEX IF NOT EXISTS idx_services_servicerequest_coords ON services_servicerequest (latitude, longitude)`,
		`CREATE INDEX IF NOT EXISTS idx_services_request_status_created ON services_servicerequest (status, created_at)`,
		`CREATE INDEX IF NOT EXISTS idx_chat_message_convo_created ON chat_message (conversation_id, created_at)`,

		// Marketing Promo Codes & Coupons
		`CREATE TABLE IF NOT EXISTS billing_promocode (
			id UUID PRIMARY KEY,
			code VARCHAR(50) NOT NULL UNIQUE,
			discount_type VARCHAR(20) DEFAULT 'PERCENTAGE',
			discount_value NUMERIC NOT NULL,
			min_spend NUMERIC DEFAULT 0,
			max_discount NUMERIC DEFAULT 0,
			max_uses BIGINT DEFAULT 0,
			uses_count BIGINT DEFAULT 0,
			is_active BOOLEAN DEFAULT TRUE,
			expires_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_promocode_code ON billing_promocode (code)`,

		// Admin Staff Notes
		`CREATE TABLE IF NOT EXISTS admin_staff_notes (
			id UUID PRIMARY KEY,
			user_id UUID NOT NULL,
			author_admin_id UUID NOT NULL,
			author_email VARCHAR(255) NOT NULL,
			content TEXT NOT NULL,
			category VARCHAR(50) DEFAULT 'GENERAL',
			is_pinned BOOLEAN DEFAULT FALSE,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE INDEX IF NOT EXISTS idx_admin_staff_notes_user_id ON admin_staff_notes (user_id)`,

		// Maker-Checker Dual Approvals
		`CREATE TABLE IF NOT EXISTS system_approval_requests (
			id UUID PRIMARY KEY,
			requester_id UUID NOT NULL,
			requester_email VARCHAR(255),
			approver_id UUID,
			approver_email VARCHAR(255),
			action_type VARCHAR(50) NOT NULL,
			target_resource VARCHAR(255) NOT NULL,
			target_id VARCHAR(255) NOT NULL,
			payload_json TEXT,
			amount DOUBLE PRECISION DEFAULT 0.00,
			status VARCHAR(20) DEFAULT 'PENDING',
			rejection_reason TEXT,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			resolved_at TIMESTAMPTZ
		)`,
		`CREATE INDEX IF NOT EXISTS idx_system_approval_requests_requester ON system_approval_requests (requester_id)`,
		`CREATE INDEX IF NOT EXISTS idx_system_approval_requests_status ON system_approval_requests (status)`,

		// Dynamic Surge Pricing Rules
		`CREATE TABLE IF NOT EXISTS pricing_surge_rules (
			id UUID PRIMARY KEY,
			region_zip VARCHAR(20) NOT NULL,
			service_category_id UUID,
			category_name VARCHAR(100),
			multiplier NUMERIC(3,2) DEFAULT 1.00,
			reason VARCHAR(255) NOT NULL,
			is_active BOOLEAN DEFAULT TRUE,
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
			expires_at TIMESTAMPTZ
		)`,
		`CREATE INDEX IF NOT EXISTS idx_pricing_surge_rules_zip ON pricing_surge_rules (region_zip)`,
	}
	for _, ddl := range ddls {
		if err := db.Exec(ddl).Error; err != nil {
			log.Printf(" DDL table creation warning: %v", err)
		}
	}
}

// cleanOrphanRecords purges dangling rows referencing deleted/non-existent users or wallets
// to prevent PostgreSQL foreign key constraint violations during AutoMigrate.
func cleanOrphanRecords(db *gorm.DB) {
	if db.Migrator().HasTable("accounts_user") {
		if db.Migrator().HasTable("accounts_profile") {
			_ = db.Exec(`
				DELETE FROM accounts_profile 
				WHERE user_id NOT IN (SELECT id FROM accounts_user)
			`).Error
		}

		if db.Migrator().HasTable("payments_wallet") {
			// Clean up transactions and payout requests referencing orphan wallets
			_ = db.Exec(`
				DELETE FROM payments_wallettransaction 
				WHERE wallet_id IN (
					SELECT id FROM payments_wallet WHERE user_id NOT IN (SELECT id FROM accounts_user)
				)
			`).Error
			_ = db.Exec(`
				DELETE FROM payments_payoutrequest 
				WHERE wallet_id IN (
					SELECT id FROM payments_wallet WHERE user_id NOT IN (SELECT id FROM accounts_user)
				)
			`).Error
			// Clean up orphan wallets
			_ = db.Exec(`
				DELETE FROM payments_wallet 
				WHERE user_id NOT IN (SELECT id FROM accounts_user)
			`).Error
		}

		if db.Migrator().HasTable("payments_customer") {
			_ = db.Exec(`
				DELETE FROM payments_customer 
				WHERE user_id NOT IN (SELECT id FROM accounts_user)
			`).Error
		}

		if db.Migrator().HasTable("payments_subscription") {
			_ = db.Exec(`
				DELETE FROM payments_subscription 
				WHERE user_id NOT IN (SELECT id FROM accounts_user)
			`).Error
		}
	}

	if db.Migrator().HasTable("payments_wallet") {
		if db.Migrator().HasTable("payments_wallettransaction") {
			_ = db.Exec(`
				DELETE FROM payments_wallettransaction 
				WHERE wallet_id NOT IN (SELECT id FROM payments_wallet)
			`).Error
		}
		if db.Migrator().HasTable("payments_payoutrequest") {
			_ = db.Exec(`
				DELETE FROM payments_payoutrequest 
				WHERE wallet_id NOT IN (SELECT id FROM payments_wallet)
			`).Error
		}
	}

	if db.Migrator().HasTable("notifications_notification") {
		_ = db.Exec("ALTER TABLE notifications_notification ALTER COLUMN notification_type TYPE VARCHAR(50)").Error
	}

	if db.Migrator().HasTable("accounts_user") {
		_ = db.Exec("ALTER TABLE accounts_user ADD COLUMN IF NOT EXISTS suspension_reason TEXT").Error
		_ = db.Exec("ALTER TABLE accounts_user ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP WITH TIME ZONE").Error
	}

	if db.Migrator().HasTable("moderation_backgroundcheck") {
		_ = db.Exec("DROP INDEX IF EXISTS idx_moderation_backgroundcheck_payment_intent_id").Error
		_ = db.Exec("ALTER TABLE moderation_backgroundcheck ADD COLUMN IF NOT EXISTS cleared_at TIMESTAMP WITH TIME ZONE").Error
		// Backfill: set cleared_at = updated_at for already-cleared checks that have no cleared_at yet
		_ = db.Exec("UPDATE moderation_backgroundcheck SET cleared_at = updated_at WHERE status = 'clear' AND cleared_at IS NULL").Error
	}

	if db.Migrator().HasTable("moderation_moderationsetting") {
		_ = db.Exec("UPDATE moderation_moderationsetting SET background_check_payment_mode = 'NATIVE_CHECKR' WHERE background_check_payment_mode = 'IN_APP_STRIPE'").Error
	}
}

func createCompositeIndexes(db *gorm.DB) {
	// Moderation: Checkr handles payments natively on its portal; ensure no unique constraint on payment_intent_id
	_ = db.Exec("DROP INDEX IF EXISTS idx_moderation_backgroundcheck_payment_intent_id").Error

	indexes := []string{
		// Geospatial & Profile query performance
 "CREATE INDEX IF NOT EXISTS idx_profile_lat_lng ON accounts_profile (latitude, longitude)",
 "CREATE INDEX IF NOT EXISTS idx_profile_user_type_sub ON accounts_profile (user_type, subscription_tier)",
 "CREATE INDEX IF NOT EXISTS idx_profile_user_id ON accounts_profile (user_id)",
 "CREATE INDEX IF NOT EXISTS idx_profile_city ON accounts_profile (city)",
 "CREATE INDEX IF NOT EXISTS idx_profile_rating_score ON accounts_profile (average_rating DESC, neighbor_score DESC)",
 "CREATE INDEX IF NOT EXISTS idx_profile_popular ON accounts_profile (neighbor_score DESC, average_rating DESC, total_reviews DESC)",

		// Service requests & dispatch
 "CREATE INDEX IF NOT EXISTS idx_servicerequest_lat_lng ON services_servicerequest (latitude, longitude)",
 "CREATE INDEX IF NOT EXISTS idx_servicerequest_status_created ON services_servicerequest (status, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_servicerequest_user_status ON services_servicerequest (user_id, status)",
 "CREATE INDEX IF NOT EXISTS idx_servicerequest_target_provider ON services_servicerequest (target_provider_id, status)",
 "CREATE INDEX IF NOT EXISTS idx_servicerequest_catalog_status ON services_servicerequest (catalog_service_id, status)",
 "CREATE INDEX IF NOT EXISTS idx_proposals_request_provider ON services_proposal (request_id, provider_id)",
 "CREATE INDEX IF NOT EXISTS idx_proposals_provider_created ON services_proposal (provider_id, created_at DESC)",

		// Appointments & Disputes
 "CREATE INDEX IF NOT EXISTS idx_appointment_status_date ON interactions_appointment (status, appointment_date)",
 "CREATE INDEX IF NOT EXISTS idx_appointment_provider_status ON interactions_appointment (provider_id, status, appointment_date)",
 "CREATE INDEX IF NOT EXISTS idx_appointment_seeker_status ON interactions_appointment (seeker_id, status, appointment_date)",
 "CREATE INDEX IF NOT EXISTS idx_dispute_status_created ON interactions_dispute (status, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_dispute_sla_deadline ON interactions_dispute (sla_deadline, status)",
 "CREATE INDEX IF NOT EXISTS idx_dispute_appointment_id ON interactions_dispute (appointment_id)",
 "CREATE INDEX IF NOT EXISTS idx_dispute_raised_by ON interactions_dispute (raised_by_id)",

		// Chat & Messaging
 "CREATE INDEX IF NOT EXISTS idx_chat_message_conv_created ON chat_message (conversation_id, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_chat_participants_user ON chat_conversation_participants (user_id, conversation_id)",

		// Notifications & Tokens
 "CREATE INDEX IF NOT EXISTS idx_notification_user_unread ON notifications_notification (user_id, is_read, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_device_token_user_active ON notifications_devicetoken (user_id, is_active)",

		// Wallets, Payouts & Subscriptions
 "CREATE INDEX IF NOT EXISTS idx_wallettx_wallet_created ON payments_wallettransaction (wallet_id, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_payoutrequest_status_created ON payments_payoutrequest (status, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_subscription_user_active ON payments_subscription (user_id, is_active)",
		"CREATE INDEX IF NOT EXISTS idx_subscription_trial_active ON payments_subscription (is_trial, is_active)",

		// Auth & AI Search
 "CREATE INDEX IF NOT EXISTS idx_otp_email_created ON accounts_otpverification (email, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_flashdispatch_status_created ON services_flashdispatch (status, created_at DESC)",
 "CREATE INDEX IF NOT EXISTS idx_flashdispatch_seeker ON services_flashdispatch (seeker_id)",
 "CREATE INDEX IF NOT EXISTS idx_flashdispatch_trade ON services_flashdispatch (trade_concept)",
 "CREATE INDEX IF NOT EXISTS idx_flashdispatch_expires ON services_flashdispatch (expires_at)",
 "CREATE INDEX IF NOT EXISTS idx_catknowledge_trade ON services_catalog_knowledge_index (trade_concept)",
 "CREATE INDEX IF NOT EXISTS idx_catknowledge_keyword ON services_catalog_knowledge_index (keyword)",
 "CREATE INDEX IF NOT EXISTS idx_aisearchlog_created ON services_ai_search_log (created_at DESC)",
	}
	for _, idx := range indexes {
		_ = db.Exec(idx).Error
	}
}

func seedDefaultCategoriesAndServices(db *gorm.DB) {
	var catCount int64
	db.Model(&entity.Category{}).Count(&catCount)
	if catCount > 0 {
		return
	}

	categories := []struct {
		Name        string
		Description string
		Image       string
		Services    []string
	}{
		{
			Name: "Home Cleaning",
			Description: "Professional residential and commercial cleaning services",
			Image: "spray-can",
			Services:    []string{"Deep House Cleaning", "Standard Cleaning", "Move-In / Move-Out Cleaning", "Carpet Cleaning", "Window Cleaning"},
		},
		{
			Name: "Plumbing",
			Description: "Licensed plumbing repair, installation, and maintenance",
			Image: "wrench",
			Services:    []string{"Pipe Leak Repair", "Drain Unclogging", "Water Heater Installation", "Faucet & Toilet Repair", "Garbage Disposal Fix"},
		},
		{
			Name: "Electrical",
			Description: "Certified electrical diagnostics, wiring, and fixtures",
			Image: "bolt",
			Services:    []string{"Lighting & Fixture Installation", "Outlet & Switch Repair", "Circuit Breaker Troubleshooting", "Ceiling Fan Installation", "EV Charger Setup"},
		},
		{
			Name: "Carpentry & Handyman",
			Description: "General home repair, custom carpentry, and assembly",
			Image: "hammer",
			Services:    []string{"Furniture Assembly", "Drywall Repair & Patching", "Door & Lock Installation", "Custom Shelving", "Deck & Fence Repair"},
		},
		{
			Name: "Lawn & Garden",
			Description: "Landscaping, lawn mowing, and garden care",
			Image: "leaf",
			Services:    []string{"Lawn Mowing & Edging", "Hedge Trimming", "Garden Weeding & Planting", "Tree Pruning", "Irrigation Sprinkler Repair"},
		},
		{
			Name: "Painting",
			Description: "Interior and exterior painting, staining, and finishing",
			Image: "paintbrush",
			Services:    []string{"Interior Room Painting", "Exterior House Painting", "Cabinet Refinishing", "Deck Staining", "Wallpaper Removal"},
		},
	}

	for _, c := range categories {
		cat := entity.Category{
			ID:          uuid.New(),
			Name:        c.Name,
			Description: c.Description,
			Image:       c.Image,
			CreatedAt:   time.Now(),
			UpdatedAt:   time.Now(),
		}
		if err := db.Create(&cat).Error; err == nil {
			for _, sName := range c.Services {
				svc := entity.CatalogService{
					ID:          uuid.New(),
					CategoryID:  cat.ID,
					Name:        sName,
					Description: sName,
					CreatedAt:   time.Now(),
					UpdatedAt:   time.Now(),
				}
				_ = db.Create(&svc)
			}
		}
	}
}

func seedDefaultSubscriptionPlans(db *gorm.DB) {
	var count int64
	db.Model(&entity.SubscriptionPlan{}).Count(&count)
	if count > 0 {
		return
	}

	defaultPlans := []entity.SubscriptionPlan{
		{
			ID:                 uuid.New(),
			Name: "Silver Monthly",
			Tier: "SILVER",
			Interval: "month",
			Description: "Basic provider tier with essential listing and direct client messaging.",
			Price:              19.99,
			Currency: "USD",
			Features:           entity.JSONSlice{"Standard Profile Placement", "Direct Client Messaging", "Up to 1 Catalog Service"},
			AppleProductID: "silver_monthly",
			GoogleProductID: "silver_monthly",
			MaxCatalogServices: 1,
			IsActive:           true,
			DisplayOrder:       1,
		},
		{
			ID:                 uuid.New(),
			Name: "Gold Monthly",
			Tier: "GOLD",
			Interval: "month",
			Description: "Featured badge, top search placement, and multiple service catalog packages.",
			Price:              38.89,
			Currency: "USD",
			Features:           entity.JSONSlice{"Featured Provider Badge", "Priority Local Search Placement", "Up to 3 Catalog Services", "Instant Booking Acceptance"},
			AppleProductID: "gold_monthly",
			GoogleProductID: "gold_monthly",
			MaxCatalogServices: 3,
			IsActive:           true,
			DisplayOrder:       2,
		},
		{
			ID:                 uuid.New(),
			Name: "Platinum Monthly",
			Tier: "PLATINUM",
			Interval: "month",
			Description: "Unlimited catalog services, dedicated concierge support, and maximum visibility.",
			Price:              49.99,
			Currency: "USD",
			Features:           entity.JSONSlice{"Elite Verified Badge", "Top-Tier Homepage Spotlight", "Up to 5 Catalog Services", "Dedicated Concierge Support", "Advanced Analytics"},
			AppleProductID: "platinum_monthly",
			GoogleProductID: "platinum_monthly",
			MaxCatalogServices: 5,
			IsActive:           true,
			DisplayOrder:       3,
		},
		{
			ID:                 uuid.New(),
			Name: "Silver Yearly",
			Tier: "SILVER",
			Interval: "year",
			Description: "Annual basic provider plan with two months free.",
			Price:              199.99,
			Currency: "USD",
			Features:           entity.JSONSlice{"Standard Profile Placement", "Direct Client Messaging", "Up to 1 Catalog Service", "Save 16% Annually"},
			AppleProductID: "silver_yearly",
			GoogleProductID: "silver_yearly",
			MaxCatalogServices: 1,
			IsActive:           true,
			DisplayOrder:       4,
		},
		{
			ID:                 uuid.New(),
			Name: "Gold Yearly",
			Tier: "GOLD",
			Interval: "year",
			Description: "Annual Gold membership with priority local search and featured badge.",
			Price:              389.99,
			Currency: "USD",
			Features:           entity.JSONSlice{"Featured Provider Badge", "Priority Local Search Placement", "Up to 3 Catalog Services", "Instant Booking Acceptance", "Save 16% Annually"},
			AppleProductID: "gold_yearly",
			GoogleProductID: "gold_yearly",
			MaxCatalogServices: 3,
			IsActive:           true,
			DisplayOrder:       5,
		},
		{
			ID:                 uuid.New(),
			Name: "Platinum Yearly",
			Tier: "PLATINUM",
			Interval: "year",
			Description: "Annual Platinum access with top spotlight and dedicated support.",
			Price:              499.99,
			Currency: "USD",
			Features:           entity.JSONSlice{"Elite Verified Badge", "Top-Tier Homepage Spotlight", "Up to 5 Catalog Services", "Dedicated Concierge Support", "Save 16% Annually"},
			AppleProductID: "platinum_yearly",
			GoogleProductID: "platinum_yearly",
			MaxCatalogServices: 5,
			IsActive:           true,
			DisplayOrder:       6,
		},
	}

	for _, p := range defaultPlans {
		_ = db.Create(&p)
	}
}

func seedDefaultLegalDocuments(db *gorm.DB) {
	var termsCount int64
	db.Model(&entity.LegalDocument{}).Where("doc_type = ?", "TERMS").Count(&termsCount)
	if termsCount == 0 {
		termsDoc := entity.LegalDocument{
			ID:        uuid.New(),
			DocType: "TERMS",
			Title: "Terms of Service",
			Version: "1.0",
			IsActive:  true,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Content: `Welcome to Neighbor Services App ("NSA", "we", "our", or "us"). These Terms of Service ("Terms") govern your access to and use of the Neighbor Services App platform, including our mobile applications, website, and related services (collectively, the "Platform"). By accessing or using the Platform, you agree to be bound by these Terms. If you do not agree to these Terms, you may not use the Platform.

1. PLATFORM OVERVIEW
Neighbor Services App is a technology platform that connects individuals seeking home and personal services ("Seekers") with independent, background-verified service professionals ("Providers"). NSA is a marketplace facilitator and does not directly provide services, employ service providers, or supervise their day-to-day work. All agreements for services are made directly between Seekers and Providers.

2. ELIGIBILITY & REGISTRATION
To use the Platform, you must be at least 18 years of age, legally capable of entering into binding contracts, and provide accurate and complete registration information. You agree to maintain the confidentiality of your account credentials and immediately notify NSA of any unauthorized use or security breaches.

3. IDENTITY VERIFICATION & BACKGROUND SCREENING
Provider safety and trust are core to our community. Providers must complete our identity verification and background screening process (powered by Checkr and accredited screening partners). While NSA conducts screenings, we encourage Seekers to review provider reviews, ratings, and profile qualifications prior to booking.

4. SERVICE REQUESTS, PROPOSALS & BOOKINGS
Seekers may post service requests detailing job scope, location, and requirements. Providers may submit proposals with transparent pricing. A booking is formed when a Seeker accepts a provider proposal or books an appointment. Both parties agree to communicate respectfully and confirm scheduling details through the Platform.

5. PAYMENTS & ESCROW PROTECTION
All transactions must be processed securely through the Platform's integrated payment system (powered by Stripe). Payments are held securely in escrow until service completion and satisfaction verification. Direct cash transactions off-platform are strictly prohibited and forfeit user protection, guarantees, and dispute resolution.

6. RATINGS, REVIEWS & REPUTATION
Seekers and Providers may leave honest, constructive ratings and reviews following completed appointments. Reviews must reflect genuine firsthand experiences and comply with our community guidelines. Fraudulent, abusive, defamatory, or retaliatory reviews are subject to immediate removal.

7. SUBSCRIPTIONS & PROVIDER TIERS
Provider subscriptions (Silver, Gold, Platinum) offer enhanced profile visibility, direct client messaging, and expanded service catalog listings. Subscriptions renew automatically unless cancelled prior to the end of the billing period through your account settings or app store provider.

8. CANCELLATION, RESCHEDULING & REFUNDS
Cancellations made more than 24 hours prior to a scheduled appointment are eligible for a full refund. Cancellations within 24 hours may incur a standard cancellation fee to compensate the provider for reserved time. In cases of provider non-arrival or unsatisfactory service, funds in escrow may be refunded following dispute review.

9. USER CONDUCT & PROHIBITED ACTIVITIES
You agree not to engage in unlawful conduct, harassment, discrimination, property damage, fraud, or circumventing platform payments. Violations will result in immediate suspension, account termination, and potential legal action.

10. LIMITATION OF LIABILITY
NSA provides the Platform on an "as is" and "as available" basis. To the maximum extent permitted by applicable law, NSA shall not be liable for indirect, incidental, special, consequential, or punitive damages arising out of your use of the Platform or interactions between users.

11. DISPUTE RESOLUTION & ARBITRATION
Any dispute arising out of or relating to these Terms or the Platform shall be resolved through good-faith negotiation, followed if necessary by binding individual arbitration under the rules of the American Arbitration Association (AAA), rather than in court.

12. CONTACT INFORMATION
For questions regarding these Terms, please contact our Legal & Compliance Team at support@neighborservices.app or visit https://neighborservices.app.`,
		}
		_ = db.Create(&termsDoc)
	}

	var privacyCount int64
	db.Model(&entity.LegalDocument{}).Where("doc_type = ?", "PRIVACY").Count(&privacyCount)
	if privacyCount == 0 {
		privacyDoc := entity.LegalDocument{
			ID:        uuid.New(),
			DocType: "PRIVACY",
			Title: "Privacy Policy",
			Version: "1.0",
			IsActive:  true,
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
			Content: `Neighbor Services App ("NSA", "we", "our", or "us") is dedicated to protecting your privacy and personal data. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you access or use our mobile applications, website, and related services.

1. INFORMATION WE COLLECT
We collect information you provide directly to us when creating an account, updating your profile, submitting service requests, completing background checks, or contacting support. This includes:
- Personal Identifiers: Name, email address, phone number, physical address, and profile photo.
- Professional Credentials: Government ID, SSN/tax ID (for provider verification and Checkr background checks), licenses, certifications, and portfolio media.
- Transactional & Financial Data: Payment card details and bank account payout info (processed securely via Stripe; NSA does not store complete card numbers).
- Location Data: Precise or approximate GPS location (with your permission) to match local seekers and providers and facilitate navigation.
- Communications & Chat: In-app chat messages, audio/video consultation session metadata, and customer service inquiries.

2. HOW WE USE YOUR INFORMATION
We use collected data to:
- Facilitate matching between Seekers and nearby qualified Providers.
- Process secure payments, escrow holds, and provider payouts.
- Conduct identity verification and background screening to maintain platform trust.
- Provide real-time location tracking for active service appointments.
- Send transactional notifications, booking updates, and security alerts.
- Detect fraud, abuse, and safety violations.
- Improve and personalize our platform features and user experience.

3. INFORMATION SHARING & DISCLOSURE
We respect your privacy and do not sell your personal data. We share information only in limited circumstances:
- Between Seekers and Providers: Contact info, job location, and reviews necessary to coordinate and complete booked services.
- Service Providers & Partners: Trusted third-party vendors including Stripe (payments), Checkr (background checks), Agora (in-app consultations), and Firebase (push notifications).
- Legal & Safety Compliance: When required by law, subpoena, or to protect the vital safety of our users and the public.

4. DATA SECURITY & RETENTION
We employ industry-standard administrative, technical, and physical safeguards (including AES-256 encryption in transit and at rest, tokenized auth, and regular security audits) to protect your personal information. We retain personal data only as long as necessary to fulfill the purposes outlined in this policy or comply with legal obligations.

5. YOUR PRIVACY RIGHTS & CHOICES
Depending on your jurisdiction, you have the right to:
- Access and download a copy of your personal data (GDPR data export).
- Correct or update inaccurate account information.
- Delete your account and associated personal data.
- Opt out of promotional communications and manage device notification permissions.
- Control location sharing permissions through your mobile operating system settings.

6. CHILDREN'S PRIVACY
Our Platform is not directed to children under 18 years of age. We do not knowingly collect personal data from minors. If we discover that a minor has created an account, we will promptly delete it.

7. CHANGES TO THIS PRIVACY POLICY
We may update this Privacy Policy from time to time to reflect changes in our practices or legal obligations. We will notify you of material changes through app notices or email prior to the effective date.

8. CONTACT US
If you have questions or concerns regarding this Privacy Policy or our data handling practices, please reach out to our Data Protection Officer at privacy@neighborservices.app.`,
		}
		_ = db.Create(&privacyDoc)
	}
}

// migrateDomainReferences idempotently normalizes legacy domain and email
// references in persisted database content to neighborservices.app.
func migrateDomainReferences(db *gorm.DB) {
	legacyDomains := []string{"neighborservice.com", "neighborservices.com", "neighborservice.app"}
	for _, oldDomain := range legacyDomains {
		likePattern := "%" + oldDomain + "%"
		db.Exec(
			"UPDATE accounts_legaldocument SET content = REPLACE(content, ?, 'neighborservices.app') WHERE content LIKE ?",
			oldDomain, likePattern,
		)
		db.Exec(
			"UPDATE public_site_sitesetting SET contact_email = REPLACE(contact_email, ?, 'neighborservices.app') WHERE contact_email LIKE ?",
			oldDomain, likePattern,
		)
		db.Exec(
			"UPDATE admin_notificationtemplate SET body_html = REPLACE(body_html, ?, 'neighborservices.app') WHERE body_html LIKE ?",
			oldDomain, likePattern,
		)
		db.Exec(
			"UPDATE admin_notificationtemplate SET body_text = REPLACE(body_text, ?, 'neighborservices.app') WHERE body_text LIKE ?",
			oldDomain, likePattern,
		)
	}
}
