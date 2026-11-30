import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { InteractionUseCases } from '../../../../core/usecases/domain.usecases';
import { LegalDocument } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-legal-page',
  standalone: true,
  templateUrl: './legal-page.component.html',
  styleUrl: './legal-page.component.css'
})
export class LegalDocumentPageComponent implements OnInit {
  private readonly interUC = inject(InteractionUseCases);
  private readonly route = inject(ActivatedRoute);

  readonly docType = signal<string>('TERMS');
  readonly loading = signal(true);
  readonly docs = signal<LegalDocument[]>([]);

  ngOnInit(): void {
    const initial = this.route.snapshot.queryParamMap.get('type') || 'TERMS';
    this.load(initial.toUpperCase());
  }

  load(type: string): void {
    this.docType.set(type);
    this.loading.set(true);
    this.interUC.getLegalDocuments(type).subscribe({
      next: (list) => {
        this.docs.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }
}
