import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { PaymentRepository } from '../../core/repositories/contracts.repository';
import {
  RefundRequestItem,
  StripePaymentSheetConfig,
  SubscriptionPlan,
  UserSubscription,
  Wallet,
  WalletTransaction
} from '../../core/domain/entities/models';
import { API_CONFIG } from '../datasources/api.config';
import {
  mapRefund,
  mapSubscriptionPlan,
  mapUserSubscription,
  mapWallet,
  mapWalletTransaction,
  unwrapList
} from '../mappers/domain.mapper';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class PaymentRepositoryImpl extends PaymentRepository {
  private readonly http = inject(HttpClient);

  getMyWallet(): Observable<Wallet> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/wallet/my_wallet/`)
      .pipe(map(mapWallet));
  }

  getTransactions(limit = 50, offset = 0): Observable<WalletTransaction[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/wallet/transactions/`, {
        params: new HttpParams().set('limit', String(limit)).set('offset', String(offset))
      })
      .pipe(map((res) => unwrapList(res).map(mapWalletTransaction)));
  }

  requestPayout(amount: number): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/payments/wallet/request_payout/`, { amount })
      .pipe(map(() => true));
  }

  startStripeConnectOnboarding(): Observable<{ url: string }> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/payments/wallet/onboard/`, {})
      .pipe(map((res) => ({ url: String(res?.url || res?.account_link_url || '') })));
  }

  getOnboardingStatus(): Observable<boolean> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/wallet/onboarding-status/`)
      .pipe(map((res) => Boolean(res?.is_onboarded)));
  }

  getStripeDashboardUrl(): Observable<string> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/wallet/stripe-dashboard/`)
      .pipe(map((res) => String(res?.url || '')));
  }

  getSubscriptionPlans(): Observable<SubscriptionPlan[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/subscription-plans/`)
      .pipe(
        map((res) =>
          unwrapList(res, 'plans')
            .map(mapSubscriptionPlan)
            .sort((a, b) => a.displayOrder - b.displayOrder)
        )
      );
  }

  getMySubscription(): Observable<UserSubscription | null> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/subscription/user/get/`)
      .pipe(map(mapUserSubscription));
  }

  startFreeTrial(): Observable<UserSubscription> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/subscription/trial/start/`, {})
      .pipe(
        map((res) => mapUserSubscription(res) || { isActive: true, isTrial: true })
      );
  }

  cancelSubscription(): Observable<boolean> {
    return this.http
      .delete<unknown>(`${API_CONFIG.baseUrl}/subscription/user/delete/`)
      .pipe(map(() => true));
  }

  activateSubscription(payload: { receiptData: string; productId?: string }): Observable<UserSubscription> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/subscription/create/`, {
        receipt_data: payload.receiptData,
        product_id: payload.productId || ''
      })
      .pipe(map((res) => mapUserSubscription(res?.subscription || res) || { isActive: true }));
  }

  createSubscriptionPaymentSheet(planId: string): Observable<StripePaymentSheetConfig> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/payments/subscription/payment-sheet/`, { plan_id: planId })
      .pipe(
        map((res) => ({
          customer: res?.customer ? String(res.customer) : undefined,
          paymentIntent: String(res?.paymentIntent || res?.client_secret || ''),
          ephemeralKey: res?.ephemeralKey ? String(res.ephemeralKey) : undefined,
          publishableKey: res?.publishableKey ? String(res.publishableKey) : undefined
        }))
      );
  }

  confirmStripeSubscription(payload: { paymentIntentId: string; planId: string }): Observable<UserSubscription> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/payments/subscription/stripe-confirm/`, {
        payment_intent_id: payload.paymentIntentId,
        plan_id: payload.planId
      })
      .pipe(map((res) => mapUserSubscription(res?.subscription || res) || { isActive: true }));
  }

  createPaymentSheet(amount: number): Observable<StripePaymentSheetConfig> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/customer/payment-sheet/`, { amount })
      .pipe(
        map((res) => ({
          customer: res?.customer ? String(res.customer) : undefined,
          paymentIntent: String(res?.paymentIntent || res?.client_secret || ''),
          ephemeralKey: res?.ephemeralKey ? String(res.ephemeralKey) : undefined,
          publishableKey: res?.publishableKey ? String(res.publishableKey) : undefined
        }))
      );
  }

  fundAppointment(appointmentId: string, amount: number): Observable<StripePaymentSheetConfig> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/customer/fund-appointment/`, {
        appointment_id: appointmentId,
        amount
      })
      .pipe(
        map((res) => ({
          customer: res?.customer ? String(res.customer) : undefined,
          paymentIntent: String(res?.paymentIntent || res?.client_secret || ''),
          ephemeralKey: res?.ephemeralKey ? String(res.ephemeralKey) : undefined,
          publishableKey: res?.publishableKey ? String(res.publishableKey) : undefined
        }))
      );
  }

  fundBackgroundCheck(): Observable<StripePaymentSheetConfig> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/customer/fund-background-check/`, {})
      .pipe(
        map((res) => ({
          customer: res?.customer ? String(res.customer) : undefined,
          paymentIntent: String(res?.paymentIntent || res?.client_secret || ''),
          ephemeralKey: res?.ephemeralKey ? String(res.ephemeralKey) : undefined,
          publishableKey: res?.publishableKey ? String(res.publishableKey) : undefined
        }))
      );
  }

  tipProvider(providerId: string, appointmentId: string, amount: number): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/payments/tip/`, {
        provider_id: providerId,
        appointment_id: appointmentId,
        amount
      })
      .pipe(map(() => true));
  }

  requestRefund(payload: {
    appointmentId?: string;
    paymentIntentId?: string;
    amount?: number;
    reason: string;
  }): Observable<RefundRequestItem> {
    const body: Record<string, unknown> = { reason: payload.reason };
    if (payload.appointmentId) body['appointment_id'] = payload.appointmentId;
    if (payload.paymentIntentId) body['payment_intent_id'] = payload.paymentIntentId;
    if (payload.amount != null && payload.amount > 0) body['amount'] = payload.amount;

    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/payments/refunds/request/`, body)
      .pipe(map(mapRefund));
  }

  getMyRefundRequests(): Observable<RefundRequestItem[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/payments/refunds/me/`)
      .pipe(map((res) => unwrapList(res).map(mapRefund)));
  }
}
