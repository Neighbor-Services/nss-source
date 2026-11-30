import { Component, signal, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'ns-proof-of-work-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './proof-of-work-modal.component.html',
  styleUrl: './proof-of-work-modal.component.css'
})
export class ProofOfWorkModalComponent {
  readonly open = input<boolean>(false);
  readonly appointmentTitle = input<string>('Service Appointment');
  readonly close = output<void>();
  readonly complete = output<{ photos: File[]; notes: string }>();

  readonly photos = signal<File[]>([]);
  readonly notes = signal('');
  readonly certified = signal(false);
  readonly submitting = signal(false);

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const newFiles = Array.from(input.files);
      this.photos.set([...this.photos(), ...newFiles]);
    }
  }

  removePhoto(index: number): void {
    const current = this.photos();
    this.photos.set(current.filter((_, i) => i !== index));
  }

  submit(): void {
    if (!this.certified()) return;
    this.submitting.set(true);
    this.complete.emit({
      photos: this.photos(),
      notes: this.notes().trim()
    });
    this.submitting.set(false);
    this.onClose();
  }

  onClose(): void {
    this.close.emit();
  }
}
