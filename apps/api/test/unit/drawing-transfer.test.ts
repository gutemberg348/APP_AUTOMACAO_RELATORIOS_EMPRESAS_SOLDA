import { expect, it } from 'vitest';
import {
  drawingTransferData,
  drawingTransferSchema,
  newDrawingData,
  type DrawingData,
} from '@weldcosta/shared';

it('packages editable geometry, labels and shared image references without carrying inspection data', () => {
  const image = {
    id: 'photo',
    type: 'image',
    mediaKey: 'original-photo',
    x: 450,
    y: 300,
    width: 240,
    height: 180,
    rotation: 15,
    crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
  } as const;
  const drawing: DrawingData = {
    ...newDrawingData(),
    title: 'Linha de vapor',
    notes: 'Observação interna',
    notesDrawing: { elements: [] },
    elements: [
      { ...image },
      { ...image, id: 'another-view', rotation: 0 },
      {
        id: 'mark',
        type: 'point',
        reportPointId: 'old-point',
        x: 55,
        y: 100,
        labelX: 70,
        labelY: 95,
      },
      { id: 'old-marker', type: 'marker', number: '08', x: 75, y: 120, acceptable: false },
    ],
  };
  const portable = drawingTransferData(drawing, [
    { id: 'old-point', number: '07', data: { acceptable: true } },
  ]);
  const imageBytes =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCFUAAAAASUVORK5CYII=';
  const file = {
    format: 'weldcosta-drawing',
    version: 1,
    drawing: portable.drawing,
    images: [{ key: 'image-1', mimeType: 'image/png', base64: imageBytes }],
  };
  const restored = drawingTransferSchema.parse(JSON.parse(JSON.stringify(file)));
  expect([...portable.imageKeys]).toEqual([['original-photo', 'image-1']]);
  expect(restored.drawing.elements).toEqual([
    { ...image, mediaKey: 'image-1' },
    { ...image, id: 'another-view', rotation: 0, mediaKey: 'image-1' },
    { id: 'mark', type: 'marker', number: '07', x: 55, y: 100, labelX: 70, labelY: 95 },
    { id: 'old-marker', type: 'marker', number: '08', x: 75, y: 120 },
  ]);
  expect(restored.drawing.notes).toBe('');
  expect(restored.drawing.notesDrawing).toBeUndefined();
  expect(drawing.elements[2]).toHaveProperty('reportPointId', 'old-point');
  expect(drawingTransferSchema.safeParse({ ...file, images: [] }).success).toBe(false);
  expect(
    drawingTransferSchema.safeParse({
      ...file,
      images: [{ ...file.images[0], mimeType: 'image/webp' }],
    }).success,
  ).toBe(false);
  expect(drawingTransferSchema.safeParse({ ...file, drawing }).success).toBe(false);
});
