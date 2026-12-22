// One simple form for an item, the same when making one and when looking at one later. Up front:
// the title and the description, each with its name over it. The title offers the titles the
// company knows (its standard list, and wording already used on any of its jobs): while the title
// is blank, the ones used most in this kind of room, to pick with a tap; then whatever matches the
// typing. Picking one fills in who it is assigned to. Then the location, Assigned To (a company, or
// someone on your team) and Ready as a checkbox. Everything else waits under
// Details, with a line saying what is in it: priority, how long it takes, the type (Deficiency,
// Incomplete or Additional, with its order only for additional work) and the added fields. The trade is not asked
// for: it follows the company's trade on the job. On an item that already exists, every change saves
// as it is made. Fill In From Photo asks Claude for what is still blank. The same work already in
// the location is pointed out (the same title at once; the same thing said another way once Claude
// says so), and so is the standard title for what was typed, and a title too vague to send. Another
// way of writing a title the company already uses is changed to that title, with Keep Mine.

import {
  assigneeFields,
  assigneeKey,
  companyForTrade,
  defaultWaitingOnExtras,
  featureOn,
  formShows,
  hoursText,
  isAssigned,
  knownTitles,
  personOfKey,
  itemNumberLabel,
  KIND_HINTS,
  KIND_LABELS,
  kindDefaults,
  KINDS,
  kindText,
  ORDER_LABELS,
  orderText,
  ORDER_TYPES,
  readOrder,
  ROOM_KIND_LABELS,
  roomKind,
  tidyTitle,
  TITLE_MAX,
  titleChoices,
  tradeForKnownTitle,
  usualHours,
  usedName,
  vagueTitle,
  writeOrder,
  materialText,
  REASON_LABELS,
  REASONS,
  backCharge,
  moneyText,
  withMaterial,
  type FormField,
  type Item,
  type ItemKind,
  type Mark,
  type OrderType,
  type TitleSuggestion,
} from '@punch/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, TextInput, View } from 'react-native';
import { colors, fieldFont, layout, type as typeScale } from '@/constants/theme';
import { useData } from '@/data/api';
import { afterSheets, Chip, haptic, Icon, ListLabeledField, ListRow, ListSection, ListSwitchRow, OptionPicker, PhotoView, Segmented, Text, Touchable, shortDate, useFeedback } from '@/ui';
import { DamageSheet } from './DamageSheet';
import { MaterialSheet } from './MaterialSheet';
import { HoursField } from './HoursField';
import { ExtraFields, useFormOptions, type ItemDraft } from './ItemForm';
import { ReadyRow } from './ReadyRow';
import { useAddTrade } from './useAddTrade';
import { useSameWork } from './useSameWork';
import { useStandardTitle } from './useStandardTitle';
import { useWaitsOn, waitsOnText } from './useWaitsOn';

export interface EditorPhoto {
  key: string;
  uri: string;
  width: number;
  height: number;
  marks: Mark[];
}

/** A change from the form. typing: a keystroke in a text field, kept until the field is left. */
export type EditorSet = (patch: Partial<ItemDraft>, typing?: boolean) => void;

const sentence = (text: string | undefined) => (text ? `${text}.` : undefined);

