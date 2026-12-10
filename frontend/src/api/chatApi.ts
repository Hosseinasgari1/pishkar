import { apiClient } from './client';
import {
  ChatMessage,
  ChatMessagesPage,
  SocialChannelDetail,
  SocialChannelSummary,
  SocialMessageItem,
  VirtualCompanyInvitation,
  VirtualCompanyInvitationListResponse,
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

  async listSocialChannels(): Promise<SocialChannelSummary[]> {
    const { data } = await apiClient.get<SocialChannelSummary[]>('/messenger/channels/');
    return data;
  },

  async startDirectChat(targetUserId: number): Promise<SocialChannelDetail> {
    const { data } = await apiClient.post<SocialChannelDetail>('/messenger/direct/', {
      target_user_id: targetUserId,
    });
    return data;
  },

  async createGroupChannel(input: {
    title: string;
    description?: string;
    member_ids: number[];
  }): Promise<SocialChannelDetail> {
    const { data } = await apiClient.post<SocialChannelDetail>('/messenger/groups/', input);
    return data;
  },

  async createVirtualCompany(input: {
    title: string;
    description?: string;
    skill_category_id: number;
    member_ids: number[];
  }): Promise<SocialChannelDetail> {
    const { data } = await apiClient.post<SocialChannelDetail>('/messenger/companies/', input);
    return data;
  },

  async listVirtualCompanyInvitations(): Promise<VirtualCompanyInvitationListResponse> {
    const { data } = await apiClient.get<VirtualCompanyInvitationListResponse>(
      '/messenger/invitations/'
    );
    return data;
  },

  async respondVirtualCompanyInvitation(
    id: number,
    decision: 'approve' | 'reject'
  ): Promise<VirtualCompanyInvitation> {
    const { data } = await apiClient.post<VirtualCompanyInvitation>(
      `/messenger/invitations/${id}/respond/`,
      { decision }
    );
    return data;
  },

  async getSocialChannelDetail(channelId: number): Promise<SocialChannelDetail> {
    const { data } = await apiClient.get<SocialChannelDetail>(`/messenger/channels/${channelId}/`);
    return data;
  },

  async inviteToSocialChannel(
    channelId: number,
    memberIds: number[]
  ): Promise<SocialChannelDetail> {
    const { data } = await apiClient.post<SocialChannelDetail>(
      `/messenger/channels/${channelId}/invite/`,
      { member_ids: memberIds }
    );
    return data;
  },

  async getSocialMessages(channelId: number): Promise<{ results: SocialMessageItem[] }> {
    const { data } = await apiClient.get<{ results: SocialMessageItem[] }>(
      `/messenger/channels/${channelId}/messages/`
    );
    return data;
  },

  async sendSocialMessage(channelId: number, body: string): Promise<SocialMessageItem> {
    const { data } = await apiClient.post<SocialMessageItem>(
      `/messenger/channels/${channelId}/messages/`,
      { body }
    );
    return data;
  },

  async markSocialRead(channelId: number): Promise<{
    channel_id: number;
    last_read_message_id: number;
    total_unread_count: number;
  }> {
    const { data } = await apiClient.post<{
      channel_id: number;
      last_read_message_id: number;
      total_unread_count: number;
    }>(`/messenger/channels/${channelId}/read/`);
    return data;
  },
};
