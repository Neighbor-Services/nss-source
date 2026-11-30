import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { GeolocationService, GeoPlaceResult } from '../../../../core/services/geolocation.service';
import { ToastService } from '../../../../core/services/toast.service';
import { LeafletMapComponent } from '../../../components/leaflet-map.component';

@Component({
  selector: 'ns-map-location-page',
  standalone: true,
  imports: [FormsModule, LeafletMapComponent],
  templateUrl: './map-location-page.component.html',
  styleUrl: './map-location-page.component.css'
})
export class MapLocationPickerPageComponent implements OnInit {
  private readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly query = signal<string>('');
  readonly lat = signal(37.7749);
  readonly lng = signal(-122.4194);
  readonly selectedAddress = signal('');
  readonly city = signal('');
  readonly state = signal('');
  readonly results = signal<GeoPlaceResult[]>([]);

  ngOnInit(): void {
    const p = this.session.profile();
    if (p?.latitude && p?.longitude) {
      this.lat.set(p.latitude);
      this.lng.set(p.longitude);
      this.selectedAddress.set(p.address || '');
    } else {
      this.useGps();
    }
  }

  async search(): Promise<void> {
    const list = await this.geo.searchAddress(this.query());
    this.results.set(list);
  }

  selectResult(r: GeoPlaceResult): void {
    this.lat.set(r.latitude);
    this.lng.set(r.longitude);
    this.selectedAddress.set(r.displayName);
    this.city.set(r.city || '');
    this.state.set(r.state || '');
    this.results.set([]);
  }

  async useGps(): Promise<void> {
    const loc = await this.geo.detectCurrentLocation();
    if (loc) {
      this.selectResult(loc);
    }
  }

  async onPinPicked(coords: { lat: number; lng: number }): Promise<void> {
    this.lat.set(coords.lat);
    this.lng.set(coords.lng);
    const rev = await this.geo.reverseGeocode(coords.lat, coords.lng);
    this.selectedAddress.set(rev?.displayName || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
    if (rev?.city) this.city.set(rev.city);
    if (rev?.state) this.state.set(rev.state);
  }

  saveLocationToProfile(): void {
    if (!this.session.isAuthenticated()) {
      this.geo.currentCoords.set({ latitude: this.lat(), longitude: this.lng() });
      this.geo.currentAddress.set(this.selectedAddress());
      this.toast.success('Location pinned for discovery!');
      this.router.navigate(['/home']);
      return;
    }
    this.profileUC
      .updateProfile({
        latitude: this.lat(),
        longitude: this.lng(),
        address: this.selectedAddress(),
        city: this.city() || undefined,
        state: this.state() || undefined
      })
      .subscribe({
        next: (p) => {
          this.session.profile.set(p);
          this.toast.success('Location saved to your profile!');
          this.router.navigate(['/home']);
        },
        error: () => this.toast.error('Failed to save location.')
      });
  }
}
