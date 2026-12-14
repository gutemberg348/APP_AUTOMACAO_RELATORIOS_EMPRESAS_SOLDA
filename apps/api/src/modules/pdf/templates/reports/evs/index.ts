import { drawingImageSources, isEmbeddedDrawingImage } from '../layout';
import {
  drawingDataSchema,
  drawingSvg,
  reportSectionVisible,
  reportFieldVisible,
  reportFieldSection,
  type VisualInspectionRecord,
} from '@weldcosta/shared';
import {
  escape,
  displayDate,
  signatureImage,
  clientSignatureCell,
  type PdfReport,
} from '../layout';
import { referenceLogo } from './reference-logo';
import { evsStyles } from './styles';
import { referenceStyles } from '../reference-styles';

const title = 'RELATÓRIO DE ENSAIO<br>VISUAL DE SOLDAS';
const legend = [
  [
    'CR-CONCAVIDADE DE RAIZ',
    'CV-CONVEXIDADE',
    'FF-FALTA DE FUSÃO',
    'C-CONCAVIDADE',
    'FP-FALTA DE PENETRAÇÃO',
    'MF-MORDEDURA NA FACE',
    'MR-MORDEDURA NA RAIZ',
    'PS-PORO DE SUPERFÍCIE',
    'PR-POROSIDADE NA RAIZ',
    'PO-PORO',
    'PE-PENETRAÇÃO EXCESSIVA',
    'RC-RECHUPE DE CRATERA',
    'DS-DESCOLORAÇÃO DE SOLDA',
    'DZ-DESCOLORAÇÃO NA ZTA',
  ],
  [
    'RE-REINÍCIO POBRE',
    'DC-DESALINHAMENTO DE CORDÃO',
    'EC-ESTREITAMENTO DO CORDÃO',
    'DL-DESALINHAMENTO LINEAR',
    'DA-DEFORMAÇÃO ANGULAR',
    'R-RESPINGO',
    'T-TRINCA',
    'O-OXIDAÇÃO',
    'AA-ABERTURA DE ARCO',
    'DI-DEPOSIÇÃO INSUFICIENTE',
    'RE-REFORÇO EXCESSIVO',
    'S-SOBREPOSIÇÃO',
    'IM-INCLUSÃO METÁLICA',
    'ES-ESCÓRIA DE SOLIDIFICAÇÃO',
  ],
];

// Long editable text is split into printable blocks, never truncated.
export function chunks(value: unknown, size = 600) {
  const text = String(value ?? '').trim();
  if (!text) return [''];
  const result: string[] = [];
  let remaining = text;
  while (remaining.length > size) {
    const space = remaining.lastIndexOf(' ', size);
    const end = space > size / 2 ? space : size;
    result.push(remaining.slice(0, end));
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) result.push(remaining);
  return result;
}

export function header(report: PdfReport, heading: string) {
  return `<header class="evs-header"><div class="evs-logo"><img src="${referenceLogo}" alt="WELDCOSTA INSPEÇÕES INDUSTRIAIS"></div><div class="evs-heading">${heading}</div><table><tr><td>RELAT. Nº</td><td class="evs-report-number"><span>${escape(report.number || 'Sem número')}</span></td></tr><tr><td>PÁGINA Nº</td><td class="evs-page-number"></td></tr><tr><td>DATA</td><td>${displayDate(report.reportDate).replace(/\/(\d{2})(\d{2})$/, '/$2')}</td></tr></table></header>`;
}
export const footer = `<footer class="evs-contact"><strong>WELDCOSTA INSPEÇÃO INDUSTRIAL LTDA</strong><br>Rua Saldanha Marinho, nº 451 Jd. Amanda II Hortolândia / SP<br>Fone: (19) 993106437 · site: www.weldcosta.com.br · e-mail: ednaldo@weldcosta.com.br</footer>`;

export function inspectionTitle(report: PdfReport) {
  const value = report.title?.trim() ?? '';
  const typeName = report.reportType.name || 'Ensaio Visual / Endoscopia';
  // Remove only the exact suggestion from the old form; preserve custom titles.
  return !value || value === report.project.name + ' · ' + typeName || value === typeName
    ? report.project.name
    : value;
}