export function ItemEditor({
  jobId,
  value,
  set,
  problem,
  photos,
  onPhotoPress,
  onAddPhoto,
  autoFocusTitle,
  showReady = true,
  itemId,
  fillIn,
  onTwin,
  askClaude = false,
  photoUri,
  hoursNote,
  holdsUp,
  onMaterialPhoto,
  locked = false,
  children,
}: {
  jobId: string;
  value: ItemDraft;
  set: EditorSet;
  problem: (field: keyof ItemDraft) => string | undefined;
  /** The photos column, for a new item. An item that exists shows its photos above the form. */
  photos?: EditorPhoto[];
  onPhotoPress?: (key: string) => void;
  onAddPhoto?: () => void;
  autoFocusTitle?: boolean;
  /** Ready only means something while the item is open. */
  showReady?: boolean;
  /** The item being looked at, so it is not its own duplicate. */
  itemId?: string;
  /** Fill In From Photo, when Claude can look at the photo. */
  fillIn?: { busy: boolean; onPress: () => void };
  /** What to offer when the same work is already in the location: putting the photo on it instead. */
  onTwin?: { label: string; onPress: (twin: Item) => void };
  /** Ask Claude whether a close match is the same work, and for the standard title: a new item or a draft. */
  askClaude?: boolean;
  /** The item's first photo, for Claude to compare with the close matches' photos. */
  photoUri?: string | null;
  /** Under How Long It Takes: who gave the time, when the company did. */
  hoursNote?: string;
  /** Why it is a priority by itself, when other work waits on it: "Holds up 2 items". */
  holdsUp?: string;
  /** Takes a photo of the material on site: only for an item that exists. */
  onMaterialPhoto?: () => void;
  /** Shown as it is, nothing in it changes: View Only. What goes under it (comments) still works. */
  locked?: boolean;
  children?: ReactNode;
}) {
  const data = useData();
  const feedback = useFeedback();
  const settings = data.useFormSettings();
  const titles = data.useTitles();
  const items = data.useItems(jobId);
  const extras = data.useWaitingOnExtras(jobId);
  const builder = data.useOrg().name;
  const customFields = data
    .useCustomFields()
    .filter((f) => f.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const options = useFormOptions(jobId, value.locationId);
  const [picker, setPicker] = useState<'room' | 'assignee' | 'trade' | null>(null);
  // A company typed in on the walk: its trade is asked next, then it is made and picked.
  const [newCompany, setNewCompany] = useState('');
  const trades = data.useTrades();
  const addTrade = useAddTrade();
  const companies = data.useCompanies();
  const locations = data.useLocations(jobId);
  const [titleFocused, setTitleFocused] = useState(false);
  const [filled, setFilled] = useState(false);
  // A title changed to the wording already in use, to say so with a way back.
  const [renamed, setRenamed] = useState<{ from: string; to: string } | null>(null);
  const keepMine = useRef(new Set<string>());
  const before = useRef(tidyTitle(value.title));
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState<'material' | 'damage' | null>(null);
  const job = data.useJobs().find((j) => j.id === jobId);

  const shows = (field: FormField) => formShows(settings, field);
  const roomLabel = options.roomLabel(value.locationId);
  // The titles the company knows: its standard list, and the wording on the items of all its jobs.
  const allItems = data.useAllItems();
  const allLocations = data.useAllLocations();
  const known = useMemo(() => {
    const kinds = new Map(allLocations.map((l) => [l.id, roomKind(l.label)]));
    return knownTitles(titles, allItems, (id) => kinds.get(id) ?? null);
  }, [titles, allItems, allLocations]);
  const kind = roomLabel ? roomKind(roomLabel) : null;
  // While the title is blank, the usual work for this kind of room stays on offer, typing or not, so
  // nothing moves under a finger; once there is a title, what matches it shows while it is typed.
  const nothingTyped = value.title.trim() === '';
  const suggestions = locked || !(nothingTyped || titleFocused) ? [] : titleChoices(value.title, known, { kind, limit: 5 });
  const assignee = options.assigneeName(value);

  // A field the rules need always shows, even when Item Form setup turned it off, and so does one
  // with something in it.
  const showAssignee = shows('company') || !!problem('companyId') || isAssigned(value);

  // With types on, the order is for additional work; one already there always shows, so nothing is hidden.
  const hoursOn = featureOn('hours');
  // With types off the order is its own field, on any item and never needed.
  const showPo = featureOn('types') ? value.kind === 'added_scope' || !!value.poOrCo : featureOn('orders');
  const showKind = shows('kind');
  // The order: a purchase order, variance purchase order or change order, and its number.
  const order = readOrder(value.poOrCo);
  const [pickedOrder, setPickedOrder] = useState<OrderType | null>(() => readOrder(value.poOrCo).type);
  const orderType = order.type ?? pickedOrder;
  function pickOrder(t: OrderType) {
    haptic.selection();
    setPickedOrder(t);
    if (order.number) set({ poOrCo: writeOrder(t, order.number) });
  }

  function fillFrom(tradeId: string | null): Partial<ItemDraft> {
    if (!tradeId) return {};
    // Someone on the team assigned already stays assigned: the title only says its trade.
    if (value.assignedTo) return { tradeId };
    const companyId = companyForTrade(tradeId, options.jobCompanies);
    setFilled(true);
    return { tradeId, companyId: companyId ?? (value.tradeId === tradeId ? value.companyId : null) };
  }

  function pickTitle(s: TitleSuggestion) {
    haptic.selection();
    set({ title: s.title, ...fillFrom(s.tradeId) });
    setTitleFocused(false);
    Keyboard.dismiss();
  }

  function titleDone() {
    // Let a tap on a suggestion land before the list closes.
    setTimeout(() => setTitleFocused(false), 160);
    const typed = tidyTitle(value.title);
    // Another way of writing a title the company already uses becomes that title, so the same work is
    // called the same everywhere. Only for what was typed just now, and never against Keep Mine.
    const used = typed !== before.current && !keepMine.current.has(typed) ? usedName(typed, known) : null;
    const title = used ?? typed;
    setRenamed(used ? { from: typed, to: used } : null);
    before.current = title;
    set({
      title,
      ...(!isAssigned(value) ? fillFrom(tradeForKnownTitle(title, known)) : {}),
    });
  }

  const whereProblem = problem('locationId') ?? problem('companyId');
  const titleProblem = problem('title');
  const first = photos?.[0];
  // The same work in this location already: one on the lists first, then a draft.
  const same = useSameWork({
    jobId,
    itemId,
    title: value.title,
    description: value.description,
    locationId: value.locationId,
    companyId: value.companyId,
    assignedTo: value.assignedTo,
    typing: titleFocused,
    ask: askClaude,
    photoUri: photoUri ?? first?.uri ?? null,
  });
  const twin = same?.twin;
  // The standard title for what was typed, and a title too vague to send a company.
  const standard = useStandardTitle(value.title, titleFocused, askClaude);
  const vague = !titleFocused && vagueTitle(value.title);
  const blanks = !value.title.trim() || !isAssigned(value);
  // What it waits on, said by Claude, while it is still ready; and how long the work usually takes.
  const doneBy = companies.find((c) => c.id === value.companyId)?.name ?? '';
  const waits = useWaitsOn({ jobId, itemId, title: value.title, description: value.description, locationId: value.locationId, doneBy, typing: titleFocused, ask: askClaude && value.ready });
  const waitsOn = value.ready ? waits.filter((w) => !value.waitingOnItems.includes(w.id)) : [];
  const usual = hoursOn && value.hours === null && !titleFocused ? usualHours(value.title, items, titles) : null;

  function keepTyped() {
    if (!renamed) return;
    haptic.selection();
    keepMine.current.add(renamed.from);
    before.current = renamed.from;
    set({ title: renamed.from });
    setRenamed(null);
  }

  function takeWaits() {
    haptic.selection();
    set({ ready: false, waitingOnItems: [...value.waitingOnItems, ...waitsOn.map((w) => w.id)] });
  }

  function takeStandard(title: string) {
    haptic.selection();
    set({ title, ...(!isAssigned(value) ? fillFrom(tradeForKnownTitle(title, known)) : {}) });
  }

  // Details: what is in it, in a line, and open on its own when something in it needs fixing.
  const detailProblem = problem('poOrCo');
  // Details holds everything an item can do without: the order, Priority, how long it takes, its
  // material, damage, why it is on the list and the company's own fields.
  const material = materialText(value.material, shortDate);
  const charge = value.damage ? backCharge(value.damage, job?.supervisionMonth) : null;
  const toggleReason = (r: (typeof REASONS)[number]) => {
    haptic.selection();
    const now = value.reasons ?? [];
    set({ reasons: REASONS.filter((x) => (x === r ? !now.includes(x) : now.includes(x))) });
  };
  const summary = [
    value.priority ? 'Priority' : null,
    hoursOn && value.hours !== null ? hoursText(value.hours) : null,
    material || null,
    value.damage ? 'Damage' : null,
    ...(value.reasons ?? []).map((r) => REASON_LABELS[r]),
    showKind || showPo ? kindText(value) || orderText(value.poOrCo) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const detailsOpen = open || !!detailProblem;
  const priorityRow = (
    <ListSection footer={holdsUp ? `${holdsUp}, so it is a priority until it is complete.` : 'It goes to the top of the lists. Anything other work waits on goes there by itself.'}>
      <ListSwitchRow title="Priority" value={!!value.priority || !!holdsUp} onValueChange={(priority) => (holdsUp ? undefined : set({ priority }))} testID="field-priority" />
    </ListSection>
  );

  return (
    <>
      <View pointerEvents={locked ? 'none' : 'auto'}>
        <View style={styles.card}>
          {photos ? (
            <View style={styles.photoColumn}>
              {first ? (
                <Touchable feedback="scale" onPress={() => onPhotoPress?.(first.key)} accessibilityRole="button" accessibilityLabel="Change the markup" testID="photo-edit">
                  <PhotoView photo={first} width={72} height={72} />
                  {photos.length > 1 ? (
                    <View style={styles.badge}>
                      <Text variant="stamp" weight="600" color={colors.onBar}>
                        +{photos.length - 1}
                      </Text>
                    </View>
                  ) : null}
                </Touchable>
              ) : (
                <Touchable feedback="scale" onPress={onAddPhoto} accessibilityRole="button" accessibilityLabel="Add a photo" style={styles.noPhoto}>
                  <Icon name="camera" size={22} color={colors.secondary} />
                </Touchable>
              )}
              <Touchable feedback="opacity" onPress={onAddPhoto} accessibilityRole="button" accessibilityLabel="Add another photo" testID="add-photo" style={styles.addPhoto}>
                <Text variant="stamp" weight="600" color={colors.tint} numberOfLines={1}>
                  Add Photo
                </Text>
              </Touchable>
            </View>
          ) : null}
          <View style={styles.textColumn}>
            <Text variant="label" color={titleProblem ? colors.destructive : colors.secondary} style={styles.fieldName}>
              Title
            </Text>
            <TextInput
              value={value.title}
              onChangeText={(title) => {
                set({ title }, true);
                setTitleFocused(true);
              }}
              onFocus={() => {
                before.current = tidyTitle(value.title);
                setTitleFocused(true);
              }}
              onBlur={titleDone}
              placeholder="What needs doing"
              placeholderTextColor={colors.placeholder}
              selectionColor={colors.tint}
              autoCapitalize="sentences"
              autoFocus={autoFocusTitle}
              maxLength={TITLE_MAX + 20}
              returnKeyType="done"
              blurOnSubmit
              accessibilityLabel="Title"
              testID="field-title"
              style={[styles.title, titleProblem ? styles.titleProblem : null]}
            />
            {shows('description') ? (
              <>
                <View style={styles.rule} />
                <Text variant="label" color={colors.secondary} style={styles.fieldName}>
                  Description
                </Text>
                <TextInput
                  value={value.description}
                  onChangeText={(description) => set({ description }, true)}
                  onBlur={() => set({ description: value.description })}
                  placeholder="Anything the title does not say"
                  placeholderTextColor={colors.placeholder}
                  selectionColor={colors.tint}
                  autoCapitalize="sentences"
                  multiline
                  accessibilityLabel="Description"
                  testID="field-description"
                  style={styles.description}
                />
              </>
            ) : null}
          </View>
        </View>
        {titleProblem ? (
          <Text variant="footnote" color={colors.destructive} style={styles.note}>
            {sentence(titleProblem)}
          </Text>
        ) : twin && same ? (
          <Text variant="footnote" color={colors.secondary} style={styles.note} testID="duplicate-note">
            {same.how === 'same-title'
              ? `${twin.unfinished ? 'Already saved' : 'Already on the list'}${roomLabel ? ` in ${roomLabel}` : ' here'}: item ${itemNumberLabel(twin)}.`
              : `${same.how === 'claude' ? 'Claude says this is' : 'This may be'} the same as item ${itemNumberLabel(twin)}, ${twin.title}${twin.unfinished ? ', a draft' : ''}.`}
            {onTwin ? (
              <Text variant="footnote" weight="600" color={colors.tint} onPress={() => onTwin.onPress(twin)} accessibilityRole="button" testID="twin-add">
                {` ${onTwin.label}`}
              </Text>
            ) : null}
          </Text>
        ) : standard ? (
          <Text variant="footnote" color={colors.secondary} style={styles.note} testID="standard-note">
            {`The standard title is ${standard}.`}
            <Text variant="footnote" weight="600" color={colors.tint} onPress={() => takeStandard(standard)} accessibilityRole="button" testID="standard-use">
              {' Use It'}
            </Text>
          </Text>
        ) : vague ? (
          <Text variant="footnote" color={colors.secondary} style={styles.note} testID="vague-note">
            {`Say what it is, like "Fix the cabinet door": a company cannot act on "${value.title.trim()}" alone.`}
          </Text>
        ) : null}
        {renamed && value.title === renamed.to ? (
          <Text variant="footnote" color={colors.secondary} style={styles.note} testID="renamed-note">
            {`Changed from "${renamed.from}" to match your other items.`}
            <Text variant="footnote" weight="600" color={colors.tint} onPress={keepTyped} accessibilityRole="button" testID="renamed-keep">
              {' Keep Mine'}
            </Text>
          </Text>
        ) : null}
        {waitsOn.length > 0 ? (
          <Text variant="footnote" color={colors.secondary} style={styles.note} testID="waits-on-note">
            {`Claude says it waits on ${waitsOn.map((w) => waitsOnText(w, companies.find((c) => c.id === w.companyId)?.name)).join(' and ')}.`}
            <Text variant="footnote" weight="600" color={colors.tint} onPress={takeWaits} accessibilityRole="button" testID="waits-on-use">
              {' Use It'}
            </Text>
          </Text>
        ) : null}
        {fillIn && blanks ? (
          <Touchable feedback="opacity" onPress={fillIn.onPress} disabled={fillIn.busy} accessibilityRole="button" testID="fill-in" style={styles.fillIn}>
            {fillIn.busy ? <ActivityIndicator size="small" color={colors.tint} /> : <Icon name="sparkles" size={16} color={colors.tint} />}
            <Text variant="label" weight="600" color={colors.tint}>
              {fillIn.busy ? 'Looking at the Photo' : 'Fill In From Photo'}
            </Text>
          </Touchable>
        ) : null}

        {suggestions.length > 0 && nothingTyped ? (
          <Text variant="label" color={colors.secondary} style={styles.suggestionsHeading} testID="title-suggestions-heading">
            {kind ? `Common in ${ROOM_KIND_LABELS[kind]}` : 'Used Most'}
          </Text>
        ) : null}
        {suggestions.length > 0 ? (
          <View style={styles.suggestions} testID="title-suggestions">
            {suggestions.map((s, i) => {
              const company = options.companyName(s.tradeId ? companyForTrade(s.tradeId, options.jobCompanies) : null);
              return (
                <Touchable
                  key={s.title}
                  feedback="highlight"
                  onPress={() => pickTitle(s)}
                  accessibilityRole="button"
                  accessibilityLabel={s.title}
                  testID={`suggestion-${i}`}
                  style={[styles.suggestion, i > 0 ? styles.suggestionRule : null]}
                >
                  <Text numberOfLines={1} style={{ flex: 1 }}>
                    {s.title}
                  </Text>
                  {company ? (
                    <Text variant="subheadline" color={colors.secondary} numberOfLines={1} style={styles.suggestionHint}>
                      {company}
                    </Text>
                  ) : null}
                </Touchable>
              );
            })}
          </View>
        ) : null}

        <ListSection
          style={styles.section}
          footer={sentence(whereProblem) ?? (filled && value.companyId ? 'Assigned To filled in from the title.' : undefined)}
          footerTone={whereProblem ? 'danger' : 'default'}
        >
          <ListRow
            title="Location"
            field
            value={roomLabel ?? 'Choose'}
            valueColor={roomLabel ? colors.secondary : colors.tint}
            accessory="chevron"
            onPress={() => setPicker('room')}
            testID="pick-room"
          />
          {showAssignee ? (
            <ListRow
              title="Assigned To"
              field
              value={assignee ?? 'Choose'}
              valueColor={assignee ? colors.secondary : colors.tint}
              accessory="chevron"
              onPress={() => setPicker('assignee')}
              testID="pick-assigned"
            />
          ) : null}
        </ListSection>

        {showReady && (shows('ready') || !value.ready) ? (
          <ListSection footer={sentence(problem('waitingOn') ?? problem('readyBy'))} footerTone="danger">
            <ReadyRow
              jobId={jobId}
              itemId={itemId}
              locationId={value.locationId}
              value={{ ready: value.ready, waitingOn: value.waitingOn, waitingOnItems: value.waitingOnItems, readyBy: value.readyBy }}
              onChange={(next) => set(next)}
              extras={extras.length > 0 ? extras : defaultWaitingOnExtras(builder)}
              onAddChoice={(label) => void data.setWaitingOnExtras(jobId, [...(extras.length > 0 ? extras : defaultWaitingOnExtras(builder)), label])}
            />
          </ListSection>
        ) : null}

        <ListSection footer={sentence(detailProblem)} footerTone="danger">
          <ListRow
            title="Details"
            field
            subtitle={summary || undefined}
            onPress={() => {
              haptic.selection();
              setOpen((o) => !o);
            }}
            right={<Icon name={detailsOpen ? 'chevron.down' : 'chevron.right'} size={14} color={colors.quiet} weight="medium" />}
            accessibilityLabel={`Details${summary ? `, ${summary}` : ''}`}
            testID="item-details"
          />
        </ListSection>
        {detailsOpen ? (
          <View testID="item-details-open">
            {showKind ? (
              <ListSection header="Type" footer={KIND_HINTS[value.kind]}>
                <View style={styles.kind}>
                  <Segmented<ItemKind> options={KINDS.map((k) => [k, KIND_LABELS[k]])} value={value.kind} onChange={(kind) => set(kindDefaults(kind, value))} testID="kind" />
                </View>
              </ListSection>
            ) : null}

            {showPo ? (
              <ListSection header={featureOn('types') ? 'Order' : 'Purchase or Change Order'} footer={featureOn('types') ? 'Until it has an order, it is to be quoted.' : 'Only if this item belongs to one. It prints on the company\u2019s list.'}>
                {ORDER_TYPES.map((t) => (
                  <ListRow key={t} title={ORDER_LABELS[t]} accessory={orderType === t ? 'checkmark' : 'none'} onPress={() => pickOrder(t)} testID={`order-${t}`} />
                ))}
                <ListLabeledField
                  label="Number"
                  placeholder={orderType ? 'Number' : 'Pick the order first'}
                  value={order.number}
                  editable={!!orderType || order.number !== ''}
                  onChangeText={(n) => set({ poOrCo: writeOrder(orderType, n) }, true)}
                  onBlur={() => set({ poOrCo: value.poOrCo })}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="done"
                  invalid={!!problem('poOrCo')}
                  testID="field-po"
                />
              </ListSection>
            ) : null}

            {priorityRow}

            {hoursOn ? <HoursField value={value.hours} onChange={(hours) => set({ hours })} note={hoursNote} /> : null}
            {usual ? (
              <Text variant="footnote" color={colors.secondary} style={styles.usual} testID="usual-hours">
                {`${usual.from === 'standard' ? 'The standard time' : 'Usually'}: ${hoursText(usual.hours)}.`}
                <Text variant="footnote" weight="600" color={colors.tint} onPress={() => set({ hours: usual.hours })} accessibilityRole="button" testID="usual-hours-use">
                  {' Use It'}
                </Text>
              </Text>
            ) : null}

            <ListSection footer="Ordered makes it wait on the delivery. On site makes it ready again.">
              <ListRow title="Material" field value={material ? material.replace(/^Material /, '').replace(/^./, (x) => x.toUpperCase()) : 'Not Set'} accessory="chevron" onPress={() => setAbout('material')} testID="field-material" />
            </ListSection>
            <ListSection footer="Who is responsible and what it costs, for the back charge. Companies never see this.">
              <ListRow title="Damage" field value={charge ? (charge.total > 0 ? moneyText(charge.total) : 'Yes') : 'No'} accessory="chevron" onPress={() => setAbout('damage')} testID="field-damage" />
            </ListSection>
            <ListSection header="Why It Is on the List" footer="It counts on the company's record. Companies never see this.">
              <View style={styles.reasons}>
                {REASONS.map((r) => (
                  <Chip key={r} label={REASON_LABELS[r]} on={(value.reasons ?? []).includes(r)} onPress={() => toggleReason(r)} testID={`reason-${r}`} />
                ))}
              </View>
            </ListSection>

            {customFields.length > 0 ? (
              <ListSection header="More">
                <ExtraFields fields={customFields} value={value.extra} onChange={(extra, typing) => set({ extra }, typing)} />
              </ListSection>
            ) : null}

          </View>
        ) : null}
      </View>
      {children}

      <MaterialSheet
        value={value.material ?? null}
        visible={about === 'material'}
        onClose={() => setAbout(null)}
        onSave={(next) => set(withMaterial(value, next))}
        onPhoto={onMaterialPhoto}
      />
      <DamageSheet jobId={jobId} value={value.damage ?? null} month={job?.supervisionMonth ?? null} visible={about === 'damage'} onClose={() => setAbout(null)} onSave={(damage) => set({ damage })} />
      <OptionPicker
        visible={picker === 'room'}
        title="Location"
        options={options.roomOptions}
        value={value.locationId || null}
        onSelect={(locationId) => set({ locationId })}
        onClose={() => setPicker(null)}
        add={{
          noun: 'Location',
          // A new one goes on the same floor as the location the item is in now.
          onAdd: (name) => data.addLocation(jobId, name, locations.find((l) => l.id === value.locationId)?.floor ?? null),
        }}
      />
      <OptionPicker
        visible={picker === 'assignee'}
        title="Assigned To"
        options={options.assigneeOptions}
        value={assigneeKey(value)}
        onSelect={(key) => {
          setFilled(false);
          // Someone on the team: it goes on their My Items, and off any company's visit.
          if (personOfKey(key)) {
            set({ ...assigneeFields(key), visitId: null });
            return;
          }
          // A company: the trade follows it; one not on the job yet joins it, for its usual trade.
          const companyId = key;
          set({ companyId, assignedTo: null, tradeId: options.tradeFor(companyId, value.tradeId), ...(companyId !== value.companyId ? { visitId: null } : {}) });
          const usual = companies.find((c) => c.id === companyId)?.defaultTradeId;
          if (usual && !options.jobCompanies.some((jc) => jc.companyId === companyId)) void data.addCompanyToJob(jobId, companyId, usual).catch(() => undefined);
        }}
        onClose={() => setPicker(null)}
        footer="A company gets it on its list. Someone on your team gets it on their My Items."
        add={{
          noun: 'Company',
          onAdd: async (name) => {
            setNewCompany(name);
            setPicker(null);
            afterSheets(() => setPicker('trade'));
            return null;
          },
        }}
      />
      <OptionPicker
        visible={picker === 'trade'}
        title={`Trade for ${newCompany}`}
        options={[...trades].sort((a, b) => a.sortOrder - b.sortOrder).map((t) => ({ value: t.id, label: t.name }))}
        value={value.tradeId}
        onSelect={(tradeId) => {
          void (async () => {
            try {
              const companyId = await data.addCompany({ name: newCompany, defaultTradeId: tradeId });
              await data.addCompanyToJob(jobId, companyId, tradeId).catch(() => undefined);
              set({ companyId, assignedTo: null, tradeId, visitId: null });
              setFilled(false);
            } catch (e) {
              feedback.toast({ message: e instanceof Error && e.message ? e.message : 'The company was not added. Try again.' });
            }
          })();
        }}
        onClose={() => setPicker(null)}
        footer={`What ${newCompany || 'the company'} does. It is kept with the company for every job.`}
        add={addTrade}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: layout.margin, padding: 14, backgroundColor: colors.cell, borderWidth: layout.hairline, borderColor: colors.border, flexDirection: 'row', gap: 12 },
  photoColumn: { width: 72, gap: 4 },
  noPhoto: { width: 72, height: 72, borderWidth: 1.25, borderStyle: 'dashed', borderColor: colors.quiet, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 4, bottom: 4, minWidth: 24, height: 18, paddingHorizontal: 5, backgroundColor: 'rgba(19, 32, 40, 0.78)', alignItems: 'center', justifyContent: 'center' },
  addPhoto: { height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  textColumn: { flex: 1, minWidth: 0, gap: 0, paddingTop: 2 },
  fieldName: { marginBottom: 6 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 10, backgroundColor: colors.cell },
  suggestionsHeading: { marginHorizontal: layout.margin + 4, marginTop: 14, marginBottom: -2 },
  title: { ...fieldFont('title2'), minHeight: 28, padding: 0, color: colors.label, outlineWidth: 0 },
  titleProblem: { color: colors.destructive },
  rule: { height: 0, borderBottomWidth: layout.fine, borderBottomColor: colors.separator, marginTop: 10, marginBottom: 9 },
  description: { ...typeScale.callout, minHeight: 48, padding: 0, color: colors.label, textAlignVertical: 'top', outlineWidth: 0 },
  note: { marginHorizontal: layout.margin + 4, marginTop: 8 },
  usual: { marginHorizontal: layout.margin + 4, marginTop: -8, marginBottom: 16 },
  suggestions: { marginHorizontal: layout.margin, marginTop: 8, borderWidth: layout.hairline, borderColor: colors.borderStrong, backgroundColor: colors.cell, overflow: 'hidden' },
  suggestion: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, backgroundColor: colors.cell },
  suggestionRule: { borderTopWidth: layout.fine, borderTopColor: colors.separator },
  suggestionHint: { maxWidth: '55%' },
  section: { marginTop: 14 },
  fillIn: { alignSelf: 'flex-start', height: 38, flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6, marginHorizontal: layout.margin + 4 },
  kind: { padding: 8, backgroundColor: colors.cell },
});
