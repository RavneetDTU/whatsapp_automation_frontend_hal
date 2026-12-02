import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { MessageSquare, Search } from 'lucide-react';
import { get } from '../lib/api';
import type { OtherChatListItem } from '../types';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState, ErrorState } from '../components/ui/States';
import { OtherChatThread } from '../components/chat/OtherChatThread';

const POLL_MS = 10_000;

function getInitials(name: string): string {
  if (!name) return '?';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function WhatsAppOthersPage() {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const chatsQuery = useQuery<OtherChatListItem[]>({
    queryKey: ['other-chats', { search }],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search) params.set('search', search);
      return get<OtherChatListItem[]>(`/api/inbox/others?${params}`);
    },
    refetchInterval: POLL_MS,
  });

  const selected = (chatsQuery.data ?? []).find((chat) => chat.id === selectedId) ?? null;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-100">
      <div className="w-[35%] min-w-[320px] max-w-[420px] shrink-0 flex flex-col border-r border-slate-200 bg-white shadow-soft">
        <div className="px-3 py-2.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">WhatsApp - Others</h2>
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              Manual
            </span>
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search contacts or chats…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input pl-8 py-1.5 text-xs rounded-full bg-white border-slate-200 focus:border-indigo-500 shadow-sm"
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
            Chats that are not leads. Replies are manual. Jarvis HAL does not answer here.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {chatsQuery.isLoading ? (
            <div className="flex justify-center py-12"><Spinner size="md" /></div>
          ) : chatsQuery.error ? (
            <ErrorState message={(chatsQuery.error as Error).message} onRetry={chatsQuery.refetch} />
          ) : (chatsQuery.data ?? []).length === 0 ? (
            <EmptyState title="No other chats" description="Non-lead WhatsApp chats from the last 15 days appear here." />
          ) : (
            (chatsQuery.data ?? []).map((chat) => {
              const isSelected = selectedId === chat.id;
              return (
                <button
                  key={chat.id}
                  onClick={() => setSelectedId(chat.id)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 text-left transition-all duration-150 relative ${
                    isSelected
                      ? 'bg-indigo-50/70 border-l-4 border-indigo-600'
                      : 'hover:bg-slate-50 border-l-4 border-transparent'
                  }`}
                >
                  <div className={`w-11 h-11 rounded-full flex items-center justify-center text-xs font-bold shrink-0 shadow-sm ${
                    chat.unread
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                  }`}>
                    {getInitials(chat.display_name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-center mb-0.5 gap-2">
                      <span className={`text-sm truncate min-w-0 ${chat.unread ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                        {chat.display_name}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 font-medium">
                        {formatDistanceToNow(new Date(chat.last_activity_at), { addSuffix: false })}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400 truncate">{chat.phone}</p>
                    <p className="text-xs text-slate-500 truncate leading-relaxed">
                      {chat.last_message_preview || 'No messages yet'}
                    </p>
                  </div>
                  {chat.unread && (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 shadow-sm" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col min-w-0 bg-[#E5DDD5]/20 relative">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 select-none bg-white">
            <div className="w-20 h-20 rounded-full bg-slate-50 flex items-center justify-center mb-4 text-slate-500 shadow-md border border-slate-200">
              <MessageSquare size={36} />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-1">WhatsApp - Others</h2>
            <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
              Select a chat to read the history and send a manual reply. These numbers are not leads, and Jarvis HAL will not reply.
            </p>
          </div>
        ) : (
          <OtherChatThread chat={selected} />
        )}
      </div>
    </div>
  );
}
