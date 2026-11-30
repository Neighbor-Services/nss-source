import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-report-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './report-page.component.html',
  styleUrl: './report-page.component.css'
})
export class ReportPageComponent implements OnInit {
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly resourceType = signal<string>('GENERAL');
  readonly resourceId = signal<string>('');
  readonly reportedUserId = signal<string>('');
  readonly reason = signal<string>('Fraud & Impersonation');
  readonly title = signal<string>('');
  readonly description = signal<string>('');
  readonly files = signal<File[]>([]);
  readonly submitting = signal(false);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    if (q.get('resourceType')) this.resourceType.set(q.get('resourceType')!);
    if (q.get('resourceId')) this.resourceId.set(q.get('resourceId')!);
    if (q.get('reportedUserId')) {
      this.reportedUserId.set(q.get('reportedUserId')!);
      this.resourceType.set('USER');
    }
    if (q.get('targetName')) {
      this.title.set(`Report regarding ${q.get('targetName')}`);
    }
  }

  onFiles(ev: Event): void {
    const list = (ev.target as HTMLInputElement).files;
    this.files.set(list ? Array.from(list).slice(0, 5) : []);
  }

  submitReport(): void {
    if (!this.description().trim()) return;
    this.submitting.set(true);
    this.interUC
      .submitReport(
        {
          reportedUserId: this.reportedUserId() || undefined,
          resourceType: this.resourceType(),
          resourceId: this.resourceId() || undefined,
          reason: this.reason(),
          title: this.title().trim() || this.reason(),
          description: this.description().trim()
        },
        this.files()
      )
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.toast.success('Report submitted to Trust & Safety.');
          this.router.navigate(['/home']);
        },
        error: (err) => {
          this.submitting.set(false);
          this.toast.error(err?.error?.message || 'Failed to submit report.');
        }
      });
  }
}
