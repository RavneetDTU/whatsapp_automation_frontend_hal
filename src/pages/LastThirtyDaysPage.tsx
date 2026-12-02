import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { Search, Send, Users, Eye, CheckCircle, MessageSquare, PhoneCall, UserPlus, X, ChevronUp, ChevronDown, Download } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { get, patch, post } from '../lib/api';
import { downloadLeadsCsv } from '../lib/csv';
import { ALL_LEAD_STATUSES, LEAD_SORT_OPTIONS, type LeadSort } from '../lib/leadStatuses';
import { storeNamesFromCalendars } from '../lib/branches';
import type { CalendarResponse, LeadSummary, LeadPaginatedResponse, LeadListItem, LeadStatus, Campaign } from '../types';
import { StatusBadge, OldLeadBadge } from '../components/ui/Badge';
import { Toggle } from '../components/ui/Toggle';
import { Skeleton, TableSkeleton } from '../components/ui/Spinner';
import { ErrorState, EmptyState } from '../components/ui/States';
import { Pagination } from '../components/ui/Pagination';
import { BulkTemplateModal } from '../components/leads/BulkTemplateModal';
import { LeadModal } from '../components/leads/LeadModal';

// ─── Add Lead Modal ────────────────────────────────────────────────────────────

interface AddLeadForm {
  campaign_id: string;
  full_name: string;
  phone: string;
  email: string;
}

