import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { getDocumentAsync } from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import {
  drawingId,
  drawingImageBytes,
  drawingTransferData,
  drawingTransferImageMime,
  drawingTransferSchema,
  maxDrawingFileBytes,
  maxDrawingImageBytes,
  maxDrawingImagesBytes,
  type DrawingData,
  type DrawingPoint,
  type DrawingTransfer,
  type ReportMedia,
} from '@weldcosta/shared';
import { api } from '../../services/api';
import { offlineDisk } from '../../services/offline-disk';
import { currentOfflineScope, keepReportAsset } from '../../services/offline-files';
import { useAuth } from '../../stores/auth';
import { drawingImageAspect, drawingImageDataUrl } from './drawing-images';
import type { ReportPhotoDraft } from './report-photo-drafts';

const fileLimit = 'O arquivo do desenho pode ter até 48 MB.';
const imageLimit = 'Cada imagem do desenho pode ter até 10 MB.';

async function imageFromBlob(blob: Blob) {
  if (blob.size > maxDrawingImageBytes) throw new Error(imageLimit);
  return (await drawingImageDataUrl(blob)).split(',')[1] ?? '';
}

export async function makeDrawingTransfer({
  data,
  points,
  reportId,
  media,
  uris = {},
  accountId,
}: {
  data: DrawingData;
  points: DrawingPoint[];
  reportId?: string;
  media: ReportMedia[];
  uris?: Record<string, string>;
  accountId: string;
}): Promise<DrawingTransfer> {
  const { drawing, imageKeys } = drawingTransferData(data, points);
  const images: DrawingTransfer['images'] = [];
  let total = 0;
  for (const [mediaKey, key] of imageKeys) {
    const uri = uris[mediaKey];
    let base64 = '';
    if (uri?.startsWith('data:')) {
      base64 = uri.split(',')[1] ?? '';
    } else if (uri?.startsWith('file:') && Platform.OS !== 'web') {
      const file = new File(uri);
      if (file.size > maxDrawingImageBytes) throw new Error(imageLimit);
      base64 = await file.base64();
    } else if (uri) {
      const response = await fetch(uri);
      if (response.ok) base64 = await imageFromBlob(await response.blob());
    } else if (reportId) {
      const image = media.find(
        (item) =>
          item.sectionKey === 'drawing' &&
          (item.clientUploadId === mediaKey || item.id === mediaKey),
      );
      if (image)
        base64 = await imageFromBlob(
          await api<Blob>('/reports/' + reportId + '/media/' + image.id, { accountId }, true, true),
        );
    }
    const mimeType = drawingTransferImageMime(base64);
    if (!mimeType)
      throw new Error(
        'Uma imagem do desenho está indisponível. Abra o relatório de origem e confira a imagem.',
      );
    const size = drawingImageBytes(base64);
    if (size > maxDrawingImageBytes) throw new Error(imageLimit);
    total += size;
    if (total > maxDrawingImagesBytes)
      throw new Error('O desenho pode levar até 30 MB de imagens.');
    images.push({ key, mimeType, base64 });
  }
  return drawingTransferSchema.parse({ format: 'weldcosta-drawing', version: 1, drawing, images });
}

export async function pickDrawingTransfer() {
  const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, base64: false });
  if (result.canceled) return undefined;
  const asset = result.assets[0]!;
  if (asset.size && asset.size > maxDrawingFileBytes) throw new Error(fileLimit);
  const file =
    Platform.OS === 'web'
      ? (asset.file ?? (await (await fetch(asset.uri)).blob()))
      : new File(asset.uri);
  if (file.size > maxDrawingFileBytes) throw new Error(fileLimit);
  try {
    const parsed = drawingTransferSchema.safeParse(JSON.parse(await file.text()));
    if (parsed.success) return parsed.data;
  } catch {
    // Arbitrary files may be selected on mobile so the JSON format can be shared by any app.
  }
  throw new Error('Selecione um arquivo de desenho válido, exportado pelo Weldsolda.');
}

