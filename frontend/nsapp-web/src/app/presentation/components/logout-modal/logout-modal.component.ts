import { Component, inject, input, output } from '@angular/core';
import { SessionStore } from '../../../core/state/session.store';

@Component({
  selector: 'ns-logout-modal',
  standalone: true,
  templateUrl: './logout-modal.component.html',
  styleUrl: './logout-modal.component.css'
})
export class LogoutModalComponent {
  readonly session = inject(SessionStore);

  readonly accountType = input<string | undefined>(undefined);
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  onConfirm(): void {
    this.confirmed.emit();
    this.session.signOut();
  }
}
