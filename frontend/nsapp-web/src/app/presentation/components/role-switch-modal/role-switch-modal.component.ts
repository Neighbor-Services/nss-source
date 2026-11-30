import { Component, inject, signal, input, output } from '@angular/core';
import { SessionStore } from '../../../core/state/session.store';

@Component({
  selector: 'ns-role-switch-modal',
  standalone: true,
  templateUrl: './role-switch-modal.component.html',
  styleUrl: './role-switch-modal.component.css'
})
export class RoleSwitchModalComponent {
  readonly session = inject(SessionStore);

  readonly targetRole = input<'SEEKER' | 'PROVIDER'>('SEEKER');
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  readonly isSwitching = signal(false);

  async onConfirm(): Promise<void> {
    this.isSwitching.set(true);
    try {
      await this.session.switchDashboardMode(this.targetRole());
      this.confirmed.emit();
    } finally {
      this.isSwitching.set(false);
    }
  }
}
