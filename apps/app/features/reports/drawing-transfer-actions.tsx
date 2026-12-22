import { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  customReportPages,
  newDrawingData,
  type DrawingData,
  type DrawingPoint,
  type DrawingTransfer,
  type Paginated,
  type Report,
  type ReportDrawing,
  type ReportMedia,
} from '@weldcosta/shared';
import { Button, Field, Info, Loading, Notice } from '../../components/ui';
import { PickerSheet } from '../../components/picker-sheet';
import { SelectField } from '../../components/select-field';
import { api } from '../../services/api';
import { useAuth } from '../../stores/auth';
import { useConnectivity } from '../../stores/connectivity';
import { useTheme } from '../../utils/theme';
import {
  exportDrawingTransfer,
  makeDrawingTransfer,
  pickDrawingTransfer,
  stageDrawingTransfer,
} from './drawing-transfer-files';
import type { ReportPhotoDraft } from './report-photo-drafts';

type TransferSheet = { data: DrawingData; points: DrawingPoint[]; pageTitle?: string };
export function reportDrawingSheets(report: Report): TransferSheet[] {
  const sheets: TransferSheet[] = [
    ...(report.drawings ?? []).map(({ data }) => ({ data, points: report.points ?? [] })),
    ...customReportPages(report.specificData).flatMap((page) =>
      page.drawings.map(({ data }) => ({
        data,
        points: page.points.map(({ key, number }) => ({ clientId: key, number })),
        pageTitle: page.title,
      })),
    ),
  ];
  const used = new Set(
    sheets.flatMap(({ data }) =>
      data.elements.flatMap((element) => (element.type === 'image' ? [element.mediaKey] : [])),
    ),
  );
  for (const media of report.media ?? []) {
    const key = media.clientUploadId ?? media.id;
    if (
      media.sectionKey !== 'drawing' ||
      media.reportPointId ||
      key.startsWith('drawing-image-') ||
      used.has(key) ||
      used.has(media.id)
    )
      continue;
    sheets.push({
      data: {
        ...newDrawingData(),
        title: (media.caption?.trim() || media.originalName).slice(0, 150),
        grid: 'none',
        elements: [
          {
            id: 'existing-image',
            type: 'image',
            mediaKey: key,
            x: 500,
            y: 400,
            width: 940,
            height: 740,
            rotation: 0,
            fit: 'contain',
          },
        ],
      },
      points: [],
    });
  }
  return sheets;
}

type Mode = 'menu' | 'reports' | 'source' | 'position' | 'export';
type Choice = { file: DrawingTransfer } | { report: Report; sheet: TransferSheet };
type Target = {
  sheets: ReportDrawing[];
  disabled: boolean;
  canUploadImages: boolean;
  draftKey: string;
  onInsert(position: number, drawing: DrawingData, photos: ReportPhotoDraft[]): void;
};

