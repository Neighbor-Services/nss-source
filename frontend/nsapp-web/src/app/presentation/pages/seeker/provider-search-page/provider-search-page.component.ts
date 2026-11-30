import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { Profile } from '../../../../core/domain/entities/models';
import { VoiceSearchModalComponent } from '../../../components/voice-search-modal/voice-search-modal.component';

@Component({
  selector: 'ns-provider-search-page',
  standalone: true,
  imports: [FormsModule, RouterLink, VoiceSearchModalComponent],
  templateUrl: './provider-search-page.component.html',
  styleUrl: './provider-search-page.component.css'
})
export class ProviderSearchPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly search = signal<string>('');
  readonly serviceId = signal<string>('');
  readonly city = signal<string>('');
  readonly ratingMin = signal<number>(0);
  readonly voiceModalOpen = signal(false);

  readonly serviceTitle = signal('');
  readonly loading = signal(true);
  readonly providers = signal<Profile[]>([]);
  readonly quickTab = signal<'ALL' | 'VERIFIED' | 'TOP'>('ALL');

  readonly displayedProviders = computed(() => {
    const t = this.quickTab();
    return this.providers().filter((p) => {
      if (t === 'VERIFIED') return p.isIdentityVerified;
      if (t === 'TOP') return (p.averageRating ?? 0) >= 4.0;
      return true;
    });
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.serviceId.set(q.get('serviceId') || '');
    this.serviceTitle.set(q.get('serviceName') || '');
    this.fetchProviders();
  }

  fetchProviders(): void {
    this.loading.set(true);
    const p = this.session.profile();
    this.marketUC
      .searchProviders({
        search: this.search().trim() || undefined,
        serviceId: this.serviceId() || undefined,
        city: this.city().trim() || undefined,
        ratingMin: this.ratingMin() > 0 ? this.ratingMin() : undefined,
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

  openStorefront(pro: Profile): void {
    this.router.navigate(['/portfolio-view', pro.userId || pro.id]);
  }

  handleVoiceResult(result: { text: string; isEmergency: boolean }): void {
    if (result.isEmergency) {
      this.router.navigate(['/map-discovery'], { queryParams: { sos: 'true', q: result.text } });
    } else {
      this.search.set(result.text);
      this.fetchProviders();
    }
  }
}
