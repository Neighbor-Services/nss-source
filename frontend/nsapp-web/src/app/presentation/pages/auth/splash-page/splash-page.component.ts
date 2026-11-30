import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'ns-splash-page',
  standalone: true,
  templateUrl: './splash-page.component.html',
  styleUrl: './splash-page.component.css'
})
export class SplashPageComponent implements OnInit {
  private readonly session = inject(SessionStore);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly router = inject(Router);

  async ngOnInit(): Promise<void> {
    this.session.loadPublicCatalog();

    if (!this.tokenStorage.hasSeenOnboarding() && !this.tokenStorage.getAccessToken()) {
      this.router.navigate(['/onboarding'], { replaceUrl: true });
      return;
    }

    if (this.tokenStorage.isGuest() && !this.tokenStorage.getAccessToken()) {
      this.router.navigate(['/home'], { replaceUrl: true });
      return;
    }

    if (!this.tokenStorage.getAccessToken()) {
      this.router.navigate(['/login'], { replaceUrl: true });
      return;
    }

    try {
      const profile = await firstValueFrom(this.profileUC.getMyProfile());
      this.session.profile.set(profile);
      await this.session.bootstrapSession();

      if (!this.session.isProfileComplete(profile)) {
        this.router.navigate(['/add-profile'], { replaceUrl: true });
        return;
      }
      if (profile.userType === 'PROVIDER' && profile.catalogServiceIds.length === 0) {
        this.router.navigate(['/choose-services'], { replaceUrl: true });
        return;
      }
      this.router.navigate(['/home'], { replaceUrl: true });
    } catch {
      this.tokenStorage.clearTokens();
      this.router.navigate(['/login'], { replaceUrl: true });
    }
  }
}
