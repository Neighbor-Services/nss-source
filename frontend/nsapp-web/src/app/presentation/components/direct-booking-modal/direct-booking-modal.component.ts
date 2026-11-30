import { Component, OnInit, inject, signal, input, output } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InteractionUseCases } from '../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../core/state/session.store';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'ns-direct-booking-modal',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule],
  templateUrl: './direct-booking-modal.component.html',
  styleUrl: './direct-booking-modal.component.css'
})
export class DirectBookingModalComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);

  readonly providerId = input<string>('');
  readonly providerName = input<string>('Specialist');
  readonly providerAvatar = input<string | undefined>(undefined);
  readonly serviceName = input<string>('Custom Service');
  readonly price = input<number>(0);
  readonly durationDays = input<number>(1);

  readonly booked = output<void>();
  readonly closed = output<void>();

  // Slot generator for the next 14 days
  readonly availableDays = signal<Date[]>([]);
  readonly timeSlots = signal<string[]>(['08:30', '09:30', '10:30', '11:30', '13:00', '14:30', '16:00', '17:30']);

  readonly selectedDayIdx = signal<number>(0);
  readonly selectedTime = signal<string>('10:30');
  readonly serviceAddress = signal<string>('');
  readonly bookingNotes = signal<string>('');
  readonly isSubmitting = signal(false);

  ngOnInit(): void {
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      this.availableDays.update(days => [...days, d]);
    }
    const myProfile = this.session.profile();
    if (myProfile?.address) {
      this.serviceAddress.set(myProfile.address);
    }
  }

  confirmBooking(): void {
    if (!this.serviceAddress().trim()) {
      this.toast.warning('Please enter the service address.');
      return;
    }

    const day = this.availableDays()[this.selectedDayIdx()];
    const [hours, minutes] = this.selectedTime().split(':').map(Number);
    const scheduled = new Date(day);
    scheduled.setHours(hours, minutes, 0, 0);

    this.isSubmitting.set(true);
    this.interUC
      .createAppointment({
        title: `${this.serviceName()} with ${this.providerName()}`,
        description: this.bookingNotes().trim() || undefined,
        seekerId: this.session.currentUserId(),
        providerId: this.providerId(),
        appointmentDate: scheduled.toISOString(),
        totalPrice: this.price(),
        status: 'PENDING',
        isFunded: false
      })
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          this.toast.success(`Booking requested with ${this.providerName()}!`);
          this.booked.emit();
        },
        error: (err: any) => {
          this.isSubmitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to submit direct booking.');
        }
      });
  }
}
