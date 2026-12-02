import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { ChatRepository } from '../../core/repositories/contracts.repository';
import { ChatMessage, ConversationThread } from '../../core/domain/entities/models';
import { API_CONFIG, resolveMediaUrl } from '../datasources/api.config';
import { mapChatMessage, mapConversation, unwrapList } from '../mappers/domain.mapper';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable({ providedIn: 'root' })
export class ChatRepositoryImpl extends ChatRepository {
  private readonly http = inject(HttpClient);

  getConversations(): Observable<ConversationThread[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/chat/conversations/`)
      .pipe(map((res) => unwrapList(res).map(mapConversation)));
  }

  createConversation(recipientId: string): Observable<{ id: string }> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/chat/conversations/`, { recipient_id: recipientId })
      .pipe(map((res) => ({ id: String(res?.id || res?.chat?.id || '') })));
  }

  getMessages(conversationOrUserId: string, limit = 80, offset = 0): Observable<ChatMessage[]> {
    const params = new HttpParams()
      .set('conversation', conversationOrUserId)
      .set('limit', String(limit))
      .set('offset', String(offset));
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/chat/messages/`, { params })
      .pipe(map((res) => unwrapList(res).map(mapChatMessage)));
  }

  sendMessageHttp(
    conversationId: string,
    content: string,
    mediaUrl?: string,
    messageType = 'TEXT'
  ): Observable<ChatMessage> {
    return this.http
      .post<any>(`${API_CONFIG.baseUrl}/chat/messages/`, {
        conversation_id: conversationId,
        content,
        message: content,
        media_url: mediaUrl || '',
        message_type: messageType
      })
      .pipe(map(mapChatMessage));
  }

  uploadChatAttachment(file: File): Observable<{ mediaUrl: string; fileName: string }> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('subfolder', 'chat');
    return this.http.post<any>(`${API_CONFIG.baseUrl}/media/upload/`, fd).pipe(
      map((res) => ({
        mediaUrl: resolveMediaUrl(String(res?.url || res?.data?.url || res?.media_url || '')),
        fileName: String(res?.file_name || file.name)
      }))
    );
  }

  markConversationSeen(receiverId: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/chat/conversations/set_seen/`, { receiver_id: receiverId })
      .pipe(map(() => true));
  }

  blockUser(userId: string, conversationId?: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/chat/conversations/block_chat/`, {
        user_id: userId,
        conversation_id: conversationId || ''
      })
      .pipe(map(() => true));
  }

  unblockUser(userId: string): Observable<boolean> {
    return this.http
      .post<unknown>(`${API_CONFIG.baseUrl}/chat/conversations/unblock_chat/`, { user_id: userId })
      .pipe(map(() => true));
  }

  getBlockedUsers(): Observable<string[]> {
    return this.http
      .get<any>(`${API_CONFIG.baseUrl}/chat/conversations/blocked_users/`)
      .pipe(
        map((res) =>
          unwrapList(res).map((item: any) => String(item?.blocked || item?.user_id || ''))
        )
      );
  }
}
