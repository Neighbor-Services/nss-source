import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'ns-account-suspended-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './account-suspended-page.component.html',
  styleUrl: './account-suspended-page.component.css'
})
export class AccountSuspendedPageComponent {
  private readonly route = inject(ActivatedRoute);

  readonly reason = signal(
    this.route.snapshot.queryParamMap.get('reason') ||
    'Your account has been suspended by administration.'
  );

  readonly supportEmail = signal(
    this.route.snapshot.queryParamMap.get('supportEmail') ||
    'support@neighborservices.app'
  );
}
