import type { ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { Badge } from "../badge";
import { cn } from "./cn";
import { formatPrice } from "./format";

export type PricingFeature =
  | string
  | {
      text: string;
      included?: boolean;
    };

export interface PricingCardProps {
  name: string;
  description?: string;
  price: number | null;
  currency?: string;
  period?: string;
  compareAt?: number | null;
  priceCaption?: string;
  features: PricingFeature[];
  featuresTitle?: string;
  featured?: boolean;
  badge?: string;
  current?: boolean;
  action: ReactNode;
  className?: string;
}

export function PricingCard({
  name,
  description,
  price,
  currency = "$",
  period = "/month",
  compareAt,
  priceCaption,
  features,
  featuresTitle,
  featured = false,
  badge,
  current = false,
  action,
  className,
}: PricingCardProps) {
  const isCustom = price == null;
  const showCompareAt =
    compareAt != null && !isCustom && compareAt > price;

  return (
    <article
      className={cn(
        "relative flex h-full flex-col justify-between rounded-2xl border p-5 transition-all",
        featured
          ? "border-burgundy-600 dark:border-burgundy-500 bg-gradient-to-b from-burgundy-50/70 via-white to-white dark:from-burgundy-950/50 dark:via-titanium-900 dark:to-titanium-900 shadow-[var(--shadow-float)] ring-1 ring-burgundy-500/20"
          : current
            ? "border-emerald-500/70 dark:border-emerald-600 bg-emerald-50/20 dark:bg-emerald-950/20 shadow-[var(--shadow-card)]"
            : "border-titanium-200 dark:border-titanium-800 bg-white dark:bg-titanium-900/90 shadow-[var(--shadow-card)] hover:border-burgundy-400/70 dark:hover:border-burgundy-600/70",
        className
      )}
    >
      {badge && (
        <div className="absolute -top-3 left-5">
          <Badge
            variant={featured ? "default" : "secondary"}
            className={cn(
              "rounded-lg px-2.5 py-0.5 text-[11px] font-bold shadow-xs",
              featured
                ? "bg-burgundy-700 text-white dark:bg-burgundy-500"
                : "bg-titanium-100 text-titanium-800 dark:bg-titanium-800 dark:text-titanium-100 border-titanium-200 dark:border-titanium-700"
            )}
          >
            {badge}
          </Badge>
        </div>
      )}

      <div className="space-y-4">
        <div className="space-y-1 pt-1">
          <h3 className="text-base font-bold text-titanium-900 dark:text-titanium-50 leading-snug">
            {name}
          </h3>
          {description && (
            <p className="text-xs text-titanium-600 dark:text-titanium-400 leading-relaxed">
              {description}
            </p>
          )}
        </div>

        <div className="space-y-1 pb-3 border-b border-titanium-100 dark:border-titanium-800">
          {isCustom ? (
            <div className="text-2xl font-extrabold tracking-tight text-titanium-900 dark:text-titanium-50">
              Custom
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-1.5">
              {showCompareAt && (
                <span className="text-sm font-medium text-titanium-400 line-through font-mono-num">
                  {formatPrice(compareAt, currency)}
                </span>
              )}
              <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-titanium-900 dark:text-titanium-50 font-mono-num">
                {price === 0 ? "FREE" : formatPrice(price, currency)}
              </span>
              {period && (
                <span className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
                  {period}
                </span>
              )}
            </div>
          )}
          {priceCaption && (
            <p className="text-[11px] font-medium text-titanium-500 dark:text-titanium-400">
              {priceCaption}
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          {featuresTitle && (
            <p className="text-[11px] font-semibold uppercase tracking-wider text-titanium-500 dark:text-titanium-400">
              {featuresTitle}
            </p>
          )}
          <ul className="space-y-2">
            {features.map((item, idx) => {
              const text = typeof item === "string" ? item : item.text;
              const included =
                typeof item === "string" ? true : item.included !== false;
              return (
                <li
                  key={`${text}-${idx}`}
                  className={cn(
                    "flex items-start gap-2 text-xs leading-relaxed",
                    included
                      ? "text-titanium-700 dark:text-titanium-200"
                      : "text-titanium-400 dark:text-titanium-500 line-through"
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md",
                      included
                        ? featured
                          ? "bg-burgundy-600/15 text-burgundy-700 dark:bg-burgundy-500/20 dark:text-burgundy-300"
                          : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-titanium-100 text-titanium-400 dark:bg-titanium-800"
                    )}
                  >
                    {included ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Minus className="h-3 w-3" />
                    )}
                  </span>
                  <span>{text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="pt-5">{action}</div>
    </article>
  );
}
