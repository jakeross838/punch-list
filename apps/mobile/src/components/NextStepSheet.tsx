// Add the Next Step: the work that comes after this item, like paint after a drywall repair. It makes
// a second item in the same location, with the same photo, that waits on this one and becomes ready
// by itself the moment this one is complete. The usual next trades are offered with a tap, each with
// its title and its company; every part can be changed before it is added.

import { assigneeFields, assigneeKey, companyForTrade, knownTitles, nextSteps, tidyItem, tidyTitle, TITLE_MAX, usedName, type Item, type Photo } from '@punch/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, layout } from '@/constants/theme';
import { useData } from '@/data/api';
import { Chip, haptic, ListRow, ListSection, ListTextField, OptionPicker, Sheet, SheetScroll, Text, useFeedback } from '@/ui';
import { blankDraft, useFormOptions } from './ItemForm';

export function NextStepSheet({ jobId, item, photos, visible, onClose }: { jobId: string; item: Item; photos: Photo[]; visible: boolean; onClose: () => void }) {
  // A fresh form each time it opens.
  return visible ? <NextStepForm jobId={jobId} item={item} photos={photos} onClose={onClose} /> : null;
}

function NextStepForm({ jobId, item, photos, onClose }: { jobId: string; item: Item; photos: Photo[]; onClose: () => void }) {
  const data = useData();
  const feedback = useFeedback();
  const allItems = data.useAllItems();
  const library = data.useTitles();
  const trades = data.useTrades();
  const companies = data.useCompanies();
  const options = useFormOptions(jobId, item.locationId);
  const steps = useMemo(() => nextSteps(item, allItems, trades), [item, allItems, trades]);
  /** The company for a trade: the one doing it on the job, or the only one that usually does. */
  const companyOf = (tradeId: string) => {
    const onJob = companyForTrade(tradeId, options.jobCompanies);
    if (onJob) return onJob;
    const usual = companies.filter((c) => c.active && c.defaultTradeId === tradeId);
    return usual.length === 1 ? usual[0]!.id : null;
  };
  const [picked, setPicked] = useState<string | null>(steps[0]?.tradeId ?? null);
  const [title, setTitle] = useState(steps[0]?.title ?? '');
  const [who, setWho] = useState<string | null>(() => (steps[0] ? companyOf(steps[0].tradeId) : null));
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  function pick(tradeId: string) {
    const step = steps.find((s) => s.tradeId === tradeId);
    if (!step) return;
    haptic.selection();
    setPicked(tradeId);
    setTitle(step.title);
    setWho(companyOf(tradeId));
  }

  async function add() {
    const typed = tidyTitle(title);
    if (typed === '' || saving) {
      haptic.warning();
      return;
    }
    setSaving(true);
    try {
      const to = assigneeFields(who);
      const { locationId, ...fields } = tidyItem({
        ...blankDraft(item.locationId),
        ...to,
        // Called what the company already calls it.
        title: usedName(typed, knownTitles(library, allItems, () => null)) ?? typed,
        tradeId: to.companyId ? options.tradeFor(to.companyId, picked) : picked,
        ready: false,
        waitingOnItems: [item.id],
        // With no one picked yet it waits in Drafts to be assigned.
        unfinished: who === null,
      });
      const id = await data.createItem({ ...fields, jobId, locationId, source: 'copy' });
      const usual = to.companyId ? companies.find((c) => c.id === to.companyId)?.defaultTradeId : null;
      if (to.companyId && usual && !options.jobCompanies.some((jc) => jc.companyId === to.companyId)) void data.addCompanyToJob(jobId, to.companyId, usual).catch(() => undefined);
      const pictures = photos.filter((p) => !p.removed && !p.done && p.uri !== '');
      if (pictures.length > 0) {
        await data
          .addPhotos(pictures.map((p) => ({ jobId, itemId: id, uri: p.uri, width: p.width, height: p.height, marks: p.marks, description: p.description })))
          .catch(() => undefined);
      }
      haptic.success();
      feedback.toast({
        message: who ? `Added for ${options.assigneeName(to) ?? 'them'}. It becomes ready when this one is complete.` : 'Added to Drafts. Assign it to put it on the lists.',
        action: { label: 'Undo', onPress: () => void data.updateItem(id, { status: 'removed' }) },
      });
      onClose();
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'It was not added. Try again.' });
      setSaving(false);
    }
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Next Step"
      left={{ label: 'Cancel', onPress: onClose, testID: 'next-step-cancel' }}
      right={{ label: 'Add', variant: 'prominent', onPress: () => void add(), disabled: saving || title.trim() === '', testID: 'next-step-add' }}
      testID="next-step-sheet"
    >
      <SheetScroll contentContainerStyle={styles.content}>
        <Text color={colors.secondary} style={styles.lead}>
          {`What happens after "${item.title}"? It becomes ready by itself when that is complete.`}
        </Text>
        {steps.length > 0 ? (
          <View style={styles.chips}>
            {steps.map((s) => (
              <Chip key={s.tradeId} label={trades.find((t) => t.id === s.tradeId)?.name ?? 'Next'} on={picked === s.tradeId} onPress={() => pick(s.tradeId)} testID={`next-step-${s.tradeId}`} />
            ))}
          </View>
        ) : null}
        <ListSection>
          <ListTextField
            placeholder="What needs doing"
            value={title}
            onChangeText={setTitle}
            autoCapitalize="sentences"
            maxLength={TITLE_MAX}
            returnKeyType="done"
            accessibilityLabel="Title"
            testID="next-step-title"
          />
          <ListRow
            title="Assigned To"
            value={options.assigneeName(assigneeFields(who)) ?? 'Choose'}
            valueColor={who ? colors.secondary : colors.tint}
            accessory="chevron"
            onPress={() => setPicking(true)}
            testID="next-step-assigned"
          />
        </ListSection>
      </SheetScroll>
      <OptionPicker
        visible={picking}
        title="Assigned To"
        options={options.assigneeOptions}
        value={who ?? assigneeKey({ companyId: null, assignedTo: null })}
        onSelect={(key) => {
          setWho(key);
          const companyId = assigneeFields(key).companyId;
          setPicked(companyId ? options.tradeFor(companyId, null) : picked);
        }}
        onClose={() => setPicking(false)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 48 },
  lead: { marginHorizontal: layout.margin + 4, marginBottom: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: layout.margin, marginBottom: 14 },
});
