import { DirectBookingModalComponent } from '../../../components/direct-booking-modal/direct-booking-modal.component';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { AboutInfo, PortfolioItem, Profile, ReviewItem } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-provider-about-page',
  standalone: true,
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink, DirectBookingModalComponent],
  templateUrl: './provider-about-page.component.html',
  styleUrl: './provider-about-page.component.css'
})
export class ProviderAboutPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  readonly loading = signal(true);
  readonly provider = signal<Profile | null>(null);
  readonly about = signal<AboutInfo | null>(null);
  readonly portfolio = signal<PortfolioItem[]>([]);
  readonly reviews = signal<ReviewItem[]>([]);
  readonly tab = signal<'portfolio' | 'packages' | 'reviews'>('portfolio');
  readonly bookingPackage = signal<any | null>(null);

  readonly newRating = signal<number>(5);
  readonly newComment = signal<string>('');
  readonly submittingReview = signal(false);

  ngOnInit(): void {
    const id =
      this.route.snapshot.paramMap.get('id') ||
      this.route.snapshot.queryParamMap.get('userId') ||
      this.session.currentUserId();
    if (!id) {
      this.loading.set(false);
      return;
    }
    this.loadStorefront(id);
  }

  private loadStorefront(userId: string): void {
    this.loading.set(true);
    this.profileUC.getProfileByUserId(userId).subscribe({
      next: (prof) => {
        const resolved = prof || this.session.profile();
        this.provider.set(resolved);
        if (resolved) {
          this.portfolio.set(resolved.portfolioItems || []);
          if (resolved.id) {
            this.profileUC.getPortfolio(resolved.id).subscribe({
              next: (items) => {
                if (items.length > 0) this.portfolio.set(items);
              },
              error: () => {}
            });
          }
        }
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });

    if (this.session.isAuthenticated()) {
      this.profileUC.getAboutByUser(userId).subscribe({
        next: (detail) => this.about.set(detail.about),
        error: () => {}
      });
    }

    this.profileUC.getReviews(userId).subscribe({
      next: (revs) => this.reviews.set(revs),
      error: () => {}
    });
  }

  submitReview(providerId: string): void {
    if (!this.newComment().trim()) return;
    this.submittingReview.set(true);
    this.profileUC.addReview(providerId, this.newRating(), this.newComment().trim()).subscribe({
      next: (rev) => {
        this.submittingReview.set(false);
        this.reviews.update((list) => [rev, ...list]);
        this.newComment.set('');
        this.toast.success('Review posted!');
      },
      error: (err) => {
        this.submittingReview.set(false);
        this.toast.error(err?.error?.message || 'Unable to post review.');
      }
    });
  }
}
