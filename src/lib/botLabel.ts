export function botLabel(slot: number, name?: string | null): string {
  const trimmed = (name ?? '').trim();
  return trimmed || `Bot ${slot}`;
}
