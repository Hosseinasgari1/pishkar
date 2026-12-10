import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  Search,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { PublicCreatorSummary, SkillCategoryTree } from '../api/types';

type ComposeStep = 'main' | 'group' | 'company';

interface MessengerComposeViewProps {
  onClose: () => void;
}

export function MessengerComposeView({ onClose }: MessengerComposeViewProps) {
  const navigate = useNavigate();

  const [step, setStep] = useState<ComposeStep>('main');
  const [colleagues, setColleagues] = useState<PublicCreatorSummary[]>([]);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Shared group / virtual company form fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [skillCategoryId, setSkillCategoryId] = useState<number | ''>('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [net, skills] = await Promise.all([
          profileApi.getMyNetwork(),
          profileApi.getSkills(),
        ]);
        if (!active) return;
        setColleagues(net.colleagues || []);
        setSkillsTree(skills || []);
      } catch (err) {
        if (!active) return;
        setError(extractApiErrorMessage(err, 'بارگذاری لیست مخاطبان (همکاران) ناموفق بود.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filteredColleagues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return colleagues;
    return colleagues.filter((c) => {
      const text = [c.full_name, c.headline, c.skills.map((s) => s.name).join(' ')]
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [colleagues, search]);

  const toggleMember = (uid: number) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const resetSubForm = (nextStep: ComposeStep) => {
    setStep(nextStep);
    setTitle('');
    setDescription('');
    setSkillCategoryId('');
    setSelectedIds([]);
    setSearch('');
    setError(null);
  };

  const handleStartDirect = async (colleagueId: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ch = await chatApi.startDirectChat(colleagueId);
      navigate(`/messenger/${ch.id}`);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'شروع گفتگوی مستقیم ناموفق بود.'));
      setBusy(false);
    }
  };

  const handleSubmitGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('نام گروه را وارد کنید.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ch = await chatApi.createGroupChannel({
        title: cleanTitle,
        description: description.trim(),
        member_ids: selectedIds,
      });
      navigate(`/messenger/${ch.id}`);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ایجاد گروه جدید ناموفق بود.'));
      setBusy(false);
    }
  };

  const handleSubmitCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('نام شرکت مجازی را وارد کنید.');
      return;
    }
    if (!skillCategoryId) {
      setError('انتخاب دسته‌بندی مهارتی برای ثبت شرکت مجازی الزامی است.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ch = await chatApi.createVirtualCompany({
        title: cleanTitle,
        description: description.trim(),
        skill_category_id: Number(skillCategoryId),
        member_ids: selectedIds,
      });
      navigate(`/messenger/${ch.id}`);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت شرکت مجازی جدید ناموفق بود.'));
      setBusy(false);
    }
  };

  const headerTitle =
    step === 'group'
      ? 'ساخت گروه جدید'
      : step === 'company'
        ? 'ساخت شرکت مجازی جدید'
        : 'افزودن گفتگو';

  return (
    <div className="messenger-compose-shell">
      <div className="messenger-compose-topbar">
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={() => (step === 'main' ? onClose() : resetSubForm('main'))}
          aria-label="بازگشت"
        >
          <ArrowRight size={18} />
          <span>{step === 'main' ? 'بازگشت' : 'مخاطبان'}</span>
        </button>
        <h2 className="messenger-compose-title">{headerTitle}</h2>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {step === 'main' && (
        <div className="messenger-compose-content">
          <div className="messenger-compose-actions-grid">
            <button
              type="button"
              className="messenger-compose-action-btn"
              onClick={() => resetSubForm('group')}
            >
              <span className="messenger-action-icon is-group">
                <Users size={19} />
              </span>
              <div>
                <strong>ساخت گروه جدید</strong>
                <small>انتخاب اعضا از بین همکاران</small>
              </div>
            </button>

            <button
              type="button"
              className="messenger-compose-action-btn"
              onClick={() => resetSubForm('company')}
            >
              <span className="messenger-action-icon is-company">
                <Building2 size={19} />
              </span>
              <div>
                <strong>ساخت شرکت مجازی جدید</strong>
                <small>زیرمجموعه یک تخصص با تایید عضویت</small>
              </div>
            </button>
          </div>

          <div className="explore-search-bar" style={{ marginBottom: '0.35rem' }}>
            <Search size={16} className="explore-search-icon" />
            <input
              type="search"
              className="explore-search-input"
              placeholder="جستجو در لیست همکارها (مخاطبان)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="messenger-contacts-heading">مخاطبان شما (همکاران)</div>

          {loading ? (
            <div className="loading-card">
              <div className="spinner" />
              <p>در حال بارگذاری مخاطبان...</p>
            </div>
          ) : filteredColleagues.length === 0 ? (
            <div className="panel-card" style={{ textAlign: 'center', padding: '1.6rem 1rem' }}>
              <p style={{ margin: '0 0 0.75rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                {colleagues.length === 0
                  ? 'هنوز همکاری در لیست مخاطبان شما ثبت نشده است. برای گفتگو، ابتدا از صفحه اکسپلور یا پروفایل افراد درخواست همکاری ارسال کنید.'
                  : 'همکاری با این نام پیدا نشد.'}
              </p>
              {colleagues.length === 0 && (
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => navigate('/explore')}
                >
                  یافتن همکاران در اکسپلور
                </button>
              )}
            </div>
          ) : (
            <div className="list-stack">
              {filteredColleagues.map((colleague) => (
                <button
                  key={colleague.id}
                  type="button"
                  className="messenger-contact-item"
                  disabled={busy}
                  onClick={() => void handleStartDirect(colleague.id)}
                >
                  <div className="room-avatar-box">
                    {colleague.avatar ? (
                      <img src={colleague.avatar} alt={colleague.full_name} />
                    ) : (
                      <UserIcon size={20} />
                    )}
                  </div>
                  <div className="messenger-contact-info">
                    <div className="messenger-contact-name">
                      <strong>{colleague.full_name}</strong>
                      {colleague.is_verified && (
                        <BadgeCheck size={14} className="verified-icon-inline" />
                      )}
                    </div>
                    <span>{colleague.headline}</span>
                  </div>
                  <span className="pill pill-info">شروع گفتگو</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {(step === 'group' || step === 'company') && (
        <form
          className="messenger-compose-content"
          onSubmit={step === 'group' ? handleSubmitGroup : handleSubmitCompany}
        >
          <div className="panel-card" style={{ display: 'grid', gap: '0.75rem' }}>
            <label className="form-label" style={{ display: 'grid', gap: '0.3rem' }}>
              <span>{step === 'group' ? 'نام گروه *' : 'نام شرکت مجازی *'}</span>
              <input
                type="text"
                className="form-input"
                placeholder={
                  step === 'group'
                    ? 'مثلاً تیم طراحی رابط کاربری'
                    : 'مثلاً استودیو نرم‌افزار پیشکار'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>

            {step === 'company' && (
              <label className="form-label" style={{ display: 'grid', gap: '0.3rem' }}>
                <span>دسته‌بندی مهارتی فعالیت شرکت مجازی *</span>
                <select
                  className="form-input"
                  value={skillCategoryId}
                  onChange={(e) =>
                    setSkillCategoryId(e.target.value ? Number(e.target.value) : '')
                  }
                  required
                >
                  <option value="">یک دسته‌بندی مهارتی انتخاب کنید...</option>
                  {skillsTree.map((parent) => (
                    <optgroup key={parent.id} label={parent.name}>
                      {parent.children.map((child) => (
                        <option key={child.id} value={child.id}>
                          {child.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}

            <label className="form-label" style={{ display: 'grid', gap: '0.3rem' }}>
              <span>توضیحات (اختیاری)</span>
              <textarea
                className="form-input"
                rows={2}
                placeholder="معرفی کوتاه درباره هدف گروه یا حوزه فعالیت شرکت..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>

            {step === 'company' && (
              <div className="messenger-strict-notice">
                عضوگیری شرکت مجازی نیازمند تایید است؛ برای همکاران انتخاب‌شده دعوت‌نامه ارسال می‌شود و پس از تایید به شرکت اضافه می‌شوند.
              </div>
            )}
          </div>

          <div className="explore-search-bar" style={{ marginBottom: '0.2rem' }}>
            <Search size={16} className="explore-search-icon" />
            <input
              type="search"
              className="explore-search-input"
              placeholder="انتخاب از بین همکاران..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="messenger-contacts-heading">
            انتخاب از مخاطبان ({selectedIds.length.toLocaleString('fa-IR')} نفر انتخاب شده)
          </div>

          {filteredColleagues.length === 0 ? (
            <div className="profile-empty-box">
              همکاری برای انتخاب موجود نیست.
            </div>
          ) : (
            <div className="list-stack">
              {filteredColleagues.map((colleague) => {
                const isSelected = selectedIds.includes(colleague.id);
                return (
                  <button
                    key={colleague.id}
                    type="button"
                    className={`messenger-contact-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => toggleMember(colleague.id)}
                  >
                    <div className="room-avatar-box">
                      {colleague.avatar ? (
                        <img src={colleague.avatar} alt={colleague.full_name} />
                      ) : (
                        <UserIcon size={20} />
                      )}
                    </div>
                    <div className="messenger-contact-info">
                      <strong>{colleague.full_name}</strong>
                      <span>{colleague.headline}</span>
                    </div>
                    <span className={`messenger-select-circle ${isSelected ? 'is-checked' : ''}`}>
                      {isSelected && <Check size={14} />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button type="submit" className="btn-primary btn-full" disabled={busy}>
            {busy
              ? 'در حال ثبت...'
              : step === 'group'
                ? 'ساخت گروه جدید'
                : 'ثبت شرکت مجازی و ارسال درخواست عضویت'}
          </button>
        </form>
      )}
    </div>
  );
}
