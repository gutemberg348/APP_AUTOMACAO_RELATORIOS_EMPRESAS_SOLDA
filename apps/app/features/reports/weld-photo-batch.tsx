import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Text, View, type ViewInstance } from 'react-native';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { drawingId } from '@weldcosta/shared';
import { MediaSourcePicker } from '../../components/media-source-picker';
import { SelectField } from '../../components/select-field';
import { Button, Card, Field, Notice, PanelHeader } from '../../components/ui';
import { TransferProgress } from '../../components/transfer-progress';
import { usePageScroll } from '../../components/page-scroll';
import { keepReportAsset } from '../../services/offline-files';
import { useTheme } from '../../utils/theme';
import { checkReportPhoto } from './check-report-photo';
import { type ReportPhotoDraft, useReportPhotoDrafts } from './report-photo-drafts';
import { batchWeldDimensions, suggestedWeldSlots, type BatchWeld } from './weld-photo-batch-values';

type SelectedPhoto = {
  id: string;
  asset: DocumentPickerAsset;
  sha256: string;
  allowDuplicate: boolean;
  weldKey: string;
};

export function WeldPhotoBatch({
  welds,
  withDimensions,
  available,
  draftKey,
  reportId,
  projectId,
  onPickingChange,
  onDimensionsChange,
}: {
  welds: BatchWeld[];
  withDimensions: boolean;
  available: boolean;
  draftKey: string;
  reportId?: string;
  projectId?: string;
  onPickingChange(busy: boolean): void;
  onDimensionsChange(dimensions: Map<string, string>): void;
}) {
  const { tokens: t, styles } = useTheme();
  const reveal = usePageScroll();
  const top = useRef<ViewInstance>(null);
  const selection = useRef<SelectedPhoto[]>([]);
  const applying = useRef(false);
  const [picking, setPicking] = useState(false);
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [step, setStep] = useState<'photos' | 'dimensions'>('photos');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<unknown>();
  const reviewing = photos.length > 0;
  const completed = !reviewing && !!message;
  useEffect(() => {
    if (!reviewing && !completed) return;
    const frame = requestAnimationFrame(() => reveal(top.current));
    return () => cancelAnimationFrame(frame);
  }, [reviewing, step, completed, reveal]);
  const options = welds.map((weld) => ({
    value: weld.key,
    label: weld.label,
    icon: 'pin' as const,
  }));
  const assigned = new Set(photos.map((photo) => photo.weldKey));
  const dimensions = batchWeldDimensions(welds, edits);
  const unassigned = photos.filter(
    (photo) => !welds.some((weld) => weld.key === photo.weldKey),
  ).length;
  const distribute = (selected: SelectedPhoto[], photosPerWeld: number) => {
    const slots = suggestedWeldSlots(welds, photosPerWeld);
    setPhotos(selected.map((photo, i) => ({ ...photo, weldKey: slots[i] ?? '' })));
  };
  const close = () => {
    selection.current = [];
    setPhotos([]);
    setEdits({});
    setStep('photos');
    setError(undefined);
    onPickingChange(false);
  };
  const apply = async () => {
    if (unassigned || !photos.length || applying.current) return;
    applying.current = true;
    Keyboard.dismiss();
    setSaving(true);
    setError(undefined);
    const added: ReportPhotoDraft[] = [];
    try {
      for (const photo of photos) {
        const weld = welds.find((item) => item.key === photo.weldKey)!;
        setProgress(`Guardando foto ${added.length + 1} de ${photos.length} · ${weld.label}`);
        try {
          const asset = await keepReportAsset(photo.asset, drawingId());
          added.push({
            id: photo.id,
            asset,
            sha256: photo.sha256,
            allowDuplicate: photo.allowDuplicate,
            pointKey: weld.key,
            pointNumber: weld.number,
            sectionKey: 'photos',
            caption: '',
          });
        } catch (cause) {
          setError(
            new Error(
              `${weld.label} · ${photo.asset.name}. ${cause instanceof Error ? cause.message : 'Não foi possível guardar a foto.'}`,
            ),
          );
          break;
        }
      }
      if (!added.length) return;
      if (withDimensions) {
        // Include earlier changes even if saving stopped between two photo groups.
        const completedWelds = new Set(added.map((photo) => photo.pointKey));
        onDimensionsChange(new Map([...dimensions].filter(([key]) => completedWelds.has(key))));
      }
      useReportPhotoDrafts.getState().update(draftKey, (current) => ({
        ...current,
        projectId,
        photos: [...current.photos, ...added],
      }));
      setMessage(`${added.length} foto(s) adicionada(s) aos pontos. Envio ao salvar o relatório.`);
      if (added.length === photos.length) close();
      else setPhotos(photos.slice(added.length));
    } finally {
      applying.current = false;
      setProgress('');
      setSaving(false);
    }
  };
  return (
    <View ref={top} style={{ gap: 10 }}>
      {available && (
        <Button
          title="Preencher fotos em lote"
          icon="image"
          secondary
          disabled={!welds.length}
          onPress={() => {
            setMessage('');
            setPicking(true);
            onPickingChange(true);
          }}
        />
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          {message}
        </Text>
      )}
      <MediaSourcePicker
        visible={picking}
        maxSelections={100}
        contextLabel="Fotos dos pontos de solda"
        selectionDescription="Selecione várias fotos. Na próxima etapa, escolha a solda de cada uma."
        onSelect={async (asset, progress, confirmDuplicate) => {
          const { sha256, duplicate } = await checkReportPhoto(
            asset,
            draftKey,
            { reportId, projectId },
            progress,
          );
          const repeated = duplicate || selection.current.some((photo) => photo.sha256 === sha256);
          if (repeated && !(await confirmDuplicate())) return false;
          selection.current.push({
            id: drawingId(),
            asset,
            sha256,
            allowDuplicate: repeated,
            weldKey: '',
          });
        }}
        onClose={() => {
          setPicking(false);
          if (selection.current.length) distribute(selection.current, withDimensions ? 2 : 1);
          else close();
        }}
      />
      {!!photos.length && (
        <Card style={{ gap: 12 }}>
          <PanelHeader
            title={step === 'photos' ? 'Vincular fotos às soldas' : 'Diâmetro por solda'}
            subtitle={
              step === 'photos'
                ? `${photos.length} foto(s) · confira o ponto de cada imagem.`
                : 'Ao alterar um diâmetro, as próximas soldas deste lote recebem a mesma medida. Edite onde ela mudar.'
            }
            icon={step === 'photos' ? 'image' : 'ruler'}
          />
          {step === 'photos' ? (
            <>
              <View style={styles.row}>
                <Button
                  title="Distribuir 1 por solda"
                  small
                  secondary
                  onPress={() => distribute(photos, 1)}
                  disabled={saving}
                />
                <Button
                  title="Distribuir 2 por solda"
                  small
                  secondary
                  onPress={() => distribute(photos, 2)}
                  disabled={saving}
                />
              </View>
              {photos.map((photo, index) => (
                <View
                  key={photo.id}
                  style={{
                    flexDirection: 'row',
                    gap: 10,
                    alignItems: 'center',
                    borderTopWidth: 1,
                    borderColor: t.colors.line,
                    paddingTop: 10,
                  }}
                >
                  <Image
                    source={{ uri: photo.asset.uri }}
                    resizeMode="contain"
                    style={{
                      width: 76,
                      height: 76,
                      borderRadius: 8,
                      backgroundColor: t.colors.soft,
                    }}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <SelectField
                      label={'Solda da foto ' + (index + 1)}
                      value={photo.weldKey}
                      options={options}
                      disabled={saving}
                      onChange={(weldKey) =>
                        setPhotos((current) =>
                          current.map((item) =>
                            item.id === photo.id ? { ...item, weldKey } : item,
                          ),
                        )
                      }
                    />
                    <Button
                      title="Retirar do lote"
                      small
                      variant="ghost"
                      disabled={saving}
                      onPress={() => {
                        if (photos.length === 1) close();
                        else setPhotos((current) => current.filter((item) => item.id !== photo.id));
                      }}
                    />
                  </View>
                </View>
              ))}
              {unassigned > 0 && (
                <Text accessibilityLiveRegion="polite" style={styles.muted}>
                  Escolha a solda de {unassigned === 1 ? '1 foto' : `${unassigned} fotos`} para
                  continuar.
                </Text>
              )}
              <Button
                title={
                  withDimensions ? 'Continuar para os diâmetros' : 'Adicionar fotos aos pontos'
                }
                icon="check"
                disabled={!!unassigned || saving}
                onPress={() => (withDimensions ? setStep('dimensions') : void apply())}
              />
            </>
          ) : (
            <>
              {welds
                .filter((weld) => assigned.has(weld.key))
                .map((weld) => (
                  <Field
                    key={weld.key}
                    label={'Diâmetro · ' + weld.label}
                    value={dimensions.get(weld.key) ?? ''}
                    selectTextOnFocus
                    editable={!saving}
                    maxLength={10000}
                    placeholder={'Ex.: 3"'}
                    onChangeText={(value) => setEdits((old) => ({ ...old, [weld.key]: value }))}
                  />
                ))}
              <Button
                title="Adicionar fotos aos pontos"
                icon="check"
                disabled={!!unassigned || saving}
                onPress={() => void apply()}
              />
              <Button
                title="Voltar às fotos"
                small
                secondary
                disabled={saving}
                onPress={() => setStep('photos')}
              />
            </>
          )}
          <Notice error={error} />
          {!!progress && <TransferProgress message={progress} />}
          <Button
            title="Fechar preenchimento em lote"
            variant="ghost"
            small
            disabled={saving}
            onPress={close}
          />
        </Card>
      )}
    </View>
  );
}
