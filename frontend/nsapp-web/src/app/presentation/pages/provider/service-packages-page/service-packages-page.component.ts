import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe } from '@angular/common';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { ServicePackage } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-service-packages-page',
  standalone: true,
  imports: [FormsModule, CurrencyPipe],
  templateUrl: './service-packages-page.component.html',
  styleUrl: './service-packages-page.component.css'
})
export class ServicePackagesPageComponent implements OnInit {
  private readonly profileUC = inject(ProfileUseCases);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);

  readonly name = signal<string>('');
  readonly price = signal<number>(120);
  readonly deliveryTime = signal<number>(1);
  readonly revisions = signal<number>(1);
  readonly description = signal<string>('');
  readonly featuresCsv = signal<string>('');

  readonly packages = signal<ServicePackage[]>([]);
  readonly saving = signal(false);

  ngOnInit(): void {
    this.profileUC.getServicePackages().subscribe({
      next: (list) => this.packages.set(list)
    });
  }

  applyPreset(n: string, p: number, days: number): void {
    this.name.set(n);
    this.price.set(p);
    this.deliveryTime.set(days);
  }

  createPkg(): void {
    if (!this.name().trim() || this.price() <= 0) return;
    this.saving.set(true);
    this.profileUC
      .createServicePackage({
        name: this.name().trim(),
        price: Number(this.price()),
        deliveryTime: Number(this.deliveryTime()) || 1,
        revisions: Number(this.revisions()) || 0,
        description: this.description().trim(),
        features: this.featuresCsv().split(',').map((s) => s.trim()).filter(Boolean)
      })
      .subscribe({
        next: (created) => {
          this.saving.set(false);
          this.packages.update((list) => [created, ...list]);
          this.name.set('');
          this.description.set('');
          this.featuresCsv.set('');
          this.session.refreshProfile();
          this.toast.success('Service package published!');
        },
        error: () => {
          this.saving.set(false);
          this.toast.error('Failed to publish package.');
        }
      });
  }

  removePkg(id: string): void {
    this.profileUC.deleteServicePackage(id).subscribe({
      next: () => {
        this.packages.update((list) => list.filter((p) => p.id !== id));
        this.toast.info('Package deleted.');
      }
    });
  }
}
