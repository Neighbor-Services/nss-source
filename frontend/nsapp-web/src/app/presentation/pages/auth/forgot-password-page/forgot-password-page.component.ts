import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-forgot-password-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './forgot-password-page.component.html',
  styleUrl: './forgot-password-page.component.css'
})
export class ForgotPasswordPageComponent {
  private readonly authUC = inject(AuthUseCases);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly email = signal<string>(this.tokenStorage.getSavedEmail());
  readonly loading = signal(false);

  sendReset(): void {
    if (!this.email().trim()) return;
    this.loading.set(true);
    this.authUC.requestPasswordReset(this.email().trim()).subscribe({
      next: () => {
        this.loading.set(false);
        this.toast.success('Reset OTP sent if an account exists for that email.');
        this.router.navigate(['/reset-password'], { queryParams: { email: this.email().trim() } });
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.error(err?.error?.message || 'Failed to send password reset code.');
      }
    });
  }
}
