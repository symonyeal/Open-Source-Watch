'use client';

import Panel from './Panel';
import { useConflictFeed, timeAgo, useTick } from '@/lib/hooks';
import { useConflict } from '@/lib/conflicts/context';
import type { NewsItem } from '@/types';

export default function NewsFeed() {
  const { config } = useConflict();
  const SOURCE_COLORS = config.client.sourceColors;
  const { data: news, loading, error } = useConflictFeed<NewsItem[]>('/api/news', 90000);
  useTick(15000);

  return (
    <Panel
      title="News reports"
      detail={<>{news?.length || 0} items{news?.some(item => item.raw_id) ? ' · recorded reports' : ' · recording not established'}</>}
      loading={loading}
      rows={8}
      height='h-12'
    >
        {error ? <p className="p-3 text-sm" role="status">Reports unavailable: {error}</p> : !news?.length ? <p className="p-3 text-sm">No recorded reports in this window.</p> : (
          news?.map((item, i) => (
            <a
              key={i}
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="data-row flex items-start gap-2 hover:cursor-pointer block"
            >
              <span
                className="text-[11px] font-bold px-1.5 py-0.5 rounded mt-0.5 shrink-0"
                style={{
                  backgroundColor: SOURCE_COLORS[item.source] || '#555',
                  color: '#fff',
                }}
              >
                {item.source}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug text-[var(--text-primary)]">
                  {item.title}
                </p>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {item.pubDate ? `Published ${timeAgo(item.pubDate)}` : item.fetched_at ? `Collected ${new Date(item.fetched_at).toISOString()} · publication time not qualified` : 'Publication time unavailable'}
                </span>
              </div>
            </a>
          ))
        )}
    </Panel>
  );
}
