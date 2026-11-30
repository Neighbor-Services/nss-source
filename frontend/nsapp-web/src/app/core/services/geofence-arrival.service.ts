import { Injectable, inject } from '@angular/core';
import { GeolocationService } from './geolocation.service';
import { InteractionUseCases } from '../usecases/domain.usecases';
import { ToastService } from './toast.service';
import { SoundEffectService } from './sound-effect.service';

export type GeofenceStatus = 'idle' | 'monitoring' | 'approaching' | 'arrived';

@Injectable({ providedIn: 'root' })
export class GeofenceArrivalService {
  private readonly geo = inject(GeolocationService);
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);
  private readonly sound = inject(SoundEffectService);

  private watchId: number | null = null;
  private activeAppointmentId: string | null = null;
  private destLat: number | null = null;
  private destLng: number | null = null;
  private radiusMeters = 100.0;
  private hasTriggeredArrival = false;

  status: GeofenceStatus = 'idle';

  startMonitoring(
    appointmentId: string,
    destinationLat: number,
    destinationLng: number,
    radiusMeters = 100.0
  ): void {
    if (this.activeAppointmentId === appointmentId && this.watchId !== null) return;
    this.stopMonitoring();

    this.activeAppointmentId = appointmentId;
    this.destLat = destinationLat;
    this.destLng = destinationLng;
    this.radiusMeters = radiusMeters;
    this.hasTriggeredArrival = false;
    this.status = 'monitoring';

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => this.handlePosition(pos.coords.latitude, pos.coords.longitude),
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000 }
      );
    }
  }

  private handlePosition(lat: number, lng: number): void {
    if (this.destLat == null || this.destLng == null || !this.activeAppointmentId) return;

    const miles = this.geo.calculateMiles(lat, lng, this.destLat, this.destLng);
    const meters = miles * 1609.344;

    if (meters <= 500.0 && meters > this.radiusMeters && !this.hasTriggeredArrival) {
      this.status = 'approaching';
    }

    if (meters <= this.radiusMeters && !this.hasTriggeredArrival) {
      this.hasTriggeredArrival = true;
      this.status = 'arrived';
      this.triggerArrival(this.activeAppointmentId, lat, lng, meters);
    }
  }

  private triggerArrival(appointmentId: string, lat: number, lng: number, distanceMeters: number): void {
    this.sound.playSuccessVerificationSound();
    this.toast.info(`You have arrived! (${Math.round(distanceMeters)}m from client).`);

    this.interUC.notifyArrived(appointmentId, lat, lng).subscribe({
      next: () => {
        this.toast.success('Client automatically notified of your arrival.');
      },
      error: () => {}
    });
  }

  stopMonitoring(): void {
    if (this.watchId !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.activeAppointmentId = null;
    this.destLat = null;
    this.destLng = null;
    this.hasTriggeredArrival = false;
    this.status = 'idle';
  }
}
