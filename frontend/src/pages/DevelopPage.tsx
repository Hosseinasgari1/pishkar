import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  ExternalLink,
  GitBranch,
  History,
  Loader2,
  LogOut,
  Monitor,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Send,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { createReconnectingWebSocket } from '../api/chatWs';
import { extractApiErrorMessage } from '../api/client';
import { DevelopMarkdown } from '../components/DevelopMarkdown';
import {
  developApi,
  DevelopDeploymentItem,
  DevelopDiffResponse,
  DevelopMessageItem,
  DevelopModelsResponse,
  DevelopStatusResponse,
  DevelopStepItem,
  DevelopWorkspaceStatus,
} from '../api/developApi';
import './DevelopPage.css';

const STATUS_LABELS: Record<DevelopWorkspaceStatus, string> = {
  idle: 'آماده',
  running_agent: 'در حال اجرای پرامپت',
  building_preview: 'در حال بیلد پیش‌نمایش',
  deploying: 'در حال انتشار نهایی',
  rolling_back: 'در حال بازگشت نسخه',
  error: 'خطا',
};

const EXAMPLE_PROMPTS = [
  'در صفحه ورود یک بنر خوش‌آمدگویی با طراحی تمیز اضافه کن و رنگ دکمه اصلی را بررسی کن.',
  'در داشبورد یک بخش آمار سریع اضافه کن که خلاصه وضعیت کاربر را نمایش دهد.',
  'متن و فاصله‌گذاری کارت‌ها در صفحه اصلی را بهبود بده و خروجی را با پیش‌نمایش چک کن.',
];

function normalizePreviewPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  if (trimmed.startsWith('/develop')) {
    return '/';
  }
  if (trimmed === '/preview' || trimmed === '/preview/') {
    return '/';
  }
  if (trimmed.startsWith('/preview/')) {
    return trimmed.slice('/preview'.length) || '/';
  }
  return trimmed;
}

function toPreviewUrl(subPath: string): string {
  const clean = normalizePreviewPath(subPath);
  return clean === '/' ? '/preview/' : `/preview${clean}`;
}

