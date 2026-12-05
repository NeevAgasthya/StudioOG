import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { triggerHaptic } from '../services/haptics.ts';
import { soundFx } from '../services/soundFx.ts';

/**
 * Canonical Studio Glass UI Primitives (Spec A2, B2):
 * Button, SegmentedControl, Toggle, Sheet, Popover, GroupedList, Slider,
 * Pill, Toast, Kbd, Skeleton, Tooltip, and GameErrorBoundary.
 */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: 'filled' | 'tinted' | 'plain' | 'danger';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'filled',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  onClick,
  children,
  ...rest
}) => {
  const sizeClasses =
    size === 'sm'
      ? 'min-h-[36px] px-3.5 py-1.5 text-xs rounded-[10px]'
      : size === 'lg'
        ? 'min-h-[48px] px-6 py-3 text-base rounded-[14px]'
        : 'min-h-[44px] px-4 py-2 text-sm rounded-[12px]';

  const variantClasses =
    variant === 'filled'
      ? 'bg-[var(--studio-primary-btn-bg)] text-[var(--studio-primary-btn-fg)] hover:opacity-92'
      : variant === 'tinted'
        ? 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] hover:bg-[var(--studio-tertiary)]'
        : variant === 'danger'
          ? 'bg-[#FF3B30] text-white hover:opacity-92'
          : 'bg-transparent text-[var(--studio-ink)] hover:bg-[var(--studio-secondary)]';

  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={(e) => {
        if (disabled || loading) return;
        triggerHaptic('tap');
        soundFx.playUiClick();
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 select-none transition-[transform,opacity,background-color] duration-120 active:scale-[0.97] disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--studio-blue)] ${sizeClasses} ${variantClasses} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="inline-block w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
      ) : null}
      {children}
    </button>
  );
};

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly ariaLabel: string;
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex items-center p-1 rounded-[12px] bg-[var(--studio-secondary)] border border-[var(--studio-hairline)] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={opt.disabled}
            onClick={() => {
              if (opt.value !== value && !opt.disabled) {
                triggerHaptic('select');
                soundFx.playUiToggle( true );
                onChange(opt.value);
              }
            }}
            className={`${
              size === 'sm' ? 'min-h-[34px] px-3 text-xs' : 'min-h-[38px] px-4 text-xs sm:text-sm'
            } flex-1 font-medium rounded-[9px] whitespace-nowrap shrink-0 transition-[transform,background-color,color] duration-120 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)] ${
              active
                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
            } disabled:opacity-40`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface ToggleProps {
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly label: string;
  readonly disabled?: boolean;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        const next = !checked;
        triggerHaptic('select');
        soundFx.playUiToggle(next);
        onChange(next);
      }}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--studio-blue)] disabled:opacity-40 ${
        checked ? 'bg-[#34C759]' : 'bg-[var(--studio-tertiary)]'
      }`}
    >
      <span
        className={`inline-block h-6 w-6 rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
};

export interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly children: React.ReactNode;
  readonly maxWidthClass?: string;
}

export const Sheet: React.FC<SheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 backdrop-blur-xs transition-opacity duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
        }}
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchMove={(e) => {
          if (touchStartYRef.current === null) return;
          const delta = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
          if (delta > 0) setDragOffsetY(delta);
        }}
        onTouchEnd={() => {
          if (dragOffsetY > 90) {
            setDragOffsetY(0);
            onClose();
          } else {
            setDragOffsetY(0);
          }
          touchStartYRef.current = null;
        }}
        className={`w-full ${maxWidthClass} rounded-t-[28px] sm:rounded-[28px] studio-glass bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-xl transition-transform duration-240`}
      >
        {/* Drag handle pill on mobile */}
        <div className="w-10 h-1.5 rounded-full bg-[var(--studio-tertiary)] mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-[-0.03em] text-[var(--studio-ink)]"
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="text-xs text-[var(--studio-ink-2)] mt-1">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-11 h-11 rounded-full bg-[var(--studio-secondary)] text-[var(--studio-ink)] inline-flex items-center justify-center transition-transform duration-120 active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)]"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
};

export interface GroupedListProps {
  readonly title?: string;
  readonly footer?: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}

export const GroupedList: React.FC<GroupedListProps> = ({
  title,
  footer,
  children,
  className = '',
}) => {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {title ? (
        <div className="px-1 text-xs font-medium text-[var(--studio-ink-2)]">
          {title}
        </div>
      ) : null}
      <div className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] divide-y divide-[var(--studio-hairline)] overflow-hidden">
        {children}
      </div>
      {footer ? (
        <p className="px-1 text-xs text-[var(--studio-ink-2)]">{footer}</p>
      ) : null}
    </div>
  );
};

