import { apiClient } from './client';

export type DevelopWorkspaceStatus =
  | 'idle'
  | 'running_agent'
  | 'building_preview'
  | 'deploying'
  | 'rolling_back'
  | 'error';

export interface DevelopWorkspaceInfo {
  slug: string;
  agy_conversation_id: string;
  selected_model: string;
  status: DevelopWorkspaceStatus;
  preview_healthy: boolean;
  last_preview_build_at: string | null;
  last_error: string;
  updated_at: string;
}

export interface DevelopModelItem {
  id: string;
  label: string;
}

export interface DevelopModelsResponse {
  models: DevelopModelItem[];
  signed_in: boolean;
  error: string;
}

export interface DevelopPreviewSessionResponse {
  ok: boolean;
  preview_url: string;
  target: string;
  preview_healthy: boolean;
}

export interface DevelopChangedFile {
  path: string;
  status: string;
  scope: 'frontend' | 'backend' | 'other';
}

export interface DevelopStepItem {
  id: string;
  kind: 'agent_step' | 'tool' | 'build' | 'preview' | 'error';
  title: string;
  detail: string;
  state: 'active' | 'done' | 'error';
}

export interface DevelopMessageItem {
  id: number;
  role: 'user' | 'assistant' | 'system';
  author_username: string | null;
  content: string;
  status: 'pending' | 'streaming' | 'done' | 'cancelled' | 'failed';
  preview_url: string;
  changed_files: DevelopChangedFile[];
  steps: DevelopStepItem[];
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface DevelopDeploymentItem {
  id: number;
  action: 'deploy' | 'rollback';
  status: 'running' | 'restarting' | 'succeeded' | 'failed';
  previous_commit: string;
  target_commit: string;
  summary: string;
  log: string;
  triggered_by_username: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface DevelopCommitInfo {
  sha: string;
  short_sha: string;
  subject: string;
  branch: string;
}

export interface DevelopStatusResponse {
  workspace: DevelopWorkspaceInfo;
  preview_url: string;
  preview_healthy: boolean;
  main_commit: DevelopCommitInfo;
  preview_commit: DevelopCommitInfo;
  changed_files: DevelopChangedFile[];
  diff_stat: string;
  git_error: string;
  agy_available: boolean;
  agy_error: string;
  deployments: DevelopDeploymentItem[];
  deploy_state: {
    deployment_id?: number;
    action?: string;
    status?: string;
    log?: string;
    updated_at?: string;
  } | null;
}

export interface DevelopDiffResponse {
  changed_files: DevelopChangedFile[];
  stat: string;
  patch: string;
}

export const developApi = {
  async getStatus(): Promise<DevelopStatusResponse> {
    const { data } = await apiClient.get<DevelopStatusResponse>('/develop/status/');
    return data;
  },

  async getMessages(): Promise<DevelopMessageItem[]> {
    const { data } = await apiClient.get<{ messages: DevelopMessageItem[] }>('/develop/messages/');
    return data.messages;
  },

  async getDiff(): Promise<DevelopDiffResponse> {
    const { data } = await apiClient.get<DevelopDiffResponse>('/develop/diff/');
    return data;
  },

  async getModels(): Promise<DevelopModelsResponse> {
    const { data } = await apiClient.get<DevelopModelsResponse>('/develop/models/');
    return data;
  },

  async createPreviewSession(toPath = '/'): Promise<DevelopPreviewSessionResponse> {
    const { data } = await apiClient.post<DevelopPreviewSessionResponse>('/develop/preview-session/', {
      to: toPath,
    });
    return data;
  },

  async exitPreviewSession(): Promise<void> {
    await apiClient.post('/develop/preview-exit/');
  },

  async sendPrompt(
    prompt: string,
    options?: { newSession?: boolean; model?: string }
  ): Promise<{ user_message: DevelopMessageItem; assistant_message: DevelopMessageItem }> {
    const { data } = await apiClient.post<{
      user_message: DevelopMessageItem;
      assistant_message: DevelopMessageItem;
    }>('/develop/prompt/', {
      prompt,
      new_session: options?.newSession ?? false,
      model: options?.model ?? '',
    });
    return data;
  },

  async cancelPrompt(): Promise<void> {
    await apiClient.post('/develop/cancel/');
  },

  async startNewSession(): Promise<{ detail: string; message: DevelopMessageItem }> {
    const { data } = await apiClient.post<{ detail: string; message: DevelopMessageItem }>(
      '/develop/new-session/'
    );
    return data;
  },

  async rebuildPreview(): Promise<void> {
    await apiClient.post('/develop/rebuild-preview/');
  },

  async resetPreview(): Promise<void> {
    await apiClient.post('/develop/reset-preview/');
  },

  async deploy(): Promise<DevelopDeploymentItem> {
    const { data } = await apiClient.post<{ deployment: DevelopDeploymentItem }>('/develop/deploy/');
    return data.deployment;
  },

  async rollback(payload: { deployment_id?: number; commit?: string }): Promise<DevelopDeploymentItem> {
    const { data } = await apiClient.post<{ deployment: DevelopDeploymentItem }>(
      '/develop/rollback/',
      payload
    );
    return data.deployment;
  },
};
