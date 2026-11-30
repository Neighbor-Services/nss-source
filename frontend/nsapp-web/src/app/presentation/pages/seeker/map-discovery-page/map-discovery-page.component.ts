import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { Profile } from '../../../../core/domain/entities/models';
import { LeafletMapComponent, MapMarkerItem } from '../../../components/leaflet-map.component';

@Component({
  selector: 'ns-map-discovery-page',
  standalone: true,
  imports: [FormsModule, RouterLink, LeafletMapComponent],
  templateUrl: './map-discovery-page.component.html',
  styleUrl: './map-discovery-page.component.css'
})
export class MapDiscoveryPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly geo = inject(GeolocationService);
  private readonly router = inject(Router);

  readonly selectedServiceId = signal<string>('');
  readonly radiusMiles = signal<number>(25);
  readonly centerLat = signal(37.7749);
  readonly centerLng = signal(-122.4194);
  readonly providers = signal<Profile[]>([]);

  readonly mapMarkers = computed<MapMarkerItem[]>(() =>
    this.providers()
      .filter((p) => p.latitude != null && p.longitude != null)
      .map((p) => ({
        id: p.userId || p.id,
        lat: p.latitude!,
        lng: p.longitude!,
        title: `${p.firstName} ${p.lastName}`.trim(),
        subtitle: `${p.catalogServiceNames[0] || p.service || 'Specialist'} · ★ ${p.averageRating || 'New'}`
      }))
  );

  ngOnInit(): void {
    const p = this.session.profile();
    if (p?.latitude && p?.longitude) {
      this.centerLat.set(p.latitude);
      this.centerLng.set(p.longitude);
      this.loadProviders();
    } else {
      this.locateMe();
    }
  }

  async locateMe(): Promise<void> {
    const loc = await this.geo.detectCurrentLocation();
    if (loc) {
      this.centerLat.set(loc.latitude);
      this.centerLng.set(loc.longitude);
    }
    this.loadProviders();
  }

  loadProviders(): void {
    this.marketUC
      .searchProviders({
        serviceId: this.selectedServiceId() || undefined,
        lat: this.centerLat(),
        lng: this.centerLng(),
        radius: this.radiusMiles()
      })
      .subscribe({
        next: (pros) => this.providers.set(pros),
        error: () => {}
      });
  }

  onMarkerSelected(userId: string): void {
    this.router.navigate(['/portfolio-view', userId]);
  }

  openProfile(p: Profile): void {
    this.router.navigate(['/portfolio-view', p.userId || p.id]);
  }
}
