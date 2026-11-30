import { Component, OnInit, signal, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ServiceRequestItem } from '../../../core/domain/entities/models';

@Component({
  selector: 'ns-provider-accept-consent-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './provider-accept-consent-modal.component.html',
  styleUrl: './provider-accept-consent-modal.component.css'
})
export class ProviderAcceptConsentModalComponent implements OnInit {
  readonly open = input<boolean>(false);
  readonly request = input<ServiceRequestItem | null>(null);
  readonly close = output<void>();
  readonly confirm = output<string>();

  readonly selectedDate = signal('');
  readonly selectedTime = signal('10:00');
  readonly agreedToTerms = signal(true);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    // Default to tomorrow 10:00 AM
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    this.selectedDate.set(`${yyyy}-${mm}-${dd}`);
  }

  handleConfirm(): void {
    if (!this.selectedDate() || !this.selectedTime()) {
      this.errorMessage.set('Please select appointment date and time.');
      return;
    }

    const scheduled = new Date(`${this.selectedDate()}T${this.selectedTime()}:00`);
    if (scheduled.getTime() <= Date.now()) {
      this.errorMessage.set('Scheduled time must be in the future.');
      return;
    }

    this.confirm.emit(scheduled.toISOString());
    this.onClose();
  }

  onClose(): void {
    this.close.emit();
  }
}
