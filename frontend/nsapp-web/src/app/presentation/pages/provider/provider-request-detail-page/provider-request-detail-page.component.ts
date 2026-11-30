import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { ProposalAcceptance, ServiceRequestItem } from '../../../../core/domain/entities/models';
import { ProviderAcceptConsentModalComponent } from '../../../components/provider-accept-consent-modal/provider-accept-consent-modal.component';
import { VideoPlayerModalComponent } from '../../../components/video-player-modal/video-player-modal.component';
import { DistancePipe } from '../../../../core/pipes/distance.pipe';
import { SubscribeModalComponent } from '../../../components/subscribe-modal/subscribe-modal.component';

@Component({
  selector: 'ns-provider-request-detail-page',
  standalone: true,
  imports: [
    FormsModule,
    CurrencyPipe,
    DatePipe,
    RouterLink,
    ProviderAcceptConsentModalComponent,
    VideoPlayerModalComponent,
    DistancePipe,
    SubscribeModalComponent
  ],
  templateUrl: './provider-request-detail-page.component.html',
  styleUrl: './provider-request-detail-page.component.css'
})
export class ProviderRequestDetailPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly requestId = signal<string>('');
  readonly proposedLocal = signal<string>('');
  readonly agreedConsent = signal<boolean>(true);
  readonly consentModalOpen = signal(false);
  readonly activeVideoUrl = signal<string | null>(null);
  readonly subscribeModalOpen = signal(false);

  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly item = signal<ServiceRequestItem | null>(null);
  readonly proposals = signal<ProposalAcceptance[]>([]);

  readonly myProposal = computed(() => {
    const uid = this.session.currentUserId();
    const pid = this.session.profile()?.id;
    return this.proposals().find(
      (p) => p.providerId === uid || p.providerId === pid || p.provider?.userId === uid
    );
  });

  ngOnInit(): void {
    this.requestId.set(this.route.snapshot.paramMap.get('id') || '');
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    this.proposedLocal.set(tomorrow.toISOString().slice(0, 16));
    this.reload();
  }

  reload(): void {
    if (!this.requestId()) return;
    this.loading.set(true);
    this.marketUC.getRequestById(this.requestId()).subscribe({
      next: (res) => {
        this.item.set(res);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
    this.marketUC.getProposalsForRequest(this.requestId()).subscribe({
      next: (list) => this.proposals.set(list),
      error: () => { }
    });
  }

  submitProposal(): void {
    if (!this.session.hasValidProviderAccess()) {
      this.subscribeModalOpen.set(true);
      return;
    }
    this.consentModalOpen.set(true);
  }

  handleConsentConfirmed(scheduledTimeIso: string): void {
    this.submitting.set(true);
    this.marketUC.submitProposal(this.requestId(), scheduledTimeIso).subscribe({
      next: () => {
        this.submitting.set(false);
        this.toast.success('Proposal submitted to client!');
        this.reload();
      },
      error: (err) => {
        this.submitting.set(false);
        this.toast.error(err?.error?.message || 'Failed to submit proposal.');
      }
    });
  }

  withdraw(proposalId: string): void {
    this.marketUC.withdrawProposal(proposalId || this.requestId()).subscribe({
      next: () => {
        this.toast.info('Proposal withdrawn.');
        this.reload();
      },
      error: () => this.toast.error('Failed to withdraw proposal.')
    });
  }
}
