import React from 'react';
import { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-4 ${
        compact ? 'py-10' : 'py-16 sm:py-20'
      } ${className}`}
    >
      <div
        className={`flex items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-gradient-to-br from-[#155EEF]/12 via-[#713BFF]/10 to-[#00CFE8]/10 text-[#155EEF] dark:text-[#00CFE8] shadow-[var(--shadow-card)] mb-4 ${
          compact ? 'h-12 w-12' : 'h-16 w-16'
        }`}
      >
        <Icon className={compact ? 'h-6 w-6' : 'h-8 w-8'} />
      </div>

      <h3
        className={`font-bold text-[var(--ink)] tracking-tight text-balance ${
          compact ? 'text-sm' : 'text-base sm:text-lg'
        }`}
      >
        {title}
      </h3>

      {description && (
        <p
          className={`mt-1.5 text-[var(--ink-medium)] max-w-md leading-relaxed text-balance ${
            compact ? 'text-xs' : 'text-xs sm:text-sm'
          }`}
        >
          {description}
        </p>
      )}

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center justify-center min-h-[42px] rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-6 py-2 text-xs sm:text-sm font-semibold text-white shadow-[0_6px_18px_rgba(21,94,239,0.28)] transition-all duration-150 active:scale-[0.96] cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
