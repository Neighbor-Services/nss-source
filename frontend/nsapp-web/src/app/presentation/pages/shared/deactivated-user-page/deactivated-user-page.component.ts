import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SessionStore } from '../../../../core/state/session.store';

@Component({
  selector: 'ns-deactivated-user-page',
  standalone: true,
  templateUrl: './deactivated-user-page.component.html',
  styleUrl: './deactivated-user-page.component.css'
})
export class DeactivatedUserPageComponent {
  readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  signOut(): void {
    this.session.signOut();
  }

  contactSupport(): void {
    window.location.href = 'mailto:support@neighborservices.app?subject=Account%20Deactivation%20Appeal';
  }
}
