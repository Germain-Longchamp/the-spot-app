import type { ButtonHTMLAttributes, ReactNode } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  icon?: ReactNode;
}

export const adminButtonClass = (variant: Props["variant"] = "secondary") =>
  `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
    {
      primary: "bg-accent text-on-accent hover:bg-accent-pressed",
      secondary: "border border-border bg-surface text-foreground hover:bg-background",
      ghost: "text-foreground hover:bg-background",
      danger: "bg-danger text-surface hover:opacity-90",
    }[variant]
  }`;

/**
 * The admin's buttons (SCRUM-74): a tool for a computer, denser than the
 * guest's 52 px buttons; 40 px stays a comfortable target on a tablet.
 */
export function AdminButton({ variant = "secondary", loading = false, disabled, icon, className = "", children, ...props }: Props) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading}
      className={`${adminButtonClass(variant)} ${className}`}
      {...props}
    >
      {loading ? (
        <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        icon
      )}
      {loading ? "Patientez…" : children}
    </button>
  );
}
