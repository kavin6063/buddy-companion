import { I, Icon } from "../ui";

interface IssueListProps {
  errors: { message: string }[];
  warnings: { message: string }[];
  /** Shown when there are no issues at all. */
  okText?: string;
}

/** Errors (bold, warn colour) then warnings, each with its icon. */
export function IssueList({ errors, warnings, okText }: IssueListProps) {
  if (!errors.length && !warnings.length) return okText ? <div className="text-xs text-muted">{okText}</div> : null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-1 text-[13px]">
      {errors.map((i, n) => (
        <li key={`e${n}`} className="font-bold text-warn">
          <Icon as={I.error} /> {i.message}
        </li>
      ))}
      {warnings.map((i, n) => (
        <li key={`w${n}`}>
          <Icon as={I.warning} className="text-warn" /> {i.message}
        </li>
      ))}
    </ul>
  );
}
