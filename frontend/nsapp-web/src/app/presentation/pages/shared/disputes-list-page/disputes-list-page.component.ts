import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { DisputeCase } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-disputes-list-page',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './disputes-list-page.component.html',
  styleUrl: './disputes-list-page.component.css'
})
export class DisputesListPageComponent implements OnInit {
  private readonly interUC = inject(InteractionUseCases);

  readonly loading = signal(true);
  readonly disputes = signal<DisputeCase[]>([]);
  readonly filter = signal<string>('ALL');
  readonly selectedDispute = signal<DisputeCase | null>(null);

  readonly filteredDisputes = computed(() => {
    const f = this.filter();
    return this.disputes().filter((d) => {
      if (f === 'ACTIVE') return d.status === 'OPEN' || d.status === 'ESCALATED';
      if (f === 'RESOLVED') return d.status === 'RESOLVED' || d.status === 'REJECTED';
      return true;
    });
  });

  ngOnInit(): void {
    this.interUC.getDisputes().subscribe({
      next: (list) => {
        this.disputes.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }
}
