import { Injectable } from '@angular/core';
import { API_CONFIG } from '../../data/datasources/api.config';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class StripeWebService {
  private stripeLoaderPromise: Promise<any> | null = null;

  private loadStripeSdk(): Promise<any> {
    if (typeof window === 'undefined') return Promise.resolve(null);
    const win = window as any;
    if (win.Stripe) return Promise.resolve(win.Stripe);
    if (this.stripeLoaderPromise) return this.stripeLoaderPromise;

    this.stripeLoaderPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.stripe.com/v3/';
      script.async = true;
      script.onload = () => resolve(win.Stripe);
      script.onerror = () => reject(new Error('Failed to load Stripe.js'));
      document.head.appendChild(script);
    });
    return this.stripeLoaderPromise;
  }

  async createElementsInstance(clientSecret: string, explicitPublishableKey?: string): Promise<{
    stripe: any;
    elements: any;
  }> {
    const StripeFn = await this.loadStripeSdk();
    const pubKey = explicitPublishableKey || API_CONFIG.stripePublishableKey;
    if (!StripeFn || !pubKey) {
      throw new Error(
        'Stripe publishable key is not configured on window.__STRIPE_PUBLISHABLE_KEY__ or backend response.'
      );
    }
    const stripe = StripeFn(pubKey);
    const elements = stripe.elements({
      clientSecret,
      appearance: {
        theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'stripe' : 'night',
        variables: {
          colorPrimary: '#5E17EB',
          borderRadius: '12px'
        }
      }
    });
    return { stripe, elements };
  }
}
