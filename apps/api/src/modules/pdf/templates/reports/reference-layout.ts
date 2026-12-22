import { drawingImageSources, isEmbeddedDrawingImage } from './layout';
import { drawingDataSchema, drawingSvg, lpWeldGroups } from '@weldcosta/shared';
import {
  reportSectionVisible,
  reportFieldVisible,
  reportFieldSection,
  personalizedReportCode,
  type ReportSectionId,
} from '@weldcosta/shared';
import { chunks, header, footer } from './evs';
import { escape, displayDate, signatureImage, clientSignatureCell, type PdfReport } from './layout';
export { chunks } from './evs';
export { escape, displayDate, type PdfReport } from './layout';

export const titles: Record<string, string> = {
  LP: 'RELATÓRIO DE LÍQUIDO<br>PENETRANTE',
  TH: 'RELATÓRIO DE TESTE<br>HIDROSTÁTICO',
  ME: 'RELATÓRIO DE MEDIÇÃO<br>DE ESPESSURA',
  RDO: 'RELATÓRIO DIÁRIO<br>DE INSPEÇÃO',
  [personalizedReportCode]: 'RELATÓRIO PERSONALIZADO',
};
export function value(data: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (item, key) =>
        item && typeof item === 'object' ? (item as Record<string, unknown>)[key] : undefined,
      data,
    );
}
export function sheet(
  report: PdfReport,
  title: string,
  blocks: string,
  contact = false,
  kind = '',
) {
  return `<article class="evs-sheet reference-sheet ${kind}${report.reportType.code === 'LP' ? ' lp-report' : ''}">${header(report, title)}<main class="evs-flow">${blocks}</main>${contact ? footer : ''}</article>`;
}
export function annotations(text: unknown, label = '', section?: ReportSectionId) {
  return chunks(text)
    .map(
      (part) =>
        `<p${section ? ` data-report-section="${section}"` : ''} class="evs-annotation">${label ? `<b>${escape(label)}:</b> ` : ''}${escape(part || '—')}</p>`,
    )
    .join('');
}
export function cover(report: PdfReport) {
  const personalized = report.reportType.code === personalizedReportCode;
  if (!reportSectionVisible(report, personalized ? 'cover' : 'identification')) return '';
  const data = report.specificData as Record<string, unknown>;
  const heading = personalized
    ? chunks(report.title || report.project.name)
        .map((part) => `<h1 class="evs-data-title">${escape(part)}</h1>`)
        .join('')
    : '';
  return sheet(
    report,
    titles[report.reportType.code]!,
    heading +
      ['client', report.reportType.code === 'TH' ? 'location' : 'factory']
        .map((key) =>
          chunks(data[key], 300)
            .map(
              (part, i) =>
                `<div class="evs-cover-block"><b>${{ client: 'CLIENTE', location: 'LOCAL', factory: 'FÁBRICA' }[key]}${i ? ' (continuação)' : ''}:</b><p>${escape(part || '—')}</p></div>`,
            )
            .join(''),
        )
        .join(''),
    true,
    'evs-cover',
  );
}
export function identification(
  report: PdfReport,
  fields: [string, string][],
  heading = titles[report.reportType.code]!,
) {
  const hadFields = fields.length > 0;
  fields = fields.filter(([, key]) => reportFieldVisible(report, key));
  if (!fields.length && (hadFields || !reportSectionVisible(report, 'identification'))) return '';
  const inspectionArea = value(report.specificData, 'inspectionArea');
  const title =
    report.reportType.code === 'LP' &&
    reportFieldVisible(report, 'inspectionArea') &&
    typeof inspectionArea === 'string' &&
    inspectionArea.trim()
      ? inspectionArea.trim()
      : report.title || report.project.name;
  const body =
    chunks(title)
      .map((part) => `<h1 class="evs-data-title">${escape(part)}</h1>`)
      .join('') +
    fields
      .map(([label, path]) =>
        chunks(value(report.specificData, path))
          .map(
            (part, i) =>
              `<p data-report-section="${reportFieldSection(report, path)}" class="evs-data-line"><b>${escape(label)}${i ? ' (continuação)' : ''}:</b> ${escape(part || '—')}</p>`,
          )
          .join(''),
      )
      .join('');
  return sheet(report, heading, body, true, 'evs-identification');
}
export function drawings(report: PdfReport, images: Map<string, string>) {
  if (!reportSectionVisible(report, 'drawings')) return '';
  let html = '';
  for (const drawing of report.drawings) {
    const cad = drawingDataSchema.parse(drawing.data);
    html += sheet(
      report,
      'DESENHO',
      `<div class="evs-drawing${cad.page === 'portrait' ? ' evs-drawing-page' : ''}">${drawingSvg(
        cad,
        report.points.map((p) => ({
          id: p.id,
          number: p.number,
          data: (p.data ?? {}) as { acceptable?: boolean },
        })),
        {
          images: drawingImageSources(report, images),
          centerContent: true,
          pointStatusColors: false,
        },
      )}</div>` + annotations(cad.title + ' · Rev. ' + cad.revision + ' · Sem escala'),
    );
  }
  for (const media of report.media.filter(
    (m) => m.sectionKey === 'drawing' && !m.reportPointId && !isEmbeddedDrawingImage(m),
  ))
    html += sheet(
      report,
      'DESENHO',
      `<div class="evs-drawing"><img src="${images.get(media.id) || ''}"></div>` +
        (media.caption ? annotations(media.caption) : ''),
    );
  return html;
}
export const band = (label: string) => `<h2 class="reference-band">${escape(label)}</h2>`;

