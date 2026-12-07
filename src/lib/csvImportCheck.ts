import { formatStoreList } from './branches';

export const MAX_CSV_ROWS = 10_000;
export const MAX_CSV_BYTES = 15 * 1024 * 1024;
export const DEFAULT_BATCH_SIZE = 50;
export const MIN_BATCH_SIZE = 10;
export const MAX_BATCH_SIZE = 100;
export const DEFAULT_INTERVAL_MINUTES = 6;
export const MIN_INTERVAL_MINUTES = 3;
export const MAX_INTERVAL_MINUTES = 30;
export const CHECK_CHUNK = 250;
const PHONE_COUNTRY_CODE = '27';

const HEADER_ALIASES: Record<string, string[]> = {
  first_name: ['first name', 'firstname', 'first_name'],
  last_name: ['last name', 'lastname', 'last_name'],
  phone: ['phone number', 'phone', 'phone no', 'mobile'],
  warehouse: ['preferred warehouse', 'warehouse', 'branch'],
  email: ['email id', 'email', 'emailid'],
  city: ['city'],
};

export interface CsvReadyRow {
  row: number;
  first_name: string;
  last_name: string;
  phone: string;
  email: string | null;
  branch: string;
  city: string | null;
}

export interface CsvProblemRow {
  row: number;
  phone: string;
  error: string;
}

export type CsvCheckResult =
  | { ok: false; message: string }
  | {
      ok: true;
      ready: CsvReadyRow[];
      problems: CsvProblemRow[];
      totalRows: number;
    };

function normHeader(value: string): string {
  return (value || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_]+/g, ' ');
}

