import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleHelp, Download, Upload } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { get, post } from '../../lib/api';
import { formatStoreList, storeNamesFromCalendars } from '../../lib/branches';
import { downloadLeadImportTemplate } from '../../lib/csv';
import {
  DEFAULT_BATCH_SIZE,
  DEFAULT_INTERVAL_MINUTES,
  MAX_BATCH_SIZE,
  MAX_INTERVAL_MINUTES,
  MIN_BATCH_SIZE,
  MIN_INTERVAL_MINUTES,
  checkCsvFile,
  estimateSendDuration,
  type CsvCheckResult,
  type CsvProblemRow,
  type CsvReadyRow,
} from '../../lib/csvImportCheck';
import type { CalendarResponse, CsvImportJob, CsvImportJobResponse } from '../../types';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { CsvImportJobBanner } from './CsvImportJobBanner';

interface CsvImportModalProps {
  campaignId: string;
  autoMessage: boolean;
  assignedTemplateName: string | null;
  open: boolean;
  onClose: () => void;
}

export function CsvImportHelpButton() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const { stores } = useStoreNames();

  useEffect(() => {
    if (!open) return;
    function handleClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors"
        aria-label="CSV upload help"
        aria-expanded={open}
      >
        <CircleHelp size={16} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-elevated text-sm text-slate-600">
          <CsvFormatHelp stores={stores} />
          <CsvTemplateButton stores={stores} />
        </div>
      )}
    </div>
  );
}

function useStoreNames() {
  const query = useQuery<CalendarResponse[]>({
    queryKey: ['calendars'],
    queryFn: () => get<CalendarResponse[]>('/api/calendars'),
  });
  const stores = useMemo(() => storeNamesFromCalendars(query.data), [query.data]);
  return { ...query, stores };
}

function CsvTemplateButton({ stores }: { stores: string[] }) {
  return (
    <button type="button" onClick={() => downloadLeadImportTemplate(stores[0])} className="btn-secondary mt-3 w-full">
      <Download size={14} />
      Download template
    </button>
  );
}

function CsvFormatHelp({ stores }: { stores: string[] }) {
  const listed = formatStoreList(stores);
  return (
    <div className="space-y-2">
      <p className="font-semibold text-slate-800">CSV format</p>
      <p>
        Every row should have a name, phone, and store. Problem rows are listed after the check so you can discard the
        sheet or proceed without them.
      </p>
      <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
        <li>First name, Last name, Phone number, Preferred warehouse (required)</li>
        <li>
          Warehouse must match a store added under Store Branches
          {listed ? `: ${listed}` : '. Add a store there first.'}
        </li>
        <li>Email ID and City can be blank. City is suburb only — do not put the store there instead of warehouse.</li>
        <li>Up to 10,000 leads. Sending uses batches of 50 every 5 to 7 minutes.</li>
      </ul>
      <p className="text-xs">Phones can be +27 82…, 082…, or 2782…. Auto Message plus a selected template is what actually sends.</p>
    </div>
  );
}

