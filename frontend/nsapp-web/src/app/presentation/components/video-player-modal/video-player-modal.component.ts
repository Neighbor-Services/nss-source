import { Component, signal, input, output } from '@angular/core';

@Component({
  selector: 'ns-video-player-modal',
  standalone: true,
  templateUrl: './video-player-modal.component.html',
  styleUrl: './video-player-modal.component.css'
})
export class VideoPlayerModalComponent {
  readonly videoUrl = input.required<string>();
  readonly title = input<string>('Job Video Attachment');
  readonly closed = output<void>();

  readonly isMuted = signal(false);

  toggleMute(video: HTMLVideoElement): void {
    video.muted = !video.muted;
    this.isMuted.set(video.muted);
  }

  toggleFullscreen(container: HTMLElement): void {
    if (!document.fullscreenElement) {
      container.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
}
