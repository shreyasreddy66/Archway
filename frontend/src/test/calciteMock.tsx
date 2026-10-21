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

type ValueEvent = Readonly<{ target: Readonly<{ value: string }> }>;

export const CalciteChip = ({
  children,
  kind,
}: Readonly<{ children?: ComponentProps<"span">["children"]; kind?: string; icon?: string; label?: string; scale?: string }>) => (
  <span data-calcite-component="chip" data-kind={kind}>
    {children}
  </span>
);

export const CalciteLabel = ({ children }: ComponentProps<"label">) => <label>{children}</label>;

export const CalciteInput = ({
  label,
  value,
  disabled,
  type,
  placeholder,
  required,
  onCalciteInputInput,
}: Readonly<{
  label?: string;
  value?: string;
  disabled?: boolean;
  type?: string;
  placeholder?: string;
  required?: boolean;
  autocomplete?: string;
  onCalciteInputInput?: (event: ValueEvent) => void;
}>) => (
  <input
    aria-label={label}
    value={value ?? ""}
    disabled={disabled}
    type={type ?? "text"}
    placeholder={placeholder}
    required={required}
    onChange={(event) => onCalciteInputInput?.({ target: { value: event.target.value } })}
  />
);

export const CalciteSelect = ({
  label,
  value,
  disabled,
  children,
  onCalciteSelectChange,
}: Readonly<{
  label?: string;
  value?: string;
  disabled?: boolean;
  children?: ComponentProps<"select">["children"];
  onCalciteSelectChange?: (event: ValueEvent) => void;
}>) => (
  <select
    aria-label={label}
    value={value}
    disabled={disabled}
    onChange={(event) => onCalciteSelectChange?.({ target: { value: event.target.value } })}
  >
    {children}
  </select>
);

export const CalciteOption = ({
  value,
  disabled,
  children,
}: Readonly<{ value?: string; disabled?: boolean; label?: string; children?: string | string[] }>) => (
  <option value={value} disabled={disabled}>
    {children}
  </option>
);

export const CalciteButton = ({
  children,
  disabled,
  onClick,
  ref,
}: Readonly<{
  children?: ComponentProps<"button">["children"];
  disabled?: boolean;
  onClick?: () => void;
  ref?: ComponentProps<"button">["ref"];
  appearance?: string;
  kind?: string;
  slot?: string;
  iconStart?: string;
}>) => (
  <button ref={ref} type="button" disabled={disabled} onClick={onClick}>
    {children}
  </button>
);

export const CalciteDialog = ({
  open,
  heading,
  children,
}: Readonly<{
  open?: boolean;
  heading?: string;
  modal?: boolean;
  children?: ComponentProps<"div">["children"];
  onCalciteDialogClose?: () => void;
}>) =>
  open === true ? (
    <div role="dialog" aria-label={heading} aria-modal="true">
      <h2>{heading}</h2>
      {children}
    </div>
  ) : null;

export const CalciteCheckbox = ({
  label,
  checked,
  onCalciteCheckboxChange,
}: Readonly<{
  label?: string;
  checked?: boolean;
  onCalciteCheckboxChange?: (event: Readonly<{ target: Readonly<{ checked: boolean }> }>) => void;
}>) => (
  <input
    type="checkbox"
    aria-label={label}
    checked={checked ?? false}
    onChange={(event) => onCalciteCheckboxChange?.({ target: { checked: event.target.checked } })}
  />
);

export const CalciteBlock = ({
  heading,
  description,
  expanded,
  children,
  onCalciteBlockExpand,
  onCalciteBlockCollapse,
}: Readonly<{
  heading?: string;
  description?: string;
  collapsible?: boolean;
  expanded?: boolean;
  children?: ComponentProps<"div">["children"];
  onCalciteBlockExpand?: () => void;
  onCalciteBlockCollapse?: () => void;
}>) => (
  <section aria-label={heading}>
    <button
      type="button"
      aria-expanded={expanded === true}
      onClick={() => (expanded === true ? onCalciteBlockCollapse?.() : onCalciteBlockExpand?.())}
    >
      {heading}
    </button>
    <p>{description}</p>
    {expanded === true ? children : null}
  </section>
);
