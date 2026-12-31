'use client';

import Panel from './Panel';
import { useConflictFeed, timeAgo } from '@/lib/hooks';
import type { TelegramData } from '@/lib/types/api';

export default function TelegramPanel() {
  const { data, loading, error } = useConflictFeed<TelegramData>('/api/telegram', 60000);

  return (
    <Panel
      title="TELEGRAM OSINT (UNVERIFIED)"
      dot="var(--cyan)"
      detail={<>{data?.posts.length || 0} posts · {data?.channels.length || 0} channels</>}
      loading={loading}
      rows={4}
      height='h-16'
    >
        {error ? <p className="p-3 text-sm" role="status">Telegram reports unavailable: {error}</p> : !data?.posts.length ? (
          <div className="p-4 text-center text-[var(--text-secondary)] text-xs">
            No recent Telegram posts
          </div>
        ) : (
          data?.posts.map((post) => (
            <a
              key={`${post.channel}-${post.postId}`}
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block data-row hover:!bg-[rgba(0,212,255,0.05)] cursor-pointer"
            >
              <div className="flex items-center gap-2 mb-0.5">
                <span
                  className="text-[11px] font-bold px-1.5 py-0.5 rounded shrink-0"
                  style={{
                    color: post.color,
                    backgroundColor: `${post.color}15`,
                    border: `1px solid ${post.color}30`,
                  }}
                >
                  {post.channelLabel}
                </span>
                <span title={post.date} className="text-xs text-[var(--text-secondary)] ml-auto shrink-0">
                  {timeAgo(post.date)}
                </span>
              </div>
              <p className="text-sm leading-snug text-[var(--text-primary)]">
                {post.text}
              </p>
            </a>
          ))
        )}
    </Panel>
  );
}