export function CsvImportModal({
  campaignId,
  autoMessage,
  assignedTemplateName,
  open,
  onClose,
}: CsvImportModalProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { stores, isFetched } = useStoreNames();
  const inputRef = useRef<HTMLInputElement>(null);
  const checkId = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(0);
  const [checkTotal, setCheckTotal] = useState(0);
  const [ready, setReady] = useState<CsvReadyRow[] | null>(null);
  const [problems, setProblems] = useState<CsvProblemRow[] | null>(null);
  const [rejectMessage, setRejectMessage] = useState<string | null>(null);
  const [batchSize, setBatchSize] = useState(DEFAULT_BATCH_SIZE);
  const [intervalMinutes, setIntervalMinutes] = useState(DEFAULT_INTERVAL_MINUTES);

  const jobQuery = useQuery<CsvImportJobResponse>({
    queryKey: ['csv-import-job', campaignId],
    queryFn: () => get<CsvImportJobResponse>(`/api/campaigns/${campaignId}/leads/import-jobs/latest`),
    enabled: open,
    refetchInterval: (query) => {
      const status = query.state.data?.job?.status;
      return status === 'queued' || status === 'sending' ? 4000 : false;
    },
  });
  const job = jobQuery.data?.job ?? null;
  const jobActive = job?.status === 'queued' || job?.status === 'sending';

  const mutation = useMutation({
    mutationFn: (payload: {
      rows: CsvReadyRow[];
      batch_size: number;
      interval_minutes: number;
      skipped_at_check: number;
    }) => post<CsvImportJob>(`/api/campaigns/${campaignId}/leads/import-jobs`, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['csv-import-job', campaignId] });
      qc.invalidateQueries({ queryKey: ['campaign-leads', campaignId] });
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
      toast('success', 'CSV queued. Sending continues in the background.');
    },
    onError: (err: Error) => {
      toast('error', err.message ?? 'Failed to queue CSV.');
    },
  });

  useEffect(() => {
    if (!open || !file || !isFetched) return;
    const id = checkId.current + 1;
    checkId.current = id;
    setChecking(true);
    setChecked(0);
    setCheckTotal(0);
    setReady(null);
    setProblems(null);
    setRejectMessage(null);
    void checkCsvFile(file, stores, (done, total) => {
      if (checkId.current !== id) return;
      setChecked(done);
      setCheckTotal(total);
    }).then((result: CsvCheckResult) => {
      if (checkId.current !== id) return;
      setChecking(false);
      if (!result.ok) {
        setRejectMessage(result.message);
        return;
      }
      setReady(result.ready);
      setProblems(result.problems);
    });
  }, [file, stores, isFetched, open]);

  function resetLocal() {
    setFile(null);
    setChecking(false);
    setChecked(0);
    setCheckTotal(0);
    setReady(null);
    setProblems(null);
    setRejectMessage(null);
    mutation.reset();
    if (inputRef.current) inputRef.current.value = '';
  }

  function handleClose() {
    resetLocal();
    onClose();
  }

  function handleDiscard() {
    resetLocal();
  }

  const willSend = autoMessage && Boolean(assignedTemplateName);
  const reviewReady = ready !== null && !checking && !rejectMessage;
  const canProceed = Boolean(reviewReady && ready && ready.length > 0 && !jobActive);

  const footer = jobActive ? (
    <button onClick={handleClose} className="btn-primary">Close</button>
  ) : reviewReady ? (
    <>
      <button onClick={handleDiscard} className="btn-secondary">Discard</button>
      <button
        onClick={() =>
          ready &&
          mutation.mutate({
            rows: ready,
            batch_size: Math.min(MAX_BATCH_SIZE, Math.max(MIN_BATCH_SIZE, batchSize)),
            interval_minutes: Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, intervalMinutes)),
            skipped_at_check: problems?.length ?? 0,
          })
        }
        disabled={!canProceed || mutation.isPending}
        className="btn-primary"
      >
        {mutation.isPending ? <Spinner size="sm" /> : <Upload size={15} />}
        Proceed
      </button>
    </>
  ) : (
    <>
      <button onClick={handleClose} className="btn-secondary">Cancel</button>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Upload CSV"
      subtitle="Add leads to this campaign from a spreadsheet"
      footer={footer}
    >
      <div className="space-y-4">
        {job ? <CsvImportJobBanner campaignId={campaignId} job={job} /> : null}
        {!jobActive ? (
          <>
            <div>
              <label className="label">CSV file</label>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-indigo-700 hover:file:bg-indigo-100"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                }}
              />
              {file ? <p className="text-xs text-slate-500 mt-1">{file.name}</p> : null}
            </div>
            {checking ? (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-800">Step 1 of 2 — Checking leads</p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{ width: `${checkTotal ? Math.round((checked / checkTotal) * 100) : 8}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500">
                  {checkTotal ? `${checked.toLocaleString()} of ${checkTotal.toLocaleString()} rows` : 'Reading file…'}
                </p>
              </div>
            ) : null}
            {rejectMessage ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {rejectMessage}
              </div>
            ) : null}
            {reviewReady ? (
              <ReviewPanel
                readyCount={ready?.length ?? 0}
                problems={problems ?? []}
                batchSize={batchSize}
                intervalMinutes={intervalMinutes}
                onBatchSize={setBatchSize}
                onIntervalMinutes={setIntervalMinutes}
                willSend={willSend}
              />
            ) : null}
            {!autoMessage || !assignedTemplateName ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Leads will be saved. Turn on Auto Message and select a template to send the opener.
              </p>
            ) : null}
            <p className="text-xs text-slate-500">
              Required on every row: First name, Last name, Phone number, and Preferred warehouse
              {stores.length
                ? ` matching a Store Branches site (${formatStoreList(stores)}).`
                : '. Add a store under Store Branches first.'}
            </p>
            <button type="button" onClick={() => downloadLeadImportTemplate(stores[0])} className="btn-secondary">
              <Download size={14} />
              Download template
            </button>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            Sending continues if you close this window. Progress stays on the campaign leads page.
          </p>
        )}
      </div>
    </Modal>
  );
}

