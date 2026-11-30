import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { TokenStorageService } from '../../../../core/services/token-storage.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-otp-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './otp-page.component.html',
  styleUrl: './otp-page.component.css'
})
export class OtpPageComponent implements OnInit {
  private readonly authUC = inject(AuthUseCases);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly email = signal<string>('');
  readonly otpCode = signal<string>('');
  readonly loading = signal(false);
  readonly resending = signal(false);

  ngOnInit(): void {
    this.email.set(this.route.snapshot.queryParamMap.get('email') || this.tokenStorage.getSavedEmail());
  }

  verify(): void {
    if (!this.email().trim() || !this.otpCode().trim()) {
      this.toast.warning('Please enter both email and OTP code.');
      return;
    }
    this.loading.set(true);
    this.authUC.verifyOtp(this.email().trim(), this.otpCode().trim()).subscribe({
      next: () => {
        this.loading.set(false);
        this.toast.success('Email verified! Please sign in.');
        this.router.navigate(['/login']);
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.error(err?.error?.message || err?.error?.detail || 'Invalid or expired OTP code.');
      }
    });
  }

  resend(): void {
    if (!this.email().trim()) return;
    this.resending.set(true);
    this.authUC.resendOtp(this.email().trim()).subscribe({
      next: () => {
        this.resending.set(false);
        this.toast.info('A fresh verification code has been sent.');
      },
      error: () => {
        this.resending.set(false);
        this.toast.error('Unable to resend OTP right now.');
      }
    });
  }
}
