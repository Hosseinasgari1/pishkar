import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Send,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  ColleagueOfferType,
  ProfileNetworkResponse,
  PublicCreatorSummary,
} from '../api/types';

export type NetworkModalTab = 'colleagues' | 'followers' | 'following';

interface ProfileNetworkModalProps {
  open: boolean;
  onClose: () => void;
  isSelf: boolean;
  workerId?: number;
  initialTab: NetworkModalTab;
  onCountsChanged?: () => void;
}

export function ProfileNetworkModal({
  open,
  onClose,
  isSelf,
  workerId,
  initialTab,
  onCountsChanged,
}: ProfileNetworkModalProps) {
  const [tab, setTab] = useState<NetworkModalTab>(initialTab);
  const [network, setNetwork] = useState<ProfileNetworkResponse>({
    followers: [],
    following: [],
    colleagues: [],
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Quick offer composer when clicking "پیشنهاد همکاری / کار" on an accepted colleague
  const [offerTarget, setOfferTarget] = useState<PublicCreatorSummary | null>(null);
  const [offerType, setOfferType] = useState<ColleagueOfferType>('team_collaboration');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [offerSending, setOfferSending] = useState(false);
  const [offerSuccess, setOfferSuccess] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!open) {
      setOfferTarget(null);
      setOfferSuccess(null);
      setError(null);
      return;
    }
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = isSelf
          ? await profileApi.getMyNetwork()
          : workerId
            ? await profileApi.getWorkerNetwork(workerId)
            : { followers: [], following: [], colleagues: [] };
        if (!active) return;
        setNetwork(data);
      } catch (err) {
        if (!active) return;
        setError(extractApiErrorMessage(err, 'بارگذاری لیست ارتباطات ناموفق بود.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [open, isSelf, workerId]);

  if (!open) return null;

  const list: PublicCreatorSummary[] =
    tab === 'colleagues'
      ? network.colleagues
      : tab === 'followers'
        ? network.followers
        : network.following;

  const patchUser = (
    uid: number,
    updater: (u: PublicCreatorSummary) => PublicCreatorSummary
  ) => {
    setNetwork((prev) => ({
      followers: prev.followers.map((u) => (u.id === uid ? updater(u) : u)),
      following: prev.following.map((u) => (u.id === uid ? updater(u) : u)),
      colleagues: prev.colleagues.map((u) => (u.id === uid ? updater(u) : u)),
    }));
  };

  const handleToggleFollow = async (member: PublicCreatorSummary) => {
    if (busyId === member.id) return;
    setBusyId(member.id);
    setError(null);
    try {
      const res = await profileApi.toggleFollowWorker(member.id, !member.is_following);
      patchUser(member.id, (u) => ({ ...u, is_following: res.is_following }));
      onCountsChanged?.();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت دنبال‌کردن ناموفق بود.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleColleagueAction = async (member: PublicCreatorSummary) => {
    if (busyId === member.id) return;
    setBusyId(member.id);
    setError(null);
    const currentStatus = member.colleague_status || 'none';
    try {
      const res =
        currentStatus === 'none' || currentStatus === 'pending_incoming'
          ? await profileApi.sendColleagueRequest(member.id)
          : await profileApi.removeColleague(member.id);
      if (isSelf && res.colleague_status === 'none' && tab === 'colleagues') {
        setNetwork((prev) => ({
          ...prev,
          colleagues: prev.colleagues.filter((u) => u.id !== member.id),
        }));
      } else {
        patchUser(member.id, (u) => ({ ...u, colleague_status: res.colleague_status }));
      }
      onCountsChanged?.();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت همکاری ناموفق بود.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSendOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTarget || offerSending) return;
    const cleanTitle = offerTitle.trim();
    if (!cleanTitle) {
      setError('عنوان پیشنهاد کاری یا همکاری را وارد کنید.');
      return;
    }
    setOfferSending(true);
    setError(null);
    try {
      await profileApi.sendColleagueOffer({
        recipient_id: offerTarget.id,
        offer_type: offerType,
        title: cleanTitle,
        message: offerMessage.trim(),
      });
      setOfferSuccess(`پیشنهاد برای «${offerTarget.full_name}» ارسال شد و در پیام‌های ایشان نمایش داده می‌شود.`);
      setOfferTarget(null);
      setOfferTitle('');
      setOfferMessage('');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ارسال پیشنهاد همکاری ناموفق بود.'));
    } finally {
      setOfferSending(false);
    }
  };

  return (
    <div className="lightbox-backdrop" onClick={onClose} role="presentation">
      <div
        className="network-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="شبکه ارتباطی پروفایل"
      >
        <div className="network-modal-head">
          <div>
            <h3>شبکه ارتباطی و همکاران</h3>
            <p>
              دنبال‌کنندگان محتوای عمومی را می‌بینند؛ همکاران پیشنهادات کاری و همکاری تخصصی مبادله می‌کنند.
            </p>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="بستن"
          >
            <X size={18} />
          </button>
        </div>

        <div className="network-modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'colleagues'}
            className={`network-tab-btn ${tab === 'colleagues' ? 'is-active' : ''}`}
            onClick={() => setTab('colleagues')}
          >
            <Users size={14} />
            <span>همکاران ({network.colleagues.length.toLocaleString('fa-IR')})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'followers'}
            className={`network-tab-btn ${tab === 'followers' ? 'is-active' : ''}`}
            onClick={() => setTab('followers')}
          >
            <UserCheck size={14} />
            <span>دنبال‌کنندگان ({network.followers.length.toLocaleString('fa-IR')})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'following'}
            className={`network-tab-btn ${tab === 'following' ? 'is-active' : ''}`}
            onClick={() => setTab('following')}
          >
            <UserPlus size={14} />
            <span>دنبال‌شده‌ها ({network.following.length.toLocaleString('fa-IR')})</span>
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {offerSuccess && <div className="alert alert-success">{offerSuccess}</div>}

        {offerTarget && (
          <form className="network-offer-form" onSubmit={handleSendOffer}>
            <div className="network-offer-form-head">
              <strong>ارسال پیشنهاد تخصصی به {offerTarget.full_name}</strong>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setOfferTarget(null)}
              >
                انصراف
              </button>
            </div>
            <div className="network-offer-type-row">
              <button
                type="button"
                className={`network-type-pill ${
                  offerType === 'team_collaboration' ? 'is-active' : ''
                }`}
                onClick={() => setOfferType('team_collaboration')}
              >
                پیشنهاد همکاری در یک کار
              </button>
              <button
                type="button"
                className={`network-type-pill ${
                  offerType === 'job_referral' ? 'is-active' : ''
                }`}
                onClick={() => setOfferType('job_referral')}
              >
                پیشنهاد کاری مرتبط
              </button>
            </div>
            <input
              type="text"
              className="form-input"
              placeholder="عنوان کار یا پروژه (مثلاً همکاری در طراحی لوگو)"
              value={offerTitle}
              onChange={(e) => setOfferTitle(e.target.value)}
            />
            <textarea
              className="form-input"
              rows={2}
              placeholder="توضیحات، شرایط همکاری یا جزئیات کار (اختیاری)"
              value={offerMessage}
              onChange={(e) => setOfferMessage(e.target.value)}
            />
            <button type="submit" className="btn-primary btn-sm" disabled={offerSending}>
              <Send size={14} />
              <span>{offerSending ? 'در حال ارسال...' : 'ارسال به همکار'}</span>
            </button>
          </form>
        )}

        <div className="network-modal-body">
          {loading ? (
            <div className="profile-empty-box">در حال بارگذاری...</div>
          ) : list.length === 0 ? (
            <div className="profile-empty-box">
              {tab === 'colleagues'
                ? 'هنوز همکاری ثبت نشده است. از پروفایل متخصصین یا بخش متخصصین اکسپلور درخواست همکاری بفرستید.'
                : tab === 'followers'
                  ? 'هنوز دنبال‌کننده‌ای ثبت نشده است.'
                  : 'هنوز کاربری را دنبال نکرده‌اید.'}
            </div>
          ) : (
            <div className="network-member-list">
              {list.map((member) => {
                const cStatus = member.colleague_status || 'none';
                return (
                  <div key={member.id} className="network-member-row">
                    <Link
                      to={`/workers/${member.id}`}
                      onClick={onClose}
                      className="network-member-info"
                    >
                      <div className="room-avatar-box">
                        {member.avatar ? (
                          <img src={member.avatar} alt={member.full_name} />
                        ) : (
                          <UserIcon size={18} />
                        )}
                      </div>
                      <div>
                        <div className="network-member-name">
                          <strong>{member.full_name}</strong>
                          {member.is_verified && (
                            <BadgeCheck size={14} className="verified-icon-inline" />
                          )}
                        </div>
                        <span className="network-member-sub">{member.headline}</span>
                      </div>
                    </Link>

                    <div className="network-member-actions">
                      {isSelf && cStatus === 'accepted' && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => {
                            setOfferTarget(member);
                            setOfferSuccess(null);
                            setError(null);
                          }}
                        >
                          <Briefcase size={13} />
                          <span>پیشنهاد کار</span>
                        </button>
                      )}
                      {isSelf && (
                        <>
                          <button
                            type="button"
                            className={`feed-follow-btn ${
                              member.is_following ? 'is-following' : ''
                            }`}
                            onClick={() => void handleToggleFollow(member)}
                            disabled={busyId === member.id}
                          >
                            <span>{member.is_following ? 'دنبال شده' : 'دنبال کردن'}</span>
                          </button>
                          <button
                            type="button"
                            className={`profile-colleague-mini-btn ${
                              cStatus === 'accepted' ? 'is-accepted' : ''
                            }`}
                            onClick={() => void handleColleagueAction(member)}
                            disabled={busyId === member.id}
                          >
                            <span>
                              {cStatus === 'accepted'
                                ? 'حذف همکاری'
                                : cStatus === 'pending_outgoing'
                                  ? 'لغو درخواست'
                                  : cStatus === 'pending_incoming'
                                    ? 'پذیرش همکاری'
                                    : 'همکاری'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface SendColleagueOfferModalProps {
  open: boolean;
  onClose: () => void;
  presetRecipient?: { id: number; full_name: string } | null;
  jobRequestId?: number | null;
  defaultTitle?: string;
}

export function SendColleagueOfferModal({
  open,
  onClose,
  presetRecipient = null,
  jobRequestId = null,
  defaultTitle = '',
}: SendColleagueOfferModalProps) {
  const [colleagues, setColleagues] = useState<PublicCreatorSummary[]>([]);
  const [loadingColleagues, setLoadingColleagues] = useState(false);
  const [recipientId, setRecipientId] = useState<number | ''>(
    presetRecipient ? presetRecipient.id : ''
  );
  const [offerType, setOfferType] = useState<ColleagueOfferType>(
    jobRequestId ? 'job_referral' : 'team_collaboration'
  );
  const [title, setTitle] = useState(defaultTitle);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
      setSuccess(null);
      return;
    }
    setTitle(defaultTitle);
    setOfferType(jobRequestId ? 'job_referral' : 'team_collaboration');
    if (presetRecipient) {
      setRecipientId(presetRecipient.id);
      return;
    }
    let active = true;
    async function load() {
      setLoadingColleagues(true);
      try {
        const net = await profileApi.getMyNetwork();
        if (!active) return;
        setColleagues(net.colleagues);
        if (net.colleagues.length > 0) {
          setRecipientId(net.colleagues[0].id);
        }
      } catch (err) {
        if (!active) return;
        setError(extractApiErrorMessage(err, 'بارگذاری لیست همکاران ناموفق بود.'));
      } finally {
        if (active) setLoadingColleagues(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [open, presetRecipient, defaultTitle, jobRequestId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientId || sending) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('عنوان پیشنهاد را وارد کنید.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      await profileApi.sendColleagueOffer({
        recipient_id: Number(recipientId),
        offer_type: offerType,
        job_request_id: jobRequestId ?? null,
        title: cleanTitle,
        message: message.trim(),
      });
      setSuccess('پیشنهاد شما برای همکار ارسال شد و در بخش پیام‌های ایشان ثبت گردید.');
      setMessage('');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ارسال پیشنهاد ناموفق بود.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="lightbox-backdrop" onClick={onClose} role="presentation">
      <div
        className="network-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="ارسال پیشنهاد همکاری به همکار"
      >
        <div className="network-modal-head">
          <div>
            <h3>
              {presetRecipient
                ? `ارسال پیشنهاد تخصصی به ${presetRecipient.full_name}`
                : 'ارسال کار یا پیشنهاد همکاری به همکار'}
            </h3>
            <p>
              تنها همکاران تاییدشده می‌توانند برای یکدیگر پیشنهاد کاری مرتبط یا پیشنهاد همکاری در انجام یک کار ارسال کنند.
            </p>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="بستن"
          >
            <X size={18} />
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {success && <div className="alert alert-success">{success}</div>}

        {!presetRecipient && loadingColleagues ? (
          <div className="profile-empty-box">در حال بارگذاری همکاران...</div>
        ) : !presetRecipient && colleagues.length === 0 ? (
          <div className="profile-empty-box">
            <p style={{ margin: '0 0 0.75rem' }}>
              شما هنوز همکاری ندارید. ابتدا از صفحه متخصصین در اکسپلور یا پروفایل افراد، ارتباط «همکاری» برقرار کنید.
            </p>
            <Link to="/explore" className="btn-primary btn-sm" onClick={onClose}>
              مشاهده متخصصین در اکسپلور
            </Link>
          </div>
        ) : (
          <form className="network-offer-form" onSubmit={handleSubmit}>
            {!presetRecipient && (
              <label className="form-label" style={{ display: 'grid', gap: '0.35rem' }}>
                <span>انتخاب همکار</span>
                <select
                  className="form-input"
                  value={recipientId}
                  onChange={(e) => setRecipientId(Number(e.target.value))}
                >
                  {colleagues.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} — {c.headline}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="network-offer-type-row">
              <button
                type="button"
                className={`network-type-pill ${offerType === 'job_referral' ? 'is-active' : ''}`}
                onClick={() => setOfferType('job_referral')}
              >
                پیشنهاد کاری مرتبط
              </button>
              <button
                type="button"
                className={`network-type-pill ${
                  offerType === 'team_collaboration' ? 'is-active' : ''
                }`}
                onClick={() => setOfferType('team_collaboration')}
              >
                پیشنهاد همکاری در یک کار
              </button>
            </div>

            <input
              type="text"
              className="form-input"
              placeholder="عنوان پیشنهاد یا پروژه"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              className="form-input"
              rows={3}
              placeholder="توضیحات نحوه همکاری یا نکات مرتبط با این کار (اختیاری)"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button type="button" className="btn-ghost btn-sm" onClick={onClose}>
                بستن
              </button>
              <button type="submit" className="btn-primary btn-sm" disabled={sending}>
                <Send size={14} />
                <span>{sending ? 'در حال ارسال...' : 'ارسال پیشنهاد'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