export function DrawingTransferActions({
  reportId,
  media = [],
  uris,
  exports,
  target,
}: {
  reportId?: string;
  media?: ReportMedia[];
  uris?: Record<string, string>;
  exports: TransferSheet[];
  target?: Target;
}) {
  const { styles } = useTheme();
  const accountId = useAuth((state) => state.session?.user.id);
  const online = useConnectivity((state) => state.online);
  const [mode, setMode] = useState<Mode>();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [sourceId, setSourceId] = useState<string>();
  const [choice, setChoice] = useState<Choice>();
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const pending = useRef(false);
  const active = useRef(false);
  const currentTarget = useRef(target);
  currentTarget.current = target;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const sources = useQuery({
    queryKey: ['drawing-sources', accountId, term, page],
    queryFn: ({ signal }) =>
      api<Paginated<Report>>(
        '/reports/drawing-sources?limit=12&sortBy=updatedAt&page=' +
          page +
          '&search=' +
          encodeURIComponent(term),
        { signal, accountId },
      ),
    enabled: !!accountId && online && mode === 'reports' && term === search.trim(),
  });
  const source = useQuery({
    queryKey: ['drawing-source', accountId, sourceId],
    queryFn: ({ signal }) => api<Report>('/reports/' + sourceId, { signal, accountId }),
    enabled: !!accountId && !!sourceId && online && mode === 'source',
  });
  if (!accountId) return null;
  const reset = () => {
    setMode(undefined);
    setChoice(undefined);
    setSourceId(undefined);
    setError(undefined);
  };
  const close = () => {
    if (!pending.current) reset();
  };
  const run = async (action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setError(undefined);
    setBusy(true);
    try {
      await action();
    } catch (cause) {
      if (active.current) setError(cause);
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  const choose = (next: Choice) => {
    if (!active.current || !target) return;
    setChoice(next);
    setPosition(target.sheets.length);
    setMode('position');
  };
  const hasImages =
    choice &&
    ('file' in choice
      ? !!choice.file.images.length
      : choice.sheet.data.elements.some((element) => element.type === 'image'));
  const insert = () => {
    if (!choice || !target || target.disabled || target.sheets.length >= 12) return;
    void run(async () => {
      if (hasImages && !target.canUploadImages)
        throw new Error('Sua conta precisa de permissão para adicionar as imagens deste desenho.');
      const payload =
        'file' in choice
          ? choice.file
          : await makeDrawingTransfer({
              ...choice.sheet,
              reportId: choice.report.id,
              media: choice.report.media ?? [],
              accountId,
            });
      if (!active.current) return;
      const staged = await stageDrawingTransfer(payload, accountId);
      try {
        const destination = currentTarget.current;
        if (
          !active.current ||
          !destination ||
          destination.disabled ||
          destination.sheets.length >= 12 ||
          (staged.photos.length > 0 && !destination.canUploadImages) ||
          destination.draftKey !== target.draftKey ||
          useAuth.getState().session?.user.id !== accountId
        )
          throw new Error('Aguarde a edição do relatório e tente importar novamente.');
        destination.onInsert(position, staged.drawing, staged.photos);
      } catch (cause) {
        await staged.discard();
        throw cause;
      }
      if (active.current) reset();
    });
  };
  const exportSheet = (sheet: TransferSheet) =>
    void run(async () => {
      const payload = await makeDrawingTransfer({ ...sheet, reportId, media, uris, accountId });
      if (!active.current || useAuth.getState().session?.user.id !== accountId) return;
      await exportDrawingTransfer(payload);
      if (active.current) reset();
    });
  const sourceItems = sources.data?.items.filter((item) => item.id !== reportId) ?? [];
  const sourceSheets = source.data ? reportDrawingSheets(source.data) : [];
  const title: Record<Mode, string> = {
    menu: 'Reutilizar desenho',
    reports: 'Relatórios com desenhos',
    source: 'Escolher desenho',
    position: 'Adicionar desenho ao relatório',
    export: 'Exportar desenho editável',
  };
  return (
    <>
      {target && (
        <Button
          title="Reutilizar desenho"
          icon="layers"
          small
          secondary
          disabled={target.disabled || target.sheets.length >= 12}
          onPress={() => setMode('menu')}
        />
      )}
      {exports.length > 0 && (
        <Button
          title="Exportar desenho"
          icon="download"
          small
          secondary
          onPress={() => setMode('export')}
        />
      )}
      <PickerSheet
        visible={!!mode}
        title={title[mode ?? 'menu']}
        icon="layers"
        onClose={close}
        footer={
          mode === 'position' && (
            <Button
              title="Inserir desenho"
              icon="plus"
              busy={busy}
              disabled={
                !target ||
                target.disabled ||
                target.sheets.length >= 12 ||
                (!!hasImages && !target.canUploadImages)
              }
              onPress={insert}
            />
          )
        }
      >
        <View style={{ gap: 10 }}>
          <Notice error={error} />
          {mode === 'menu' && (
            <>
              <Button
                title="Copiar de outro relatório"
                icon="folder"
                secondary
                disabled={busy || !online}
                onPress={() => {
                  setSearch('');
                  setTerm('');
                  setPage(1);
                  setMode('reports');
                }}
              />
              <Button
                title="Importar arquivo de desenho"
                icon="download"
                secondary
                busy={busy}
                onPress={() =>
                  void run(async () => {
                    const file = await pickDrawingTransfer();
                    if (file) choose({ file });
                  })
                }
              />
              {!online && (
                <Info
                  icon="folder"
                  text="Conecte-se para buscar relatórios da sua conta. Você pode importar um arquivo offline."
                />
              )}
            </>
          )}
          {mode === 'reports' && (
            <>
              <Field
                label="Buscar relatório"
                placeholder="Número ou título"
                value={search}
                maxLength={200}
                onChangeText={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
              />
              {!online ? (
                <Info text="Conecte-se para buscar relatórios da sua conta." icon="folder" />
              ) : term !== search.trim() || sources.isPending ? (
                <Loading />
              ) : sources.isError ? (
                <>
                  <Notice error={sources.error} />
                  <Button
                    title="Tentar novamente"
                    secondary
                    onPress={() => void sources.refetch()}
                  />
                </>
              ) : (
                <>
                  {!sourceItems.length && (
                    <Info
                      text="Nenhum outro relatório nesta página. Tente buscar por outro título ou número."
                      icon="folder"
                    />
                  )}
                  {sourceItems.map((report) => (
                    <View key={report.id} style={{ gap: 4 }}>
                      <Button
                        title={[report.number, report.title || report.reportType.name]
                          .filter(Boolean)
                          .join(' · ')}
                        icon="report"
                        secondary
                        onPress={() => {
                          setSourceId(report.id);
                          setMode('source');
                        }}
                      />
                      <Text style={styles.muted}>
                        {report.company.name} · {report.project.name}
                      </Text>
                    </View>
                  ))}
                  {(sources.data?.pages ?? 0) > 1 && (
                    <View style={styles.row}>
                      <Button
                        title="Anterior"
                        small
                        secondary
                        disabled={page <= 1}
                        onPress={() => setPage(page - 1)}
                      />
                      <Text style={styles.muted}>
                        Página {page} de {sources.data?.pages}
                      </Text>
                      <Button
                        title="Próxima"
                        small
                        secondary
                        disabled={page >= (sources.data?.pages ?? 1)}
                        onPress={() => setPage(page + 1)}
                      />
                    </View>
                  )}
                </>
              )}
            </>
          )}
          {mode === 'source' && (
            <>
              <Button
                title="Voltar aos relatórios"
                icon="arrow-left"
                variant="ghost"
                small
                onPress={() => setMode('reports')}
              />
              {!online ? (
                <Info text="Conecte-se para abrir este relatório." icon="folder" />
              ) : source.isPending ? (
                <Loading />
              ) : (
                <>
                  <Notice error={source.error} />
                  {source.isError && (
                    <Button
                      title="Tentar novamente"
                      secondary
                      onPress={() => void source.refetch()}
                    />
                  )}
                  {source.data && !sourceSheets.length && (
                    <Info text="Este relatório não tem desenhos disponíveis." icon="layers" />
                  )}
                  {sourceSheets.map((sheet, index) => (
                    <Button
                      key={index}
                      title={[
                        sheet.data.title || 'Desenho ' + (index + 1),
                        sheet.pageTitle,
                        'Rev. ' + sheet.data.revision,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      secondary
                      icon="layers"
                      onPress={() => choose({ report: source.data!, sheet })}
                    />
                  ))}
                </>
              )}
            </>
          )}
          {mode === 'position' && choice && target && (
            <>
              <Text style={styles.label}>
                {('file' in choice ? choice.file.drawing : choice.sheet.data).title || 'Desenho'}
              </Text>
              <Text style={styles.muted}>
                A cópia inclui as imagens do desenho. A numeração aparece como marcação editável.
              </Text>
              {!!target.sheets.length && (
                <SelectField
                  label="Posição da folha"
                  value={String(position)}
                  options={[
                    { value: '0', label: 'Primeiro desenho' },
                    ...target.sheets.map((sheet, i) => ({
                      value: String(i + 1),
                      label: 'Após desenho ' + (i + 1) + ' · ' + sheet.data.title,
                    })),
                  ]}
                  disabled={busy}
                  onChange={(value) => {
                    if (value) setPosition(Number(value));
                  }}
                />
              )}
              {hasImages && !target.canUploadImages && !target.disabled && (
                <Info text="Sua conta precisa de permissão para adicionar as imagens deste desenho." />
              )}
            </>
          )}
          {mode === 'export' && (
            <>
              <Text style={styles.muted}>
                Quem receber o arquivo pode importar e editar o desenho em outro relatório.
              </Text>
              {exports.map((sheet, index) => (
                <Button
                  key={index}
                  title={
                    exports.length === 1
                      ? Platform.OS === 'web'
                        ? 'Baixar arquivo'
                        : 'Compartilhar arquivo'
                      : [sheet.data.title || 'Desenho ' + (index + 1), sheet.pageTitle]
                          .filter(Boolean)
                          .join(' · ')
                  }
                  icon="download"
                  disabled={busy}
                  onPress={() => exportSheet(sheet)}
                />
              ))}
              {busy && <Loading />}
            </>
          )}
        </View>
      </PickerSheet>
    </>
  );
}