function AddLeadModal({
  open,
  campaigns,
  onClose,
  onSuccess,
}: {
  open: boolean;
  campaigns: import('../types').Campaign[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<AddLeadForm>({
    campaign_id: '',
    full_name: '',
    phone: '',
    email: '',
  });
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setForm({ campaign_id: '', full_name: '', phone: '', email: '' });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.campaign_id || !form.full_name.trim() || !form.phone.trim()) return;
    setSubmitting(true);
    try {
      await post<unknown>('/api/leads', {
        campaign_id: form.campaign_id,
        full_name: form.full_name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
      });
      toast('success', 'Lead added successfully.');
      reset();
      onSuccess();
      onClose();
    } catch (err) {
      toast('error', (err as Error).message ?? 'Failed to add lead.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(15,23,42,0.45)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Add a Lead</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manually add a lead to an existing campaign.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <form id="add-lead-form" onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          {/* Campaign */}
          <div className="space-y-1.5">
            <label htmlFor="lead-campaign" className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Campaign <span className="text-red-500">*</span>
            </label>
            <select
              id="lead-campaign"
              required
              value={form.campaign_id}
              onChange={(e) => setForm((f) => ({ ...f, campaign_id: e.target.value }))}
              className="select w-full"
            >
              <option value="">Select a campaign…</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Full Name */}
          <div className="space-y-1.5">
            <label htmlFor="lead-name" className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Full Name <span className="text-red-500">*</span>
            </label>
            <input
              id="lead-name"
              type="text"
              required
              value={form.full_name}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="e.g. John Smith"
              className="input w-full"
              autoFocus
            />
          </div>

          {/* Phone */}
          <div className="space-y-1.5">
            <label htmlFor="lead-phone" className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Phone <span className="text-red-500">*</span>
            </label>
            <input
              id="lead-phone"
              type="tel"
              required
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="e.g. +27821234567"
              className="input w-full"
            />
          </div>

          {/* Email (optional) */}
          <div className="space-y-1.5">
            <label htmlFor="lead-email" className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Email <span className="text-slate-400 font-normal normal-case">(optional)</span>
            </label>
            <input
              id="lead-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="e.g. john@example.com"
              className="input w-full"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Cancel
          </button>
          <button
            type="submit"
            form="add-lead-form"
            disabled={submitting || !form.campaign_id || !form.full_name.trim() || !form.phone.trim()}
            className="btn-primary"
          >
            {submitting ? 'Adding…' : 'Add Lead'}
          </button>
        </div>
      </div>
    </div>
  );
}

const LIMIT = 50;
const POLL_MS = 10_000;

function SortArrows({ active, direction }: { active: boolean; direction: 'asc' | 'desc' }) {
  return (
    <span className="inline-flex flex-col -space-y-1 ml-0.5" aria-hidden>
      <ChevronUp size={11} className={active && direction === 'asc' ? 'text-indigo-600' : 'text-slate-300'} />
      <ChevronDown size={11} className={active && direction === 'desc' ? 'text-indigo-600' : 'text-slate-300'} />
    </span>
  );
}

function When({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-slate-300">—</span>;
  return <span className="tabular-nums">{format(new Date(value), 'MMM d, HH:mm')}</span>;
}

function MetricStat({ label, value, color, icon: Icon }: {
  label: string; value: number | string; color: string; icon: React.ElementType;
}) {
  return (
    <div className="card p-4 flex items-center gap-3.5">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${color}`}>
        <Icon size={16} className="text-white" />
      </div>
      <div>
        <p className="text-lg font-bold text-slate-900 leading-none">{value}</p>
        <p className="text-xs text-slate-500 font-medium mt-1">{label}</p>
      </div>
    </div>
  );
}

export function LastThirtyDaysPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [campaignFilter, setCampaignFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<LeadStatus | ''>('');
  const [sort, setSort] = useState<LeadSort>('last_activity_desc');
  const [offset, setOffset] = useState(0);
  const [selectedLead, setSelectedLead] = useState<string | null>(null);
  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [selected, setSelected] = useState<Record<string, LeadListItem>>({});
  const [templateOpen, setTemplateOpen] = useState(false);
  const headerCheckboxRef = useRef<HTMLInputElement>(null);

  const summaryQuery = useQuery<LeadSummary>({
    queryKey: ['leads-summary'],
    queryFn: () => get<LeadSummary>('/api/leads/summary?window_days=30'),
    refetchInterval: POLL_MS,
  });

  const listKey = { statusFilter, campaignFilter, branchFilter, sort, offset, search: debouncedSearch };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setOffset(0);
  }, [debouncedSearch]);

  const leadsQuery = useQuery<LeadPaginatedResponse>({
    queryKey: ['leads', listKey],
    queryFn: () => {
      const params = new URLSearchParams({
        days: '30',
        sort,
        limit: String(LIMIT),
        offset: String(offset),
      });
      if (statusFilter) params.set('status', statusFilter);
      if (campaignFilter) params.set('campaign_id', campaignFilter);
      if (branchFilter) params.set('branch', branchFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      return get<LeadPaginatedResponse>(`/api/leads?${params}`);
    },
    refetchInterval: POLL_MS,
  });

  const campaignsQuery = useQuery<Campaign[]>({
    queryKey: ['campaigns'],
    queryFn: () => get<Campaign[]>('/api/campaigns?limit=100'),
  });

  const calendarsQuery = useQuery<CalendarResponse[]>({
    queryKey: ['calendars'],
    queryFn: () => get<CalendarResponse[]>('/api/calendars'),
  });
  const branchOptions = storeNamesFromCalendars(calendarsQuery.data);

  const aiMutation = useMutation({
    mutationFn: ({ leadId, ai_mode }: { leadId: string; ai_mode: boolean }) =>
      patch<LeadListItem>(`/api/leads/${leadId}`, { ai_mode }),
    onMutate: async ({ leadId, ai_mode }) => {
      const key = ['leads', listKey];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<LeadPaginatedResponse>(key);
      qc.setQueryData<LeadPaginatedResponse>(key, (old) =>
        old ? { ...old, items: old.items.map((l) => l.id === leadId ? { ...l, ai_mode } : l) } : old,
      );
      return { prev, key };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev);
      toast('error', 'Failed to update AI mode.');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['leads'] }),
  });

  const filtered = leadsQuery.data?.items ?? [];
  const suggestions = debouncedSearch ? filtered.slice(0, 8) : [];
  const showSuggestions = searchFocused && search.trim().length > 0 && suggestions.length > 0;

  function chooseSuggestion(lead: LeadListItem) {
    const digits = search.replace(/\D/g, '');
    const numeric = digits.length >= 3 && !/[a-z]/i.test(search);
    setSearch(numeric ? lead.phone : lead.full_name);
    setSearchFocused(false);
  }

  const selectedCount = Object.keys(selected).length;
  const pageSelectedCount = filtered.filter((lead) => selected[lead.id]).length;
  const allPageSelected = filtered.length > 0 && pageSelectedCount === filtered.length;

  useEffect(() => {
    if (!headerCheckboxRef.current) return;
    headerCheckboxRef.current.indeterminate = pageSelectedCount > 0 && !allPageSelected;
  }, [pageSelectedCount, allPageSelected]);

  function toggleLead(lead: LeadListItem) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[lead.id]) delete next[lead.id];
      else next[lead.id] = lead;
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = { ...prev };
      if (allPageSelected) {
        for (const lead of filtered) delete next[lead.id];
      } else {
        for (const lead of filtered) next[lead.id] = lead;
      }
      return next;
    });
  }

  function changeSort(next: LeadSort) {
    setSort(next);
    setOffset(0);
    setSelected({});
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
            <span>Dashboard</span>
            <span>/</span>
            <span className="text-indigo-600">Lead Logs</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Lead Activity & Logs</h1>
          <p className="text-xs text-slate-500 mt-0.5">Real-time status tracking for all inbound Meta ad leads from the last 30 days.</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            id="add-lead-btn"
            onClick={() => setAddLeadOpen(true)}
            className="btn-secondary"
          >
            <UserPlus size={15} />
            Add a lead
          </button>
          <button
            onClick={() => navigate('/whatsapp')}
            className="btn-primary"
          >
            <MessageSquare size={16} />
            Open WhatsApp - Leads →
          </button>
        </div>
      </div>

      {/* Stat Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {summaryQuery.isLoading ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)
        ) : (
          <>
            <MetricStat label="Total Inbound" value={summaryQuery.data?.total ?? 0} color="bg-indigo-600" icon={Users} />
            <MetricStat label="New Leads" value={summaryQuery.data?.new ?? 0} color="bg-cyan-600" icon={Users} />
            <MetricStat label="Template Sent" value={summaryQuery.data?.template_sent ?? 0} color="bg-slate-700" icon={Send} />
            <MetricStat label="Unread" value={summaryQuery.data?.unread ?? 0} color="bg-amber-600" icon={Eye} />
            <MetricStat label="Responded" value={summaryQuery.data?.responded ?? 0} color="bg-emerald-600" icon={CheckCircle} />
          </>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="card px-3 py-2">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(200px,1.3fr)_repeat(4,minmax(0,1fr))]">
          <div className="relative col-span-2 lg:col-span-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search name or phone"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchFocused(true);
              }}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 150)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchFocused(false);
                if (e.key === 'Enter' && suggestions[0]) {
                  e.preventDefault();
                  chooseSuggestion(suggestions[0]);
                }
              }}
              className="input pl-8 py-1.5 text-xs bg-slate-50 border-slate-200 focus:bg-white"
              aria-autocomplete="list"
              aria-expanded={showSuggestions}
            />
            {showSuggestions && (
              <ul
                className="absolute z-30 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
                role="listbox"
              >
                {suggestions.map((lead) => (
                  <li key={lead.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => chooseSuggestion(lead)}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50"
                    >
                      <p className="text-xs font-semibold text-slate-900 truncate">{lead.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        <span className="font-mono">{lead.phone}</span>
                        {lead.campaign_name ? ` · ${lead.campaign_name}` : ''}
                      </p>
                    </button>
                  </li>
                ))}
                {(leadsQuery.data?.total ?? 0) > suggestions.length && (
                  <li className="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-100">
                    {leadsQuery.data?.total} matches across campaigns
                  </li>
                )}
              </ul>
            )}
          </div>
          <select
            value={campaignFilter}
            onChange={(e) => { setCampaignFilter(e.target.value); setOffset(0); setSelected({}); }}
            className="select min-w-0 py-1.5 text-xs bg-slate-50 border-slate-200"
            aria-label="Filter by campaign"
          >
            <option value="">All Campaigns</option>
            {(campaignsQuery.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={branchFilter}
            onChange={(e) => { setBranchFilter(e.target.value); setOffset(0); setSelected({}); }}
            className="select min-w-0 py-1.5 text-xs bg-slate-50 border-slate-200"
            aria-label="Filter by branch"
          >
            <option value="">All branches</option>
            {branchOptions.map((branch) => (
              <option key={branch} value={branch}>{branch}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as LeadStatus | ''); setOffset(0); setSelected({}); }}
            className="select min-w-0 py-1.5 text-xs bg-slate-50 border-slate-200"
            aria-label="Filter by status"
          >
            <option value="">All Statuses</option>
            {ALL_LEAD_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => { setSort(e.target.value as LeadSort); setOffset(0); setSelected({}); }}
            className="select min-w-0 py-1.5 text-xs bg-slate-50 border-slate-200"
            aria-label="Sort leads"
          >
            {LEAD_SORT_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      {selectedCount > 0 && (
        <div className="card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-slate-700">
            {selectedCount} lead{selectedCount === 1 ? '' : 's'} selected
            <button
              type="button"
              onClick={() => setSelected({})}
              className="ml-3 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Clear
            </button>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => downloadLeadsCsv(Object.values(selected))}
            >
              <Download size={15} />
              Export CSV
            </button>
            <button type="button" className="btn-primary" onClick={() => setTemplateOpen(true)}>
              <Send size={15} />
              Send template
            </button>
          </div>
        </div>
      )}

      {/* Clean White Table Container */}
      <div className="card overflow-hidden">
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col className="w-10" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[10%]" />
              <col className="w-[10%]" />
            </colgroup>
            <thead className="bg-slate-50/80 border-b border-slate-200/80">
              <tr>
                <th className="px-3 py-3">
                  <input
                    ref={headerCheckboxRef}
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={togglePage}
                    disabled={filtered.length === 0}
                    aria-label="Select all leads on this page"
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Contact</th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Campaign</th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <button
                    type="button"
                    onClick={() => {
                      changeSort(sort === 'created_desc' ? 'created_asc' : 'created_desc');
                    }}
                    className="inline-flex items-center tracking-normal hover:text-slate-800"
                    aria-label="Sort by created date"
                  >
                    Created
                    <SortArrows active={sort === 'created_asc' || sort === 'created_desc'} direction={sort === 'created_asc' ? 'asc' : 'desc'} />
                  </button>
                </th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Status</th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Branch</th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <button
                    type="button"
                    onClick={() => {
                      changeSort(sort === 'last_reply_desc' ? 'last_reply_asc' : 'last_reply_desc');
                    }}
                    className="inline-flex items-center tracking-normal hover:text-slate-800"
                    aria-label="Sort by last reply"
                  >
                    Last reply
                    <SortArrows active={sort === 'last_reply_asc' || sort === 'last_reply_desc'} direction={sort === 'last_reply_asc' ? 'asc' : 'desc'} />
                  </button>
                </th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">AI</th>
                <th className="text-left px-3 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leadsQuery.isLoading ? (
                <tr><td colSpan={9}><TableSkeleton rows={8} cols={8} /></td></tr>
              ) : leadsQuery.error ? (
                <tr><td colSpan={9}><ErrorState message={(leadsQuery.error as Error).message} onRetry={leadsQuery.refetch} /></td></tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyState title="No leads matched filters" description="Try clearing your search query or dropdown selections." />
                  </td>
                </tr>
              ) : (
                filtered.map((lead) => (
                  <tr
                    key={lead.id}
                    className={`cursor-pointer transition-colors duration-150 ${
                      selected[lead.id] ? 'bg-indigo-50/70 hover:bg-indigo-50' : 'hover:bg-slate-50/80'
                    }`}
                    onClick={() => setSelectedLead(lead.id)}
                  >
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={!!selected[lead.id]}
                        onChange={() => toggleLead(lead)}
                        aria-label={`Select ${lead.full_name}`}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-slate-900 leading-tight truncate">{lead.full_name}</p>
                      <p className="font-mono text-xs text-slate-500 mt-0.5 truncate">{lead.phone}</p>
                    </td>
                    <td className="px-3 py-3 text-slate-700 truncate" title={lead.campaign_name ?? 'Direct Inbound'}>
                      {lead.campaign_name ?? 'Direct Inbound'}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      <When value={lead.created_at} />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1 min-w-0">
                        <StatusBadge status={lead.status} compact />
                        {lead.is_old_lead && <OldLeadBadge reason={lead.old_lead_reason} />}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-700 truncate" title={lead.branch ?? undefined}>
                      {lead.branch?.replace(/ Branch$/, '') ?? '—'}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      <When value={lead.last_reply_at} />
                    </td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <div title={lead.is_old_lead ? 'AI mode disabled for historical leads' : undefined}>
                        <Toggle
                          enabled={lead.is_old_lead ? false : lead.ai_mode}
                          onChange={(val) => {
                            if (!lead.is_old_lead) {
                              aiMutation.mutate({ leadId: lead.id, ai_mode: val });
                            }
                          }}
                          size="sm"
                          color="indigo"
                          label="Toggle AI mode"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => navigate('/whatsapp')}
                          className="p-1.5 rounded-lg border border-slate-200 text-emerald-600 hover:bg-slate-50 transition-colors"
                          title="Open WhatsApp Chat"
                          aria-label="Open WhatsApp Chat"
                        >
                          <MessageSquare size={14} />
                        </button>
                        <button
                          onClick={() => toast('info', 'Call audio logging feature is available for voice-agent calls.')}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-600 hover:bg-slate-50 transition-colors"
                          title="Play Call Audio"
                          aria-label="Play Call Audio"
                        >
                          <PhoneCall size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        {leadsQuery.data && (
          <Pagination
            total={leadsQuery.data.total}
            limit={LIMIT}
            offset={offset}
            onPageChange={setOffset}
          />
        )}
      </div>

      {selectedLead && (
        <LeadModal leadId={selectedLead} open={!!selectedLead} onClose={() => setSelectedLead(null)} />
      )}

      <BulkTemplateModal
        open={templateOpen}
        leads={Object.values(selected)}
        onClose={() => setTemplateOpen(false)}
        onSent={() => setSelected({})}
      />

      {/* Add Lead modal */}
      <AddLeadModal
        open={addLeadOpen}
        campaigns={campaignsQuery.data ?? []}
        onClose={() => setAddLeadOpen(false)}
        onSuccess={() => {
          qc.invalidateQueries({ queryKey: ['leads'] });
          qc.invalidateQueries({ queryKey: ['leads-summary'] });
        }}
      />
    </div>
  );
}
