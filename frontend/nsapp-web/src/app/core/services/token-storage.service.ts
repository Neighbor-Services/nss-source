import { Injectable, signal } from '@angular/core';

const ACCESS_KEY = 'ns_access_token';
const REFRESH_KEY = 'ns_refresh_token';
const EMAIL_KEY = 'ns_user_email';
const GUEST_KEY = 'ns_is_guest';
const ONBOARDED_KEY = 'ns_has_seen_onboarding_v1';
const MODE_KEY = 'ns_dashboard_mode'; // 'PROVIDER' | 'SEEKER'

@Injectable({ providedIn: 'root' })
export class TokenStorageService {
  readonly accessToken = signal<string>(this.read(ACCESS_KEY));
  readonly isGuest = signal<boolean>(this.read(GUEST_KEY) === 'true' && !this.read(ACCESS_KEY));
  readonly hasSeenOnboarding = signal<boolean>(this.read(ONBOARDED_KEY) === 'true');
  readonly activeMode = signal<'SEEKER' | 'PROVIDER'>(
    this.read(MODE_KEY) === 'PROVIDER' ? 'PROVIDER' : 'SEEKER'
  );

  private read(key: string): string {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(key) || '';
  }

  private write(key: string, value: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  }

  private remove(key: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  }

  getAccessToken(): string {
    return this.accessToken();
  }

  getRefreshToken(): string {
    return this.read(REFRESH_KEY);
  }

  getSavedEmail(): string {
    return this.read(EMAIL_KEY);
  }

  saveSavedEmail(email: string): void {
    this.write(EMAIL_KEY, email.trim());
  }

  saveTokens(access: string, refresh?: string): void {
    this.write(ACCESS_KEY, access);
    this.accessToken.set(access);
    if (refresh) {
      this.write(REFRESH_KEY, refresh);
    }
    this.remove(GUEST_KEY);
    this.isGuest.set(false);
  }

  enableGuestMode(): void {
    this.clearTokens();
    this.write(GUEST_KEY, 'true');
    this.isGuest.set(true);
    this.setMode('SEEKER');
  }

  markOnboardingSeen(): void {
    this.write(ONBOARDED_KEY, 'true');
    this.hasSeenOnboarding.set(true);
  }

  setMode(mode: 'SEEKER' | 'PROVIDER'): void {
    this.write(MODE_KEY, mode);
    this.activeMode.set(mode);
  }

  clearTokens(): void {
    this.remove(ACCESS_KEY);
    this.remove(REFRESH_KEY);
    this.remove(GUEST_KEY);
    this.remove(MODE_KEY);
    this.accessToken.set('');
    this.isGuest.set(false);
    this.activeMode.set('SEEKER');
  }

  isTokenValidLocally(): boolean {
    const token = this.accessToken();
    if (!token) return false;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return false;
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64));
      if (!payload?.exp) return false;
      const expMs = Number(payload.exp) * 1000;
      return Date.now() < expMs - 30_000;
    } catch {
      return false;
    }
  }

  extractUserIdFromToken(): string {
    const token = this.accessToken();
    if (!token) return '';
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return '';
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64));
      return String(payload?.user_id || payload?.sub || '');
    } catch {
      return '';
    }
  }
}