// Table cells have short previews; full long values are printed immediately below the table.
export function matrix(headers: string[], rows: unknown[][], caption = '') {
  const overflow: string[] = [];
  const cells = rows
    .map(
      (row, index) =>
        `<tr>${row
          .map((raw, col) => {
            const text = String(raw ?? '') || '—';
            if (text.length > 100)
              overflow.push(
                annotations(
                  text,
                  `${caption || 'Tabela'} · ${index + 1} · ${headers[col] || col + 1}`,
                ),
              );
            return `<td>${escape(text.length > 100 ? text.slice(0, 100) + '…' : text)}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('');
  return (
    `<div class="reference-table-block">${caption ? band(caption) : ''}<table class="reference-table"><thead><tr>${headers.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${cells}</tbody></table></div>` +
    overflow.join('')
  );
}
export function fieldMatrix(data: unknown, fields: [string, string][], caption = '') {
  return matrix(
    fields.map(([label]) => label),
    [fields.map(([, key]) => value(data, key))],
    caption,
  );
}
export function resultAndSignatures(
  report: PdfReport,
  labels = ['INSPETOR', 'APROVADO POR', 'CLIENTE'],
) {
  const data = report.specificData as Record<string, unknown>;
  const used = new Set<string>();
  for (const signer of report.signatures.filter((s) => s.role === 'CLIENT')) used.add(signer.id);
  const cell = (label: string, signer?: PdfReport['signatures'][number]) => {
    if (signer) used.add(signer.id);
    return `<div class="evs-signer"><div>${escape(label)}</div><div class="evs-signature-space">${signatureImage(report, signer)}</div><div class="evs-signature-name">${escape(signer?.name || '')}</div><div>${escape(signer?.registrationNumber || '')}</div><p>DATA: ${signer?.signedAt ? displayDate(signer.signedAt) : ''}</p></div>`;
  };
  const signer = (role: string) => report.signatures.find((s) => s.role === role);
  const main =
    cell(labels[0]!, signer('INSPECTOR')) +
    cell(labels[1]!, signer('TECHNICAL_RESPONSIBLE') || signer('REVIEWER')) +
    clientSignatureCell(report);
  const result = `<div class="evs-result">${[
    ['APPROVED', 'APROVADO'],
    ['REJECTED', 'REPROVADO'],
    ['COMPLEMENTARY_EXAM', 'EXAME COMPLEMENTAR'],
  ]
    .map(([code, name]) => `<b>${name} (${data.finalResult === code ? 'X' : ' '})</b>`)
    .join('')}</div>`;
  let html = `<div class="evs-signoff">${reportSectionVisible(report, 'conclusion') ? result : ''}${reportSectionVisible(report, 'signatures') ? `<div class="evs-signers">${main}</div>` : ''}</div>`;
  for (const person of report.signatures.filter(
    (s) => reportSectionVisible(report, 'signatures') && !used.has(s.id),
  ))
    html += `<div class="evs-signers">${cell(person.role === 'REVIEWER' ? 'REVISOR' : 'RESPONSÁVEL', person)}</div>`;
  return html;
}
export function conclusion(
  report: PdfReport,
  text: unknown,
  labels?: string[],
  contact = false,
  observation = false,
) {
  if (!reportSectionVisible(report, 'conclusion') && !reportSectionVisible(report, 'signatures'))
    return '';
  return sheet(
    report,
    reportSectionVisible(report, 'conclusion') ? 'LAUDO FINAL' : 'RESPONSÁVEIS',
    (reportSectionVisible(report, 'conclusion')
      ? (observation ? band('OBSERVAÇÃO') : '') +
        chunks(text)
          .map(
            (part, i) =>
              `<div class="reference-conclusion ${i ? 'continuation' : ''}">${escape(part || 'Laudo não informado.')}</div>`,
          )
          .join('')
      : '') + resultAndSignatures(report, labels),
    contact,
    'reference-final',
  );
}
export const acceptable = (data: Record<string, unknown>) =>
  data.acceptable === true ? 'SIM' : data.acceptable === false ? 'NÃO' : '—';
export function pointNotes(point: PdfReport['points'][number], includeDimensions = true) {
  const data = (point.data ?? {}) as Record<string, unknown>;
  const label = String(point.label ?? '').trim();
  const identifier = (text: string) => text.replace(/\s+/g, '').toLocaleUpperCase('pt-BR');
  // Older points often repeat their weld number in the label. It is already
  // printed above the photo and must not create an extra ruled row below it.
  const additionalLabel = identifier(label) === identifier(point.number) ? '' : label;
  return [
    additionalLabel,
    data.notes,
    includeDimensions && data.dimension ? 'Dimensão: ' + data.dimension : '',
    includeDimensions && data.projectThickness
      ? 'Espessura de projeto: ' + data.projectThickness
      : '',
    includeDimensions
      ? point.value != null
        ? 'Leitura: ' + point.value + ' ' + (point.unit || '')
        : point.unit
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function photoRows(
  report: PdfReport,
  images: Map<string, string>,
  mode: 'LP' | 'TH' | 'RDO' | typeof personalizedReportCode,
) {
  if (!reportSectionVisible(report, 'points')) return '';
  type Entry = { point?: PdfReport['points'][number]; image?: PdfReport['media'][number] };
  const pointGroups =
    mode === 'LP'
      ? lpWeldGroups(report.points)
      : report.points.map((point, index) => ({
          index,
          number: point.number,
          memberIndexes: [index],
        }));
  const entries: Entry[] = pointGroups.flatMap<Entry>((group) => {
    const point = { ...report.points[group.index]!, number: group.number };
    const ids = new Set(group.memberIndexes.map((index) => report.points[index]!.id));
    const media = report.media.filter(
      (item) => ids.has(item.reportPointId!) && item.sectionKey !== 'test-photos',
    );
    // A real, ungrouped inspection still gets a placeholder when it has no photo.
    // Otherwise pack actual photos consecutively, never reserve a second slot.
    return media.length ? media.map((image) => ({ point, image })) : [{ point, image: undefined }];
  });
  entries.push(
    ...report.media
      .filter(
        (m) => !m.reportPointId && m.sectionKey !== 'drawing' && m.sectionKey !== 'test-photos',
      )
      .map((image) => ({ point: undefined, image })),
  );
  let html = '';
  for (let i = 0; i < entries.length; i += 2) {
    const pair = entries.slice(i, i + 2);
    const cells = [0, 1]
      .map((j) => {
        const entry = pair[j];
        if (!entry || (!entry.point && !entry.image))
          return '<div class="reference-photo-cell"></div>';
        const data = (entry.point?.data ?? {}) as Record<string, unknown>;
        return `<div class="reference-photo-cell">${entry.point ? `<div class="reference-photo-tab">${mode === 'LP' || mode === personalizedReportCode ? 'SOLDA' : 'PONTO'} Nº: <span>${escape(entry.point.number)}</span></div><div class="reference-photo-tab">DESCONT.: <span>${escape(String(data.discontinuity || '—').slice(0, 50))}</span> · ACEITÁVEL: <span>${acceptable(data)}</span></div>` : ''}<div class="reference-photo-image report-photo-frame">${entry.image ? `<img src="${images.get(entry.image.id) || ''}">` : 'Sem foto anexada'}</div></div>`;
      })
      .join('');
    html += `<div class="reference-photo-row">${band('IMAGENS DO ENSAIO')}<div class="reference-photo-columns">${cells}</div></div>`;
    // LP photo sheets contain only the headers and images, including legacy
    // points with labels/notes that differ from the weld numbers above them.
    if (mode === 'LP') continue;
    for (const entry of pair) {
      if (entry.image?.caption)
        html += annotations(
          entry.image.caption,
          entry.point
            ? 'Ponto ' + entry.point.number
            : 'Foto adicional ' + (i + pair.indexOf(entry) + 1),
          'points',
        );
      if (entry.point) {
        const notes = pointNotes(entry.point);
        if (notes) html += annotations(notes, 'Ponto ' + entry.point.number, 'points');
        const d = entry.point.data as Record<string, unknown>;
        if (String(d.discontinuity || '').length > 50)
          html += annotations(
            d.discontinuity,
            'Descontinuidade · ponto ' + entry.point.number,
            'points',
          );
      }
    }
  }
  return html;
}
