import { ApplicationConfig, inject, provideAppInitializer, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';

import {
  AuthRepository,
  ChatRepository,
  InteractionRepository,
  MarketplaceRepository,
  NotificationRepository,
  PaymentRepository,
  ProfileRepository
} from './core/repositories/contracts.repository';
import { AuthRepositoryImpl } from './data/repositories/auth.repository.impl';
import { ChatRepositoryImpl } from './data/repositories/chat.repository.impl';
import { InteractionRepositoryImpl } from './data/repositories/interaction.repository.impl';
import { MarketplaceRepositoryImpl } from './data/repositories/marketplace.repository.impl';
import { NotificationRepositoryImpl } from './data/repositories/notification.repository.impl';
import { PaymentRepositoryImpl } from './data/repositories/payment.repository.impl';
import { ProfileRepositoryImpl } from './data/repositories/profile.repository.impl';
import { authInterceptor } from './data/interceptors/auth.interceptor';
import { SessionStore } from './core/state/session.store';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' })
    ),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    { provide: AuthRepository, useClass: AuthRepositoryImpl },
    { provide: ProfileRepository, useClass: ProfileRepositoryImpl },
    { provide: MarketplaceRepository, useClass: MarketplaceRepositoryImpl },
    { provide: InteractionRepository, useClass: InteractionRepositoryImpl },
    { provide: ChatRepository, useClass: ChatRepositoryImpl },
    { provide: NotificationRepository, useClass: NotificationRepositoryImpl },
    { provide: PaymentRepository, useClass: PaymentRepositoryImpl },
    provideAppInitializer(() => {
      const session = inject(SessionStore);
      return session.bootstrapSession();
    })
  ]
};
