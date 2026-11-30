import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  History,
  PlusCircle,
  Wallet as WalletIcon,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { formatTomanAmount, paymentsApi } from '../api/paymentsApi';
import { WalletOverviewResponse, WithdrawRequestItem } from '../api/types';
import { AppShell } from '../components/AppShell';

const PRESET_AMOUNTS = [100000, 300000, 500000, 1000000];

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

export function WalletPage() {
  const navigate = useNavigate();

  const [overview, setOverview] = useState<WalletOverviewResponse | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawRequestItem[]>([]);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Topup form
  const [topupAmount, setTopupAmount] = useState('500000');
  const [toppingUp, setToppingUp] = useState(false);

  // Withdrawal form
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawIban, setWithdrawIban] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<string | null>(null);

  const loadWallet = useCallback(async (targetPage = page) => {
    try {
      const [ov, wd] = await Promise.all([
        paymentsApi.getWalletOverview(targetPage, 15),
        paymentsApi.listWithdrawals(),
      ]);
      setOverview(ov);
      setWithdrawals(wd);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت اطلاعات کیف پول با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void loadWallet(page);
  }, [loadWallet, page]);

  const handleStartTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const digits = normalizeDigits(topupAmount).replace(/[^\d]/g, '');
    const parsed = Number(digits);
    if (!Number.isInteger(parsed) || parsed < 1000) {
      setError('مبلغ شارژ باید حداقل ۱٬۰۰۰ تومان (عدد صحیح) باشد.');
      return;
    }

    setToppingUp(true);
    try {
      const res = await paymentsApi.startTopup(parsed);
      if (res.gateway_url.startsWith('/')) {
        navigate(res.gateway_url);
      } else {
        window.location.href = res.gateway_url;
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'خطا در شروع تراکنش درگاه.'));
      setToppingUp(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWithdrawMsg(null);

    const digits = normalizeDigits(withdrawAmount).replace(/[^\d]/g, '');
    const parsed = Number(digits);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setError('مبلغ برداشت معتبر نیست.');
      return;
    }
    if (!withdrawIban.trim()) {
      setError('شماره شبا (IR...) را وارد کنید.');
      return;
    }

    setWithdrawing(true);
    try {
      await paymentsApi.createWithdrawal(parsed, withdrawIban.trim());
      setWithdrawAmount('');
      setWithdrawIban('');
      setWithdrawMsg('درخواست برداشت ثبت شد و پس از تایید ادمین واریز می‌شود.');
      await loadWallet(1);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'خطا در ثبت درخواست برداشت.'));
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <AppShell
      title="کیف پول و تراکنش‌ها"
      subtitle="مدیریت موجودی، شارژ امانی، دفتر کل تراکنش‌ها و برداشت وجه"
      headerAction={
        <Link to="/rooms" className="btn-secondary btn-sm">
          اتاق‌های کار
        </Link>
      }
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {withdrawMsg && (
        <div className="alert alert-success" role="status">
          {withdrawMsg}
        </div>
      )}

      {isLoading && !overview ? (
        <div className="panel-card loading-card">
          <div className="spinner" />
          <p>در حال بارگذاری کیف پول...</p>
        </div>
      ) : overview ? (
        <div className="form-stack">
          {/* Balance Hero */}
          <section className="wallet-balance-hero">
            <div className="wallet-balance-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span className="wallet-hero-icon">
                  <WalletIcon size={22} />
                </span>
                <div>
                  <span className="wallet-hero-label">موجودی قابل استفاده کیف پول</span>
                  <h2 className="wallet-hero-amount">{formatTomanAmount(overview.balance)}</h2>
                </div>
              </div>
              <span className="wallet-currency-chip">واحد: تومان</span>
            </div>
            <p className="wallet-hero-note">
              همه پرداخت‌های پروژه‌ها ابتدا در کیف پول امانی اتاق نگهداری و پس از تایید کارفرما آزاد
              می‌شوند.
            </p>
          </section>

          <div className="wallet-two-col">
            {/* Top-up Card */}
            <section className="section-box">
              <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <PlusCircle size={17} color="var(--primary)" />
                <span>شارژ کیف پول</span>
              </h3>
              <form className="form-stack" onSubmit={(e) => void handleStartTopup(e)}>
                <div className="wallet-preset-row">
                  {PRESET_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`wallet-preset-btn ${
                        Number(normalizeDigits(topupAmount)) === amt ? 'is-active' : ''
                      }`}
                      onClick={() => setTopupAmount(String(amt))}
                    >
                      {formatTomanAmount(amt)}
                    </button>
                  ))}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="topup-amount">
                    مبلغ دلخواه (تومان)
                  </label>
                  <input
                    id="topup-amount"
                    dir="ltr"
                    className="input"
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(e.target.value)}
                    placeholder="500000"
                  />
                </div>

                <button type="submit" className="btn-primary btn-full" disabled={toppingUp}>
                  <CreditCard size={16} />
                  <span>{toppingUp ? 'در حال انتقال به درگاه...' : 'پرداخت و شارژ از درگاه'}</span>
                </button>
              </form>
            </section>

            {/* Withdrawal Card */}
            <section className="section-box">
              <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Banknote size={17} color="var(--success)" />
                <span>درخواست برداشت (شبا)</span>
              </h3>
              <form className="form-stack" onSubmit={(e) => void handleWithdraw(e)}>
                <div className="field">
                  <label className="field-label" htmlFor="wd-amount">
                    مبلغ برداشت (حداقل {formatTomanAmount(overview.min_withdraw_amount)})
                  </label>
                  <input
                    id="wd-amount"
                    dir="ltr"
                    className="input"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={String(overview.min_withdraw_amount)}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="wd-iban">
                    شماره شبا بانکی (IR + ۲۴ رقم)
                  </label>
                  <input
                    id="wd-iban"
                    dir="ltr"
                    className="input"
                    value={withdrawIban}
                    onChange={(e) => setWithdrawIban(e.target.value)}
                    placeholder="IR120540102680020817909002"
                  />
                </div>

                <button type="submit" className="btn-secondary btn-full" disabled={withdrawing}>
                  {withdrawing ? 'در حال ثبت...' : 'ثبت درخواست برداشت'}
                </button>
              </form>
            </section>
          </div>

          {/* Withdrawals List */}
          {withdrawals.length > 0 && (
            <section className="section-box">
              <h3 className="section-title">درخواست‌های برداشت من</h3>
              <div className="list-stack">
                {withdrawals.map((wd) => (
                  <div key={wd.id} className="wallet-tx-row">
                    <div>
                      <strong>{formatTomanAmount(wd.amount)}</strong>
                      <div className="field-hint" dir="ltr" style={{ textAlign: 'right' }}>
                        {wd.iban_masked}
                      </div>
                      {wd.admin_note && <div className="field-hint">{wd.admin_note}</div>}
                    </div>
                    <span
                      className={`pill ${
                        wd.status === 'paid'
                          ? 'pill-success'
                          : wd.status === 'rejected'
                            ? 'pill-danger'
                            : 'pill-warning'
                      }`}
                    >
                      {wd.status_label}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Ledger Transactions */}
          <section className="section-box">
            <div className="item-card-header" style={{ marginBottom: '0.75rem' }}>
              <h3 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <History size={17} />
                <span>دفتر کل تراکنش‌ها ({overview.pagination.total_count.toLocaleString('fa-IR')})</span>
              </h3>
            </div>

            {overview.transactions.length === 0 ? (
              <p className="field-hint" style={{ margin: 0 }}>
                هنوز تراکنشی در کیف پول شما ثبت نشده است.
              </p>
            ) : (
              <>
                <div className="list-stack">
                  {overview.transactions.map((tx) => {
                    const isCredit = tx.amount > 0;
                    return (
                      <div key={tx.id} className="wallet-tx-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <span className={`tx-dir-icon ${isCredit ? 'is-in' : 'is-out'}`}>
                            {isCredit ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                          </span>
                          <div>
                            <strong>{tx.type_label}</strong>
                            <div className="field-hint">
                              {new Date(tx.created_at).toLocaleString('fa-IR')}
                              {tx.related_room_id ? ` • اتاق #${tx.related_room_id}` : ''}
                            </div>
                          </div>
                        </div>

                        <div style={{ textAlign: 'left' }}>
                          <strong className={isCredit ? 'tx-amount-in' : 'tx-amount-out'}>
                            {isCredit ? '+' : '−'}
                            {formatTomanAmount(Math.abs(tx.amount))}
                          </strong>
                          <div className="field-hint">
                            مانده: {formatTomanAmount(tx.balance_after)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(overview.pagination.has_prev || overview.pagination.has_next) && (
                  <div className="wallet-pagination">
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={!overview.pagination.has_prev}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronRight size={15} />
                      <span>قبلی</span>
                    </button>
                    <span className="field-hint">
                      صفحه {overview.pagination.page.toLocaleString('fa-IR')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={!overview.pagination.has_next}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      <span>بعدی</span>
                      <ChevronLeft size={15} />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
