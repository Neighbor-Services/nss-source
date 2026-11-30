import { LogoutModalComponent } from '../components/logout-modal/logout-modal.component';
import { RoleSwitchModalComponent } from '../components/role-switch-modal/role-switch-modal.component';
import { SoundEffectService } from '../../core/services/sound-effect.service';
import { SubscribeModalComponent } from '../components/subscribe-modal/subscribe-modal.component';
import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CurrencyPipe } from '@angular/common';
import { SessionStore } from '../../core/state/session.store';
import { ThemeService } from '../../core/services/theme.service';
import { MarketplaceUseCases } from '../../core/usecases/domain.usecases';
import { ToastService } from '../../core/services/toast.service';
import { FlashDispatchModalComponent } from '../components/flash-dispatch-modal.component';

@Component({
  selector: 'ns-app-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    CurrencyPipe,
    FlashDispatchModalComponent,
    SubscribeModalComponent,
    LogoutModalComponent,
    RoleSwitchModalComponent
  ],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.css'})
export class AppShellComponent {
  readonly session = inject(SessionStore);
  readonly themeService = inject(ThemeService);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly toast = inject(ToastService);
  private readonly sound = inject(SoundEffectService);
  private readonly router = inject(Router);

  readonly mobileDrawerOpen = signal(false);
  readonly showSosModal = signal(false);
  readonly showProUpgradeModal = signal(false);
  readonly showLogoutModal = signal(false);
  readonly showRoleSwitchModal = signal(false);
  readonly targetSwitchRole = signal<'SEEKER' | 'PROVIDER'>('SEEKER');

  promptRoleSwitch(target: 'SEEKER' | 'PROVIDER'): void {
    this.targetSwitchRole.set(target);
    this.showRoleSwitchModal.set(true);
  }

  goProfile(): void {
    this.mobileDrawerOpen.set(false);
    if (this.session.isGuest()) {
      this.router.navigate(['/login']);
    } else {
      this.router.navigate(['/profile']);
    }
  }

  acceptIncomingSos(dispatchId: string): void {
    this.marketUC.acceptFlashDispatch(dispatchId).subscribe({
      next: (res) => {
        this.sound.stopEmergencyAlert();
        this.session.incomingFlashDispatch.set(null);
        this.toast.success('Emergency SOS accepted! Navigate to client now.');
        if (res.appointment?.id) {
          this.router.navigate(['/provider-on-the-way', res.appointment.id]);
        } else {
          this.router.navigate(['/provider-appointments']);
        }
      },
      error: (err) => {
        this.toast.error(err?.error?.message || 'Unable to accept SOS dispatch.');
        this.sound.stopEmergencyAlert();
        this.session.incomingFlashDispatch.set(null);
      }
    });
  }
}
