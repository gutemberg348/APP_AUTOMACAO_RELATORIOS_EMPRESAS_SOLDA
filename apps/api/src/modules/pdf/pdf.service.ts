import { personalizedReportCode, reportPdfName } from '@weldcosta/shared';
import { randomUUID } from 'node:crypto';
import { preparePdfAsIs, type PdfAsIsInput } from './pdf-as-is';
import type { CurrentUser } from '@weldcosta/shared';
import { pdfRenderCache, pdfRenderKey } from './pdf-render-cache';
import { reportCreateSchema, drawingDataSchema } from '@weldcosta/shared';
import { photoWithAnnotations, photoForPdf } from './photo-annotations';
import { reportForPdf } from './pdf-snapshot';
import { access } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import type { Report } from '../../generated/prisma/client';
import { prisma } from '../../prisma/client';
import { AppError } from '../../errors/app-error';
import { env } from '../../config/env';
import { LocalStorageProvider } from '../../services/storage/local-storage-provider';
import type { PdfReport } from './templates/reports/layout';
import { render as evs, evsDocumentHtml } from './templates/reports/evs';
import { paginateEvs } from './templates/reports/evs/paginate';
import { reportPageMarginMm } from './templates/reports/page-geometry';
import { render as lp } from './templates/reports/lp';
import { render as hydrostatic } from './templates/reports/hydrostatic';
import { render as thickness } from './templates/reports/thickness';
import { render as rdo } from './templates/reports/rdo';
import { render as personalized } from './templates/reports/personalized';
import { renderWithCustomPages } from './templates/reports/custom-pages';
import { customReportPages, isCustomPagePhoto } from '@weldcosta/shared';
const renderers: Record<string, (report: PdfReport, images: Map<string, string>) => string> = {
  EVS: evs,
  EVD: evs,
  LP: lp,
  TH: hydrostatic,
  ME: thickness,
  RDO: rdo,
  [personalizedReportCode]: personalized,
};
export interface PdfProvider {
  generate(
    report: Report,
    generatedById: string,
  ): Promise<{ id: string; version: number; filePath: string }>;
  discard(filePath: string): Promise<void>;
}
export class PdfService implements PdfProvider {
  private storage = new LocalStorageProvider(env.STORAGE_PATH);
  private async snapshot(id: string) {
    const report = await prisma.report.findFirst({
      where: { id, deletedAt: null },
      include: {
        company: true,
        project: true,
        reportType: true,
        points: { orderBy: { sortOrder: 'asc' } },
        signatures: true,
        drawings: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        media: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!report) throw new AppError(404, 'NOT_FOUND', 'Relatório não encontrado.');
    return report;
  }
  private async executable() {
    for (const file of [
      env.PDF_CHROME_EXECUTABLE,
      process.platform === 'win32'
        ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
        : '/usr/bin/chromium',
      '/usr/bin/google-chrome',
    ].filter(Boolean) as string[]) {
      try {
        await access(file);
        return file;
      } catch {
        /* Try the next supported location. */
      }
    }
    throw new AppError(
      503,
      'PDF_BROWSER_MISSING',
      'Chrome/Chromium não está disponível no servidor para gerar o PDF.',
    );
  }
  private render(report: PdfReport, final: boolean, preparedImages?: Map<string, string>) {
    const printable = reportForPdf(report);
    return pdfRenderCache.run(
      preparedImages ? 'current-' + randomUUID() : pdfRenderKey(printable, final),
      async () => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new AppError(
                503,
                'PDF_TIMEOUT',
                'O PDF demorou mais que o esperado. Tente novamente; o relatório continua salvo.',
              ),
            );
            controller.abort();
          }, 120000);
        });
        try {
          return await Promise.race([
            deadline,
            this.renderDocument(printable, final, controller.signal, preparedImages),
          ]);
        } catch (cause) {
          if (cause instanceof Error && cause.name === 'TimeoutError')
            throw new AppError(
              503,
              'PDF_TIMEOUT',
              'Não foi possível concluir o PDF a tempo. Tente novamente; o relatório continua salvo.',
            );
          throw cause;
        } finally {
          clearTimeout(timer);
        }
      },
    );
  }
  private async renderDocument(
    report: PdfReport,
    final: boolean,
    signal: AbortSignal,
    preparedImages?: Map<string, string>,
  ) {
    if (preparedImages) return this.printDocument(report, final, signal, preparedImages);
    reportCreateSchema.pick({ number: true }).parse({ number: report.number });
    const template = renderers[report.reportType.code];
    if (!template)
      throw new AppError(
        422,
        'PDF_TEMPLATE_MISSING',
        'Este tipo ainda não possui template de PDF.',
      );
    const images = new Map<string, string>();
    const availableImages = new Set(
      report.media.filter((m) => m.sectionKey === 'drawing').map((m) => m.clientUploadId ?? m.id),
    );
    const invalid = (path: (string | number)[], message: string): never => {
      throw new AppError(422, 'VALIDATION_ERROR', message, [{ code: 'custom', path, message }]);
    };
    const imageDrawings = new Map<string, number>();
    for (const [index, drawing] of report.drawings.entries()) {
      const parsed = drawingDataSchema.safeParse(drawing.data);
      if (!parsed.success)
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'Confira o desenho indicado antes de gerar o PDF.',
          parsed.error.issues.map((issue) => ({
            ...issue,
            path: ['drawings', index, 'data', ...issue.path],
          })),
        );
      for (const element of parsed.data.elements)
        if (element.type === 'image') imageDrawings.set(element.mediaKey, index);
      for (const [elementIndex, element] of parsed.data.elements.entries())
        if (element.type === 'image' && !availableImages.has(element.mediaKey))
          invalid(
            ['drawings', index, 'data', 'elements', elementIndex, 'mediaKey'],
            'Esta imagem do desenho ainda não foi enviada. Salve e aguarde o envio; se ela continuar indisponível, selecione a imagem novamente.',
          );
    }
    const customImagePaths = new Map<string, (string | number)[]>();
    for (const [pageIndex, custom] of customReportPages(report.specificData).entries()) {
      for (const [drawingIndex, drawing] of custom.drawings.entries()) {
        for (const [elementIndex, element] of drawing.data.elements.entries()) {
          if (element.type === 'image')
            customImagePaths.set(element.mediaKey, [
              'specificData',
              'customPages',
              pageIndex,
              'drawings',
              drawingIndex,
              'data',
              'elements',
              elementIndex,
              'mediaKey',
            ]);
          if (element.type === 'image' && !availableImages.has(element.mediaKey))
            invalid(
              [
                'specificData',
                'customPages',
                pageIndex,
                'drawings',
                drawingIndex,
                'data',
                'elements',
                elementIndex,
                'mediaKey',
              ],
              `Página personalizada “${custom.title}”: a imagem ainda não foi enviada. Salve o relatório e aguarde o envio da foto.`,
            );
        }
      }
    }
    report.signatureImages = {};
    for (const [index, signer] of report.signatures.entries()) {
      signal.throwIfAborted();
      // The client signs the printed document; saved assets remain in the app.
      if (signer.role === 'CLIENT') continue;
      if (signer.signatureImagePath) {
        if (!(await this.storage.exists(signer.signatureImagePath)))
          invalid(
            ['signatures', index, 'signatureAssetId'],
            'O arquivo desta assinatura não está disponível. Selecione ou envie a assinatura novamente.',
          );
        report.signatureImages[signer.id] =
          'data:image/png;base64,' +
          (await this.storage.get(signer.signatureImagePath)).toString('base64');
      }
    }
    for (const media of report.media) {
      signal.throwIfAborted();
      const drawingIndex = imageDrawings.get(media.clientUploadId ?? media.id) ?? -1;
      const pointIndex = report.points.findIndex((point) => point.id === media.reportPointId);
      const path =
        customImagePaths.get(media.clientUploadId ?? media.id) ??
        (isCustomPagePhoto(media)
          ? ['specificData', 'customPages']
          : ['TH', 'ME'].includes(report.reportType.code) || media.sectionKey === 'test-photos'
            ? ['testPhotos']
            : drawingIndex >= 0
              ? ['drawings', drawingIndex]
              : pointIndex >= 0
                ? ['points', pointIndex, 'photos']
                : ['points']);
      if (!(await this.storage.exists(media.filePath)))
        invalid(
          path,
          `A foto “${media.originalName || media.caption || 'sem nome'}” não está disponível no servidor. Envie esta foto novamente e salve antes de gerar o PDF.`,
        );
      try {
        images.set(
          media.id,
          await (
            media.sectionKey === 'drawing' ||
              isCustomPagePhoto(media) ||
              (['LP', personalizedReportCode].includes(report.reportType.code) &&
                media.sectionKey === 'test-photos')
              ? photoWithAnnotations
              : photoForPdf
          )(await this.storage.get(media.filePath), media.mimeType, media.annotations),
        );
      } catch (cause) {
        if (
          (cause as NodeJS.ErrnoException).code === 'EACCES' ||
          (cause as NodeJS.ErrnoException).code === 'EPERM'
        )
          throw cause;
        invalid(
          path,
          `Não foi possível preparar a foto “${media.originalName || media.caption || 'sem nome'}”. Confira suas marcações ou substitua o arquivo por uma imagem válida e salve novamente.`,
        );
      }
    }
    return this.printDocument(report, final, signal, images);
  }
  private async printDocument(
    report: PdfReport,
    final: boolean,
    signal: AbortSignal,
    images: Map<string, string>,
  ) {
    const template = renderers[report.reportType.code];
    if (!template)
      throw new AppError(422, 'PDF_TEMPLATE_MISSING', 'Este tipo ainda não possui modelo de PDF.');
    signal.throwIfAborted();
    const browser = await puppeteer.launch({
      signal,
      timeout: 30000,
      executablePath: await this.executable(),
      headless: true,
      args:
        env.PDF_DISABLE_SANDBOX === 'true'
          ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
          : [],
    });
    try {
      signal.throwIfAborted();
      const page = await browser.newPage();
      page.setDefaultTimeout(30000);
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        void (/^(data:|about:)/.test(request.url()) ? request.continue() : request.abort());
      });
      await page.setContent(
        evsDocumentHtml(renderWithCustomPages(report, images, template), final),
        {
          waitUntil: 'load',
          timeout: 30000,
        },
      );
      await page.evaluate(paginateEvs);
      return Buffer.from(
        await page.pdf({
          timeout: 60000,
          format: 'A4',
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: false,
          margin: Object.fromEntries(
            ['top', 'bottom', 'left', 'right'].map((side) => [side, `${reportPageMarginMm}mm`]),
          ),
        }),
      );
    } finally {
      // Do not let a stuck Chromium shutdown keep the download spinning forever.
      const kill = setTimeout(() => browser.process()?.kill('SIGKILL'), 3000);
      try {
        await browser.close();
      } finally {
        clearTimeout(kill);
      }
    }
  }
  async exportCurrent(id: string, input: PdfAsIsInput, files: Buffer[], user: CurrentUser) {
    const snapshot = await this.snapshot(id);
    const prepared = await preparePdfAsIs(snapshot, input, files, user);
    const bytes = await this.render(prepared.report, true, prepared.images);
    return { bytes, warnings: prepared.warnings, fileName: reportPdfName(prepared.report) };
  }
  async downloadName(id: string) {
    return reportPdfName(await this.snapshot(id));
  }
  async preview(id: string) {
    return this.render(await this.snapshot(id), false);
  }
  async generate(report: Report, _generatedById: string) {
    const snapshot = await this.snapshot(report.id);
    if (snapshot.version !== report.version || snapshot.status !== 'APPROVED')
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'O relatório foi alterado. Atualize a tela antes de finalizar.',
      );
    const bytes = await this.render(snapshot, true),
      id = randomUUID(),
      filePath = `reports/${report.id}/pdf/${id}.pdf`;
    const previous = await prisma.reportPdf.findFirst({
      where: { reportId: report.id },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    await this.storage.save(filePath, bytes);
    return { id, version: (previous?.version ?? 0) + 1, filePath };
  }
  discard(filePath: string) {
    return this.storage.delete(filePath);
  }
  async download(id: string) {
    const report = await this.snapshot(id);
    const pdf = await prisma.reportPdf.findFirst({
      where: { reportId: id },
      orderBy: { version: 'desc' },
    });
    if (!pdf || !['APPROVED', 'FINISHED'].includes(report.status))
      throw new AppError(
        404,
        'PDF_NOT_FOUND',
        'Finalize o relatório aprovado para disponibilizar o PDF final.',
      );
    // Download with the current template, including reports finalized before
    // a layout update. Keep archived PDFs and the report's version unchanged.
    return this.render(report, true);
  }
}
