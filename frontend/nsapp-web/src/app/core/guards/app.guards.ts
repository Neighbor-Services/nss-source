import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { TokenStorageService } from '../services/token-storage.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const tokenStorage = inject(TokenStorageService);
  const router = inject(Router);
  if (tokenStorage.getAccessToken()) {
    return true;
  }
  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export const guestOrAuthGuard: CanActivateFn = () => {
  const tokenStorage = inject(TokenStorageService);
  const router = inject(Router);
  if (tokenStorage.getAccessToken() || tokenStorage.isGuest()) {
    return true;
  }
  if (!tokenStorage.hasSeenOnboarding()) {
    return router.createUrlTree(['/onboarding']);
  }
  return router.createUrlTree(['/login']);
};

export const providerRouteGuard: CanActivateFn = () => {
  const tokenStorage = inject(TokenStorageService);
  const router = inject(Router);
  if (!tokenStorage.getAccessToken() || tokenStorage.isGuest()) {
    return router.createUrlTree(['/home']);
  }
  return true;
};
