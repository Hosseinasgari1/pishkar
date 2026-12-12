export type UserRole = 'employer' | 'worker';
export type PersonType = 'natural' | 'legal';
export type WorkMode = 'onsite' | 'remote';
export type SkillWorkMode = 'employer_location' | 'worker_location' | 'remote';

export interface User {
  id: number;
  username: string;
  phone: string;
  is_phone_verified: boolean;
  is_staff?: boolean;
  is_superuser?: boolean;
  role: UserRole | null;
  person_type?: PersonType;
  national_code?: string | null;
  legal_national_id?: string | null;
  profile_completed: boolean;
  worker_profile_completed: boolean;
  first_name?: string;
  last_name?: string;
  email?: string;
}

export interface RegisterPayload {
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
  phone?: string;
  next_step?: 'complete_registration';
  registration_token?: string;
  access?: string;
  user?: User;
}

export interface CompleteRegistrationPayload {
  registration_token: string;
  person_type: PersonType;
  national_id: string;
  password: string;
}

export interface CompleteRegistrationResponse {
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
  supports_remote?: boolean;
  supports_worker_location?: boolean;
}

export interface SkillCategoryTree {
  id: number;
  name: string;
  parent: number | null;
  supports_remote?: boolean;
  supports_worker_location?: boolean;
  children: SkillCategoryChild[];
}

export interface GeoLocation {
  lat: number;
  lng: number;
}

export interface WorkerSkillSettingItem {
  id: number;
  skill_id: number;
  skill_name: string;
  parent_name: string | null;
  supports_remote: boolean;
  supports_worker_location: boolean;
  work_modes: SkillWorkMode[];
  location: GeoLocation | null;
}

export interface WorkerProfileData {
  skill_ids: number[];
  skills: SkillCategoryChild[];
  skill_settings?: WorkerSkillSettingItem[];
  work_modes: WorkMode[];
  location?: GeoLocation | null;
  has_location?: boolean;
  is_completed?: boolean;
}

export interface EmployerProfileData {
  company_name: string;
}

export type PortfolioItemKind = 'portfolio' | 'product';
export type WorkCaseLocationMode = 'remote' | 'map' | '';
export type EmployerConfirmationStatus = 'none' | 'pending' | 'verified' | 'rejected';

export interface PortfolioItem {
  id: number;
  kind: PortfolioItemKind;
  title: string;
  description?: string;
  image: string | null;
  video?: string | null;
  price: number | null;
  skill_id?: number | null;
  skill_name?: string | null;
  progress_percent?: number;
  work_location_mode?: WorkCaseLocationMode;
  lat?: string | null;
  lng?: string | null;
  employer_id?: number | null;
  employer_name?: string | null;
  employer_username?: string | null;
  employer_confirmation_status?: EmployerConfirmationStatus;
  employer_confirmation_status_label?: string;
  employer_responded_at?: string | null;
  is_pishkar_project?: boolean;
  views_count: number;
  created_at: string;
}

export interface PortfolioItemCreateInput {
  kind: PortfolioItemKind;
  title?: string;
  description?: string;
  image?: File | null;
  video?: File | null;
  price?: number | null;
  skill_id?: number | null;
  progress_percent?: number;
  work_location_mode?: WorkCaseLocationMode;
  lat?: number | null;
  lng?: number | null;
  employer_username?: string;
  is_pishkar_project?: boolean;
}

export interface IncomingWorkCaseConfirmation {
  id: number;
  worker_id: number;
  worker_name: string;
  worker_username: string;
  worker_avatar: string | null;
  skill_name: string | null;
  title: string;
  description: string;
  image: string | null;
  video: string | null;
  progress_percent: number;
  is_pishkar_project: boolean;
  employer_confirmation_status: EmployerConfirmationStatus;
  created_at: string;
  employer_responded_at: string | null;
}

export interface IncomingWorkCaseConfirmationListResponse {
  pending_count: number;
  results: IncomingWorkCaseConfirmation[];
}

export type WorkerCredentialKind = 'experience' | 'certificate';
export type CredentialMethodType =
  | 'university_degree'
  | 'business_license'
  | 'technical_cert'
  | 'peer_endorsement';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export interface WorkerCredential {
  id: number;
  skill_id?: number | null;
  skill_name?: string | null;
  kind: WorkerCredentialKind;
  credential_type?: CredentialMethodType | '';
  credential_type_label?: string;
  tracking_code?: string;
  endorser_username?: string | null;
  endorser_name?: string | null;
  verification_status?: VerificationStatus;
  verification_status_label?: string;
  responded_at?: string | null;
  title: string;
  organization: string;
  period: string;
  description: string;
  document_image: string | null;
  created_at: string;
}

