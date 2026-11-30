import { AfterViewInit, Component, ElementRef, OnChanges, OnDestroy, SimpleChanges, viewChild, input, output, signal } from '@angular/core';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface MapMarkerItem {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  color?: string;
}

@Component({
  selector: 'ns-leaflet-map',
  standalone: true,
  templateUrl: './leaflet-map.component.html',
  styleUrl: './leaflet-map.component.css'
})
export class LeafletMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');

  readonly centerLat = input<number>(37.7749);
  readonly centerLng = input<number>(-122.4194);
  readonly zoom = input<number>(12);
  readonly height = input<number>(380);
  readonly selectable = input<boolean>(false);
  readonly radiusMeters = input<number>(0);
  readonly markers = input<MapMarkerItem[]>([]);

  readonly locationPicked = output<{ lat: number; lng: number }>();
  readonly markerClicked = output<string>();

  readonly map = signal<any>(null);
  readonly markerLayer = signal<any>(null);
  readonly radiusCircle = signal<any>(null);
  readonly selectedPin = signal<any>(null);
  readonly initPoll = signal<any>(null);

  ngAfterViewInit(): void {
    this.applyHeight();
    this.tryInitMap();
  }

  private applyHeight(): void {
    this.mapEl().nativeElement.style.setProperty('height', `${this.height()}px`);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['height'] && this.mapEl()) this.applyHeight();
    if (!this.map()) return;
    if (changes['centerLat'] || changes['centerLng']) {
      if (this.isValidCoord(this.centerLat(), this.centerLng())) {
        this.map()?.setView([this.centerLat(), this.centerLng()], this.zoom());
      }
    }
    if (changes['markers'] || changes['radiusMeters'] || changes['centerLat'] || changes['centerLng']) {
      this.renderOverlays();
    }
  }

  ngOnDestroy(): void {
    if (this.initPoll()) clearInterval(this.initPoll());
    if (this.map()) {
      this.map()?.remove();
      this.map.set(null);
    }
  }

  private isValidCoord(lat: number, lng: number): boolean {
    return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  }

  private tryInitMap(): void {
    if (typeof window === 'undefined') return;
    const L = (window as any).L;
    if (!L) {
      let attempts = 0;
      this.initPoll.set(setInterval(() => {
        attempts++;
        if ((window as any).L) {
          if (this.initPoll()) clearInterval(this.initPoll());
          this.buildMap((window as any).L);
        } else if (attempts > 25 && this.initPoll()) {
          clearInterval(this.initPoll());
        }
      }, 200));
      return;
    }
    this.buildMap(L);
  }

  private buildMap(L: any): void {
    const lat = this.isValidCoord(this.centerLat(), this.centerLng()) ? this.centerLat() : 37.7749;
    const lng = this.isValidCoord(this.centerLat(), this.centerLng()) ? this.centerLng() : -122.4194;

    this.map.set(L.map(this.mapEl().nativeElement).setView([lat, lng], this.zoom()));
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(this.map());
      

    this.markerLayer.set(L.layerGroup().addTo(this.map()));

    if (this.selectable()) {
      this.map()?.on('click', (e: any) => {
        const pickedLat = e.latlng.lat;
        const pickedLng = e.latlng.lng;
        if (this.selectedPin) {
          this.selectedPin()?.setLatLng([pickedLat, pickedLng]);
        } else {
          const sp = L.circleMarker([pickedLat, pickedLng], {
            radius: 10,
            color: '#ffffff',
            weight: 3,
            fillColor: '#5E17EB',
            fillOpacity: 1
          }).addTo(this.map());
      
        }
        this.locationPicked.emit({ lat: pickedLat, lng: pickedLng });
      });
    }

    this.renderOverlays();
    setTimeout(() => this.map()?.invalidateSize(), 150);
  }

  private renderOverlays(): void {
    const L = typeof window !== 'undefined' ? (window as any).L : null;
    if (!L || !this.map() || !this.markerLayer()) return;

    this.markerLayer()?.clearLayers();
    if (this.radiusCircle()) {
      this.map()?.removeLayer(this.radiusCircle());
      this.radiusCircle.set(null);
    }

    if (this.radiusMeters() > 0 && this.isValidCoord(this.centerLat(), this.centerLng())) {
      const cCircle = L.circle([this.centerLat(), this.centerLng()], {
        radius: this.radiusMeters(),
        color: '#6C63FF',
        fillColor: '#5E17EB',
        fillOpacity: 0.1,
        weight: 1.5
      }).addTo(this.map());
      
    }

    for (const m of this.markers()) {
      if (!this.isValidCoord(m.lat, m.lng)) continue;
      const circle = L.circleMarker([m.lat, m.lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2.5,
        fillColor: m.color || '#5E17EB',
        fillOpacity: 0.95
      });
      const safeTitle = m.title.replace(/</g, '&lt;');
      const safeSub = (m.subtitle || '').replace(/</g, '&lt;');
      circle.bindPopup(`<strong>${safeTitle}</strong>${safeSub ? '<br/>' + safeSub : ''}`);
      circle.on('click', () => this.markerClicked.emit(m.id));
      circle.addTo(this.markerLayer);
    }
  }
}
