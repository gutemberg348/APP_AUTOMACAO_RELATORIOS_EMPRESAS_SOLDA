import { useState } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  orderedPersonalizedPages,
  personalizedReportPages,
  type ReportSectionId,
} from '@weldcosta/shared';
import { PickerSheet } from '../../components/picker-sheet';
import { Button, IconButton } from '../../components/ui';
import { useTheme } from '../../utils/theme';

export function PersonalizedPageSelection({
  value,
  onChange,
}: {
  value: ReportSectionId[];
  onChange(value: ReportSectionId[]): void;
}) {
  const { styles, tokens: t } = useTheme();
  const selected = orderedPersonalizedPages(value).filter(({ id }) => value.includes(id));
  const available = personalizedReportPages.filter(({ id }) => !value.includes(id));
  const move = (position: number, nextPosition: number) => {
    const next = [...value];
    [next[position], next[nextPosition]] = [next[nextPosition]!, next[position]!];
    onChange(next);
  };
  return (
    <View style={{ gap: 16 }}>
      {selected.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={styles.label}>
            Ordem no PDF
          </Text>
          {selected.map(({ id, title }, position) => (
            <View
              key={id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: 48,
                gap: 8,
                paddingHorizontal: 8,
                borderWidth: 1,
                borderColor: t.colors.selectionBorder,
                backgroundColor: t.colors.blueSoft,
                borderRadius: 10,
              }}
            >
              <Text style={[styles.label, { color: t.colors.blue }]}>{position + 1}ª</Text>
              <Text style={[styles.label, { flex: 1 }]}>{title}</Text>
              {selected.length > 1 && (
                <View style={{ flexDirection: 'row' }}>
                  <IconButton
                    label={'Subir ' + title}
                    icon="chevron-up"
                    small
                    disabled={position === 0}
                    onPress={() => move(position, position - 1)}
                  />
                  <IconButton
                    label={'Descer ' + title}
                    icon="chevron-down"
                    small
                    disabled={position === selected.length - 1}
                    onPress={() => move(position, position + 1)}
                  />
                </View>
              )}
              <IconButton
                label={'Retirar ' + title}
                icon="close"
                small
                onPress={() => onChange(value.filter((page) => page !== id))}
              />
            </View>
          ))}
        </View>
      )}
      {available.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={styles.label}>
            {selected.length ? 'Escolha a próxima página' : 'Escolha a primeira página'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {available.map(({ id, title }) => (
              <Button
                key={id}
                title={title}
                icon="plus"
                small
                secondary
                style={{ flexBasis: '45%', flexGrow: 1, minHeight: 44 }}
                onPress={() => onChange([...value, id])}
              />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

export function PersonalizedPageSettings({
  value,
  onChange,
  disabled,
  buttonStyle,
}: {
  value: ReportSectionId[];
  onChange(value: ReportSectionId[]): void;
  disabled: boolean;
  buttonStyle?: StyleProp<ViewStyle>;
}) {
  const [selection, setSelection] = useState<ReportSectionId[]>();
  return (
    <>
      <Button
        title="Páginas do relatório"
        icon="layers"
        secondary
        small
        style={buttonStyle}
        disabled={disabled}
        onPress={() => setSelection(value)}
      />
      <PickerSheet
        visible={!!selection}
        title="Páginas do relatório"
        subtitle="Adicione as páginas e use as setas para ajustar a ordem."
        icon="layers"
        onClose={() => setSelection(undefined)}
        footer={
          <Button
            title="Aplicar"
            icon="check"
            disabled={disabled}
            onPress={() => {
              if (selection) onChange(selection);
              setSelection(undefined);
            }}
          />
        }
      >
        {selection && <PersonalizedPageSelection value={selection} onChange={setSelection} />}
      </PickerSheet>
    </>
  );
}
