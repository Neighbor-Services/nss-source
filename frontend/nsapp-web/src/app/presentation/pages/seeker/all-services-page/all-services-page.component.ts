import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../../core/state/session.store';
import { CatalogService } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-all-services-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './all-services-page.component.html',
  styleUrl: './all-services-page.component.css'
})
export class AllServicesPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  readonly searchTerm = signal<string>('');
  readonly selectedCategoryId = signal('');

  readonly filteredServices = computed<CatalogService[]>(() => {
    const catId = this.selectedCategoryId();
    const q = this.searchTerm().trim().toLowerCase();
    return this.session.catalogServices().filter((s) => {
      if (catId && s.categoryId !== catId) return false;
      if (q && !s.name.toLowerCase().includes(q) && !(s.categoryName || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  ngOnInit(): void {
    if (this.session.catalogServices().length === 0) {
      this.session.loadPublicCatalog();
    }
  }
}
