import { GeofenceArrivalService } from '../../../../core/services/geofence-arrival.service';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { RealtimeWsService } from '../../../../core/services/realtime-ws.service';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppointmentItem } from '../../../../core/domain/entities/models';
import { LeafletMapComponent, MapMarkerItem } from '../../../components/leaflet-map.component';
import { Subscription } from 'rxjs';

@Component({
  selector: 'ns-live-tracking-page',
  standalone: true,
  imports: [RouterLink, LeafletMapComponent],
  templateUrl: './live-tracking-page.component.html',
  styleUrl: './live-tracking-page.component.css'
})
export class LiveTrackingPageComponent implements OnInit, OnDestroy {
  private readonly interUC = inject(InteractionUseCases);
  private readonly ws = inject(RealtimeWsService);
  private readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly geofence = inject(GeofenceArrivalService);
  private readonly route = inject(ActivatedRoute);

  readonly appointmentId = signal<string>('');
  readonly isProviderEnRoute = signal(false);
  readonly appointment = signal<AppointmentItem | null>(null);
  readonly destLat = signal(37.7749);
  readonly destLng = signal(-122.4194);
  readonly providerLat = signal<number | null>(null);
  readonly providerLng = signal<number | null>(null);

  readonly wsSub = signal<Subscription | undefined>(undefined);
  readonly geoWatchId = signal<number | null>(null);

  readonly centerLat = computed(() => this.providerLat() ?? this.destLat());
  readonly centerLng = computed(() => this.providerLng() ?? this.destLng());

  readonly distanceLabel = computed(() => {
    if (this.providerLat() == null || this.providerLng() == null) return '';
    const miles = this.geo.calculateMiles(
      this.providerLat()!,
      this.providerLng()!,
      this.destLat(),
      this.destLng()
    );
    return this.geo.formatDistance(miles);
  });

  readonly markers = computed<MapMarkerItem[]>(() => {
    const list: MapMarkerItem[] = [
      {
        id: 'destination',
        lat: this.destLat(),
        lng: this.destLng(),
        title: 'Job Location',
        color: '#10B981'
      }
    ];
    if (this.providerLat() != null && this.providerLng() != null) {
      list.push({
        id: 'provider',
        lat: this.providerLat()!,
        lng: this.providerLng()!,
        title: 'Specialist Live GPS',
        color: '#5E17EB'
      });
    }
    return list;
  });

  ngOnInit(): void {
    const path = this.route.snapshot.routeConfig?.path || '';
    this.isProviderEnRoute.set(path.includes('provider-on-the-way'));
    this.appointmentId.set(this.route.snapshot.paramMap.get('appointmentId') || '');

    if (this.appointmentId) {
      this.interUC.getAppointmentById(this.appointmentId()).subscribe({
        next: (item) => {
          this.appointment.set(item);
          const sr = item.appointment.serviceRequest;
          if (sr?.latitude && sr?.longitude) {
            this.destLat.set(sr.latitude);
            this.destLng.set(sr.longitude);
          } else if (item.counterpart?.latitude && item.counterpart?.longitude) {
            this.destLat.set(item.counterpart.latitude);
            this.destLng.set(item.counterpart.longitude);
          }
        }
      });

      this.ws.connectTrackingRoom(this.appointmentId());
      this.wsSub.set(this.ws.trackingStream$.subscribe((frame) => {
        const lat = Number(frame['latitude'] ?? frame['lat']);
        const lng = Number(frame['longitude'] ?? frame['lng']);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          this.providerLat.set(lat);
          this.providerLng.set(lng);
        }
      }));

      if (this.isProviderEnRoute() && typeof navigator !== 'undefined' && navigator.geolocation) {
        this.broadcastOnTheWay();
        this.geofence.startMonitoring(this.appointmentId(), this.destLat(), this.destLng());
        this.geoWatchId.set(navigator.geolocation.watchPosition(
          (pos) => {
            this.providerLat.set(pos.coords.latitude);
            this.providerLng.set(pos.coords.longitude);
            this.ws.sendTrackingCoords(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.heading || 0
            );
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 5000 }
        ));
      }
    }
  }

  ngOnDestroy(): void {
    this.geofence.stopMonitoring();
    this.wsSub()?.unsubscribe();
    this.ws.disconnectTrackingRoom();
    if (this.geoWatchId != null && typeof navigator !== 'undefined') {
      if (this.geoWatchId() !== null) navigator.geolocation.clearWatch(this.geoWatchId()!);
    }
  }

  broadcastOnTheWay(): void {
    if (!this.appointmentId) return;
    this.interUC.notifyOnTheWay(this.appointmentId()).subscribe({
      next: () => this.toast.info('Client notified that you are on the way!')
    });
  }

  broadcastArrived(): void {
    if (!this.appointmentId) return;
    this.interUC
      .notifyArrived(
        this.appointmentId(),
        this.providerLat() ?? undefined,
        this.providerLng() ?? undefined
      )
      .subscribe({
        next: (updated) => {
          this.appointment.set(updated);
          this.toast.success('Arrival confirmed! Ask client for 4-digit PIN.');
        }
      });
  }
}
