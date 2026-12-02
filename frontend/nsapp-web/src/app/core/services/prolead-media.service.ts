import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { API_CONFIG } from '../../data/datasources/api.config';

const GOSTORE_URL = 'https://file.proleadsolutions.co';
const GOSTORE_API_KEY = 'gst_4ae1de61350f5eaf25af107fb8f956f8cddc77c75b666a50';

function resolveGoStoreBucket(): string {
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : undefined;
  const configured = win?.['__GOSTORE_BUCKET__'];
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const isStaging = host.includes('staging') || host === 'localhost' || host === '127.0.0.1';
  return isStaging ? 'neighborservice-stage' : 'neighborservice';
}

@Injectable({ providedIn: 'root' })
export class ProleadMediaService {
  private readonly http = inject(HttpClient);

  /**
   * Mirrors Flutter's MediaUtils._executeUpload:
   * 1. Direct upload to Prolead GoStore (https://file.proleadsolutions.co/v0/b/neighborservice/o?name=...)
   * 2. Automatic fallback to backend-go /api/v1/media/upload/ if direct upload fails (e.g. CORS).
   */
  uploadFile(file: File, subfolder = 'uploads'): Observable<string> {
    const bucket = resolveGoStoreBucket();
    const cleanSub = subfolder.replace(/^\/+|\/+$/g, '') || 'uploads';
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectPath = `${cleanSub}/${Date.now()}_${safeName}`;
    const directUrl = `${GOSTORE_URL}/v0/b/${encodeURIComponent(bucket)}/o?name=${encodeURIComponent(objectPath)}`;

    return from(
      fetch(directUrl, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          Authorization: `Bearer ${GOSTORE_API_KEY}`,
          'X-API-Key': GOSTORE_API_KEY
        },
        body: file
      }).then(async (res) => {
        if (!res.ok) throw new Error(`GoStore HTTP ${res.status}`);
        const data = await res.json().catch(() => ({}));
        const url = String(data?.downloadUrl || data?.url || '');
        if (url.startsWith('http')) return url;
        return `${GOSTORE_URL}/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
      })
    ).pipe(
      catchError(() => this.uploadViaBackendProxy(file, cleanSub)),
      switchMap((url) => of(url))
    );
  }

  private uploadViaBackendProxy(file: File, subfolder: string): Observable<string> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('subfolder', subfolder);
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/media/upload/`, fd)
      .pipe(map((res) => String(res?.url || res?.data?.url || '')));
  }
}
