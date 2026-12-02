import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { InteractionRepository } from '../../core/repositories/contracts.repository';
import {
  Appointment,
  AppointmentItem,
  DisputeCase,
  FavoriteProvider,
  LegalDocument,
  ReportPayload
} from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import { ProleadMediaService } from '../../core/services/prolead-media.service';
import {
  mapAppointmentItem,
  mapDispute,
  mapFavorite,
  mapLegalDocument,
  unwrapList
} from '../mappers/domain.mapper';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class InteractionRepositoryImpl extends InteractionRepository {
  private readonly http = inject(HttpClient);
  private readonly prolead = inject(ProleadMediaService);

  getFavorites(): Observable<FavoriteProvider[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/interactions/favorites/`)
      .pipe(map((res) => unwrapList(res).map(mapFavorite)));
  }

  addFavorite(providerId: string): Observable<FavoriteProvider> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/favorites/`, {
        provider: providerId,
        favorite_user: providerId
      })
      .pipe(map(mapFavorite));
  }

  removeFavorite(providerOrFavoriteId: string): Observable<boolean> {
    return this.http
      .delete<unknown>(
        `${API_CONFIG.baseUrl}/interactions/favorites/${encodeURIComponent(providerOrFavoriteId)}/`
      )
      .pipe(
        map(() => true),
        catchError((err) => (err?.status === 404 ? of(true) : (() => { throw err; })()))
      );
  }

  getAppointments(role?: 'seeker' | 'provider' | 'ALL', status?: string): Observable<AppointmentItem[]> {
    let params = new HttpParams();
    if (role && role !== 'ALL') params = params.set('role', role);
    if (status) params = params.set('status', status);
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/interactions/appointments/`, { params })
      .pipe(map((res) => unwrapList(res, 'appointments').map(mapAppointmentItem)));
  }

  getAppointmentById(id: string): Observable<AppointmentItem> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/`)
      .pipe(map(mapAppointmentItem));
  }

  createAppointment(appointment: Partial<Appointment>): Observable<AppointmentItem> {
    const body: Record<string, unknown> = {
      title: appointment.title || '',
      description: appointment.description || '',
      provider: appointment.providerId,
      appointment_date: appointment.appointmentDate,
      payment_mode: appointment.paymentMode || 'ON_SITE',
      total_price: appointment.totalPrice ?? 0
    };
    if (appointment.seekerId) body['seeker'] = appointment.seekerId;
    if (appointment.serviceRequestId) body['service_request'] = appointment.serviceRequestId;
    if (appointment.proposalId) body['proposal'] = appointment.proposalId;
    if (appointment.isConsultation != null) body['is_consultation'] = appointment.isConsultation;

    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/appointments/`, body)
      .pipe(map(mapAppointmentItem));
  }

  updateAppointment(id: string, appointment: Partial<Appointment>): Observable<AppointmentItem> {
    const body: Record<string, unknown> = {};
    if (appointment.title !== undefined) body['title'] = appointment.title;
    if (appointment.description !== undefined) body['description'] = appointment.description;
    if (appointment.appointmentDate !== undefined) body['appointment_date'] = appointment.appointmentDate;
    if (appointment.status !== undefined) body['status'] = appointment.status;
    if (appointment.totalPrice !== undefined) body['total_price'] = appointment.totalPrice;
    if (appointment.paymentMode !== undefined) body['payment_mode'] = appointment.paymentMode;

    return this.http
      .patch<any>(`${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/`, body)
      .pipe(map(mapAppointmentItem));
  }

  cancelAppointment(id: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/cancel/`, {})
      .pipe(map(() => true));
  }

  notifyOnTheWay(id: string): Observable<AppointmentItem> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/on-the-way/`, {})
      .pipe(map(mapAppointmentItem));
  }

  notifyArrived(id: string, latitude?: number, longitude?: number): Observable<AppointmentItem> {
    const body: Record<string, unknown> = {};
    if (latitude != null) body['latitude'] = latitude;
    if (longitude != null) body['longitude'] = longitude;
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/arrived/`, body)
      .pipe(map(mapAppointmentItem));
  }

  verifyArrivalCode(id: string, code: string): Observable<AppointmentItem> {
    return this.http
      .post<any>(
        `${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/verify-code/`,
        { code }
      )
      .pipe(map(mapAppointmentItem));
  }

  completeAppointment(
    id: string,
    amount?: number
  ): Observable<{ fundsReleased: number; commissionDeducted: number }> {
    return this.http
      .post<any>(
        `${API_CONFIG.baseUrl}/interactions/appointments/${encodeURIComponent(id)}/complete/`,
        amount != null ? { amount } : {}
      )
      .pipe(
        map((res) => ({
          fundsReleased: Number(res?.funds_released ?? 0),
          commissionDeducted: Number(res?.commission_deducted ?? 0)
        }))
      );
  }

  getDisputes(): Observable<DisputeCase[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/interactions/disputes/`)
      .pipe(map((res) => unwrapList(res).map(mapDispute)));
  }

  createDispute(dispute: DisputeCase, evidenceFile?: File): Observable<DisputeCase> {
    if (evidenceFile) {
      return this.prolead.uploadFile(evidenceFile, 'dispute_evidence').pipe(
        switchMap((url) => {
          const body: Record<string, unknown> = {
            reason: dispute.reason,
            description: dispute.description,
            evidence: url
          };
          if (dispute.defendant) body['defendant'] = dispute.defendant;
          if (dispute.appointment) body['appointment'] = dispute.appointment;
          return this.http
            .post<any>(`${API_CONFIG.baseUrl}/interactions/disputes/`, body)
            .pipe(map(mapDispute));
        })
      );
    }

    const body: Record<string, unknown> = {
      reason: dispute.reason,
      description: dispute.description
    };
    if (dispute.defendant) body['defendant'] = dispute.defendant;
    if (dispute.appointment) body['appointment'] = dispute.appointment;
    if (dispute.evidenceUrl) body['evidence'] = dispute.evidenceUrl;

    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/interactions/disputes/`, body)
      .pipe(map(mapDispute));
  }

  uploadDisputeEvidence(disputeId: string, file: File): Observable<string> {
    return this.prolead.uploadFile(file, 'dispute_evidence').pipe(
      switchMap((url) =>
        this.http
          .post<any>(
            `${API_CONFIG.baseUrl}/interactions/disputes/${encodeURIComponent(disputeId)}/upload-evidence/`,
            { evidence: url }
          )
          .pipe(map((res) => String(res?.evidence_url || url)))
      )
    );
  }

  submitReport(report: ReportPayload, files?: File[]): Observable<boolean> {
    if (files && files.length > 0) {
      return forkJoin(files.map((f) => this.prolead.uploadFile(f, 'report_evidence'))).pipe(
        switchMap((urls) =>
          this.http
            .post<unknown>(`${API_CONFIG.baseUrl}/moderation/reports/`, {
              reported_user: report.reportedUserId || null,
              resource_type: report.resourceType || 'GENERAL',
              resource_id: report.resourceId || '',
              reason: report.reason,
              title: report.title || report.reason,
              description: report.description,
              evidence_list: [...(report.evidenceUrls || []), ...urls]
            })
            .pipe(map(() => true))
        )
      );
    }

    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/moderation/reports/`, {
        reported_user: report.reportedUserId || null,
        resource_type: report.resourceType || 'GENERAL',
        resource_id: report.resourceId || '',
        reason: report.reason,
        title: report.title || report.reason,
        description: report.description,
        evidence_list: report.evidenceUrls || []
      })
      .pipe(map(() => true));
  }

  getLegalDocuments(docType?: string): Observable<LegalDocument[]> {
    let params = new HttpParams();
    if (docType) params = params.set('type', docType);
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/accounts/legal/`, { params })
      .pipe(map((res) => unwrapList(res, 'documents').map(mapLegalDocument)));
  }
}
