import { LocalizationService, AppLanguage } from '../../../../core/services/locale/localization.service';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthUseCases, PaymentUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ThemeService } from '../../../../core/services/theme.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-settings-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.css'
})
export class SettingsPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  readonly themeService = inject(ThemeService);
  readonly loc = inject(LocalizationService);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly authUC = inject(AuthUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly radius = signal<number>(25);
  readonly distanceUnit = signal<'MILES' | 'KM'>('MILES');
  readonly paymentMode = signal<'IN_APP' | 'ON_SITE'>('IN_APP');
  readonly emailNotifs = signal<boolean>(true);
  readonly pushNotifs = signal<boolean>(true);
  readonly confirmDelete = signal(false);

  ngOnInit(): void {
    const p = this.session.profile();
    if (p) {
      this.radius.set(p.searchRadiusKm || 25);
      this.distanceUnit.set(p.distanceUnit || 'MILES');
      this.paymentMode.set(p.preferredPaymentMode || 'ON_SITE');
      this.emailNotifs.set(p.emailNotificationsEnabled);
      this.pushNotifs.set(p.pushNotificationsEnabled);
    }
  }

  setLanguage(lang: AppLanguage): void {
    this.loc.setLanguage(lang);
    const msgs: Record<AppLanguage, string> = {
      en: 'Language switched to English.',
      es: 'Idioma cambiado a Español.',
      fr: 'Langue changée en Français.'
    };
    this.toast.success(msgs[lang] || msgs.en);
  }

  saveDiscovery(): void {
    this.profileUC
      .updateProfile({ searchRadiusKm: Number(this.radius()), distanceUnit: this.distanceUnit() })
      .subscribe({
        next: (p) => {
          this.session.profile.set(p);
          this.toast.success('Discovery preferences saved.');
        }
      });
  }

  setPaymentMode(mode: 'IN_APP' | 'ON_SITE'): void {
    this.paymentMode.set(mode);
    this.profileUC.updateProfile({ preferredPaymentMode: mode }).subscribe({
      next: (p) => {
        this.session.profile.set(p);
        this.toast.success(`Payment mode updated to ${mode === 'IN_APP' ? 'In-App' : 'On-Site'}.`);
      }
    });
  }

  saveNotifPrefs(): void {
    this.profileUC
      .updateNotificationPreferences({
        emailNotificationsEnabled: this.emailNotifs(),
        pushNotificationsEnabled: this.pushNotifs()
      })
      .subscribe({
        next: () => this.toast.success('Notification preferences updated.')
      });
  }

  connectStripe(): void {
    this.paymentUC.startStripeConnectOnboarding().subscribe({
      next: ({ url }) => {
        if (url) window.open(url, '_blank', 'noopener');
      },
      error: (err) => this.toast.error(err?.error?.message || 'Unable to start Stripe Connect onboarding.')
    });
  }

  exportGdpr(): void {
    this.authUC.exportAccountData().subscribe({
      next: (data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `neighbor-services-export-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.toast.error('Failed to export account data.')
    });
  }

  deleteMyAccount(): void {
    this.authUC.deleteAccount().subscribe({
      next: () => {
        this.confirmDelete.set(false);
        this.toast.info('Your account has been permanently deleted.');
        this.router.navigate(['/login']);
      },
      error: (err) => this.toast.error(err?.error?.message || 'Account deletion failed.')
    });
  }
}
