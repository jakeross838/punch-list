// The job's plans: each level's floor plan with its open items pinned where they are, each pin a
// square in its status color. Read the Plans keeps the floor plans it read here; Add a Plan takes a
// file (a plan PDF, whose pages are picked by their pictures, or a picture) or one of the phone's
// photos, and asks which level each one is. More changes a plan's level or takes it off. Tap a pin for the item, and tap it again
// to open it. Pinch to look closer. The level's items that are not pinned yet are listed under the
// plan: tap one, then tap the plan where it is. An item can also be pinned from its own screen.

import { type Item, type PlanSheet } from '@punch/core';
import { canDrawPages, pickPlanFile } from '@/ai/planPages';
import { PlanReadError, type PlanFile, type SheetPicture } from '@/ai/planFiles';
import { PlanPagesSheet } from '@/components/PlanPagesSheet';
import { Image } from 'expo-image';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { itemStatus } from '@/components/ItemRow';
import { colors, layout } from '@/constants/theme';
import { useData, useLooksOnly } from '@/data/api';
import { useHolds } from '@/data/view';
import {
  afterSheets,
  Button,
  ChipRow,
  EmptyState,
  haptic,
  Icon,
  LedgerRow,
  OptionPicker,
  Page,
  Panel,
  Pill,
  SectionLabel,
  Segmented,
  Stamp,
  Text,
  Touchable,
  useFeedback,
  type BarItem,
  type PillTone,
} from '@/ui';

const PIN = 13;

const TONE_COLOR: Record<PillTone, string> = {
  ok: colors.ok,
  wait: colors.quiet,
  late: colors.destructive,
  check: colors.tint,
  quote: colors.label,
  draft: colors.quiet,
  guess: colors.tint,
  done: colors.quiet,
};

