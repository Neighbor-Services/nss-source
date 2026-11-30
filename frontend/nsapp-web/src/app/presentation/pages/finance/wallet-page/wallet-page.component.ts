import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PaymentUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { RefundRequestItem, StripePaymentSheetConfig, Wallet, WalletTransaction } from '../../../../core/domain/entities/models';
import { StripeModalComponent } from '../../../components/stripe-modal.component';

@Component({
  selector: 'ns-wallet-page',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, StripeModalComponent],
  templateUrl: './wallet-page.component.html',
  styleUrl: './wallet-page.component.css'
})
export class WalletPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly toast = inject(ToastService);

  readonly wallet = signal<Wallet | null>(null);
  readonly transactions = signal<WalletTransaction[]>([]);
  readonly refunds = signal<RefundRequestItem[]>([]);
  readonly loading = signal(true);
  readonly connectReady = signal(false);
  readonly busy = signal(false);

  readonly showPayout = signal(false);
  readonly payoutAmount = signal<number | null>(null);
  readonly showTopUp = signal(false);
  readonly topUpAmount = signal<number | null>(null);
  readonly paymentConfig = signal<StripePaymentSheetConfig | null>(null);
  readonly paymentAmount = signal(0);

  readonly balance = computed(() => this.wallet()?.balance ?? 0);
  readonly currency = computed(() => this.wallet()?.currency || 'USD');

  ngOnInit(): void {
    this.reload();
    if (this.session.isProviderMode()) {
      this.paymentUC.getOnboardingStatus().subscribe({
        next: (ok) => this.connectReady.set(ok),
        error: () => this.connectReady.set(false)
      });
    }
    this.paymentUC.getMyRefundRequests().subscribe({
      next: (list) => this.refunds.set(list),
      error: () => this.refunds.set([])
    });
  }

  reload(): void {
    this.loading.set(true);
    this.paymentUC.getMyWallet().subscribe({
      next: (w) => {
        this.wallet.set(w);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('Unable to load your wallet.');
      }
    });
    this.paymentUC.getTransactions(50, 0).subscribe({
      next: (list) => this.transactions.set(list),
      error: () => this.transactions.set([])
    });
  }

  isCredit(t: WalletTransaction): boolean {
    return t.amount >= 0 && !/PAYOUT|WITHDRAW|DEBIT|FEE/i.test(t.transactionType);
  }

  requestPayout(): void {
    const amount = Number(this.payoutAmount());
    if (!amount || amount <= 0) {
      this.toast.warning('Enter a valid payout amount.');
      return;
    }
    if (amount > this.balance()) {
      this.toast.warning('Amount exceeds your available balance.');
      return;
    }
    this.busy.set(true);
    this.paymentUC.requestPayout(amount).subscribe({
      next: () => {
        this.busy.set(false);
        this.showPayout.set(false);
        this.payoutAmount.set(null);
        this.toast.success('Payout requested.');
        this.reload();
      },
      error: () => {
        this.busy.set(false);
        this.toast.error('Payout request failed.');
      }
    });
  }

  startTopUp(): void {
    const amount = Number(this.topUpAmount());
    if (!amount || amount <= 0) {
      this.toast.warning('Enter a valid amount.');
      return;
    }
    this.busy.set(true);
    this.paymentUC.createPaymentSheet(amount).subscribe({
      next: (cfg) => {
        this.busy.set(false);
        this.paymentAmount.set(amount);
        this.paymentConfig.set(cfg);
        this.showTopUp.set(false);
      },
      error: () => {
        this.busy.set(false);
        this.toast.error('Unable to start the payment.');
      }
    });
  }

  onPaid(): void {
    this.paymentConfig.set(null);
    this.topUpAmount.set(null);
    this.toast.success('Payment successful. Your wallet will update shortly.');
    setTimeout(() => this.reload(), 2000);
  }

  connectOnboard(): void {
    this.busy.set(true);
    this.paymentUC.startStripeConnectOnboarding().subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.url) window.open(res.url, '_blank', 'noopener');
      },
      error: () => {
        this.busy.set(false);
        this.toast.error('Unable to start Stripe onboarding.');
      }
    });
  }

  openStripeDashboard(): void {
    this.paymentUC.getStripeDashboardUrl().subscribe({
      next: (url) => url && window.open(url, '_blank', 'noopener'),
      error: () => this.toast.error('Unable to open the Stripe dashboard.')
    });
  }
}
