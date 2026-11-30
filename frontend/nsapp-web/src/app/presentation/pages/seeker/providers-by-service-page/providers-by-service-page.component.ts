import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { Profile } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-providers-by-service-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './providers-by-service-page.component.html',
  styleUrl: './providers-by-service-page.component.css'
})
export class ProvidersByServicePageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly serviceId = signal<string>('');
  readonly serviceName = signal<string>('');
  readonly query = signal<string>('');

  readonly loading = signal(true);
  readonly providers = signal<Profile[]>([]);

  readonly filteredProviders = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.providers();
    return this.providers().filter(
      (p) =>
        `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
        (p.bio || '').toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q)
    );
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.serviceId.set(q.get('serviceId') || '');
    this.serviceName.set(q.get('serviceName') || 'Service Specialists');
    this.fetchProviders();
  }

  fetchProviders(): void {
    this.loading.set(true);
    const p = this.session.profile();
    this.marketUC
      .searchProviders({
        serviceId: this.serviceId() || undefined,
        serviceName: this.serviceName() !== 'Service Specialists' ? this.serviceName() : undefined,
        lat: p?.latitude ?? undefined,
        lng: p?.longitude ?? undefined,
        radius: p?.searchRadiusKm || 50
      })
      .subscribe({
        next: (list) => {
          this.providers.set(list);
          this.loading.set(false);
        },
        error: () => this.loading.set(false)
      });
  }

  openProfile(pro: Profile): void {
    this.router.navigate(['/portfolio-view', pro.userId || pro.id]);
  }
}
