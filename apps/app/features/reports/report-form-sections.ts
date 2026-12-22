import {
  orderedPersonalizedPages,
  personalizedReportCode,
  reportSectionId,
  reportSections,
  reportTypeCodes,
  type ReportSection,
} from '@weldcosta/shared';

export type ReportFormSection = ReportSection & {
  content?:
    'points' | 'discontinuities' | 'inspectionRecords' | 'signatures' | 'drawings' | 'testPhotos';
  stage?: 0 | 1;
};

// The model defines the complete form. Company/project defaults only supply values.
export function reportFormSections(
  code: string,
  base: ReportSection[],
  order?: unknown,
): ReportFormSection[] {
  if (code === personalizedReportCode)
    return orderedPersonalizedPages(order).map(({ id, title }) => ({
      title,
      fields: base.find((section) => reportSectionId(section) === id)?.fields ?? [],
      content:
        id === 'drawings' || id === 'points' || id === 'testPhotos' || id === 'signatures'
          ? id
          : undefined,
      stage: 0,
    }));
  const sections: ReportFormSection[] = [...base];
  const conclusion = sections.findIndex((section) =>
    ['Laudo', 'Observação'].includes(section.title),
  );
  sections.splice(
    conclusion < 0 ? sections.length : conclusion,
    0,
    ...(code === 'LP'
      ? [{ title: 'Descontinuidades', fields: [], content: 'discontinuities' as const }]
      : []),
    ...(code === 'EVD'
      ? [{ title: 'Registros de inspeção', fields: [], content: 'inspectionRecords' as const }]
      : []),
    ...(!['TH', 'ME'].includes(code)
      ? [{ title: 'Desenho técnico', fields: [], content: 'drawings' as const }]
      : []),
    ...(['LP', 'TH', 'ME'].includes(code)
      ? [
          {
            title:
              code === 'ME'
                ? 'Fotos e pontos de medição'
                : code === 'TH'
                  ? 'Imagens do ensaio'
                  : 'Fotos do ensaio',
            fields: [],
            content: 'testPhotos' as const,
          },
        ]
      : []),
    ...(!['TH', 'ME'].includes(code) && reportTypeCodes.some((registered) => registered === code)
      ? [
          {
            title: code === 'ME' ? 'Pontos de medição' : 'Pontos de solda',
            fields: [],
            content: 'points' as const,
          },
        ]
      : []),
  );
  sections.push({ title: 'Responsáveis', fields: [], content: 'signatures' });
  if (Array.isArray(order) && order.length) {
    const positions = new Map(order.map((id, index) => [id, index]));
    sections.sort((a, b) => {
      const stage = reportFormStage(a);
      const group = stage - reportFormStage(b);
      if (group || stage === 1) return group;
      return (
        (positions.get(reportSectionId(a)) ?? order.length) -
        (positions.get(reportSectionId(b)) ?? order.length)
      );
    });
  }
  return sections;
}

export function reportFormStage(section: ReportFormSection) {
  if (section.stage !== undefined) return section.stage;
  const id = reportSectionId(section);
  return id === 'conclusion' || id === 'signatures' ? 1 : 0;
}

export function hasReportForm(code: string, customFields?: Record<string, unknown>) {
  return !!reportSections[code]?.length || !!Object.keys(customFields ?? {}).length;
}
