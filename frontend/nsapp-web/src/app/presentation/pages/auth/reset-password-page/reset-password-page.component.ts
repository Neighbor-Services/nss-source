import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-reset-password-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './reset-password-page.component.html',
  styleUrl: './reset-password-page.component.css'
})
export class ResetPasswordPageComponent implements OnInit {
  private readonly authUC = inject(AuthUseCases);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly email = signal<string>('');
  readonly otpCode = signal<string>('');
  readonly newPassword = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly loading = signal(false);

  ngOnInit(): void {
    this.email.set(this.route.snapshot.queryParamMap.get('email') || this.tokenStorage.getSavedEmail());
  }

  confirmReset(): void {
    if (this.newPassword().length < 6 || this.newPassword() !== this.confirmPassword()) {
      this.toast.warning('Passwords must match and contain at least 6 characters.');
      return;
    }
    this.loading.set(true);
    this.authUC.confirmPasswordReset(this.email().trim(), this.otpCode().trim(), this.newPassword()).subscribe({
      next: () => {
        this.loading.set(false);
        this.toast.success('Password updated! You can now sign in.');
        this.router.navigate(['/login']);
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.error(err?.error?.message || 'Invalid OTP or password reset failed.');
      }
    });
  }
}
