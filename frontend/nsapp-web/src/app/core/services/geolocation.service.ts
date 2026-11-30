import { Injectable, signal } from '@angular/core';
import { DistanceUnit } from '../domain/entities/models';

export interface GeoPlaceResult {
  displayName: string;
  latitude: number;
  longitude: number;
  city?: string;
  state?: string;
  country?: string;
  zipCode?: string;
}

@Injectable({ providedIn: 'root' })
export class GeolocationService {
  readonly currentCoords = signal<{ latitude: number; longitude: number } | null>(null);
  readonly currentAddress = signal<string>('');
  readonly locating = signal<boolean>(false);

  async detectCurrentLocation(): Promise<GeoPlaceResult | null> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return null;
    }
    this.locating.set(true);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000
        });
      });
      const latitude = pos.coords.latitude;
      const longitude = pos.coords.longitude;
      this.currentCoords.set({ latitude, longitude });
      const reversed = await this.reverseGeocode(latitude, longitude);
      if (reversed) {
        this.currentAddress.set(reversed.displayName);
        return reversed;
      }
      const fallback = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      this.currentAddress.set(fallback);
      return { displayName: fallback, latitude, longitude };
    } catch {
      return null;
    } finally {
      this.locating.set(false);
    }
  }

  async reverseGeocode(lat: number, lng: number): Promise<GeoPlaceResult | null> {
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!resp.ok) return null;
      const data = await resp.json();
      const addr = data?.address || {};
      const city = addr.city || addr.town || addr.village || addr.suburb || '';
      const state = addr.state || '';
      const country = addr.country_code ? String(addr.country_code).toUpperCase() : addr.country || '';
      const zipCode = addr.postcode || '';
      const displayName = String(data?.display_name || `${city}, ${state}`).trim();
      return {
        displayName,
        latitude: lat,
        longitude: lng,
        city,
        state,
        country,
        zipCode
      };
    } catch {
      return null;
    }
  }

  async searchAddress(query: string): Promise<GeoPlaceResult[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!resp.ok) return [];
      const rows = await resp.json();
      if (!Array.isArray(rows)) return [];
      return rows.map((r: Record<string, any>) => {
        const addr = r['address'] || {};
        return {
          displayName: String(r['display_name'] || ''),
          latitude: Number(r['lat']),
          longitude: Number(r['lon']),
          city: addr.city || addr.town || addr.village || '',
          state: addr.state || '',
          country: addr.country_code ? String(addr.country_code).toUpperCase() : '',
          zipCode: addr.postcode || ''
        };
      });
    } catch {
      return [];
    }
  }

  calculateMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 3958.8; // Earth radius in miles (matches backend-go pkg/geo)
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  formatDistance(distanceMiles?: number | null, unit: DistanceUnit = 'MILES'): string {
    if (distanceMiles == null || Number.isNaN(distanceMiles)) return 'Nearby';
    if (unit === 'KM') {
      return `${(distanceMiles * 1.60934).toFixed(1)} km away`;
    }
    return `${distanceMiles.toFixed(1)} mi away`;
  }
}
