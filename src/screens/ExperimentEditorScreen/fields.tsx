/** Small form controls for the experiment editor. */
import React, {useContext, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {
  Button,
  IconButton,
  SegmentedButtons,
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {Menu} from '../../components';
import {L10nContext} from '../../utils';

export const mono = {
  fontFamily: Platform.select({ios: 'Menlo', android: 'monospace'}),
  fontSize: 13,
};

export const Help: React.FC<{children: string}> = ({children}) => {
  const theme = useTheme();
  return (
    <Text
      variant="bodySmall"
      style={[styles.help, {color: theme.colors.onSurfaceVariant}]}>
      {children}
    </Text>
  );
};

/** One line of text, an expression, or a multi-line template. */
export const Field: React.FC<{
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  kind?: 'text' | 'expr' | 'template' | 'code' | 'number';
  help?: string;
  placeholder?: string;
}> = ({label, value, onChange, kind = 'text', help, placeholder}) => {
  const multiline = kind === 'template' || kind === 'code';
  return (
    <View style={styles.field}>
      <TextInput
        mode="outlined"
        dense
        label={label}
        value={value ?? ''}
        placeholder={placeholder}
        onChangeText={onChange}
        multiline={multiline}
        numberOfLines={kind === 'code' ? 10 : multiline ? 3 : 1}
        autoCapitalize={
          kind === 'text' || kind === 'template' ? 'sentences' : 'none'
        }
        autoCorrect={kind === 'text' || kind === 'template'}
        keyboardType={kind === 'number' ? 'numeric' : 'default'}
        style={kind === 'expr' || kind === 'code' ? mono : undefined}
        left={kind === 'expr' ? <TextInput.Affix text="ƒ" /> : undefined}
      />
      {!!help && <Help>{help}</Help>}
    </View>
  );
};

export const NumberField: React.FC<{
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  help?: string;
}> = ({label, value, onChange, help}) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return (
    <Field
      label={label}
      kind="number"
      value={text}
      help={help}
      onChange={t => {
        setText(t);
        const n = Number(t);
        onChange(t.trim() === '' || Number.isNaN(n) ? undefined : n);
      }}
    />
  );
};

export const Toggle: React.FC<{
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  help?: string;
}> = ({label, value, onChange, help}) => (
  <View style={styles.field}>
    <View style={styles.row}>
      <Text variant="bodyMedium" style={styles.grow}>
        {label}
      </Text>
      <Switch value={value} onValueChange={onChange} />
    </View>
    {!!help && <Help>{help}</Help>}
  </View>
);

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  help,
}: {
  label: string;
  value: T;
  options: Array<{value: T; label: string}>;
  onChange: (v: T) => void;
  help?: string;
}) {
  const [open, setOpen] = useState(false);
  if (options.length <= 3) {
    return (
      <View style={styles.field}>
        <Text variant="labelMedium" style={styles.label}>
          {label}
        </Text>
        <SegmentedButtons
          density="small"
          value={value}
          onValueChange={v => onChange(v as T)}
          buttons={options.map(o => ({value: o.value, label: o.label}))}
        />
        {!!help && <Help>{help}</Help>}
      </View>
    );
  }
  return (
    <View style={styles.field}>
      <Text variant="labelMedium" style={styles.label}>
        {label}
      </Text>
      <Menu
        visible={open}
        onDismiss={() => setOpen(false)}
        anchor={
          <Button
            mode="outlined"
            icon="chevron-down"
            contentStyle={styles.menuButton}
            onPress={() => setOpen(true)}>
            {options.find(o => o.value === value)?.label ?? value}
          </Button>
        }>
        {options.map(o => (
          <Menu.Item
            key={o.value}
            label={o.label}
            onPress={() => {
              onChange(o.value);
              setOpen(false);
            }}
          />
        ))}
      </Menu>
      {!!help && <Help>{help}</Help>}
    </View>
  );
}

/** Rows of name = expression, e.g. a Compute step or a Record step's columns. */
export const Pairs: React.FC<{
  label: string;
  value: Array<[string, string]>;
  onChange: (v: Array<[string, string]>) => void;
  nameLabel?: string;
  help?: string;
}> = ({label, value, onChange, nameLabel, help}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const set = (i: number, j: 0 | 1, t: string) =>
    onChange(
      value.map((p, k) =>
        k === i ? ((j === 0 ? [t, p[1]] : [p[0], t]) as [string, string]) : p,
      ),
    );
  return (
    <View style={styles.field}>
      <Text variant="labelMedium" style={styles.label}>
        {label}
      </Text>
      {value.map(([n, e], i) => (
        <View
          key={i}
          style={[styles.pair, {borderColor: theme.colors.outlineVariant}]}>
          <View style={styles.grow}>
            <TextInput
              mode="flat"
              dense
              label={nameLabel ?? l10n.afferent.editor.name}
              value={n}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={t => set(i, 0, t)}
              style={[mono, styles.flat]}
            />
            <TextInput
              mode="flat"
              dense
              label={l10n.afferent.editor.equalsValue}
              value={e}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={t => set(i, 1, t)}
              style={[mono, styles.flat]}
              left={<TextInput.Affix text="ƒ" />}
            />
          </View>
          <View>
            <IconButton
              icon="arrow-up"
              size={16}
              disabled={i === 0}
              accessibilityLabel={l10n.afferent.editor.moveUp}
              onPress={() => {
                const next = [...value];
                [next[i - 1], next[i]] = [next[i], next[i - 1]];
                onChange(next);
              }}
            />
            <IconButton
              icon="close"
              size={16}
              accessibilityLabel={l10n.afferent.editor.remove}
              onPress={() => onChange(value.filter((_, k) => k !== i))}
            />
          </View>
        </View>
      ))}
      <Button
        compact
        mode="text"
        icon="plus"
        style={styles.left}
        onPress={() => onChange([...value, ['', '']])}>
        {l10n.afferent.editor.addRow}
      </Button>
      {!!help && <Help>{help}</Help>}
    </View>
  );
};

/** A list of plain strings, one per line. */
export const Lines: React.FC<{
  label: string;
  value: string[] | undefined;
  onChange: (v: string[]) => void;
  help?: string;
}> = ({label, value, onChange, help}) => (
  <Field
    label={label}
    kind="template"
    value={(value ?? []).join('\n')}
    help={help}
    onChange={t => onChange(t.split('\n'))}
  />
);

const styles = StyleSheet.create({
  field: {marginTop: 10},
  help: {marginTop: 2, marginLeft: 4},
  label: {marginBottom: 4},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
  left: {alignSelf: 'flex-start'},
  menuButton: {flexDirection: 'row-reverse', justifyContent: 'space-between'},
  pair: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    marginTop: 6,
    overflow: 'hidden',
  },
  flat: {backgroundColor: 'transparent'},
});