export async function exportDrawingTransfer(payload: DrawingTransfer) {
  const title = payload.drawing.title
    .replace(/[^\p{L}\p{N} _-]/gu, ' ')
    .trim()
    .slice(0, 85);
  const name = (title || 'Desenho') + '.weld-desenho.json';
  const content = JSON.stringify(payload);
  if (content.length > maxDrawingFileBytes) throw new Error(fileLimit);
  if (Platform.OS === 'web') {
    const blob = new Blob([content], { type: 'application/json' });
    if (blob.size > maxDrawingFileBytes) throw new Error(fileLimit);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  if (!(await Sharing.isAvailableAsync()))
    throw new Error('O compartilhamento de arquivos não está disponível neste dispositivo.');
  const folder = new Directory(Paths.cache, 'drawing-export-' + drawingId());
  folder.create({ intermediates: true });
  const file = new File(folder, name);
  file.create();
  await file.write(content);
  if (file.size > maxDrawingFileBytes) {
    folder.delete();
    throw new Error(fileLimit);
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Compartilhar desenho editável',
  });
}

export async function stageDrawingTransfer(payload: DrawingTransfer, accountId: string) {
  const assertAccount = () => {
    if (useAuth.getState().session?.user.id !== accountId)
      throw new Error('A conta mudou. Abra o relatório novamente para importar o desenho.');
  };
  assertAccount();
  const scope = currentOfflineScope();
  const mediaKeys = new Map<string, string>();
  const storedIds: string[] = [];
  const photos: ReportPhotoDraft[] = [];
  const discard = () =>
    Promise.allSettled(storedIds.map((key) => offlineDisk.removeBlob(scope, key)));
  const folder =
    Platform.OS === 'web' || !payload.images.length
      ? undefined
      : new Directory(Paths.cache, 'drawing-import-' + drawingId());
  try {
    folder?.create({ intermediates: true });
    for (const image of payload.images) {
      assertAccount();
      const id = 'drawing-image-' + drawingId();
      const extension = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType.split('/')[1]!;
      const name = id + '.' + extension;
      const common = { name, mimeType: image.mimeType, lastModified: Date.now() };
      const native = folder && new File(folder, name);
      let file: globalThis.File | undefined;
      let uri: string;
      if (native) {
        native.create();
        await native.write(image.base64, { encoding: 'base64' });
        uri = native.uri;
      } else {
        const decoded = atob(image.base64);
        const bytes = new Uint8Array(decoded.length);
        for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
        file = new globalThis.File([bytes], name, { type: image.mimeType });
        uri = URL.createObjectURL(file);
      }
      try {
        await drawingImageAspect(uri).catch(() => {
          throw new Error(
            'Uma imagem corrompida impede a importação. Exporte o desenho novamente na origem.',
          );
        });
        assertAccount();
        storedIds.push('photo-' + name);
        const asset = await keepReportAsset(
          { ...common, uri, file, size: drawingImageBytes(image.base64) },
          id,
        );
        photos.push({
          id,
          asset,
          pointKey: null,
          sectionKey: 'drawing',
          caption: '',
          allowDuplicate: true,
        });
        mediaKeys.set(image.key, id);
      } catch (cause) {
        if (!native) URL.revokeObjectURL(uri);
        throw cause;
      }
    }
    assertAccount();
    const drawing: DrawingData = {
      ...payload.drawing,
      elements: payload.drawing.elements.map((element) =>
        element.type === 'image'
          ? { ...element, mediaKey: mediaKeys.get(element.mediaKey)! }
          : element,
      ),
    };
    return {
      drawing,
      photos,
      discard: async () => {
        if (Platform.OS === 'web') for (const photo of photos) URL.revokeObjectURL(photo.asset.uri);
        await discard();
      },
    };
  } catch (cause) {
    if (Platform.OS === 'web') for (const photo of photos) URL.revokeObjectURL(photo.asset.uri);
    await discard();
    throw cause;
  } finally {
    try {
      if (folder?.exists) folder.delete();
    } catch {
      // The temporary copy is in the cache and the report has its own durable assets.
    }
  }
}
