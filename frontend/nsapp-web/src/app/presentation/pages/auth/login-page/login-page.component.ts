import { AfterViewInit, Component, ElementRef, viewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { GoogleAuthService, GoogleIdentity } from '../../../../core/services/google-auth.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-login-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css'
})
export class LoginPageComponent implements AfterViewInit {
  private readonly google = inject(GoogleAuthService);
  readonly googleBtn = viewChild<ElementRef<HTMLDivElement>>('googleBtn');
  readonly googleEnabled = signal(this.google.isConfigured);

  private readonly authUC = inject(AuthUseCases);
  private readonly session = inject(SessionStore);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly email = signal<string>(this.tokenStorage.getSavedEmail());
  readonly password = signal<string>('');
  readonly showPw = signal(false);
  readonly loading = signal(false);
  readonly errorMsg = signal('');
  readonly unverifiedEmail = signal(false);

  ngAfterViewInit(): void {
    const el = this.googleBtn()?.nativeElement;
    if (el) {
      this.google
        .renderButton(el, (id) => this.loginWithGoogle(id))
        .catch(() => this.toast.error('Google Sign-In is unavailable.'));
    }
  }

  private loginWithGoogle(id: GoogleIdentity): void {
    this.loading.set(true);
    this.authUC.loginWithGoogle({ idToken: id.idToken, email: id.email, name: id.name }).subscribe({
      next: async (authSession) => {
        this.loading.set(false);
        await this.finishLogin(authSession.profile || null);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(String(err?.error?.message || err?.error?.error || 'Google sign-in failed.'));
      }
    });
  }

  private async finishLogin(fallbackProfile: any): Promise<void> {
    await this.session.bootstrapSession();
    const profile = this.session.profile() || fallbackProfile;
    this.toast.success('Signed in successfully!');
    if (!this.session.isProfileComplete(profile)) {
      this.router.navigate(['/add-profile']);
      return;
    }
    if (profile?.userType === 'PROVIDER' && profile.catalogServiceIds.length === 0) {
      this.router.navigate(['/choose-services']);
      return;
    }
    this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('returnUrl') || '/home');
  }

  async submitLogin(): Promise<void> {
    if (!this.email().trim() || !this.password()) return;
    this.loading.set(true);
    this.errorMsg.set('');
    this.unverifiedEmail.set(false);

    this.authUC.login(this.email().trim(), this.password()).subscribe({
      next: async (authSession) => {
        this.loading.set(false);
        await this.session.bootstrapSession();
        const profile = this.session.profile() || authSession.profile || null;
        this.toast.success('Signed in successfully!');

        if (!this.session.isProfileComplete(profile)) {
          this.router.navigate(['/add-profile']);
          return;
        }
        if (profile?.userType === 'PROVIDER' && profile.catalogServiceIds.length === 0) {
          this.router.navigate(['/choose-services']);
          return;
        }
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/home';
        this.router.navigateByUrl(returnUrl);
      },
      error: (err) => {
        this.loading.set(false);
        const body = err?.error;
        const msg = String(body?.message || body?.errors || body?.error || body?.detail || 'Invalid credentials.');
        this.errorMsg.set(msg);
        if (msg.toLowerCase().includes('verify your email') || msg.toLowerCase().includes('not verified')) {
          this.unverifiedEmail.set(true);
        }
      }
    });
  }

  goVerifyOtp(): void {
    this.authUC.resendOtp(this.email().trim()).subscribe({ error: () => {} });
    this.router.navigate(['/otp'], { queryParams: { email: this.email().trim() } });
  }

  continueAsGuest(): void {
    this.tokenStorage.enableGuestMode();
    this.router.navigate(['/home']);
  }
}
