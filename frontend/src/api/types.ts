export type UserRole = 'employer' | 'worker';
export type WorkMode = 'onsite' | 'remote';

export interface User {
  id: number;
  username: string;
  phone: string;
  is_phone_verified: boolean;
  role: UserRole | null;
  profile_completed: boolean;
  worker_profile_completed: boolean;
  first_name?: string;
  last_name?: string;
  email?: string;
}

export interface RegisterPayload {
  username: string;
  password: string;
  phone: string;
}

export interface RegisterResponse {
  detail: string;
  phone: string;
  expires_in: number;
  resend_after: number;
  dev_code?: string;
}

export interface VerifyOtpPayload {
  phone: string;
  code: string;
}

export interface VerifyOtpResponse {
  detail: string;
  access: string;
  user: User;
}

export interface ResendOtpResponse {
  detail: string;
  expires_in: number;
  resend_after: number;
  dev_code?: string;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface LoginResponse {
  access: string;
  user: User;
}

export interface SkillCategoryChild {
  id: number;
  name: string;
  parent: number | null;
  parent_name?: string | null;
}

export interface SkillCategoryTree {
  id: number;
  name: string;
  parent: number | null;
  children: SkillCategoryChild[];
}

export interface GeoLocation {
  lat: number;
  lng: number;
}

export interface WorkerProfileData {
  skill_ids: number[];
  skills: SkillCategoryChild[];
  work_modes: WorkMode[];
  location?: GeoLocation | null;
  has_location?: boolean;
  is_completed?: boolean;
}

export interface EmployerProfileData {
  company_name: string;
}

export interface PortfolioItem {
  id: number;
  kind: 'portfolio' | 'product';
  title: string;
  image: string;
  price: number | null;
  views_count: number;
  created_at: string;
}

export interface PortfolioItemCreateInput {
  kind: 'portfolio' | 'product';
  title: string;
  image: File;
  price?: number | null;
}

export type WorkerCredentialKind = 'experience' | 'certificate';

export interface WorkerCredential {
  id: number;
  kind: WorkerCredentialKind;
  title: string;
  organization: string;
  period: string;
  description: string;
  document_image: string | null;
  created_at: string;
}

export interface WorkerCredentialCreateInput {
  kind: WorkerCredentialKind;
  title: string;
  organization?: string;
  period?: string;
  description?: string;
  document_image?: File | null;
}

export interface ProfileStats {
  completed_jobs_count: number;
  portfolio_count: number;
  product_count: number;
  credentials_count: number;
  total_views: number;
}

export interface ProfilePayload {
  id?: number;
  username?: string;
  is_phone_verified?: boolean;
  member_since?: string | null;
  role: UserRole | null;
  full_name: string;
  national_code: string | null;
  city: string;
  headline: string;
  avatar: string | null;
  cover_image: string | null;
  bio: string;
  is_completed: boolean;
  worker_completed: boolean;
  worker_profile?: WorkerProfileData;
  employer_profile?: EmployerProfileData;
  portfolio_items: PortfolioItem[];
  credentials?: WorkerCredential[];
  stats?: ProfileStats;
}

export interface PublicWorkerProfile {
  id: number;
  is_phone_verified: boolean;
  member_since: string | null;
  full_name: string;
  city: string;
  headline: string;
  avatar: string | null;
  cover_image: string | null;
  bio: string;
  is_completed: boolean;
  worker_completed: boolean;
  worker_profile: WorkerProfileData;
  portfolio_items: PortfolioItem[];
  credentials: WorkerCredential[];
  stats: ProfileStats;
}

export interface ProfileUpdateInput {
  full_name?: string;
  national_code?: string;
  city?: string;
  headline?: string;
  bio?: string;
  avatar?: File | null;
  remove_avatar?: boolean;
  cover_image?: File | null;
  remove_cover?: boolean;
  skill_ids?: number[];
  work_modes?: WorkMode[];
  location?: GeoLocation | null;
  company_name?: string;
}

export type JobWorkMode = 'employer_goes' | 'worker_comes' | 'both' | 'remote';
export type JobRequestStatus = 'draft' | 'searching' | 'matched' | 'cancelled';
export type JobInviteStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'expired'
  | 'selected'
  | 'not_selected';

export interface CategoryMetric {
  id: number;
  key: string;
  label: string;
  field_type: 'text' | 'select' | 'number';
  options: string[];
  placeholder: string;
  is_required: boolean;
  sort_order: number;
}

export interface JobCategory {
  id: number;
  name: string;
  parent: number | null;
  metrics: CategoryMetric[];
}

export interface JobMediaItem {
  id: number;
  kind: 'image' | 'video' | 'audio';
  url: string;
  size: number;
  created_at: string;
}

export interface EmployerCandidate {
  invite_id: number;
  worker_id: number;
  full_name: string;
  headline?: string;
  city: string;
  avatar: string | null;
  bio: string;
  is_verified?: boolean;
  skills: { id: number; name: string }[];
  work_modes: WorkMode[];
  portfolio_count?: number;
  credentials_count?: number;
  room_id?: number | null;
  status: JobInviteStatus;
  round: number;
  responded_at: string | null;
}

export interface EmployerJobRequest {
  id: number;
  description: string;
  category: { id: number; name: string };
  metrics: Record<string, string>;
  start_at: string | null;
  workers_needed: number;
  is_urgent: boolean;
  work_mode: JobWorkMode;
  lat: string | null;
  lng: string | null;
  address: string | null;
  status: JobRequestStatus;
  current_round: number;
  media: JobMediaItem[];
  candidates: EmployerCandidate[];
  accepted_count: number;
  pending_count: number;
  workshop_id?: number | null;
  room_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface JobRequestWritePayload {
  description: string;
  category: number;
  metrics?: Record<string, string>;
  start_at?: string | null;
  workers_needed?: number;
  is_urgent?: boolean;
  work_mode: JobWorkMode;
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
}

export interface WorkerInviteJob {
  id: number;
  description: string;
  category: { id: number; name: string };
  metrics: Record<string, string>;
  start_at: string | null;
  workers_needed: number;
  is_urgent: boolean;
  work_mode: JobWorkMode;
  lat: string | null;
  lng: string | null;
  address: string | null;
  status: JobRequestStatus;
  media: JobMediaItem[];
  created_at: string;
}

export interface WorkerInvite {
  id: number;
  round: number;
  status: JobInviteStatus;
  created_at: string;
  expires_at: string;
  responded_at: string | null;
  room_id?: number | null;
  job: WorkerInviteJob;
}

export interface WorkerInboxResponse {
  pending: WorkerInvite[];
  history: WorkerInvite[];
  pending_count: number;
}

export interface ExploreJobItem {
  id: number;
  description: string;
  category: { id: number; name: string };
  metrics: Record<string, string>;
  start_at: string | null;
  workers_needed: number;
  is_urgent: boolean;
  work_mode: JobWorkMode;
  lat: string | null;
  lng: string | null;
  address: string | null;
  status: JobRequestStatus;
  media: JobMediaItem[];
  created_at: string;
  is_skill_match: boolean;
  my_invite_id: number | null;
  my_invite_status: JobInviteStatus | null;
}

export interface ExploreJobsResponse {
  worker_profile_completed: boolean;
  results: ExploreJobItem[];
}

export type WorkRoomStatus = 'active' | 'completed' | 'cancelled';
export type ChatMessageKind = 'text' | 'image' | 'file' | 'system';

export interface ChatParticipant {
  id: number;
  full_name: string;
  headline: string;
  city: string;
  avatar: string | null;
  is_verified: boolean;
  role_in_room: 'employer' | 'worker';
}

export interface ChatMessage {
  id: number;
  room_id: number;
  sender_id: number | null;
  sender_name: string | null;
  kind: ChatMessageKind;
  body: string;
  attachment_url: string | null;
  attachment_name: string;
  attachment_size: number | null;
  attachment_mime: string;
  created_at: string;
}

export interface WorkRoomSummary {
  id: number;
  request_id: number;
  workshop_id: number | null;
  workshop_title: string | null;
  status: WorkRoomStatus;
  my_role: 'employer' | 'worker';
  counterpart: ChatParticipant;
  job_summary: {
    id: number;
    category_name: string;
    description: string;
    work_mode: JobWorkMode;
    workers_needed: number;
    is_urgent: boolean;
    start_at: string | null;
  };
  last_message: ChatMessage | null;
  unread_count: number;
  other_last_read_message_id: number;
  last_message_at: string | null;
  created_at: string;
  deposit_requested_amount: number | null;
  agreed_amount: number | null;
}

export interface WorkRoomDetail extends WorkRoomSummary {
  job_detail: {
    id: number;
    category_name: string;
    description: string;
    metrics: Record<string, string>;
    work_mode: JobWorkMode;
    workers_needed: number;
    is_urgent: boolean;
    start_at: string | null;
    address: string | null;
    media: JobMediaItem[];
  };
}

export interface ChatMessagesPage {
  results: ChatMessage[];
  has_more: boolean;
  next_before: number | null;
}

export interface WorkshopDetail {
  id: number;
  request_id: number;
  title: string;
  category_name: string;
  description: string;
  workers_needed: number;
  created_at: string;
  rooms: WorkRoomSummary[];
}
