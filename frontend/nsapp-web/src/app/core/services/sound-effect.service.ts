import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class SoundEffectService {
  private sirenAudio: HTMLAudioElement | null = null;
  private isSirenActive = false;

  /**
   * Plays a success chime (uses Web Audio API synthesized tone for zero asset dependency)
   */
  playSuccessVerificationSound(): void {
    try {
      this.playTone(587.33, 0.12, () => {
        setTimeout(() => this.playTone(880, 0.2), 60);
      });
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([100, 50, 150]);
      }
    } catch {}
  }

  /**
   * Plays an alert warning tone and haptic sequence
   */
  playInvalidCodeAlertSound(): void {
    try {
      this.playTone(220, 0.2, () => {
        setTimeout(() => this.playTone(180, 0.3), 80);
      });
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([200, 100, 200, 100, 200]);
      }
    } catch {}
  }

  /**
   * Starts looping emergency siren alert
   */
  startEmergencyAlert(): void {
    if (this.isSirenActive) return;
    this.isSirenActive = true;
    try {
      if (!this.sirenAudio) {
        this.sirenAudio = new Audio('sounds/emergency_siren.wav');
        this.sirenAudio.loop = true;
      }
      this.sirenAudio.play().catch(() => {
        // Fallback to synthesized warble
        this.startSynthSiren();
      });
    } catch {
      this.startSynthSiren();
    }
  }

  stopEmergencyAlert(): void {
    this.isSirenActive = false;
    if (this.sirenAudio) {
      this.sirenAudio.pause();
      this.sirenAudio.currentTime = 0;
    }
  }

  private synthTimer: any = null;
  private startSynthSiren(): void {
    if (!this.isSirenActive) return;
    let high = true;
    this.synthTimer = setInterval(() => {
      if (!this.isSirenActive) {
        clearInterval(this.synthTimer);
        return;
      }
      this.playTone(high ? 960 : 770, 0.25);
      high = !high;
    }, 300);
  }

  private playTone(freq: number, durationSec: number, onEnd?: () => void): void {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationSec);
      osc.onended = () => {
        ctx.close();
        if (onEnd) onEnd();
      };
    } catch {}
  }
}
