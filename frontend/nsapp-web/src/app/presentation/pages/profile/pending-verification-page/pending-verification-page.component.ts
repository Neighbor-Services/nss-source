import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PaymentUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { CheckrBackgroundStatus, StripePaymentSheetConfig } from '../../../../core/domain/entities/models';
import { StripeModalComponent } from '../../../components/stripe-modal.component';

@Component({
  selector: 'ns-pending-verification-page',
  standalone: true,
  imports: [RouterLink, StripeModalComponent],
  templateUrl: './pending-verification-page.component.html',
  styleUrl: './pending-verification-page.component.css'
})
export class PendingVerificationPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly toast = inject(ToastService);

  readonly checkStatus = signal<CheckrBackgroundStatus | null>(null);
  readonly paymentMode = signal<string>('NATIVE_CHECKR');
  readonly initiating = signal(false);
  readonly stripeSheet = signal<StripePaymentSheetConfig | null>(null);

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.session.refreshProfile();
    this.profileUC.getBackgroundCheckConfig().subscribe({
      next: (cfg) => this.paymentMode.set(cfg.paymentMode),
      error: () => {}
    });
    this.profileUC.getMyBackgroundCheck().subscribe({
      next: (chk) => {
        this.checkStatus.set(chk);
        this.session.checkrStatus.set(chk);
      },
      error: () => {}
    });
  }

  startCheckr(): void {
    if (this.paymentMode() !== 'NATIVE_CHECKR') {
      this.initiating.set(true);
      this.paymentUC.fundBackgroundCheck().subscribe({
        next: (sheet) => {
          this.initiating.set(false);
          this.stripeSheet.set(sheet);
        },
        error: () => {
          this.launchCheckrDirectly();
        }
      });
      return;
    }
    this.launchCheckrDirectly();
  }

  onBgCheckPaid(paymentIntentId: string): void {
    this.stripeSheet.set(null);
    this.launchCheckrDirectly(paymentIntentId);
  }

  private launchCheckrDirectly(paymentIntentId?: string): void {
    this.initiating.set(true);
    this.profileUC.initiateBackgroundCheck(paymentIntentId).subscribe({
      next: (res) => {
        this.initiating.set(false);
        this.refresh();
        if (res.invitationUrl) {
          window.open(res.invitationUrl, '_blank', 'noopener');
        }
        this.toast.success('Checkr invitation created!');
      },
      error: (err) => {
        this.initiating.set(false);
        this.toast.error(err?.error?.message || 'Unable to initiate background check.');
      }
    });
  }
}
