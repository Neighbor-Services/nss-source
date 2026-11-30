import { Component, ElementRef, OnDestroy, OnInit, viewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { ToastService } from '../../../../core/services/toast.service';
import { VerificationSubmission } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-provider-verification-page',
  standalone: true,
  imports: [FormsModule, DatePipe, RouterLink],
  templateUrl: './provider-verification-page.component.html',
  styleUrl: './provider-verification-page.component.css'
})
export class ProviderVerificationPageComponent implements OnInit, OnDestroy {
  private readonly profileUC = inject(ProfileUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly videoEl = viewChild<ElementRef<HTMLVideoElement>>('videoEl');

  readonly documentType = signal<string>('DRIVERS_LICENSE');
  readonly frontFile = signal<File | null>(null);
  readonly backFile = signal<File | null>(null);
  readonly selfieFile = signal<File | null>(null);
  readonly tradeFile = signal<File | null>(null);
  readonly licenseNumber = signal<string>('');
  readonly licenseExpiry = signal<string>('');

  readonly submissions = signal<VerificationSubmission[]>([]);
  readonly cameraActive = signal(false);
  readonly submitting = signal(false);
  readonly mediaStream = signal<MediaStream | null>(null);

  ngOnInit(): void {
    this.profileUC.getVerifications().subscribe({
      next: (list) => this.submissions.set(list),
      error: () => {}
    });
  }

  ngOnDestroy(): void {
    this.stopStream();
  }

  pickFile(ev: Event, slot: 'front' | 'back' | 'selfie' | 'trade'): void {
    const f = (ev.target as HTMLInputElement).files?.[0] || null;
    if (slot === 'front') this.frontFile.set(f);
    if (slot === 'back') this.backFile.set(f);
    if (slot === 'selfie') this.selfieFile.set(f);
    if (slot === 'trade') this.tradeFile.set(f);
  }

  async toggleWebcam(): Promise<void> {
    if (this.cameraActive()) {
      this.stopStream();
      return;
    }
    try {
      this.mediaStream.set(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }));
      this.cameraActive.set(true);
      setTimeout(() => {
        if (this.videoEl()?.nativeElement && this.mediaStream) {
          this.videoEl()!.nativeElement.srcObject = this.mediaStream();
        }
      }, 50);
    } catch {
      this.toast.warning('Camera permission unavailable; please select an image file.');
    }
  }

  captureSelfie(): void {
    const video = this.videoEl()?.nativeElement;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (blob) {
        this.selfieFile.set(new File([blob], `selfie_${Date.now()}.jpg`, { type: 'image/jpeg' }));
        this.stopStream();
      }
    }, 'image/jpeg', 0.9);
  }

  private stopStream(): void {
    this.mediaStream()?.getTracks().forEach((t) => t.stop());
    this.mediaStream.set(null);
    this.cameraActive.set(false);
  }

  submitKyc(): void {
    if (!this.frontFile()) {
      this.toast.warning('Document front image is required.');
      return;
    }
    this.submitting.set(true);
    const fd = new FormData();
    fd.append('document_type', this.documentType());
    fd.append('document_front', this.frontFile()!, this.frontFile()!.name);
    if (this.backFile()) fd.append('document_back', this.backFile()!, this.backFile()!.name);
    if (this.selfieFile()) fd.append('selfie', this.selfieFile()!, this.selfieFile()!.name);
    if (this.tradeFile()) fd.append('trade_license', this.tradeFile()!, this.tradeFile()!.name);
    if (this.licenseNumber().trim()) fd.append('license_number', this.licenseNumber().trim());
    if (this.licenseExpiry()) fd.append('license_expiry', this.licenseExpiry());

    this.profileUC.submitVerification(fd).subscribe({
      next: () => {
        this.submitting.set(false);
        this.toast.success('Verification documents submitted for review!');
        this.router.navigate(['/pending-verification']);
      },
      error: (err) => {
        this.submitting.set(false);
        this.toast.error(err?.error?.message || 'Failed to upload verification package.');
      }
    });
  }
}
