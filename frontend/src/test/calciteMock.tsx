import type { ComponentProps } from "react";

const container = (name: string) =>
  ({ children, ...props }: ComponentProps<"div">) => (
    <div data-calcite-component={name} {...props}>
      {children}
    </div>
  );

export const CalciteActionBar = container("action-bar");
export const CalciteNavigation = container("navigation");
export const CalcitePanel = container("panel");
export const CalciteShell = container("shell");
export const CalciteShellPanel = container("shell-panel");

export const CalciteAction = ({ text }: Readonly<{ icon?: string; text: string }>) => (
  <button type="button">{text}</button>
);

export const CalciteLoader = ({ label }: Readonly<{ label: string; scale?: string }>) => (
  <div role="status" aria-label={label} />
);

export const CalciteNotice = ({
  children,
  ...props
}: ComponentProps<"div"> & Readonly<{ kind?: string; open?: boolean }>) => (
  <div data-calcite-component="notice" {...props}>
    {children}
  </div>
);
