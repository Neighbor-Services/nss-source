import { Component, inject, signal, input, output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PaymentUseCases } from '../../../core/usecases/domain.usecases';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'ns-refund-request-modal',
  standalone: true,
  imports: [CurrencyPipe, FormsModule],
  templateUrl: './refund-request-modal.component.html',
  styleUrl: './refund-request-modal.component.css'
})
export class RefundRequestModalComponent {
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly toast = inject(ToastService);

  readonly appointmentId = input<string | undefined>(undefined);
  readonly paymentIntentId = input<string | undefined>(undefined);
  readonly amount = input<number>(0);
  readonly currency = input<string>('USD');

  readonly submitted = output<void>();
  readonly cancelled = output<void>();

  readonly reasons = signal<string[]>([
    'Specialist Did Not Show Up',
    'Work Significantly Incomplete',
    'Accidental / Duplicate Charge',
    'Mutual Cancellation Agreed',
    'Other Service Quality Concern'
  ]);

  readonly selectedReason = signal<string>('Specialist Did Not Show Up');
  readonly additionalDetails = signal<string>('');
  readonly isSubmitting = signal(false);

  submit(): void {
    if (!this.selectedReason()) {
      this.toast.error('Please choose a reason for the refund request.');
      return;
    }

    const reasonFull = this.additionalDetails().trim()
      ? `${this.selectedReason()} — ${this.additionalDetails().trim()}`
      : this.selectedReason();

    this.isSubmitting.set(true);
    this.paymentUC
      .requestRefund({
        appointmentId: this.appointmentId(),
        paymentIntentId: this.paymentIntentId(),
        amount: this.amount() > 0 ? this.amount() : undefined,
        reason: reasonFull
      })
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          this.toast.success('Refund request submitted to administrator review.');
          this.submitted.emit();
        },
        error: (err: any) => {
          this.isSubmitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to submit refund request.');
        }
      });
  }
}
