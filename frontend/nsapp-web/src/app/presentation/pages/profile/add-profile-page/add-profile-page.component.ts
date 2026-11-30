import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { ToastService } from '../../../../core/services/toast.service';
import { Profile } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-add-profile-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './add-profile-page.component.html',
  styleUrl: './add-profile-page.component.css'
})
export class AddProfilePageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly userType = signal<'SEEKER' | 'PROVIDER'>('SEEKER');
  readonly firstName = signal<string>('');
  readonly lastName = signal<string>('');
  readonly dateOfBirth = signal<string>('');
  readonly phone = signal<string>('');
  readonly gender = signal<string>('OTHER');
  readonly paymentMode = signal<'IN_APP' | 'ON_SITE'>('IN_APP');
  readonly selectedServiceId = signal<string>('');
  readonly address = signal<string>('');
  readonly city = signal<string>('');
  readonly state = signal<string>('');
  readonly zipCode = signal<string>('');
  readonly latitude = signal<number | null>(null);
  readonly longitude = signal<number | null>(null);
  readonly avatarFile = signal<File | null>(null);

  readonly saving = signal(false);

  ngOnInit(): void {
    this.session.loadPublicCatalog();
    const existing = this.session.profile();
    if (existing) {
      this.userType.set(existing.userType);
      this.firstName.set(existing.firstName || '');
      this.lastName.set(existing.lastName || '');
      this.phone.set(existing.phone || '');
      this.city.set(existing.city || '');
      this.state.set(existing.state || '');
      this.zipCode.set(existing.zipCode || '');
      this.address.set(existing.address || '');
    }
  }

  onAvatarPicked(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    this.avatarFile.set(input.files?.[0] || null);
  }

  async useGps(): Promise<void> {
    const loc = await this.geo.detectCurrentLocation();
    if (loc) {
      this.latitude.set(loc.latitude);
      this.longitude.set(loc.longitude);
      this.address.set(loc.displayName);
      if (loc.city) this.city.set(loc.city);
      if (loc.state) this.state.set(loc.state);
      if (loc.zipCode) this.zipCode.set(loc.zipCode);
    }
  }

  saveOnboardingProfile(): void {
    if (!this.firstName().trim() || !this.dateOfBirth) {
      this.toast.warning('First name and date of birth are required.');
      return;
    }
    if (this.userType() === 'PROVIDER' && !this.selectedServiceId()) {
      this.toast.warning('Please select your primary trade service.');
      return;
    }

    this.saving.set(true);
    const svcObj = this.session.catalogServices().find((s) => s.id === this.selectedServiceId());

    this.profileUC
      .updateProfile({
        firstName: this.firstName().trim(),
        lastName: this.lastName().trim(),
        dateOfBirth: this.dateOfBirth(),
        phone: this.phone().trim(),
        gender: this.gender(),
        preferredPaymentMode: this.paymentMode(),
        userType: this.userType(),
        catalogServiceIds: this.selectedServiceId() ? [this.selectedServiceId()] : [],
        service: svcObj?.name || '',
        address: this.address().trim(),
        city: this.city().trim(),
        state: this.state().trim(),
        zipCode: this.zipCode().trim(),
        latitude: this.latitude(),
        longitude: this.longitude()
      })
      .subscribe({
        next: (updated) => {
          const finalize = (p: Profile) => {
            this.saving.set(false);
            this.session.profile.set(p);
            this.session.tokenStorage.setMode(this.userType());
            this.toast.success('Profile setup complete!');
            if (this.userType() === 'PROVIDER') {
              this.router.navigate(['/pending-verification']);
            } else {
              this.router.navigate(['/home']);
            }
          };

          if (this.avatarFile()) {
            this.profileUC.uploadProfilePicture(this.avatarFile()!).subscribe({
              next: (withPic) => finalize(withPic),
              error: () => finalize(updated)
            });
          } else {
            finalize(updated);
          }
        },
        error: (err) => {
          this.saving.set(false);
          this.toast.error(err?.error?.message || 'Failed to save profile.');
        }
      });
  }
}
