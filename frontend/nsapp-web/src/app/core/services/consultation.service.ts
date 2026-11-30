import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, of } from 'rxjs';
import { API_CONFIG } from '../../data/datasources/api.config';

export interface RTCTokenResponse {
  token?: string;
  app_id?: string;
  channel?: string;
  uid?: number;
  [key: string]: unknown;
}

export interface RTMTokenResponse {
  token?: string;
  app_id?: string;
  user_id?: string;
  [key: string]: unknown;
}

@Injectable({ providedIn: 'root' })
export class ConsultationService {
  private readonly http = inject(HttpClient);

  getRTCToken(channelName: string, uid = 0): Observable<RTCTokenResponse | null> {
    const cacheKey = `rtc_token_${channelName}_${uid}`;
    const cached = localStorage.getItem(cacheKey);

    return new Observable((subscriber) => {
      if (cached) {
        try {
          subscriber.next(JSON.parse(cached));
        } catch {}
      }

      this.http.get<RTCTokenResponse>(`${API_CONFIG.baseUrl}/consultations/rtc-token/`, {
        params: { channel_name: channelName, uid: uid.toString() }
      }).pipe(
        catchError(() => of(cached ? JSON.parse(cached) : null))
      ).subscribe({
        next: (res) => {
          if (res) {
            localStorage.setItem(cacheKey, JSON.stringify(res));
          }
          subscriber.next(res);
          subscriber.complete();
        },
        error: (err) => subscriber.error(err)
      });
    });
  }

  getRTMToken(): Observable<RTMTokenResponse | null> {
    const cacheKey = 'rtm_token';
    const cached = localStorage.getItem(cacheKey);

    return new Observable((subscriber) => {
      if (cached) {
        try {
          subscriber.next(JSON.parse(cached));
        } catch {}
      }

      this.http.get<RTMTokenResponse>(`${API_CONFIG.baseUrl}/consultations/rtm-token/`).pipe(
        catchError(() => of(cached ? JSON.parse(cached) : null))
      ).subscribe({
        next: (res) => {
          if (res) {
            localStorage.setItem(cacheKey, JSON.stringify(res));
          }
          subscriber.next(res);
          subscriber.complete();
        },
        error: (err) => subscriber.error(err)
      });
    });
  }
}
