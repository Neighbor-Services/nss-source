import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { AuthRepository } from '../../core/repositories/contracts.repository';
import { AuthSession } from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import { mapAuthSession } from '../mappers/domain.mapper';
import { TokenStorageService } from '../../core/services/token-storage.service';

@Injectable({ providedIn: 'root' })
export class AuthRepositoryImpl extends AuthRepository {
  private readonly http = inject(HttpClient);
  private readonly tokenStorage = inject(TokenStorageService);

  login(email: string, password: string): Observable<AuthSession> {
    this.tokenStorage.saveSavedEmail(email);
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/login/`, { email, password })
      .pipe(
        map(mapAuthSession),
        tap((session) => {
          if (session.access) {
            this.tokenStorage.saveTokens(session.access, session.refresh);
          }
        })
      );
  }

  register(payload: {
    email: string;
    password: string;
    userType?: 'SEEKER' | 'PROVIDER';
    firstName?: string;
    lastName?: string;
    phone?: string;
  }): Observable<AuthSession> {
    this.tokenStorage.saveSavedEmail(payload.email);
    const body: Record<string, unknown> = {
      email: payload.email,
      password: payload.password
    };
    if (payload.userType) body['user_type'] = payload.userType;
    if (payload.firstName) body['first_name'] = payload.firstName;
    if (payload.lastName) body['last_name'] = payload.lastName;
    if (payload.phone) body['phone'] = payload.phone;

    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/register/`, body)
      .pipe(map(mapAuthSession));
  }

  verifyOtp(email: string, otpCode: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/verify-otp/`, {
        email,
        otp_code: otpCode
      })
      .pipe(map(() => true));
  }

  resendOtp(email: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/resend-otp/`, { email })
      .pipe(map(() => true));
  }

  requestPasswordReset(email: string): Observable<boolean> {
    this.tokenStorage.saveSavedEmail(email);
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/password-reset/`, { email })
      .pipe(map(() => true));
  }

  confirmPasswordReset(email: string, otpCode: string, newPassword: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/password-reset-otp-confirm/`, {
        email,
        otp_code: otpCode,
        new_password: newPassword
      })
      .pipe(map(() => true));
  }

  changePassword(oldPassword: string, newPassword: string): Observable<boolean> {
    return this.http
      .put<unknown>(`${API_CONFIG.baseUrl}/accounts/change-password/`, {
        old_password: oldPassword,
        new_password: newPassword
      })
      .pipe(map(() => true));
  }

  loginWithGoogle(payload: { idToken: string; email: string; name?: string }): Observable<AuthSession> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/login-google/`, {
        id_token: payload.idToken,
        email: payload.email,
        name: payload.name || ''
      })
      .pipe(
        map(mapAuthSession),
        tap((session) => {
          if (session.access) {
            this.tokenStorage.saveTokens(session.access, session.refresh);
          }
        })
      );
  }

  loginWithApple(payload: {
    idToken: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    name?: string;
  }): Observable<AuthSession> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/accounts/login-apple/`, {
        id_token: payload.idToken,
        email: payload.email || '',
        first_name: payload.firstName || '',
        last_name: payload.lastName || '',
        name: payload.name || ''
      })
      .pipe(
        map(mapAuthSession),
        tap((session) => {
          if (session.access) {
            this.tokenStorage.saveTokens(session.access, session.refresh);
          }
        })
      );
  }

  refreshToken(refresh: string): Observable<string> {
    return this.http
      .post<{ access?: string }>(`${API_CONFIG.baseUrl}/accounts/token/refresh/`, { refresh })
      .pipe(
        map((res) => {
          const token = String(res?.access || '');
          if (token) this.tokenStorage.saveTokens(token);
          return token;
        })
      );
  }

  exportAccountData(): Observable<Record<string, unknown>> {
    return this.http.get<Record<string, unknown>>(`${API_CONFIG.baseUrl}/accounts/export/`);
  }

  deleteAccount(): Observable<boolean> {
    return this.http.delete<unknown>(`${API_CONFIG.baseUrl}/accounts/delete-account/`).pipe(
      tap(() => this.tokenStorage.clearTokens()),
      map(() => true)
    );
  }

  logout(): Observable<boolean> {
    return this.http.post<unknown>(`${API_CONFIG.baseUrl}/accounts/logout/`, {}).pipe(
      tap(() => this.tokenStorage.clearTokens()),
      map(() => true)
    );
  }
}
