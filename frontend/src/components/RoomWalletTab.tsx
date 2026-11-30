import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  ShieldCheck,
  Wallet as WalletIcon,
  X,
  XCircle,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { formatTomanAmount, paymentsApi } from '../api/paymentsApi';
import { PaymentRequestKind, RoomWalletStatusResponse } from '../api/types';

interface RoomWalletTabProps {
  roomId: number;
  onDataChanged?: () => void;
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function normalizeDigits(val: string): string {
  return val
    .trim()
    .split('')
    .map((ch) => {
      const p = PERSIAN_DIGITS.indexOf(ch);
      if (p !== -1) return String(p);
      const a = ARABIC_DIGITS.indexOf(ch);
      if (a !== -1) return String(a);
      return ch;
    })
    .join('');
}

export function RoomWalletTab({ roomId, onDataChanged }: RoomWalletTabProps) {
  const navigate = useNavigate();
  const [data, setData] = useState<RoomWalletStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Worker payment request form
  const [reqKind, setReqKind] = useState<PaymentRequestKind>('deposit');
  const [reqAmount, setReqAmount] = useState('');

  // Dispute modal
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeDesc, setDisputeDesc] = useState('');

  // Irreversible action confirm dialog
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadRoomWallet = useCallback(async () => {
    try {
      const res = await paymentsApi.getRoomWallet(roomId);
      setData(res);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت وضعیت مالی اتاق با خطا مواجه شد.'));
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void loadRoomWallet();
  }, [loadRoomWallet]);

  const runAction = async (fn: () => Promise<void>) => {
    setActing(true);
    setError(null);
    try {
      await fn();
      await loadRoomWallet();
      onDataChanged?.();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'انجام عملیات مالی با خطا مواجه شد.'));
    } finally {
      setActing(false);
    }
  };

  const handleRequestPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = normalizeDigits(reqAmount).replace(/[^\d]/g, '');
    const parsed = Number(digits);
    if (!Number.isInteger(parsed) || parsed < 1000) {
      setError('مبلغ باید حداقل ۱٬۰۰۰ تومان (عدد صحیح) باشد.');
      return;
    }
    await runAction(async () => {
      await paymentsApi.createPaymentRequest(roomId, reqKind, parsed);
      setReqAmount('');
    });
  };

  const handleTopupAndReturn = async (missingAmount: number) => {
    await runAction(async () => {
      const topup = await paymentsApi.startTopup(Math.max(1000, missingAmount), roomId);
      if (topup.gateway_url.startsWith('/')) {
        navigate(topup.gateway_url);
      } else {
        window.location.href = topup.gateway_url;
      }
    });
  };

  const handleOpenDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeReason.trim() || !disputeDesc.trim()) {
      setError('دلیل و توضیحات اختلاف الزامی است.');
      return;
    }
    await runAction(async () => {
      await paymentsApi.openDispute(roomId, disputeReason.trim(), disputeDesc.trim());
      setDisputeOpen(false);
      setDisputeReason('');
      setDisputeDesc('');
    });
  };

  if (loading && !data) {
    return (
      <div className="loading-card" style={{ margin: 'auto' }}>
        <div className="spinner" />
        <p>در حال بارگذاری کیف پول اتاق...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ padding: '1rem' }}>
        {error && <div className="alert alert-error">{error}</div>}
      </div>
    );
  }

  const isEmployer = data.my_role === 'employer';
  const isWorker = data.my_role === 'worker';
  const isActive = data.room_status === 'active';

  const activeDepositPr = data.payment_requests.find(
    (p) => p.kind === 'deposit' && ['requested', 'funded', 'released', 'disputed'].includes(p.status)
  );
  const activeFinalPr = data.payment_requests.find(
    (p) => p.kind === 'final' && ['requested', 'funded', 'released', 'disputed'].includes(p.status)
  );
  const fundedDepositCovered = data.payment_requests
    .filter((p) => p.kind === 'deposit' && ['funded', 'released', 'disputed'].includes(p.status))
    .reduce((sum, p) => sum + p.funded_amount, 0);

  const hasWorkStarted = Boolean(
    data.worker_arrived_at ||
      data.arrival_confirmed_at ||
      data.worker_marked_done_at ||
      data.payment_requests.some((p) => p.status === 'released')
  );

  const canWorkerRequestDeposit = isWorker && isActive && !data.has_open_dispute && !activeDepositPr;
  const canWorkerRequestFinal =
    isWorker &&
    isActive &&
    !data.has_open_dispute &&
    (!activeFinalPr || activeFinalPr.status === 'requested');

  return (
    <div className="room-wallet-panel">
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="room-escrow-grid">
        <div className="room-escrow-stat is-primary">
          <span>موجودی امانی اتاق</span>
          <strong>{formatTomanAmount(data.escrow_balance)}</strong>
        </div>
        <div className="room-escrow-stat">
          <span>بیعانه</span>
          <strong>
            {data.deposit_requested_amount
              ? formatTomanAmount(data.deposit_requested_amount)
              : 'تعیین نشده'}
          </strong>
        </div>
        <div className="room-escrow-stat">
          <span>مبلغ توافقی کل</span>
          <strong>
            {data.agreed_amount ? formatTomanAmount(data.agreed_amount) : 'تعیین نشده'}
          </strong>
        </div>
        <div className="room-escrow-stat">
          <span>موجودی کیف پول من</span>
          <strong>{formatTomanAmount(data.my_wallet_balance)}</strong>
        </div>
      </div>

      {data.has_open_dispute && (
        <div className="alert alert-error" style={{ marginBottom: 0 }}>
          <strong>اختلاف باز ثبت شده است:</strong> مبالغ امانی تا تصمیم نهایی پشتیبانی/ادمین مسدود
          است. می‌توانید از تب گفتگو پیام بدهید.
        </div>
      )}

      {/* State Machine Actions */}
      {isActive && !data.has_open_dispute && (
        <div className="section-box" style={{ margin: 0 }}>
          <h3 className="section-title">عملیات مجاز در این مرحله</h3>

          <div className="room-actions-stack">
            {/* Worker: Arrive / Mark Done */}
            {isWorker && !data.worker_arrived_at && (
              <button
                type="button"
                className="btn-secondary"
                disabled={acting}
                onClick={() => void runAction(() => paymentsApi.markArrived(roomId))}
              >
                <CheckCircle2 size={16} />
                <span>اعلام حضور و آمادگی شروع کار</span>
              </button>
            )}

            {isWorker && !data.worker_marked_done_at && (
              <button
                type="button"
                className="btn-primary"
                disabled={acting}
                onClick={() => void runAction(() => paymentsApi.markDone(roomId))}
              >
                <CheckCircle2 size={16} />
                <span>اعلام اتمام کار</span>
              </button>
            )}

            {/* Employer: Confirm Arrival (Releases Deposit) */}
            {isEmployer && data.worker_arrived_at && !data.arrival_confirmed_at && (
              <button
                type="button"
                className="btn-primary"
                disabled={acting}
                onClick={() =>
                  setConfirmAction({
                    title: 'تایید حضور و آزادسازی بیعانه',
                    message: activeDepositPr?.status === 'funded'
                      ? `آیا حضور نیروی کار را تایید می‌کنید؟ مبلغ بیعانه (${formatTomanAmount(
                          activeDepositPr.funded_amount
                        )}) فوراً به کیف پول نیرو واریز می‌شود.`
                      : 'آیا حضور نیروی کار را تایید می‌کنید؟',
                    onConfirm: async () => {
                      await paymentsApi.confirmArrival(roomId);
                    },
                  })
                }
              >
                <ShieldCheck size={16} />
                <span>تایید حضور و آزادسازی بیعانه</span>
              </button>
            )}

            {/* Employer: Release Final Payment */}
            {isEmployer && data.worker_marked_done_at && activeFinalPr?.status === 'funded' && (
              <button
                type="button"
                className="btn-primary"
                disabled={acting}
                onClick={() =>
                  setConfirmAction({
                    title: 'تایید نهایی و آزادسازی وجه',
                    message: `با تایید اتمام کار، مبلغ امانی (${formatTomanAmount(
                      data.escrow_balance
                    )}) پس از کسر ${data.platform_fee_percent}٪ کمیسیون به نیروی کار پرداخت و اتاق تکمیل می‌شود. این عملیات برگشت‌ناپذیر است.`,
                    onConfirm: async () => {
                      await paymentsApi.releaseFinal(roomId);
                    },
                  })
                }
              >
                <CheckCircle2 size={16} />
                <span>تایید اتمام و آزادسازی نهایی</span>
              </button>
            )}

            {/* Cancel before start */}
            {!hasWorkStarted && (
              <button
                type="button"
                className="btn-secondary"
                style={{ color: 'var(--danger)' }}
                disabled={acting}
                onClick={() =>
                  setConfirmAction({
                    title: 'لغو کار و بازگشت وجه امانی',
                    message:
                      data.escrow_balance > 0
                        ? `آیا مطمئن هستید؟ مبلغ ${formatTomanAmount(
                            data.escrow_balance
                          )} از حساب امانی اتاق به کیف پول کارفرما بازگردانده می‌شود و اتاق بسته خواهد شد.`
                        : 'آیا از لغو این اتاق کار مطمئن هستید؟',
                    danger: true,
                    onConfirm: async () => {
                      await paymentsApi.cancelRoom(roomId);
                    },
                  })
                }
              >
                <XCircle size={16} />
                <span>لغو کار {data.escrow_balance > 0 ? 'و بازگشت وجه' : ''}</span>
              </button>
            )}

            <button
              type="button"
              className="btn-ghost btn-sm"
              style={{ color: 'var(--warning-text)' }}
              disabled={acting}
              onClick={() => setDisputeOpen(true)}
            >
              <AlertTriangle size={15} />
              <span>ثبت اختلاف</span>
            </button>
          </div>
        </div>
      )}

      {/* Worker Form: Request Deposit or Final Amount */}
      {(canWorkerRequestDeposit || canWorkerRequestFinal) && (
        <section className="section-box" style={{ margin: 0 }}>
          <h3 className="section-title">تعیین و درخواست مبلغ توسط نیروی کار</h3>
          <form className="form-stack" onSubmit={(e) => void handleRequestPayment(e)}>
            <div className="tabs">
              {canWorkerRequestDeposit && (
                <button
                  type="button"
                  className={`tab-btn ${reqKind === 'deposit' ? 'is-active' : ''}`}
                  onClick={() => setReqKind('deposit')}
                >
                  درخواست بیعانه
                </button>
              )}
              {canWorkerRequestFinal && (
                <button
                  type="button"
                  className={`tab-btn ${reqKind === 'final' ? 'is-active' : ''}`}
                  onClick={() => setReqKind('final')}
                >
                  {activeFinalPr ? 'تغییر مبلغ توافقی نهایی' : 'تعیین مبلغ نهایی کار'}
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                dir="ltr"
                className="input"
                style={{ flex: 1, minWidth: 160 }}
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                placeholder="مبلغ به تومان (مثلاً 500000)"
              />
              <button type="submit" className="btn-primary" disabled={acting}>
                ثبت درخواست
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Payment Requests List */}
      <section className="section-box" style={{ margin: 0 }}>
        <div className="item-card-header" style={{ marginBottom: '0.6rem' }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            درخواست‌های پرداخت اتاق
          </h3>
          <Link to="/wallet" className="field-hint" style={{ fontWeight: 700 }}>
            رفتن به کیف پول من
          </Link>
        </div>

        {data.payment_requests.length === 0 ? (
          <p className="field-hint" style={{ margin: 0 }}>
            هنوز درخواست بیعانه یا مبلغ نهایی ثبت نشده است.
          </p>
        ) : (
          <div className="list-stack">
            {data.payment_requests.map((pr) => {
              const payable =
                pr.kind === 'deposit'
                  ? pr.amount
                  : Math.max(0, pr.amount - fundedDepositCovered);
              const missingBalance = Math.max(0, payable - data.my_wallet_balance);

              return (
                <div key={pr.id} className="room-pr-card">
                  <div className="item-card-header">
                    <div>
                      <strong>
                        {pr.kind_label} — {formatTomanAmount(pr.amount)}
                      </strong>
                      {pr.kind === 'final' && fundedDepositCovered > 0 && pr.status === 'requested' && (
                        <div className="field-hint">
                          قابل پرداخت پس از کسر بیعانه: {formatTomanAmount(payable)}
                        </div>
                      )}
                    </div>
                    <span
                      className={`pill ${
                        pr.status === 'released'
                          ? 'pill-success'
                          : pr.status === 'funded'
                            ? 'pill-info'
                            : pr.status === 'disputed'
                              ? 'pill-danger'
                              : pr.status === 'cancelled'
                                ? 'pill-muted'
                                : 'pill-warning'
                      }`}
                    >
                      {pr.status_label}
                    </span>
                  </div>

                  {isEmployer && isActive && pr.status === 'requested' && !data.has_open_dispute && (
                    <div className="room-pr-actions">
                      {!pr.accepted_by_employer && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={acting}
                          onClick={() =>
                            void runAction(() => paymentsApi.acceptPaymentRequest(pr.id).then(() => {}))
                          }
                        >
                          قبول مبلغ
                        </button>
                      )}

                      {missingBalance === 0 ? (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={acting}
                          onClick={() =>
                            void runAction(() => paymentsApi.fundPaymentRequest(pr.id).then(() => {}))
                          }
                        >
                          <WalletIcon size={14} />
                          <span>واریز {formatTomanAmount(payable)} به حساب امانی</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={acting}
                          onClick={() => void handleTopupAndReturn(missingBalance)}
                        >
                          <CreditCard size={14} />
                          <span>شارژ {formatTomanAmount(missingBalance)} از درگاه</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Workflow Status Timeline */}
      <div className="room-workflow-hints">
        <span>
          <Clock size={13} /> وضعیت حضور:{' '}
          {data.arrival_confirmed_at
            ? 'تایید شده ✓'
            : data.worker_arrived_at
              ? 'اعلام حضور توسط نیرو (در انتظار تایید کارفرما)'
              : 'هنوز اعلام نشده'}
        </span>
        <span>
          <Lock size={13} /> وضعیت انجام کار:{' '}
          {data.room_status === 'completed'
            ? 'تکمیل و تسویه شده ✓'
            : data.worker_marked_done_at
              ? 'نیرو اتمام کار را اعلام کرده (آزادسازی خودکار تا ۷۲ ساعت)'
              : 'در حال انجام'}
        </span>
      </div>

      {/* Confirm Irreversible Dialog */}
      {confirmAction && (
        <div
          className="sheet-backdrop"
          onClick={() => !acting && setConfirmAction(null)}
          role="presentation"
        >
          <div
            className="sheet-modal sheet-modal--compact"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="sheet-modal-header">
              <h3 className="sheet-modal-title">{confirmAction.title}</h3>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setConfirmAction(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ marginTop: 0, lineHeight: 1.7 }}>{confirmAction.message}</p>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button
                type="button"
                className="btn-primary"
                style={{
                  flex: 1,
                  ...(confirmAction.danger ? { background: 'var(--danger)' } : {}),
                }}
                disabled={acting}
                onClick={() =>
                  void runAction(async () => {
                    await confirmAction.onConfirm();
                    setConfirmAction(null);
                  })
                }
              >
                {acting ? 'در حال انجام...' : 'تایید و ادامه'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={acting}
                onClick={() => setConfirmAction(null)}
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Open Dispute Modal */}
      {disputeOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => !acting && setDisputeOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-modal sheet-modal--compact"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="sheet-modal-header">
              <div>
                <h3 className="sheet-modal-title">ثبت اختلاف</h3>
                <p className="sheet-modal-subtitle">
                  مبالغ امانی تا تصمیم نهایی پشتیبانی فریز می‌ماند و گفتگو باز است.
                </p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setDisputeOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form className="form-stack" onSubmit={(e) => void handleOpenDispute(e)}>
              <div className="field">
                <label className="field-label" htmlFor="disp-reason">
                  دلیل اختلاف *
                </label>
                <input
                  id="disp-reason"
                  className="input"
                  placeholder="مثلاً: عدم حضور در موعد مقرر / نقص در انجام کار"
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="disp-desc">
                  توضیحات کامل *
                </label>
                <textarea
                  id="disp-desc"
                  className="input textarea"
                  rows={3}
                  placeholder="شرح جزئیات برای بررسی تیم پشتیبانی..."
                  value={disputeDesc}
                  onChange={(e) => setDisputeDesc(e.target.value)}
                />
              </div>

              <button type="submit" className="btn-primary btn-full" disabled={acting}>
                {acting ? 'در حال ثبت...' : 'ثبت اختلاف و فریز وجه'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
