import { JobInviteStatus, JobRequestStatus, JobWorkMode } from '../api/types';

export const WORK_MODE_OPTIONS: {
  value: JobWorkMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'remote',
    label: 'دورکاری',
    description: 'کار به‌صورت غیرحضوری و آنلاین انجام می‌شود.',
  },
  {
    value: 'employer_goes',
    label: 'امکان حضور در موقعیت نیروی کار',
    description: 'امکان مراجعه کارفرما به محل یا کارگاه نیروی کار وجود دارد.',
  },
  {
    value: 'worker_comes',
    label: 'نیروی کار به موقعیت من بیاید',
    description: 'نیروی کار به محل مورد نظر کارفرما مراجعه می‌کند.',
  },
];

export function getWorkModeLabel(mode: JobWorkMode, workModes?: JobWorkMode[]): string {
  if (workModes && workModes.length > 0) {
    return workModes
      .map((m) => WORK_MODE_OPTIONS.find((item) => item.value === m)?.label ?? m)
      .join(' / ');
  }
  if (mode === 'both') {
    return 'حضور در موقعیت نیروی کار / نیروی کار به موقعیت من بیاید';
  }
  return WORK_MODE_OPTIONS.find((item) => item.value === mode)?.label ?? mode;
}

export const REQUEST_STATUS_META: Record<
  JobRequestStatus,
  { label: string; badgeClass: string }
> = {
  draft: { label: 'پیش‌نویس', badgeClass: 'pill pill-muted' },
  searching: { label: 'در حال جستجو', badgeClass: 'pill pill-warning' },
  matched: { label: 'انتخاب انجام شد', badgeClass: 'pill pill-success' },
  cancelled: { label: 'لغو شده', badgeClass: 'pill pill-danger' },
};

export const INVITE_STATUS_META: Record<
  JobInviteStatus,
  { label: string; badgeClass: string }
> = {
  pending: { label: 'در انتظار پاسخ', badgeClass: 'pill pill-warning' },
  accepted: { label: 'پذیرفته‌شده', badgeClass: 'pill' },
  rejected: { label: 'ردشده توسط شما', badgeClass: 'pill pill-muted' },
  expired: { label: 'منقضی‌شده', badgeClass: 'pill pill-danger' },
  selected: { label: 'انتخاب‌شده توسط کارفرما', badgeClass: 'pill pill-success' },
  not_selected: { label: 'انتخاب‌نشده', badgeClass: 'pill pill-muted' },
};

export function formatRemainingSeconds(expiresAtIso: string, nowMs: number): number {
  const diff = Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000);
  return diff > 0 ? diff : 0;
}

export function formatCountdownMmSs(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
