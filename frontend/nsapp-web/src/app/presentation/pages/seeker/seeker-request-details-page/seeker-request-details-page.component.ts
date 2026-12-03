import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases, PaymentUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { ProposalAcceptance, ServiceRequestItem, StripePaymentSheetConfig } from '../../../../core/domain/entities/models';
import { StripeModalComponent } from '../../../components/stripe-modal.component';
import { VideoPlayerModalComponent } from '../../../components/video-player-modal/video-player-modal.component';
import { ReviewRatingModalComponent } from '../../../components/review-rating-modal/review-rating-modal.component';

@Component({
  selector: 'ns-seeker-request-details-page',
  standalone: true,
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink, StripeModalComponent, VideoPlayerModalComponent, ReviewRatingModalComponent],
  templateUrl: './seeker-request-details-page.component.html',
  styleUrl: './seeker-request-details-page.component.css'
})
export class SeekerRequestDetailsPageComponent implements OnInit {
  private readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly requestId = signal<string>('');
  readonly loading = signal(true);
  readonly detail = signal<ServiceRequestItem | null>(null);
  readonly proposals = signal<ProposalAcceptance[]>([]);
  readonly escrowSheet = signal<StripePaymentSheetConfig | null>(null);
  readonly reviewModalOpen = signal(false);
  readonly activeVideoUrl = signal<string | null>(null);

  readonly ratingValue = signal<number>(5);
  readonly ratingComment = signal<string>('');

  ngOnInit(): void {
    this.requestId.set(this.route.snapshot.paramMap.get('id') || '');
    this.reload();
  }

  reload(): void {
    if (!this.requestId()) return;
    this.loading.set(true);
    this.marketUC.getRequestById(this.requestId()).subscribe({
      next: (item) => {
        const myUid = this.session.currentUserId();
        if (myUid && item.request.userId && item.request.userId !== myUid && this.session.isProviderMode()) {
          this.router.navigate(['/provider/requests', this.requestId()], { replaceUrl: true });
          return;
        }
        this.detail.set(item);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });

    this.marketUC.getProposalsForRequest(this.requestId()).subscribe({
      next: (list) => this.proposals.set(list),
      error: () => {}
    });
  }

  approveSpecialist(prop: ProposalAcceptance): void {
    this.marketUC.approveProposal(this.requestId(), prop.id).subscribe({
      next: () => {
        this.toast.success('Specialist hired! Appointment & arrival PIN generated.');
        this.reload();
      },
      error: (err) => this.toast.error(err?.error?.message || 'Unable to approve proposal.')
    });
  }

  cancelApproval(): void {
    this.marketUC.cancelProposalApproval(this.requestId()).subscribe({
      next: () => {
        this.toast.info('Approval cancelled.');
        this.reload();
      },
      error: () => this.toast.error('Failed to cancel approval.')
    });
  }

  fundProjectEscrow(): void {
    const req = this.detail()?.request;
    if (!req?.appointmentId) return;
    const amt = req.price && req.price > 0 ? req.price : 100;
    this.paymentUC.fundAppointment(req.appointmentId, amt).subscribe({
      next: (sheet) => this.escrowSheet.set(sheet),
      error: (err) => this.toast.error(err?.error?.message || err?.error?.error || 'Failed to initialize payment.')
    });
  }

  onEscrowFunded(): void {
    this.escrowSheet.set(null);
    this.toast.success('Payment confirmed! Funds have been transferred to the provider.');
    this.reload();
  }

  reopenRequest(): void {
    this.marketUC.reopenRequest(this.requestId()).subscribe({
      next: () => {
        this.toast.success('Request reopened! Providers can submit quotes again.');
        this.reload();
      },
      error: (err) => this.toast.error(err?.error?.message || err?.error?.error || 'Failed to reopen request.')
    });
  }

  markCompleted(): void {
    this.marketUC.updateRequest(this.requestId(), { status: 'DONE' }).subscribe({
      next: () => {
        this.toast.success('Request marked as DONE!');
        this.reload();
        if (this.detail()?.request?.approvedUserId) {
          this.reviewModalOpen.set(true);
        }
      },
      error: () => this.toast.error('Failed to mark request done.')
    });
  }

  submitReview(): void {
    const providerId = this.detail()?.request?.approvedUserId;
    if (!providerId) return;
    this.profileUC.addReview(providerId, this.ratingValue(), this.ratingComment().trim() || 'Great service!').subscribe({
      next: () => {
        this.reviewModalOpen.set(false);
        this.toast.success('Thank you for your review!');
      },
      error: () => this.toast.error('Unable to submit review.')
    });
  }
}
