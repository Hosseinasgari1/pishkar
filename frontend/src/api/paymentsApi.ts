import { apiClient } from './client';
import {
  GatewaySessionInfo,
  PaymentRequestKind,
  RoomDispute,
  RoomPaymentRequest,
  RoomWalletStatusResponse,
  WalletOverviewResponse,
  WithdrawRequestItem,
} from './types';

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${rand}`;
}

export function formatTomanAmount(amount: number): string {
  return `${Math.round(amount).toLocaleString('fa-IR')} تومان`;
}

export const paymentsApi = {
  async getWalletOverview(page = 1, pageSize = 15): Promise<WalletOverviewResponse> {
    const { data } = await apiClient.get<WalletOverviewResponse>('/wallet/', {
      params: { page, page_size: pageSize },
    });
    return data;
  },

  async startTopup(
    amount: number,
    redirectRoomId?: number | null
  ): Promise<{ authority: string; amount: number; gateway_url: string; status: string }> {
    const { data } = await apiClient.post<{
      authority: string;
      amount: number;
      gateway_url: string;
      status: string;
    }>(
      '/wallet/topup/',
      {
        amount,
        ...(redirectRoomId ? { redirect_room_id: redirectRoomId } : {}),
      },
      { headers: { 'Idempotency-Key': makeIdempotencyKey('topup') } }
    );
    return data;
  },

  async getFakeGatewaySession(authority: string): Promise<GatewaySessionInfo> {
    const { data } = await apiClient.get<GatewaySessionInfo>(`/payments/fake/${authority}/`);
    return data;
  },

  async submitGatewayCallback(
    authority: string,
    status: 'OK' | 'CANCEL'
  ): Promise<{
    authority: string;
    status: string;
    amount: number;
    ref_id: string;
    redirect_room_id: number | null;
    wallet_balance: number;
    success: boolean;
  }> {
    const { data } = await apiClient.post('/payments/callback/', { authority, status });
    return data;
  },

  async getRoomWallet(roomId: number): Promise<RoomWalletStatusResponse> {
    const { data } = await apiClient.get<RoomWalletStatusResponse>(`/rooms/${roomId}/wallet/`);
    return data;
  },

  async createPaymentRequest(
    roomId: number,
    kind: PaymentRequestKind,
    amount: number
  ): Promise<RoomPaymentRequest> {
    const { data } = await apiClient.post<RoomPaymentRequest>(
      `/rooms/${roomId}/payment-requests/`,
      { kind, amount }
    );
    return data;
  },

  async acceptPaymentRequest(prId: number): Promise<RoomPaymentRequest> {
    const { data } = await apiClient.post<RoomPaymentRequest>(`/payment-requests/${prId}/accept/`);
    return data;
  },

  async fundPaymentRequest(prId: number): Promise<RoomPaymentRequest> {
    const { data } = await apiClient.post<RoomPaymentRequest>(
      `/payment-requests/${prId}/fund/`,
      {},
      { headers: { 'Idempotency-Key': makeIdempotencyKey(`fund_${prId}`) } }
    );
    return data;
  },

  async markArrived(roomId: number): Promise<void> {
    await apiClient.post(`/rooms/${roomId}/arrived/`);
  },

  async confirmArrival(roomId: number): Promise<void> {
    await apiClient.post(
      `/rooms/${roomId}/confirm-arrival/`,
      {},
      { headers: { 'Idempotency-Key': makeIdempotencyKey(`confirm_arr_${roomId}`) } }
    );
  },

  async markDone(roomId: number): Promise<void> {
    await apiClient.post(`/rooms/${roomId}/mark-done/`);
  },

  async releaseFinal(roomId: number): Promise<void> {
    await apiClient.post(
      `/rooms/${roomId}/release/`,
      {},
      { headers: { 'Idempotency-Key': makeIdempotencyKey(`release_${roomId}`) } }
    );
  },

  async cancelRoom(roomId: number): Promise<void> {
    await apiClient.post(
      `/rooms/${roomId}/cancel/`,
      {},
      { headers: { 'Idempotency-Key': makeIdempotencyKey(`cancel_${roomId}`) } }
    );
  },

  async openDispute(roomId: number, reason: string, description: string): Promise<RoomDispute> {
    const { data } = await apiClient.post<RoomDispute>(`/rooms/${roomId}/disputes/`, {
      reason,
      description,
    });
    return data;
  },

  async listWithdrawals(): Promise<WithdrawRequestItem[]> {
    const { data } = await apiClient.get<WithdrawRequestItem[]>('/withdrawals/');
    return data;
  },

  async createWithdrawal(amount: number, iban: string): Promise<WithdrawRequestItem> {
    const { data } = await apiClient.post<WithdrawRequestItem>('/withdrawals/', { amount, iban });
    return data;
  },
};
