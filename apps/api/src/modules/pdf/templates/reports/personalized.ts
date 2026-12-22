import {
  orderedPersonalizedPages,
  personalizedReportCode,
  reportSectionId,
  reportSections,
  reportSectionVisible,
  type ReportSectionId,
} from '@weldcosta/shared';
import {
  conclusion,
  cover,
  drawings,
  identification,
  photoRows,
  resultAndSignatures,
  sheet,
  type PdfReport,
} from './reference-layout';
import { testPhotoSheets } from './lp';

export function render(report: PdfReport, images: Map<string, string>) {
  const data = report.specificData as Record<string, unknown>;
  const fields = (id: ReportSectionId): [string, string][] =>
    reportSections[personalizedReportCode]!.find(
      (section) => reportSectionId(section) === id,
    )!.fields.map(({ label, path }) => [label.toLocaleUpperCase('pt-BR'), path]);
  const only = (id: 'conclusion' | 'signatures'): PdfReport => ({
    ...report,
    specificData: {
      ...data,
      omittedSections: [id === 'conclusion' ? 'signatures' : 'conclusion'],
    } as PdfReport['specificData'],
  });
  const renderPage = {
    cover: () => cover(report),
    identification: () => identification(report, fields('identification'), 'INFORMAÇÕES'),
    technical: () => identification(report, fields('technical'), 'DADOS DO ENSAIO'),
    drawings: () => drawings(report, images),
    testPhotos: () => testPhotoSheets(report, images),
    points: () =>
      sheet(report, 'PONTOS DE SOLDA', photoRows(report, images, personalizedReportCode)),
    conclusion: () => conclusion(only('conclusion'), data.finalReport, undefined, true),
    signatures: () =>
      sheet(
        report,
        'ASSINATURAS',
        resultAndSignatures(only('signatures')),
        true,
        'reference-final',
      ),
  };
  return orderedPersonalizedPages(data.sectionOrder)
    .filter(({ id }) => reportSectionVisible(report, id))
    .map(({ id, title }) => {
      const html = renderPage[id]() || sheet(report, title.toLocaleUpperCase('pt-BR'), '', true);
      return html.replaceAll('<article ', `<article data-personalized-section="${id}" `);
    })
    .join('');
}
