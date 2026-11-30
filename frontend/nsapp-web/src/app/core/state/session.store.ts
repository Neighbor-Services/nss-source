import { SoundEffectService } from '../services/sound-effect.service';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  AppNotification,
  CatalogService,
  Category,
  CheckrBackgroundStatus,
  ConversationThread,
  FavoriteProvider,
  FlashDispatch,
  Profile,
  UserSubscription
} from '../domain/entities/models';
import {
  AuthUseCases,
  ChatUseCases,
  InteractionUseCases,
  MarketplaceUseCases,
  NotificationUseCases,
  PaymentUseCases,
  ProfileUseCases
} from '../usecases/domain.usecases';
import { TokenStorageService } from '../services/token-storage.service';
import { RealtimeWsService } from '../services/realtime-ws.service';
import { ToastService } from '../services/toast.service';
import { mapFlashDispatch } from '../../data/mappers/domain.mapper';

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly authUC = inject(AuthUseCases);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly interUC = inject(InteractionUseCases);
  private readonly chatUC = inject(ChatUseCases);
  private readonly notifUC = inject(NotificationUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  readonly tokenStorage = inject(TokenStorageService);
  private readonly ws = inject(RealtimeWsService);
  private readonly toast = inject(ToastService);
  private readonly sound = inject(SoundEffectService);
  private readonly router = inject(Router);

  readonly profile = signal<Profile | null>(null);
  readonly loadingProfile = signal<boolean>(false);
  readonly categories = signal<Category[]>([]);
  readonly catalogServices = signal<CatalogService[]>([]);
  readonly favorites = signal<FavoriteProvider[]>([]);
  readonly notifications = signal<AppNotification[]>([]);
  readonly conversations = signal<ConversationThread[]>([]);
  readonly subscription = signal<UserSubscription | null>(null);
  readonly checkrStatus = signal<CheckrBackgroundStatus | null>(null);
  readonly incomingFlashDispatch = signal<FlashDispatch | null>(null);

  readonly isAuthenticated = computed(() => Boolean(this.tokenStorage.accessToken()));
  readonly isGuest = computed(() => this.tokenStorage.isGuest() && !this.isAuthenticated());
  readonly isProviderMode = computed(
    () => this.isAuthenticated() && this.tokenStorage.activeMode() === 'PROVIDER'
  );
  readonly currentUserId = computed(
    () =>
      this.profile()?.userId ||
      this.profile()?.user?.id ||
      this.tokenStorage.extractUserIdFromToken()
  );

  readonly unreadNotificationsCount = computed(
    () => this.notifications().filter((n) => !n.isRead).length
  );
  readonly unreadMessagesCount = computed(() =>
    this.conversations().reduce((sum, c) => sum + (c.unreadCount || 0), 0)
  );

  readonly hasValidProviderAccess = computed(() => {
    const sub = this.subscription();
    if (sub?.isActive) {
      if (!sub.nextPayment) return true;
      return new Date(sub.nextPayment).getTime() > Date.now();
    }
    const trial = this.checkrStatus();
    if (trial?.isInTrial && trial.trialDaysLeft > 0) {
      return true;
    }
    return false;
  });

  private wsSubInitialized = false;

  constructor() {
    this.initRealtimeListeners();
  }

  private initRealtimeListeners(): void {
    if (this.wsSubInitialized) return;
    this.wsSubInitialized = true;

    this.ws.globalEvents$.subscribe((frame) => {
      if (!frame?.type) return;
      if (frame.type === 'notification') {
        this.refreshNotifications();
        if (frame['title']) {
          this.toast.info(String(frame['body'] || frame['message'] || ''), String(frame['title']));
        }
        const data = frame['data'];
        if (
          this.isProviderMode() &&
          data &&
          (data.flash_dispatch_id || data.dispatch_id || frame['notification_type'] === 'FLASH_DISPATCH')
        ) {
          const id = String(data.flash_dispatch_id || data.dispatch_id || '');
          if (id) {
            this.marketUC.getFlashDispatch(id).subscribe({
              next: (fd) => {
                if (fd.status === 'DISPATCHED') this.incomingFlashDispatch.set(fd);
              }
            });
          } else {
            this.incomingFlashDispatch.set(mapFlashDispatch(data));
          }
        }
      } else if (frame.type === 'flash_dispatch' && this.isProviderMode()) {
        this.sound.startEmergencyAlert();
        this.incomingFlashDispatch.set(mapFlashDispatch(frame['dispatch'] || frame));
      } else if (frame.type === 'message') {
        this.refreshConversations();
      } else if (
        frame.type === 'appointment_updated' ||
        frame.type === 'appointment_funded' ||
        frame.type === 'appointment_code_verified' ||
        frame.type === 'appointment_completed'
      ) {
        this.toast.info(
          String(frame['message'] || 'Appointment status updated.'),
          String(frame['title'] || 'Appointment Update')
        );
        this.refreshNotifications();
      }
    });
  }

  isProfileComplete(p: Profile | null): boolean {
    if (!p) return false;
    return Boolean(p.firstName?.trim() && p.dateOfBirth);
  }

  isFavorite(providerId: string): boolean {
    if (!providerId) return false;
    return this.favorites().some(
      (f) =>
        f.provider.userId === providerId ||
        f.provider.id === providerId ||
        f.id === providerId
    );
  }

  async bootstrapSession(): Promise<void> {
    this.loadPublicCatalog();
    if (!this.tokenStorage.getAccessToken()) {
      return;
    }
    this.loadingProfile.set(true);
    try {
      const p = await firstValueFrom(this.profileUC.getMyProfile());
      this.profile.set(p);
      this.tokenStorage.setMode(p.userType === 'PROVIDER' ? 'PROVIDER' : 'SEEKER');
      this.ws.connectGlobalChannels();
      this.refreshNotifications();
      this.refreshConversations();
      this.refreshFavorites();
      if (p.userType === 'PROVIDER') {
        this.refreshProviderEntitlements();
      }
    } catch {
      // Interceptor handles 401/403
    } finally {
      this.loadingProfile.set(false);
    }
  }

  loadPublicCatalog(): void {
    this.marketUC.getCategories().subscribe({
      next: (cats) => this.categories.set(cats),
      error: () => {}
    });
    this.marketUC.getCatalogServices().subscribe({
      next: (svcs) => this.catalogServices.set(svcs),
      error: () => {}
    });
  }

  refreshProfile(): void {
    if (!this.isAuthenticated()) return;
    this.profileUC.getMyProfile().subscribe({
      next: (p) => {
        this.profile.set(p);
        if (p.userType === 'PROVIDER') {
          this.refreshProviderEntitlements();
        }
      },
      error: () => {}
    });
  }

  refreshProviderEntitlements(): void {
    if (!this.isAuthenticated()) return;
    this.paymentUC.getMySubscription().subscribe({
      next: (sub) => this.subscription.set(sub),
      error: () => {}
    });
    this.profileUC.getMyBackgroundCheck().subscribe({
      next: (chk) => this.checkrStatus.set(chk),
      error: () => {}
    });
  }

  refreshFavorites(): void {
    if (!this.isAuthenticated()) return;
    this.interUC.getFavorites().subscribe({
      next: (favs) => this.favorites.set(favs),
      error: () => {}
    });
  }

  toggleFavorite(provider: Profile): void {
    if (!this.isAuthenticated()) {
      this.toast.warning('Please sign in to save favorite professionals.');
      this.router.navigate(['/login']);
      return;
    }
    const targetId = provider.userId || provider.id;
    if (this.isFavorite(targetId)) {
      this.interUC.removeFavorite(targetId).subscribe({
        next: () => {
          this.favorites.update((list) =>
            list.filter((f) => f.provider.userId !== targetId && f.provider.id !== targetId)
          );
          this.toast.info('Removed from favorites.');
        },
        error: () => this.toast.error('Failed to remove favorite.')
      });
    } else {
      this.interUC.addFavorite(targetId).subscribe({
        next: (fav) => {
          this.favorites.update((list) => [fav, ...list]);
          this.toast.success('Saved to favorites!');
        },
        error: () => this.toast.error('Failed to add favorite.')
      });
    }
  }

  refreshNotifications(): void {
    if (!this.isAuthenticated()) return;
    this.notifUC.getNotifications(50).subscribe({
      next: (list) => this.notifications.set(list),
      error: () => {}
    });
  }

  refreshConversations(): void {
    if (!this.isAuthenticated()) return;
    this.chatUC.getConversations().subscribe({
      next: (list) => this.conversations.set(list),
      error: () => {}
    });
  }

  async switchDashboardMode(targetMode: 'SEEKER' | 'PROVIDER'): Promise<void> {
    if (!this.isAuthenticated()) {
      this.toast.warning('Please sign in or register to switch modes.');
      this.router.navigate(['/login']);
      return;
    }
    const p = this.profile();
    if (targetMode === 'PROVIDER' && (!p?.catalogServiceIds || p.catalogServiceIds.length === 0)) {
      this.tokenStorage.setMode('PROVIDER');
      this.router.navigate(['/choose-services']);
      return;
    }
    try {
      const updated = await firstValueFrom(
        this.profileUC.updateProfile({
          userType: targetMode,
          catalogServiceIds: p?.catalogServiceIds
        })
      );
      this.profile.set(updated);
      this.tokenStorage.setMode(targetMode);
      if (targetMode === 'PROVIDER') {
        this.refreshProviderEntitlements();
      }
      this.toast.success(`Switched to ${targetMode === 'PROVIDER' ? 'Provider' : 'Seeker'} Mode`);
      this.router.navigate(['/home']);
    } catch {
      this.tokenStorage.setMode(targetMode);
      this.router.navigate(['/home']);
    }
  }

  signOut(): void {
    this.ws.disconnectAll();
    if (this.isAuthenticated()) {
      this.authUC.logout().subscribe({ error: () => {} });
    }
    this.tokenStorage.clearTokens();
    this.profile.set(null);
    this.favorites.set([]);
    this.notifications.set([]);
    this.conversations.set([]);
    this.subscription.set(null);
    this.checkrStatus.set(null);
    this.router.navigate(['/login']);
  }
}
