export type BatchWeld = {
  key: string;
  number: string;
  label: string;
  photoCount: number;
  dimension?: string;
};

export function suggestedWeldSlots(welds: BatchWeld[], photosPerWeld: number) {
  return welds.flatMap((weld) =>
    Array.from({ length: Math.max(0, photosPerWeld - weld.photoCount) }, () => weld.key),
  );
}

export function batchWeldDimensions(welds: BatchWeld[], edits: Record<string, string>) {
  let last = '';
  let edited: string | undefined;
  return new Map(
    welds.map((weld) => {
      edited = edits[weld.key] ?? edited;
      last = edited ?? (weld.dimension?.trim() ? weld.dimension : last);
      return [weld.key, last];
    }),
  );
}
