import { pointKey, type DrawingPoint, type ReportDrawing } from '@weldcosta/shared';

export function nextDrawingPoint<T extends DrawingPoint>(points: T[], drawings: ReportDrawing[]) {
  const marked = new Set<string>();
  const markers: string[] = [];
  for (const { data } of drawings) {
    for (const element of data.elements) {
      if (element.type === 'point') marked.add(element.reportPointId);
      if (element.type === 'marker') markers.push(element.number);
    }
  }

  const pattern = /^(.*?)(\d+)$/;
  const last = (points.at(-1)?.number ?? markers.at(-1) ?? '').trim().match(pattern);
  const prefix = last?.[1] ?? '';
  let width = 1;
  const used = new Map<bigint, T | null>();
  const numberInSeries = (label: string) => {
    const match = label.trim().match(pattern);
    if (!match || match[1]!.toUpperCase() !== prefix.toUpperCase()) return undefined;
    const digits = match[2]!;
    if (digits.startsWith('0')) width = Math.max(width, digits.length);
    return BigInt(digits);
  };

  for (const point of points) {
    const n = numberInSeries(point.number);
    if (n !== undefined)
      used.set(n, !pointKey(point) || marked.has(pointKey(point)) || used.has(n) ? null : point);
  }
  for (const marker of markers) {
    const n = numberInSeries(marker);
    if (n !== undefined) used.set(n, null);
  }

  // Keep the user's starting number and fill holes left by removed marks or points.
  let first: bigint | undefined;
  for (const n of used.keys()) {
    if (first === undefined || n < first) first = n;
  }
  let next = first ?? 1n;
  while (used.get(next) === null) next++;
  const point = used.get(next) ?? undefined;
  return { number: point?.number ?? prefix + next.toString().padStart(width, '0'), point };
}
