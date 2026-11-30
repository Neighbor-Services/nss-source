import { Component, input } from '@angular/core';

@Component({
  selector: 'ns-performance-badge',
  standalone: true,
  templateUrl: './performance-badge.component.html',
  styleUrl: './performance-badge.component.css'
})
export class PerformanceBadgeComponent {
  readonly type = input<string>('medal'); // 'bolt' | 'star' | 'shield' | 'workspace_premium' | 'medal'
  readonly name = input<string>('Achievement');
  readonly description = input<string>('');

  iconClass(): string {
    switch (this.type()) {
      case 'bolt': return 'fa-bolt badge-bolt';
      case 'star': return 'fa-star badge-star';
      case 'shield': return 'fa-shield-halved badge-shield';
      case 'workspace_premium': return 'fa-crown badge-crown';
      default: return 'fa-medal badge-medal';
    }
  }
}
