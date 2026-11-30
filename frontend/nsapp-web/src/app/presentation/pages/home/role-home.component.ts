import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases, PaymentUseCases } from '../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../core/state/session.store';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { Profile, ProposalAcceptance, ServiceRequestItem, Wallet } from '../../../core/domain/entities/models';
import { FlashDispatchModalComponent } from '../../components/flash-dispatch-modal.component';

@Component({
  selector: 'ns-role-home-page',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, DatePipe, FlashDispatchModalComponent],
  templateUrl: './role-home.component.html',
  styleUrl: './role-home.component.css'
})
export class RoleHomePageComponent implements OnInit {
  readonly session = inject(SessionStore);
  readonly geo = inject(GeolocationService);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly paymentUC = inject(PaymentUseCases);
  private readonly router = inject(Router);

  readonly popularProviders = signal<Profile[]>([]);
  readonly myRequests = signal<ServiceRequestItem[]>([]);
  readonly radarRequests = signal<ServiceRequestItem[]>([]);
  readonly myProposals = signal<ProposalAcceptance[]>([]);
  readonly providerWallet = signal<Wallet | null>(null);

  readonly loadingSeeker = signal(false);
  readonly loadingProvider = signal(false);
  readonly sosOpen = signal(false);

  constructor() {
    effect(() => {
      const providerMode = this.session.isProviderMode();
      if (providerMode) {
        this.loadProviderData();
      } else {
        this.loadSeekerData();
      }
    });
  }

  ngOnInit(): void {
    if (this.session.catalogServices().length === 0) {
      this.session.loadPublicCatalog();
    }
  }

  private loadSeekerData(): void {
    this.loadingSeeker.set(true);
    const p = this.session.profile();
    this.marketUC
      .searchProviders({
        popular: true,
        lat: p?.latitude ?? undefined,
        lng: p?.longitude ?? undefined,
        radius: p?.searchRadiusKm || 25
      })
      .subscribe({
        next: (pros) => {
          this.popularProviders.set(pros);
          this.loadingSeeker.set(false);
        },
        error: () => this.loadingSeeker.set(false)
      });

    if (this.session.isAuthenticated()) {
      this.marketUC.getRequests({ userMe: true }).subscribe({
        next: (reqs) => this.myRequests.set(reqs.filter((r) => !r.request.done)),
        error: () => {}
      });
      this.session.refreshFavorites();
    }
  }

  private loadProviderData(): void {
    if (!this.session.isAuthenticated()) return;
    this.loadingProvider.set(true);
    const p = this.session.profile();
    this.marketUC
      .getRequests({
        lat: p?.latitude ?? undefined,
        lng: p?.longitude ?? undefined,
        radius: p?.searchRadiusKm || 25
      })
      .subscribe({
        next: (reqs) => {
          this.radarRequests.set(reqs);
          this.loadingProvider.set(false);
        },
        error: () => this.loadingProvider.set(false)
      });

    this.marketUC.getMyProposals().subscribe({
      next: (props) => this.myProposals.set(props),
      error: () => {}
    });

    this.paymentUC.getMyWallet().subscribe({
      next: (w) => this.providerWallet.set(w),
      error: () => {}
    });
  }

  openProvider(pro: Profile): void {
    this.router.navigate(['/portfolio-view', pro.userId || pro.id]);
  }
}
