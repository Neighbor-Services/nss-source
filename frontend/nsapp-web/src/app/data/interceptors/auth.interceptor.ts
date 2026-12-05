import {
  HttpBackend,
  HttpClient,
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, switchMap, throwError } from 'rxjs';
import { API_CONFIG } from '../datasources/api.config';
import { TokenStorageService } from '../../core/services/token-storage.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const tokenStorage = inject(TokenStorageService);
  const router = inject(Router);
  const httpBackend = inject(HttpBackend);

  const token = tokenStorage.getAccessToken();
  const isAuthBypassEndpoint =
    req.url.includes('/accounts/login/') ||
    req.url.includes('/accounts/register/') ||
    req.url.includes('/accounts/verify-otp/') ||
    req.url.includes('/accounts/resend-otp/') ||
    req.url.includes('/accounts/password-reset') ||
    req.url.includes('/accounts/token/refresh/');

  let authReq = req;
  if (token && !isAuthBypassEndpoint) {
    authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      const body = error.error;
      if (
        error.status === 403 &&
        body &&
        typeof body === 'object' &&
        (body.code === 'ACCOUNT_SUSPENDED' || body.suspension_reason)
      ) {
        const reason = String(body.suspension_reason || body.message || 'Account suspended by administration.');
        const supportEmail = String(body.support_email || 'support@neighborservices.app');
        tokenStorage.clearTokens();
        router.navigate(['/account-suspended'], {
          queryParams: { reason, supportEmail }
        });
        return throwError(() => error);
      }

      const refresh = tokenStorage.getRefreshToken();
      if (error.status === 401 && !isAuthBypassEndpoint && refresh) {
        const rawHttp = new HttpClient(httpBackend);
        return rawHttp
          .post<{ access?: string }>(`${API_CONFIG.baseUrl}/accounts/token/refresh/`, { refresh })
          .pipe(
            map((res) => {
              if (!res?.access) {
                throw new Error('Refresh failed');
              }
              tokenStorage.saveTokens(res.access);
              return res.access;
            }),
            switchMap((newAccess) =>
              next(
                req.clone({
                  setHeaders: {
                    Authorization: `Bearer ${newAccess}`
                  }
                })
              )
            ),
            catchError((refreshErr) => {
              tokenStorage.clearTokens();
              router.navigate(['/login']);
              return throwError(() => refreshErr);
            })
          );
      }

      return throwError(() => error);
    })
  );
};
