import { Component, OnInit, computed, inject, signal } from '@angular/core';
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

  readonly activeTab = signal<'ALL' | 'UNREAD' | 'APPOINTMENT' | 'PAYMENT'>('ALL');
  readonly selectedNotif = signal<AppNotification | null>(null);

  readonly visibleNotifications = computed(() => {
    const all = this.session.notifications();
    const base = this.session.isProviderMode()
      ? all
      : all.filter((n) => n.notificationType !== 'BROADCAST_REQUEST');

    const tab = this.activeTab();
    if (tab === 'UNREAD') return base.filter((n) => !n.isRead);
    if (tab === 'APPOINTMENT') return base.filter((n) => (n.notificationType || '').toUpperCase().includes('APPOINTMENT') || (n.notificationType || '').toUpperCase().includes('REQUEST'));
    if (tab === 'PAYMENT') return base.filter((n) => (n.notificationType || '').toUpperCase().includes('PAYMENT') || (n.notificationType || '').toUpperCase().includes('PAYOUT') || (n.notificationType || '').toUpperCase().includes('REFUND'));
    return base;
  });

  readonly unreadCount = computed(() =>
    this.session.notifications().filter((n) => !n.isRead).length
  );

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
    this.selectedNotif.set(n);
  }

  navigateFromNotification(n: AppNotification): void {
    this.selectedNotif.set(null);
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
