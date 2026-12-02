import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map, switchMap } from 'rxjs';
import { ProfileRepository } from '../../core/repositories/contracts.repository';
import {
  AboutDetail,
  AboutInfo,
  AuditLogEntry,
  CheckrBackgroundStatus,
  PortfolioItem,
  Profile,
  ReviewItem,
  ServicePackage,
  VerificationSubmission
} from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import {
  mapAboutDetail,
  mapAuditLog,
  mapCheckrStatus,
  mapPortfolioItem,
  mapProfile,
  mapReview,
  mapServicePackage,
  mapVerification,
  profileToDto,
  unwrapList
} from '../mappers/domain.mapper';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class ProfileRepositoryImpl extends ProfileRepository {
  private readonly http = inject(HttpClient);

  getMyProfile(): Observable<Profile> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/profile/me/`)
      .pipe(map((res) => mapProfile(res?.profile || res)));
  }

  getProfileByUserId(userId: string): Observable<Profile | null> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/profile/`, {
        params: new HttpParams().set('user', userId)
      })
      .pipe(
        map((res) => {
          const list = unwrapList(res, 'providers', 'results');
          if (list.length > 0) return mapProfile(list[0]);
          if (res?.profile) return mapProfile(res.profile);
          if (res?.id) return mapProfile(res);
          return null;
        })
      );
  }

  createProfile(profile: Partial<Profile>): Observable<Profile> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/accounts/profile/`, profileToDto(profile))
      .pipe(map((res) => mapProfile(res?.profile || res)));
  }

  updateProfile(profile: Partial<Profile>): Observable<Profile> {
    return this.http
      .patch<any>(`${API_CONFIG.baseUrl}/accounts/profile/update_me/`, profileToDto(profile))
      .pipe(map((res) => mapProfile(res?.profile || res)));
  }

  private uploadToProlead(file: File, subfolder: string): Observable<string> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('subfolder', subfolder);
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/media/upload/`, fd)
      .pipe(map((res) => String(res?.url || res?.data?.url || '')));
  }

  uploadProfilePicture(fileOrUrl: File | string): Observable<Profile> {
    if (typeof fileOrUrl === 'string') {
      return this.http
        .patch<any>(`${API_CONFIG.baseUrl}/accounts/profile/picture/`, { image: fileOrUrl })
        .pipe(map((res) => mapProfile(res?.profile || res)));
    }
    return this.uploadToProlead(fileOrUrl, 'avatars').pipe(
      switchMap((url) =>
        this.http
          .patch<any>(`${API_CONFIG.baseUrl}/accounts/profile/picture/`, { image: url })
          .pipe(map((res) => mapProfile(res?.profile || res)))
      )
    );
  }

  getAboutByUser(userId: string): Observable<AboutDetail> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/about/user/`, {
        params: new HttpParams().set('user_id', userId)
      })
      .pipe(map(mapAboutDetail));
  }

  saveAbout(about: AboutInfo): Observable<AboutInfo> {
    const payload = {
      name: about.name || '',
      address: about.address || '',
      country_code: about.countryCode || '',
      specification: about.specification || '',
      description: about.description || '',
      experience_years: Number(about.experienceYears ?? 0),
      skills: about.skills || [],
      education: about.education || '',
      languages: about.languages || []
    };
    return this.http.post<any>(`${API_CONFIG.baseUrl}/accounts/about/`, payload).pipe(
      map((res) => mapAboutDetail({ about: res }).about || about)
    );
  }

  getPortfolio(profileId?: string): Observable<PortfolioItem[]> {
    let params = new HttpParams();
    if (profileId) {
      params = params.set('profile_id', profileId);
    }
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/portfolio/`, { params })
      .pipe(map((res) => unwrapList(res).map(mapPortfolioItem)));
  }

  addPortfolioItem(fileOrUrl: File | string, description?: string, tags?: string[]): Observable<PortfolioItem> {
    if (typeof fileOrUrl === 'string') {
      return this.http
        .post<any>(`${API_CONFIG.baseUrl}/accounts/portfolio/`, {
          image: fileOrUrl,
          description: description || '',
          tags: tags || []
        })
        .pipe(map(mapPortfolioItem));
    }
    return this.uploadToProlead(fileOrUrl, 'portfolio').pipe(
      switchMap((url) =>
        this.http
          .post<any>(`${API_CONFIG.baseUrl}/accounts/portfolio/`, {
            image: url,
            description: description || '',
            tags: tags || []
          })
          .pipe(map(mapPortfolioItem))
      )
    );
  }

  deletePortfolioItem(id: string): Observable<boolean> {
    return this.http
      .delete<unknown>(`${API_CONFIG.baseUrl}/accounts/portfolio/${encodeURIComponent(id)}/`)
      .pipe(map(() => true));
  }

  getServicePackages(): Observable<ServicePackage[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/service-packages/`)
      .pipe(map((res) => unwrapList(res).map(mapServicePackage)));
  }

  createServicePackage(pkg: ServicePackage): Observable<ServicePackage> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/service-packages/`, {
        name: pkg.name,
        price: Number(pkg.price),
        description: pkg.description || '',
        delivery_time: Number(pkg.deliveryTime ?? 1),
        revisions: Number(pkg.revisions ?? 0),
        features: pkg.features || []
      })
      .pipe(map(mapServicePackage));
  }

  deleteServicePackage(id: string): Observable<boolean> {
    return this.http
      .delete<unknown>(`${API_CONFIG.baseUrl}/service-packages/${encodeURIComponent(id)}/`)
      .pipe(map(() => true));
  }

  getReviews(providerId: string): Observable<ReviewItem[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/interactions/reviews/`, {
        params: new HttpParams().set('provider', providerId)
      })
      .pipe(map((res) => unwrapList(res, 'provider_reviews').map(mapReview)));
  }

  addReview(providerId: string, rating: number, comment: string): Observable<ReviewItem> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/reviews/`, {
        provider: providerId,
        provider_id: providerId,
        profile_id: providerId,
        rating: Number(rating),
        comment
      })
      .pipe(map(mapReview));
  }

  getAuditLogs(userId?: string): Observable<AuditLogEntry[]> {
    let params = new HttpParams();
    if (userId) params = params.set('user_id', userId);
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/audit/`, { params })
      .pipe(map((res) => unwrapList(res).map(mapAuditLog)));
  }

  getVerifications(): Observable<VerificationSubmission[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/moderation/verifications/`)
      .pipe(map((res) => unwrapList(res).map(mapVerification)));
  }

  submitVerification(formData: FormData | Record<string, unknown>): Observable<VerificationSubmission> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/moderation/verifications/`, formData)
      .pipe(map(mapVerification));
  }

  getBackgroundCheckConfig(): Observable<{ paymentMode: string }> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/moderation/background-checks/config/`)
      .pipe(map((res) => ({ paymentMode: String(res?.payment_mode || 'NATIVE_CHECKR') })));
  }

  getMyBackgroundCheck(): Observable<CheckrBackgroundStatus> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/moderation/background-checks/me/`)
      .pipe(map(mapCheckrStatus));
  }

  initiateBackgroundCheck(paymentIntentId?: string): Observable<{ id: string; invitationUrl: string; status: string }> {
    const body = paymentIntentId ? { payment_intent_id: paymentIntentId } : {};
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/moderation/background-checks/initiate/`, body)
      .pipe(
        map((res) => ({
          id: String(res?.id || ''),
          invitationUrl: String(res?.invitation_url || ''),
          status: String(res?.status || 'INVITATION_SENT')
        }))
      );
  }

  getNotificationPreferences(): Observable<{ emailNotificationsEnabled: boolean; pushNotificationsEnabled: boolean }> {
    return this.http.get<any>(`${API_CONFIG.baseUrl}/accounts/notification-preferences/`).pipe(
      map((res) => ({
        emailNotificationsEnabled: res?.email_notifications_enabled !== false,
        pushNotificationsEnabled: res?.push_notifications_enabled !== false
      }))
    );
  }

  updateNotificationPreferences(prefs: {
    emailNotificationsEnabled?: boolean;
    pushNotificationsEnabled?: boolean;
  }): Observable<{ emailNotificationsEnabled: boolean; pushNotificationsEnabled: boolean }> {
    const body: Record<string, unknown> = {};
    if (prefs.emailNotificationsEnabled !== undefined) {
      body['email_notifications_enabled'] = prefs.emailNotificationsEnabled;
    }
    if (prefs.pushNotificationsEnabled !== undefined) {
      body['push_notifications_enabled'] = prefs.pushNotificationsEnabled;
    }
    return this.http.patch<any>(`${API_CONFIG.baseUrl}/accounts/notification-preferences/`, body).pipe(
      map((res) => ({
        emailNotificationsEnabled: res?.email_notifications_enabled !== false,
        pushNotificationsEnabled: res?.push_notifications_enabled !== false
      }))
    );
  }
}