function storeToken(value: string): string {
  const cleaned = (value || '').toLowerCase().replace(/\bbranch\b/g, '');
  return cleaned.replace(/[^a-z0-9]/g, '');
}

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = (text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      if (cell.endsWith('\r')) cell = cell.slice(0, -1);
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    if (cell.endsWith('\r')) cell = cell.slice(0, -1);
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function mapHeaders(header: string[]): Record<string, number> | string {
  const found: Record<string, number> = {};
  header.forEach((raw, index) => {
    const name = normHeader(raw);
    (Object.entries(HEADER_ALIASES) as Array<[string, string[]]>).some(([field, aliases]) => {
      if (aliases.includes(name) && found[field] === undefined) {
        found[field] = index;
        return true;
      }
      return false;
    });
  });
  if (
    found.first_name === undefined ||
    found.last_name === undefined ||
    found.phone === undefined ||
    found.warehouse === undefined
  ) {
    return 'CSV must include First name, Last name, Phone number, and Preferred warehouse columns';
  }
  return found;
}

function cell(row: string[], index: number | undefined): string {
  if (index === undefined || index >= row.length) return '';
  return (row[index] || '').trim();
}

export function normalizePhone(raw: string): string {
  let phone = (raw || '').replace(/\D/g, '');
  if (!phone) {
    throw new Error('Phone number is required');
  }
  const cc = PHONE_COUNTRY_CODE;
  if (phone.startsWith('00')) phone = phone.slice(2);
  if (phone.length === 10 && phone.startsWith('0')) {
    phone = cc + phone.slice(1);
  } else if (phone.length === 9 && !phone.startsWith(cc)) {
    phone = cc + phone;
  } else if (phone.length === 10 && !phone.startsWith(cc)) {
    phone = cc + phone;
  }
  return phone;
}

export function normalizeWarehouse(raw: string, stores: string[]): string {
  const text = (raw || '').trim();
  const names = stores.map((name) => name.trim()).filter(Boolean);
  const listed = formatStoreList(names);
  if (!names.length) {
    throw new Error('No stores are added under Store Branches. Add a store, then upload the CSV.');
  }
  if (!text) {
    throw new Error(`Preferred warehouse is required. Use a store from Store Branches: ${listed}`);
  }
  const exact = names.find((name) => name.toLowerCase() === text.toLowerCase());
  if (exact) return exact;
  const token = storeToken(text);
  const byToken = new Map(
    names.map((name) => [storeToken(name), name] as const).filter(([key]) => Boolean(key)),
  );
  const match = byToken.get(token);
  if (match) return match;
  throw new Error(`Preferred warehouse must match a store from Store Branches: ${listed}`);
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

export async function checkCsvText(
  text: string,
  stores: string[],
  onProgress?: (checked: number, total: number) => void,
): Promise<CsvCheckResult> {
  const table = parseCsvText(text);
  if (!table.length) return { ok: false, message: 'CSV is empty' };
  const header = table[0];
  const columns = mapHeaders(header);
  if (typeof columns === 'string') return { ok: false, message: columns };
  if (!stores.length) {
    return {
      ok: false,
      message: 'No stores are added under Store Branches. Add a store, then upload the CSV.',
    };
  }

  const dataRows: Array<{ row: number; cells: string[] }> = [];
  table.slice(1).forEach((raw, offset) => {
    if (!raw.some((value) => (value || '').trim())) return;
    dataRows.push({ row: offset + 2, cells: raw });
  });
  if (!dataRows.length) return { ok: false, message: 'CSV has no leads' };
  if (dataRows.length > MAX_CSV_ROWS) {
    return { ok: false, message: `CSV has more than ${MAX_CSV_ROWS.toLocaleString()} leads` };
  }

  const parsed: Array<{ ready?: CsvReadyRow; problem?: CsvProblemRow; phone?: string }> = [];
  for (let start = 0; start < dataRows.length; start += CHECK_CHUNK) {
    const chunk = dataRows.slice(start, start + CHECK_CHUNK);
    chunk.forEach(({ row, cells }) => {
      const firstName = cell(cells, columns.first_name);
      const lastName = cell(cells, columns.last_name);
      const phoneRaw = cell(cells, columns.phone);
      const email = cell(cells, columns.email) || null;
      const city = cell(cells, columns.city) || null;
      const warehouseRaw = cell(cells, columns.warehouse);
      const problems: string[] = [];
      let phone = '';
      let branch = '';
      if (!firstName || !lastName) problems.push('First name and last name are required');
      try {
        phone = normalizePhone(phoneRaw);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : 'Phone number is required');
      }
      try {
        branch = normalizeWarehouse(warehouseRaw, stores);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : 'Preferred warehouse is required');
      }
      if (problems.length) {
        parsed.push({
          phone: phone || undefined,
          problem: { row, phone: phoneRaw, error: problems.join('; ') },
        });
        return;
      }
      parsed.push({
        phone,
        ready: {
          row,
          first_name: firstName,
          last_name: lastName,
          phone,
          email,
          branch,
          city,
        },
      });
    });
    onProgress?.(Math.min(start + CHECK_CHUNK, dataRows.length), dataRows.length);
    if (start + CHECK_CHUNK < dataRows.length) await yieldToUi();
  }

  const byPhone = new Map<string, CsvReadyRow>();
  const order: string[] = [];
  const problems: CsvProblemRow[] = [];
  parsed.forEach((item) => {
    if (item.problem || !item.ready || !item.phone) {
      if (item.problem) problems.push(item.problem);
      return;
    }
    if (!byPhone.has(item.phone)) order.push(item.phone);
    byPhone.set(item.phone, item.ready);
  });
  return {
    ok: true,
    ready: order.map((phone) => byPhone.get(phone)!),
    problems,
    totalRows: dataRows.length,
  };
}

export async function checkCsvFile(
  file: File,
  stores: string[],
  onProgress?: (checked: number, total: number) => void,
): Promise<CsvCheckResult> {
  if (file.size > MAX_CSV_BYTES) {
    return { ok: false, message: 'CSV is too large (max 15 MB)' };
  }
  const text = await file.text();
  return checkCsvText(text, stores, onProgress);
}

export function estimateSendDuration(ready: number, batchSize: number, intervalMinutes: number): string {
  const size = Math.max(1, batchSize);
  const batches = Math.ceil(ready / size);
  if (ready <= 0) return 'No leads to send.';
  if (batches <= 1) return 'This file fits in one batch and goes out immediately.';
  const minutes = (batches - 1) * intervalMinutes;
  if (minutes < 60) {
    return `About ${minutes} minute${minutes === 1 ? '' : 's'} after the first batch.`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) return `About ${hours} hour${hours === 1 ? '' : 's'}.`;
  return `About ${hours} hour${hours === 1 ? '' : 's'} ${rem} minutes.`;
}
