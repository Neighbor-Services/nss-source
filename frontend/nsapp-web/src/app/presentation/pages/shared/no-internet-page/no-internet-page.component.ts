import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-no-internet-page',
  standalone: true,
  templateUrl: './no-internet-page.component.html',
  styleUrl: './no-internet-page.component.css'
})
export class NoInternetPageComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly isChecking = signal(false);

  ngOnInit(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.toast.success('Internet connection restored!');
        this.router.navigate(['/home']);
      });
    }
  }

  async checkConnection(): Promise<void> {
    this.isChecking.set(true);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        // Simple ping check to verify live connectivity
        const res = await fetch('/api/v1/services/categories/', { method: 'HEAD', cache: 'no-store' });
        if (res.ok || res.status < 500) {
          this.toast.success('Connection restored!');
          this.router.navigate(['/home']);
          return;
        }
      }
      this.toast.error('Still offline. Please check your network connection.');
    } catch {
      this.toast.error('Unable to reach Neighbor Services server.');
    } finally {
      this.isChecking.set(false);
    }
  }
}
