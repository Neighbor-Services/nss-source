import { Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../../core/state/session.store';

@Component({
  selector: 'ns-profile-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './profile-page.component.html',
  styleUrl: './profile-page.component.css'
})
export class ProfilePageComponent implements OnInit {
  readonly session = inject(SessionStore);

  readonly completionPct = computed(() => {
    const p = this.session.profile();
    if (!p) return 0;
    let pts = 0;
    if (p.firstName) pts += 20;
    if (p.phone) pts += 15;
    if (p.city || p.address) pts += 20;
    if (p.profilePictureUrl) pts += 20;
    if (p.bio) pts += 15;
    if (p.isIdentityVerified || p.userType === 'SEEKER') pts += 10;
    return Math.min(100, pts);
  });

  ngOnInit(): void {
    this.session.refreshProfile();
  }
}
