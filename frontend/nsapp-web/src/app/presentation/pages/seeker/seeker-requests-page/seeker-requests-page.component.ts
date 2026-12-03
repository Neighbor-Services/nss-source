import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';
import { ServiceRequestItem } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-seeker-requests-page',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './seeker-requests-page.component.html',
  styleUrl: './seeker-requests-page.component.css'
})
export class SeekerRequestsListPageComponent implements OnInit {
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly items = signal<ServiceRequestItem[]>([]);
  readonly tab = signal<string>('ALL');

  readonly filtered = computed(() => {
    const t = this.tab();
    return this.items().filter(({ request }) => {
      if (t === 'OPEN') return !request.done && !request.approved && request.status === 'OPEN';
      if (t === 'ACTIVE') return !request.done && (request.approved || request.status === 'IN_PROGRESS');
      if (t === 'COMPLETED') return request.done || request.status === 'DONE';
      if (t === 'EXPIRED') return request.status === 'EXPIRED' || request.status === 'CANCELLED';
      return true;
    });
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.marketUC.getRequests({ userMe: true }).subscribe({
      next: (rows) => {
        this.items.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  reopen(id: string): void {
    this.marketUC.reopenRequest(id).subscribe({
      next: () => {
        this.toast.success('Service request reopened!');
        this.load();
      },
      error: (err) => this.toast.error(err?.error?.message || err?.error?.error || 'Unable to reopen request.')
    });
  }

  remove(id: string): void {
    this.marketUC.deleteRequest(id).subscribe({
      next: () => {
        this.items.update((list) => list.filter((x) => x.request.id !== id));
        this.toast.info('Service request deleted.');
      },
      error: () => this.toast.error('Unable to delete request.')
    });
  }
}
