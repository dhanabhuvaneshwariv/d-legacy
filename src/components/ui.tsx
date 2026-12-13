import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useRef, useState, type ComponentProps, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';

import type { Tone } from '@/lib/format';
import { makeStyles, useAppTheme } from '@/lib/theme';

export function Card({ children }: PropsWithChildren) {
  return <View style={useStyles().card}>{children}</View>;
}

type IconName = ComponentProps<typeof Ionicons>['name'];

export function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Ionicons name={icon} size={22} color={theme.accent} />
    </Pressable>
  );
}

// Closes any screens opened on top of the tabs, then switches to the Today tab.
function goToToday() {
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/');
}

// Header button that returns to the Today tab from anywhere.
export function HomeButton({ inset = 0 }: { inset?: number }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go to Today"
      hitSlop={10}
      onPress={goToToday}
      style={({ pressed }) => [{ marginHorizontal: inset }, pressed && styles.pressed]}>
      <Ionicons name="home-outline" size={22} color={theme.chromeAccent} />
    </Pressable>
  );
}

// Lists that show a Fab need this much bottom padding so the last card isn't hidden behind it.
export const FAB_CLEARANCE = 100;

export function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <View style={styles.fabWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.fab, pressed && styles.pressed]}>
        <Ionicons name="add" size={32} color={theme.onPrimary} />
      </Pressable>
    </View>
  );
}

export function Row({ children }: PropsWithChildren) {
  return <View style={useStyles().row}>{children}</View>;
}

export function Title({ children }: PropsWithChildren) {
  return <Text style={useStyles().title}>{children}</Text>;
}

export function Muted({ children }: PropsWithChildren) {
  return <Text style={useStyles().muted}>{children}</Text>;
}

