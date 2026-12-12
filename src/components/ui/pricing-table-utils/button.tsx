import * as React from "react";
import { Button as ShadcnButton, type ButtonProps as ShadcnButtonProps } from "../button";
import { cn } from "./cn";

export interface ButtonProps extends Omit<ShadcnButtonProps, "variant"> {
  variant?:
    | "accent"
    | "muted"
    | "outline"
    | "default"
    | "secondary"
    | "destructive"
    | "ghost"
    | "link";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "default", className, ...props }, ref) => {
    const mappedVariant: ShadcnButtonProps["variant"] =
      variant === "accent"
        ? "default"
        : variant === "muted"
          ? "secondary"
          : variant;

    const variantStyles =
      variant === "accent"
        ? "bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 text-white shadow-sm"
        : variant === "muted"
          ? "bg-titanium-200/80 dark:bg-titanium-800 text-titanium-600 dark:text-titanium-300"
          : variant === "outline"
            ? "border-titanium-300 dark:border-titanium-700 bg-white dark:bg-titanium-950 text-titanium-900 dark:text-titanium-100 hover:bg-burgundy-50 dark:hover:bg-burgundy-950/60 hover:border-burgundy-500"
            : "";

    return (
      <ShadcnButton
        ref={ref}
        variant={mappedVariant}
        className={cn("w-full rounded-xl font-semibold h-10", variantStyles, className)}
        {...props}
      />
    );
  }
);
Button.displayName = "PricingTableButton";
