import { Injectable } from '@angular/core';
import { API_CONFIG } from '../../data/datasources/api.config';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface GoogleIdentity {
  idToken: string;
  email: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class GoogleAuthService {
  private loader: Promise<any> | null = null;

  get isConfigured(): boolean {
    return Boolean(API_CONFIG.googleClientId);
  }

  private loadSdk(): Promise<any> {
    const win = window as any;
    if (win.google?.accounts?.id) return Promise.resolve(win.google);
    if (this.loader) return this.loader;
    this.loader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => resolve(win.google);
      script.onerror = () => reject(new Error('Failed to load Google Sign-In'));
      document.head.appendChild(script);
    });
    return this.loader;
  }

  private decode(idToken: string): { email: string; name: string } {
    try {
      const payload = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return { email: String(payload.email || ''), name: String(payload.name || '') };
    } catch {
      return { email: '', name: '' };
    }
  }

  /** Renders the official Google button into the container and resolves on credential. */
  async renderButton(container: HTMLElement, onIdentity: (id: GoogleIdentity) => void): Promise<void> {
    if (!this.isConfigured) return;
    const google = await this.loadSdk();
    google.accounts.id.initialize({
      client_id: API_CONFIG.googleClientId,
      callback: (res: { credential: string }) => {
        const info = this.decode(res.credential);
        onIdentity({ idToken: res.credential, ...info });
      }
    });
    google.accounts.id.renderButton(container, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
  }
}
