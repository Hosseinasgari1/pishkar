import { apiClient } from './client';
import {
  EmployerJobRequest,
  ExploreJobItem,
  ExploreJobsResponse,
  JobCategory,
  JobMediaItem,
  JobRequestWritePayload,
  WorkerInboxResponse,
  WorkerInvite,
} from './types';

export const jobsApi = {
  async getCategories(): Promise<JobCategory[]> {
    const { data } = await apiClient.get<JobCategory[]>('/categories/');
    return data;
  },

  async createRequest(payload: JobRequestWritePayload): Promise<EmployerJobRequest> {
    const { data } = await apiClient.post<EmployerJobRequest>('/requests/', payload);
    return data;
  },

  async updateRequest(
    id: number,
    payload: Partial<JobRequestWritePayload>
  ): Promise<EmployerJobRequest> {
    const { data } = await apiClient.patch<EmployerJobRequest>(`/requests/${id}/`, payload);
    return data;
  },

  async uploadMedia(requestId: number, file: File, kind?: 'image' | 'video'): Promise<JobMediaItem> {
    const formData = new FormData();
    formData.append('file', file);
    if (kind) {
      formData.append('kind', kind);
    }
    const { data } = await apiClient.post<JobMediaItem>(`/requests/${requestId}/media/`, formData);
    return data;
  },

  async deleteMedia(requestId: number, mediaId: number): Promise<void> {
    await apiClient.delete(`/requests/${requestId}/media/${mediaId}/`);
  },

  async startSearch(requestId: number): Promise<EmployerJobRequest> {
    const { data } = await apiClient.post<EmployerJobRequest>(`/requests/${requestId}/search/`, {});
    return data;
  },

  async listRequests(): Promise<EmployerJobRequest[]> {
    const { data } = await apiClient.get<EmployerJobRequest[]>('/requests/');
    return data;
  },

  async getRequestDetail(requestId: number): Promise<EmployerJobRequest> {
    const { data } = await apiClient.get<EmployerJobRequest>(`/requests/${requestId}/`);
    return data;
  },

  async selectWorkers(requestId: number, workerIds: number[]): Promise<EmployerJobRequest> {
    const { data } = await apiClient.post<EmployerJobRequest>(`/requests/${requestId}/select/`, {
      worker_ids: workerIds,
    });
    return data;
  },

  async rejectAllCandidates(requestId: number): Promise<EmployerJobRequest> {
    const { data } = await apiClient.post<EmployerJobRequest>(
      `/requests/${requestId}/reject-all/`,
      {}
    );
    return data;
  },

  async cancelRequest(requestId: number): Promise<EmployerJobRequest> {
    const { data } = await apiClient.post<EmployerJobRequest>(`/requests/${requestId}/cancel/`, {});
    return data;
  },

  async getInvites(): Promise<WorkerInboxResponse> {
    const { data } = await apiClient.get<WorkerInboxResponse>('/invites/');
    return data;
  },

  async getInviteDetail(inviteId: number): Promise<WorkerInvite> {
    const { data } = await apiClient.get<WorkerInvite>(`/invites/${inviteId}/`);
    return data;
  },

  async acceptInvite(inviteId: number): Promise<WorkerInvite> {
    const { data } = await apiClient.post<WorkerInvite>(`/invites/${inviteId}/accept/`, {});
    return data;
  },

  async rejectInvite(inviteId: number): Promise<WorkerInvite> {
    const { data } = await apiClient.post<WorkerInvite>(`/invites/${inviteId}/reject/`, {});
    return data;
  },

  async exploreJobs(params?: {
    q?: string;
    category?: number | '';
    work_mode?: string;
    urgent?: boolean;
    matched_only?: boolean;
  }): Promise<ExploreJobsResponse> {
    const query = new URLSearchParams();
    if (params?.q?.trim()) query.set('q', params.q.trim());
    if (params?.category) query.set('category', String(params.category));
    if (params?.work_mode) query.set('work_mode', params.work_mode);
    if (params?.urgent) query.set('urgent', 'true');
    if (params?.matched_only) query.set('matched_only', 'true');
    const qs = query.toString();
    const { data } = await apiClient.get<ExploreJobsResponse>(
      `/jobs/explore/${qs ? `?${qs}` : ''}`
    );
    return data;
  },

  async getExploreJobDetail(jobId: number): Promise<ExploreJobItem> {
    const { data } = await apiClient.get<ExploreJobItem>(`/jobs/explore/${jobId}/`);
    return data;
  },

  async applyToJob(jobId: number): Promise<WorkerInvite> {
    const { data } = await apiClient.post<WorkerInvite>(`/jobs/${jobId}/apply/`, {});
    return data;
  },
};
