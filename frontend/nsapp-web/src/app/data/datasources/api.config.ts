export interface AppRuntimeConfig {
  readonly baseUrl: string;
  readonly domainUrl: string;
  readonly wsUrl: string;
  readonly stripePublishableKey: string;
  readonly googleClientId: string;
}

function resolveDomainUrl(): string {
  if (typeof window !== 'undefined') {
    const win = window as unknown as Record<string, unknown>;
    if (typeof win['__API_BASE_URL__'] === 'string' && win['__API_BASE_URL__']) {
      return (win['__API_BASE_URL__'] as string).replace(/\/api\/v1\/?$/, '');
    }
    const hostname = window.location.hostname;
    if (hostname.includes('staging')) {
      return 'https://staging-api.neighborservice.com';
    }
    if (hostname.includes('dev.neighborservice.com')) {
      return 'https://dev.neighborservice.com';
    }
    if (hostname.includes('neighborservice.com') || hostname.includes('neighborservices.com')) {
      return 'https://api.neighborservice.com';
    }
  }
  return 'http://localhost:8000';
}

function resolveWsUrl(domainUrl: string): string {
  if (typeof window !== 'undefined') {
    const win = window as unknown as Record<string, unknown>;
    if (typeof win['__WS_BASE_URL__'] === 'string' && win['__WS_BASE_URL__']) {
      return win['__WS_BASE_URL__'] as string;
    }
  }
  return domainUrl.replace(/^https:\/\//, 'wss://').replace(/^http:\/\//, 'ws://');
}

export const API_CONFIG: AppRuntimeConfig = {
  get domainUrl(): string {
    return resolveDomainUrl();
  },
  get baseUrl(): string {
    return `${resolveDomainUrl()}/api/v1`;
  },
  get wsUrl(): string {
    return resolveWsUrl(resolveDomainUrl());
  },
  get googleClientId(): string {
    if (typeof window !== 'undefined') {
      const win = window as unknown as Record<string, unknown>;
      if (typeof win['__GOOGLE_CLIENT_ID__'] === 'string') return win['__GOOGLE_CLIENT_ID__'] as string;
    }
    return '';
  },
  get stripePublishableKey(): string {
    if (typeof window !== 'undefined') {
      const win = window as unknown as Record<string, unknown>;
      if (typeof win['__STRIPE_PUBLISHABLE_KEY__'] === 'string') {
        return win['__STRIPE_PUBLISHABLE_KEY__'] as string;
      }
    }
    return '';
  }
};

/**
 * Resolves media URLs stored by GoStore / backend-go into browser-loadable URLs,
 * matching Flutter's MediaUtils.resolveMediaUrl().
 */
export function resolveMediaUrl(raw?: string | null): string {
  if (!raw || !raw.trim()) {
    return '';
  }
  let clean = raw.trim();
  if (clean.startsWith('data:') || clean.startsWith('blob:')) {
    return clean;
  }
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    if (
      clean.includes('localhost:8000') ||
      clean.includes('127.0.0.1:8000') ||
      clean.includes('10.0.2.2:8000')
    ) {
      clean = clean
        .replace('http://localhost:8000', API_CONFIG.domainUrl)
        .replace('http://127.0.0.1:8000', API_CONFIG.domainUrl)
        .replace('http://10.0.2.2:8000', API_CONFIG.domainUrl);
    }
    return clean;
  }
  if (clean.startsWith('/media/')) {
    return `${API_CONFIG.domainUrl}${clean}`;
  }
  if (clean.startsWith('media/')) {
    return `${API_CONFIG.domainUrl}/${clean}`;
  }
  if (clean.startsWith('/')) {
    return `${API_CONFIG.domainUrl}${clean}`;
  }
  return `${API_CONFIG.domainUrl}/media/${clean}`;
}

export function createChatRoomId(senderId: string, receiverId: string): string {
  return [senderId || '', receiverId || ''].sort().join('_');
}
