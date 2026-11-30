import { Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ServiceRequestItem } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-requests-by-service-page',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, RouterLink],
  templateUrl: './requests-by-service-page.component.html',
  styleUrl: './requests-by-service-page.component.css'
})
export class RequestsByServicePageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly route = inject(ActivatedRoute);

  readonly serviceId = signal<string>('');
  readonly serviceName = signal<string>('');
  readonly loading = signal(true);
  readonly requests = signal<ServiceRequestItem[]>([]);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.serviceId.set(q.get('serviceId') || '');
    this.serviceName.set(q.get('serviceName') || 'Service Requests');
    this.loadRequests();
  }

  loadRequests(): void {
    this.loading.set(true);
    const p = this.session.profile();
    this.marketUC
      .getRequests({
        catalogServiceId: this.serviceId() || undefined,
        search: this.serviceName() !== 'Service Requests' ? this.serviceName() : undefined,
        lat: p?.latitude ?? undefined,
        lng: p?.longitude ?? undefined,
        radius: p?.searchRadiusKm || 50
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
