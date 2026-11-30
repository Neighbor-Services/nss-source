import { Component, OnDestroy, OnInit, inject, signal, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MarketplaceUseCases } from '../../core/usecases/domain.usecases';
import { SessionStore } from '../../core/state/session.store';
import { GeolocationService } from '../../core/services/geolocation.service';
import { ToastService } from '../../core/services/toast.service';
import { FlashDispatch } from '../../core/domain/entities/models';

@Component({
  selector: 'ns-flash-dispatch-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './flash-dispatch-modal.component.html',
  styleUrl: './flash-dispatch-modal.component.css'})
export class FlashDispatchModalComponent implements OnInit, OnDestroy {
  private readonly marketUC = inject(MarketplaceUseCases);
  readonly session = inject(SessionStore);
  readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly initialTrade = input<string>('');
  readonly closed = output<void>();

  readonly selectedTrade = signal<string>('');
  readonly title = signal<string>('');
  readonly description = signal<string>('');
  readonly maxBudget = signal<number | null>(null);
  readonly radiusKm = signal<number>(15);
  readonly lat = signal<number>(0);
  readonly lng = signal<number>(0);

  readonly step = signal<'form' | 'scanning' | 'accepted' | 'expired'>('form');
  readonly submitting = signal(false);
  readonly activeDispatch = signal<FlashDispatch | null>(null);
  readonly secondsLeft = signal(300);

  readonly pollTimer = signal<any>(null);
  readonly countdownTimer = signal<any>(null);

  ngOnInit(): void {
    this.selectedTrade.set(this.initialTrade() || '');
    if (this.initialTrade()) {
      this.title.set(`Urgent: ${this.initialTrade()}`);
    }
    const p = this.session.profile();
    if (p?.latitude && p?.longitude) {
      this.lat.set(p.latitude);
      this.lng.set(p.longitude);
    } else {
      this.detectGps();
    }
  }

  ngOnDestroy(): void {
    this.stopTimers();
  }

  private stopTimers(): void {
    if (this.pollTimer()) clearInterval(this.pollTimer());
    if (this.countdownTimer()) clearInterval(this.countdownTimer());
  }

  async detectGps(): Promise<void> {
    const loc = await this.geo.detectCurrentLocation();
    if (loc) {
      this.lat.set(loc.latitude);
      this.lng.set(loc.longitude);
    }
  }

  broadcastSos(): void {
    if (!this.session.isAuthenticated()) {
      this.toast.warning('Please sign in to broadcast an Emergency SOS.');
      this.closed.emit();
      this.router.navigate(['/login']);
      return;
    }
    if (!this.title().trim()) {
      this.toast.warning('Please enter an emergency title.');
      return;
    }
    if (!this.lat() && !this.lng()) {
      this.toast.warning('GPS coordinates are required to find nearby providers.');
      return;
    }

    this.submitting.set(true);
    this.marketUC
      .createFlashDispatch({
        tradeConcept: this.selectedTrade() || this.title().trim(),
        title: this.title().trim(),
        description: this.description().trim(),
        latitude: this.lat(),
        longitude: this.lng(),
        radiusKm: this.radiusKm(),
        maxBudget: this.maxBudget() || undefined
      })
      .subscribe({
        next: (dispatch) => {
          this.submitting.set(false);
          this.activeDispatch.set(dispatch);
          this.step.set('scanning');
          this.secondsLeft.set(300);
          this.startPolling(dispatch.id);
        },
        error: (err) => {
          this.submitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to broadcast emergency dispatch.');
        }
      });
  }

  private startPolling(id: string): void {
    this.stopTimers();
    this.countdownTimer.set(setInterval(() => {
      const next = this.secondsLeft() - 1;
      if (next <= 0) {
        this.stopTimers();
        this.step.set('expired');
      } else {
        this.secondsLeft.set(next);
      }
    }, 1000));

    this.pollTimer.set(setInterval(() => {
      this.marketUC.getFlashDispatch(id).subscribe({
        next: (d) => {
          this.activeDispatch.set(d);
          if (d.status === 'ACCEPTED') {
            this.stopTimers();
            this.step.set('accepted');
          } else if (d.status === 'EXPIRED' || d.status === 'CANCELLED') {
            this.stopTimers();
            this.step.set('expired');
          }
        },
        error: () => {}
      });
    }, 3000));
  }

  cancelDispatch(): void {
    const id = this.activeDispatch()?.id;
    this.stopTimers();
    if (id) {
      this.marketUC.cancelFlashDispatch(id).subscribe({
        next: () => {
          this.toast.info('Emergency dispatch cancelled.');
          this.closed.emit();
        },
        error: () => this.closed.emit()
      });
    } else {
      this.closed.emit();
    }
  }

  closeModal(): void {
    if (this.step() === 'scanning') {
      this.cancelDispatch();
      return;
    }
    this.closed.emit();
  }

  goToAppointments(): void {
    this.closed.emit();
    this.router.navigate(['/seeker-appointment-list']);
  }

  postStandardRequest(): void {
    this.closed.emit();
    this.router.navigate(['/new-request'], {
      queryParams: { title: this.title, description: this.description }
    });
  }

  formatCountdown(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
}
