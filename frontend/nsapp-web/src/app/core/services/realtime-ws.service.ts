import { Injectable, inject, signal } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { API_CONFIG, createChatRoomId } from '../../data/datasources/api.config';
import { TokenStorageService } from './token-storage.service';

export interface RealtimeWsFrame {
  type: string;
  [key: string]: any;
}

@Injectable({ providedIn: 'root' })
export class RealtimeWsService {
  private readonly tokenStorage = inject(TokenStorageService);

  private presenceSocket: WebSocket | null = null;
  private notifSocket: WebSocket | null = null;
  private chatSocket: WebSocket | null = null;
  private trackingSocket: WebSocket | null = null;
  private locationSocket: WebSocket | null = null;

  private activeChatRoom = '';
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private notifTimer: ReturnType<typeof setTimeout> | null = null;
  private chatTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly events$ = new Subject<RealtimeWsFrame>();
  private readonly chatFrames$ = new Subject<RealtimeWsFrame>();
  private readonly trackingFrames$ = new Subject<RealtimeWsFrame>();

  readonly isChatConnected = signal<boolean>(false);
  readonly onlineUsers = signal<Record<string, boolean>>({});

  get globalEvents$(): Observable<RealtimeWsFrame> {
    return this.events$.asObservable();
  }

  get chatStream$(): Observable<RealtimeWsFrame> {
    return this.chatFrames$.asObservable();
  }

  get trackingStream$(): Observable<RealtimeWsFrame> {
    return this.trackingFrames$.asObservable();
  }

  connectGlobalChannels(): void {
    const token = this.tokenStorage.getAccessToken();
    if (!token) return;
    this.connectPresence(token);
    this.connectNotifications(token);
    this.connectLocation(token);
  }

  disconnectAll(): void {
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    if (this.notifTimer) clearTimeout(this.notifTimer);
    if (this.chatTimer) clearTimeout(this.chatTimer);
    this.presenceSocket?.close();
    this.notifSocket?.close();
    this.chatSocket?.close();
    this.trackingSocket?.close();
    this.locationSocket?.close();
    this.presenceSocket = null;
    this.notifSocket = null;
    this.chatSocket = null;
    this.trackingSocket = null;
    this.locationSocket = null;
    this.activeChatRoom = '';
    this.isChatConnected.set(false);
  }

