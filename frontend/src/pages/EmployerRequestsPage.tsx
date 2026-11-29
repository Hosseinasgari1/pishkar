import { useEffect, useState } from 'react';
import { PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { EmployerJobRequest } from '../api/types';
import { AppShell } from '../components/AppShell';
import { getWorkModeLabel, REQUEST_STATUS_META } from '../components/jobLabels';

export function EmployerRequestsPage() {
  const [requests, setRequests] = useState<EmployerJobRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    jobsApi
      .listRequests()
      .then((data) => {
        if (active) setRequests(data);
      })
      .catch((err) => {
        if (active) {
          setError(extractApiErrorMessage(err, 'بارگذاری درخواست‌ها با خطا مواجه شد.'));
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell
      title="کارهای من"
      subtitle="وضعیت جستجو و نامزدهای پذیرنده هر درخواست را مشاهده و مدیریت کنید."
      headerAction={
        <Link to="/requests/new" className="btn-primary btn-sm">
          <PlusCircle size={15} />
          <span>ثبت کار جدید</span>
        </Link>
      }
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال دریافت لیست درخواست‌ها...</p>
        </div>
      ) : requests.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
            هنوز درخواست کاری ثبت نکرده‌اید.
          </p>
          <Link to="/requests/new" className="btn-primary">
            ثبت اولین درخواست کار
          </Link>
        </div>
      ) : (
        <div className="list-stack">
          {requests.map((req) => {
            const statusMeta = REQUEST_STATUS_META[req.status];
            return (
              <Link key={req.id} to={`/requests/${req.id}`} className="item-card">
                <div className="item-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong>درخواست #{req.id} — {req.category.name}</strong>
                    {req.is_urgent && <span className="pill pill-danger">فوری</span>}
                  </div>
                  <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
                </div>

                <p className="item-card-desc">
                  {req.description.length > 140
                    ? `${req.description.slice(0, 140)}...`
                    : req.description}
                </p>

                <div className="item-card-meta">
                  <span>نحوه کار: {getWorkModeLabel(req.work_mode)}</span>
                  <span>نیروی مورد نیاز: {req.workers_needed} نفر</span>
                  <span>پذیرفته‌شده: {req.accepted_count} نفر</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
