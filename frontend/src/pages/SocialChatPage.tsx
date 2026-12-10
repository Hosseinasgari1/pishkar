import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Send,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  PublicCreatorSummary,
  SocialChannelDetail,
  SocialMessageItem,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
}

export function SocialChatPage() {
  const { id } = useParams<{ id: string }>();
  const channelId = Number(id);
  const { user } = useAuth();

  const [channel, setChannel] = useState<SocialChannelDetail | null>(null);
  const [messages, setMessages] = useState<SocialMessageItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState('');

  const [membersOpen, setMembersOpen] = useState(false);
  const [colleagues, setColleagues] = useState<PublicCreatorSummary[]>([]);
  const [selectedInviteIds, setSelectedInviteIds] = useState<number[]>([]);
  const [inviting, setInviting] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrolledOnceRef = useRef(false);

  const fetchChannel = useCallback(async () => {
    if (!channelId) return;
    try {
      const [detail, msgPage] = await Promise.all([
        chatApi.getSocialChannelDetail(channelId),
        chatApi.getSocialMessages(channelId),
      ]);
      setChannel(detail);
      setMessages(msgPage.results);
      setError(null);
      await chatApi.markSocialRead(channelId).catch(() => undefined);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری گفتگو ناموفق بود.'));
    } finally {
      setIsLoading(false);
    }
  }, [channelId]);

  useEffect(() => {
    void fetchChannel();
    const timer = window.setInterval(() => {
      void fetchChannel();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [fetchChannel]);

  useEffect(() => {
    if (messages.length > 0 && !scrolledOnceRef.current) {
      scrolledOnceRef.current = true;
      bottomRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [messages.length]);

  const handleOpenMembers = async () => {
    setMembersOpen(true);
    if (channel && channel.channel_type !== 'direct') {
      try {
        const net = await profileApi.getMyNetwork();
        setColleagues(net.colleagues);
      } catch {
        // silent fallback
      }
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = draftBody.trim();
    if (!body || !channelId || sending) return;
    setSending(true);
    setError(null);
    try {
      const created = await chatApi.sendSocialMessage(channelId, body);
      setMessages((prev) => [...prev, created]);
      setDraftBody('');
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ارسال پیام ناموفق بود.'));
    } finally {
      setSending(false);
    }
  };

  const handleInviteMore = async () => {
    if (!channel || selectedInviteIds.length === 0 || inviting) return;
    setInviting(true);
    setError(null);
    try {
      const updated = await chatApi.inviteToSocialChannel(channel.id, selectedInviteIds);
      setChannel(updated);
      setSelectedInviteIds([]);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'افزودن همکاران ناموفق بود.'));
    } finally {
      setInviting(false);
    }
  };

  const existingUserIds = new Set([
    ...(channel?.members.map((m) => m.id) || []),
    ...(channel?.pending_members.map((m) => m.id) || []),
  ]);
  const invitableColleagues = colleagues.filter((c) => !existingUserIds.has(c.id));

  const subtitle = channel
    ? channel.channel_type === 'direct'
      ? channel.counterpart?.headline || 'گفتگوی مستقیم همکار'
      : channel.channel_type === 'company'
        ? `شرکت مجازی • ${channel.skill_category?.name || ''} • ${channel.members_count.toLocaleString('fa-IR')} عضو`
        : `گروه همکاران • ${channel.members_count.toLocaleString('fa-IR')} عضو`
    : '';

  return (
    <AppShell hideTopBar hidePageHeader flush>
      <div className="chat-room-shell">
        <header className="chat-header">
          <div className="chat-header-right">
            <Link to="/rooms" className="chat-icon-btn" aria-label="بازگشت">
              <ArrowRight size={19} />
            </Link>
            <div className="chat-counterpart">
              <div className="chat-counterpart-avatar">
                {channel?.channel_type === 'company' ? (
                  <Building2 size={20} />
                ) : channel?.channel_type === 'group' ? (
                  <Users size={20} />
                ) : channel?.counterpart?.avatar ? (
                  <img src={channel.counterpart.avatar} alt={channel.title} />
                ) : (
                  <UserIcon size={20} />
                )}
              </div>
              <div className="chat-counterpart-meta">
                <div className="chat-counterpart-name-row">
                  <strong>{channel?.title || 'در حال بارگذاری...'}</strong>
                </div>
                <div className="chat-counterpart-sub">
                  <span>{subtitle}</span>
                </div>
              </div>
            </div>
          </div>

          {channel && channel.channel_type !== 'direct' && (
            <div className="chat-header-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void handleOpenMembers()}
              >
                <Users size={15} />
                <span>اعضا</span>
              </button>
            </div>
          )}
        </header>

        {error && (
          <div className="alert alert-error" role="alert" style={{ margin: '0.5rem 0.75rem' }}>
            {error}
          </div>
        )}

        <div className="chat-stream">
          {isLoading ? (
            <div className="loading-card">
              <div className="spinner" />
              <p>در حال بارگذاری گفتگو...</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="profile-empty-box" style={{ margin: 'auto' }}>
              هنوز پیامی ارسال نشده است. اولین پیام را بنویسید.
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.kind === 'system') {
                return (
                  <div key={msg.id} className="chat-system-pill">
                    <span>{msg.body}</span>
                  </div>
                );
              }
              const isMine = msg.sender_id === user?.id;
              return (
                <div key={msg.id} className={`chat-msg-row ${isMine ? 'is-mine' : 'is-theirs'}`}>
                  <div className={`chat-bubble ${isMine ? 'is-mine' : 'is-theirs'}`}>
                    {!isMine && channel?.channel_type !== 'direct' && msg.sender_name && (
                      <strong className="social-msg-sender">{msg.sender_name}</strong>
                    )}
                    <p className="chat-bubble-body">{msg.body}</p>
                    <span className="chat-bubble-meta">{formatClock(msg.created_at)}</span>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form className="chat-composer" onSubmit={handleSend}>
          <input
            type="text"
            className="chat-textarea"
            placeholder="پیام خود را بنویسید..."
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            disabled={sending || !channel}
          />
          <button
            type="submit"
            className="chat-send-btn"
            disabled={sending || !draftBody.trim() || !channel}
            aria-label="ارسال پیام"
          >
            <Send size={18} />
          </button>
        </form>
      </div>

      {membersOpen && channel && (
        <div
          className="lightbox-backdrop"
          onClick={() => setMembersOpen(false)}
          role="presentation"
        >
          <div
            className="network-modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="اعضای گفتگو"
          >
            <div className="network-modal-head">
              <div>
                <h3>{channel.title}</h3>
                <p>
                  {channel.channel_type === 'company'
                    ? `شرکت مجازی ذیل حوزه ${channel.skill_category?.name || ''} — دعوت از همکاران با تایید عضویت`
                    : 'اعضای گروه همکاران'}
                </p>
              </div>
              <button
                type="button"
                className="icon-close-btn"
                onClick={() => setMembersOpen(false)}
                aria-label="بستن"
              >
                <X size={18} />
              </button>
            </div>

            <div className="network-modal-body" style={{ display: 'grid', gap: '0.85rem' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: '0.4rem' }}>
                  اعضای فعلی ({channel.members.length.toLocaleString('fa-IR')})
                </strong>
                <div className="network-member-list">
                  {channel.members.map((m) => (
                    <div key={m.id} className="network-member-row">
                      <Link
                        to={`/workers/${m.id}`}
                        className="network-member-info"
                        onClick={() => setMembersOpen(false)}
                      >
                        <div className="room-avatar-box">
                          {m.avatar ? <img src={m.avatar} alt={m.full_name} /> : <UserIcon size={18} />}
                        </div>
                        <div>
                          <strong>{m.full_name}</strong>
                          <span className="network-member-sub">
                            {m.role === 'owner' ? 'مدیر' : 'عضو'} • {m.headline}
                          </span>
                        </div>
                      </Link>
                    </div>
                  ))}
                </div>
              </div>

              {channel.channel_type === 'company' && channel.pending_members.length > 0 && (
                <div>
                  <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: '0.4rem' }}>
                    در انتظار تایید دعوت ({channel.pending_members.length.toLocaleString('fa-IR')})
                  </strong>
                  <div className="network-member-list">
                    {channel.pending_members.map((m) => (
                      <div key={m.id} className="network-member-row">
                        <div className="network-member-info">
                          <div className="room-avatar-box">
                            {m.avatar ? <img src={m.avatar} alt={m.full_name} /> : <UserIcon size={18} />}
                          </div>
                          <div>
                            <strong>{m.full_name}</strong>
                            <span className="network-member-sub">دعوت‌شده (در انتظار تایید)</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {invitableColleagues.length > 0 && (
                <div className="network-offer-form">
                  <strong>
                    {channel.channel_type === 'company'
                      ? 'دعوت همکاران جدید به شرکت مجازی (نیازمند تایید همکار)'
                      : 'افزودن همکاران جدید به گروه'}
                  </strong>
                  <div className="messenger-contact-picker">
                    {invitableColleagues.map((c) => {
                      const checked = selectedInviteIds.includes(c.id);
                      return (
                        <label key={c.id} className="messenger-contact-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedInviteIds((prev) =>
                                checked ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                              )
                            }
                          />
                          <span>{c.full_name}</span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    disabled={inviting || selectedInviteIds.length === 0}
                    onClick={() => void handleInviteMore()}
                  >
                    <UserPlus size={14} />
                    <span>
                      {inviting
                        ? 'در حال ارسال...'
                        : channel.channel_type === 'company'
                          ? 'ارسال دعوت‌نامه عضویت'
                          : 'افزودن به گروه'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
