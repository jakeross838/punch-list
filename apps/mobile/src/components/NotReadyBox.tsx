// Not ready asks one thing: what is it waiting on? The plain answers come first (your own company,
// the owner, the design team, and anything typed in the field, which is kept for next time). Under
// them, the other items in this location: pick one and this item becomes ready by itself when that
// one is complete. The field also finds any item on the job, and New Item puts one on the list right
// here. Ready By, when it is known, is the day it should be ready: the company sees it on its list.
// Done keeps it; Cancel leaves the item as it was.

import { assigneeFields, assigneeName, checkItem, holdChoices, tidyItem, tidyTitle, type HoldLookups, type Item } from '@punch/core';
import { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { colors, fieldFont, layout } from '@/constants/theme';
import { useData } from '@/data/api';
import { SheetScroll, Checkbox, DateField, haptic, Icon, ListRow, ListSection, OptionPicker, SearchField, Sheet, Text, Touchable } from '@/ui';
import { blankDraft, useFormOptions } from './ItemForm';

export interface Waiting {
  waitingOn: string[];
  waitingOnItems: string[];
  readyBy: string | null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** How many of the location's items show before Show All. */
const SHOWN_FIRST = 6;

export function NotReadyBox({
  visible,
  jobId,
  itemId,
  locationId,
  value,
  holds,
  extras,
  onAddChoice,
  onDone,
  onCancel,
}: {
  visible: boolean;
  jobId: string;
  /** The item itself, so it is not offered as something it waits on; none for a new item. */
  itemId?: string;
  locationId: string;
  value: Waiting;
  holds: HoldLookups;
  /** Who it can wait on that is not a task: your own company, the owner, the design team. */
  extras: string[];
  /** Keeps someone new on the job's list of who things wait on. */
  onAddChoice: (label: string) => void;
  onDone: (next: Waiting) => void;
  onCancel: () => void;
}) {
  const data = useData();
  const items = data.useItems(jobId);
  const options = useFormOptions(jobId, locationId);
  const [tasks, setTasks] = useState<string[]>(value.waitingOnItems);
  const [who, setWho] = useState<string[]>(value.waitingOn);
  const [date, setDate] = useState<string | null>(value.readyBy);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  // A task added here: its title, and who it is assigned to, a company's id or a person's key.
  const [newTask, setNewTask] = useState<{ title: string; assignee: string | null } | null>(null);
  const [pickingAssignee, setPickingAssignee] = useState(false);
  const [opened, setOpened] = useState(false);

  // Start from the item's own answers each time the box opens.
  if (visible && !opened) {
    setOpened(true);
    setTasks(value.waitingOnItems);
    setWho(value.waitingOn);
    setDate(value.readyBy);
    setQuery('');
    setShowAll(false);
    setNewTask(null);
  }
  if (!visible && opened) setOpened(false);

  const choices = useMemo(() => holdChoices(itemId ?? null, items), [itemId, items]);
  const order = useMemo(() => new Map(options.roomOptions.map((o, i) => [o.value, i])), [options.roomOptions]);
  const byPlace = (a: Item, b: Item) => (order.get(a.locationId) ?? 1e9) - (order.get(b.locationId) ?? 1e9) || (a.number ?? 1e9) - (b.number ?? 1e9);
  const here = choices.filter((t) => t.locationId === locationId).sort(byPlace);
  const q = query.trim().toLowerCase();
  const found = q
    ? choices
        .filter((t) => {
          const who = assigneeName(t, { companies: holds.companies, people: holds.people ?? new Map() }) ?? '';
          return `${t.title} ${t.description} ${who} ${holds.locations.get(t.locationId) ?? ''}`.toLowerCase().includes(q);
        })
        .sort(byPlace)
    : [];
  // Picked tasks stay in view: the ones in another location are listed under this one's.
  const elsewhere = q ? [] : tasks.map((id) => items.find((i) => i.id === id)).filter((t): t is Item => !!t && t.locationId !== locationId);
  const whoAll = [...extras, ...who.filter((w) => !extras.some((e) => same(e, w)))];
  const whoShown = q ? whoAll.filter((w) => w.toLowerCase().includes(q)) : whoAll;
  const picked = tasks.length + who.length;
  // Typed words that are none of the choices: kept as what it waits on, and offered next time.
  const typed = tidyTitle(query);
  const canAdd = typed !== '' && !whoAll.some((w) => same(w, typed));
  // The location's items: the picked ones stay in view, then the first few, then Show All.
  const hereShown = showAll || here.length <= SHOWN_FIRST ? here : here.filter((t, i) => i < SHOWN_FIRST || tasks.includes(t.id));

  const toggleTask = (id: string) => {
    haptic.selection();
    setTasks((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  const toggleWho = (w: string) => {
    haptic.selection();
    setWho((list) => (list.some((x) => same(x, w)) ? list.filter((x) => !same(x, w)) : [...list, w]));
  };
  function addTyped() {
    if (typed === '') return;
    // A choice typed out in full is picked; anything else is added and picked.
    const known = whoAll.find((w) => same(w, typed));
    const label = known ?? typed;
    if (!known && !extras.some((e) => same(e, label))) onAddChoice(label);
    if (!who.some((w) => same(w, label))) setWho((list) => [...list, label]);
    haptic.selection();
    setQuery('');
  }
  async function addTask() {
    if (!newTask) return;
    const title = tidyTitle(newTask.title);
    if (title === '' || !newTask.assignee) return;
    const assigned = assigneeFields(newTask.assignee);
    const fields = tidyItem({
      ...blankDraft(locationId),
      title,
      ...assigned,
      tradeId: assigned.companyId ? options.tradeFor(assigned.companyId, null) : null,
    });
    const id = await data.createItem({ ...fields, jobId, source: 'typed', unfinished: checkItem({ ...fields, unfinished: false }).length > 0 });
    haptic.success();
    setTasks((list) => [...list, id]);
    setNewTask(null);
  }

  const taskRow = (t: Item, i: number) => {
    const on = tasks.includes(t.id);
    const company = assigneeName(t, { companies: holds.companies, people: holds.people ?? new Map() }) ?? undefined;
    const where = t.locationId !== locationId ? holds.locations.get(t.locationId) : undefined;
    const about = [company, where].filter(Boolean).join(' · ');
    return (
      <Touchable
        key={t.id}
        feedback="highlight"
        onPress={() => toggleTask(t.id)}
        accessibilityRole="checkbox"
        aria-checked={on}
        accessibilityLabel={[t.title, company, where].filter(Boolean).join(', ')}
        testID={`waiting-task-${t.id}`}
        style={[styles.row, i > 0 ? styles.rule : null]}
      >
        <Checkbox checked={on} label={t.title} />
        <View style={styles.rowText}>
          <Text numberOfLines={1}>{t.title}</Text>
          {about ? (
            <Text variant="footnote" color={colors.secondary} numberOfLines={1}>
              {about}
            </Text>
          ) : null}
        </View>
      </Touchable>
    );
  };

  const roomLabel = holds.locations.get(locationId) ?? 'this location';
  const assigneeLabel = newTask?.assignee ? options.assigneeOptions.find((o) => o.value === newTask.assignee)?.label : null;

  return (
    <Sheet
      visible={visible}
      onClose={onCancel}
      title="Not Ready"
      left={{ label: 'Cancel', onPress: onCancel, testID: 'not-ready-cancel' }}
      right={{
        label: 'Done',
        variant: 'prominent',
        disabled: picked === 0,
        onPress: () => onDone({ waitingOn: who, waitingOnItems: tasks, readyBy: date }),
        testID: 'not-ready-done',
      }}
      testID="not-ready-box"
      dirty={!sameList(tasks, value.waitingOnItems) || !sameList(who, value.waitingOn) || date !== value.readyBy || !!newTask?.title.trim()}
      what="what it waits on"
    >
      <SheetScroll contentContainerStyle={styles.content}>
        <Text variant="title3" style={styles.lead} testID="not-ready-question">
          What is it waiting on?
        </Text>
        <View style={styles.search}>
          <SearchField value={query} onChangeText={setQuery} placeholder="Search or type your own" onSubmit={addTyped} testID="waiting-search" />
        </View>

        {canAdd ? (
          <ListSection>
            <ListRow title={`Add “${typed}”`} icon="plus" accessory="none" onPress={addTyped} testID="waiting-add-typed" />
          </ListSection>
        ) : null}

        {whoShown.length > 0 ? (
          <ListSection>
            {whoShown.map((w, i) => {
              const on = who.some((x) => same(x, w));
              return (
                <Touchable
                  key={w}
                  feedback="highlight"
                  onPress={() => toggleWho(w)}
                  accessibilityRole="checkbox"
                  aria-checked={on}
                  accessibilityLabel={w}
                  testID={`waiting-${w}`}
                  style={[styles.row, i > 0 ? styles.rule : null]}
                >
                  <Checkbox checked={on} label={w} />
                  <Text numberOfLines={1} style={styles.rowText}>
                    {w}
                  </Text>
                </Touchable>
              );
            })}
          </ListSection>
        ) : null}

        {q ? (
          found.length > 0 ? (
            <ListSection header={`On the Job (${found.length})`}>{found.map(taskRow)}</ListSection>
          ) : null
        ) : (
          <>
            <ListSection header={`In ${roomLabel}`} footer={newTask ? undefined : 'Pick an item and this one becomes ready by itself when that item is complete.'}>
              {hereShown.map(taskRow)}
              {hereShown.length < here.length ? (
                <Touchable
                  feedback="highlight"
                  onPress={() => setShowAll(true)}
                  accessibilityRole="button"
                  testID="waiting-show-all"
                  style={[styles.row, styles.rule]}
                >
                  <Text color={colors.tint}>{`Show All ${here.length}`}</Text>
                </Touchable>
              ) : null}
              {newTask ? (
                <View style={here.length > 0 ? styles.rule : null}>
                  <View style={styles.row}>
                    <TextInput
                      value={newTask.title}
                      onChangeText={(title) => setNewTask((t) => (t ? { ...t, title } : t))}
                      placeholder="The item, like Install range backsplash"
                      placeholderTextColor={colors.placeholder}
                      selectionColor={colors.tint}
                      autoFocus
                      autoCapitalize="sentences"
                      returnKeyType="done"
                      accessibilityLabel="The item it waits on"
                      testID="waiting-task-title"
                      style={styles.input}
                    />
                  </View>
                  <ListRow
                    title="Assigned To"
                    value={assigneeLabel ?? 'Pick'}
                    valueColor={assigneeLabel ? colors.secondary : colors.tint}
                    accessory="chevron"
                    onPress={() => setPickingAssignee(true)}
                    testID="waiting-task-assigned"
                  />
                  <View style={[styles.row, styles.rule, styles.buttons]}>
                    <Touchable feedback="opacity" onPress={() => setNewTask(null)} accessibilityRole="button" testID="waiting-task-cancel" style={styles.textButton}>
                      <Text color={colors.tint}>Cancel</Text>
                    </Touchable>
                    <Touchable
                      feedback="opacity"
                      onPress={() => void addTask()}
                      disabled={!newTask.title.trim() || !newTask.assignee}
                      accessibilityRole="button"
                      testID="waiting-task-save"
                      style={[styles.textButton, !newTask.title.trim() || !newTask.assignee ? { opacity: 0.35 } : null]}
                    >
                      <Text weight="600" color={colors.tint}>
                        Add to the List
                      </Text>
                    </Touchable>
                  </View>
                </View>
              ) : (
                <Touchable
                  feedback="highlight"
                  onPress={() => setNewTask({ title: '', assignee: null })}
                  accessibilityRole="button"
                  testID="waiting-add-task"
                  style={[styles.row, here.length > 0 ? styles.rule : null]}
                >
                  <Icon name="plus" size={15} color={colors.tint} weight="semibold" />
                  <Text color={colors.tint}>New Item</Text>
                </Touchable>
              )}
            </ListSection>
            {newTask ? (
              <Text variant="footnote" color={colors.secondary} style={styles.note}>
                {`It goes on the list in ${roomLabel}, ready to do.`}
              </Text>
            ) : null}
            {elsewhere.length > 0 ? <ListSection header="Picked in Other Locations">{elsewhere.map(taskRow)}</ListSection> : null}
          </>
        )}

        {q && !canAdd && whoShown.length === 0 && found.length === 0 ? (
          <ListSection>
            <ListRow title="Nothing matches" disabled />
          </ListSection>
        ) : null}

        <ListSection footer="If you know. The company sees it on its list.">
          <ListRow title="Ready By" titleLines={1} right={<DateField value={date} onChange={setDate} label="Ready By" testID="not-ready-by" />} />
        </ListSection>
      </SheetScroll>

      <OptionPicker
        visible={pickingAssignee}
        title="Assigned To"
        options={options.assigneeOptions}
        value={newTask?.assignee ?? null}
        onSelect={(assignee) => {
          setNewTask((t) => (t ? { ...t, assignee } : t));
          setPickingAssignee(false);
        }}
        onClose={() => setPickingAssignee(false)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  lead: { marginHorizontal: layout.inset, marginTop: 6, marginBottom: 12 },
  search: { marginHorizontal: layout.margin, marginBottom: 14 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: layout.rowPadding, backgroundColor: colors.cell },
  rule: { borderTopWidth: layout.hairline, borderTopColor: colors.separator },
  rowText: { flex: 1, gap: 1 },
  input: { ...fieldFont('body'), flex: 1, height: 46, color: colors.label, outlineWidth: 0 },
  buttons: { justifyContent: 'flex-end', gap: 22 },
  textButton: { height: 44, justifyContent: 'center' },
  note: { marginHorizontal: layout.inset, marginTop: -14, marginBottom: 22 },
});
