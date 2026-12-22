// Part Done: some of an item is finished and the rest is not. A title that names several things
// ("Install switch and wall plate") shows them to tick off; any title can be typed. What is done
// becomes a complete item of its own, with the photos, and this one stays open for what is left, so
// anything waiting on it keeps waiting.

import { complete, joinParts, partsOf, RuleError, tidyTitle, TITLE_MAX, type Item, type Photo } from '@punch/core';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { colors, layout } from '@/constants/theme';
import { useData } from '@/data/api';
import { Checkbox, haptic, ListRow, ListSection, ListTextField, Sheet, SheetScroll, Text, useFeedback } from '@/ui';
import { fieldsOf } from './ItemForm';

export function PartDoneSheet({ jobId, item, photos, visible, onClose }: { jobId: string; item: Item; photos: Photo[]; visible: boolean; onClose: () => void }) {
  return visible ? <PartDoneForm jobId={jobId} item={item} photos={photos} onClose={onClose} /> : null;
}

function PartDoneForm({ jobId, item, photos, onClose }: { jobId: string; item: Item; photos: Photo[]; onClose: () => void }) {
  const data = useData();
  const feedback = useFeedback();
  const me = data.useMe();
  const [parts] = useState(() => partsOf(item.title));
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [done, setDone] = useState('');
  const [left, setLeft] = useState(parts.length > 0 ? item.title : '');
  const [saving, setSaving] = useState(false);
  const ready = tidyTitle(done) !== '' && tidyTitle(left) !== '';

  function tick(i: number) {
    haptic.selection();
    const next = new Set(ticked);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setTicked(next);
    setDone(joinParts(parts.filter((_, k) => next.has(k))));
    setLeft(joinParts(parts.filter((_, k) => !next.has(k))));
  }

  async function save() {
    if (!ready || saving) {
      haptic.warning();
      return;
    }
    setSaving(true);
    const was = item.title;
    try {
      if (!me) throw new RuleError('Sign in to mark items complete');
      const finished = complete({ ...fieldsOf(item), title: tidyTitle(done).slice(0, TITLE_MAX), ready: true, waitingOn: [], waitingOnItems: [], readyBy: null, visitId: null, priority: false, damage: null }, me);
      const id = await data.createItem({ ...finished, jobId, locationId: item.locationId, source: 'copy' });
      const pictures = photos.filter((p) => !p.removed && p.uri !== '');
      if (pictures.length > 0) {
        await data
          .addPhotos(pictures.map((p) => ({ jobId, itemId: id, uri: p.uri, width: p.width, height: p.height, marks: p.marks, description: p.description, done: p.done, material: p.material })))
          .catch(() => undefined);
      }
      // The company's word that it is all done does not hold: part of it is still to do.
      await data.updateItem(item.id, { title: tidyTitle(left).slice(0, TITLE_MAX), markedDoneAt: null });
      haptic.success();
      feedback.toast({
        message: `${tidyTitle(done)} is complete. ${tidyTitle(left)} is still open.`,
        action: {
          label: 'Undo',
          onPress: () => {
            void data.updateItem(item.id, { title: was, markedDoneAt: item.markedDoneAt ?? null });
            void data.updateItem(id, { status: 'removed' });
          },
        },
      });
      onClose();
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'That did not save. Try again.' });
      setSaving(false);
    }
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Part Done"
      left={{ label: 'Cancel', onPress: onClose, testID: 'part-done-cancel' }}
      right={{ label: 'Save', variant: 'prominent', onPress: () => void save(), disabled: saving || !ready, testID: 'part-done-save' }}
      testID="part-done-sheet"
    >
      <SheetScroll contentContainerStyle={styles.content}>
        <Text color={colors.secondary} style={styles.lead}>
          {parts.length > 0 ? 'Check off what is done. The rest stays on the list.' : 'Say what is done and what is left. The rest stays on the list.'}
        </Text>
        {parts.length > 0 ? (
          <ListSection>
            {parts.map((p, i) => (
              <ListRow key={p} title={p} onPress={() => tick(i)} right={<Checkbox checked={ticked.has(i)} onPress={() => tick(i)} label={p} testID={`part-check-${i}`} />} testID={`part-${i}`} />
            ))}
          </ListSection>
        ) : null}
        <ListSection header="Done">
          <ListTextField placeholder="What is finished" value={done} onChangeText={setDone} autoCapitalize="sentences" maxLength={TITLE_MAX} accessibilityLabel="What is done" testID="part-done-title" />
        </ListSection>
        <ListSection header="Still to Do">
          <ListTextField placeholder="What is left" value={left} onChangeText={setLeft} autoCapitalize="sentences" maxLength={TITLE_MAX} accessibilityLabel="What is left" testID="part-left-title" />
        </ListSection>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 48 },
  lead: { marginHorizontal: layout.margin + 4, marginBottom: 14 },
});
