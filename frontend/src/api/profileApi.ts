import { apiClient } from './client';
import {
  PortfolioItem,
  PortfolioItemCreateInput,
  ProfilePayload,
  ProfileUpdateInput,
  SkillCategoryTree,
  User,
  UserRole,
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
    const formData = new FormData();
    formData.append('kind', input.kind);
    formData.append('title', input.title);
    formData.append('image', input.image);
    if (input.price !== undefined && input.price !== null) {
      formData.append('price', String(input.price));
    }
    const { data } = await apiClient.post<PortfolioItem>('/me/portfolio/', formData);
    return data;
  },

  async deletePortfolioItem(id: number): Promise<void> {
    await apiClient.delete(`/me/portfolio/${id}/`);
  },

  async getSkills(): Promise<SkillCategoryTree[]> {
    const { data } = await apiClient.get<SkillCategoryTree[]>('/skills/');
    return data;
  },
};
