import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TokenStorageService } from '../../../../core/services/token-storage.service';

@Component({
  selector: 'ns-onboarding-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './onboarding-page.component.html',
  styleUrl: './onboarding-page.component.css'
})
export class OnboardingPageComponent {
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly router = inject(Router);

  readonly roleTab = signal<'SEEKER' | 'PROVIDER'>('SEEKER');

  markSeen(): void {
    this.tokenStorage.markOnboardingSeen();
  }

  completeOnboarding(target: string): void {
    this.tokenStorage.markOnboardingSeen();
    this.router.navigate([target]);
  }

  browseAsGuest(): void {
    this.tokenStorage.markOnboardingSeen();
    this.tokenStorage.enableGuestMode();
    this.router.navigate(['/home']);
  }
}
