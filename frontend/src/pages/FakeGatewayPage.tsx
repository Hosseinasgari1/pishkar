import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, ShieldCheck, XCircle } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { formatTomanAmount, paymentsApi } from '../api/paymentsApi';
import { GatewaySessionInfo } from '../api/types';

export function FakeGatewayPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const authority = searchParams.get('authority') || '';

  const [session, setSession] = useState<GatewaySessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    refId: string;
    amount: number;
    redirectRoomId: number | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!authority) {
        setError('شناسه پرداخت (authority) در آدرس یافت نشد.');
        setLoading(false);
        return;
      }
      try {
        const data = await paymentsApi.getFakeGatewaySession(authority);
        if (active) setSession(data);
      } catch (err) {
        if (active) setError(extractApiErrorMessage(err, 'درگاه پرداخت آزمایشی در دسترس نیست.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [authority]);

  const handleAction = async (statusChoice: 'OK' | 'CANCEL') => {
    if (!authority || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await paymentsApi.submitGatewayCallback(authority, statusChoice);
      setResult({
        success: res.success,
        refId: res.ref_id,
        amount: res.amount,
        redirectRoomId: res.redirect_room_id,
      });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'خطا در تایید پرداخت درگاه.'));
    } finally {
      setSubmitting(false);
    }
  };

  const targetDestination = result?.redirectRoomId
    ? `/rooms/${result.redirectRoomId}?tab=wallet`
    : session?.redirect_room_id
      ? `/rooms/${session.redirect_room_id}?tab=wallet`
      : '/wallet';

  return (
    <div className="page-shell">
      <div className="auth-card" style={{ maxWidth: 460 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.85rem' }}>
          <span className="brand-badge brand-badge--gradient">
            <CreditCard size={20} />
          </span>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>
              درگاه پرداخت شبیه‌ساز (FakeGateway)
            </h1>
            <span className="field-hint">شبیه‌ساز امن برای محیط تست و آزمایشی</span>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <div className="loading-card">
            <div className="spinner" />
            <p>در حال اتصال به درگاه...</p>
          </div>
        ) : result ? (
          <div className="form-stack" style={{ textAlign: 'center', paddingTop: '0.5rem' }}>
            {result.success ? (
              <div className="alert alert-success" style={{ textAlign: 'right' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem' }}>
                  <CheckCircle2 size={18} />
                  <strong>پرداخت با موفقیت تایید شد</strong>
                </div>
                <div>مبلغ شارژشده: {formatTomanAmount(result.amount)}</div>
                {result.refId && <div dir="ltr">Ref ID: {result.refId}</div>}
              </div>
            ) : (
              <div className="alert alert-error" style={{ textAlign: 'right' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <XCircle size={18} />
                  <strong>پرداخت ناموفق یا لغو شد.</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn-primary btn-full"
              onClick={() => navigate(targetDestination, { replace: true })}
            >
              بازگشت به پیشکار
            </button>
          </div>
        ) : session ? (
          <div className="form-stack">
            <div className="dashboard-summary">
              <div className="summary-row">
                <span className="summary-label">پذیرنده</span>
                <strong>پلتفرم پیشکار (حساب امانی)</strong>
              </div>
              <div className="summary-row">
                <span className="summary-label">مبلغ قابل پرداخت</span>
                <strong style={{ color: 'var(--primary)', fontSize: '1.05rem' }}>
                  {formatTomanAmount(session.amount)}
                </strong>
              </div>
              <div className="summary-row">
                <span className="summary-label">شناسه تراکنش</span>
                <strong dir="ltr">{session.authority}</strong>
              </div>
            </div>

            <div className="dev-code-box" style={{ marginBottom: 0 }}>
              <div className="dev-code-body">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <ShieldCheck size={16} />
                  <span>نتیجه شبیه‌سازی پرداخت را انتخاب کنید:</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary btn-full"
              disabled={submitting}
              onClick={() => void handleAction('OK')}
            >
              <CheckCircle2 size={17} />
              <span>{submitting ? 'در حال ثبت...' : 'پرداخت موفق'}</span>
            </button>

            <button
              type="button"
              className="btn-secondary btn-full"
              style={{ color: 'var(--danger)' }}
              disabled={submitting}
              onClick={() => void handleAction('CANCEL')}
            >
              <XCircle size={17} />
              <span>پرداخت ناموفق / انصراف</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
