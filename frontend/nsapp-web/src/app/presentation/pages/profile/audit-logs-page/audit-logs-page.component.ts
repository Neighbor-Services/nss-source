import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { AuditLogEntry } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-audit-logs-page',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './audit-logs-page.component.html',
  styleUrl: './audit-logs-page.component.css'
})
export class AuditLogsPageComponent implements OnInit {
  private readonly profileUC = inject(ProfileUseCases);
  private readonly session = inject(SessionStore);

  readonly loading = signal(true);
  readonly logs = signal<AuditLogEntry[]>([]);

  ngOnInit(): void {
    this.profileUC.getAuditLogs(this.session.currentUserId()).subscribe({
      next: (rows) => {
        this.logs.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }
}
