import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import {
  MarketplaceRepository,
  ProviderSearchFilters,
  RequestQueryFilters
} from '../../core/repositories/contracts.repository';
import {
  AIParsedSpeechDraft,
  AISuggestionItem,
  Appointment,
  CatalogService,
  Category,
  FlashDispatch,
  Profile,
  ProposalAcceptance,
  ServiceRequest,
  ServiceRequestItem
} from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import { ProleadMediaService } from '../../core/services/prolead-media.service';
import {
  mapAIParsedSpeech,
  mapAISuggestion,
  mapAppointment,
  mapCatalogService,
  mapCategory,
  mapFlashDispatch,
  mapProfile,
  mapProposalAcceptance,
  mapServiceRequest,
  mapServiceRequestItem,
  unwrapList
} from '../mappers/domain.mapper';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class MarketplaceRepositoryImpl extends MarketplaceRepository {
  private readonly http = inject(HttpClient);
  private readonly prolead = inject(ProleadMediaService);

  getCategories(): Observable<Category[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/categories/`)
      .pipe(map((res) => unwrapList(res, 'categories').map(mapCategory)));
  }

  getCatalogServices(categoryId?: string, search?: string): Observable<CatalogService[]> {
    let params = new HttpParams();
    if (categoryId) params = params.set('category_id', categoryId);
    if (search) params = params.set('search', search);
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/catalog-services/`, { params })
      .pipe(map((res) => unwrapList(res, 'services').map(mapCatalogService)));
  }

  searchProviders(filters: ProviderSearchFilters): Observable<Profile[]> {
    let params = new HttpParams().set('user_type', 'PROVIDER');
    if (filters.popular) params = params.set('popular', 'true');
    if (filters.search) params = params.set('search', filters.search);
    if (filters.category) params = params.set('category', filters.category);
    if (filters.categoryName) params = params.set('category_name', filters.categoryName);
    if (filters.serviceId) params = params.set('service_id', filters.serviceId);
    if (filters.serviceName) params = params.set('service_name', filters.serviceName);
    if (filters.city) params = params.set('city', filters.city);
    if (filters.ratingMin != null) params = params.set('rating_min', String(filters.ratingMin));
    if (filters.priceMin != null) params = params.set('price_min', String(filters.priceMin));
    if (filters.priceMax != null) params = params.set('price_max', String(filters.priceMax));
    if (filters.lat != null) params = params.set('lat', String(filters.lat));
    if (filters.lng != null) params = params.set('lng', String(filters.lng));
    params = params.set('radius', String(filters.radius ?? 25));
    if (filters.limit != null) params = params.set('limit', String(filters.limit));
    if (filters.offset != null) params = params.set('offset', String(filters.offset));

    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/profile/`, { params })
      .pipe(map((res) => unwrapList(res, 'providers').map(mapProfile)));
  }

  matchProvidersAI(payload: {
    description: string;
    latitude?: number;
    longitude?: number;
    maxDistance?: number;
  }): Observable<Profile[]> {
    const body: Record<string, unknown> = {
      description: payload.description,
      max_distance: payload.maxDistance ?? 25
    };
    if (payload.latitude != null) body['latitude'] = payload.latitude;
    if (payload.longitude != null) body['longitude'] = payload.longitude;

    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/match-providers/`, body)
      .pipe(map((res) => unwrapList(res, 'providers').map(mapProfile)));
  }

  getAISuggestions(): Observable<AISuggestionItem[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/ai-suggestions/`)
      .pipe(
        map((res) =>
          unwrapList(res, 'suggestions')
            .map(mapAISuggestion)
            .filter((item) => item.title.length > 0)
        )
      );
  }

  parseSpeechDraft(speech: string): Observable<AIParsedSpeechDraft> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/ai/parse-speech/`, { speech })
      .pipe(map(mapAIParsedSpeech));
  }

  uploadMedia(file: File, subfolder: string): Observable<string> {
    return this.prolead.uploadFile(file, subfolder);
  }

  getRequests(filters?: RequestQueryFilters): Observable<ServiceRequestItem[]> {
    let params = new HttpParams();
    if (filters?.userMe) params = params.set('user_me', 'true');
    if (filters?.targeted != null) params = params.set('targeted', String(filters.targeted));
    if (filters?.status) params = params.set('status', filters.status);
    if (filters?.search) params = params.set('search', filters.search);
    if (filters?.catalogServiceId) params = params.set('catalog_service', filters.catalogServiceId);
    if (filters?.lat != null) params = params.set('lat', String(filters.lat));
    if (filters?.lng != null) params = params.set('lng', String(filters.lng));
    if (filters?.radius != null) params = params.set('radius', String(filters.radius));
    if (filters?.page != null) params = params.set('page', String(filters.page));

    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/requests/`, { params })
      .pipe(map((res) => unwrapList(res, 'requests').map(mapServiceRequestItem)));
  }

  getRequestById(id: string): Observable<ServiceRequestItem> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(id)}/`)
      .pipe(map(mapServiceRequestItem));
  }

  createRequest(
    request: Partial<ServiceRequest>,
    imageFile?: File,
    videoFile?: File
  ): Observable<ServiceRequest> {
    const imgObs = imageFile ? this.uploadMedia(imageFile, 'requests') : of(request.imageUrl || '');
    const vidObs = videoFile ? this.uploadMedia(videoFile, 'request_videos') : of(request.videoUrl || '');

    return forkJoin([imgObs, vidObs]).pipe(
      switchMap(([uploadedImage, uploadedVideo]) => {
        const body: Record<string, unknown> = {
          title: request.title || '',
          description: request.description || '',
          service: request.serviceId || null,
          catalog_service: request.serviceId || null,
          latitude: request.latitude ?? null,
          longitude: request.longitude ?? null,
          with_image: Boolean(uploadedImage || request.withImage),
          price: request.price ?? null,
          status: request.status || 'OPEN',
          scheduled_time: request.scheduledTime || null
        };
        if (request.targetProviderId) body['target_provider'] = request.targetProviderId;
        if (request.paymentMode) body['preferred_payment_mode'] = request.paymentMode;
        if (request.specialty) body['specialty'] = request.specialty;
        if (request.serviceLocation) body['service_location'] = request.serviceLocation;
        if (request.urgency) body['urgency'] = request.urgency;
        if (uploadedImage) body['image'] = uploadedImage;
        if (uploadedVideo) body['video'] = uploadedVideo;

        return this.http
          .post<any>(`${API_CONFIG.baseUrl}/services/requests/`, body)
          .pipe(map((res) => mapServiceRequest(res?.request || res)));
      })
    );
  }

  reopenRequest(id: string): Observable<ServiceRequest> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(id)}/reopen/`, {})
      .pipe(map(mapServiceRequest));
  }

  updateRequest(
    id: string,
    request: Partial<ServiceRequest>,
    imageFile?: File,
    videoFile?: File
  ): Observable<ServiceRequest> {
    const imgObs = imageFile ? this.uploadMedia(imageFile, 'requests') : of(request.imageUrl || '');
    const vidObs = videoFile ? this.uploadMedia(videoFile, 'request_videos') : of(request.videoUrl || '');

    return forkJoin([imgObs, vidObs]).pipe(
      switchMap(([uploadedImage, uploadedVideo]) => {
        const body: Record<string, unknown> = {};
        if (request.title !== undefined) body['title'] = request.title;
        if (request.description !== undefined) body['description'] = request.description;
        if (request.serviceId !== undefined) body['service'] = request.serviceId || null;
        if (request.latitude !== undefined) body['latitude'] = request.latitude;
        if (request.longitude !== undefined) body['longitude'] = request.longitude;
        if (request.price !== undefined) body['price'] = request.price;
        if (request.scheduledTime !== undefined) body['scheduled_time'] = request.scheduledTime;
        if (request.status !== undefined) body['status'] = request.status;
        if (uploadedImage) {
          body['image'] = uploadedImage;
          body['with_image'] = true;
        }
        if (uploadedVideo) {
          body['video'] = uploadedVideo;
        }
        return this.http
          .patch<any>(`${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(id)}/`, body)
          .pipe(map(mapServiceRequest));
      })
    );
  }

  deleteRequest(id: string): Observable<boolean> {
    return this.http
      .delete<unknown>(`${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(id)}/`)
      .pipe(map(() => true));
  }

  approveProposal(requestId: string, proposalId: string): Observable<ServiceRequest> {
    return this.http
      .post<any>(
        `${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(requestId)}/approve_proposal/`,
        { proposal_id: proposalId }
      )
      .pipe(map(mapServiceRequest));
  }

  cancelProposalApproval(requestId: string): Observable<boolean> {
    return this.http
      .post<unknown>(
        `${API_CONFIG.baseUrl}/services/requests/${encodeURIComponent(requestId)}/cancel_approval/`,
        {}
      )
      .pipe(map(() => true));
  }

  getProposalsForRequest(requestId: string): Observable<ProposalAcceptance[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/proposals/`, {
        params: new HttpParams().set('service_request', requestId)
      })
      .pipe(map((res) => unwrapList(res, 'requests_acceptance').map(mapProposalAcceptance)));
  }

  getMyProposals(): Observable<ProposalAcceptance[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/proposals/`, {
        params: new HttpParams().set('provider_me', 'true').set('expand', 'request')
      })
      .pipe(map((res) => unwrapList(res, 'requests_acceptance').map(mapProposalAcceptance)));
  }

  submitProposal(requestId: string, scheduledTime: string): Observable<ProposalAcceptance> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/proposals/`, {
        request_id: requestId,
        service_request: requestId,
        request: requestId,
        scheduled_time: scheduledTime,
        available_time: scheduledTime
      })
      .pipe(map(mapProposalAcceptance));
  }

  withdrawProposal(proposalOrRequestId: string): Observable<boolean> {
    return this.http
      .delete<unknown>(
        `${API_CONFIG.baseUrl}/services/proposals/${encodeURIComponent(proposalOrRequestId)}/`
      )
      .pipe(map(() => true));
  }

  createFlashDispatch(payload: {
    tradeConcept: string;
    title: string;
    description: string;
    latitude: number;
    longitude: number;
    radiusKm?: number;
    maxBudget?: number;
  }): Observable<FlashDispatch> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/flash-dispatch/`, {
        trade_concept: payload.tradeConcept,
        title: payload.title,
        description: payload.description,
        latitude: payload.latitude,
        longitude: payload.longitude,
        radius_km: payload.radiusKm ?? 15,
        max_budget: payload.maxBudget ?? 0
      })
      .pipe(map(mapFlashDispatch));
  }

  getFlashDispatch(id: string): Observable<FlashDispatch> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/services/flash-dispatch/${encodeURIComponent(id)}/`)
      .pipe(map(mapFlashDispatch));
  }

  acceptFlashDispatch(id: string): Observable<{ dispatch: FlashDispatch; appointment?: Appointment }> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/services/flash-dispatch/${encodeURIComponent(id)}/accept/`, {})
      .pipe(
        map((res) => ({
          dispatch: mapFlashDispatch(res?.dispatch || res),
          appointment: res?.appointment ? mapAppointment(res.appointment) : undefined
        }))
      );
  }

  cancelFlashDispatch(id: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/services/flash-dispatch/${encodeURIComponent(id)}/cancel/`, {})
      .pipe(map(() => true));
  }
}