export function DevelopPage() {
  const [statusData, setStatusData] = useState<DevelopStatusResponse | null>(null);
  const [modelsData, setModelsData] = useState<DevelopModelsResponse | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [messages, setMessages] = useState<DevelopMessageItem[]>([]);
  const [diffData, setDiffData] = useState<DevelopDiffResponse | null>(null);
  const [promptText, setPromptText] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeRightTab, setActiveRightTab] = useState<'preview' | 'diff'>('preview');
  const [mobilePane, setMobilePane] = useState<'chat' | 'preview' | 'diff'>('chat');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewPath, setPreviewPath] = useState<string>('/');
  const [previewCookieReady, setPreviewCookieReady] = useState(false);
  const [iframeRefreshKey, setIframeRefreshKey] = useState(1);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [showDeployModal, setShowDeployModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [activeDeployLog, setActiveDeployLog] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const workspaceStatus: DevelopWorkspaceStatus = statusData?.workspace.status || 'idle';
  const isBusy = workspaceStatus !== 'idle';
  const normalizedPath = useMemo(() => normalizePreviewPath(previewPath), [previewPath]);
  const previewFullUrl = useMemo(() => toPreviewUrl(normalizedPath), [normalizedPath]);
  const iframeSrc = useMemo(() => {
    const sep = previewFullUrl.includes('?') ? '&' : '?';
    return `${previewFullUrl}${sep}_pv=${iframeRefreshKey}`;
  }, [previewFullUrl, iframeRefreshKey]);

  const ensurePreviewCookie = useCallback(async (targetPath = '/preview/') => {
    try {
      const session = await developApi.createPreviewSession(targetPath);
      setPreviewCookieReady(true);
      return session;
    } catch {
      return null;
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    try {
      const [statusRes, messagesRes, modelsRes] = await Promise.all([
        developApi.getStatus(),
        developApi.getMessages(),
        developApi.getModels(),
      ]);
      setStatusData(statusRes);
      setMessages(messagesRes);
      setModelsData(modelsRes);
      setSelectedModel((prev) => {
        if (prev) return prev;
        if (statusRes.workspace.selected_model) return statusRes.workspace.selected_model;
        return modelsRes.models[0]?.id || '';
      });
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'خطا در دریافت وضعیت استودیو توسعه.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDiff = useCallback(async () => {
    try {
      const diff = await developApi.getDiff();
      setDiffData(diff);
    } catch {
      // ignore transient diff errors
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
    void ensurePreviewCookie('/preview/');
  }, [loadInitialData, ensurePreviewCookie]);

  useEffect(() => {
    if (activeRightTab === 'diff' || mobilePane === 'diff') {
      void loadDiff();
    }
  }, [activeRightTab, mobilePane, loadDiff]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, messages[messages.length - 1]?.content]);

  useEffect(() => {
    const ws = createReconnectingWebSocket('/ws/develop/', {
      onMessage: (event) => {
        const type = String(event.type || '');
        if (type === 'workspace_status') {
          const nextStatus = event.status as DevelopWorkspaceStatus;
          setStatusData((prev) =>
            prev ? { ...prev, workspace: { ...prev.workspace, status: nextStatus } } : prev
          );
          return;
        }

        if (type === 'token_delta') {
          const msgId = Number(event.message_id);
          const delta = String(event.delta || '');
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, content: `${m.content}${delta}` } : m))
          );
          return;
        }

        if (type === 'step_update') {
          const msgId = Number(event.message_id);
          const steps = (event.steps as DevelopStepItem[]) || [];
          setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, steps } : m)));
          setExpandedSteps((prev) => ({ ...prev, [msgId]: true }));
          return;
        }

        if (type === 'message_done') {
          const msgId = Number(event.message_id);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    content: String(event.content ?? m.content),
                    preview_url: String(event.preview_url ?? m.preview_url),
                    changed_files:
                      (event.changed_files as DevelopMessageItem['changed_files']) ?? m.changed_files,
                    steps: (event.steps as DevelopStepItem[]) ?? m.steps,
                    duration_seconds:
                      typeof event.duration_seconds === 'number'
                        ? event.duration_seconds
                        : m.duration_seconds,
                    status: (event.message_status as DevelopMessageItem['status']) || 'done',
                  }
                : m
            )
          );
          void ensurePreviewCookie(previewFullUrl).then(() => {
            setIframeRefreshKey((k) => k + 1);
          });
          void loadInitialData();
          return;
        }

        if (type === 'preview_ready') {
          void ensurePreviewCookie(previewFullUrl).then(() => {
            setIframeRefreshKey((k) => k + 1);
          });
          void loadInitialData();
          return;
        }

        if (type === 'deploy_update') {
          if (typeof event.log === 'string') {
            setActiveDeployLog(event.log);
          }
          if (event.status === 'succeeded' || event.status === 'failed') {
            setTimeout(() => {
              void loadInitialData();
              setIframeRefreshKey((k) => k + 1);
            }, 1800);
          }
        }
      },
    });

    return () => ws.close();
  }, [loadInitialData, ensurePreviewCookie, previewFullUrl]);

  useEffect(() => {
    if (!isBusy) return;
    const timer = window.setInterval(() => {
      void loadInitialData();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isBusy, loadInitialData]);

  async function handleSendPrompt(customPrompt?: string) {
    const text = (customPrompt ?? promptText).trim();
    if (!text || isBusy || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await developApi.sendPrompt(text, { model: selectedModel });
      if (!customPrompt) setPromptText('');
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      setExpandedSteps((prev) => ({ ...prev, [res.assistant_message.id]: true }));
      setStatusData((prev) =>
        prev ? { ...prev, workspace: { ...prev.workspace, status: 'running_agent' } } : prev
      );
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'ارسال پرامپت با خطا مواجه شد.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendPrompt();
    }
  }

  async function handleCancel() {
    try {
      await developApi.cancelPrompt();
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'خطا در توقف عملیات.'));
    }
  }

  async function handleNewSession() {
    if (isBusy) return;
    try {
      const res = await developApi.startNewSession();
      setMessages((prev) => [...prev, res.message]);
      await loadInitialData();
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'خطا در شروع گفتگوی جدید.'));
    }
  }

  async function handleRebuildPreview() {
    if (isBusy) return;
    setErrorMsg(null);
    try {
      await developApi.rebuildPreview();
      await loadInitialData();
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'خطا در بازسازی پیش‌نمایش.'));
    }
  }

  async function handleResetPreview() {
    if (isBusy) return;
    if (!window.confirm('تمام تغییرات منتشرنشده در پیش‌نمایش پاک می‌شوند. ادامه می‌دهید؟')) {
      return;
    }
    setErrorMsg(null);
    try {
      await developApi.resetPreview();
      await loadInitialData();
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'خطا در بازنشانی پیش‌نمایش.'));
    }
  }

  async function handleConfirmDeploy() {
    setErrorMsg(null);
    setActiveDeployLog('در حال آماده‌سازی انتشار نهایی...');
    try {
      const dep = await developApi.deploy();
      setShowDeployModal(false);
      setActiveDeployLog(dep.log || 'انتشار در حال اجراست...');
      await loadInitialData();
    } catch (err) {
      setActiveDeployLog(null);
      setErrorMsg(extractApiErrorMessage(err, 'شروع عملیات Deploy با خطا مواجه شد.'));
    }
  }

  async function handleRollback(dep: DevelopDeploymentItem) {
    const target = dep.previous_commit || dep.target_commit;
    if (!target) return;
    if (
      !window.confirm(
        `آیا مطمئن هستید که نسخه سایت به commit ${target.slice(0, 7)} بازگردانده شود؟`
      )
    ) {
      return;
    }
    setErrorMsg(null);
    setShowHistoryModal(false);
    setActiveDeployLog(`در حال بازگشت نسخه به ${target.slice(0, 7)}...`);
    try {
      await developApi.rollback({ deployment_id: dep.id });
      await loadInitialData();
    } catch (err) {
      setActiveDeployLog(null);
      setErrorMsg(extractApiErrorMessage(err, 'بازگشت نسخه با خطا مواجه شد.'));
    }
  }

  async function focusLivePreview(targetPath?: string) {
    const nextPath = normalizePreviewPath(targetPath || previewPath);
    const fullUrl = toPreviewUrl(nextPath);
    setPreviewPath(nextPath);
    await ensurePreviewCookie(fullUrl);
    setActiveRightTab('preview');
    setMobilePane('preview');
    setIframeRefreshKey((k) => k + 1);
  }

  async function openPreviewInNewTab(targetPath?: string) {
    const nextPath = normalizePreviewPath(targetPath || previewPath);
    const fullUrl = toPreviewUrl(nextPath);
    const session = await ensurePreviewCookie(fullUrl);
    const url = session?.preview_url || fullUrl;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleExitPreviewCookie() {
    await developApi.exitPreviewSession();
    setPreviewCookieReady(false);
    setIframeRefreshKey((k) => k + 1);
  }

  if (loading) {
    return (
      <div className="page-shell">
        <div className="auth-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال آماده‌سازی استودیو توسعه (/develop)...</p>
        </div>
      </div>
    );
  }

  const changedFiles = statusData?.changed_files || [];
  const mainCommitShort = statusData?.main_commit?.short_sha || '---';

  return (
    <div className="dev-studio">
      <header className="dev-header">
        <div className="dev-header-brand">
          <Link to="/dashboard" className="dev-back-link">
            <ArrowRight size={15} />
            داشبورد
          </Link>
          <div className="dev-title-group">
            <h1>
              <Sparkles size={18} color="#2563eb" />
              استودیو توسعه زنده (/develop)
            </h1>
            <p className="dev-subtitle">
              تغییر کد با Antigravity، تست زنده در محیط ایزوله /preview/ و انتشار نهایی
            </p>
          </div>
          <div className="dev-badges">
            <span className={`dev-pill ${isBusy ? 'dev-pill--busy' : 'dev-pill--ok'}`}>
              {isBusy && <Loader2 size={13} className="dev-spin" />}
              {STATUS_LABELS[workspaceStatus]}
            </span>
            <span
              className={`dev-pill ${
                statusData?.preview_healthy ? 'dev-pill--ok' : 'dev-pill--warn'
              }`}
            >
              {statusData?.preview_healthy ? 'پیش‌نمایش آنلاین' : 'پیش‌نمایش خاموش'}
            </span>
            <span className={`dev-pill ${previewCookieReady ? 'dev-pill--ok' : ''}`}>
              {previewCookieReady ? 'کوکی پیش‌نمایش فعال' : 'حالت عادی'}
            </span>
            <span className="dev-pill">
              <GitBranch size={13} />
              main: {mainCommitShort}
            </span>
            {changedFiles.length > 0 && (
              <span className="dev-pill dev-pill--warn">
                {changedFiles.length} فایل آماده انتشار
              </span>
            )}
          </div>
        </div>

        <div className="dev-actions">
          <button
            type="button"
            className="dev-btn"
            onClick={handleRebuildPreview}
            disabled={isBusy}
            title="بازسازی و ری‌استارت محیط پیش‌نمایش"
          >
            <RefreshCw size={15} />
            بیلد پیش‌نمایش
          </button>
          <button
            type="button"
            className="dev-btn"
            onClick={handleResetPreview}
            disabled={isBusy || changedFiles.length === 0}
            title="حذف تغییرات منتشرنشده پیش‌نمایش"
          >
            <RotateCcw size={15} />
            بازنشانی
          </button>
          {previewCookieReady && (
            <button
              type="button"
              className="dev-btn"
              onClick={() => void handleExitPreviewCookie()}
              title="پاک کردن کوکی پیش‌نمایش و بازگشت به نسخه اصلی"
            >
              <LogOut size={15} />
              خروج از پیش‌نمایش
            </button>
          )}
          <button type="button" className="dev-btn" onClick={() => setShowHistoryModal(true)}>
            <History size={15} />
            تاریخچه / Rollback
          </button>
          <button
            type="button"
            className="dev-btn dev-btn--deploy"
            disabled={isBusy || changedFiles.length === 0}
            onClick={() => setShowDeployModal(true)}
          >
            <Rocket size={15} />
            انتشار نهایی (Deploy)
          </button>
        </div>
      </header>

      {statusData && !statusData.agy_available && (
        <div className="dev-alert-bar dev-alert-bar--error">
          <span>
            <AlertTriangle size={15} style={{ verticalAlign: 'middle', marginLeft: 6 }} />
            {statusData.agy_error || 'Antigravity CLI روی سرور یافت نشد.'}
          </span>
        </div>
      )}

      {modelsData && !modelsData.signed_in && modelsData.error && (
        <div className="dev-alert-bar dev-alert-bar--error">
          <span>
            <AlertTriangle size={15} style={{ verticalAlign: 'middle', marginLeft: 6 }} />
            {modelsData.error}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="dev-alert-bar dev-alert-bar--error">
          <span>{errorMsg}</span>
          <button type="button" className="dev-btn" onClick={() => setErrorMsg(null)}>
            بستن
          </button>
        </div>
      )}

      {activeDeployLog && (
        <div className="dev-alert-bar dev-alert-bar--info">
          <div style={{ flex: 1 }}>
            <strong>وضعیت انتشار:</strong>
            <pre
              className="dev-diff-code"
              style={{ marginTop: 6, maxHeight: 140, overflowY: 'auto' }}
            >
              {activeDeployLog}
            </pre>
          </div>
          {!isBusy && (
            <button type="button" className="dev-btn" onClick={() => setActiveDeployLog(null)}>
              بستن
            </button>
          )}
        </div>
      )}

      <div className="dev-mobile-tabs">
        <button
          type="button"
          className={`dev-tab-btn ${mobilePane === 'chat' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('chat')}
        >
          چت با Antigravity
        </button>
        <button
          type="button"
          className={`dev-tab-btn ${mobilePane === 'preview' ? 'is-active' : ''}`}
          onClick={() => {
            setMobilePane('preview');
            setActiveRightTab('preview');
          }}
        >
          پیش‌نمایش زنده
        </button>
        <button
          type="button"
          className={`dev-tab-btn ${mobilePane === 'diff' ? 'is-active' : ''}`}
          onClick={() => {
            setMobilePane('diff');
            setActiveRightTab('diff');
          }}
        >
          تغییرات ({changedFiles.length})
        </button>
      </div>

      <main className="dev-workspace">
        <section className={`dev-chat-pane ${mobilePane === 'chat' ? 'is-mobile-active' : ''}`}>
          <div className="dev-chat-toolbar">
            <span>
              {statusData?.workspace.agy_conversation_id
                ? `جلسه: ${statusData.workspace.agy_conversation_id.slice(0, 8)}...`
                : 'جلسه جدید Antigravity'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              {modelsData && modelsData.models.length > 0 && (
                <select
                  aria-label="انتخاب مدل Antigravity"
                  className="dev-model-select"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  disabled={isBusy}
                >
                  {modelsData.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="dev-btn"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
                onClick={handleNewSession}
                disabled={isBusy}
              >
                <Plus size={14} />
                گفتگوی جدید
              </button>
            </div>
          </div>

          <div className="dev-messages">
            {messages.length === 0 ? (
              <div className="dev-empty-state">
                <h3>هر تغییری در سایت می‌خواهید بنویسید</h3>
                <p>
                  پرامپت شما به Antigravity در محیط ایزوله پیش‌نمایش ارسال می‌شود. پس از اعمال
                  تغییرات، فقط برای شما با کوکی پیش‌نمایش روی همین دامنه و پورت قابل تست است و در
                  صورت تایید می‌توانید نسخه نهایی را Deploy کنید.
                </p>
                <div className="dev-example-prompts">
                  {EXAMPLE_PROMPTS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      className="dev-example-btn"
                      onClick={() => setPromptText(example)}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const hasSteps = Array.isArray(msg.steps) && msg.steps.length > 0;
                const isExpanded = Boolean(expandedSteps[msg.id]);

                return (
                  <div key={msg.id} className={`dev-msg dev-msg--${msg.role}`}>
                    {msg.role === 'assistant' && hasSteps && (
                      <div className="dev-steps-box">
                        <button
                          type="button"
                          className="dev-steps-toggle"
                          onClick={() =>
                            setExpandedSteps((prev) => ({
                              ...prev,
                              [msg.id]: !isExpanded,
                            }))
                          }
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <Terminal size={13} />
                            مراحل اجرای ایجنت و بیلد ({msg.steps.length})
                          </span>
                          <span>{isExpanded ? 'بستن' : 'نمایش'}</span>
                        </button>
                        {isExpanded && (
                          <div className="dev-steps-list">
                            {msg.steps.map((step) => (
                              <div key={step.id} className="dev-step-row">
                                {step.state === 'active' ? (
                                  <Loader2 size={14} className="dev-spin" color="#2563eb" />
                                ) : step.state === 'error' ? (
                                  <XCircle size={14} color="#dc2626" />
                                ) : (
                                  <CheckCircle2 size={14} color="#16a34a" />
                                )}
                                <div>
                                  <strong>{step.title}</strong>
                                  {step.detail && (
                                    <div className="dev-step-detail">{step.detail}</div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="dev-msg-bubble">
                      {msg.role === 'assistant' ? (
                        msg.content ? (
                          <DevelopMarkdown content={msg.content} />
                        ) : msg.status === 'streaming' ? (
                          'در حال پردازش...'
                        ) : (
                          ''
                        )
                      ) : (
                        msg.content || (msg.status === 'streaming' ? 'در حال پردازش...' : '')
                      )}
                    </div>

                    {msg.role === 'assistant' &&
                      (msg.preview_url || (msg.changed_files && msg.changed_files.length > 0)) && (
                        <div className="dev-msg-footer">
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="dev-preview-cta"
                              onClick={() => void focusLivePreview(msg.preview_url || '/')}
                            >
                              <Monitor size={14} />
                              مشاهده و تست پیش‌نمایش زنده
                            </button>
                            <button
                              type="button"
                              className="dev-preview-cta"
                              onClick={() => void openPreviewInNewTab(msg.preview_url || '/preview/')}
                            >
                              <ExternalLink size={13} />
                              باز کردن در تب جدید
                            </button>
                          </div>
                          {msg.changed_files && msg.changed_files.length > 0 && (
                            <div className="dev-file-chips">
                              {msg.changed_files.slice(0, 6).map((f) => (
                                <span key={f.path} className="dev-file-chip">
                                  {f.status}: {f.path}
                                </span>
                              ))}
                              {msg.changed_files.length > 6 && (
                                <span className="dev-file-chip">
                                  +{msg.changed_files.length - 6} فایل دیگر
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="dev-composer">
            <textarea
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="تغییر مورد نظر خود را بنویسید... (مثلاً: رنگ دکمه‌ها را تغییر بده یا یک فیلد جدید به فرم اضافه کن)"
              disabled={isBusy}
            />
            <div className="dev-composer-actions">
              <span className="dev-composer-hint">
                Enter برای ارسال • Shift+Enter برای خط جدید
              </span>
              {workspaceStatus === 'running_agent' ? (
                <button type="button" className="dev-btn dev-btn--danger" onClick={handleCancel}>
                  <Square size={14} />
                  توقف اجرا
                </button>
              ) : (
                <button
                  type="button"
                  className="dev-btn dev-btn--primary"
                  disabled={!promptText.trim() || isBusy || isSubmitting}
                  onClick={() => void handleSendPrompt()}
                >
                  <Send size={14} />
                  ارسال به Antigravity
                </button>
              )}
            </div>
          </div>
        </section>

        <section
          className={`dev-preview-pane ${
            mobilePane === 'preview' || mobilePane === 'diff' ? 'is-mobile-active' : ''
          }`}
        >
          <div className="dev-preview-toolbar">
            <div className="dev-preview-tabs">
              <button
                type="button"
                className={`dev-tab-btn ${activeRightTab === 'preview' ? 'is-active' : ''}`}
                onClick={() => setActiveRightTab('preview')}
              >
                <Monitor size={14} style={{ verticalAlign: 'middle', marginLeft: 4 }} />
                پیش‌نمایش زنده
              </button>
              <button
                type="button"
                className={`dev-tab-btn ${activeRightTab === 'diff' ? 'is-active' : ''}`}
                onClick={() => setActiveRightTab('diff')}
              >
                <Code2 size={14} style={{ verticalAlign: 'middle', marginLeft: 4 }} />
                فایل‌های تغییریافته ({changedFiles.length})
              </button>
            </div>

            <input
              type="text"
              aria-label="مسیر صفحه پیش‌نمایش"
              className="dev-preview-path-input"
              value={previewPath}
              onChange={(e) => setPreviewPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void focusLivePreview(previewPath);
                }
              }}
              placeholder="/ یا /login یا /dashboard"
            />

            <div className="dev-actions">
              <button
                type="button"
                className="dev-btn"
                onClick={() =>
                  setPreviewViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'))
                }
                title="تغییر نمای دسکتاپ / موبایل"
              >
                {previewViewport === 'desktop' ? <Smartphone size={14} /> : <Monitor size={14} />}
              </button>
              <button
                type="button"
                className="dev-btn"
                onClick={() => void focusLivePreview(previewPath)}
                title="بارگذاری مجدد پیش‌نمایش"
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="dev-btn"
                onClick={() => void openPreviewInNewTab(previewPath)}
                title="باز کردن پیش‌نمایش در تب جدید"
              >
                <ExternalLink size={14} />
                تب جدید
              </button>
            </div>
          </div>

          {activeRightTab === 'preview' ? (
            <div className="dev-iframe-wrap">
              {previewCookieReady ? (
                <iframe
                  key={iframeRefreshKey}
                  title="Live Preview"
                  src={iframeSrc}
                  className={`dev-iframe-frame ${previewViewport === 'mobile' ? 'is-mobile' : ''}`}
                />
              ) : (
                <div className="dev-empty-state">
                  <p>کوکی پیش‌نمایش غیرفعال است.</p>
                  <button
                    type="button"
                    className="dev-btn dev-btn--primary"
                    onClick={() => void focusLivePreview(previewPath)}
                  >
                    فعال‌سازی پیش‌نمایش زنده
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="dev-diff-panel">
              <div className="dev-card">
                <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}>
                  فایل‌های تغییریافته نسبت به نسخه اصلی ({changedFiles.length})
                </h3>
                {changedFiles.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                    هنوز هیچ تغییری در پیش‌نمایش نسبت به شاخه اصلی وجود ندارد.
                  </p>
                ) : (
                  <div className="dev-file-chips">
                    {changedFiles.map((file) => (
                      <span key={file.path} className="dev-file-chip">
                        [{file.status}] {file.path} ({file.scope})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {diffData?.patch && (
                <div className="dev-card">
                  <h4 style={{ marginTop: 0, fontSize: '0.9rem' }}>جزئیات تغییرات (Git Diff)</h4>
                  <pre className="dev-diff-code">{diffData.patch}</pre>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {showDeployModal && (
        <div className="dev-modal-backdrop" role="dialog" aria-modal="true">
          <div className="dev-modal">
            <h3>تایید انتشار نهایی روی سایت اصلی (Deploy)</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              ابتدا بیلد TypeScript و بررسی‌های جنگو روی پیش‌نمایش اجرا می‌شوند، سپس تغییرات زیر روی
              شاخه اصلی <code>main</code> اعمال و سرویس اصلی پیشکار ری‌استارت خواهد شد:
            </p>
            <div className="dev-file-chips">
              {changedFiles.map((f) => (
                <span key={f.path} className="dev-file-chip">
                  {f.status}: {f.path}
                </span>
              ))}
            </div>
            {statusData?.diff_stat && <pre className="dev-diff-code">{statusData.diff_stat}</pre>}
            <div className="dev-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="dev-btn"
                onClick={() => setShowDeployModal(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="dev-btn dev-btn--deploy"
                onClick={() => void handleConfirmDeploy()}
              >
                <Rocket size={15} />
                تایید و انتشار نسخه نهایی
              </button>
            </div>
          </div>
        </div>
      )}

      {showHistoryModal && (
        <div className="dev-modal-backdrop" role="dialog" aria-modal="true">
          <div className="dev-modal">
            <h3>تاریخچه انتشارها و بازگشت نسخه (Rollback)</h3>
            {(statusData?.deployments || []).length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                هنوز هیچ انتشاری از طریق /develop ثبت نشده است.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {statusData?.deployments.map((dep) => (
                  <div key={dep.id} className="dev-deploy-row">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                        {dep.action === 'deploy' ? '🚀 انتشار' : '↩️ بازگشت'} •{' '}
                        <code>{(dep.target_commit || dep.previous_commit || '').slice(0, 7)}</code>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        وضعیت: {dep.status} | توسط: {dep.triggered_by_username || 'سیستم'} | قبلی:{' '}
                        <code>{(dep.previous_commit || '').slice(0, 7)}</code>
                      </div>
                      {dep.summary && (
                        <div style={{ fontSize: '0.78rem', marginTop: 2 }}>{dep.summary}</div>
                      )}
                    </div>
                    {dep.previous_commit && (
                      <button
                        type="button"
                        className="dev-btn"
                        disabled={isBusy}
                        onClick={() => void handleRollback(dep)}
                      >
                        <RotateCcw size={14} />
                        بازگشت به {dep.previous_commit.slice(0, 7)}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="dev-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="dev-btn"
                onClick={() => setShowHistoryModal(false)}
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
