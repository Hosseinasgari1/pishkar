import { apiClient } from './client';
import {
  ColleagueCollaborationOffer,
  ColleagueOfferListResponse,
  ColleagueOfferType,
  ColleagueStatus,
  ExploreTab,
  GeoLocation,
  HomeFeedResponse,
  IncomingColleagueListResponse,
  IncomingColleagueRequest,
  IncomingEndorsementListResponse,
  IncomingEndorsementRequest,
  IncomingWorkCaseConfirmation,
  IncomingWorkCaseConfirmationListResponse,
  PortfolioItem,
  PortfolioItemCreateInput,
  ProfileNetworkResponse,
  ProfilePayload,
  ProfileUpdateInput,
  PublicWorkerProfile,
  SkillCategoryTree,
  SkillWorkMode,
  UnifiedExploreResponse,
  User,
  UserRole,
  WorkerCredential,
  WorkerCredentialCreateInput,
} from './types';

export const profileApi = {
  async getMe(): Promise<User> {
    const { data } = await apiClient.get<User>('/me/');
    return data;
  },

  async selectRole(role: UserRole): Promise<{ detail: string; user: User }> {
    const { data } = await apiClient.post<{ detail: string; user: User }>('/me/role/', { role });
    return data;
  },

  async getProfile(): Promise<ProfilePayload> {
    const { data } = await apiClient.get<ProfilePayload>('/me/profile/');
    return data;
  },

  async updateProfile(input: ProfileUpdateInput): Promise<ProfilePayload> {
    const hasFiles = input.avatar instanceof File || input.cover_image instanceof File;
    if (hasFiles) {
      const formData = new FormData();
      if (input.full_name !== undefined) formData.append('full_name', input.full_name);
      if (input.national_code !== undefined) {
        formData.append('national_code', input.national_code);
      }
      if (input.city !== undefined) formData.append('city', input.city);
      if (input.headline !== undefined) formData.append('headline', input.headline);
      if (input.bio !== undefined) formData.append('bio', input.bio);
      if (input.avatar instanceof File) formData.append('avatar', input.avatar);
      if (input.remove_avatar !== undefined) {
        formData.append('remove_avatar', input.remove_avatar ? 'true' : 'false');
      }
      if (input.cover_image instanceof File) formData.append('cover_image', input.cover_image);
      if (input.remove_cover !== undefined) {
        formData.append('remove_cover', input.remove_cover ? 'true' : 'false');
      }

      if (input.skill_ids !== undefined) {
        formData.append('skill_ids', JSON.stringify(input.skill_ids));
      }
      if (input.work_modes !== undefined) {
        formData.append('work_modes', JSON.stringify(input.work_modes));
      }
      if (input.location !== undefined) {
        formData.append('location', input.location ? JSON.stringify(input.location) : 'null');
      }
      if (input.company_name !== undefined) {
        formData.append('company_name', input.company_name);
      }

      const { data } = await apiClient.patch<ProfilePayload>('/me/profile/', formData);
      return data;
    }

    const { data } = await apiClient.patch<ProfilePayload>('/me/profile/', {
      ...(input.full_name !== undefined ? { full_name: input.full_name } : {}),
      ...(input.national_code !== undefined ? { national_code: input.national_code } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.headline !== undefined ? { headline: input.headline } : {}),
      ...(input.bio !== undefined ? { bio: input.bio } : {}),
      ...(input.remove_avatar !== undefined ? { remove_avatar: input.remove_avatar } : {}),
      ...(input.remove_cover !== undefined ? { remove_cover: input.remove_cover } : {}),
      ...(input.skill_ids !== undefined ? { skill_ids: input.skill_ids } : {}),
      ...(input.work_modes !== undefined ? { work_modes: input.work_modes } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.company_name !== undefined ? { company_name: input.company_name } : {}),
    });
    return data;
  },

  async createPortfolioItem(input: PortfolioItemCreateInput): Promise<PortfolioItem> {
    const hasFile = input.image instanceof File || input.video instanceof File;
    if (hasFile) {
      const formData = new FormData();
      formData.append('kind', input.kind);
      if (input.title) formData.append('title', input.title);
      if (input.description) formData.append('description', input.description);
      if (input.image instanceof File) formData.append('image', input.image);
      if (input.video instanceof File) formData.append('video', input.video);
      if (input.price !== undefined && input.price !== null) {
        formData.append('price', String(input.price));
      }
      if (input.skill_id != null) formData.append('skill_id', String(input.skill_id));
      if (input.progress_percent !== undefined) {
        formData.append('progress_percent', String(input.progress_percent));
      }
      if (input.work_location_mode) {
        formData.append('work_location_mode', input.work_location_mode);
      }
      if (input.lat != null) formData.append('lat', String(input.lat));
      if (input.lng != null) formData.append('lng', String(input.lng));
      if (input.employer_username) {
        formData.append('employer_username', input.employer_username);
      }
      if (input.is_pishkar_project !== undefined) {
        formData.append('is_pishkar_project', input.is_pishkar_project ? 'true' : 'false');
      }
      const { data } = await apiClient.post<PortfolioItem>('/me/portfolio/', formData);
      return data;
    }

    const { data } = await apiClient.post<PortfolioItem>('/me/portfolio/', {
      kind: input.kind,
      ...(input.title ? { title: input.title } : {}),
      description: input.description || '',
      ...(input.price !== undefined && input.price !== null ? { price: input.price } : {}),
      ...(input.skill_id != null ? { skill_id: input.skill_id } : {}),
      ...(input.progress_percent !== undefined
        ? { progress_percent: input.progress_percent }
        : {}),
      ...(input.work_location_mode ? { work_location_mode: input.work_location_mode } : {}),
      ...(input.lat != null ? { lat: input.lat } : {}),
      ...(input.lng != null ? { lng: input.lng } : {}),
      ...(input.employer_username ? { employer_username: input.employer_username } : {}),
      ...(input.is_pishkar_project !== undefined
        ? { is_pishkar_project: input.is_pishkar_project }
        : {}),
    });
    return data;
  },

  async deletePortfolioItem(id: number): Promise<void> {
    await apiClient.delete(`/me/portfolio/${id}/`);
  },

  async getIncomingWorkCaseConfirmations(): Promise<IncomingWorkCaseConfirmationListResponse> {
    const { data } = await apiClient.get<IncomingWorkCaseConfirmationListResponse>(
      '/me/work-case-confirmations/'
    );
    return data;
  },

  async respondWorkCaseConfirmation(
    id: number,
    decision: 'approve' | 'reject'
  ): Promise<IncomingWorkCaseConfirmation> {
    const { data } = await apiClient.post<IncomingWorkCaseConfirmation>(
      `/me/work-case-confirmations/${id}/respond/`,
      { decision }
    );
    return data;
  },

  async createCredential(input: WorkerCredentialCreateInput): Promise<WorkerCredential> {
    if (input.document_image instanceof File) {
      const formData = new FormData();
      if (input.skill_id != null) formData.append('skill_id', String(input.skill_id));
      if (input.kind) formData.append('kind', input.kind);
      if (input.credential_type) formData.append('credential_type', input.credential_type);
      if (input.tracking_code) formData.append('tracking_code', input.tracking_code);
      if (input.endorser_username) formData.append('endorser_username', input.endorser_username);
      if (input.title) formData.append('title', input.title);
      if (input.organization) formData.append('organization', input.organization);
      if (input.period) formData.append('period', input.period);
      if (input.description) formData.append('description', input.description);
      formData.append('document_image', input.document_image);
      const { data } = await apiClient.post<WorkerCredential>('/me/credentials/', formData);
      return data;
    }

    const { data } = await apiClient.post<WorkerCredential>('/me/credentials/', {
      ...(input.skill_id != null ? { skill_id: input.skill_id } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.credential_type ? { credential_type: input.credential_type } : {}),
      ...(input.tracking_code !== undefined ? { tracking_code: input.tracking_code } : {}),
      ...(input.endorser_username !== undefined
        ? { endorser_username: input.endorser_username }
        : {}),
      ...(input.title ? { title: input.title } : {}),
      organization: input.organization || '',
      period: input.period || '',
      description: input.description || '',
    });
    return data;
  },

  async deleteCredential(id: number): Promise<void> {
    await apiClient.delete(`/me/credentials/${id}/`);
  },

  async getIncomingVerifications(): Promise<IncomingEndorsementListResponse> {
    const { data } = await apiClient.get<IncomingEndorsementListResponse>(
      '/me/credential-verifications/'
    );
    return data;
  },

  async respondVerification(
    id: number,
    decision: 'approve' | 'reject'
  ): Promise<IncomingEndorsementRequest> {
    const { data } = await apiClient.post<IncomingEndorsementRequest>(
      `/me/credential-verifications/${id}/respond/`,
      { decision }
    );
    return data;
  },

  async getPublicWorkerProfile(workerId: number): Promise<PublicWorkerProfile> {
    const { data } = await apiClient.get<PublicWorkerProfile>(`/profiles/workers/${workerId}/`);
    return data;
  },

  async toggleFollowWorker(
    workerId: number,
    shouldFollow: boolean
  ): Promise<{ is_following: boolean; followers_count: number }> {
    const { data } = shouldFollow
      ? await apiClient.post<{ is_following: boolean; followers_count: number }>(
          `/profiles/workers/${workerId}/follow/`
        )
      : await apiClient.delete<{ is_following: boolean; followers_count: number }>(
          `/profiles/workers/${workerId}/follow/`
        );
    return data;
  },

  async sendColleagueRequest(workerId: number): Promise<{
    colleague_status: ColleagueStatus;
    colleague_request_id: number | null;
    colleagues_count: number;
  }> {
    const { data } = await apiClient.post<{
      colleague_status: ColleagueStatus;
      colleague_request_id: number | null;
      colleagues_count: number;
    }>(`/profiles/workers/${workerId}/colleague/`);
    return data;
  },

  async removeColleague(workerId: number): Promise<{
    colleague_status: ColleagueStatus;
    colleague_request_id: number | null;
    colleagues_count: number;
  }> {
    const { data } = await apiClient.delete<{
      colleague_status: ColleagueStatus;
      colleague_request_id: number | null;
      colleagues_count: number;
    }>(`/profiles/workers/${workerId}/colleague/`);
    return data;
  },

  async getColleagueRequests(): Promise<IncomingColleagueListResponse> {
    const { data } = await apiClient.get<IncomingColleagueListResponse>('/me/colleague-requests/');
    return data;
  },

  async respondColleagueRequest(
    id: number,
    decision: 'approve' | 'reject'
  ): Promise<IncomingColleagueRequest> {
    const { data } = await apiClient.post<IncomingColleagueRequest>(
      `/me/colleague-requests/${id}/respond/`,
      { decision }
    );
    return data;
  },

  async getMyNetwork(): Promise<ProfileNetworkResponse> {
    const { data } = await apiClient.get<ProfileNetworkResponse>('/me/network/');
    return data;
  },

  async getWorkerNetwork(workerId: number): Promise<ProfileNetworkResponse> {
    const { data } = await apiClient.get<ProfileNetworkResponse>(
      `/profiles/workers/${workerId}/network/`
    );
    return data;
  },

  async getColleagueOffers(): Promise<ColleagueOfferListResponse> {
    const { data } = await apiClient.get<ColleagueOfferListResponse>('/me/colleague-offers/');
    return data;
  },

  async sendColleagueOffer(input: {
    recipient_id: number;
    offer_type: ColleagueOfferType;
    job_request_id?: number | null;
    title: string;
    message?: string;
  }): Promise<ColleagueCollaborationOffer> {
    const { data } = await apiClient.post<ColleagueCollaborationOffer>(
      '/me/colleague-offers/',
      input
    );
    return data;
  },

  async respondColleagueOffer(
    id: number,
    decision: 'approve' | 'reject'
  ): Promise<ColleagueCollaborationOffer> {
    const { data } = await apiClient.post<ColleagueCollaborationOffer>(
      `/me/colleague-offers/${id}/respond/`,
      { decision }
    );
    return data;
  },

  async getHomeFeed(): Promise<HomeFeedResponse> {
    const { data } = await apiClient.get<HomeFeedResponse>('/feed/');
    return data;
  },

  async getUnifiedExplore(
    query = '',
    tab: ExploreTab = 'all'
  ): Promise<UnifiedExploreResponse> {
    const { data } = await apiClient.get<UnifiedExploreResponse>('/explore/', {
      params: { q: query, tab },
    });
    return data;
  },

  async getSkills(): Promise<SkillCategoryTree[]> {
    const { data } = await apiClient.get<SkillCategoryTree[]>('/skills/');
    return data;
  },

  async upsertWorkerSkill(input: {
    skill_id: number;
    work_modes: SkillWorkMode[];
    location?: GeoLocation | null;
  }): Promise<ProfilePayload> {
    const { data } = await apiClient.post<ProfilePayload>('/me/worker-skills/', {
      skill_id: input.skill_id,
      work_modes: input.work_modes,
      location: input.location ?? null,
    });
    return data;
  },

  async deleteWorkerSkill(skillId: number): Promise<ProfilePayload> {
    const { data } = await apiClient.delete<ProfilePayload>(`/me/worker-skills/${skillId}/`);
    return data;
  },
};