export function SectionHeader({ children }: PropsWithChildren) {
  return <Text style={useStyles().section}>{children}</Text>;
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const styles = useStyles();
  const c = useAppTheme().tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  busy,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'plain';
}) {
  const styles = useStyles();
  const theme = useAppTheme();
  const primary = variant === 'primary';
  const textColor = primary ? theme.onPrimary : theme.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonPlain,
        (disabled || busy) && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {busy ? <ActivityIndicator color={textColor} /> : <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={theme.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Spinner() {
  return <ActivityIndicator style={useStyles().center} color={useAppTheme().accent} />;
}

export function StateMessage({ isLoading, error, empty }: { isLoading: boolean; error: string | null; empty: ReactNode }) {
  const styles = useStyles();
  if (error) return <Text style={[styles.center, styles.error]}>{error}</Text>;
  if (isLoading) return <Spinner />;
  return <Text style={[styles.center, styles.muted]}>{empty}</Text>;
}

export function Choices<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choices}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.choice, on && styles.choiceOn]}>
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Like Choices, but any number can be on at once.
export function MultiChoices<T extends string | number>({
  options,
  values,
  onToggle,
}: {
  options: { value: T; label: string }[];
  values: T[];
  onToggle: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choices}>
      {options.map((o) => {
        const on = values.includes(o.value);
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(o.value)}
            style={[styles.choice, on && styles.choiceOn]}>
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ErrorText({ children }: PropsWithChildren) {
  return <Text style={useStyles().error}>{children}</Text>;
}

export function Select<T extends string | number>({
  label,
  placeholder,
  options,
  value,
  onChange,
  compact,
}: {
  label: string;
  placeholder: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  // A small dropdown with no label shown, to sit at the end of a row (the label still names it and its sheet).
  compact?: boolean;
}) {
  const styles = useStyles();
  const theme = useAppTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  // Compact: a small menu just under the button (above it when there's no room below), instead of a full sheet.
  const anchorRef = useRef<ComponentRef<typeof View>>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; left: number } | null>(null);
  const { height: windowHeight } = useWindowDimensions();

  function show() {
    if (!compact) return setOpen(true);
    anchorRef.current?.measureInWindow((x, y, width, height) => {
      const menuHeight = options.length * COMPACT_ROW + 10;
      const below = y + height + 4;
      setMenuAt({
        top: below + menuHeight > windowHeight - 8 ? Math.max(8, y - menuHeight - 4) : below,
        left: Math.max(8, x + width - COMPACT_MENU_WIDTH),
      });
      setOpen(true);
    });
  }

  function pick(next: T) {
    setOpen(false);
    onChange(next);
  }

  return (
    <View style={compact ? undefined : styles.field}>
      {!compact && <Text style={styles.fieldLabel}>{label}</Text>}
      <Pressable
        ref={anchorRef}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        disabled={options.length === 0}
        onPress={show}
        style={({ pressed }) => [
          styles.input,
          styles.select,
          compact && styles.selectCompact,
          options.length === 0 && styles.disabled,
          pressed && styles.pressed,
        ]}>
        <Text style={[selected ? styles.selectText : styles.muted, compact && styles.selectCompactText]}>{selected?.label ?? placeholder}</Text>
        <Ionicons name="chevron-down" size={compact ? 16 : 18} color={theme.muted} />
      </Pressable>
      {compact ? (
        <Modal visible={open} transparent animationType="none" statusBarTranslucent onRequestClose={() => setOpen(false)}>
          <Pressable accessibilityLabel="Close" style={styles.backdropTap} onPress={() => setOpen(false)} />
          {menuAt && (
            <View accessibilityLabel={label} style={[styles.menu, { top: menuAt.top, left: menuAt.left }]}>
              {options.map((o) => {
                const on = o.value === value;
                return (
                  <Pressable
                    key={String(o.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => pick(o.value)}
                    style={({ pressed }) => [styles.menuOption, pressed && styles.pressed]}>
                    <Text style={[styles.menuText, on && styles.optionTextOn]}>{o.label}</Text>
                    {on && <Ionicons name="checkmark" size={16} color={theme.accent} />}
                  </Pressable>
                );
              })}
            </View>
          )}
        </Modal>
      ) : (
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable accessibilityLabel="Close" style={styles.backdropTap} onPress={() => setOpen(false)} />
          <View style={styles.sheet}>
            <Text style={styles.section}>{label}</Text>
            <ScrollView>
              {options.map((o) => {
                const on = o.value === value;
                return (
                  <Pressable
                    key={String(o.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setOpen(false);
                      onChange(o.value);
                    }}
                    style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
                    <Text style={[styles.optionText, on && styles.optionTextOn]}>{o.label}</Text>
                    {on && <Ionicons name="checkmark" size={18} color={theme.accent} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
      )}
    </View>
  );
}

const COMPACT_ROW = 38;
const COMPACT_MENU_WIDTH = 140;

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    padding: 14,
    gap: 6,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 16, fontWeight: '600', color: t.text, flexShrink: 1 },
  muted: { fontSize: 14, color: t.muted },
  section: {
    fontSize: 13,
    fontWeight: '600',
    color: t.accent,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginHorizontal: 16,
    marginTop: 18,
    marginBottom: 8,
  },
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  button: { borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: t.primary },
  buttonPlain: { backgroundColor: 'transparent' },
  buttonText: { fontSize: 16, fontWeight: '600', letterSpacing: 0.5 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 14, fontWeight: '500', color: t.text },
  input: {
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: t.text,
  },
  center: { textAlign: 'center', marginTop: 40, marginHorizontal: 24 },
  error: { color: t.danger },
  iconButton: { padding: 4 },
  fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 20, alignItems: 'center', pointerEvents: 'box-none' },
  fab: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: t.primary,
    borderWidth: 2,
    borderColor: t.dark ? t.accent : t.chromeAccent,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 3px 8px rgba(0, 0, 0, 0.35)',
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.card,
  },
  choiceOn: { backgroundColor: t.primary, borderColor: t.primary },
  choiceText: { color: t.text, fontSize: 14 },
  choiceTextOn: { color: t.onPrimary, fontWeight: '600' },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectText: { fontSize: 16, color: t.text, flexShrink: 1 },
  selectCompact: { width: 140, paddingVertical: 6, paddingHorizontal: 10, gap: 4 },
  selectCompactText: { fontSize: 14 },
  backdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  backdropTap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  sheet: {
    maxHeight: '70%',
    backgroundColor: t.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    paddingBottom: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: t.border,
  },
  optionText: { fontSize: 16, color: t.text, flexShrink: 1 },
  optionTextOn: { fontWeight: '600', color: t.accent },
  menu: {
    position: 'absolute',
    width: COMPACT_MENU_WIDTH,
    backgroundColor: t.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: t.border,
    paddingVertical: 4,
    boxShadow: '0px 4px 12px rgba(0, 0, 0, 0.35)',
  },
  menuOption: { height: COMPACT_ROW, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingHorizontal: 12 },
  menuText: { fontSize: 14, color: t.text, flexShrink: 1 },
}));