export function render(report: PdfReport, images: Map<string, string>) {
  const data = report.specificData as Record<string, unknown>;
  const direct = report.reportType.code === 'EVD';
  const reportHeading = direct ? 'RELATÓRIO DE ENSAIO<br>VISUAL DIRETO' : title;
  const sheet = (heading: string, blocks: string, contact = false, className = '') =>
    `<article class="evs-sheet ${className}">${header(report, heading)}<main class="evs-flow">${blocks}</main>${contact ? footer : ''}</article>`;
  let html = reportSectionVisible(report, 'identification')
    ? sheet(
        reportHeading,
        ['client', 'factory']
          .map((key) =>
            chunks(data[key], 300)
              .map(
                (part, i) =>
                  `<div class="evs-cover-block"><b>${key === 'client' ? 'CLIENTE' : 'FÁBRICA'}${i ? ' (continuação)' : ''}:</b><p>${escape(part || '—')}</p></div>`,
              )
              .join(''),
          )
          .join(''),
        true,
        'evs-cover',
      )
    : '';
  const fields = direct
    ? [
        ['PROPRIETÁRIO', 'owner'],
        ['OBRA', 'work'],
        ['PROJETO', 'project'],
        ['DESENHO', 'drawingReference'],
        ['ENSAIO', 'inspectionType'],
        ['PROCESSO DE SOLDAGEM', 'weldingProcess'],
        ['METAL DE BASE', 'baseMetal'],
        ['METAL DE ADIÇÃO', 'fillerMetal'],
        ['CHANFRO', 'bevel'],
        ['GÁS DE PURGA', 'purgeGas'],
        ['EPS / REVISÃO', 'weldingSpecification'],
        ['PROCEDIMENTO / REVISÃO', 'procedureRevision'],
        ['CRITÉRIO DE ACEITAÇÃO', 'acceptanceCriteria'],
        ['NORMA DE REF.', 'referenceStandard'],
      ]
    : [
        ['PROPRIETÁRIO', 'owner'],
        ['OBRA', 'work'],
        ['PROJETO', 'project'],
        ['PROCEDIMENTO / REVISÃO', 'procedureRevision'],
        ['ENSAIO', 'inspectionType'],
        ['PROCESSO DE SOLDAGEM', 'weldingProcess'],
        ['METAL DE BASE', 'baseMetal'],
        ['CHANFRO', 'bevel'],
        ['GÁS DE PURGA', 'purgeGas'],
        ['CRITÉRIO DE ACEITAÇÃO', 'acceptanceCriteria'],
        ['NORMA DE REF.', 'referenceStandard'],
      ];
  const visibleFields = fields.filter(([, key]) => reportFieldVisible(report, key!));
  if (visibleFields.length)
    html += sheet(
      reportHeading,
      chunks(inspectionTitle(report))
        .map((part) => `<h1 class="evs-data-title">${escape(part)}</h1>`)
        .join('') +
        visibleFields
          .map(([label, key]) =>
            chunks(data[key!] || (direct && key === 'inspectionType' ? 'EVS DIRETO' : ''))
              .map(
                (part, i) =>
                  `<p data-report-section="${reportFieldSection(report, key!)}" class="evs-data-line"><b>${label}${i ? ' (continuação)' : ''}:</b> ${escape(part || '—')}</p>`,
              )
              .join(''),
          )
          .join(''),
      true,
      'evs-identification',
    );
  if (direct && reportSectionVisible(report, 'inspectionRecords')) {
    const records = (data.inspectionRecords ?? []) as VisualInspectionRecord[];
    const columns: {
      key: keyof VisualInspectionRecord;
      label: string;
      width: number;
      limit: number;
    }[] = [
      { key: 'item', label: 'ITEM', width: 6, limit: 8 },
      { key: 'drawingReference', label: 'DESENHOS Nº / REVISÃO', width: 30, limit: 40 },
      { key: 'diameter', label: 'DIÂMETRO', width: 10, limit: 12 },
      { key: 'joint', label: 'JUNTA', width: 12, limit: 14 },
      { key: 'rootStamp', label: 'SOLDA RAIZ / SINETE', width: 14, limit: 10 },
      { key: 'finishStamp', label: 'SOLDA ACABAM. / SINETE', width: 16, limit: 10 },
      { key: 'result', label: 'LAUDO', width: 12, limit: 3 },
    ];
    const results: Record<string, string> = {
      APPROVED: 'A',
      REJECTED: 'R',
      COMPLEMENTARY_EXAM: 'EC',
    };
    for (let offset = 0; offset < Math.max(1, records.length); offset += 20) {
      const overflow: string[] = [];
      const rows = Array.from({ length: 20 }, (_, index) => {
        const record = records[offset + index];
        return `<tr>${columns
          .map(({ key, label, limit }) => {
            const text = record
              ? key === 'result'
                ? results[record.result ?? ''] || '—'
                : String(
                    record[key] ||
                      (key === 'item' ? String(offset + index + 1).padStart(2, '0') : '—'),
                  )
              : '';
            if (text.length > limit)
              overflow.push(
                ...chunks(text).map(
                  (part) =>
                    `<p data-report-section="inspectionRecords" class="evs-annotation">REGISTRO ${offset + index + 1} · ${label}: ${escape(part)}</p>`,
                ),
              );
            return `<td><div>${escape(text.length > limit ? text.slice(0, limit) + '…' : text)}</div></td>`;
          })
          .join('')}</tr>`;
      }).join('');
      html += sheet(
        reportHeading,
        `<section class="evs-direct-records"><h2>REGISTROS DE INSPEÇÃO${offset ? ' · CONTINUAÇÃO' : ''}</h2><table><colgroup>${columns.map((c) => `<col style="width:${c.width}%">`).join('')}</colgroup><thead><tr>${columns.map((c) => `<th>${c.label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p>A: APROVADO · R: REPROVADO · EC: EXAME COMPLEMENTAR</p></section>${overflow.join('')}`,
        true,
      );
    }
  }
  for (const drawing of report.drawings.filter(() => reportSectionVisible(report, 'drawings'))) {
    const cad = drawingDataSchema.parse(drawing.data);
    html += sheet(
      'DESENHO',
      `<div class="evs-drawing${cad.page === 'portrait' ? ' evs-drawing-page' : ''}">${drawingSvg(
        cad,
        report.points.map((p) => ({
          id: p.id,
          number: p.number,
          data: p.data as { acceptable?: boolean },
        })),
        {
          images: drawingImageSources(report, images),
          centerContent: true,
          pointStatusColors: false,
        },
      )}</div><p class="evs-drawing-caption">${escape(cad.title)} · Rev. ${escape(cad.revision)} · Sem escala</p>`,
    );
  }
  for (const drawing of report.media.filter(
    (m) =>
      reportSectionVisible(report, 'drawings') &&
      m.sectionKey === 'drawing' &&
      !m.reportPointId &&
      !isEmbeddedDrawingImage(m),
  ))
    html += sheet(
      'DESENHO',
      `<div class="evs-drawing"><img src="${images.get(drawing.id) || ''}"></div>` +
        chunks(drawing.caption)
          .map((part) => `<p class="evs-annotation">${escape(part)}</p>`)
          .join(''),
    );
  const photoBlock = (
    point: PdfReport['points'][number] | null,
    pair: PdfReport['media'],
    offset: number,
  ) => {
    const p = (point?.data ?? {}) as Record<string, unknown>;
    const continued = !!point && offset > 0;
    const header = continued
      ? '<tr><th colspan="4" class="evs-weld-continuation">FOTOS COMPLEMENTARES</th></tr>'
      : `<tr><th>${point ? 'SOLDA -' : 'FOTO ADICIONAL'}</th><td>${escape(point?.number ?? '')}</td><th>DIMENSÃO</th><td>${escape(String(p.dimension || '—').slice(0, 60))}</td></tr><tr><th>DESCONT.</th><td>${escape(String(p.discontinuity || '—').slice(0, 60))}</td><th>ACEITÁVEL</th><td>${p.acceptable === true ? 'SIM' : p.acceptable === false ? 'NÃO' : '—'}</td></tr>`;
    return `<div class="evs-weld"${continued ? ` data-weld-continuation="${escape(point.number)}"` : ''}><table class="evs-weld-tab">${header}</table><div class="evs-photo-pair">${[0, 1].map((i) => `<div class="report-photo-frame">${pair[i] ? `<img src="${images.get(pair[i]!.id) || ''}" alt="Foto ${offset + i + 1}">` : `<span>${!pair.length && i === 0 ? 'Sem foto anexada' : ''}</span>`}</div>`).join('')}</div></div>`;
  };
  if (report.points.length && reportSectionVisible(report, 'points')) {
    let blocks = '';
    for (const point of report.points) {
      const copies = new Map<string, number>();
      const photos = report.media.filter((media) => {
        if (media.reportPointId !== point.id) return false;
        if (!media.sha256) return true;
        const key = JSON.stringify([media.sha256, media.caption || '', media.annotations ?? null]);
        const count = copies.get(key) ?? 0;
        if (count >= 2) return false;
        copies.set(key, count + 1);
        return true;
      });
      for (let i = 0; i < Math.max(1, photos.length); i += 2) {
        const pair = photos.slice(i, i + 2);
        blocks += photoBlock(point, pair, i);
        for (const [index, media] of pair.entries()) {
          if (media.caption)
            blocks += chunks(media.caption)
              .map(
                (part) =>
                  `<p class="evs-annotation">Solda ${escape(point.number)} · Foto ${i + index + 1}: ${escape(part)}</p>`,
              )
              .join('');
        }
      }
      const p = point.data as Record<string, unknown>;
      const details = [
        point.label,
        p.notes,
        String(p.dimension || '').length > 60 ? 'Dimensão: ' + p.dimension : '',
        String(p.discontinuity || '').length > 60 ? 'Descontinuidade: ' + p.discontinuity : '',
        p.projectThickness ? 'Espessura de projeto: ' + p.projectThickness : '',
        point.value != null ? 'Leitura: ' + point.value + ' ' + (point.unit || '') : point.unit,
      ]
        .filter(Boolean)
        .join(' · ');
      if (details)
        blocks += chunks(details)
          .map(
            (part) =>
              `<p class="evs-annotation">Solda ${escape(point.number)}: ${escape(part)}</p>`,
          )
          .join('');
    }
    html += sheet('SOLDA', blocks);
  }
  const extras = report.media.filter((m) => !m.reportPointId && m.sectionKey !== 'drawing');
  if (extras.length && reportSectionVisible(report, 'points')) {
    let blocks = '';
    for (let i = 0; i < extras.length; i += 2) {
      const pair = extras.slice(i, i + 2);
      blocks += photoBlock(null, pair, i);
      for (const [j, media] of pair.entries())
        if (media.caption)
          blocks += chunks(media.caption)
            .map(
              (part) =>
                `<p class="evs-annotation">Foto adicional ${i + j + 1}: ${escape(part)}</p>`,
            )
            .join('');
    }
    html += sheet('FOTOS ADICIONAIS', blocks);
  }
  const used = new Set<string>();
  const signatureCell = (label: string, role: string) => {
    if (role === 'CLIENT') {
      for (const signer of report.signatures.filter((s) => s.role === 'CLIENT'))
        used.add(signer.id);
      return clientSignatureCell(report);
    }
    const signer = report.signatures.find((s) => s.role === role && !used.has(s.id));
    if (signer) used.add(signer.id);
    return `<div class="evs-signer"><div>${label}</div><div class="evs-signature-space">${signatureImage(report, signer)}</div><div class="evs-signature-name">${escape(signer?.name || '')}</div><div>${escape(signer?.registrationNumber || '')}</div><p>DATA: ${signer?.signedAt ? displayDate(signer.signedAt) : ''}</p></div>`;
  };
  const signers =
    signatureCell('INSPETOR', 'INSPECTOR') +
    signatureCell(
      'APROVADO POR',
      report.signatures.some((s) => s.role === 'TECHNICAL_RESPONSIBLE')
        ? 'TECHNICAL_RESPONSIBLE'
        : 'REVIEWER',
    ) +
    signatureCell('CLIENTE', 'CLIENT');
  let ending = reportSectionVisible(report, 'conclusion')
    ? chunks(data.finalReport)
        .map(
          (part, i) =>
            `<div class="evs-verdict ${i ? 'evs-verdict-continuation' : ''}">${escape(part || 'Laudo não informado.')}</div>`,
        )
        .join('')
    : '';
  if (reportSectionVisible(report, 'conclusion'))
    ending += `<div class="evs-legend"><h2>DESCONTINUIDADE</h2><div>${legend.map((col) => `<div>${col.map((text) => `<p>${text}</p>`).join('')}</div>`).join('')}</div></div>`;
  const result = `<div class="evs-result">${[
    ['APPROVED', 'APROVADO'],
    ['REJECTED', 'REPROVADO'],
    ['COMPLEMENTARY_EXAM', 'EXAME COMPLEMENTAR'],
  ]
    .map(([value, label]) => `<b>${label} (${data.finalResult === value ? 'X' : ' '})</b>`)
    .join('')}</div>`;
  const signoff =
    (reportSectionVisible(report, 'conclusion') ? result : '') +
    (reportSectionVisible(report, 'signatures') ? `<div class="evs-signers">${signers}</div>` : '');
  if (signoff) ending += `<div class="evs-signoff">${signoff}</div>`;
  for (const signer of report.signatures.filter(
    (s) => reportSectionVisible(report, 'signatures') && !used.has(s.id),
  ))
    ending += `<div class="evs-signers">${signatureCell(signer.role === 'REVIEWER' ? 'REVISOR' : 'RESPONSÁVEL', signer.role)}</div>`;
  if (ending)
    html += sheet(
      reportSectionVisible(report, 'conclusion') ? 'LAUDO FINAL' : 'RESPONSÁVEIS',
      ending,
    );
  return html;
}

export function evsDocumentHtml(body: string, final: boolean) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>${evsStyles}${referenceStyles}
  .evs-sheet::after{content:${final ? "''" : "'PRÉVIA · SEM VALIDADE FINAL'"};position:absolute;bottom:1mm;right:2mm;font:7px Arial;color:#888;pointer-events:none}
  </style></head><body>${body}</body></html>`;
}