function ReviewPanel({
  readyCount,
  problems,
  batchSize,
  intervalMinutes,
  onBatchSize,
  onIntervalMinutes,
  willSend,
}: {
  readyCount: number;
  problems: CsvProblemRow[];
  batchSize: number;
  intervalMinutes: number;
  onBatchSize: (value: number) => void;
  onIntervalMinutes: (value: number) => void;
  willSend: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium text-slate-800">Step 1 of 2 — Check complete</p>
        <p className="text-sm text-slate-600 mt-1">
          {readyCount.toLocaleString()} lead{readyCount === 1 ? '' : 's'} ready
          {problems.length
            ? `, ${problems.length.toLocaleString()} with a problem (they will be skipped)`
            : ''}
          .
        </p>
      </div>
      {problems.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 overflow-hidden">
          <p className="px-3 py-2 text-xs font-semibold text-amber-900">
            {problems.length} row{problems.length === 1 ? '' : 's'} will be skipped
          </p>
          <ul className="max-h-40 overflow-y-auto divide-y divide-amber-100 bg-white">
            {problems.map((item) => (
              <li key={`${item.row}-${item.phone}-${item.error}`} className="px-3 py-2 text-xs text-slate-700">
                Row {item.row}{item.phone ? ` (${item.phone})` : ''}: {item.error}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="rounded-xl border border-slate-200 p-3 space-y-3">
        <p className="text-xs font-semibold text-slate-800">Step 2 — Send in batches</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-slate-600">
            Leads per batch
            <input
              type="number"
              min={MIN_BATCH_SIZE}
              max={MAX_BATCH_SIZE}
              value={batchSize}
              onChange={(event) => onBatchSize(Number(event.target.value) || DEFAULT_BATCH_SIZE)}
              className="input mt-1"
            />
          </label>
          <label className="text-xs text-slate-600">
            Minutes between batches
            <input
              type="number"
              min={MIN_INTERVAL_MINUTES}
              max={MAX_INTERVAL_MINUTES}
              value={intervalMinutes}
              onChange={(event) => onIntervalMinutes(Number(event.target.value) || DEFAULT_INTERVAL_MINUTES)}
              className="input mt-1"
            />
          </label>
        </div>
        <p className="text-xs text-slate-500">
          50 leads every 5 to 7 minutes is the sweet spot. A full 10,000-lead file takes about 20 hours. Bigger batches
          or shorter gaps are more likely to get the WhatsApp number limited.
        </p>
        {willSend ? (
          <p className="text-xs text-slate-600">
            {estimateSendDuration(readyCount, batchSize, intervalMinutes)}
          </p>
        ) : (
          <p className="text-xs text-slate-500">Batch pacing applies when Auto Message and a template are on.</p>
        )}
      </div>
    </div>
  );
}