  private parseFrames(raw: string, sink: Subject<RealtimeWsFrame>): void {
    const chunks = String(raw || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    for (const chunk of chunks) {
      try {
        const parsed = JSON.parse(chunk) as RealtimeWsFrame;
        if (parsed?.type === 'presence' && parsed['user_id']) {
          this.onlineUsers.update((curr) => ({
            ...curr,
            [String(parsed['user_id'])]: parsed['status'] === 'online'
          }));
        }
        sink.next(parsed);
        if (sink !== this.events$) {
          this.events$.next(parsed);
        }
      } catch {
        // Ignore non-JSON heartbeat frames
      }
    }
  }

  private connectPresence(token: string): void {
    if (
      this.presenceSocket &&
      (this.presenceSocket.readyState === WebSocket.OPEN ||
        this.presenceSocket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    try {
      const ws = new WebSocket(`${API_CONFIG.wsUrl}/ws/presence/?token=${encodeURIComponent(token)}`);
      this.presenceSocket = ws;
      ws.onmessage = (ev) => this.parseFrames(ev.data, this.events$);
      ws.onclose = () => {
        this.presenceSocket = null;
        if (this.tokenStorage.getAccessToken()) {
          this.presenceTimer = setTimeout(() => this.connectPresence(this.tokenStorage.getAccessToken()), 5000);
        }
      };
      ws.onerror = () => ws.close();
    } catch {
      // Handled by reconnect
    }
  }

  private connectNotifications(token: string): void {
    if (
      this.notifSocket &&
      (this.notifSocket.readyState === WebSocket.OPEN ||
        this.notifSocket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    try {
      const ws = new WebSocket(`${API_CONFIG.wsUrl}/ws/notifications/?token=${encodeURIComponent(token)}`);
      this.notifSocket = ws;
      ws.onmessage = (ev) => this.parseFrames(ev.data, this.events$);
      ws.onclose = () => {
        this.notifSocket = null;
        if (this.tokenStorage.getAccessToken()) {
          this.notifTimer = setTimeout(() => this.connectNotifications(this.tokenStorage.getAccessToken()), 5000);
        }
      };
      ws.onerror = () => ws.close();
    } catch {
      // Handled by reconnect
    }
  }

  private connectLocation(token: string): void {
    if (
      this.locationSocket &&
      (this.locationSocket.readyState === WebSocket.OPEN ||
        this.locationSocket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    try {
      const ws = new WebSocket(`${API_CONFIG.wsUrl}/ws/location/?token=${encodeURIComponent(token)}`);
      this.locationSocket = ws;
      ws.onerror = () => ws.close();
    } catch {
      this.locationSocket = null;
    }
  }

  sendLocationFrame(payload: {
    lat: number;
    lng: number;
    city?: string;
    state?: string;
    country?: string;
    address?: string;
  }): boolean {
    if (!this.locationSocket || this.locationSocket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.locationSocket.send(JSON.stringify({ type: 'location_update', ...payload }));
      return true;
    } catch {
      return false;
    }
  }

  connectChatRoom(senderId: string, receiverId: string): string {
    const token = this.tokenStorage.getAccessToken();
    const roomId = createChatRoomId(senderId, receiverId);
    if (!token || !senderId || !receiverId) return roomId;

    if (
      this.activeChatRoom === roomId &&
      this.chatSocket &&
      (this.chatSocket.readyState === WebSocket.OPEN ||
        this.chatSocket.readyState === WebSocket.CONNECTING)
    ) {
      this.sendChatFrame({ type: 'get_presence', user_id: receiverId });
      return roomId;
    }

    if (this.chatTimer) clearTimeout(this.chatTimer);
    this.chatSocket?.close();
    this.activeChatRoom = roomId;

    try {
      const ws = new WebSocket(`${API_CONFIG.wsUrl}/ws/${roomId}/?token=${encodeURIComponent(token)}`);
      this.chatSocket = ws;
      ws.onopen = () => {
        this.isChatConnected.set(true);
        this.sendChatFrame({ type: 'get_presence', user_id: receiverId });
      };
      ws.onmessage = (ev) => this.parseFrames(ev.data, this.chatFrames$);
      ws.onclose = () => {
        this.isChatConnected.set(false);
        if (this.activeChatRoom === roomId && this.tokenStorage.getAccessToken()) {
          this.chatTimer = setTimeout(() => this.connectChatRoom(senderId, receiverId), 4000);
        }
      };
      ws.onerror = () => ws.close();
    } catch {
      this.isChatConnected.set(false);
    }
    return roomId;
  }

  disconnectChatRoom(): void {
    this.activeChatRoom = '';
    if (this.chatTimer) clearTimeout(this.chatTimer);
    this.chatSocket?.close();
    this.chatSocket = null;
    this.isChatConnected.set(false);
  }

  sendChatFrame(payload: Record<string, unknown>): boolean {
    if (!this.chatSocket || this.chatSocket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.chatSocket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  connectTrackingRoom(appointmentId: string): void {
    const token = this.tokenStorage.getAccessToken();
    if (!token || !appointmentId) return;
    this.trackingSocket?.close();
    try {
      const ws = new WebSocket(
        `${API_CONFIG.wsUrl}/ws/tracking/${encodeURIComponent(appointmentId)}/?token=${encodeURIComponent(token)}`
      );
      this.trackingSocket = ws;
      ws.onmessage = (ev) => this.parseFrames(ev.data, this.trackingFrames$);
      ws.onerror = () => ws.close();
    } catch {
      this.trackingSocket = null;
    }
  }

  sendTrackingCoords(latitude: number, longitude: number, heading = 0): boolean {
    if (!this.trackingSocket || this.trackingSocket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.trackingSocket.send(
        JSON.stringify({ type: 'live_location_update', latitude, longitude, heading })
      );
      return true;
    } catch {
      return false;
    }
  }

  disconnectTrackingRoom(): void {
    this.trackingSocket?.close();
    this.trackingSocket = null;
  }
}