export interface WorkerCredentialCreateInput {
  skill_id?: number | null;
  kind?: WorkerCredentialKind;
  credential_type?: CredentialMethodType;
  tracking_code?: string;
  endorser_username?: string;
  title?: string;
  organization?: string;
  period?: string;
  description?: string;
  document_image?: File | null;
}

export interface IncomingEndorsementRequest {
  id: number;
  requester_id: number;
  requester_name: string;
  requester_username: string;
  requester_avatar: string | null;
  skill_id: number;
  skill_name: string;
  verification_status: VerificationStatus;
  verification_status_label: string;
  created_at: string;
  responded_at: string | null;
}

export interface IncomingEndorsementListResponse {
  pending_count: number;
  results: IncomingEndorsementRequest[];
}

export type ColleagueStatus = 'none' | 'pending_outgoing' | 'pending_incoming' | 'accepted';

export interface IncomingColleagueRequest {
  id: number;
  requester_id: number;
  requester_name: string;
  requester_username: string;
  requester_avatar: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  status_label: string;
  created_at: string;
  responded_at: string | null;
}

export interface IncomingColleagueListResponse {
  pending_count: number;
  results: IncomingColleagueRequest[];
}

export type ColleagueOfferType = 'team_collaboration' | 'job_referral';
export type ColleagueOfferStatus = 'pending' | 'accepted' | 'rejected';

export interface ColleagueCollaborationOffer {
  id: number;
  offer_type: ColleagueOfferType;
  offer_type_label: string;
  title: string;
  message: string;
  status: ColleagueOfferStatus;
  status_label: string;
  job_request_id: number | null;
  sender_id: number;
  sender_name: string;
  sender_avatar: string | null;
  recipient_id: number;
  recipient_name: string;
  recipient_avatar: string | null;
  direction: 'incoming' | 'outgoing';
  created_at: string;
  responded_at: string | null;
}

export interface ColleagueOfferListResponse {
  pending_count: number;
  results: ColleagueCollaborationOffer[];
}

export interface ProfileNetworkResponse {
  followers: PublicCreatorSummary[];
  following: PublicCreatorSummary[];
  colleagues: PublicCreatorSummary[];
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
  person_type?: PersonType;
  full_name: string;
  national_code: string | null;
  legal_national_id?: string | null;
  city: string;
  headline: string;
  avatar: string | null;
  cover_image: string | null;
  bio: string;
  is_completed: boolean;
  worker_completed: boolean;
  followers_count?: number;
  following_count?: number;
  colleagues_count?: number;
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
  followers_count: number;
  following_count: number;
  is_following: boolean;
  colleagues_count: number;
  colleague_status: ColleagueStatus;
  colleague_request_id: number | null;
  worker_profile: WorkerProfileData;
  portfolio_items: PortfolioItem[];
  credentials: WorkerCredential[];
  stats: ProfileStats;
}

export interface PublicCreatorSummary {
  id: number;
  full_name: string;
  headline: string;
  city: string;
  avatar: string | null;
  is_verified: boolean;
  is_following: boolean;
  colleague_status?: ColleagueStatus;
  skills: { id: number; name: string }[];
}

export interface FeedShowcaseItem extends PortfolioItem {
  author: PublicCreatorSummary;
}

export interface HomeFeedResponse {
  stories: PublicCreatorSummary[];
  suggested_creators: PublicCreatorSummary[];
  posts: FeedShowcaseItem[];
  discover_posts: FeedShowcaseItem[];
  related_products: FeedShowcaseItem[];
  related_jobs: ExploreJobItem[];
  following_count: number;
}

export type ExploreTab = 'all' | 'portfolio' | 'products' | 'jobs' | 'creators';

export interface UnifiedExploreResponse {
  query: string;
  tab: ExploreTab;
  portfolio_items: FeedShowcaseItem[];
  products: FeedShowcaseItem[];
  jobs: ExploreJobItem[];
  creators: PublicCreatorSummary[];
}

