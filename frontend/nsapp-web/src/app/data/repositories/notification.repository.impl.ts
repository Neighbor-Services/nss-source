import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { NotificationRepository } from '../../core/repositories/contracts.repository';
import { AppNotification } from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import { mapNotification, unwrapList } from '../mappers/domain.mapper';

@Injectable({ providedIn: 'root' })
export class NotificationRepositoryImpl extends NotificationRepository {
  private readonly http = inject(HttpClient);

  getNotifications(limit = 50): Observable<AppNotification[]> {
    return this.http
      .get<unknown>(`${API_CONFIG.baseUrl}/notifications/`, {
        params: new HttpParams().set('limit', String(limit))
      })
      .pipe(map((res) => unwrapList(res).map(mapNotification)));
  }

  markAsRead(id: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/notifications/${encodeURIComponent(id)}/mark_as_read/`, {})
      .pipe(map(() => true));
  }

  markAllAsRead(): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/notifications/mark_all_as_read/`, {})
      .pipe(map(() => true));
  }

  registerDeviceToken(token: string, platform = 'WEB', deviceId?: string): Observable<boolean> {
    const payload = {
      token,
      platform,
      device_id: deviceId || (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 50) : 'web-client')
    };
    return this.http.post<unknown>(`${API_CONFIG.baseUrl}/notifications/tokens/`, payload).pipe(
      map(() => true)
    );
  }

  unregisterDeviceToken(token?: string): Observable<boolean> {
    return this.http.delete<unknown>(`${API_CONFIG.baseUrl}/notifications/tokens/`, {
      body: token ? { token } : {}
    }).pipe(
      map(() => true)
    );
  }
}
