// Picking pages out of a plan PDF: every page as a small picture, tap the floor plans, then Add. Each
// small picture is drawn as it comes into view, one after another, and the ones picked are drawn
// again at full size. Nothing leaves the phone.

import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { closePages, countPages, drawPage } from '@/ai/planPages';
import { PlanReadError, type PlanFile, type SheetPicture } from '@/ai/planFiles';
import { colors, layout } from '@/constants/theme';
import { EmptyState, haptic, Icon, Sheet, Text, Touchable } from '@/ui';

const SMALL_SIDE = 420;
/** As big as a plan is kept: sharp when pinched in, and still quick to send. */
const FULL_SIDE = 4000;
const GAP = 10;

export interface PlanPage extends SheetPicture {
  page: number;
}

export function PlanPagesSheet({
  file,
  most,
  note = 'Tap the floor plans.',
  onDone,
  onClose,
}: {
  file: PlanFile | null;
  /** The most pages that can be picked. */
  most: number;
  note?: string;
  onDone: (pages: PlanPage[]) => void;
  onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const [count, setCount] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [small, setSmall] = useState<Record<number, SheetPicture | 'failed'>>({});
  const [picked, setPicked] = useState<number[]>([]);
  const [drawing, setDrawing] = useState(false);
  // The pages in view wait their turn here: they are drawn one at a time.
  const line = useRef<number[]>([]);
  const busy = useRef(false);
  const now = useRef<PlanFile | null>(null);

  const [was, setWas] = useState<PlanFile | null>(null);
  if (file !== was) {
    setWas(file);
    if (file) {
      setCount(null);
      setProblem(null);
      setSmall({});
      setPicked([]);
      setDrawing(false);
    }
  }

  useEffect(() => {
    now.current = file;
    line.current = [];
    if (!file) return;
    countPages(file)
      .then((n) => now.current === file && setCount(n))
      .catch((e: unknown) => now.current === file && setProblem(e instanceof PlanReadError ? e.message : 'That PDF could not be opened.'));
    return () => {
      now.current = null;
      closePages();
    };
  }, [file]);

  async function work(from: PlanFile) {
    if (busy.current) return;
    busy.current = true;
    try {
      while (now.current === from && line.current.length > 0) {
        const page = line.current.shift()!;
        const got = await drawPage(from, page, SMALL_SIDE).catch(() => 'failed' as const);
        if (now.current === from) setSmall((s) => ({ ...s, [page]: got }));
      }
    } finally {
      busy.current = false;
    }
  }

  function want(page: number) {
    if (!file || small[page] || line.current.includes(page)) return;
    line.current.push(page);
    void work(file);
  }

  function toggle(page: number) {
    haptic.selection();
    setPicked((p) => (p.includes(page) ? p.filter((x) => x !== page) : p.length < most ? [...p, page] : most === 1 ? [page] : p));
  }

  async function add() {
    if (!file || picked.length === 0 || drawing) return;
    setDrawing(true);
    line.current = [];
    try {
      const pages: PlanPage[] = [];
      for (const page of [...picked].sort((a, b) => a - b)) pages.push({ page, ...(await drawPage(file, page, FULL_SIDE)) });
      onDone(pages);
    } catch {
      haptic.warning();
      setProblem('Those pages could not be drawn. Try a picture of the plan.');
    } finally {
      setDrawing(false);
    }
  }

  const tile = (Math.min(width, 700) - layout.margin * 2 - GAP) / 2;
  const full = picked.length >= most && most > 1;

  return (
    <Sheet
      visible={!!file}
      onClose={onClose}
      title="Pick the Pages"
      left={{ label: 'Cancel', onPress: onClose, testID: 'pages-cancel' }}
      right={{ label: drawing ? 'Adding' : picked.length > 0 ? `Add ${picked.length}` : 'Add', variant: 'prominent', disabled: picked.length === 0 || drawing, onPress: () => void add(), testID: 'pages-add' }}
      testID="plan-pages"
    >
      {problem ? (
        <EmptyState icon="exclamationmark.circle.fill" title="Not Opened" message={problem} />
      ) : count === null ? (
        <View style={styles.wait}>
          <ActivityIndicator color={colors.tint} />
          <Text color={colors.secondary}>Opening the plans</Text>
        </View>
      ) : (
        <FlatList
          data={Array.from({ length: count }, (_, i) => i + 1)}
          keyExtractor={String}
          numColumns={2}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={styles.grid}
          initialNumToRender={6}
          windowSize={3}
          extraData={[small, picked]}
          ListHeaderComponent={
            <Text variant="subheadline" color={colors.secondary} style={styles.note} testID="pages-note">
              {`${count === 1 ? '1 page' : `${count} pages`}. ${full ? `That is the most at once: ${most}.` : note}`}
            </Text>
          }
          renderItem={({ item: page }) => (
            <PageTile page={page} side={tile} picture={small[page]} on={picked.includes(page)} disabled={drawing} onSeen={() => want(page)} onPress={() => toggle(page)} />
          )}
        />
      )}
    </Sheet>
  );
}

function PageTile({ page, side, picture, on, disabled, onSeen, onPress }: { page: number; side: number; picture?: SheetPicture | 'failed'; on: boolean; disabled: boolean; onSeen: () => void; onPress: () => void }) {
  // Asked for once, as the tile comes into view.
  useEffect(() => {
    onSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Touchable feedback="opacity" disabled={disabled} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Page ${page}`} testID={`page-${page}`} style={{ width: side }}>
      <View style={[styles.tile, { height: side * 0.72 }, on ? styles.tileOn : null]}>
        {picture === 'failed' ? (
          <Icon name="doc" size={26} color={colors.quiet} />
        ) : picture ? (
          <Image source={{ uri: picture.uri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityIgnoresInvertColors />
        ) : (
          <ActivityIndicator color={colors.quiet} />
        )}
        {on ? (
          <View style={styles.check}>
            <Icon name="checkmark" size={14} color={colors.onDark} weight="bold" />
          </View>
        ) : null}
      </View>
      <Text variant="label" color={on ? colors.label : colors.secondary} style={styles.number}>
        Page {page}
      </Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  wait: { alignItems: 'center', gap: 12, paddingTop: 64 },
  grid: { paddingHorizontal: layout.margin, paddingBottom: 48, rowGap: 14 },
  note: { paddingTop: 4 },
  tile: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tileOn: { borderWidth: 2, borderColor: colors.bar },
  check: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, backgroundColor: colors.bar, alignItems: 'center', justifyContent: 'center' },
  number: { marginTop: 6 },
});
