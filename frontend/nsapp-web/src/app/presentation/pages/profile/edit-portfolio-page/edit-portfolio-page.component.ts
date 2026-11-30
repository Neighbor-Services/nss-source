import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MarketplaceUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { PortfolioItem } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-edit-portfolio-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './edit-portfolio-page.component.html',
  styleUrl: './edit-portfolio-page.component.css'
})
export class EditPortfolioPageComponent implements OnInit {
  private readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly toast = inject(ToastService);

  readonly specification = signal<string>('');
  readonly description = signal<string>('');
  readonly experienceYears = signal<number>(0);
  readonly education = signal<string>('');
  readonly skillsCsv = signal<string>('');
  readonly languagesCsv = signal<string>('');

  readonly selectedPhoto = signal<File | null>(null);
  readonly photoCaption = signal<string>('');

  readonly items = signal<PortfolioItem[]>([]);
  readonly savingBio = signal(false);
  readonly uploadingPhoto = signal(false);

  ngOnInit(): void {
    const uid = this.session.currentUserId();
    if (uid) {
      this.profileUC.getAboutByUser(uid).subscribe({
        next: ({ about }) => {
          if (about) {
            this.specification.set(about.specification || '');
            this.description.set(about.description || '');
            this.experienceYears.set(about.experienceYears || 0);
            this.education.set(about.education || '');
            this.skillsCsv.set((about.skills || []).join(', '));
            this.languagesCsv.set((about.languages || []).join(', '));
          }
        }
      });
    }
    this.profileUC.getPortfolio(this.session.profile()?.id).subscribe({
      next: (list) => this.items.set(list)
    });
  }

  saveAboutDetails(): void {
    this.savingBio.set(true);
    const p = this.session.profile();
    this.profileUC
      .saveAbout({
        name: `${p?.firstName || ''} ${p?.lastName || ''}`.trim(),
        specification: this.specification().trim(),
        description: this.description().trim(),
        experienceYears: Number(this.experienceYears()) || 0,
        education: this.education().trim(),
        skills: this.skillsCsv().split(',').map((s) => s.trim()).filter(Boolean),
        languages: this.languagesCsv().split(',').map((s) => s.trim()).filter(Boolean)
      })
      .subscribe({
        next: () => {
          this.savingBio.set(false);
          this.session.refreshProfile();
          this.toast.success('Credentials & bio saved!');
        },
        error: () => {
          this.savingBio.set(false);
          this.toast.error('Failed to save bio details.');
        }
      });
  }

  onPhotoSelected(ev: Event): void {
    this.selectedPhoto.set((ev.target as HTMLInputElement).files?.[0] || null);
  }

  uploadPortfolioPhoto(): void {
    const photo = this.selectedPhoto();
    if (!photo) return;
    this.uploadingPhoto.set(true);
    this.marketUC.uploadMedia(photo, 'portfolio').subscribe({
      next: (url) => {
        this.profileUC.addPortfolioItem(url || photo, this.photoCaption().trim()).subscribe({
          next: (created) => {
            this.uploadingPhoto.set(false);
            this.items.update((list) => [created, ...list]);
            this.selectedPhoto.set(null);
            this.photoCaption.set('');
            this.toast.success('Portfolio photo added!');
          },
          error: () => {
            this.uploadingPhoto.set(false);
            this.toast.error('Failed to add portfolio item.');
          }
        });
      },
      error: () => {
        this.profileUC.addPortfolioItem(photo, this.photoCaption().trim()).subscribe({
          next: (created) => {
            this.uploadingPhoto.set(false);
            this.items.update((list) => [created, ...list]);
            this.selectedPhoto.set(null);
            this.photoCaption.set('');
            this.toast.success('Portfolio photo added!');
          },
          error: () => {
            this.uploadingPhoto.set(false);
            this.toast.error('Failed to upload portfolio photo.');
          }
        });
      }
    });
  }

  removePhoto(id: string): void {
    this.profileUC.deletePortfolioItem(id).subscribe({
      next: () => {
        this.items.update((list) => list.filter((x) => x.id !== id));
        this.toast.info('Portfolio photo deleted.');
      },
      error: () => this.toast.error('Could not delete item.')
    });
  }
}
