import { Component, ElementRef, OnDestroy, OnInit, viewChild, inject, signal, input, output } from '@angular/core';
import { ConsultationService } from '../../../core/services/consultation.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'ns-consultation-modal',
  standalone: true,
  templateUrl: './consultation-modal.component.html',
  styleUrl: './consultation-modal.component.css'
})
export class ConsultationModalComponent implements OnInit, OnDestroy {
  private readonly consultationService = inject(ConsultationService);
  private readonly toast = inject(ToastService);

  readonly open = input<boolean>(false);
  readonly channelName = input<string>('consultation_room');
  readonly participantName = input<string>('Client');
  readonly close = output<void>();

  readonly localVideo = viewChild<ElementRef<HTMLVideoElement>>('localVideo');
  readonly remoteVideo = viewChild<ElementRef<HTMLVideoElement>>('remoteVideo');

  readonly isConnected = signal(false);
  readonly isMuted = signal(false);
  readonly isCameraOff = signal(false);
  readonly connecting = signal(true);
  readonly callDuration = signal(0);

  readonly mediaStream = signal<MediaStream | null>(null);
  readonly durationTimer = signal<any>(null);

  ngOnInit(): void {
    if (this.open()) {
      this.joinConsultation();
    }
  }

  ngOnDestroy(): void {
    this.endCall();
  }

  joinConsultation(): void {
    this.connecting.set(true);
    this.consultationService.getRTCToken(this.channelName()).subscribe({
      next: (tokenRes) => {
        this.connecting.set(false);
        this.isConnected.set(true);
        this.startLocalStream();
        this.startTimer();
      },
      error: () => {
        this.connecting.set(false);
        this.toast.error('Unable to establish consultation channel.');
        this.onClose();
      }
    });
  }

  private async startLocalStream(): Promise<void> {
    try {
      this.mediaStream.set(await navigator.mediaDevices.getUserMedia({ video: true, audio: true }));
      if (this.localVideo()?.nativeElement) {
      const localEl = this.localVideo()?.nativeElement;
      if (localEl) {
        localEl.srcObject = this.mediaStream();
      }
      }
    } catch {
      this.toast.warning('Camera or microphone access was denied.');
    }
  }

  toggleMute(): void {
    if (!this.mediaStream()) return;
    const audioTrack = this.mediaStream()?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      this.isMuted.set(!audioTrack.enabled);
    }
  }

  toggleCamera(): void {
    if (!this.mediaStream()) return;
    const videoTrack = this.mediaStream()?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      this.isCameraOff.set(!videoTrack.enabled);
    }
  }

  private startTimer(): void {
    this.callDuration.set(0);
    this.durationTimer.set(setInterval(() => {
      this.callDuration.set(this.callDuration() + 1);
    }, 1000));
  }

  formatDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  endCall(): void {
    if (this.durationTimer) {
      if (this.durationTimer()) clearInterval(this.durationTimer());
      this.durationTimer.set(null);
    }
    if (this.mediaStream) {
      this.mediaStream()?.getTracks().forEach((track: MediaStreamTrack) => track.stop());
      this.mediaStream.set(null);
    }
    this.isConnected.set(false);
    this.onClose();
  }

  onClose(): void {
    this.close.emit();
  }
}
