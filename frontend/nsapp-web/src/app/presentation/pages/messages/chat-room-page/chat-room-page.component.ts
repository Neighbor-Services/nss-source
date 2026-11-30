import { AfterViewChecked, Component, ElementRef, OnDestroy, OnInit, viewChild, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { SessionStore } from '../../../../core/state/session.store';
import { ChatUseCases, InteractionUseCases, ProfileUseCases } from '../../../../core/usecases/domain.usecases';
import { RealtimeWsFrame, RealtimeWsService } from '../../../../core/services/realtime-ws.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ChatMessage, ConversationThread, Profile } from '../../../../core/domain/entities/models';
import { mapChatMessage } from '../../../../data/mappers/domain.mapper';
import { createChatRoomId } from '../../../../data/datasources/api.config';
import { LeafletMapComponent, MapMarkerItem } from '../../../components/leaflet-map.component';

type BubbleKind = 'text' | 'image' | 'audio' | 'file' | 'location' | 'live-location';

@Component({
  selector: 'ns-chat-room-page',
  standalone: true,
  imports: [FormsModule, DatePipe, LeafletMapComponent],
  templateUrl: './chat-room-page.component.html',
  styleUrl: './chat-room-page.component.css'
})
export class ChatRoomPageComponent implements OnInit, OnDestroy, AfterViewChecked {
  readonly session = inject(SessionStore);
  readonly ws = inject(RealtimeWsService);
  private readonly chatUC = inject(ChatUseCases);
  private readonly profileUC = inject(ProfileUseCases);
  private readonly interUC = inject(InteractionUseCases);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly scrollBox = viewChild<ElementRef<HTMLDivElement>>('scrollBox');

  readonly otherUserId = signal('');
  readonly other = signal<Profile | null>(null);
  readonly thread = signal<ConversationThread | null>(null);
  readonly messages = signal<ChatMessage[]>([]);
  readonly loading = signal(true);
  readonly draft = signal('');
  readonly typing = signal(false);
  readonly recording = signal(false);
  readonly uploading = signal(false);
  readonly sharingLive = signal(false);
  readonly peerLive = signal<{ lat: number; lng: number } | null>(null);
  readonly editingId = signal('');
  readonly showAppointment = signal(false);
  readonly aptTitle = signal('');
  readonly aptDate = signal('');

  readonly peerMarkers = computed<MapMarkerItem[]>(() => {
    const p = this.peerLive();
    return p ? [{ id: 'peer', lat: p.lat, lng: p.lng, title: this.otherName() }] : [];
  });

  readonly isBlocked = computed(() => Boolean(this.thread()?.isBlocked));
  readonly isBlockedByMe = computed(() => Boolean(this.thread()?.isBlockedByMe));
  readonly isOnline = computed(() => {
    const live = this.ws.onlineUsers()[this.otherUserId()];
    return live ?? Boolean(this.other()?.isOnline);
  });
  readonly otherName = computed(() => {
    const p = this.other();
    return `${p?.firstName || ''} ${p?.lastName || ''}`.trim() || 'Chat';
  });

  readonly conversationId = signal<string>('');
  readonly roomId = signal<string>('');
  readonly subs = signal<Subscription>(new Subscription());
  readonly typingTimer = signal<any>(null);
  readonly lastTypingSent = signal<number>(0);
  readonly shouldScroll = signal<boolean>(false);
  readonly recorder = signal<MediaRecorder | null>(null);
  readonly recordedChunks = signal<Blob[]>([]);
  readonly mediaStream = signal<MediaStream | null>(null);
  readonly watchId = signal<number | null>(null);

  ngOnInit(): void {
    this.subs().add(
      this.route.paramMap.subscribe((pm) => {
        const id = pm.get('userId') || '';
        if (id && id !== this.otherUserId()) this.openRoom(id);
        else if (!id) this.loading.set(false);
      })
    );
    this.subs().add(this.ws.chatStream$.subscribe((f) => this.onFrame(f)));
  }

  ngAfterViewChecked(): void {
    if (this.shouldScroll() && this.scrollBox()) {
      const el = this.scrollBox()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
        this.shouldScroll.set(false);
      }
    }
  }

  ngOnDestroy(): void {
    this.subs().unsubscribe();
    if (this.typingTimer) if (this.typingTimer()) clearTimeout(this.typingTimer());
    this.stopLiveShare(false);
    this.releaseMic();
    this.ws.disconnectChatRoom();
  }

  private openRoom(userId: string): void {
    const me = this.session.currentUserId();
    this.otherUserId.set(userId);
    this.loading.set(true);
    this.messages.set([]);
    this.roomId.set(this.ws.connectChatRoom(me, userId));
    if (!this.roomId()) this.roomId.set(createChatRoomId(me, userId));

    this.profileUC.getProfileByUserId(userId).subscribe({
      next: (p) => this.other.set(p),
      error: () => {}
    });

    const existing = this.session.conversations().find(
      (c) => c.user1 === userId || c.user2 === userId || c.other?.userId === userId
    );
    if (existing) {
      this.attachThread(existing);
    } else {
      this.chatUC.createConversation(userId).subscribe({
        next: (res) => {
          this.conversationId.set(res.id);
          this.loadMessages();
          this.session.refreshConversations();
        },
        error: () => {
          this.loading.set(false);
          this.toast.error('Unable to open this conversation.');
        }
      });
    }
  }

  private attachThread(t: ConversationThread): void {
    this.thread.set(t);
    this.conversationId.set(t.id);
    this.loadMessages();
  }

  private loadMessages(): void {
    this.chatUC.getMessages(this.conversationId(), 100, 0).subscribe({
      next: (list) => {
        const sorted = [...list].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
        this.messages.set(sorted);
        this.loading.set(false);
        this.shouldScroll.set(true);
        this.markSeen();
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('Unable to load messages.');
      }
    });
    this.chatUC.getConversations().subscribe({
      next: (list) => {
        this.session.conversations.set(list);
        const t = list.find((c) => c.id === this.conversationId());
        if (t) this.thread.set(t);
      },
      error: () => {}
    });
  }

  private markSeen(): void {
    this.chatUC.markSeen(this.otherUserId()).subscribe({
      next: () => this.session.refreshConversations(),
      error: () => {}
    });
  }

  private onFrame(f: RealtimeWsFrame): void {
    const other = this.otherUserId();
    switch (f.type) {
      case 'message': {
        const msg = mapChatMessage(f);
        const involved = msg.senderId === other || msg.receiverId === other;
        if (!involved) return;
        if (this.messages().some((m) => m.id === msg.id)) return;
        this.messages.update((l) => [...l, msg]);
        this.shouldScroll.set(true);
        if (msg.senderId === other) this.markSeen();
        break;
      }
      case 'typing':
        if (String(f['user_id']) === other && f['is_typing'] !== false) {
          this.typing.set(true);
          if (this.typingTimer) if (this.typingTimer()) clearTimeout(this.typingTimer());
          this.typingTimer.set(setTimeout(() => this.typing.set(false), 3000));
        } else if (String(f['user_id']) === other) {
          this.typing.set(false);
        }
        break;
      case 'delete_message':
        this.messages.update((l) => l.filter((m) => m.id !== String(f['id'] || f['message_id'])));
        break;
      case 'update_message':
        this.messages.update((l) =>
          l.map((m) => (m.id === String(f['id'] || f['message_id']) ? { ...m, message: String(f['message'] || '') } : m))
        );
        break;
      case 'live_location_update':
        if (String(f['sender'] || f['user_id'] || other) !== this.session.currentUserId()) {
          this.peerLive.set({ lat: Number(f['latitude']), lng: Number(f['longitude']) });
        }
        break;
      case 'stop_live_location':
        this.peerLive.set(null);
        break;
    }
  }

  kindOf(m: ChatMessage): BubbleKind {
    const url = (m.mediaUrl || '').toLowerCase();
    if (url.endsWith('live_location.loc')) return 'live-location';
    if (url.endsWith('location.loc')) return 'location';
    if (m.withImage) return 'image';
    if (/\.(webm|ogg|m4a|mp3|wav|aac)$/.test(url)) return 'audio';
    if (url) return 'file';
    return 'text';
  }

  mapsLink(m: ChatMessage): string {
    const c = this.coords(m);
    return c ? `https://www.google.com/maps?q=${c.lat},${c.lng}` : '';
  }

  coords(m: ChatMessage): { lat: number; lng: number } | null {
    const [lat, lng] = String(m.message || '').split(',').map((v) => Number(v.trim()));
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }

  isMine(m: ChatMessage): boolean {
    return m.senderId === this.session.currentUserId();
  }

  onDraftChange(v: string): void {
    this.draft.set(v);
    const now = Date.now();
    if (now - this.lastTypingSent() > 1500) {
      this.lastTypingSent.set(now);
      this.ws.sendChatFrame({ type: 'typing', user_id: this.session.currentUserId(), is_typing: true });
    }
  }

  private emitMessage(text: string, mediaUrl = '', fileName = '', withImage = false): void {
    const payload = {
      type: 'chat_message',
      chat_room_id: this.roomId(),
      sender: this.session.currentUserId(),
      receiver: this.otherUserId(),
      message: text,
      media_url: mediaUrl,
      file_name: fileName,
      with_image: withImage
    };
    if (!this.ws.sendChatFrame(payload)) {
      this.chatUC.sendMessageHttp(this.conversationId(), text, mediaUrl, withImage ? 'IMAGE' : mediaUrl ? 'FILE' : 'TEXT').subscribe({
        next: (m) => {
          this.messages.update((l) => [...l, m]);
          this.shouldScroll.set(true);
        },
        error: () => this.toast.error('Message failed to send.')
      });
    }
  }

  send(): void {
    const text = this.draft().trim();
    if (!text || this.isBlocked()) return;
    if (this.editingId()) {
      const id = this.editingId();
      this.ws.sendChatFrame({ type: 'update_message', id, message: text });
      this.messages.update((l) => l.map((m) => (m.id === id ? { ...m, message: text } : m)));
      this.editingId.set('');
    } else {
      this.emitMessage(text);
    }
    this.draft.set('');
  }

  startEdit(m: ChatMessage): void {
    this.editingId.set(m.id);
    this.draft.set(m.message);
  }

  cancelEdit(): void {
    this.editingId.set('');
    this.draft.set('');
  }

  deleteMessage(m: ChatMessage): void {
    this.ws.sendChatFrame({ type: 'delete_message', id: m.id });
    this.messages.update((l) => l.filter((x) => x.id !== m.id));
  }

  onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.uploadAndSend(file, file.type.startsWith('image/'));
  }

  private uploadAndSend(file: File, isImage: boolean): void {
    this.uploading.set(true);
    this.chatUC.uploadAttachment(file).subscribe({
      next: (res) => {
        this.uploading.set(false);
        this.emitMessage('', res.mediaUrl, res.fileName, isImage);
      },
      error: () => {
        this.uploading.set(false);
        this.toast.error('Upload failed.');
      }
    });
  }

  async toggleRecording(): Promise<void> {
    if (this.recording()) {
      this.recorder()?.stop();
      return;
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) {
      this.toast.warning('Voice notes are not supported in this browser.');
      return;
    }
    try {
      this.mediaStream.set(await navigator.mediaDevices.getUserMedia({ audio: true }));
      this.recordedChunks.set([]);
      const rec = new MediaRecorder(this.mediaStream()!);
      rec.ondataavailable = (e: any) => e.data.size && this.recordedChunks.update(chunks => [...chunks, e.data]);
      rec.onstop = () => {
        const blob = new Blob(this.recordedChunks(), { type: rec.mimeType || 'audio/webm' });
        this.recording.set(false);
        this.releaseMic();
        if (blob.size > 0) {
          this.uploadAndSend(new File([blob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' }), false);
        }
      };
      this.recorder.set(rec);
      rec.start();
      this.recording.set(true);
    } catch {
      this.toast.error('Microphone permission was denied.');
    }
  }

  private releaseMic(): void {
    this.mediaStream()?.getTracks().forEach((t) => t.stop());
    this.mediaStream.set(null);
  }

  shareLocation(): void {
    if (!navigator.geolocation) {
      this.toast.warning('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => this.emitMessage(`${pos.coords.latitude},${pos.coords.longitude}`, 'location.loc'),
      () => this.toast.error('Unable to read your location.')
    );
  }

  toggleLiveShare(): void {
    if (this.sharingLive()) {
      this.stopLiveShare(true);
      return;
    }
    if (!navigator.geolocation) {
      this.toast.warning('Geolocation is not supported in this browser.');
      return;
    }
    let announced = false;
    this.watchId.set(navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!announced) {
          announced = true;
          this.emitMessage(`${latitude},${longitude}`, 'live_location.loc');
        }
        this.ws.sendChatFrame({
          type: 'live_location_update',
          sender: this.session.currentUserId(),
          receiver: this.otherUserId(),
          latitude,
          longitude
        });
      },
      () => {
        this.toast.error('Unable to track your location.');
        this.stopLiveShare(true);
      },
      { enableHighAccuracy: true }
    ));
    this.sharingLive.set(true);
  }

  private stopLiveShare(notify: boolean): void {
    if (this.watchId() !== null) navigator.geolocation.clearWatch(this.watchId()!);
    this.watchId.set(null);
    if (notify) {
      this.ws.sendChatFrame({
        type: 'stop_live_location',
        sender: this.session.currentUserId(),
        receiver: this.otherUserId()
      });
    }
    this.sharingLive.set(false);
  }

  submitAppointment(): void {
    const title = this.aptTitle().trim();
    if (!title || !this.aptDate()) {
      this.toast.warning('Please enter a title and date.');
      return;
    }
    const me = this.session.currentUserId();
    const other = this.otherUserId();
    const asProvider = this.session.isProviderMode();
    const iso = new Date(this.aptDate()).toISOString();
    this.interUC
      .createAppointment({
        title,
        appointmentDate: iso,
        seekerId: asProvider ? other : me,
        providerId: asProvider ? me : other,
        status: 'PENDING',
        isFunded: false,
        totalPrice: 0
      })
      .subscribe({
        next: () => {
          this.emitMessage(`Appointment: ${title} on ${new Date(iso).toLocaleString()}`);
          this.showAppointment.set(false);
          this.aptTitle.set('');
          this.aptDate.set('');
          this.toast.success('Appointment created.');
        },
        error: () => this.toast.error('Could not create the appointment.')
      });
  }

  toggleBlock(): void {
    const req = this.isBlockedByMe()
      ? this.chatUC.unblockUser(this.otherUserId())
      : this.chatUC.blockUser(this.otherUserId(), this.conversationId());
    req.subscribe({
      next: () => {
        this.toast.success(this.isBlockedByMe() ? 'User unblocked.' : 'User blocked.');
        this.chatUC.getConversations().subscribe((list) => {
          this.session.conversations.set(list);
          const t = list.find((c) => c.id === this.conversationId());
          if (t) this.thread.set(t);
        });
      },
      error: () => this.toast.error('Action failed. Please try again.')
    });
  }

  back(): void {
    this.router.navigate(['/messages']);
  }
}
