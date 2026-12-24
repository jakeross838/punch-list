// The short message at the bottom of the screen, often with Undo. On the iPhone a sheet covers the
// whole app, so the message is drawn by whatever is on top: the sheet opened last, or the app itself
// when none is open. It sits above the keyboard, and goes at once: a second copy never shows as it
// passes from a closing sheet to the app.

import { useIsFocused } from 'expo-router';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/constants/theme';
import type { ToastRequest } from './feedback-types';
import { Text } from './Text';
import { Touchable } from './Touchable';

interface Showing {
  toast: (ToastRequest & { id: number }) | null;
  /** The sheets that are up, the last opened last. */
  sheets: object[];
}

const SHOWN_FOR = 4500;
let now: Showing = { toast: null, sheets: [] };
let timer: ReturnType<typeof setTimeout> | null = null;
let count = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<Showing>): void {
  now = { ...now, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const read = () => now;

export function showToast(request: ToastRequest): void {
  if (timer) clearTimeout(timer);
  count += 1;
  set({ toast: { ...request, id: count } });
  timer = setTimeout(hideToast, SHOWN_FOR);
}

function hideToast(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  set({ toast: null });
}

function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => (Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0));
  useEffect(() => {
    const up = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates?.height ?? 0));
    const down = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      up?.remove();
      down?.remove();
    };
  }, []);
  return height;
}

/** For the app itself: shown when no sheet is up. */
export function AppToast() {
  const { toast, sheets } = useSyncExternalStore(subscribe, read, read);
  return <ToastLayer toast={sheets.length === 0 ? toast : null} above={84} />;
}

/** For a sheet: shown while it is the one on top. */
export function SheetToast({ visible, above = 24 }: { visible: boolean; above?: number }) {
  const [me] = useState(() => ({}));
  const { toast, sheets } = useSyncExternalStore(subscribe, read, read);
  useLayoutEffect(() => {
    if (!visible) return;
    set({ sheets: [...now.sheets, me] });
    return () => set({ sheets: now.sheets.filter((s) => s !== me) });
  }, [visible, me]);
  return <ToastLayer toast={sheets[sheets.length - 1] === me ? toast : null} above={above} />;
}

/** For a screen that opens as a sheet, or the camera: shown while it is the screen in front. */
export function ScreenToast({ above = 84 }: { above?: number }) {
  return <SheetToast visible={useIsFocused()} above={above} />;
}

function ToastLayer({ toast, above }: { toast: Showing['toast']; above: number }) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layer, { paddingBottom: keyboard > 0 ? keyboard + 16 : insets.bottom + above }]}>
      {toast ? (
        <Animated.View key={toast.id} entering={FadeInDown.duration(260)} style={styles.toast} accessibilityLiveRegion="polite" role="status">
          <View style={styles.mark} />
          <Text variant="subheadline" weight="500" color={colors.onBar} style={{ flexShrink: 1 }}>
            {toast.message}
          </Text>
          {toast.action ? (
            <Touchable
              feedback="opacity"
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={toast.action.label}
              onPress={() => {
                toast.action?.onPress();
                hideToast();
              }}
            >
              <Text variant="label" weight="600" color={colors.oceanside}>
                {toast.action.label}
              </Text>
            </Touchable>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { justifyContent: 'flex-end', alignItems: 'center', zIndex: 900 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    maxWidth: 360,
    minHeight: 48,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.bar,
    borderWidth: 1,
    borderColor: 'rgba(247, 245, 236, 0.14)',
    boxShadow: '0 8px 24px rgba(19, 32, 40, 0.24)',
  },
  mark: { width: 6, height: 6, backgroundColor: colors.oceanside },
});
