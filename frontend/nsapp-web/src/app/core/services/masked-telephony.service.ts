import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MaskedTelephonyService {
  /**
   * Sanitizes phone number and initiates a telephone call via tel: URI
   */
  makeCall(rawPhoneNumber: string): boolean {
    const clean = rawPhoneNumber.replace(/[^\d+]/g, '');
    if (!clean) return false;
    window.location.href = `tel:${clean}`;
    return true;
  }

  /**
   * Generates and triggers pre-formatted SMS message via sms: URI
   */
  sendSMS(rawPhoneNumber: string, message = ''): boolean {
    const clean = rawPhoneNumber.replace(/[^\d+]/g, '');
    if (!clean) return false;
    const body = encodeURIComponent(message);
    window.location.href = `sms:${clean}?body=${body}`;
    return true;
  }

  /**
   * 1-tap Emergency dispatch SMS helper
   */
  sendEmergencyBroadcastSMS(rawPhoneNumber: string, address: string, incidentTitle: string): boolean {
    const msg = `[Neighbor Services SOS Alert]\nEmergency: ${incidentTitle}\nLocation: ${address}\nProvider is responding immediately.`;
    return this.sendSMS(rawPhoneNumber, msg);
  }
}
