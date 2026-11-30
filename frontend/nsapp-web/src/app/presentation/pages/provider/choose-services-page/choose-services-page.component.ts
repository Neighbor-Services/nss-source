import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-choose-services-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './choose-services-page.component.html',
  styleUrl: './choose-services-page.component.css'
})
export class ChooseServicesPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly search = signal<string>('');
  readonly selectedIds = signal<string[]>([]);
  readonly saving = signal(false);

  readonly maxAllowed = computed(() => this.session.profile()?.maxCatalogServices || 5);

  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.session.catalogServices().filter(
      (s) => !q || s.name.toLowerCase().includes(q) || (s.categoryName || '').toLowerCase().includes(q)
    );
  });

  ngOnInit(): void {
    if (this.session.catalogServices().length === 0) {
      this.session.loadPublicCatalog();
    }
    const p = this.session.profile();
    if (p?.catalogServiceIds) {
      this.selectedIds.set([...p.catalogServiceIds]);
    }
  }

  isSelected(id: string): boolean {
    return this.selectedIds().includes(id);
  }

  toggleService(id: string): void {
    const curr = this.selectedIds();
    if (curr.includes(id)) {
      this.selectedIds.set(curr.filter((x) => x !== id));
      return;
    }
    if (curr.length >= this.maxAllowed()) {
      this.toast.warning(`Your current plan supports up to ${this.maxAllowed()} catalog services.`);
      return;
    }
    this.selectedIds.set([...curr, id]);
  }

  saveServices(): void {
    const ids = this.selectedIds();
    if (ids.length === 0) {
      this.toast.warning('Please select at least one trade service.');
      return;
    }
    this.saving.set(true);
    const names = this.session
      .catalogServices()
      .filter((s) => ids.includes(s.id))
      .map((s) => s.name);

    this.profileUC
      .updateProfile({
        userType: 'PROVIDER',
        catalogServiceIds: ids,
        service: names.join(', ')
      })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.session.profile.set(updated);
          this.session.tokenStorage.setMode('PROVIDER');
          this.toast.success('Trade services updated!');
          this.router.navigate(['/home']);
        },
        error: (err) => {
          this.saving.set(false);
          this.toast.error(err?.error?.message || 'Failed to update trade services.');
        }
      });
  }
}
