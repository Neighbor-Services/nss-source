import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';
import { SessionStore } from '../../../../core/state/session.store';

@Component({
  selector: 'ns-dispute-center-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './dispute-center-page.component.html',
  styleUrl: './dispute-center-page.component.css'
})
export class DisputeCenterPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly reasons = signal<{ label: string; icon: string }[]>([
    { label: 'No Show', icon: 'fa-user-slash' },
    { label: 'Unprofessional Behavior', icon: 'fa-triangle-exclamation' },
    { label: 'Poor Quality of Service', icon: 'fa-star-half-stroke' },
    { label: 'Payment Issue', icon: 'fa-dollar-sign' },
    { label: 'Safety Concern', icon: 'fa-shield-halved' },
    { label: 'Other', icon: 'fa-file-lines' }
  ]);

  readonly selectedReason = signal<string>('');
  readonly appointmentId = signal<string>('');
  readonly defendantId = signal<string>('');
  readonly description = signal<string>('');
  readonly evidenceFile = signal<File | undefined>(undefined);
  readonly submitting = signal(false);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.appointmentId.set(q.get('appointmentId') || '');
    this.defendantId.set(q.get('userId') || q.get('defendantId') || '');
    if (q.get('reason')) this.selectedReason.set(q.get('reason')!);
  }

  selectReason(r: string): void {
    this.selectedReason.set(r);
  }

  onEvidence(ev: Event): void {
    this.evidenceFile.set((ev.target as HTMLInputElement).files?.[0] || undefined);
  }

  submitDispute(): void {
    if (!this.selectedReason()) {
      this.toast.error('Please select a reason for the dispute.');
      return;
    }
    if (this.description().trim().length < 10) {
      this.toast.warning('Please provide a detailed description (minimum 10 characters).');
      return;
    }

    this.submitting.set(true);
    this.interUC
      .createDispute(
        {
          reason: this.selectedReason(),
          description: this.description().trim(),
          appointment: this.appointmentId().trim() || undefined,
          defendant: this.defendantId().trim() || undefined
        },
        this.evidenceFile()
      )
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.toast.success('Dispute case created successfully.');
          this.router.navigate(['/dispute']);
        },
        error: (err) => {
          this.submitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to submit dispute.');
        }
      });
  }
}
