// Find Duplicates: the same work written twice on the job. Items in one location that name the same
// thing are paired at once, with no signal; Claude then says which pairs really are the same work.
// Merge keeps one (the one already on the lists, then the one assigned, then the older) and moves
// the other's photos and comments onto it; the other is removed. Not the Same puts a pair away on
// this phone, so it is not asked about again. Each pair says how sure it is: Certain (the same name,
// location and company, and nothing written that tells them apart), Likely or Possible. Merge All
// takes care of every certain pair with one tap, so a crowd walking a house at once leaves one list.
// Two items that each have their own photo are never certain: they may be two spots in one room, so
// their photos show side by side, Claude compares the photos, and a person says.

import { assigneeName, bothPictured, certainPairs, closePairs, itemNumberLabel, keeperOf, mergeAllPlan, pairKey, readDuplicates, readSameItem, sureness, SURENESS_LABELS, type Item, type Photo } from '@punch/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { askClaude, useClaudeReady } from '@/ai/claude';
import { colors, layout } from '@/constants/theme';
import { addApart, readApart } from '@/data/apart';
import { useData } from '@/data/api';
import { Banner, Button, EmptyState, haptic, ListRow, ListSection, Page, PhotoView, PhotoViewer, Text, Touchable, useFeedback } from '@/ui';

/** The most pairs Claude is asked about at once. */
const MOST_PAIRS = 60;
/** The most pairs of photos Claude compares on one visit: each is its own question. */
const MOST_PHOTO_PAIRS = 20;
const PAIR_PHOTO = 132;

/** Claude's answer for each pair, as it was worded when asked: whether it is the same work. */
const answers = new Map<string, boolean>();
/** Pairs asked about, the answer not back yet. */
const asking = new Set<string>();

/** A pair as Claude was asked about it: the items and their titles then, and whether by their photos. */
const keyFor = (p: { a: Item; b: Item }, byPhoto: boolean) => `${pairKey(p.a.id, p.b.id)}:${p.a.title}|${p.b.title}${byPhoto ? ':photos' : ''}`;

