import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-register-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './register-page.component.html',
  styleUrl: './register-page.component.css'
})
export class RegisterPageComponent {
  private readonly authUC = inject(AuthUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly userType = signal<'SEEKER' | 'PROVIDER'>('SEEKER');
  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly acceptedTerms = signal<boolean>(false);

  readonly loading = signal(false);
  readonly errorMsg = signal('');

  submitRegister(): void {
    this.errorMsg.set('');
    if (!this.email().trim() || this.password().length < 6) {
      this.errorMsg.set('Please enter a valid email and a password of at least 6 characters.');
      return;
    }
    if (this.password() !== this.confirmPassword()) {
      this.errorMsg.set('Passwords do not match.');
      return;
    }
    if (!this.acceptedTerms()) {
      this.errorMsg.set('Please accept the Terms of Service and Privacy Policy.');
      return;
    }

    this.loading.set(true);
    this.authUC
      .register({
        email: this.email().trim(),
        password: this.password(),
        userType: this.userType()
      })
      .subscribe({
        next: () => {
          this.loading.set(false);
          this.toast.success('Account created! Enter the 4-digit OTP sent to your email.');
          this.router.navigate(['/otp'], { queryParams: { email: this.email().trim() } });
        },
        error: (err) => {
          this.loading.set(false);
          const body = err?.error;
          this.errorMsg.set(String(body?.message || body?.errors || body?.error || 'Registration failed.'));
        }
      });
  }
}
