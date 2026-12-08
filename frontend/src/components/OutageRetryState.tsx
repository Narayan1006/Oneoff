interface OutageRetryStateProps {
  message: string;
  onRetry: () => void;
  title?: string;
}

export function OutageRetryState({ message, onRetry, title }: OutageRetryStateProps) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-bg p-6 text-sm text-danger"
    >
      {title && <p className="font-mono text-xs uppercase tracking-[0.12em]">{title}</p>}
      <p className={title ? 'mt-1 text-base font-medium' : 'text-base font-medium'}>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
      >
        Retry
      </button>
    </div>
  );
}
