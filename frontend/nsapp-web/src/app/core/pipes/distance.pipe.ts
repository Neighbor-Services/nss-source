import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'distance',
  standalone: true
})
export class DistancePipe implements PipeTransform {
  transform(distanceMiles?: number | null, unit: 'MILES' | 'KM' | string = 'MILES', short = false): string {
    if (distanceMiles === undefined || distanceMiles === null) {
      return 'Nearby';
    }
    const isKm = String(unit).toUpperCase() === 'KM';
    if (isKm) {
      const km = distanceMiles * 1.60934;
      return short ? `${km.toFixed(1)} km` : `${km.toFixed(1)} km away`;
    }
    return short ? `${distanceMiles.toFixed(1)} mi` : `${distanceMiles.toFixed(1)} mi away`;
  }
}
