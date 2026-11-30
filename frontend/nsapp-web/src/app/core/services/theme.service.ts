import { Injectable, signal } from '@angular/core';

const THEME_KEY = 'ns_theme_mode';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly theme = signal<'dark' | 'light'>(this.loadInitial());

  constructor() {
    this.applyTheme(this.theme());
  }

  private loadInitial(): 'dark' | 'light' {
    if (typeof localStorage === 'undefined') return 'dark';
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  }

  toggle(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.setTheme(next);
  }

  setTheme(mode: 'dark' | 'light'): void {
    this.theme.set(mode);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_KEY, mode);
    }
    this.applyTheme(mode);
  }

  private applyTheme(mode: 'dark' | 'light'): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', mode);
    }
  }
}
