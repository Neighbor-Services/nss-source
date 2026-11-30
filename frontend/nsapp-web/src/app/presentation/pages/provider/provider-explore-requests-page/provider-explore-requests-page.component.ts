import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ServiceRequestItem } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-provider-explore-requests-page',
  standalone: true,
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink],
  templateUrl: './provider-explore-requests-page.component.html',
  styleUrl: './provider-explore-requests-page.component.css'
})
export class ProviderExploreRequestsPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly route = inject(ActivatedRoute);

  readonly query = signal<string>('');
  readonly catalogServiceId = signal<string>('');
  readonly radius = signal<number>(25);
  readonly sortBy = signal<'NEWEST' | 'BUDGET' | 'NEAREST'>('NEWEST');
  readonly fundedOnly = signal<boolean>(false);

  readonly isTargeted = signal(false);
  readonly loading = signal(true);
  readonly requests = signal<ServiceRequestItem[]>([]);

  readonly sortedRequests = computed(() => {
    let list = [...this.requests()];
    if (this.fundedOnly()) {
      list = list.filter((x) => x.request.isFunded);
    }
    if (this.sortBy() === 'BUDGET') {
      list.sort((a, b) => (b.request.price || 0) - (a.request.price || 0));
    } else if (this.sortBy() === 'NEAREST') {
      list.sort((a, b) => (a.request.distance ?? 9999) - (b.request.distance ?? 9999));
    }
    return list;
  });

  ngOnInit(): void {
    const path = this.route.snapshot.routeConfig?.path || '';
    this.isTargeted.set(path.includes('targeted'));
    this.catalogServiceId.set(this.route.snapshot.queryParamMap.get('serviceId') || '');
    this.radius.set(this.session.profile()?.searchRadiusKm || 25);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    const p = this.session.profile();
    this.marketUC
      .getRequests({
        targeted: this.isTargeted() ? true : undefined,
        search: this.query().trim() || undefined,
        catalogServiceId: this.catalogServiceId() || undefined,
        lat: p?.latitude ?? undefined,
        lng: p?.longitude ?? undefined,
        radius: this.radius()
      })
      .subscribe({
        next: (rows) => {
          this.requests.set(rows);
          this.loading.set(false);
        },
        error: () => this.loading.set(false)
      });
  }
}
