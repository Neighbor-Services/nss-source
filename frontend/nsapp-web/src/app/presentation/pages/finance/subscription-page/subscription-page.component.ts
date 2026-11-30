import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { PaymentUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { StripePaymentSheetConfig, SubscriptionPlan } from '../../../../core/domain/entities/models';
import { StripeModalComponent } from '../../../components/stripe-modal.component';

@Component({
  selector: 'ns-subscription-page',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, StripeModalComponent],
  templateUrl: './subscription-page.component.html',
  styleUrl: './subscription-page.component.css'
})
export class SubscriptionPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);

  readonly plans = signal<SubscriptionPlan[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly interval = signal<'month' | 'year'>('month');

  readonly checkoutSheet = signal<StripePaymentSheetConfig | null>(null);
  readonly selectedPlan = signal<SubscriptionPlan | null>(null);

  readonly visiblePlans = computed(() =>
    this.plans()
      .filter((p) => p.interval === this.interval())
      .sort((a, b) => a.displayOrder - b.displayOrder)
  );
  readonly sub = computed(() => this.session.subscription());
  readonly trial = computed(() => this.session.checkrStatus());
  readonly canStartTrial = computed(() => !this.sub()?.isActive && !this.trial()?.isInTrial && !this.trial()?.hasCheck);

  ngOnInit(): void {
    this.session.refreshProviderEntitlements();
    this.paymentUC.getSubscriptionPlans().subscribe({
      next: (list) => {
        this.plans.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('Unable to load subscription plans.');
      }
    });
  }

  startTrial(): void {
    this.busy.set(true);
    this.paymentUC.startFreeTrial().subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success('Your 30-day free Pro trial has started!');
        this.session.refreshProviderEntitlements();
      },
      error: () => {
        this.busy.set(false);
        this.toast.error('Unable to start the free trial.');
      }
    });
  }

  cancel(): void {
    if (!confirm('Cancel your subscription?')) return;
    this.busy.set(true);
    this.paymentUC.cancelSubscription().subscribe({
      next: () => {
        this.busy.set(false);
        this.session.subscription.set(null);
        this.toast.success('Subscription cancelled.');
        this.session.refreshProviderEntitlements();
      },
      error: () => {
        this.busy.set(false);
        this.toast.error('Unable to cancel the subscription.');
      }
    });
  }

  subscribeWithStripe(plan: SubscriptionPlan): void {
    if (this.isCurrent(plan)) return;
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
        this.toast.error(err?.message || 'Unable to initialize Stripe checkout. Please try again.');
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
        this.toast.success(`Congratulations! You are now subscribed to the ${plan.name} plan.`);
        this.session.refreshProviderEntitlements();
      },
      error: (err) => {
        this.busy.set(false);
        this.selectedPlan.set(null);
        this.toast.error(err?.error?.message || err?.message || 'Payment received, but failed to activate subscription. Please contact support.');
      }
    });
  }

  onStripeCancelled(): void {
    this.checkoutSheet.set(null);
    this.selectedPlan.set(null);
  }

  isCurrent(plan: SubscriptionPlan): boolean {
    const s = this.sub();
    return Boolean(s?.isActive && (s.planDetails?.id === plan.id || s.stripePlanId === plan.id));
  }
}
