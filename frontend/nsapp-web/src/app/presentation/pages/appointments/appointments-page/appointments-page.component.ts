import { SoundEffectService } from '../../../../core/services/sound-effect.service';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InteractionUseCases, PaymentUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { AppointmentItem, StripePaymentSheetConfig } from '../../../../core/domain/entities/models';
import { StripeModalComponent } from '../../../components/stripe-modal.component';
import { JobReceiptModalComponent } from '../../../components/job-receipt-modal/job-receipt-modal.component';
import { RefundRequestModalComponent } from '../../../components/refund-request-modal/refund-request-modal.component';
import { ProofOfWorkModalComponent } from '../../../components/proof-of-work-modal/proof-of-work-modal.component';
import { ReviewRatingModalComponent } from '../../../components/review-rating-modal/review-rating-modal.component';

@Component({
  selector: 'ns-appointments-page',
  standalone: true,
  imports: [
    FormsModule,
    CurrencyPipe,
    DatePipe,
    RouterLink,
    StripeModalComponent,
    JobReceiptModalComponent,
    RefundRequestModalComponent,
    ProofOfWorkModalComponent,
    ReviewRatingModalComponent
  ],
  templateUrl: './appointments-page.component.html',
  styleUrl: './appointments-page.component.css'
})
export class AppointmentsManagerPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly interUC = inject(InteractionUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);
  private readonly sound = inject(SoundEffectService);
  private readonly route = inject(ActivatedRoute);

  readonly isProviderView = signal(false);
  readonly viewMode = signal<'list' | 'calendar'>('list');
  readonly statusFilter = signal<string>('ALL');
  readonly selectedDayIso = signal<string>('');
  readonly calendarCursor = signal<Date>(new Date());

  readonly loading = signal(true);
  readonly appointments = signal<AppointmentItem[]>([]);
  readonly receiptItem = signal<AppointmentItem | null>(null);
  readonly tipTarget = signal<AppointmentItem | null>(null);
  readonly refundTarget = signal<AppointmentItem | null>(null);
  readonly escrowSheet = signal<{ config: StripePaymentSheetConfig; amount: number } | null>(null);
  readonly proofTarget = signal<AppointmentItem | null>(null);
  readonly reviewTarget = signal<AppointmentItem | null>(null);

  readonly pinInputs = signal<Record<string, string>>({});
  readonly tipAmount = signal<number>(10);
  readonly refundAmount = signal<number>(0);
  readonly refundReason = signal<string>('');

  readonly currentMonthLabel = computed(() =>
    this.calendarCursor().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  );

  readonly calendarCells = computed(() => {
    const cur = this.calendarCursor();
    const year = cur.getFullYear();
    const month = cur.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const cells: { key: string; day: number; iso: string; inMonth: boolean; count: number }[] = [];

    const counts: Record<string, number> = {};
    for (const a of this.appointments()) {
      if (a.appointment.appointmentDate) {
        const iso = a.appointment.appointmentDate.slice(0, 10);
        counts[iso] = (counts[iso] || 0) + 1;
      }
    }

    for (let i = 0; i < 42; i++) {
      const d = new Date(year, month, 1 - startOffset + i);
      const iso = d.toISOString().slice(0, 10);
      cells.push({
        key: `${iso}_${i}`,
        day: d.getDate(),
        iso,
        inMonth: d.getMonth() === month,
        count: counts[iso] || 0
      });
    }
    return cells;
  });

  readonly filteredAppointments = computed(() => {
    const st = this.statusFilter();
    const day = this.selectedDayIso();
    return this.appointments().filter(({ appointment }) => {
      if (day && !(appointment.appointmentDate || '').startsWith(day)) return false;
      if (st === 'UPCOMING') return appointment.status === 'SCHEDULED' || appointment.status === 'ARRIVED';
      if (st === 'IN_PROGRESS') return appointment.status === 'IN_PROGRESS';
      if (st === 'COMPLETED') return appointment.status === 'COMPLETED';
      if (st === 'CANCELLED') return appointment.status === 'CANCELLED';
      return true;
    });
  });

  ngOnInit(): void {
    const path = this.route.snapshot.routeConfig?.path || '';
    if (path.includes('calendar') || path === 'seeker-appointments') {
      this.viewMode.set('calendar');
    }
    const providerRoute = path.startsWith('provider-') || this.session.isProviderMode();
    this.isProviderView.set(providerRoute);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    const role = this.isProviderView() ? 'provider' : 'ALL';
    this.interUC.getAppointments(role).subscribe({
      next: (rows) => {
        this.appointments.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  shiftMonth(delta: number): void {
    const cur = this.calendarCursor();
    this.calendarCursor.set(new Date(cur.getFullYear(), cur.getMonth() + delta, 1));
  }

  badgeClass(status: string): string {
    switch (status) {
      case 'COMPLETED': return 'ns-badge-success';
      case 'IN_PROGRESS': return 'ns-badge-info';
      case 'CANCELLED': return 'ns-badge-danger';
      default: return 'ns-badge-primary';
    }
  }

  verifyPin(id: string): void {
    const code = (this.pinInputs()[id] || '').trim();
    if (code.length < 4) {
      this.toast.warning('Enter the 4-digit PIN from your client.');
      return;
    }
    this.interUC.verifyArrivalCode(id, code).subscribe({
      next: () => {
        this.sound.playSuccessVerificationSound();
        this.toast.success('Arrival PIN verified! Job is now IN PROGRESS.');
        this.load();
      },
      error: (err) => {
        this.sound.playInvalidCodeAlertSound();
        this.toast.error(err?.error?.message || 'Incorrect 4-digit PIN.');
      }
    });
  }

  markArrived(id: string): void {
    this.interUC.notifyArrived(id).subscribe({
      next: () => {
        this.toast.success('Client notified that you have arrived!');
        this.load();
      },
      error: () => this.toast.error('Failed to notify arrival.')
    });
  }

  onPinChange(id: string, val: string): void {
    this.pinInputs.update((p) => ({ ...p, [id]: val }));
  }

  openFundEscrow(item: AppointmentItem): void {
    const id = item.appointment.id!;
    const amount = item.appointment.totalPrice || 100;
    this.paymentUC.fundAppointment(id, amount).subscribe({
      next: (config) => this.escrowSheet.set({ config, amount }),
      error: (err) => this.toast.error(err?.error?.message || err?.error?.error || 'Unable to initialize Stripe payment.')
    });
  }

  onEscrowPaid(): void {
    this.escrowSheet.set(null);
    this.toast.success('Payment confirmed! Funds transferred to provider.');
    this.load();
  }

  completeBooking(item: AppointmentItem): void {
    if (item.role === 'provider') {
      this.proofTarget.set(item);
      return;
    }
    this.executeCompletion(item);
  }

  handleProofCompleted(item: AppointmentItem, event: { photos: File[]; notes: string }): void {
    this.proofTarget.set(null);
    this.executeCompletion(item);
  }

  private executeCompletion(item: AppointmentItem): void {
    this.interUC.completeAppointment(item.appointment.id!, item.appointment.totalPrice).subscribe({
      next: (res) => {
        this.toast.success(
          res.fundsReleased > 0
            ? `Job completed! $${res.fundsReleased.toFixed(2)} released to provider wallet.`
            : 'Appointment marked completed!'
        );
        this.load();
        if (item.role === 'seeker') {
          this.reviewTarget.set(item);
        }
      },
      error: (err) => this.toast.error(err?.error?.message || 'Unable to complete appointment.')
    });
  }

  cancelBooking(id: string): void {
    this.interUC.cancelAppointment(id).subscribe({
      next: () => {
        this.toast.info('Appointment cancelled.');
        this.load();
      },
      error: () => this.toast.error('Unable to cancel appointment.')
    });
  }

  submitTip(item: AppointmentItem): void {
    const providerId = item.appointment.providerId || item.counterpart?.userId || '';
    if (!providerId || this.tipAmount() <= 0) return;
    this.paymentUC.tipProvider(providerId, item.appointment.id!, Number(this.tipAmount())).subscribe({
      next: () => {
        this.tipTarget.set(null);
        this.toast.success('Tip sent! Thank you for supporting local pros.');
      },
      error: (err) => this.toast.error(err?.error?.message || 'Unable to process tip.')
    });
  }

  submitRefund(item: AppointmentItem): void {
    if (!this.refundReason().trim()) {
      this.toast.warning('Please enter a refund reason.');
      return;
    }
    this.paymentUC
      .requestRefund({
        appointmentId: item.appointment.id,
        paymentIntentId: item.appointment.paymentIntentId,
        amount: this.refundAmount() > 0 ? this.refundAmount() : item.appointment.totalPrice,
        reason: this.refundReason().trim()
      })
      .subscribe({
        next: () => {
          this.refundTarget.set(null);
          this.refundReason.set('');
          this.toast.success('Refund request submitted for review.');
        },
        error: (err) => this.toast.error(err?.error?.message || 'Failed to submit refund request.')
      });
  }
}
