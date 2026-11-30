import { Component, input, output, computed } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';

@Component({
  selector: 'ns-job-receipt-modal',
  standalone: true,
  imports: [CurrencyPipe, DatePipe],
  templateUrl: './job-receipt-modal.component.html',
  styleUrl: './job-receipt-modal.component.css'
})
export class JobReceiptModalComponent {
  readonly title = input<string>('Service Completion');
  readonly serviceCategory = input<string | undefined>(undefined);
  readonly requestId = input<string | undefined>(undefined);
  readonly appointmentId = input<string | undefined>(undefined);
  readonly providerName = input<string | undefined>(undefined);
  readonly seekerName = input<string | undefined>(undefined);
  readonly amount = input<number>(0);
  readonly currency = input<string>('USD');
  readonly completedAt = input<string | Date | null | undefined>(undefined);
  readonly paymentMode = input<string>('IN_APP');
  readonly location = input<string | undefined>(undefined);
  readonly notes = input<string | undefined>(undefined);

  readonly closed = output<void>();

  readonly receiptNumber = computed(() => {
    const seed = this.requestId() || this.appointmentId() || String(Date.now());
    return 'NS-' + seed.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  });

  printReceipt(): void {
    window.print();
  }
}
