// Our Checks: what our own team checks on a job, by stage. Tick the ones that apply, pick who does
// them, and each goes on that person's My Items: once in every location it belongs in, so Test
// washer is one item in each laundry room. One already on the list shows as added. None of it goes
// to a company.

import { CHECK_STAGES, checkLocations, checksToAdd, OUR_CHECKS, personKey, personOfKey, STAGE_LABELS, tidyItem, type CheckStage } from '@punch/core';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { startDraft, useFormOptions } from '@/components/ItemForm';
import { colors, layout } from '@/constants/theme';
import { useData, useLooksOnly } from '@/data/api';
import { itemsWord } from '@/data/clipboard';
import { Checkbox, haptic, ListRow, ListSection, OptionPicker, Page, Segmented, Text, useFeedback } from '@/ui';

export default function ChecksScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const data = useData();
  const feedback = useFeedback();
  const looks = useLooksOnly();
  const me = data.useMe();
  const job = data.useJobs().find((j) => j.id === jobId);
  const items = data.useItems(jobId);
  const locations = data.useLocations(jobId);
  const settings = data.useFormSettings();
  const people = useFormOptions(jobId, '').assigneeOptions.filter((o) => personOfKey(o.value));
  const [stage, setStage] = useState<CheckStage>('framing');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [who, setWho] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const assignee = who ?? (me ? personKey(me.id) : null);
  const shown = OUR_CHECKS.filter((c) => c.stage === stage);
  const left = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of checksToAdd(OUR_CHECKS, locations, items)) n.set(p.check.id, (n.get(p.check.id) ?? 0) + 1);
    return n;
  }, [locations, items]);
  const plan = checksToAdd(OUR_CHECKS.filter((c) => picked.has(c.id)), locations, items);

  function toggle(id: string) {
    haptic.selection();
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function add() {
    const person = assignee ? personOfKey(assignee) : null;
    if (saving || plan.length === 0 || !person) return;
    setSaving(true);
    try {
      const ids = await data.addItems(
        plan.map(({ check, location }) => ({ ...tidyItem({ ...startDraft(location.id, settings), title: check.title, assignedTo: person, ready: true }), id: randomUUID(), jobId, locationId: location.id, source: 'template' as const })),
      );
      haptic.success();
      setPicked(new Set());
      feedback.toast({
        message: `Added ${itemsWord(ids.length)}`,
        action: { label: 'Undo', onPress: () => void data.updateItems(ids.map((id) => ({ id, patch: { status: 'removed' } }))) },
      });
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'They were not added. Try again.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page
      title="Our Checks"
      backLabel={job?.name}
      bottom={looks || plan.length === 0 ? [] : [{ kind: 'button', label: saving ? 'Adding' : `Add ${itemsWord(plan.length)}`, icon: 'plus', variant: 'prominent', onPress: () => void add(), testID: 'checks-add' }]}
    >
      <Text variant="subheadline" color={colors.secondary} style={styles.intro}>
        What our own team checks. Each one goes on our list, never on a company&apos;s.
      </Text>
      <View style={styles.stages}>
        <Segmented<CheckStage> options={CHECK_STAGES.map((s) => [s, STAGE_LABELS[s]])} value={stage} onChange={setStage} testID="check-stage" />
      </View>
      <ListSection testID="checks">
        {shown.map((check) => {
          const places = checkLocations(check, locations);
          const open = left.get(check.id) ?? 0;
          const none = places.length === 0;
          const added = !none && open === 0;
          const where = none ? (check.rooms ? 'No location like that on this job' : 'Add Whole House in Job Setup first') : added ? 'On the list' : places.length === 1 ? places[0]!.label : `${open} locations`;
          return (
            <ListRow
              key={check.id}
              title={check.title}
              subtitle={where}
              disabled={none || added || looks}
              onPress={none || added || looks ? undefined : () => toggle(check.id)}
              right={<Checkbox checked={added || picked.has(check.id)} label={check.title} />}
              testID={`check-row-${check.id}`}
            />
          );
        })}
      </ListSection>
      {looks ? null : (
        <ListSection footer="They show on that person's My Items.">
          <ListRow title="Assigned To" field value={people.find((p) => p.value === assignee)?.label ?? me?.name ?? 'Choose'} accessory="chevron" onPress={() => setPicking(true)} testID="checks-who" />
          <ListRow title="Add One of Your Own" icon="plus" tone="tint" onPress={() => router.push({ pathname: '/jobs/[jobId]/items/new', params: { jobId, typed: '1' } })} testID="checks-own" />
        </ListSection>
      )}
      <OptionPicker visible={picking} title="Assigned To" options={people} value={assignee} onSelect={setWho} onClose={() => setPicking(false)} />
    </Page>
  );
}

const styles = StyleSheet.create({
  intro: { marginHorizontal: layout.inset, marginTop: 4, marginBottom: 14 },
  stages: { marginHorizontal: layout.margin, marginBottom: 16 },
});
