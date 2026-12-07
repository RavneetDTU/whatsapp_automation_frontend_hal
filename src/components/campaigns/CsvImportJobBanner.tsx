import { useMutation, useQueryClient } from '@tanstack/react-query';
import { post } from '../../lib/api';
import type { CsvImportJob } from '../../types';

function minutesUntil(isoTime: string | null): number | null {
  if (!isoTime) return null;
  const ms = new Date(isoTime).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.ceil(ms / 60000));
}

function statusCopy(job: CsvImportJob): string {
  const noun = job.send_templates ? 'sent' : 'saved';
  const verb = job.send_templates ? 'Sending template' : 'Saving leads';
  if (job.status === 'queued') {
    return `CSV queued — ${job.total.toLocaleString()} lead${job.total === 1 ? '' : 's'} ready.`;
  }
  if (job.status === 'sending') {
    const wait = minutesUntil(job.next_batch_at);
    const next =
      job.send_templates && wait !== null && job.pending > 0
        ? ` Next ${Math.min(job.batch_size, job.pending)} in ${wait} min.`
        : '';
    return `${verb} — ${job.sent.toLocaleString()} of ${job.total.toLocaleString()} ${noun}.${next}`;
  }
  if (job.status === 'cancelled') {
    return `CSV import cancelled — ${job.sent.toLocaleString()} ${noun}, ${job.pending.toLocaleString()} not sent.`;
  }
  if (job.status === 'failed') {
    return job.error_message || 'CSV import failed.';
  }
  const skipped = job.skipped_at_check
    ? `, ${job.skipped_at_check.toLocaleString()} skipped at check`
    : '';
  const failed = job.failed ? `, ${job.failed.toLocaleString()} failed` : '';
  return `CSV import complete — ${job.sent.toLocaleString()} ${noun}${skipped}${failed}.`;
}

export function CsvImportJobBanner({
  campaignId,
  job,
}: {
  campaignId: string;
  job: CsvImportJob;
}) {
  const qc = useQueryClient();
  const active = job.status === 'queued' || job.status === 'sending';
  const cancelMutation = useMutation({
    mutationFn: () => post<CsvImportJob>(`/api/campaigns/${campaignId}/leads/import-jobs/${job.id}/cancel`, {}),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['csv-import-job', campaignId] });
      qc.invalidateQueries({ queryKey: ['campaign-leads', campaignId] });
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
  });

  const percent = job.total > 0 ? Math.min(100, Math.round(((job.sent + job.failed) / job.total) * 100)) : 0;

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-indigo-950">{statusCopy(job)}</p>
        {active ? (
          <button
            type="button"
            className="btn-secondary shrink-0 text-xs"
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
          >
            Cancel
          </button>
        ) : null}
      </div>
      {active ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-indigo-100">
          <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  );
}
