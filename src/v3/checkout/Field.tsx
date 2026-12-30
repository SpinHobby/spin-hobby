import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { goToField, type FieldProblem } from "./fields";

/** What a field puts on its own input or select. */
type ControlProps = {
  id: string;
  "aria-required"?: true;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

/**
 * A labelled checkout field. Its control is marked required, and with an error it is marked invalid and described by the error
 * (aria-required, aria-invalid, aria-describedby). The error is hidden from the label itself so it is read once, as the description.
 */
export function Field({
  id,
  label,
  error,
  required = false,
  describedBy,
  children,
  className = "",
}: {
  /** The control's id (./fields.ts fieldId), for a field the summary by the Pay button can lead to. */
  id?: string;
  label: string;
  error?: string;
  required?: boolean;
  /** The id of a note that says more about the control: read after the error. */
  describedBy?: string;
  /** The input or select itself, or, when it stands inside something else, a function that puts the given props on it. */
  children: ReactElement | ((control: ControlProps) => ReactNode);
  className?: string;
}) {
  const ownId = useId();
  const controlId = id ?? ownId;
  const errorId = `${controlId}-error`;
  const control: ControlProps = {
    id: controlId,
    "aria-required": required || undefined,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [error && errorId, describedBy].filter(Boolean).join(" ") || undefined,
  };
  return (
    <label className={`co-field ${error ? "has-error" : ""} ${className}`}>
      <span>
        {label}
        {error && (
          <em id={errorId} aria-hidden="true">
            {error}
          </em>
        )}
      </span>
      {typeof children === "function" ? children(control) : cloneElement(children as ReactElement<Record<string, unknown>>, { ...control })}
    </label>
  );
}

/**
 * By the Pay button after a press with details missing: the fields to correct, in page order, each a link to its box. It is the one
 * alert of that press (the fields themselves are not alerts), so the errors are not all read out at once.
 */
export function FieldProblems({ problems }: { problems: FieldProblem[] }) {
  return (
    <div className="co-alert co-problems" role="alert">
      Check the highlighted fields:
      <ul>
        {problems.map(({ id, label }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              onClick={(e) => {
                e.preventDefault();
                goToField(id);
              }}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
