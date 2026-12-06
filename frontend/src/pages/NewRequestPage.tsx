import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Calendar,
  Clock,
  Image as ImageIcon,
  Minus,
  Paperclip,
  Plus,
  Send,
  User as UserIcon,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { profileApi } from '../api/profileApi';
import {
  JobCategory,
  JobMediaItem,
  JobWorkMode,
  PublicWorkerProfile,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { LocationPickerCard } from '../components/IranMapPicker';
import {
  dateToJalali,
  JalaliDate,
  jalaliToDate,
  PERSIAN_MONTH_NAMES,
  toPersianDigits,
} from '../components/jalali';
import { WORK_MODE_OPTIONS } from '../components/jobLabels';
import {
  JalaliDateWheelModal,
  TimeValue,
  TimeWheelModal,
} from '../components/WheelPicker';

const MAX_IMAGES = 5;
const MAX_VIDEOS = 1;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_WORKERS_FREE_LIMIT = 10;

interface PendingLocalMedia {
  localId: string;
  file: File;
  kind: 'image' | 'video';
  previewUrl: string;
}

export function NewRequestPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rawTargetParam = searchParams.get('target_worker');
  const parsedTargetId = rawTargetParam ? Number(rawTargetParam) : NaN;
  const targetWorkerId =
    Number.isInteger(parsedTargetId) && parsedTargetId > 0 ? parsedTargetId : null;
  const preloadedTarget =
    (location.state as { targetWorker?: PublicWorkerProfile } | null)?.targetWorker ?? null;

  const [targetWorker, setTargetWorker] = useState<PublicWorkerProfile | null>(
    preloadedTarget && preloadedTarget.id === targetWorkerId ? preloadedTarget : null
  );
  const [isLoadingTarget, setIsLoadingTarget] = useState(
    Boolean(targetWorkerId && (!preloadedTarget || preloadedTarget.id !== targetWorkerId))
  );

  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [isLoadingCats, setIsLoadingCats] = useState(true);

  const [draftId, setDraftId] = useState<number | null>(null);
  const [uploadedMedia, setUploadedMedia] = useState<JobMediaItem[]>([]);
  const [pendingMedia, setPendingMedia] = useState<PendingLocalMedia[]>([]);

  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [workModes, setWorkModes] = useState<JobWorkMode[]>([]);
  const [startDate, setStartDate] = useState<JalaliDate | null>(null);
  const [startTime, setStartTime] = useState<TimeValue | null>(null);
  const [startNow, setStartNow] = useState(false);
  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [isTimeModalOpen, setIsTimeModalOpen] = useState(false);
  const [workersNeeded, setWorkersNeeded] = useState(1);
  const [showWorkersLimitNotice, setShowWorkersLimitNotice] = useState(false);

  const [address, setAddress] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    jobsApi
      .getCategories()
      .then((list) => {
        if (!active) return;
        setCategories(list);
        if (list.length > 0) {
          setCategoryId(list[0].id);
        }
      })
      .catch((err) => {
        if (active) {
          setError(extractApiErrorMessage(err, 'بارگذاری دسته‌بندی‌ها با خطا مواجه شد.'));
        }
      })
      .finally(() => {
        if (active) setIsLoadingCats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!targetWorkerId) {
      setTargetWorker(null);
      setIsLoadingTarget(false);
      return;
    }
    if (user?.id && targetWorkerId === user.id) {
      setTargetWorker(null);
      setIsLoadingTarget(false);
      setError('نمی‌توانید برای خودتان سفارش کار مستقیم ثبت کنید.');
      return;
    }
    if (preloadedTarget && preloadedTarget.id === targetWorkerId) {
      setTargetWorker(preloadedTarget);
      setIsLoadingTarget(false);
      return;
    }

    let active = true;
    setIsLoadingTarget(true);
    profileApi
      .getPublicWorkerProfile(targetWorkerId)
      .then((prof) => {
        if (!active) return;
        setTargetWorker(prof);
      })
      .catch((err) => {
        if (!active) return;
        setTargetWorker(null);
        setError(extractApiErrorMessage(err, 'بارگذاری اطلاعات متخصص موردنظر ناموفق بود.'));
      })
      .finally(() => {
        if (active) setIsLoadingTarget(false);
      });
    return () => {
      active = false;
    };
  }, [targetWorkerId, user?.id, preloadedTarget]);

  const displayedCategories = useMemo(() => {
    if (!targetWorker) return categories;
    const workerSkillIds = new Set(targetWorker.worker_profile?.skill_ids || []);
    const matched = categories.filter((cat) => workerSkillIds.has(cat.id));
    return matched.length > 0 ? matched : categories;
  }, [categories, targetWorker]);

  useEffect(() => {
    if (displayedCategories.length === 0) return;
    if (!displayedCategories.some((cat) => cat.id === Number(categoryId))) {
      setCategoryId(displayedCategories[0].id);
    }
  }, [displayedCategories, categoryId]);

  const selectedCategory =
    displayedCategories.find((cat) => cat.id === Number(categoryId)) ??
    categories.find((cat) => cat.id === Number(categoryId)) ??
    null;
  const supportsRemote = Boolean(selectedCategory?.supports_remote);
  const showLocationBox = workModes.includes('worker_comes');

  const availableWorkModeOptions = useMemo(() => {
    const baseOptions = WORK_MODE_OPTIONS.filter(
      (opt) => opt.value !== 'remote' || supportsRemote
    );
    if (!targetWorker || !selectedCategory) return baseOptions;

    const setting = targetWorker.worker_profile?.skill_settings?.find(
      (s) => s.skill_id === selectedCategory.id
    );
    if (!setting || setting.work_modes.length === 0) return baseOptions;

    const allowed = new Set<JobWorkMode>();
    if (setting.work_modes.includes('remote') && supportsRemote) allowed.add('remote');
    if (setting.work_modes.includes('worker_location')) allowed.add('employer_goes');
    if (setting.work_modes.includes('employer_location')) allowed.add('worker_comes');

    const filtered = baseOptions.filter((opt) => allowed.has(opt.value));
    return filtered.length > 0 ? filtered : baseOptions;
  }, [supportsRemote, targetWorker, selectedCategory]);

  useEffect(() => {
    const allowedSet = new Set(availableWorkModeOptions.map((opt) => opt.value));
    setWorkModes((prev) => {
      const next = prev.filter((m) => allowedSet.has(m));
      if (!next.includes('worker_comes') && prev.includes('worker_comes')) {
        setLat('');
        setLng('');
        setAddress('');
      }
      return next.length === prev.length ? prev : next;
    });
  }, [availableWorkModeOptions]);

  function toggleWorkMode(mode: JobWorkMode) {
    setWorkModes((prev) => {
      const next = prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode];
      if (!next.includes('worker_comes')) {
        setLat('');
        setLng('');
        setAddress('');
      }
      return next;
    });
  }

  const totalImages =
    uploadedMedia.filter((m) => m.kind === 'image').length +
    pendingMedia.filter((m) => m.kind === 'image').length;
  const totalVideos =
    uploadedMedia.filter((m) => m.kind === 'video').length +
    pendingMedia.filter((m) => m.kind === 'video').length;

  function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    let imgCount = totalImages;
    let vidCount = totalVideos;
    const nextPending: PendingLocalMedia[] = [];

    for (const file of files) {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');

      if (!isImage && !isVideo) {
        setError('فقط فایل‌های تصویر (jpeg/png/webp) یا ویدیو (mp4/webm) مجاز هستند.');
        return;
      }

      if (isImage) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setError('فرمت تصویر فقط باید jpeg، png یا webp باشد.');
          return;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          setError(`حجم تصویر «${file.name}» بیشتر از ۵ مگابایت است.`);
          return;
        }
        if (imgCount >= MAX_IMAGES) {
          setError(`حداکثر ${MAX_IMAGES} تصویر می‌توانید پیوست کنید.`);
          return;
        }
        imgCount += 1;
        nextPending.push({
          localId: `${Date.now()}-${Math.random()}`,
          file,
          kind: 'image',
          previewUrl: URL.createObjectURL(file),
        });
      } else {
        if (!['video/mp4', 'video/webm'].includes(file.type)) {
          setError('فرمت ویدیو فقط باید mp4 یا webm باشد.');
          return;
        }
        if (file.size > MAX_VIDEO_BYTES) {
          setError(`حجم ویدیو «${file.name}» بیشتر از ۵۰ مگابایت است.`);
          return;
        }
        if (vidCount >= MAX_VIDEOS) {
          setError(`حداکثر ${MAX_VIDEOS} ویدیو می‌توانید پیوست کنید.`);
          return;
        }
        vidCount += 1;
        nextPending.push({
          localId: `${Date.now()}-${Math.random()}`,
          file,
          kind: 'video',
          previewUrl: URL.createObjectURL(file),
        });
      }
    }

    setPendingMedia((prev) => [...prev, ...nextPending]);
  }

  function removePendingMedia(localId: string) {
    setPendingMedia((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  }

  async function removeUploadedMedia(mediaId: number) {
    if (!draftId) return;
    setError(null);
    try {
      await jobsApi.deleteMedia(draftId, mediaId);
      setUploadedMedia((prev) => prev.filter((m) => m.id !== mediaId));
    } catch (err) {
      setError(extractApiErrorMessage(err, 'حذف فایل با خطا مواجه شد.'));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (!description.trim()) {
      setError('لطفاً شرح درخواست کار را در کادر پیام بنویسید.');
      return;
    }

    if (!categoryId) {
      setError('دسته‌بندی کار انتخاب نشده است.');
      return;
    }

    if (workModes.length === 0) {
      setError('حداقل یک گزینه برای نحوه انجام کار انتخاب کنید.');
      return;
    }

    let latVal: number | null = null;
    let lngVal: number | null = null;
    if (showLocationBox && (lat.trim() || lng.trim())) {
      const parsedLat = Number(lat.trim());
      const parsedLng = Number(lng.trim());
      if (
        !lat.trim() ||
        !lng.trim() ||
        Number.isNaN(parsedLat) ||
        Number.isNaN(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        setError('مختصات جغرافیایی واردشده معتبر نیست.');
        return;
      }
      latVal = parsedLat;
      lngVal = parsedLng;
    }

    setIsSubmitting(true);

    let computedStartAt: string | null = null;
    if (startNow) {
      computedStartAt = new Date().toISOString();
    } else if (startDate || startTime) {
      const targetDate = startDate ?? dateToJalali(new Date());
      const targetHour = startTime ? startTime.hour : 9;
      const targetMinute = startTime ? startTime.minute : 0;
      computedStartAt = jalaliToDate(targetDate, targetHour, targetMinute).toISOString();
    }

    const payload = {
      description: description.trim(),
      category: Number(categoryId),
      target_worker: targetWorker ? targetWorker.id : null,
      metrics: {},
      start_at: computedStartAt,
      workers_needed: targetWorker ? 1 : workersNeeded,
      is_urgent: false,
      work_modes: workModes,
      lat: showLocationBox ? latVal : null,
      lng: showLocationBox ? lngVal : null,
      address: showLocationBox ? address.trim() || null : null,
    };

    try {
      let currentDraftId = draftId;
      if (currentDraftId === null) {
        const created = await jobsApi.createRequest(payload);
        currentDraftId = created.id;
        setDraftId(created.id);
      } else {
        await jobsApi.updateRequest(currentDraftId, payload);
      }

      for (const item of [...pendingMedia]) {
        const savedMedia = await jobsApi.uploadMedia(currentDraftId, item.file, item.kind);
        setUploadedMedia((prev) => [...prev, savedMedia]);
        setPendingMedia((prev) => prev.filter((p) => p.localId !== item.localId));
        URL.revokeObjectURL(item.previewUrl);
      }

      await jobsApi.startSearch(currentDraftId);
      navigate(`/requests/${currentDraftId}`, { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت درخواست کار با خطا مواجه شد.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  const totalAttachments = totalImages + totalVideos;
  const targetWorkerDisplayName = targetWorker?.full_name || 'این متخصص';

  return (
    <AppShell
      title={targetWorker ? 'سفارش کار مستقیم' : 'ثبت درخواست کار'}
      subtitle={
        targetWorker
          ? `ارسال مستقیم درخواست کار برای ${targetWorkerDisplayName}`
          : 'درخواست خود را بنویسید، فایل ضمیمه کنید و سریع ارسال نمایید'
      }
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoadingCats || isLoadingTarget ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال آماده‌سازی فرم...</p>
        </div>
      ) : (
        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {targetWorker && (
            <div className="direct-order-banner-card">
              <div className="direct-order-worker-row">
                <div className="direct-order-avatar">
                  {targetWorker.avatar ? (
                    <img src={targetWorker.avatar} alt={targetWorkerDisplayName} />
                  ) : (
                    <UserIcon size={20} />
                  )}
                </div>
                <div className="direct-order-meta">
                  <div className="direct-order-title-row">
                    <strong>{targetWorkerDisplayName}</strong>
                    {targetWorker.is_phone_verified && (
                      <BadgeCheck size={15} className="direct-order-verified" />
                    )}
                    <span className="pill">سفارش مستقیم</span>
                  </div>
                  <p className="direct-order-sub">
                    این درخواست مستقیماً و به‌صورت اختصاصی فقط برای {targetWorkerDisplayName} ارسال می‌شود.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => navigate('/requests/new', { replace: true })}
              >
                تغییر به درخواست عمومی
              </button>
            </div>
          )}
          {/* ۱: باکس متن شبیه تلگرام با دکمه پیوست داخلی */}
          <div className="tg-composer">
            <textarea
              id="req-description"
              rows={4}
              className="tg-composer-textarea"
              placeholder="شرح درخواست کار را بنویسید... (مثلاً طراحی وب‌سایت فروشگاهی، رفع خطای API یا نصب تجهیزات)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            {(uploadedMedia.length > 0 || pendingMedia.length > 0) && (
              <div className="tg-attachments-strip">
                {uploadedMedia.map((item) => (
                  <div key={`up-${item.id}`} className="tg-attach-chip">
                    {item.kind === 'image' ? (
                      <img src={item.url} alt="پیوست" className="tg-attach-thumb" />
                    ) : (
                      <video src={item.url} className="tg-attach-thumb" />
                    )}
                    <button
                      type="button"
                      className="tg-attach-remove"
                      onClick={() => void removeUploadedMedia(item.id)}
                      title="حذف پیوست"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}

                {pendingMedia.map((item) => (
                  <div key={item.localId} className="tg-attach-chip">
                    {item.kind === 'image' ? (
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="tg-attach-thumb"
                      />
                    ) : (
                      <div className="tg-attach-video-badge">
                        <Video size={18} />
                        <span>ویدیو</span>
                      </div>
                    )}
                    <button
                      type="button"
                      className="tg-attach-remove"
                      onClick={() => removePendingMedia(item.localId)}
                      title="حذف پیوست"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="tg-composer-toolbar">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                onChange={handleFilesSelected}
              />

              <button
                type="button"
                className="tg-attach-btn"
                onClick={() => fileInputRef.current?.click()}
                title="پیوست عکس یا ویدیو"
              >
                <Paperclip size={18} />
                <span>پیوست عکس / ویدیو</span>
                {totalAttachments > 0 && (
                  <span className="tg-attach-count">{totalAttachments}</span>
                )}
              </button>

              <span className="field-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <ImageIcon size={13} />
                <span>تا ۵ عکس و ۱ ویدیو</span>
              </span>
            </div>
          </div>

          {/* ۲: گزینه‌های سبک کار */}
          <div className="panel-card">
            <h2 className="section-title">گزینه‌های کار</h2>

            <div className="form-stack">
              {displayedCategories.length > 1 ? (
                <div className="field">
                  <label className="field-label" htmlFor="req-category">
                    {targetWorker ? `دسته‌بندی (تخصص‌های ${targetWorkerDisplayName})` : 'دسته‌بندی'}
                  </label>
                  <select
                    id="req-category"
                    className="input"
                    value={categoryId}
                    onChange={(e) => setCategoryId(Number(e.target.value))}
                  >
                    {displayedCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                displayedCategories[0] && (
                  <div className="summary-row" style={{ padding: '0.55rem 0.85rem' }}>
                    <span className="summary-label">دسته‌بندی</span>
                    <span className="pill">{displayedCategories[0].name}</span>
                  </div>
                )
              )}

              <div className="field">
                <span className="field-label">نحوه انجام کار (انتخاب چندگانه)</span>
                <div className="checkbox-row">
                  {availableWorkModeOptions.map((opt) => {
                    const checked = workModes.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className={`chip-option ${checked ? 'is-checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleWorkMode(opt.value)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="field">
                <span className="field-label">زمان شروع کار (اختیاری)</span>
                <div className="start-time-row">
                  {!startNow && (
                    <div className="datetime-compact-group">
                      <div className="datetime-compact-cell">
                        <button
                          type="button"
                          className="datetime-compact-trigger"
                          onClick={() => setIsDateModalOpen(true)}
                        >
                          <span className="datetime-compact-icon">
                            <Calendar size={15} />
                          </span>
                          <span
                            className={`datetime-compact-trigger-text ${!startDate ? 'datetime-compact-trigger-placeholder' : ''}`}
                          >
                            {startDate
                              ? `${toPersianDigits(startDate.day)} ${PERSIAN_MONTH_NAMES[startDate.month - 1]} ${toPersianDigits(startDate.year)}`
                              : 'تاریخ شروع'}
                          </span>
                        </button>
                        {startDate && (
                          <button
                            type="button"
                            className="datetime-compact-clear"
                            onClick={() => setStartDate(null)}
                            aria-label="پاک کردن تاریخ"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>

                      <div className="datetime-compact-cell">
                        <button
                          type="button"
                          className="datetime-compact-trigger"
                          onClick={() => setIsTimeModalOpen(true)}
                        >
                          <span className="datetime-compact-icon">
                            <Clock size={15} />
                          </span>
                          <span
                            className={`datetime-compact-trigger-text ${!startTime ? 'datetime-compact-trigger-placeholder' : ''}`}
                          >
                            {startTime
                              ? `${toPersianDigits(startTime.hour, 2)}:${toPersianDigits(startTime.minute, 2)}`
                              : 'ساعت شروع'}
                          </span>
                        </button>
                        {startTime && (
                          <button
                            type="button"
                            className="datetime-compact-clear"
                            onClick={() => setStartTime(null)}
                            aria-label="پاک کردن ساعت"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    className={`chip-option start-now-btn ${startNow ? 'is-checked' : ''}`}
                    onClick={() => {
                      setStartNow((prev) => {
                        const next = !prev;
                        if (next) {
                          setStartDate(null);
                          setStartTime(null);
                        }
                        return next;
                      });
                    }}
                  >
                    <Zap size={14} />
                    <span>همین حالا</span>
                  </button>
                </div>
                {startNow && (
                  <span className="field-hint">
                    زمان شروع روی همین حالا تنظیم شد (برای انتخاب تاریخ و ساعت دوباره کلیک کنید).
                  </span>
                )}
              </div>

              {!targetWorker ? (
                <div className="field">
                  <span className="field-label">تعداد نیرو</span>
                  <div className="inline-controls-row">
                    <div className="stepper-counter">
                      <button
                        type="button"
                        className="counter-btn"
                        disabled={workersNeeded <= 1}
                        onClick={() => {
                          setShowWorkersLimitNotice(false);
                          setWorkersNeeded((prev) => Math.max(1, prev - 1));
                        }}
                        aria-label="کاهش تعداد"
                      >
                        <Minus size={15} />
                      </button>
                      <span className="counter-val">{toPersianDigits(workersNeeded)} نفر</span>
                      <button
                        type="button"
                        className={`counter-btn ${workersNeeded >= MAX_WORKERS_FREE_LIMIT ? 'is-at-limit' : ''}`}
                        onClick={() => {
                          if (workersNeeded >= MAX_WORKERS_FREE_LIMIT) {
                            setShowWorkersLimitNotice(true);
                            return;
                          }
                          setShowWorkersLimitNotice(false);
                          setWorkersNeeded((prev) => Math.min(MAX_WORKERS_FREE_LIMIT, prev + 1));
                        }}
                        aria-label="افزایش تعداد"
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                  </div>
                  {showWorkersLimitNotice || workersNeeded >= MAX_WORKERS_FREE_LIMIT ? (
                    <div className="workers-upgrade-notice" role="status">
                      حداکثر تعداد نیروی مجاز {toPersianDigits(MAX_WORKERS_FREE_LIMIT)} نفر است؛ برای انتخاب تعداد بیشتر باید حساب کاربری خود را ارتقا دهید.
                    </div>
                  ) : (
                    <span className="field-hint">
                      حداکثر {toPersianDigits(MAX_WORKERS_FREE_LIMIT)} نفر (برای تعداد بیشتر باید حساب کاربری خود را ارتقا دهید)
                    </span>
                  )}
                </div>
              ) : (
                <div className="summary-row" style={{ padding: '0.55rem 0.85rem' }}>
                  <span className="summary-label">گیرنده سفارش</span>
                  <span className="pill">{targetWorkerDisplayName} (سفارش اختصاصی)</span>
                </div>
              )}
            </div>
          </div>

          {/* ۳: انتخاب لوکیشن محل کار روی نقشه ایران (فقط در صورت انتخاب «نیروی کار به موقعیت من بیاید») */}
          {showLocationBox && (
            <LocationPickerCard
              title="لوکیشن محل کار"
              lat={lat}
              lng={lng}
              address={address}
              addressPlaceholder="آدرس دقیق یا پلاک/واحد (اختیاری)"
              onLocationChange={(next) => {
                setLat(next.lat);
                setLng(next.lng);
                if (next.address !== undefined) {
                  setAddress(next.address);
                }
              }}
            />
          )}

          {/* ۴: دکمه نهایی درخواست کار */}
          <button
            type="submit"
            className="btn-primary btn-cta-lg btn-full"
            disabled={isSubmitting}
          >
            <Send size={18} />
            <span>
              {isSubmitting
                ? 'در حال ثبت و ارسال درخواست...'
                : targetWorker
                  ? `ارسال مستقیم سفارش برای ${targetWorkerDisplayName}`
                  : 'درخواست کار'}
            </span>
          </button>
        </form>
      )}

      <JalaliDateWheelModal
        isOpen={isDateModalOpen}
        value={startDate}
        onClose={() => setIsDateModalOpen(false)}
        onConfirm={setStartDate}
      />

      <TimeWheelModal
        isOpen={isTimeModalOpen}
        value={startTime}
        onClose={() => setIsTimeModalOpen(false)}
        onConfirm={setStartTime}
      />
    </AppShell>
  );
}
