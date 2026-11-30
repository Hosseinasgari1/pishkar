import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  CheckCheck,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  HeadphonesIcon,
  Info,
  Lock,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Send,
  ShoppingCart,
  User as UserIcon,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { createReconnectingWebSocket, ReconnectingWsClient, WsConnectionStatus } from '../api/chatWs';
import { extractApiErrorMessage } from '../api/client';
import { ChatMessage, WorkRoomDetail } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { getWorkModeLabel } from '../components/jobLabels';
import { RoomWalletTab } from '../components/RoomWalletTab';

interface LocalPendingMessage {
  tempId: string;
  body: string;
  status: 'sending' | 'error';
  errorText?: string;
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
}

function formatBytes(size: number | null): string {
  if (!size) return '';
  if (size < 1024) return `${size.toLocaleString('fa-IR')} بایت`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024).toLocaleString('fa-IR')} کیلوبایت`;
  return `${(size / (1024 * 1024)).toFixed(1)} مگابایت`;
}

export function RoomChatPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const roomId = Number(id);
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'chat' | 'wallet'>(() =>
    searchParams.get('tab') === 'wallet' ? 'wallet' : 'chat'
  );

  const [room, setRoom] = useState<WorkRoomDetail | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingMessages, setPendingMessages] = useState<LocalPendingMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [otherTyping, setOtherTyping] = useState(false);
  const [otherLastReadId, setOtherLastReadId] = useState(0);

  const [draftBody, setDraftBody] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);

  const wsRef = useRef<ReconnectingWsClient | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef(0);
  const initialScrolledRef = useRef(false);

  const scrollToBottom = useCallback((smooth = false) => {
    bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const mergeIncomingMessages = useCallback((incoming: ChatMessage[]) => {
    setMessages((prev) => {
      const map = new Map<number, ChatMessage>();
      for (const m of prev) map.set(m.id, m);
      for (const m of incoming) map.set(m.id, m);
      return Array.from(map.values()).sort((a, b) => a.id - b.id);
    });
  }, []);

  const syncReadPointer = useCallback(
    async (latestMsgId?: number) => {
      if (!roomId) return;
      try {
        await chatApi.markRead(roomId, latestMsgId);
      } catch {
        // Silent fallback on transient read sync failure
      }
    },
    [roomId]
  );

  const fetchInitial = useCallback(async () => {
    if (!roomId) return;
    try {
      const [detail, page] = await Promise.all([
        chatApi.getRoomDetail(roomId),
        chatApi.getMessages(roomId, { limit: 30 }),
      ]);
      setRoom(detail);
      setOtherLastReadId(detail.other_last_read_message_id || 0);
      setMessages(page.results);
      setHasMore(page.has_more);
      setNextBefore(page.next_before);
      setError(null);
      if (page.results.length > 0) {
        void syncReadPointer(page.results[page.results.length - 1].id);
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری اتاق کار با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [roomId, syncReadPointer]);

  useEffect(() => {
    initialScrolledRef.current = false;
    void fetchInitial();
  }, [fetchInitial]);

  useEffect(() => {
    if (!isLoading && messages.length > 0 && !initialScrolledRef.current) {
      initialScrolledRef.current = true;
      scrollToBottom(false);
    }
  }, [isLoading, messages.length, scrollToBottom]);

  // WebSocket live connection with automatic reconnect
  useEffect(() => {
    if (!roomId) return;

    const client = createReconnectingWebSocket(`/ws/rooms/${roomId}/`, {
      onStatusChange: (st) => {
        setWsStatus(st);
      },
      onMessage: (payload) => {
        if (payload.type === 'message.new' && payload.message) {
          const incoming = payload.message as ChatMessage;
          mergeIncomingMessages([incoming]);
          setOtherTyping(false);

          // Remove matching optimistic pending bubble sent by current user
          if (incoming.sender_id && incoming.sender_id === user?.id) {
            setPendingMessages((prev) => {
              const idx = prev.findIndex((p) => p.body.trim() === incoming.body.trim());
              if (idx === -1) return prev;
              const copy = [...prev];
              copy.splice(idx, 1);
              return copy;
            });
          } else if (incoming.id) {
            void syncReadPointer(incoming.id);
          }

          window.setTimeout(() => scrollToBottom(true), 40);
        } else if (payload.type === 'message.read') {
          const readerId = Number(payload.user_id);
          const readId = Number(payload.last_read_message_id || 0);
          if (readerId && readerId !== user?.id) {
            setOtherLastReadId((prev) => Math.max(prev, readId));
          }
        } else if (payload.type === 'typing') {
          const typerId = Number(payload.user_id);
          if (typerId && typerId !== user?.id) {
            setOtherTyping(true);
            if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
            typingTimerRef.current = window.setTimeout(() => setOtherTyping(false), 2500);
          }
        } else if (payload.type === 'error' && payload.detail) {
          setError(String(payload.detail));
        }
      },
    });

    wsRef.current = client;
    return () => {
      wsRef.current = null;
      client.close();
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, [roomId, user?.id, mergeIncomingMessages, scrollToBottom, syncReadPointer]);

  // Polling fallback every 5 seconds when WebSocket is not open
  useEffect(() => {
    if (wsStatus === 'open' || !roomId) return;
    const timer = window.setInterval(async () => {
      try {
        const [detail, page] = await Promise.all([
          chatApi.getRoomDetail(roomId),
          chatApi.getMessages(roomId, { limit: 30 }),
        ]);
        setRoom(detail);
        setOtherLastReadId((prev) => Math.max(prev, detail.other_last_read_message_id || 0));
        mergeIncomingMessages(page.results);
        if (page.results.length > 0) {
          void syncReadPointer(page.results[page.results.length - 1].id);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [wsStatus, roomId, mergeIncomingMessages, syncReadPointer]);

  const loadOlderMessages = async () => {
    if (!roomId || !hasMore || !nextBefore || loadingOlder) return;
    const container = streamRef.current;
    const prevHeight = container?.scrollHeight ?? 0;
    const prevTop = container?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const page = await chatApi.getMessages(roomId, { before: nextBefore, limit: 30 });
      setHasMore(page.has_more);
      setNextBefore(page.next_before);
      mergeIncomingMessages(page.results);

      window.requestAnimationFrame(() => {
        if (container) {
          const newHeight = container.scrollHeight;
          container.scrollTop = prevTop + (newHeight - prevHeight);
        }
      });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری پیام‌های قبلی با خطا مواجه شد.'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleStreamScroll = () => {
    const container = streamRef.current;
    if (!container) return;
    if (container.scrollTop < 60 && hasMore && !loadingOlder) {
      void loadOlderMessages();
    }
  };

  const sendViaRestFallback = async (tempId: string, bodyText: string) => {
    try {
      const created = await chatApi.sendTextMessage(roomId, bodyText);
      mergeIncomingMessages([created]);
      setPendingMessages((prev) => prev.filter((p) => p.tempId !== tempId));
      window.setTimeout(() => scrollToBottom(true), 40);
    } catch (err) {
      const errMsg = extractApiErrorMessage(err, 'ارسال پیام انجام نشد.');
      setPendingMessages((prev) =>
        prev.map((p) =>
          p.tempId === tempId ? { ...p, status: 'error', errorText: errMsg } : p
        )
      );
    }
  };

  const handleSendText = async (overrideBody?: string, retryTempId?: string) => {
    if (!room || room.status !== 'active') return;
    const text = (overrideBody ?? draftBody).trim();
    if (!text) return;

    setError(null);
    const tempId = retryTempId || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (!retryTempId) {
      setDraftBody('');
      setPendingMessages((prev) => [...prev, { tempId, body: text, status: 'sending' }]);
      window.setTimeout(() => scrollToBottom(true), 30);
    } else {
      setPendingMessages((prev) =>
        prev.map((p) => (p.tempId === tempId ? { ...p, status: 'sending', errorText: undefined } : p))
      );
    }

    const sentOverWs = wsRef.current?.send({ type: 'message.send', body: text }) ?? false;
    if (!sentOverWs) {
      await sendViaRestFallback(tempId, text);
      return;
    }

    // If WS doesn't echo back within 3.5s, fall back seamlessly to REST
    window.setTimeout(() => {
      setPendingMessages((current) => {
        const stillPending = current.find((p) => p.tempId === tempId && p.status === 'sending');
        if (stillPending) {
          void sendViaRestFallback(tempId, text);
        }
        return current;
      });
    }, 3500);
  };

  const handleDraftChange = (val: string) => {
    setDraftBody(val);
    const now = Date.now();
    if (val.trim() && now - lastTypingSentAtRef.current > 1800) {
      lastTypingSentAtRef.current = now;
      wsRef.current?.send({ type: 'typing' });
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendText();
    }
  };

  const handleAttachmentSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !room || room.status !== 'active') return;

    setUploadingFile(true);
    setError(null);
    try {
      const caption = draftBody.trim();
      const created = await chatApi.uploadAttachment(roomId, file, caption);
      if (caption) setDraftBody('');
      mergeIncomingMessages([created]);
      window.setTimeout(() => scrollToBottom(true), 40);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'آپلود فایل با خطا مواجه شد.'));
    } finally {
      setUploadingFile(false);
    }
  };

  const isClosed = room ? room.status !== 'active' : false;

  return (
    <AppShell hideTopBar hidePageHeader flush>
      <div className="chat-room-shell">
        {/* Sticky Chat Header */}
        <header className="chat-header">
          <div className="chat-header-right">
            <Link to="/rooms" className="chat-icon-btn" aria-label="بازگشت به پیام‌ها">
              <ArrowRight size={19} />
            </Link>

            {room && (
              <div className="chat-counterpart">
                <div className="chat-counterpart-avatar">
                  {room.counterpart.avatar ? (
                    <img src={room.counterpart.avatar} alt={room.counterpart.full_name} />
                  ) : (
                    <UserIcon size={19} />
                  )}
                </div>
                <div className="chat-counterpart-meta">
                  <div className="chat-counterpart-name-row">
                    <strong>{room.counterpart.full_name}</strong>
                    {room.counterpart.is_verified && (
                      <BadgeCheck size={14} style={{ color: 'var(--primary)' }} />
                    )}
                    {room.counterpart.role_in_room === 'worker' && (
                      <Link
                        to={`/workers/${room.counterpart.id}`}
                        className="chat-profile-mini-link"
                        title="مشاهده پروفایل متخصص"
                      >
                        پروفایل
                      </Link>
                    )}
                  </div>
                  <div className="chat-counterpart-sub">
                    <span>{room.job_summary.category_name}</span>
                    {otherTyping ? (
                      <span className="chat-typing-badge">در حال نوشتن...</span>
                    ) : (
                      <span
                        className={`chat-ws-pill ${wsStatus === 'open' ? 'is-online' : 'is-fallback'}`}
                      >
                        {wsStatus === 'open' ? (
                          <>
                            <Wifi size={11} />
                            <span>آنلاین</span>
                          </>
                        ) : (
                          <>
                            <WifiOff size={11} />
                            <span>همگام‌سازی خودکار</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="chat-header-actions">
            {room && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => setDrawerOpen(true)}
              >
                <Info size={15} />
                <span>جزئیات کار</span>
              </button>
            )}
          </div>
        </header>

        {/* Feature Tabs Bar */}
        <div className="chat-reserved-tabs" role="tablist" aria-label="بخش‌های اتاق کار">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'chat'}
            className={`chat-room-tab ${activeTab === 'chat' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('chat');
              setSearchParams({}, { replace: true });
            }}
          >
            <MessageSquare size={15} />
            <span>گفتگو</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'wallet'}
            className={`chat-room-tab ${activeTab === 'wallet' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('wallet');
              setSearchParams({ tab: 'wallet' }, { replace: true });
            }}
          >
            <Wallet size={15} />
            <span>کیف پول امانی</span>
          </button>
          <button
            type="button"
            disabled
            className="chat-room-tab is-disabled"
            title="در فازهای بعدی فعال می‌شود"
          >
            <ShoppingCart size={15} />
            <span>سبد خرید</span>
            <span className="soon-tag">به‌زودی</span>
          </button>
          <button
            type="button"
            disabled
            className="chat-room-tab is-disabled"
            title="در فازهای بعدی فعال می‌شود"
          >
            <HeadphonesIcon size={15} />
            <span>پشتیبانی</span>
            <span className="soon-tag">به‌زودی</span>
          </button>
        </div>

        {error && (
          <div className="alert alert-error" style={{ margin: '0.5rem 0.75rem 0' }} role="alert">
            {error}
          </div>
        )}

        {activeTab === 'wallet' ? (
          <div className="chat-messages-stream">
            <RoomWalletTab roomId={roomId} onDataChanged={() => void fetchInitial()} />
          </div>
        ) : (
          <>
            {/* Messages Stream */}
            <div
              ref={streamRef}
              className="chat-messages-stream"
              onScroll={handleStreamScroll}
            >
              {isLoading ? (
                <div className="loading-card" style={{ margin: 'auto' }}>
                  <div className="spinner" />
                  <p>در حال بارگذاری گفتگو...</p>
                </div>
              ) : (
                <>
                  {hasMore && (
                    <div className="chat-load-older-wrap">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={loadingOlder}
                        onClick={() => void loadOlderMessages()}
                      >
                        <ChevronUp size={15} />
                        <span>{loadingOlder ? 'در حال دریافت...' : 'مشاهده پیام‌های قبلی'}</span>
                      </button>
                    </div>
                  )}

                  {messages.map((msg) => {
                    if (msg.kind === 'system') {
                      const isPayRequestCard = msg.meta?.event === 'payment_requested';
                      return (
                        <div key={msg.id} className="chat-system-msg">
                          <div
                            className={`chat-system-bubble ${
                              isPayRequestCard ? 'chat-system-payment-card' : ''
                            }`}
                          >
                            <p>{msg.body}</p>
                            {isPayRequestCard && (
                              <button
                                type="button"
                                className="btn-primary btn-sm"
                                style={{ marginTop: '0.45rem' }}
                                onClick={() => {
                                  setActiveTab('wallet');
                                  setSearchParams({ tab: 'wallet' }, { replace: true });
                                }}
                              >
                                <Wallet size={14} />
                                <span>مشاهده و پرداخت در کیف پول</span>
                              </button>
                            )}
                            <span>{formatClock(msg.created_at)}</span>
                          </div>
                        </div>
                      );
                    }

                const isMine = msg.sender_id === user?.id;
                const isReadByOther = isMine && otherLastReadId >= msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`chat-msg-row ${isMine ? 'is-mine' : 'is-theirs'}`}
                  >
                    <div className={`chat-bubble ${isMine ? 'is-mine' : 'is-theirs'}`}>
                      {msg.kind === 'image' && msg.attachment_url && (
                        <button
                          type="button"
                          className="chat-img-btn"
                          onClick={() =>
                            setLightboxImage({
                              url: msg.attachment_url!,
                              title: msg.attachment_name || 'تصویر ضمیمه',
                            })
                          }
                        >
                          <img
                            src={msg.attachment_url}
                            alt={msg.attachment_name || 'تصویر'}
                            className="chat-inline-img"
                            loading="lazy"
                          />
                        </button>
                      )}

                      {msg.kind === 'file' && msg.attachment_url && (
                        <a
                          href={msg.attachment_url}
                          className="chat-file-card"
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span className="chat-file-icon">
                            <FileText size={18} />
                          </span>
                          <span className="chat-file-info">
                            <strong>{msg.attachment_name || 'فایل ضمیمه'}</strong>
                            {msg.attachment_size && (
                              <small>{formatBytes(msg.attachment_size)}</small>
                            )}
                          </span>
                          <Download size={16} />
                        </a>
                      )}

                      {msg.body && <p className="chat-bubble-body">{msg.body}</p>}

                      <div className="chat-bubble-meta">
                        <span>{formatClock(msg.created_at)}</span>
                        {isMine && (
                          <CheckCheck
                            size={14}
                            className={isReadByOther ? 'chat-read-done' : 'chat-read-sent'}
                            aria-label={isReadByOther ? 'خوانده‌شده' : 'ارسال‌شده'}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Optimistic Sending / Retry Messages */}
              {pendingMessages.map((pm) => (
                <div key={pm.tempId} className="chat-msg-row is-mine">
                  <div className={`chat-bubble is-mine is-pending ${pm.status === 'error' ? 'is-failed' : ''}`}>
                    <p className="chat-bubble-body">{pm.body}</p>
                    <div className="chat-bubble-meta">
                      {pm.status === 'sending' ? (
                        <span>در حال ارسال...</span>
                      ) : (
                        <button
                          type="button"
                          className="chat-retry-btn"
                          onClick={() => void handleSendText(pm.body, pm.tempId)}
                        >
                          <AlertCircle size={13} />
                          <span>{pm.errorText || 'خطا در ارسال'} — تلاش مجدد</span>
                          <RefreshCw size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              <div ref={bottomRef} />
            </>
          )}
        </div>

        {/* Composer */}
        {isClosed ? (
          <div className="chat-closed-banner">
            <Lock size={16} />
            <span>
              این اتاق کار در وضعیت «{room?.status === 'completed' ? 'تکمیل‌شده' : 'لغوشده'}» قرار
              دارد و ارسال پیام جدید بسته است.
            </span>
          </div>
        ) : (
          <div className="chat-composer">
            <button
              type="button"
              className="chat-attach-btn"
              disabled={uploadingFile}
              onClick={() => fileInputRef.current?.click()}
              title="ارسال تصویر یا فایل"
              aria-label="ارسال تصویر یا فایل"
            >
              <Paperclip size={19} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.pdf,.zip,.rar,.7z,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
              className="sr-only"
              onChange={(e) => void handleAttachmentSelect(e)}
            />

            <textarea
              className="chat-textarea"
              rows={1}
              maxLength={2000}
              placeholder={
                uploadingFile
                  ? 'در حال آپلود فایل...'
                  : 'پیام خود را بنویسید... (Enter برای ارسال، Shift+Enter خط جدید)'
              }
              value={draftBody}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={handleComposerKeyDown}
            />

            <button
              type="button"
              className="chat-send-btn"
              disabled={!draftBody.trim() || uploadingFile}
              onClick={() => void handleSendText()}
              aria-label="ارسال پیام"
            >
              <Send size={18} />
            </button>
          </div>
        )}
          </>
        )}
      </div>

      {/* Job Details Slide-Over Drawer */}
      {drawerOpen && room && (
        <div
          className="sheet-backdrop"
          onClick={() => setDrawerOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="جزئیات کار"
          >
            <div className="sheet-modal-header">
              <div>
                <h2 className="sheet-modal-title">
                  جزئیات درخواست #{room.job_detail.id} — {room.job_detail.category_name}
                </h2>
                <p className="sheet-modal-subtitle">
                  نحوه کار: {getWorkModeLabel(room.job_detail.work_mode)} • تعداد نیرو:{' '}
                  {room.job_detail.workers_needed.toLocaleString('fa-IR')} نفر
                </p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="بستن"
              >
                <X size={20} />
              </button>
            </div>

            <div className="form-stack">
              <div className="section-box">
                <h3 className="section-title">شرح درخواست</h3>
                <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{room.job_detail.description}</p>
              </div>

              {room.job_detail.address && (
                <div className="section-box">
                  <h3 className="section-title">نشانی / محدوده</h3>
                  <p style={{ margin: 0 }}>{room.job_detail.address}</p>
                </div>
              )}

              {Object.keys(room.job_detail.metrics || {}).length > 0 && (
                <div className="section-box">
                  <h3 className="section-title">مشخصات فنی درخواست</h3>
                  <div className="dashboard-summary" style={{ marginBottom: 0 }}>
                    {Object.entries(room.job_detail.metrics).map(([k, v]) => (
                      <div key={k} className="summary-row">
                        <span className="summary-label">{k}</span>
                        <strong>{String(v)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {room.job_detail.media.length > 0 && (
                <div className="section-box">
                  <h3 className="section-title">مدیاهای ضمیمه</h3>
                  <div className="media-grid">
                    {room.job_detail.media.map((m) => (
                      <div key={m.id} className="media-card">
                        {m.kind === 'image' ? (
                          <a href={m.url} target="_blank" rel="noreferrer">
                            <img src={m.url} alt="ضمیمه درخواست" className="media-thumb" />
                          </a>
                        ) : (
                          <video src={m.url} controls className="media-thumb" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {room.my_role === 'employer' && room.workshop_id && (
                <Link
                  to={`/workshops/${room.workshop_id}`}
                  className="btn-secondary btn-full"
                  onClick={() => setDrawerOpen(false)}
                >
                  <ExternalLink size={15} />
                  <span>مشاهده کارگاه و سایر اتاق‌های این پروژه</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox for Chat Images */}
      {lightboxImage && (
        <div
          className="lightbox-backdrop"
          onClick={() => setLightboxImage(null)}
          role="presentation"
        >
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()} role="dialog">
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={() => setLightboxImage(null)}
              aria-label="بستن"
            >
              <X size={20} />
            </button>
            <img src={lightboxImage.url} alt={lightboxImage.title} className="lightbox-img" />
            <div className="lightbox-caption">
              <strong>{lightboxImage.title}</strong>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
