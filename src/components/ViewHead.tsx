import type { ReactNode } from 'react';

/** The heading of every view: the title, tools beside it and a one-line summary below. */
export function ViewHead({ title, aside, summary, children }: { title: string; aside?: string; summary?: string; children?: ReactNode }) {
  return (
    <header className="viewhead">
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
