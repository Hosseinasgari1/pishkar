import { apiClient } from './client';
import {
  ChatMessage,
  ChatMessagesPage,
  WorkRoomDetail,
  WorkRoomSummary,
  WorkshopDetail,
} from './types';

export const chatApi = {
  async listRooms(): Promise<WorkRoomSummary[]> {
    const { data } = await apiClient.get<WorkRoomSummary[]>('/rooms/');
    return data;
  },

  async getRoomDetail(roomId: number): Promise<WorkRoomDetail> {
    const { data } = await apiClient.get<WorkRoomDetail>(`/rooms/${roomId}/`);
    return data;
  },

  async getMessages(
    roomId: number,
    options?: { before?: number | null; limit?: number }
  ): Promise<ChatMessagesPage> {
    const params: Record<string, string | number> = {
      limit: options?.limit ?? 30,
    };
    if (options?.before) {
      params.before = options.before;
    }
    const { data } = await apiClient.get<ChatMessagesPage>(`/rooms/${roomId}/messages/`, {
      params,
    });
    return data;
  },

  async sendTextMessage(roomId: number, body: string): Promise<ChatMessage> {
    const { data } = await apiClient.post<ChatMessage>(`/rooms/${roomId}/messages/`, { body });
    return data;
  },

  async uploadAttachment(roomId: number, file: File, body = ''): Promise<ChatMessage> {
    const formData = new FormData();
    formData.append('file', file);
    if (body.trim()) {
      formData.append('body', body.trim());
    }
    const { data } = await apiClient.post<ChatMessage>(`/rooms/${roomId}/attachments/`, formData);
    return data;
  },

  async markRead(
    roomId: number,
    messageId?: number
  ): Promise<{
    room_id: number;
    last_read_message_id: number;
    unread_count: number;
    total_unread_count: number;
  }> {
    const { data } = await apiClient.post<{
      room_id: number;
      last_read_message_id: number;
      unread_count: number;
      total_unread_count: number;
    }>(`/rooms/${roomId}/read/`, messageId ? { message_id: messageId } : {});
    return data;
  },

  async getWorkshop(workshopId: number): Promise<WorkshopDetail> {
    const { data } = await apiClient.get<WorkshopDetail>(`/workshops/${workshopId}/`);
    return data;
  },

  async getUnreadCount(): Promise<{ unread_count: number }> {
    const { data } = await apiClient.get<{ unread_count: number }>('/me/unread-count/');
    return data;
  },
};
