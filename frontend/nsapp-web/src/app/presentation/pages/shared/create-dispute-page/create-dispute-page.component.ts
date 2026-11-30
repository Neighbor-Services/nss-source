import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-create-dispute-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './create-dispute-page.component.html',
  styleUrl: './create-dispute-page.component.css'
})
export class CreateDisputePageComponent implements OnInit {
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly reasons = signal<string[]>([
    'Incomplete Work',
    'Property Damage',
    'Provider No-Show',
    'Pricing Discrepancy',
    'Unprofessional Conduct',
    'Poor Quality',
    'Safety Concern',
    'Other'
  ]);

  readonly reason = signal<string>('Incomplete Work');
  readonly appointmentId = signal<string>('');
  readonly defendantId = signal<string>('');
  readonly description = signal<string>('');
  readonly evidenceFile = signal<File | undefined>(undefined);
  readonly submitting = signal(false);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.appointmentId.set(q.get('appointmentId') || '');
    this.defendantId.set(q.get('userId') || '');
    if (q.get('reason')) this.reason.set(q.get('reason')!);
  }

  onEvidence(ev: Event): void {
    this.evidenceFile.set((ev.target as HTMLInputElement).files?.[0] || undefined);
  }

  submit(): void {
    if (this.description().trim().length < 10) {
      this.toast.warning('Please provide a detailed explanation (at least 10 characters).');
      return;
    }
    this.submitting.set(true);
    this.interUC
      .createDispute(
        {
          reason: this.reason(),
          description: this.description().trim(),
          appointment: this.appointmentId().trim() || undefined,
          defendant: this.defendantId().trim() || undefined
        },
        this.evidenceFile()
      )
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.toast.success('Dispute filed with Neighbor Services Mediation.');
          this.router.navigate(['/dispute']);
        },
        error: (err) => {
          this.submitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to file dispute.');
        }
      });
  }
}
