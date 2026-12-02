import type { ReactNode } from 'react';
import { LocationBar } from '../components/Location';

/**
 * The heading of every view. On screens that follow the pyramid, the location bar above the
 * title always shows where you are and leads anywhere else.
 */
export function ViewHead({
  title,
  aside,
  summary,
  children,
  focus = true,
}: {
  title: string;
  aside?: string;
  summary?: string;
  children?: ReactNode;
  /** False on screens that are not limited to a branch of the pyramid. */
  focus?: boolean;
}) {
  return (
    <header className="viewhead">
      {focus && <LocationBar />}
      <div className="viewhead-row">
        <h1>
          {title}
          {aside && <span className="viewhead-aside">{aside}</span>}
        </h1>
        {children && <div className="viewhead-tools">{children}</div>}
      </div>
      {summary && <p className="viewhead-summary">{summary}</p>}
    </header>
  );
}
