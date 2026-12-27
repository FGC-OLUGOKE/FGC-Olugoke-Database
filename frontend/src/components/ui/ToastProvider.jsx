import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  TriangleAlert,
  X,
} from "lucide-react";
import { apiErrorMessage } from "../../lib/apiClient";

const ToastContext = createContext(null);
const MAX_TOASTS = 3;

const VARIANTS = {
  success: {
    icon: CheckCircle2,
    title: "Success",
    iconClass: "text-emerald-600",
    borderClass: "border-emerald-200",
    actionClass: "text-emerald-700 hover:text-emerald-800",
    duration: 3500,
  },
  error: {
    icon: AlertCircle,
    title: "Action failed",
    iconClass: "text-[#9e263b]",
    borderClass: "border-red-200",
    actionClass: "text-[#9e263b] hover:text-red-800",
    duration: 10000,
  },
  warning: {
    icon: TriangleAlert,
    title: "Please note",
    iconClass: "text-amber-600",
    borderClass: "border-amber-200",
    actionClass: "text-amber-700 hover:text-amber-800",
    duration: 7000,
  },
  info: {
    icon: Info,
    title: "Information",
    iconClass: "text-[#154d78]",
    borderClass: "border-blue-200",
    actionClass: "text-[#154d78] hover:text-blue-800",
    duration: 5000,
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback(
    (message, variant = "success", options = {}) => {
      const text = String(message ?? "").trim();
      if (!text) return;
      const selectedVariant = VARIANTS[variant] ? variant : "info";

      const id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      const toast = {
        id,
        message: text,
        variant: selectedVariant,
        title: options.title ?? VARIANTS[selectedVariant].title,
        action: options.action,
        duration: options.duration ?? VARIANTS[selectedVariant].duration,
      };

      setToasts((current) => {
        if (
          current.some(
            (item) =>
              item.variant === selectedVariant &&
              item.title === toast.title &&
              item.message === toast.message,
          )
        ) {
          return current;
        }

        return [...current, toast].slice(-MAX_TOASTS);
      });
    },
    [],
  );

  const value = useMemo(
    () => ({
      success: (message, options) => addToast(message, "success", options),
      error: (message, options) => addToast(message, "error", options),
      apiError: (error, fallback, options) =>
        addToast(apiErrorMessage(error, fallback), "error", options),
      warning: (message, options) => addToast(message, "warning", options),
      info: (message, options) => addToast(message, "info", options),
    }),
    [addToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          aria-label="Notifications"
          className="fixed bottom-4 left-4 right-4 z-[70] flex flex-col gap-2 sm:left-auto sm:w-full sm:max-w-sm"
        >
          {toasts.map((toast) => (
            <ToastItem
              key={toast.id}
              toast={toast}
              onDismiss={removeToast}
            />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }) {
  const [visible, setVisible] = useState(false);
  const variant = VARIANTS[toast.variant] || VARIANTS.info;
  const Icon = variant.icon;
  const dismiss = useCallback(
    () => onDismiss(toast.id),
    [onDismiss, toast.id],
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (toast.duration === 0) return undefined;

    const timeout = window.setTimeout(dismiss, toast.duration);
    return () => window.clearTimeout(timeout);
  }, [dismiss, toast.duration]);

  return (
    <div
      role={toast.variant === "error" ? "alert" : "status"}
      aria-live={toast.variant === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      className={`flex items-start gap-3 rounded-xl border ${variant.borderClass} bg-white p-4 shadow-lg transition-all duration-200 ease-out ${
        visible ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0"
      }`}
    >
      <Icon
        className={`mt-0.5 h-5 w-5 shrink-0 ${variant.iconClass}`}
        strokeWidth={2}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        {toast.title && (
          <p className="text-sm font-semibold text-gray-900">{toast.title}</p>
        )}
        <p className="text-sm leading-5 text-gray-700">{toast.message}</p>
        {toast.action?.label && typeof toast.action.onClick === "function" && (
          <button
            type="button"
            onClick={() => {
              toast.action.onClick();
              dismiss();
            }}
            className={`${`mt-2 text-sm font-semibold ${variant.actionClass}`} cursor-pointer`}
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#154d78] cursor-pointer"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
