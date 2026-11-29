import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  dateToJalali,
  JalaliDate,
  jalaliMonthDays,
  PERSIAN_MONTH_NAMES,
  toPersianDigits,
} from './jalali';

const ITEM_HEIGHT = 40;

export interface WheelOption<T extends string | number> {
  value: T;
  label: string;
}

interface WheelColumnProps<T extends string | number> {
  label: string;
  options: WheelOption<T>[];
  value: T;
  onChange: (next: T) => void;
}

export function WheelColumn<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: WheelColumnProps<T>) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const lastProgrammaticRef = useRef<number>(0);
  const hasMountedRef = useRef<boolean>(false);

  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value)
  );

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const targetTop = selectedIndex * ITEM_HEIGHT;
    const isInitialMount = !hasMountedRef.current;
    hasMountedRef.current = true;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      lastProgrammaticRef.current = Date.now();
      el.scrollTo({ top: targetTop, behavior: isInitialMount ? 'auto' : 'smooth' });
    }
  }, [selectedIndex, options.length]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  function handleScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    if (Date.now() - lastProgrammaticRef.current < 220) {
      return;
    }

    if (scrollTimerRef.current) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      const idx = Math.min(
        options.length - 1,
        Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT))
      );
      const nextOpt = options[idx];
      if (nextOpt && nextOpt.value !== value) {
        onChange(nextOpt.value);
      }
    }, 75);
  }

  function handleSelectIndex(idx: number) {
    const el = scrollerRef.current;
    if (el) {
      lastProgrammaticRef.current = Date.now();
      el.scrollTo({ top: idx * ITEM_HEIGHT, behavior: 'smooth' });
    }
    const nextOpt = options[idx];
    if (nextOpt) {
      onChange(nextOpt.value);
    }
  }

  return (
    <div className="wheel-col-wrap">
      <div className="wheel-col-header">{label}</div>
      <div className="wheel-drum">
        <div className="wheel-highlight-band" aria-hidden="true" />
        <div className="wheel-fade wheel-fade--top" aria-hidden="true" />
        <div className="wheel-fade wheel-fade--bottom" aria-hidden="true" />
        <div
          ref={scrollerRef}
          className="wheel-scroller"
          onScroll={handleScroll}
          role="listbox"
          aria-label={label}
        >
          <div className="wheel-spacer" />
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`wheel-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => handleSelectIndex(idx)}
              >
                {opt.label}
              </button>
            );
          })}
          <div className="wheel-spacer" />
        </div>
      </div>
    </div>
  );
}

interface JalaliDateWheelModalProps {
  isOpen: boolean;
  value: JalaliDate | null;
  onClose: () => void;
  onConfirm: (date: JalaliDate) => void;
}

export function JalaliDateWheelModal({
  isOpen,
  value,
  onClose,
  onConfirm,
}: JalaliDateWheelModalProps) {
  const todayJalali = dateToJalali(new Date());
  const [draft, setDraft] = useState<JalaliDate>(value ?? todayJalali);

  useEffect(() => {
    if (isOpen) {
      setDraft(value ?? dateToJalali(new Date()));
    }
  }, [isOpen, value]);

  if (!isOpen) return null;

  const yearOptions: WheelOption<number>[] = [todayJalali.year, todayJalali.year + 1].map(
    (y) => ({
      value: y,
      label: toPersianDigits(y),
    })
  );

  const monthOptions: WheelOption<number>[] = PERSIAN_MONTH_NAMES.map((name, idx) => ({
    value: idx + 1,
    label: name,
  }));

  const maxDays = jalaliMonthDays(draft.year, draft.month);
  const clampedDay = Math.min(draft.day, maxDays);
  const dayOptions: WheelOption<number>[] = Array.from({ length: maxDays }, (_, idx) => {
    const d = idx + 1;
    return { value: d, label: toPersianDigits(d) };
  });

  function setRelativeDays(offset: number) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    setDraft(dateToJalali(d));
  }

  return (
    <div className="wheel-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="انتخاب تاریخ شروع">
      <div className="wheel-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="wheel-sheet-header">
          <strong>انتخاب تاریخ شروع کار</strong>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose} aria-label="بستن">
            <X size={18} />
          </button>
        </div>

        <div className="filter-tabs" style={{ marginBottom: '0.85rem' }}>
          <button type="button" className="filter-tab" onClick={() => setRelativeDays(0)}>
            امروز
          </button>
          <button type="button" className="filter-tab" onClick={() => setRelativeDays(1)}>
            فردا
          </button>
          <button type="button" className="filter-tab" onClick={() => setRelativeDays(2)}>
            پس‌فردا
          </button>
        </div>

        <div className="wheel-columns-grid wheel-columns-grid--3">
          <WheelColumn
            label="روز"
            options={dayOptions}
            value={clampedDay}
            onChange={(day) => setDraft((prev) => ({ ...prev, day }))}
          />
          <WheelColumn
            label="ماه"
            options={monthOptions}
            value={draft.month}
            onChange={(month) =>
              setDraft((prev) => ({
                ...prev,
                month,
                day: Math.min(prev.day, jalaliMonthDays(prev.year, month)),
              }))
            }
          />
          <WheelColumn
            label="سال"
            options={yearOptions}
            value={draft.year}
            onChange={(year) =>
              setDraft((prev) => ({
                ...prev,
                year,
                day: Math.min(prev.day, jalaliMonthDays(year, prev.month)),
              }))
            }
          />
        </div>

        <div className="step-actions" style={{ marginTop: '1rem' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            انصراف
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            onClick={() => {
              onConfirm({ year: draft.year, month: draft.month, day: clampedDay });
              onClose();
            }}
          >
            تایید تاریخ
          </button>
        </div>
      </div>
    </div>
  );
}

export interface TimeValue {
  hour: number;
  minute: number;
}

interface TimeWheelModalProps {
  isOpen: boolean;
  value: TimeValue | null;
  onClose: () => void;
  onConfirm: (time: TimeValue) => void;
}

const HOUR_OPTIONS: WheelOption<number>[] = Array.from({ length: 24 }, (_, h) => ({
  value: h,
  label: toPersianDigits(h, 2),
}));

const MINUTE_OPTIONS: WheelOption<number>[] = Array.from({ length: 60 }, (_, m) => ({
  value: m,
  label: toPersianDigits(m, 2),
}));

const TIME_PRESETS: { label: string; hour: number; minute: number }[] = [
  { label: '۰۹:۰۰', hour: 9, minute: 0 },
  { label: '۱۲:۰۰', hour: 12, minute: 0 },
  { label: '۱۵:۰۰', hour: 15, minute: 0 },
  { label: '۱۸:۰۰', hour: 18, minute: 0 },
  { label: '۲۱:۰۰', hour: 21, minute: 0 },
];

export function TimeWheelModal({
  isOpen,
  value,
  onClose,
  onConfirm,
}: TimeWheelModalProps) {
  const [draft, setDraft] = useState<TimeValue>(value ?? { hour: 10, minute: 0 });

  useEffect(() => {
    if (isOpen) {
      if (value) {
        setDraft(value);
      } else {
        const now = new Date();
        setDraft({ hour: now.getHours(), minute: Math.floor(now.getMinutes() / 5) * 5 });
      }
    }
  }, [isOpen, value]);

  if (!isOpen) return null;

  return (
    <div className="wheel-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="انتخاب ساعت شروع">
      <div className="wheel-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="wheel-sheet-header">
          <strong>انتخاب ساعت شروع کار</strong>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose} aria-label="بستن">
            <X size={18} />
          </button>
        </div>

        <div className="filter-tabs" style={{ marginBottom: '0.85rem' }}>
          {TIME_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={`filter-tab ${
                draft.hour === preset.hour && draft.minute === preset.minute ? 'is-active' : ''
              }`}
              onClick={() => setDraft({ hour: preset.hour, minute: preset.minute })}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="wheel-columns-grid wheel-columns-grid--time" dir="ltr">
          <WheelColumn
            label="ساعت"
            options={HOUR_OPTIONS}
            value={draft.hour}
            onChange={(hour) => setDraft((prev) => ({ ...prev, hour }))}
          />
          <div className="wheel-time-colon" aria-hidden="true">
            :
          </div>
          <WheelColumn
            label="دقیقه"
            options={MINUTE_OPTIONS}
            value={draft.minute}
            onChange={(minute) => setDraft((prev) => ({ ...prev, minute }))}
          />
        </div>

        <div className="step-actions" style={{ marginTop: '1rem' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            انصراف
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            onClick={() => {
              onConfirm(draft);
              onClose();
            }}
          >
            تایید ساعت
          </button>
        </div>
      </div>
    </div>
  );
}
