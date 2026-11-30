import { Component, OnInit, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { NotificationUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { AppNotification } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-notifications-page',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './notifications-page.component.html',
  styleUrl: './notifications-page.component.css'
})
export class NotificationsPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly notifUC = inject(NotificationUseCases);
  private readonly router = inject(Router);

  readonly visibleNotifications = computed(() => {
    const all = this.session.notifications();
    if (this.session.isProviderMode()) return all;
    return all.filter((n) => n.notificationType !== 'BROADCAST_REQUEST');
  });

  ngOnInit(): void {
    this.session.refreshNotifications();
  }

  markAllRead(): void {
    this.notifUC.markAllAsRead().subscribe({
      next: () => this.session.refreshNotifications()
    });
  }

  openNotification(n: AppNotification): void {
    if (!n.isRead) {
      this.notifUC.markAsRead(n.id).subscribe({
        next: () => this.session.refreshNotifications()
      });
    }
    const d = n.data || {};
    if (d['appointment_id']) {
      this.router.navigate([this.session.isProviderMode() ? '/provider-appointments' : '/seeker-appointment-list']);
    } else if (d['request_id']) {
      this.router.navigate([
        this.session.isProviderMode() ? '/provider/requests' : '/requests',
        String(d['request_id'])
      ]);
    } else if (d['dispute_id']) {
      this.router.navigate(['/dispute']);
    } else if (d['sender_id']) {
      this.router.navigate(['/chat', String(d['sender_id'])]);
    }
  }
}
