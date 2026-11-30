import { Component, inject, signal, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProfileUseCases } from '../../../core/usecases/domain.usecases';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'ns-review-rating-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './review-rating-modal.component.html',
  styleUrl: './review-rating-modal.component.css'
})
export class ReviewRatingModalComponent {
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);

  readonly open = input<boolean>(false);
  readonly providerId = input<string>('');
  readonly providerName = input<string>('Provider');
  readonly appointmentId = input<string | undefined>(undefined);
  readonly close = output<void>();
  readonly reviewSubmitted = output<void>();

  readonly rating = signal(5);
  readonly comment = signal('');
  readonly submitting = signal(false);
  readonly selectedTags = signal<string[]>([]);

  readonly quickTags = signal<string[]>([
    'On Time',
    'High Quality',
    'Great Communication',
    'Fair Value',
    'Highly Recommended',
    'Skilled & Professional'
  ]);

  setRating(val: number): void {
    this.rating.set(val);
  }

  toggleTag(tag: string): void {
    const current = this.selectedTags();
    if (current.includes(tag)) {
      this.selectedTags.set(current.filter((t) => t !== tag));
    } else {
      this.selectedTags.set([...current, tag]);
    }
  }

  submit(): void {
    if (!this.providerId()) {
      this.toast.error('Provider ID is required to submit a review.');
      return;
    }

    const tags = this.selectedTags();
    let text = this.comment().trim();
    if (tags.length > 0) {
      const tagLine = `Highlights: ${tags.join(', ')}`;
      text = text ? `${text}\n\n${tagLine}` : tagLine;
    }

    if (!text && tags.length === 0) {
      this.toast.warning('Please select a highlight or write a short review.');
      return;
    }

    this.submitting.set(true);
    this.profileUC.addReview(this.providerId(), this.rating(), text).subscribe({
      next: () => {
        this.submitting.set(false);
        this.toast.success('Your review has been submitted successfully.');
        this.reviewSubmitted.emit();
        this.onClose();
      },
      error: (err) => {
        this.submitting.set(false);
        this.toast.error(err?.error?.message || 'Could not submit your review. Please try again.');
      }
    });
  }

  onClose(): void {
    this.close.emit();
  }
}
