import { z } from 'zod';
import { drawingDataSchema, pointKey, type DrawingData, type DrawingPoint } from './drawings';

export const maxDrawingImageBytes = 10 * 1024 * 1024;
export const maxDrawingImagesBytes = 30 * 1024 * 1024;
export const maxDrawingFileBytes = 48 * 1024 * 1024;

export const drawingImageBytes = (encoded: string) =>
  (encoded.length / 4) * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);

const imageMimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
export function drawingTransferImageMime(
  encoded: string,
): (typeof imageMimeTypes)[number] | undefined {
  let header: string;
  try {
    header = atob(encoded.slice(0, 16));
  } catch {
    return undefined;
  }
  if (header.startsWith(String.fromCharCode(255, 216, 255))) return 'image/jpeg';
  if (header.startsWith(String.fromCharCode(137) + 'PNG\r\n\x1a\n')) return 'image/png';
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

const transferImage = z
  .strictObject({
    key: z.string().regex(/^image-[1-9][0-9]{0,2}$/),
    mimeType: z.enum(imageMimeTypes),
    base64: z
      .string()
      .min(16)
      .max(Math.ceil(maxDrawingImageBytes / 3) * 4),
  })
  .refine(({ base64, mimeType }) => {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return (
      base64.length % 4 === 0 &&
      !/[^a-zA-Z0-9+/]/.test(base64.slice(0, base64.length - padding)) &&
      drawingImageBytes(base64) <= maxDrawingImageBytes &&
      drawingTransferImageMime(base64) === mimeType
    );
  }, 'Imagem inválida no arquivo do desenho.');

export const drawingTransferSchema = z
  .strictObject({
    format: z.literal('weldcosta-drawing'),
    version: z.literal(1),
    drawing: drawingDataSchema,
    images: z.array(transferImage).max(600),
  })
  .superRefine(({ drawing, images }, ctx) => {
    const references = new Set(
      drawing.elements.flatMap((element) => (element.type === 'image' ? [element.mediaKey] : [])),
    );
    const keys = new Set(images.map(({ key }) => key));
    if (
      keys.size !== images.length ||
      references.size !== keys.size ||
      [...references].some((key) => !keys.has(key))
    )
      ctx.addIssue({
        code: 'custom',
        path: ['images'],
        message: 'Imagens incompletas no arquivo do desenho.',
      });
    if (
      images.reduce((size, image) => size + drawingImageBytes(image.base64), 0) >
      maxDrawingImagesBytes
    )
      ctx.addIssue({
        code: 'custom',
        path: ['images'],
        message: 'O desenho ultrapassa 30 MB de imagens.',
      });
    if (
      drawing.notes ||
      drawing.notesDrawing ||
      drawing.elements.some(
        (element) =>
          element.type === 'point' ||
          (element.type === 'marker' && element.acceptable !== undefined),
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['drawing'],
        message: 'O arquivo contém dados de outro relatório.',
      });
  });
export type DrawingTransfer = z.infer<typeof drawingTransferSchema>;

export function drawingTransferData(data: DrawingData, points: DrawingPoint[]) {
  const numbers = new Map(points.map((point) => [pointKey(point), point.number.trim()]));
  const imageKeys = new Map<string, string>();
  const drawing: DrawingData = {
    ...data,
    notes: '',
    notesDrawing: undefined,
    elements: data.elements.map((element) => {
      if (element.type === 'point') {
        const { reportPointId, ...marker } = element;
        return { ...marker, type: 'marker', number: numbers.get(reportPointId) || '?' };
      }
      if (element.type === 'marker') return { ...element, acceptable: undefined };
      if (element.type !== 'image') return element;
      let key = imageKeys.get(element.mediaKey);
      if (!key) {
        key = 'image-' + (imageKeys.size + 1);
        imageKeys.set(element.mediaKey, key);
      }
      return { ...element, mediaKey: key };
    }),
  };
  return { drawing, imageKeys };
}
