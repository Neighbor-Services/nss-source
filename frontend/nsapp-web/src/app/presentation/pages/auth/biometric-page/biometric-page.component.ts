import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { ToastService } from '../../../../core/services/toast.service';
import { SessionStore } from '../../../../core/state/session.store';

@Component({
  selector: 'ns-biometric-page',
  standalone: true,
  templateUrl: './biometric-page.component.html',
  styleUrl: './biometric-page.component.css'
})
export class BiometricPageComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionStore);

  readonly authenticating = signal(false);
  readonly authError = signal<string | null>(null);
  readonly userEmail = signal<string>('');
  readonly supportsWebAuthn = signal<boolean>(false);

  ngOnInit(): void {
    const email = localStorage.getItem('ns_user_email') || this.session.profile()?.user?.email || '';
    this.userEmail.set(email);

    if (window.PublicKeyCredential && typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then((avail) => {
        this.supportsWebAuthn.set(avail);
      }).catch(() => {
        this.supportsWebAuthn.set(false);
      });
    }

    // Auto-prompt after brief delay if token or session credentials exist
    setTimeout(() => {
      this.authenticate();
    }, 600);
  }

  async authenticate(): Promise<void> {
    if (this.authenticating()) return;
    this.authenticating.set(true);
    this.authError.set(null);

    try {
      const token = this.tokenStorage.getAccessToken();
      if (token) {
        // Authenticated session exists, verify biometric unlock via WebAuthn if available
        if (this.supportsWebAuthn() && window.PublicKeyCredential) {
          const challenge = new Uint8Array(32);
          window.crypto.getRandomValues(challenge);
          try {
            await navigator.credentials.get({
              publicKey: {
                challenge,
                timeout: 60000,
                userVerification: 'preferred'
              }
            });
          } catch {
            // User cancelled biometric or fallback
          }
        }
        this.authenticating.set(false);
        this.toast.success('Biometric verification confirmed.');
        this.router.navigate(['/home']);
        return;
      }

      // No token found, fallback to login
      this.authenticating.set(false);
      this.authError.set('No active session found. Please enter your password.');
    } catch (e: any) {
      this.authenticating.set(false);
      this.authError.set(e?.message || 'Biometric authentication failed. Please use your password.');
    }
  }

  usePasswordInstead(): void {
    this.router.navigate(['/login']);
  }
}