export default function PlansScreen() {
  const { jobId, floor: floorParam, pin } = useLocalSearchParams<{ jobId: string; floor?: string; pin?: string }>();
  const data = useData();
  const feedback = useFeedback();
  const { width } = useWindowDimensions();
  const job = data.useJobs().find((j) => j.id === jobId);
  const plans = data.usePlans(jobId);
  const items = data.useItems(jobId);
  const locations = data.useLocations(jobId);
  const companies = data.useCompanies();
  const holds = useHolds(jobId);
  // View Only looks at the plans and the pins: no adding plans and no pinning.
  const looks = useLooksOnly();
  const floors = useMemo(() => [...new Set(locations.filter((l) => l.active && l.kind === 'room').map((l) => l.floor ?? '').filter(Boolean))], [locations]);
  const pinning = pin ? items.find((i) => i.id === pin) : undefined;
  const pinningFloor = pinning ? locations.find((l) => l.id === pinning.locationId)?.floor : undefined;
  const firstPlan = plans.find((p) => p.floor === (pinningFloor ?? floorParam)) ?? plans[0];
  const [planId, setPlanId] = useState<string | null>(null);
  const plan: PlanSheet | undefined = plans.find((p) => p.id === planId) ?? firstPlan;
  const [picked, setPicked] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(pin ?? null);
  // The plans picked, each waiting to be told its level; page: which page of the PDF it was.
  const [adding, setAdding] = useState<(SheetPicture & { page?: number })[]>([]);
  const [asking, setAsking] = useState(false);
  const [pdf, setPdf] = useState<PlanFile | null>(null);
  const [moving, setMoving] = useState(false);

  const floorOf = useMemo(() => new Map(locations.map((l) => [l.id, l.floor ?? ''])), [locations]);
  const nameOf = useMemo(() => new Map(locations.map((l) => [l.id, l.label])), [locations]);
  const companyOf = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const open = items.filter((i) => i.status === 'open' && !i.unfinished);
  const onLevel = plan ? open.filter((i) => floorOf.get(i.locationId) === plan.floor || i.planId === plan.id) : [];
  const pinned = plan ? onLevel.filter((i) => i.planId === plan.id && i.pinX != null && i.pinY != null) : [];
  const notPinned = plan ? onLevel.filter((i) => i.planId !== plan.id) : [];
  const toneOf = (i: Item) => itemStatus(i, { holds }).tone;
  const counts = new Map<PillTone, number>();
  for (const i of pinned) counts.set(toneOf(i), (counts.get(toneOf(i)) ?? 0) + 1);

  const boxW = Math.min(width, 900) - layout.margin * 2 - 2;
  const boxH = plan ? Math.round((boxW * plan.height) / Math.max(1, plan.width)) : 0;
  const placingItem = placing ? items.find((i) => i.id === placing) : undefined;
  const pickedItem = picked ? items.find((i) => i.id === picked) : undefined;
  const where = (i: Item) => [nameOf.get(i.locationId), companyOf.get(i.companyId ?? '')].filter(Boolean).join(' · ');

  const tapPlan = (e: GestureResponderEvent) => {
    if (!plan) return;
    if (!placingItem) {
      setPicked(null);
      return;
    }
    const x = Math.max(0, Math.min(1, e.nativeEvent.locationX / boxW));
    const y = Math.max(0, Math.min(1, e.nativeEvent.locationY / boxH));
    const was = { planId: placingItem.planId ?? null, pinX: placingItem.pinX ?? null, pinY: placingItem.pinY ?? null };
    haptic.success();
    void data.updateItem(placingItem.id, { planId: plan.id, pinX: x, pinY: y });
    feedback.toast({
      message: `Pinned ${placingItem.title || 'the item'} on ${plan.name}`,
      action: { label: 'Undo', onPress: () => void data.updateItem(placingItem.id, was) },
    });
    setPlacing(null);
    setPicked(placingItem.id);
    if (pin) router.back();
  };

  const ask = (plans: (SheetPicture & { page?: number })[]) => {
    setAdding(plans);
    // Whatever picked them slides away first.
    afterSheets(() => setAsking(true));
  };
  const fromFiles = async () => {
    try {
      const got = await pickPlanFile();
      if (got?.kind === 'pdf') setPdf(got.file);
      else if (got) ask([got.picture]);
    } catch (e) {
      feedback.toast({ message: e instanceof PlanReadError ? e.message : 'That file could not be opened.' });
    }
  };
  const fromPhotos = async () => {
    const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = result.canceled ? null : result.assets?.[0];
    if (asset) ask([{ uri: asset.uri, width: asset.width || 1600, height: asset.height || 1100 }]);
  };
  const addPlan = () =>
    feedback.actionSheet({
      title: 'Add a Plan',
      actions: [
        // The menu slides away before Files or Photos opens.
        { label: canDrawPages ? 'Choose a File (PDF or Picture)' : 'Choose a File', onPress: () => setTimeout(() => void fromFiles(), 450) },
        { label: 'Choose From Photos', onPress: () => setTimeout(() => void fromPhotos(), 450) },
      ],
    });
  /** A plan's tab: its level, with a number when the level has more than one. */
  const tabName = (p: PlanSheet) => {
    const same = plans.filter((x) => x.floor === p.floor);
    const at = same.findIndex((x) => x.id === p.id);
    return at > 0 ? `${p.floor || p.name} (${at + 1})` : p.floor || p.name;
  };
  /** What a plan is called: its level, numbered when the level has another. */
  const nameFor = (floor: string, except?: string) => {
    const taken = plans.filter((p) => p.floor === floor && p.id !== except).length;
    return taken > 0 ? `${floor} Floor Plan ${taken + 1}` : `${floor} Floor Plan`;
  };
  const saveNew = async (floor: string) => {
    const [first, ...rest] = adding;
    if (!first) return;
    try {
      const id = await data.addPlan({ jobId, floor, name: nameFor(floor), uri: first.uri, width: first.width, height: first.height });
      setPlanId(id);
      haptic.success();
    } catch (e) {
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'The plan was not added. Try again.' });
    }
    setAdding(rest);
    // The next page picked asks for its level.
    if (rest.length > 0) afterSheets(() => setAsking(true));
  };
  const changeLevel = (floor: string) => {
    if (!plan || floor === plan.floor) return;
    const was = { floor: plan.floor, name: plan.name };
    void data.updatePlan(plan.id, { floor, name: nameFor(floor, plan.id) });
    feedback.toast({ message: `Moved the plan to ${floor}`, action: { label: 'Undo', onPress: () => void data.updatePlan(plan.id, was) } });
  };
  const takeOff = () => {
    if (!plan) return;
    feedback.actionSheet({
      title: `Take off ${plan.name}?`,
      message: 'Its pins stay with their items, so the plan can come back.',
      actions: [
        {
          label: 'Take Off the Plan',
          destructive: true,
          onPress: () => {
            void data.updatePlan(plan.id, { removed: true });
            setPlanId(null);
            feedback.toast({ message: `${plan.name} taken off`, action: { label: 'Undo', onPress: () => void data.updatePlan(plan.id, { removed: false }) } });
          },
        },
      ],
    });
  };

  const levels = [...new Set([...(floors.length > 0 ? floors : ['Level 1']), ...plans.map((p) => p.floor).filter(Boolean)])].map((f) => ({ value: f, label: f }));
  // A plan of something the locations do not name yet, like the roof or the site.
  const newLevel = { noun: 'Level', onAdd: async (name: string) => name };

  const right: BarItem[] = looks
    ? []
    : [
        { kind: 'button', label: 'Add a Plan', icon: 'plus', iconOnly: true, onPress: addPlan, testID: 'add-plan' },
        ...(plan
          ? [{ kind: 'menu' as const, label: 'More', icon: 'ellipsis' as const, testID: 'plan-more', groups: [{ actions: [{ label: 'Change Its Level', icon: 'pencil.tip' as const, onPress: () => setMoving(true), testID: 'plan-level' }, { label: 'Take Off This Plan', icon: 'trash' as const, destructive: true, onPress: takeOff, testID: 'plan-remove' }] }] }]
          : []),
      ];

  return (
    <Page title={plan ? plan.floor || plan.name : 'Plans'} eyebrow={plan ? 'Plans' : undefined} backLabel={job?.name} right={right} tab={{ active: 'jobs', jobId }} testID="plans-screen">
      {plans.length === 0 ? (
        looks ? (
          <EmptyState icon="map" title="No Plans Yet" message="Each level's floor plan shows here once it is added." />
        ) : (
          <EmptyState icon="map" title="No Plans Yet" message="Add the plan PDF and pick its floor plan pages, or add a picture of one.">
            <View style={styles.emptyAction}>
              <Button label="Add a Plan" icon="plus" onPress={addPlan} testID="empty-add-plan" />
            </View>
          </EmptyState>
        )
      ) : plan ? (
        <>
          {plans.length > 1 ? (
            plans.length > 3 ? (
              <View testID="plan-sheets">
                <ChipRow wrap chips={plans.map((p) => ({ key: p.id, label: tabName(p), on: p.id === plan.id, onPress: () => setPlanId(p.id), testID: `plan-tab-${p.id}` }))} style={styles.sheets} />
              </View>
            ) : (
              <Segmented options={plans.map((p) => [p.id, tabName(p)] as const)} value={plan.id} onChange={(id) => setPlanId(id)} style={styles.sheets} testID="plan-sheets" />
            )
          ) : null}
          {placingItem ? (
            <View style={styles.placing} testID="placing">
              <Stamp color={colors.onDark} size={7} />
              <Text variant="subheadline" color={colors.onDark} style={{ flex: 1 }}>
                Tap the plan where {placingItem.title || 'the item'} is.
              </Text>
              <Touchable feedback="opacity" onPress={() => (pin ? router.back() : setPlacing(null))} accessibilityRole="button" hitSlop={10} testID="placing-cancel">
                <Text variant="button" color={colors.onDark}>
                  Cancel
                </Text>
              </Touchable>
            </View>
          ) : null}
          <View style={styles.planBox}>
            <ScrollView
              style={{ width: boxW, height: boxH }}
              contentContainerStyle={{ width: boxW, height: boxH }}
              maximumZoomScale={Platform.OS === 'ios' ? 5 : undefined}
              minimumZoomScale={1}
              bouncesZoom
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              centerContent
            >
              <Touchable feedback="none" onPress={tapPlan} accessibilityRole="image" accessibilityLabel={`${plan.name}, ${pinned.length} pinned`} testID="plan-image" style={{ width: boxW, height: boxH }}>
                <Image source={{ uri: plan.uri }} style={{ width: boxW, height: boxH }} contentFit="fill" accessibilityIgnoresInvertColors />
              </Touchable>
              {pinned.map((i) => {
                const on = i.id === picked;
                const size = on ? PIN + 6 : PIN;
                return (
                  <Touchable
                    key={i.id}
                    feedback="opacity"
                    hitSlop={10}
                    onPress={() => (on ? router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: i.id } }) : setPicked(i.id))}
                    accessibilityRole="button"
                    accessibilityLabel={`${i.title}, ${itemStatus(i, { holds }).text}`}
                    testID={`pin-${i.id}`}
                    style={[
                      styles.pin,
                      { width: size, height: size, left: (i.pinX ?? 0) * boxW - size / 2, top: (i.pinY ?? 0) * boxH - size / 2, backgroundColor: TONE_COLOR[toneOf(i)] },
                      // To Check is a hollow square, so it never reads as waiting.
                      toneOf(i) === 'check' ? styles.pinCheck : null,
                      on ? styles.pinOn : null,
                    ]}
                  />
                );
              })}
            </ScrollView>
          </View>
          <View style={styles.legend}>
            {(['ok', 'wait', 'late', 'check'] as const).map((t) =>
              counts.get(t) ? (
                <View key={t} style={styles.legendItem}>
                  {t === 'check' ? <View style={styles.legendCheck} /> : <Stamp color={TONE_COLOR[t]} size={9} />}
                  <Text variant="stamp" color={colors.secondary}>
                    {counts.get(t)} {t === 'ok' ? 'Ready' : t === 'wait' ? 'Waiting' : t === 'late' ? 'Past Due' : 'To Check'}
                  </Text>
                </View>
              ) : null,
            )}
          </View>
          {pickedItem ? (
            <Panel style={styles.picked}>
              <LedgerRow last onPress={() => router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: pickedItem.id } })} testID="pin-open">
                <Text weight="500" numberOfLines={2}>
                  {pickedItem.title || 'No title yet'}
                </Text>
                <View style={styles.pickedLine}>
                  <Pill text={itemStatus(pickedItem, { holds }).text} tone={toneOf(pickedItem)} />
                  <Text variant="stamp" color={colors.secondary} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {where(pickedItem)}
                  </Text>
                </View>
              </LedgerRow>
            </Panel>
          ) : null}
          {notPinned.length > 0 && !placingItem && !looks ? (
            <>
              <SectionLabel label="Not Pinned Yet" right={`${notPinned.length}`} />
              <Text variant="footnote" color={colors.secondary} style={styles.hint}>
                Tap one, then tap the plan where it is.
              </Text>
              <Panel>
                {notPinned.slice(0, 40).map((i, n) => (
                  <LedgerRow
                    key={i.id}
                    last={n === Math.min(notPinned.length, 40) - 1}
                    chevron={false}
                    onPress={() => {
                      haptic.selection();
                      setPlacing(i.id);
                    }}
                    trail={<Icon name="pin" size={16} color={colors.tint} />}
                    testID={`place-${i.id}`}
                  >
                    <Text numberOfLines={1}>{i.title || 'No title yet'}</Text>
                    <Text variant="stamp" color={colors.secondary} numberOfLines={1}>
                      {where(i)}
                    </Text>
                  </LedgerRow>
                ))}
              </Panel>
            </>
          ) : null}
        </>
      ) : null}
      <PlanPagesSheet
        file={pdf}
        most={8}
        note="Tap the floor plans to add. Next, say which level each one is."
        onClose={() => setPdf(null)}
        onDone={(pages) => {
          setPdf(null);
          ask(pages);
        }}
      />
      <OptionPicker
        visible={asking}
        title={adding[0]?.page ? `Which Level Is Page ${adding[0].page}?` : 'Which Level Is It?'}
        options={levels}
        value={null}
        onSelect={(f) => void saveNew(f)}
        onClose={() => setAsking(false)}
        typeFirst={false}
        add={newLevel}
      />
      <OptionPicker visible={moving} title="Which Level Is It?" options={levels} value={plan?.floor ?? null} onSelect={changeLevel} onClose={() => setMoving(false)} typeFirst={false} add={newLevel} />
    </Page>
  );
}

const styles = StyleSheet.create({
  emptyAction: { marginTop: 14, alignSelf: 'stretch' },
  sheets: { marginHorizontal: layout.margin, marginBottom: 10 },
  placing: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: layout.margin, marginBottom: 10, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.bar },
  planBox: { marginHorizontal: layout.margin, borderWidth: layout.hairline, borderColor: colors.border, backgroundColor: colors.cell, overflow: 'hidden' },
  pin: { position: 'absolute', borderWidth: 1.5, borderColor: colors.white },
  pinOn: { borderColor: colors.bar, borderWidth: 2 },
  pinCheck: { backgroundColor: colors.white, borderColor: colors.tint, borderWidth: 3 },
  legendCheck: { width: 9, height: 9, borderWidth: 2, borderColor: colors.tint, backgroundColor: colors.white },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 8, marginHorizontal: layout.inset, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  picked: { marginTop: 10 },
  pickedLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hint: { marginHorizontal: layout.inset, marginTop: 8 },
});
