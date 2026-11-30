import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-change-password-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './change-password-page.component.html',
  styleUrl: './change-password-page.component.css'
})
export class ChangePasswordPageComponent {
  private readonly authUC = inject(AuthUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly oldPassword = signal<string>('');
  readonly newPassword = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly saving = signal(false);

  updatePw(): void {
    if (this.newPassword.length < 6 || this.newPassword !== this.confirmPassword) {
      this.toast.warning('New passwords must match and be at least 6 characters.');
      return;
    }
    this.saving.set(true);
    this.authUC.changePassword(this.oldPassword(), this.newPassword()).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success('Password updated successfully.');
        this.router.navigate(['/settings']);
      },
      error: (err) => {
        this.saving.set(false);
        this.toast.error(err?.error?.message || 'Incorrect current password.');
      }
    });
  }
}