export interface GroupedRowProps {
  readonly label: React.ReactNode;
  readonly description?: React.ReactNode;
  readonly right?: React.ReactNode;
  readonly className?: string;
}

export const GroupedRow: React.FC<GroupedRowProps> = ({
  label,
  description,
  right,
  className = '',
}) => {
  return (
    <div
      className={`px-5 py-3.5 min-h-[52px] flex items-center justify-between gap-4 ${className}`}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[var(--studio-ink)]">{label}</div>
        {description ? (
          <div className="text-xs text-[var(--studio-ink-2)] mt-0.5">
            {description}
          </div>
        ) : null}
      </div>
      {right ? <div className="shrink-0 flex items-center gap-2">{right}</div> : null}
    </div>
  );
};

export interface SliderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly unit?: string;
  readonly disabled?: boolean;
  readonly onChange: (next: number) => void;
}

export const Slider: React.FC<SliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  disabled = false,
  onChange,
}) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5 w-full">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-[var(--studio-ink-2)]">
          {label}
        </label>
        <span className="font-mono tabular-nums text-[var(--studio-ink)]">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-2 rounded-lg accent-[var(--studio-blue)] cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)]"
      />
    </div>
  );
};

export interface PopoverProps {
  readonly triggerLabel: string;
  readonly triggerContent: React.ReactNode;
  readonly children: (close: () => void) => React.ReactNode;
  readonly align?: 'left' | 'right';
}

export const Popover: React.FC<PopoverProps> = ({
  triggerLabel,
  triggerContent,
  children,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        aria-label={triggerLabel}
        aria-expanded={open}
        onClick={() => {
          triggerHaptic('tap');
          soundFx.playUiClick();
          setOpen((o) => !o);
        }}
        className="min-h-[38px] min-w-[38px] px-2.5 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-transform duration-120 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)]"
      >
        {triggerContent}
      </button>

      {open ? (
        <div
          role="menu"
          className={`absolute z-40 mt-2 min-w-[180px] rounded-[16px] studio-glass bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-1.5 shadow-lg ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
};

export const Kbd: React.FC<{ readonly children: React.ReactNode }> = ({
  children,
}) => (
  <kbd className="inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono font-medium rounded-[6px] bg-[var(--studio-secondary)] text-[var(--studio-ink-2)] border border-[var(--studio-hairline)] tabular-nums">
    {children}
  </kbd>
);

export const Skeleton: React.FC<{ readonly className?: string }> = ({
  className = 'h-4 w-24',
}) => (
  <div
    className={`animate-pulse rounded-[8px] bg-[var(--studio-secondary)] ${className}`}
  />
);

export const Pill: React.FC<{
  readonly children: React.ReactNode;
  readonly className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full studio-glass border border-[var(--studio-hairline)] text-xs font-medium ${className}`}
  >
    {children}
  </div>
);

export const Toast: React.FC<{
  readonly message: string | null;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger';
  readonly onDismiss?: () => void;
}> = ({ message, tone = 'neutral', onDismiss }) => {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 rounded-[14px] studio-glass bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 py-3 shadow-lg flex items-center gap-3 text-xs sm:text-sm"
    >
      {tone === 'success' && (
        <Check className="w-4 h-4 text-[#34C759] shrink-0" strokeWidth={1.75} />
      )}
      {(tone === 'warning' || tone === 'danger') && (
        <AlertTriangle
          className={`w-4 h-4 shrink-0 ${
            tone === 'danger' ? 'text-[#FF3B30]' : 'text-[#FF9500]'
          }`}
          strokeWidth={1.75}
        />
      )}
      <span className="text-[var(--studio-ink)]">{message}</span>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)] px-1.5 py-0.5 rounded-[6px]"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
};

/**
 * Resilient React Error Boundary for isolating game modules (TFI, Sketch, Track).
 */
interface ErrorBoundaryProps {
  readonly gameTitle: string;
  readonly onExitToHub: () => void;
  readonly children: React.ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string;
}

export class GameErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error ? error.message : 'Unexpected module error.',
    };
  }

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-8 text-center max-w-md mx-auto my-12 flex flex-col items-center gap-4">
          <AlertTriangle className="w-8 h-8 text-[#FF9500]" strokeWidth={1.75} />
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
              {this.props.gameTitle} encountered an issue
            </h2>
            <p className="text-xs text-[var(--studio-ink-2)] mt-1">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="filled"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
              }}
            >
              Retry
            </Button>
            <Button
              variant="tinted"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                this.props.onExitToHub();
              }}
            >
              Return to Studio Hub
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
