import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InteractionUseCases, MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { AppointmentItem, ProposalAcceptance } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-provider-jobs-page',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, RouterLink],
  templateUrl: './provider-jobs-page.component.html',
  styleUrl: './provider-jobs-page.component.css'
})
export class ProviderJobsAndTasksPageComponent implements OnInit {
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly interUC = inject(InteractionUseCases);
  private readonly route = inject(ActivatedRoute);

  readonly tasksMode = signal(false);
  readonly loading = signal(true);
  readonly tab = signal<string>('ALL');
  readonly proposals = signal<ProposalAcceptance[]>([]);
  readonly appointments = signal<AppointmentItem[]>([]);

  readonly activeAppointments = computed(() =>
    this.appointments().filter(
      (a) => a.appointment.status !== 'CANCELLED' && a.appointment.status !== 'COMPLETED'
    )
  );

  readonly filteredProposals = computed(() => {
    const t = this.tab();
    return this.proposals().filter((p) => {
      if (t === 'PENDING') return !p.isApproved && !p.request?.done;
      if (t === 'HIRED') return p.isApproved && !p.request?.done;
      if (t === 'COMPLETED') return Boolean(p.request?.done);
      return true;
    });
  });

  ngOnInit(): void {
    const path = this.route.snapshot.routeConfig?.path || '';
    this.tasksMode.set(path.includes('tasks'));
    if (this.tasksMode()) {
      this.tab.set('HIRED');
    }

    this.marketUC.getMyProposals().subscribe({
      next: (rows) => {
        this.proposals.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });

    this.interUC.getAppointments('provider').subscribe({
      next: (apts) => this.appointments.set(apts),
      error: () => {}
    });
  }
}
