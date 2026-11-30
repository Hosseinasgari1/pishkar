import { Terminal } from 'lucide-react';

interface DevCodeBoxProps {
  code: string | null;
  onUseCode?: (code: string) => void;
}

export function DevCodeBox({ code, onUseCode }: DevCodeBoxProps) {
  if (!code) {
    return null;
  }

  return (
    <div className="dev-code-box" role="status" aria-live="polite">
      <div className="dev-code-header">
        <span className="dev-code-badge">
          <Terminal size={14} />
          <span>حالت آزمایشی</span>
        </span>
        {onUseCode && (
          <button
            type="button"
            className="dev-code-fill-btn"
            onClick={() => onUseCode(code)}
          >
            درج خودکار کد
          </button>
        )}
      </div>
      <div className="dev-code-body">
        <span>کد تایید آزمایشی:</span>
        <strong className="dev-code-value" dir="ltr">
          {code}
        </strong>
      </div>
    </div>
  );
}