export default function DuplicatesScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const data = useData();
  const feedback = useFeedback();
  const ready = useClaudeReady();
  const job = data.useJobs().find((j) => j.id === jobId);
  const items = data.useItems(jobId);
  const locations = data.useLocations(jobId);
  const companies = data.useCompanies();
  const people = data.usePeople();
  const [apart, setApart] = useState(() => readApart(jobId));
  const [merging, setMerging] = useState(false);
  const [showClose, setShowClose] = useState(false);
  const [failed, setFailed] = useState(false);

  const photos = data.usePhotos(jobId);
  const firstPhoto = useMemo(() => {
    const out = new Map<string, Photo>();
    for (const p of [...photos].sort((a, b) => a.sortOrder - b.sortOrder)) if (!p.removed && !out.has(p.itemId)) out.set(p.itemId, p);
    return out;
  }, [photos]);
  const pictured = useMemo(() => new Set(firstPhoto.keys()), [firstPhoto]);
  const askedKey = useCallback((p: { a: Item; b: Item }) => keyFor(p, bothPictured(p.a, p.b, pictured)), [pictured]);
  const [looking, setLooking] = useState<Photo | null>(null);

  const pairs = useMemo(() => {
    const all = closePairs(items, apart);
    const later = new Set(all.filter((p) => bothPictured(p.a, p.b, pictured)).slice(MOST_PHOTO_PAIRS));
    return all.filter((p) => !later.has(p)).slice(0, MOST_PAIRS);
  }, [items, apart, pictured]);
  // Claude's answers so far, kept for the next visit too; only new pairs are asked about.
  const [known, setKnown] = useState<Record<string, boolean>>(() => Object.fromEntries(answers));
  const label = (id: string) => locations.find((l) => l.id === id)?.label ?? '';
  const unknown = useMemo(() => pairs.filter((p) => known[askedKey(p)] === undefined), [pairs, known, askedKey]);

  useEffect(() => {
    const batch = unknown.filter((p) => !asking.has(askedKey(p)));
    if (!ready || batch.length === 0) return;
    for (const p of batch) asking.add(askedKey(p));
    const at = (id: string) => locations.find((l) => l.id === id)?.label ?? '';
    const brief = (i: Item) => ({ n: i.number ?? 0, title: i.title, description: i.description, location: at(i.locationId) });
    const byPhoto = batch.filter((p) => bothPictured(p.a, p.b, pictured));
    const byWords = batch.filter((p) => !bothPictured(p.a, p.b, pictured));
    const settle = (found: Map<string, boolean>) => {
      for (const [k, v] of found) answers.set(k, v);
      setKnown((k) => ({ ...k, ...Object.fromEntries(found) }));
    };
    const asked = byWords.map((p, i) => ({
      n: i + 1,
      a: brief(p.a),
      b: brief(p.b),
    }));
    const words = async () => {
      if (asked.length === 0) return;
      const same = new Set(readDuplicates(await askClaude('duplicates', { pairs: asked }), asked.map((p) => p.n)));
      settle(new Map(byWords.map((p, i) => [askedKey(p), same.has(i + 1)])));
    };
    // One pair of photos after another: whether they show the same spot.
    const pictures = async () => {
      for (const p of byPhoto) {
        const raw = await askClaude('same-item', { item: brief(p.a), candidates: [brief(p.b)], photos: true }, [firstPhoto.get(p.a.id)!.uri, firstPhoto.get(p.b.id)!.uri], 512);
        settle(new Map([[askedKey(p), readSameItem(raw, [p.b.number ?? 0]) !== null]]));
      }
    };
    Promise.all([words(), pictures()])
      .catch(() => setFailed(true))
      .finally(() => {
        for (const p of batch) asking.delete(askedKey(p));
      });
  }, [unknown, ready, locations, pictured, firstPhoto, askedKey]);

  const checking = ready && unknown.length > 0 && !failed;
  const asked = ready && !failed;
  // The same name, place and company is certain, whatever Claude makes of it.
  const isCertain = (p: { a: Item; b: Item; score: number }) => sureness(p.a, p.b, p.score, pictured) === 'certain';
  const sure = asked ? pairs.filter((p) => isCertain(p) || known[askedKey(p)] === true) : [];
  const unsure = asked ? pairs.filter((p) => !isCertain(p) && known[askedKey(p)] === false) : [];
  const plan = useMemo(() => mergeAllPlan(certainPairs(items, apart, pictured), pictured), [items, apart, pictured]);
  // With no Claude to ask, every pair that looks alike is shown.
  const shown = asked ? sure : pairs;

  const names = useMemo(() => ({ companies: new Map(companies.map((c) => [c.id, c.name])), people: new Map(people.map((p) => [p.id, p.name])) }), [companies, people]);
  const detailOf = (i: Item) => [i.unfinished ? 'Draft' : null, assigneeName(i, names) ?? 'Not assigned', i.description || null].filter(Boolean).join(' · ');

  function notSame(a: Item, b: Item) {
    haptic.selection();
    addApart(jobId, pairKey(a.id, b.id));
    setApart(readApart(jobId));
  }

  async function merge(keep: Item, gone: Item) {
    if (merging) return;
    setMerging(true);
    try {
      const moved = await data.mergeItems(keep.id, gone.id);
      haptic.success();
      const along = [moved.photos > 0 ? `${moved.photos} ${moved.photos === 1 ? 'photo' : 'photos'}` : null, moved.comments > 0 ? `${moved.comments} ${moved.comments === 1 ? 'comment' : 'comments'}` : null].filter(Boolean);
      feedback.toast({ message: `Merged item ${itemNumberLabel(gone)} into item ${itemNumberLabel(keep)}.${along.length > 0 ? ` ${along.join(' and ')} came along.` : ''}` });
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error ? e.message : 'That did not merge. Try again.' });
    } finally {
      setMerging(false);
    }
  }

  function askMerge(a: Item, b: Item) {
    const [keep, gone] = keeperOf(a, b);
    feedback.actionSheet({
      title: 'Merge These Two',
      message: `Item ${itemNumberLabel(keep)}, ${keep.title}, stays. Item ${itemNumberLabel(gone)}'s photos and comments go on it, and item ${itemNumberLabel(gone)} comes off the list.`,
      actions: [
        { label: `Keep Item ${itemNumberLabel(keep)}`, onPress: () => void merge(keep, gone) },
        { label: `Keep Item ${itemNumberLabel(gone)} Instead`, onPress: () => void merge(gone, keep) },
      ],
    });
  }

  const openItem = (i: Item) => router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: i.id } });

  /** Every certain pair at once: each goes onto the one kept, one after another. */
  async function mergeAll() {
    if (merging) return;
    setMerging(true);
    let done = 0;
    try {
      for (const { keep, gone } of plan) {
        await data.mergeItems(keep.id, gone.id);
        done += 1;
      }
      haptic.success();
    } catch {
      haptic.warning();
    } finally {
      setMerging(false);
      feedback.toast({ message: done === plan.length ? `Merged ${done} ${done === 1 ? 'duplicate' : 'duplicates'}. Their photos and comments came along.` : `Merged ${done} of ${plan.length}. Check the signal and try again.` });
    }
  }
  const askMergeAll = () =>
    feedback.actionSheet({
      title: plan.length === 1 ? 'Merge 1 Certain Duplicate' : `Merge ${plan.length} Certain Duplicates`,
      message: 'One of each stays, with every photo and comment on it. The others come off the list.',
      actions: [{ label: plan.length === 1 ? 'Merge It' : `Merge All ${plan.length}`, onPress: () => void mergeAll() }],
    });

  const pairCard = (p: { a: Item; b: Item; score: number }, key: string) => {
    // By the items' numbers, smaller first, for finding a pair.
    // Claude looked at both photos and says they show the same spot: likely, still for a person to say.
    const both = bothPictured(p.a, p.b, pictured);
    const how = both && known[askedKey(p)] === true ? 'likely' : sureness(p.a, p.b, p.score, pictured);
    const tag = [p.a, p.b].map((i) => i.number ?? 0).sort((x, y) => x - y).join('-');
    return (
      <ListSection key={key} variant="plain" header={label(p.a.locationId) || 'No Location'} headerRight={<Text variant="label" color={colors.secondary} testID={`dup-sure-${tag}`}>{SURENESS_LABELS[how]}</Text>}>
        {[p.a, p.b].map((i) => (
          <ListRow key={i.id} title={`${itemNumberLabel(i)}  ${i.title}`} subtitle={detailOf(i)} accessory="chevron" onPress={() => openItem(i)} testID={`dup-item-${i.number ?? i.id}`} />
        ))}
        {both ? (
          <View style={styles.photos} testID={`dup-photos-${tag}`}>
            {[p.a, p.b].map((i) => (
              <Touchable key={i.id} onPress={() => setLooking(firstPhoto.get(i.id)!)} accessibilityRole="button" accessibilityLabel={`See the photo on item ${itemNumberLabel(i)}`}>
                <PhotoView photo={firstPhoto.get(i.id)!} width={PAIR_PHOTO} height={PAIR_PHOTO} />
                <Text variant="label" color={colors.secondary} style={styles.photoOf}>
                  {itemNumberLabel(i)}
                </Text>
              </Touchable>
            ))}
          </View>
        ) : null}
        <View style={styles.actions}>
          <Button label="Merge" icon="move" variant="tinted" onPress={() => askMerge(p.a, p.b)} disabled={merging} testID={`dup-merge-${tag}`} />
          <Button label="Not the Same" variant="plain" onPress={() => notSame(p.a, p.b)} testID={`dup-apart-${tag}`} />
        </View>
      </ListSection>
    );
  };

  return (
    <Page title="Find Duplicates" backLabel={job?.name} tab={{ active: 'jobs', jobId }}>
      <View style={styles.intro}>
        <Text variant="subheadline" color={colors.secondary} testID="dup-summary">
          {pairs.length === 0
            ? 'Nothing on this job looks like the same work written twice.'
            : checking && sure.length === 0
              ? `Claude is checking ${unknown.length === 1 ? 'one pair that looks alike' : `${unknown.length} pairs that look alike`}.`
              : asked
                ? sure.length === 0
                  ? 'Claude says none of the items that look alike are the same work.'
                  : `Claude says ${sure.length === 1 ? 'one pair is' : `${sure.length} pairs are`} the same work written twice. Merge keeps one and moves the other's photos and comments onto it.`
                : `${pairs.length === 1 ? 'One pair looks' : `${pairs.length} pairs look`} like the same work written twice. Merge keeps one and moves the other's photos and comments onto it.${pairs.some((p) => bothPictured(p.a, p.b, pictured)) ? ' When the photos show two different spots, tap Not the Same.' : ''}`}
        </Text>
        {failed ? <Banner icon="info.circle">Claude could not check them, so every pair that looks alike is shown.</Banner> : null}
      </View>
      {plan.length > 0 ? (
        <View style={styles.all}>
          <Button label={merging ? 'Merging' : plan.length === 1 ? 'Merge 1 Certain Duplicate' : `Merge ${plan.length} Certain Duplicates`} icon="move" onPress={askMergeAll} disabled={merging} testID="dup-merge-all" />
        </View>
      ) : null}
      {checking ? (
        <View style={styles.checking}>
          <ActivityIndicator color={colors.secondary} />
        </View>
      ) : null}
      {pairs.length === 0 ? <EmptyState icon="copy" title="No Duplicates" message="Items in the same location that name the same thing show here." /> : null}
      {shown.map((p) => pairCard(p, pairKey(p.a.id, p.b.id)))}
      {asked && unsure.length > 0 ? (
        showClose ? (
          <>
            <View style={styles.intro}>
              <Text variant="subheadline" color={colors.secondary}>
                These look alike, but Claude says they are different work.
              </Text>
            </View>
            {unsure.map((p) => pairCard(p, pairKey(p.a.id, p.b.id)))}
          </>
        ) : (
          <ListSection variant="plain">
            <ListRow
              title={unsure.length === 1 ? 'Show the Other Pair That Looks Alike' : `Show ${unsure.length} Other Pairs That Look Alike`}
              tone="tint"
              onPress={() => setShowClose(true)}
              testID="dup-show-close"
            />
          </ListSection>
        )
      ) : null}
      <PhotoViewer photo={looking} onClose={() => setLooking(null)} />
    </Page>
  );
}

const styles = StyleSheet.create({
  intro: { marginHorizontal: layout.inset, marginTop: 4, marginBottom: 14, gap: 12 },
  all: { marginHorizontal: layout.margin, marginBottom: 18 },
  checking: { paddingVertical: 32, alignItems: 'center' },
  photos: { flexDirection: 'row', gap: 12, paddingHorizontal: 12, paddingTop: 12, backgroundColor: colors.cell },
  photoOf: { marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: colors.cell },
});
