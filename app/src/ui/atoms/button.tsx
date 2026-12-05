import type { ComponentProps } from "react";
import { Icon } from "./icon";
import { Skeleton } from "./skeleton";

type IconName = ComponentProps<typeof Icon>["name"];

type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "secondary";
  loading?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
};

export function Button({
  variant = "primary",
  type = "button",
  loading,
  disabled,
  leadingIcon,
  trailingIcon,
  children,
  className,
  "aria-busy": ariaBusy,
  ...props
}: ButtonProps) {
  const classes = `ui-button ui-button--${variant}`;

  return (
    <button
      {...props}
      className={className ? `${classes} ${className}` : classes}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || ariaBusy}
    >
      {loading ? <Skeleton /> : leadingIcon && <Icon name={leadingIcon} />}
      {children}
      {trailingIcon && <Icon name={trailingIcon} />}
    </button>
  );
}
