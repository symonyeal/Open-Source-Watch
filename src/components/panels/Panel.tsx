'use client';

import type { ReactNode } from 'react';

// The frame of a list panel: header with an optional status dot and right-hand
// detail, an optional strip under it, and a scrolling body that shows `rows`
// shimmer placeholders of class `height` while loading.
export default function Panel({ title, dot, detail, top, loading, rows, height, children }: {
  title: ReactNode;
  dot?: string;
  detail?: ReactNode;
  top?: ReactNode;
  loading: boolean;
  rows: number;
  height: string;
  children: ReactNode;
}) {
  return (
    <div className="panel h-full flex flex-col">
      <div className="panel-header">
        {dot && <span className="status-dot" style={{ background: dot }} />}
        {title}
        <span className="ml-auto text-[11px] text-[var(--text-secondary)] font-normal normal-case tracking-normal">
          {detail}
        </span>
      </div>
      {top}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-3">
            {[...Array(rows)].map((_, i) => (
              <div key={i} className={`loading-shimmer ${height} rounded`} />
            ))}
          </div>
        ) : children}
      </div>
    </div>
  );
}
