import { Component, OnInit, inject, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyPipe } from '@angular/common';
import { PaymentUseCases } from '../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../core/state/session.store';
import { ToastService } from '../../../core/services/toast.service';
import { StripePaymentSheetConfig, SubscriptionPlan } from '../../../core/domain/entities/models';
import { StripeModalComponent } from '../stripe-modal.component';

@Component({
  selector: 'ns-subscribe-modal',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, StripeModalComponent],
  templateUrl: './subscribe-modal.component.html',
  styleUrl: './subscribe-modal.component.css'
})
export class SubscribeModalComponent implements OnInit {
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);

  readonly closed = output<void>();

  readonly plans = signal<SubscriptionPlan[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly checkoutSheet = signal<StripePaymentSheetConfig | null>(null);
  readonly selectedPlan = signal<SubscriptionPlan | null>(null);

  ngOnInit(): void {
    this.paymentUC.getSubscriptionPlans().subscribe({
      next: (list) => {
        this.plans.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  closeModal(): void {
    this.closed.emit();
  }

  subscribe(plan: SubscriptionPlan): void {
    this.busy.set(true);
    this.selectedPlan.set(plan);

    this.paymentUC.createSubscriptionPaymentSheet(plan.id).subscribe({
      next: (sheet) => {
        this.busy.set(false);
        this.checkoutSheet.set(sheet);
      },
      error: (err) => {
        this.busy.set(false);
        this.selectedPlan.set(null);
        this.toast.error(err?.message || 'Unable to open checkout form.');
      }
    });
  }

  onStripePaid(paymentIntentId: string): void {
    const plan = this.selectedPlan();
    if (!plan) return;

    this.busy.set(true);
    this.checkoutSheet.set(null);

    this.paymentUC.confirmStripeSubscription({
      paymentIntentId,
      planId: plan.id
    }).subscribe({
      next: (updatedSub) => {
        this.busy.set(false);
        this.session.subscription.set(updatedSub);
        this.selectedPlan.set(null);
        this.toast.success(`Success! You have unlocked Pro with the ${plan.name} plan.`);
        this.session.refreshProviderEntitlements();
        this.closeModal();
      },
      error: (err) => {
        this.busy.set(false);
        this.selectedPlan.set(null);
        this.toast.error(err?.error?.message || err?.message || 'Payment received, but activation failed.');
      }
    });
  }

  onStripeCancelled(): void {
    this.checkoutSheet.set(null);
    this.selectedPlan.set(null);
  }
}
