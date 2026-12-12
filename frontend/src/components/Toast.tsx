export interface ToastData {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

interface ToastProps {
  toast: ToastData | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  return (
    <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite">
      {toast && (
        <>
          <span>{toast.message}</span>
          {toast.onRetry && (
            <button
              type="button"
              className="retry"
              onClick={() => {
                const action = toast.onRetry;
                onDismiss();
                action?.();
              }}
            >
              {toast.retryLabel ?? "Retry"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
