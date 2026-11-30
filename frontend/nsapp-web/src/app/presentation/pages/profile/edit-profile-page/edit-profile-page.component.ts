import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { ToastService } from '../../../../core/services/toast.service';
import { Profile } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-edit-profile-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './edit-profile-page.component.html',
  styleUrl: './edit-profile-page.component.css'
})
export class EditProfilePageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly firstName = signal<string>('');
  readonly lastName = signal<string>('');
  readonly phone = signal<string>('');
  readonly dateOfBirth = signal<string>('');
  readonly bio = signal<string>('');
  readonly address = signal<string>('');
  readonly city = signal<string>('');
  readonly state = signal<string>('');
  readonly zipCode = signal<string>('');
  readonly latitude = signal<number | null>(null);
  readonly longitude = signal<number | null>(null);
  readonly avatarFile = signal<File | null>(null);

  readonly previewUrl = signal('');
  readonly saving = signal(false);

  ngOnInit(): void {
    const p = this.session.profile();
    if (p) {
      this.hydrate(p);
    } else {
      this.profileUC.getMyProfile().subscribe({ next: (prof) => this.hydrate(prof) });
    }
  }

  private hydrate(p: Profile): void {
    this.firstName.set(p.firstName || '');
    this.lastName.set(p.lastName || '');
    this.phone.set(p.phone || '');
    this.dateOfBirth.set(p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : '');
    this.bio.set(p.bio || '');
    this.address.set(p.address || '');
    this.city.set(p.city || '');
    this.state.set(p.state || '');
    this.zipCode.set(p.zipCode || '');
    this.latitude.set(p.latitude ?? null);
    this.longitude.set(p.longitude ?? null);
  }

  onFile(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0] || null;
    this.avatarFile.set(f);
    if (f) {
      this.previewUrl.set(URL.createObjectURL(f));
    }
  }

  async detectGps(): Promise<void> {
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

  save(): void {
    this.saving.set(true);
    this.profileUC
      .updateProfile({
        firstName: this.firstName().trim(),
        lastName: this.lastName().trim(),
        phone: this.phone().trim(),
        dateOfBirth: this.dateOfBirth() || null,
        bio: this.bio().trim(),
        address: this.address().trim(),
        city: this.city().trim(),
        state: this.state().trim(),
        zipCode: this.zipCode().trim(),
        latitude: this.latitude(),
        longitude: this.longitude()
      })
      .subscribe({
        next: (updated) => {
          if (this.avatarFile()) {
            this.profileUC.uploadProfilePicture(this.avatarFile()!).subscribe({
              next: (withPic) => {
                this.saving.set(false);
                this.session.profile.set(withPic);
                this.toast.success('Profile updated!');
                this.router.navigate(['/profile']);
              },
              error: () => {
                this.saving.set(false);
                this.session.profile.set(updated);
                this.toast.warning('Profile saved, but avatar upload failed.');
                this.router.navigate(['/profile']);
              }
            });
          } else {
            this.saving.set(false);
            this.session.profile.set(updated);
            this.toast.success('Profile updated!');
            this.router.navigate(['/profile']);
          }
        },
        error: (err) => {
          this.saving.set(false);
          this.toast.error(err?.error?.message || 'Failed to update profile.');
        }
      });
  }
}
