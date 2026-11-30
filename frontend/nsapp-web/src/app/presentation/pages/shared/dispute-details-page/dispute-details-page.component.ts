import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { DisputeCase } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-dispute-details-page',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './dispute-details-page.component.html',
  styleUrl: './dispute-details-page.component.css'
})
export class DisputeDetailsPageComponent implements OnInit {
  private readonly interUC = inject(InteractionUseCases);
  private readonly route = inject(ActivatedRoute);

  readonly loading = signal(true);
  readonly dispute = signal<DisputeCase | null>(null);

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') || this.route.snapshot.queryParamMap.get('id');
    this.interUC.getDisputes().subscribe({
      next: (list) => {
        if (id) {
          const match = list.find((d) => d.id === id);
          this.dispute.set(match || list[0] || null);
        } else {
          this.dispute.set(list[0] || null);
        }
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  statusBadgeClass(status?: string): string {
    switch (status?.toUpperCase()) {
      case 'RESOLVED':
        return 'ns-badge-success';
      case 'REJECTED':
      case 'CANCELLED':
        return 'ns-badge-danger';
      case 'ESCALATED':
        return 'ns-badge-warning';
      default:
        return 'ns-badge-primary';
    }
  }
}