export interface ProfileUpdateInput {
  full_name?: string;
  national_code?: string;
  legal_national_id?: string;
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
  supports_remote?: boolean;
  supports_worker_location?: boolean;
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

export interface TargetWorkerSummary {
  id: number;
  full_name: string;
  avatar: string | null;
}

export interface EmployerJobRequest {
  id: number;
  description: string;
  category: { id: number; name: string };
  target_worker?: TargetWorkerSummary | null;
  metrics: Record<string, string>;
  start_at: string | null;
  workers_needed: number;
  is_urgent: boolean;
  work_mode: JobWorkMode;
  work_modes?: JobWorkMode[];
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
  target_worker?: number | null;
  metrics?: Record<string, string>;
  start_at?: string | null;
  workers_needed?: number;
  is_urgent?: boolean;
  work_mode?: JobWorkMode;
  work_modes?: JobWorkMode[];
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
  work_modes?: JobWorkMode[];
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

export type SocialChannelType = 'direct' | 'group' | 'company';

export interface SocialMessageItem {
  id: number;
  channel_id: number;
  sender_id: number | null;
  sender_name: string | null;
  sender_avatar: string | null;
  kind: 'text' | 'system';
  body: string;
  created_at: string;
}

export interface SocialChannelMemberItem {
  membership_id: number;
  id: number;
  full_name: string;
  headline: string;
  city: string;
  avatar: string | null;
  is_verified: boolean;
  role: 'owner' | 'member';
  status: 'active' | 'invited' | 'declined';
}

export interface SocialChannelSummary {
  id: number;
  channel_type: SocialChannelType;
  channel_type_label: string;
  title: string;
  description: string;
  creator_id: number;
  skill_category: { id: number; name: string; parent_name: string | null } | null;
  counterpart: ChatParticipant | null;
  members_count: number;
  pending_invites_count: number;
  my_role: 'owner' | 'member';
  unread_count: number;
  last_message: SocialMessageItem | null;
  last_message_at: string | null;
  created_at: string;
}

export interface SocialChannelDetail extends SocialChannelSummary {
  members: SocialChannelMemberItem[];
  pending_members: SocialChannelMemberItem[];
}

export interface VirtualCompanyInvitation {
  id: number;
  channel_id: number;
  channel_type: SocialChannelType;
  title: string;
  description: string;
  skill_category: { id: number; name: string; parent_name: string | null } | null;
  inviter_id: number;
  inviter_name: string;
  inviter_avatar: string | null;
  status: 'active' | 'invited' | 'declined';
  status_label: string;
  created_at: string;
  responded_at: string | null;
}

export interface VirtualCompanyInvitationListResponse {
  pending_count: number;
  results: VirtualCompanyInvitation[];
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
  meta?: Record<string, unknown>;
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

export type TransactionType =
  | 'topup'
  | 'deposit_hold'
  | 'deposit_release'
  | 'payment_hold'
  | 'payment_release'
  | 'refund'
  | 'fee'
  | 'withdraw';

export interface WalletTransaction {
  id: number;
  amount: number;
  type: TransactionType;
  type_label: string;
  status: 'pending' | 'succeeded' | 'failed';
  balance_after: number;
  related_room_id: number | null;
  related_request_id: number | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface WalletOverviewResponse {
  balance: number;
  currency: string;
  platform_fee_percent: number;
  min_withdraw_amount: number;
  fake_gateway_enabled: boolean;
  transactions: WalletTransaction[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    has_next: boolean;
    has_prev: boolean;
  };
}

export type PaymentRequestKind = 'deposit' | 'final';
export type PaymentRequestStatus =
  | 'requested'
  | 'funded'
  | 'released'
  | 'cancelled'
  | 'refunded'
  | 'disputed';

export interface RoomPaymentRequest {
  id: number;
  room_id: number;
  kind: PaymentRequestKind;
  kind_label: string;
  amount: number;
  funded_amount: number;
  requested_by_id: number;
  status: PaymentRequestStatus;
  status_label: string;
  accepted_by_employer: boolean;
  funded_at: string | null;
  released_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface RoomDispute {
  id: number;
  room_id: number;
  opened_by_id: number;
  reason: string;
  description: string;
  status: 'open' | 'release_to_worker' | 'refund_to_employer' | 'split';
  status_label: string;
  resolution_worker_amount: number | null;
  resolution_note: string;
  resolved_at: string | null;
  created_at: string;
}

export interface RoomWalletStatusResponse {
  room_id: number;
  room_status: WorkRoomStatus;
  my_role: 'employer' | 'worker';
  currency: string;
  escrow_balance: number;
  my_wallet_balance: number;
  platform_fee_percent: number;
  deposit_requested_amount: number | null;
  agreed_amount: number | null;
  worker_arrived_at: string | null;
  arrival_confirmed_at: string | null;
  worker_marked_done_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  has_open_dispute: boolean;
  payment_requests: RoomPaymentRequest[];
  disputes: RoomDispute[];
  transactions: WalletTransaction[];
}

export interface WithdrawRequestItem {
  id: number;
  amount: number;
  iban_masked: string;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  status_label: string;
  admin_note: string;
  processed_at: string | null;
  created_at: string;
}

export interface GatewaySessionInfo {
  authority: string;
  amount: number;
  gateway_name: string;
  status: string;
  ref_id: string;
  redirect_room_id: number | null;
  created_at: string;
}
