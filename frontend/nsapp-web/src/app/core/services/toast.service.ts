import { Injectable, signal } from '@angular/core';

export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'warning' | 'info';
  title?: string;
  message: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 1;
  readonly toasts = signal<ToastItem[]>([]);

  show(type: ToastItem['type'], message: string, title?: string, durationMs = 4200): void {
    const id = this.seq++;
    this.toasts.update((list) => [...list, { id, type, message, title }]);
    setTimeout(() => this.dismiss(id), durationMs);
  }

  success(message: string, title?: string): void {
    this.show('success', message, title);
  }

  error(message: string, title?: string): void {
    this.show('error', message, title, 5500);
  }

  warning(message: string, title?: string): void {
    this.show('warning', message, title);
  }

  info(message: string, title?: string): void {
    this.show('info', message, title);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
