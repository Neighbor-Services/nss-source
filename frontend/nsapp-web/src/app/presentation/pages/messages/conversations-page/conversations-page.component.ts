import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionStore } from '../../../../core/state/session.store';
import { ChatUseCases } from '../../../../core/usecases/domain.usecases';
import { RealtimeWsService } from '../../../../core/services/realtime-ws.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ConversationThread } from '../../../../core/domain/entities/models';

@Component({
  selector: 'ns-conversations-page',
  standalone: true,
  imports: [FormsModule, DatePipe],
  templateUrl: './conversations-page.component.html',
  styleUrl: './conversations-page.component.css'
})
export class ConversationsPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  readonly ws = inject(RealtimeWsService);
  private readonly chatUC = inject(ChatUseCases);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly query = signal('');

  readonly threads = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = [...this.session.conversations()].sort((a, b) =>
      String(b.lastMessage?.createdAt || b.updatedAt || '').localeCompare(
        String(a.lastMessage?.createdAt || a.updatedAt || '')
      )
    );
    if (!q) return list;
    return list.filter((t) => this.nameOf(t).toLowerCase().includes(q));
  });

  ngOnInit(): void {
    this.chatUC.getConversations().subscribe({
      next: (list) => {
        this.session.conversations.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('Unable to load conversations.');
      }
    });
  }

  otherUserId(t: ConversationThread): string {
    return t.other?.userId || t.other?.id || (t.user1 === this.session.currentUserId() ? t.user2 : t.user1);
  }

  nameOf(t: ConversationThread): string {
    const p = t.other;
    const name = `${p?.firstName || ''} ${p?.lastName || ''}`.trim();
    return name || 'Unknown user';
  }

  isOnline(t: ConversationThread): boolean {
    const id = this.otherUserId(t);
    const live = this.ws.onlineUsers()[id];
    return live ?? Boolean(t.other?.isOnline);
  }

  preview(t: ConversationThread): string {
    const m = t.lastMessage;
    if (!m) return 'No messages yet';
    if (m.mediaUrl?.endsWith('location.loc')) return 'Shared a location';
    if (m.withImage) return 'Photo';
    if (m.mediaUrl) return m.fileName || 'Attachment';
    return m.message;
  }

  open(t: ConversationThread): void {
    this.router.navigate(['/chat', this.otherUserId(t)]);
  }

  toggleBlock(t: ConversationThread, event: Event): void {
    event.stopPropagation();
    const uid = this.otherUserId(t);
    const req = t.isBlockedByMe ? this.chatUC.unblockUser(uid) : this.chatUC.blockUser(uid, t.id);
    req.subscribe({
      next: () => {
        this.toast.success(t.isBlockedByMe ? 'User unblocked.' : 'User blocked.');
        this.session.refreshConversations();
      },
      error: () => this.toast.error('Action failed. Please try again.')
    });
  }
}
