import { cn } from "./cn";

export type BillingPeriod = "monthly" | "yearly";

export interface BillingToggleProps {
  value: BillingPeriod;
  onValueChange: (value: BillingPeriod) => void;
  savings?: string;
  className?: string;
}

export function BillingToggle({
  value,
  onValueChange,
  savings,
  className,
}: BillingToggleProps) {
  return (
    <div
      role="group"
      aria-label="Billing frequency"
      className={cn(
        "inline-flex items-center gap-1 rounded-xl border border-titanium-200 dark:border-titanium-700 bg-titanium-100/80 dark:bg-titanium-900 p-1",
        className
      )}
    >
      <button
        type="button"
        aria-pressed={value === "monthly"}
        onClick={() => onValueChange("monthly")}
        className={cn(
          "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
          value === "monthly"
            ? "bg-white dark:bg-titanium-800 text-titanium-900 dark:text-titanium-50 shadow-[var(--shadow-tile)]"
            : "text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100"
        )}
      >
        Monthly
      </button>
      <button
        type="button"
        aria-pressed={value === "yearly"}
        onClick={() => onValueChange("yearly")}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
          value === "yearly"
            ? "bg-white dark:bg-titanium-800 text-titanium-900 dark:text-titanium-50 shadow-[var(--shadow-tile)]"
            : "text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100"
        )}
      >
        <span>Yearly</span>
        {savings && (
          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
            {savings}
          </span>
        )}
      </button>
    </div>
  );
}
