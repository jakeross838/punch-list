// One item, everything about it in one calm place, Site Office style, and every part of it changes
// right where it is: retype the title, tick Ready, pick another location, mark up a photo. Each
// change saves as it is made. Up front: the photo, the status and who it is assigned to, then the
// title, the location, Assigned To and Ready; the type, the order, Priority and the added fields wait under
// Details. The checklist, the comments and the history follow. Complete is the big button along the
// bottom. Only your own team marks items complete, and removing never deletes. A draft says what it
// still needs (or that Claude is filling it in from the photo) and steps to the next one, for
// checking them sitting down after a walk: Next puts a draft that has everything it needs on the
// lists. Opened from the camera on a walk, Done goes back to the camera. A draft whose photo is of
// something already on the list can put the photo on that item instead. More makes it a priority or
// copies it; Copy to Another Company makes the same item, photos and all, for someone else, so work
// that takes three companies is three items, one on each one's list. New Item From Photo marks the
// same photo up again for other work it shows. What Comes Next lists the work that waits on this item
// and adds the next step, which becomes ready when this one is complete. Part Done, beside Complete,
// splits off what is finished.

import {
  assigneeFields,
  assigneeKey,
  checkItem,
  commentAuthor,
  companyDaysText,
  complete,
  copyFor,
  featureOn,
  freedWork,
  freesText,
  hoursText,
  itemComments,
  itemNumberLabel,
  kindText,
  missingText,
  openForText,
  remove,
  reopen,
  restore,
  RuleError,
  sortItems,
  tidyItem,
  tradeRanks,
  whatFollows,
  type Item,
  type ItemFields,
  type Mark,
  type Photo,
} from '@punch/core';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ActivityRow, useActivityLines } from '@/components/ActivityRow';
import { Checklist } from '@/components/Checklist';
import { CommentThread } from '@/components/Comments';
import { draftFill, isFilling, useDraftFill } from '@/components/draftFill';
import { DoneCheckLine } from '@/components/DoneCheck';
import { ItemEditor, type EditorSet } from '@/components/ItemEditor';
import { itemStatus } from '@/components/ItemRow';
import { blankDraft, EDITABLE, fieldsOf, sameValue, useFormOptions, type ItemDraft } from '@/components/ItemForm';
import { MarkupEditor } from '@/components/MarkupEditor';
import { NextStepSheet } from '@/components/NextStepSheet';
import { PartDoneSheet } from '@/components/PartDoneSheet';
import type { Picture } from '@/components/cropPicture';
import { useFillIn } from '@/components/useFillIn';
import { useRelease } from '@/components/useItemActions';
import { colors, layout } from '@/constants/theme';
import { useData, useLooksOnly } from '@/data/api';
import { capture } from '@/data/capture';
import { clipboard } from '@/data/clipboard';
import { noteOpened, setStar, useStarred } from '@/data/stars';
import { useHolds } from '@/data/view';
import {
  useSaveOnLeave,
  afterSheets,
  Banner,
  croppedHeight,
  dayOf,
  EmptyState,
  Eyebrow,
  haptic,
  Icon,
  ListRow,
  ListSection,
  OptionPicker,
  Page,
  PhotoView,
  PhotoViewer,
  Pill,
  shortDate,
  Text,
  Touchable,
  useFeedback,
  whenOf,
  type BarButton,
  type BarMenu,
  type IconName,
  type Option,
} from '@/ui';

/** History shows the newest few; Show All has the rest. */
const HISTORY_SHOWN = 6;

export default function ItemScreen() {
  const { jobId, itemId, from } = useLocalSearchParams<{ jobId: string; itemId: string; from?: string }>();
  const item = useData()
    .useItems(jobId)
    .find((i) => i.id === itemId);
  if (!item) {
    return (
      <Page title="Item" eyebrow="Not on this job">
        <EmptyState icon="exclamationmark.circle.fill" title="Item Not Found" message="This item is not on this job." />
      </Page>
    );
  }
  return <ItemDetail key={item.id} jobId={jobId} item={item} from={from === 'unfinished' || from === 'camera' ? from : null} />;
}

const draftOf = (item: Item): ItemDraft => ({ ...fieldsOf(item), locationId: item.locationId });

/**
 * The item as the form shows it, saved as it changes. Typing stays on the phone until the field is
 * left. A change that breaks a rule (a blank title, say) waits on screen, with the rule under it,
 * until it is put right.
 */
function useLiveItem(item: Item) {
  const data = useData();
  const feedback = useFeedback();
  const [typed, setTyped] = useState<Partial<ItemDraft>>({});
  const [held, setHeld] = useState<Partial<ItemDraft>>({});
  const [pending, setPending] = useState<{ patch: Partial<ItemDraft>; since: string } | null>(null);

  // A save shows straight away, and stops once the item comes back changed: from then on the
  // item itself is the truth, including anything another phone changed.
  const saving = pending && pending.since === item.updatedAt ? pending : null;
  if (pending && !saving) setPending(null);

  const base = draftOf(item);
  const committed: ItemDraft = { ...base, ...saving?.patch, ...held };
  const value: ItemDraft = { ...committed, ...typed };
  const problems = checkItem(tidyItem(committed));

  const set: EditorSet = (patch, typing) => {
    // Someone is filling in this draft themselves: Claude leaves it to them.
    if (item.unfinished && Object.keys(patch).length > 0) draftFill.touch(item.id);
    if (typing) {
      setTyped((t) => ({ ...t, ...patch }));
      return;
    }
    // A new company takes the item off any visit it was on: a visit belongs to one company.
    const move = 'companyId' in patch && patch.companyId !== value.companyId && value.visitId ? { visitId: null } : {};
    const next = tidyItem({ ...value, ...patch, ...move });
    const changes: Partial<ItemDraft> = {};
    for (const k of EDITABLE) if (!sameValue(next[k], base[k])) Object.assign(changes, { [k]: next[k] });
    setTyped({});
    if (checkItem(next).length > 0) {
      setHeld(changes);
      haptic.warning();
      return;
    }
    setHeld({});
    if (Object.keys(changes).length === 0) return;
    setPending({ patch: changes, since: item.updatedAt });
    data.updateItem(item.id, changes).catch((e: unknown) => {
      setPending(null);
      haptic.warning();
      feedback.toast({ message: e instanceof RuleError ? e.message : 'That did not save. Try again.' });
    });
  };

  // Back or a swipe back can take the screen away before the field being typed in hears it was
  // left: what was typed is kept, when the item allows it.
  useSaveOnLeave(() => {
    if (Object.keys(typed).length === 0) return;
    const next = tidyItem(value);
    if (checkItem(next).length > 0) return;
    const changes: Partial<ItemDraft> = {};
    for (const k of EDITABLE) if (!sameValue(next[k], base[k])) Object.assign(changes, { [k]: next[k] });
    if (Object.keys(changes).length > 0) data.updateItem(item.id, changes).catch(() => undefined);
  });

  return {
    value,
    set,
    /** Saves anything still being typed, before the item changes some other way. */
    flush: () => {
      if (Object.keys(typed).length > 0) set({});
    },
    problem: (field: keyof ItemDraft) => problems.find((p) => p.field === field)?.message,
  };
}

function ItemDetail({ jobId, item, from }: { jobId: string; item: Item; from: 'unfinished' | 'camera' | null }) {
  const data = useData();
  const feedback = useFeedback();
  const { width: screenWidth } = useWindowDimensions();
  const me = data.useMe();
  // View Only looks and comments: the item as it is, with its comments open to them.
  const looks = useLooksOnly();
  const items = data.useItems(jobId);
  const trades = data.useTrades();
  const photos = data.usePhotos(jobId).filter((p) => p.itemId === item.id);
  const room = data.useLocations(jobId).find((l) => l.id === item.locationId);
  const companies = data.useCompanies();
  const company = companies.find((c) => c.id === item.companyId);
  const live = useLiveItem(item);
  const release = useRelease(jobId);
  const filler = useFillIn(jobId);
  const fill = useDraftFill();
  const filling = item.unfinished && isFilling(fill, item.id);
  const people = data.usePeople();
  // Someone on the team it is assigned to, when it is not a company's.
  const person = !item.companyId && item.assignedTo ? people.find((p) => p.id === item.assignedTo) : undefined;
  const holds = useHolds(jobId);
  // Pin on the Plan shows once the job has a plan.
  const hasPlans = data.usePlans(jobId).length > 0;
  const starredIds = useStarred();
  // Opened: it goes to the top of Recent.
  useEffect(() => {
    noteOpened(item.id, jobId);
  }, [item.id, jobId]);
  const history = useActivityLines(jobId, item.id);
  const thread = itemComments(data.useComments(jobId), item.id);
  const [allHistory, setAllHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showComments, setShowComments] = useState(false);
  // An item the company says is done opens on its newest done photo.
  const [shown, setShown] = useState(() => {
    if (!item.markedDoneAt) return 0;
    const last = photos.map((p) => p.done).lastIndexOf(true);
    return last < 0 ? 0 : last;
  });
  // A photo just added shows at once.
  const [photoCount, setPhotoCount] = useState(photos.length);
  if (photos.length !== photoCount) {
    setPhotoCount(photos.length);
    if (photos.length > photoCount) setShown(photos.length - 1);
  }
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [marking, setMarking] = useState<Photo | null>(null);
  // The same photo, clean, being marked up for another item.
  const [reusing, setReusing] = useState<Photo | null>(null);
  const [nextStep, setNextStep] = useState(false);
  const [partDone, setPartDone] = useState(false);
  const [moving, setMoving] = useState(false);
  // Copy to Another Company: who gets the copy.
  const [copyingTo, setCopyingTo] = useState(false);
  const options = useFormOptions(jobId, item.locationId);
  // What comes after it: the open items that wait on this one.
  const follows = item.status === 'open' ? whatFollows(item.id, items) : [];
  const holdsUp = item.status === 'open' ? freesText(freedWork(items).get(item.id) ?? { items: 0, hours: 0 }) : '';
  const listed = item.status === 'open' && !item.unfinished;
  const fromCamera = from === 'camera';

  const photo: Photo | undefined = photos[Math.min(shown, photos.length - 1)];
  const photoWidth = Math.min(screenWidth, 600) - layout.margin * 2;
  // Tall photos are cropped here to keep the item readable, but not so much that their marks are
  // cut off; tap for the whole photo.
  const photoHeight = photo ? croppedHeight(photo, photoWidth, 300, 420) : 0;

  // Filling in after a walk: the drafts in number order, and the next one after this.
  const unfinished = sortItems(items.filter((i) => i.unfinished && i.status === 'open' && i.id !== item.id));
  const nextUnfinished = unfinished.find((i) => (i.number ?? 0) > (item.number ?? 0)) ?? unfinished[0];
  const stepping = !fromCamera && (item.unfinished || from === 'unfinished');

  // A draft whose photo belongs on an item already on the list here: the photo can go there instead.
  const targets: Option[] =
    item.unfinished && item.status === 'open' && photos.length > 0
      ? sortItems(
          items.filter((i) => i.locationId === item.locationId && i.status === 'open' && !i.unfinished && i.id !== item.id),
          tradeRanks(trades),
        ).map((i) => ({
          value: i.id,
          label: i.title,
          hint: `Item ${itemNumberLabel(i)}`,
        }))
      : [];

  async function setStatus(change: (f: ItemFields) => ItemFields): Promise<boolean> {
    live.flush();
    try {
      const next = change(fieldsOf(item));
      // Complete answers the company's done; Undo, from the item as it was, puts it back.
      await data.updateItem(item.id, { status: next.status, completedBy: next.completedBy, completedAt: next.completedAt, markedDoneAt: next.markedDoneAt ?? null });
      return true;
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof RuleError ? e.message : 'That did not save. Try again.' });
      return false;
    }
  }

  async function markComplete() {
    const ok = await setStatus((f) => {
      if (!me) throw new RuleError('Sign in to mark items complete');
      return complete(f, me);
    });
    if (ok) {
      haptic.success();
      release(item, () => void setStatus(reopen));
    }
  }

  async function removeItem() {
    if (!(await setStatus(remove))) return;
    haptic.heavy();
    capture.forget(item.id);
    router.back();
    feedback.toast({
      message: `Removed ${item.title || 'the item'}`,
      action: { label: 'Undo', onPress: () => void data.updateItem(item.id, restore({ ...fieldsOf(item), status: 'removed' })) },
    });
  }

  /** The draft's photos go on that item instead, and the draft comes off the list (it stays in the history). */
  async function moveTo(target: Item) {
    draftFill.touch(item.id);
    await data.addPhotos(photos.map((p) => ({ jobId, itemId: target.id, uri: p.uri, width: p.width, height: p.height, marks: p.marks })));
    await data.updateItem(item.id, { status: 'removed' });
    capture.forget(item.id);
    haptic.success();
    const message = `Added the photo to ${target.title || `item ${itemNumberLabel(target)}`}`;
    if (stepping && nextUnfinished) router.replace({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: nextUnfinished.id, from: 'unfinished' } });
    else router.back();
    feedback.toast({ message });
  }

  /** Add Photo, or Done Photo: a photo of the finished work. material: of its material, on site. */
  function addPhoto(done = false, material = false) {
    live.flush();
    capture.start({ jobId, roomId: item.locationId, itemId: item.id, done, material });
    // From the walk, the camera is right behind this screen: back to it for the photo.
    if (fromCamera) router.back();
    else router.push({ pathname: '/jobs/[jobId]/capture', params: { jobId } });
  }

  function saveMarks(marks: Mark[], picture?: Picture) {
    if (!marking) return;
    haptic.success();
    // A cropped photo takes the place of the one it was made from; the one before is kept, removed.
    if (picture) void data.replacePhoto(marking.id, { ...picture, marks });
    else void data.updatePhoto(marking.id, { marks });
    setMarking(null);
  }

  /** The photo shown comes off the item. It is kept, so Undo puts it back. */
  function removePhoto() {
    const gone = photo;
    if (!gone) return;
    feedback.actionSheet({
      message: item.companyId ? "It comes off the item and the company's page." : 'It comes off the item.',
      actions: [
        {
          label: 'Remove Photo',
          destructive: true,
          onPress: () => {
            haptic.heavy();
            void data.updatePhoto(gone.id, { removed: true });
            setShown((n) => Math.max(0, Math.min(n, photos.length - 2)));
            feedback.toast({ message: 'Photo removed', action: { label: 'Undo', onPress: () => void data.updatePhoto(gone.id, { removed: false }) } });
          },
        },
      ],
    });
  }

  /** The photo without its marks, marked up again, as a new item in the same location to fill in. */
  async function newFromPhoto(marks: Mark[], picture?: Picture) {
    const from = reusing;
    if (!from) return;
    setReusing(null);
    try {
      const { locationId, ...fields } = { ...blankDraft(item.locationId), unfinished: true };
      const id = await data.createItem({ ...fields, jobId, locationId, source: 'walk' });
      await data.addPhotos([{ jobId, itemId: id, uri: picture?.uri ?? from.uri, width: picture?.width ?? from.width, height: picture?.height ?? from.height, marks }]);
      haptic.success();
      router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: id, ...(fromCamera ? { from: 'camera' } : {}) } });
    } catch {
      haptic.warning();
      feedback.toast({ message: 'The new item was not made. Try again.' });
    }
  }

  /**
   * What someone thinks of what Claude wrote. Right: it stops saying so. Not right: what Claude wrote
   * comes off, to write by hand, and the item is a draft again if Claude had put it on the list.
   */
  function judge(right: boolean) {
    const f = item.filled;
    if (!f) return;
    haptic.selection();
    if (right) {
      void data.updateItem(item.id, { filled: { ...f, checked: true } });
      return;
    }
    draftFill.touch(item.id);
    const was = { title: item.title, description: item.description, companyId: item.companyId, tradeId: item.tradeId, unfinished: item.unfinished, filled: f };
    const theirs = item.companyId !== null && companyName === f.company;
    void data.updateItem(item.id, {
      ...(item.title.toLowerCase() === f.title.toLowerCase() ? { title: '', description: '' } : {}),
      ...(theirs ? { companyId: null, tradeId: null } : {}),
      unfinished: true,
      filled: { ...f, wrong: true },
    });
    feedback.toast({ message: 'Cleared, to fill in by hand', action: { label: 'Undo', onPress: () => void data.updateItem(item.id, was) } });
  }

  function goNext() {
    // Checked over: saving tidies the draft, which puts it on the lists once it has everything.
    live.set({});
    if (!fromCamera && nextUnfinished) router.replace({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: nextUnfinished.id, from: 'unfinished' } });
    else router.back();
  }

  /**
   * The same item for someone else: another company, or someone on the team. Its photos go with
   * it, marks and all, each as the copy's own picture; a photo of the finished work stays behind.
   */
  async function copyTo(key: string) {
    live.flush();
    const to = assigneeFields(key);
    const name = options.assigneeName(to) ?? 'them';
    try {
      const fields = copyFor(item, { ...to, tradeId: to.companyId ? options.tradeFor(to.companyId, null) : null });
      const id = await data.createItem({ ...fields, jobId, locationId: item.locationId, source: 'copy' });
      // A company not on the job yet joins it, for its usual trade, as it does when an item is assigned to it.
      const usual = to.companyId ? companies.find((c) => c.id === to.companyId)?.defaultTradeId : null;
      if (to.companyId && usual && !options.jobCompanies.some((jc) => jc.companyId === to.companyId)) void data.addCompanyToJob(jobId, to.companyId, usual).catch(() => undefined);
      // Only pictures that are on this phone can be copied.
      const pictures = photos.filter((p) => !p.removed && !p.done && p.uri !== '');
      let photosCame = true;
      if (pictures.length > 0) {
        try {
          await data.addPhotos(pictures.map((p) => ({ jobId, itemId: id, uri: p.uri, width: p.width, height: p.height, marks: p.marks, description: p.description, material: p.material })));
        } catch {
          photosCame = false;
        }
      }
      haptic.success();
      feedback.toast({ message: photosCame ? `Copied to ${name}. They have it as their own item.` : `Copied to ${name}, without its photos. Add them on the copy.` });
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'It was not copied. Try again.' });
    }
  }

  const who = people.find((p) => p.id === item.completedBy)?.name ?? 'Someone';
  const companyName = companies.find((c) => c.id === item.companyId)?.name;
  function draftDetail() {
    if (filling) return 'Claude is filling it in from the photo.';
    const missing = missingText(live.value);
    if (missing) return `${missing.replace(/^Needs/, 'Add')} to put it on the lists.`;
    return `Check it over, then tap ${stepping && nextUnfinished ? 'Next' : 'Done'} to put it on the lists.`;
  }
  /** Who completed it and when, and how long it was open: the dates keep track on their own. */
  function completeDetail() {
    if (!item.completedAt) return undefined;
    const open = openForText(item.createdAt, item.completedAt);
    return `By ${who} on ${dayOf(item.completedAt)}${open ? `, ${open}` : ''}`;
  }
  const status: { icon: IconName; color: string; line: string; detail?: string } | null =
    item.status === 'complete'
      ? { icon: 'checkmark.circle.fill', color: colors.tint, line: 'Complete', detail: completeDetail() }
      : item.status === 'removed'
        ? { icon: 'trash', color: colors.quiet, line: 'Removed from the list', detail: 'It stays in the history.' }
        : item.unfinished
          ? { icon: 'pencil.tip', color: colors.tint, line: 'Draft', detail: draftDetail() }
          : item.markedDoneAt
            ? {
                icon: 'checkmark.circle.fill',
                color: colors.stone,
                line: `${companyName ?? 'The company'} marked it done on ${dayOf(item.markedDoneAt)}`,
                detail: 'Check it, then tap Complete. Something left? Tap Not Done Yet in the menu.',
              }
            : item.confirmedAt
              ? {
                  icon: 'checkmark',
                  color: colors.ok,
                  line: `Confirmed by ${companyName ?? 'the company'}`,
                  detail: `On ${dayOf(item.confirmedAt)}${featureOn('hours') && item.hours ? `, about ${hoursText(item.hours)}` : ''}. Changing the work takes the confirmation back.`,
                }
              : null;

  const bottom: BarButton[] = looks
    ? []
    : fromCamera
    ? [{ kind: 'button', label: 'Done', icon: 'checkmark', variant: 'prominent', onPress: goNext, testID: 'done-camera' }]
    : stepping
      ? nextUnfinished
        ? [{ kind: 'button', label: `Next (${unfinished.length} more)`, icon: 'chevron.right', variant: 'prominent', onPress: goNext, testID: 'next-unfinished' }]
        : [{ kind: 'button', label: 'Done', icon: 'checkmark', variant: 'prominent', onPress: goNext, testID: 'done-unfinished' }]
      : item.status === 'open'
        ? [
            {
              kind: 'button',
              label: 'Part Done',
              variant: 'plain',
              onPress: () => {
                live.flush();
                setPartDone(true);
              },
              testID: 'part-done',
            },
            { kind: 'button', label: 'Complete', icon: 'checkmark', variant: 'prominent', onPress: () => void markComplete(), testID: 'mark-complete' },
          ]
        : item.status === 'complete'
          ? [{ kind: 'button', label: 'Reopen', icon: 'undo', variant: 'plain', onPress: () => void setStatus(reopen), testID: 'reopen' }]
          : [{ kind: 'button', label: 'Restore to List', icon: 'undo', variant: 'plain', onPress: () => void setStatus(restore), testID: 'restore' }];

  const more: BarMenu = {
    kind: 'menu',
    label: 'More',
    icon: 'ellipsis',
    testID: 'item-more',
    groups: [
      {
        actions: [
          ...(item.status === 'open'
            ? [
                {
                  label: 'Priority',
                  icon: 'bolt' as IconName,
                  checked: !!item.priority,
                  onPress: () => {
                    haptic.selection();
                    void data.updateItem(item.id, { priority: !item.priority });
                  },
                  testID: 'toggle-priority',
                },
                // The company said done, and it is not: back on their list.
                ...(item.markedDoneAt
                  ? [
                      {
                        label: 'Not Done Yet',
                        icon: 'undo' as IconName,
                        onPress: () => {
                          haptic.selection();
                          void data.updateItem(item.id, { markedDoneAt: null });
                          feedback.toast({ message: `Back on ${companyName ? `${companyName}'s` : 'their'} list. Say what is left in a comment.` });
                        },
                        testID: 'not-done-yet',
                      },
                    ]
                  : []),
              ]
            : []),
          ...(item.status === 'open' && hasPlans
            ? [
                {
                  label: item.planId ? 'Move the Pin on the Plan' : 'Pin on the Plan',
                  icon: 'pin' as IconName,
                  onPress: () => router.push({ pathname: '/jobs/[jobId]/plans', params: { jobId, pin: item.id } }),
                  testID: 'pin-on-plan',
                },
              ]
            : []),
          {
            label: starredIds.includes(item.id) ? 'Remove the Star' : 'Star',
            icon: 'star' as IconName,
            checked: starredIds.includes(item.id),
            onPress: () => {
              haptic.selection();
              const on = !starredIds.includes(item.id);
              setStar(item.id, on);
              feedback.toast({ message: on ? 'Starred: it stays at the top of the job' : 'Star taken off' });
            },
            testID: 'toggle-star',
          },
          {
            label: 'Copy',
            icon: 'copy',
            onPress: () => {
              clipboard.set({ jobId, items: [item] });
              haptic.success();
              feedback.toast({ message: 'Copied. Open any location, on any job, and tap Paste.' });
            },
            testID: 'item-copy',
          },
          // Work that takes more than one company: each gets its own item.
          ...(item.status === 'open' && !item.unfinished
            ? [
                {
                  label: 'Copy to Another Company',
                  icon: 'copy' as IconName,
                  onPress: () => setCopyingTo(true),
                  testID: 'item-copy-to',
                },
              ]
            : []),
        ],
      },
      ...(item.status !== 'removed' ? [{ actions: [{ label: 'Remove from List', icon: 'trash' as IconName, destructive: true, onPress: () => void removeItem(), testID: 'remove' }] }] : []),
    ],
  };
  // View Only stars it, and that is all.
  const menu: BarMenu = looks ? { ...more, groups: [{ actions: more.groups.flatMap((g) => g.actions).filter((a) => a.testID === 'toggle-star') }] } : more;
  const st = itemStatus(item, { holds });
  const creator = people.find((p) => p.id === item.createdBy)?.name;
  const addedOn = item.createdAt && !Number.isNaN(new Date(item.createdAt).getTime()) ? dayOf(item.createdAt) : null;
  const added = ['Added', addedOn ? `on ${addedOn}` : null, creator ? `by ${creator}` : null].filter(Boolean).join(' ');

  // Comments and History each fold into one row with the latest in it; a tap opens them.
  const look = { people: new Map(people.map((p) => [p.id, p.name])), companies: new Map(companies.map((c) => [c.id, c.name])) };
  const latest = thread[thread.length - 1];
  const newest = history[0];

  const label = item.number === null ? 'New Item' : `Item ${itemNumberLabel(item)}`;
  return (
    <Page
      title={item.title || label}
      hideHeader
      backLabel={fromCamera ? 'Camera' : room?.label}
      right={[menu]}
      bottom={bottom}
    >
      <View style={styles.head} testID="item-summary">
        <View style={styles.headText}>
          <Eyebrow text={[label, item.unfinished ? 'Draft' : kindText(item)].filter(Boolean).join(' · ')} marker={item.priority && item.status === 'open' ? colors.destructive : undefined} />
          <Text variant="stamp" color={colors.secondary} numberOfLines={1}>
            {added}
          </Text>
        </View>
        <Pill text={st.text} tone={st.tone} />
      </View>
      {photo ? (
        <View style={styles.photoBlock}>
          <Touchable feedback="opacity" onPress={() => setViewing(photo)} accessibilityRole="button" accessibilityLabel="Show the whole photo">
            <PhotoView photo={photo} width={photoWidth} height={photoHeight} testID="item-photo" />
          </Touchable>
          {photos.length > 1 ? (
            <View style={styles.count} pointerEvents="none">
              <Text variant="stamp" color={colors.onBar}>
                {Math.min(shown, photos.length - 1) + 1} of {photos.length}
              </Text>
            </View>
          ) : null}
          {photo.done ? (
            <View style={styles.doneTag} pointerEvents="none" testID="item-photo-done">
              <Text variant="stamp" color={colors.onBar}>
                Done Photo
              </Text>
            </View>
          ) : photo.material ? (
            <View style={styles.doneTag} pointerEvents="none" testID="item-photo-material">
              <Text variant="stamp" color={colors.onBar}>
                Material on Site
              </Text>
            </View>
          ) : null}
        </View>
      ) : looks ? null : (
        <Touchable feedback="opacity" onPress={() => addPhoto()} accessibilityRole="button" testID="add-photo" style={styles.noPhoto}>
          <Icon name="camera" size={22} color={colors.secondary} />
          <Text variant="label" color={colors.tint}>
            Add a Photo
          </Text>
        </Touchable>
      )}
      {photos.length > 1 ? (
        <View style={styles.thumbs}>
          {photos.map((p, i) => (
            <Touchable
              key={p.id}
              feedback="opacity"
              onPress={() => setShown(i)}
              accessibilityRole="button"
              accessibilityLabel={`Photo ${i + 1}${p.done ? ', a done photo' : p.material ? ', the material on site' : ''}`}
              style={[styles.thumb, i === shown ? styles.thumbOn : null]}
            >
              <PhotoView photo={p} width={44} height={44} />
              {p.done ? (
                <View style={styles.thumbDone} pointerEvents="none">
                  <Icon name="checkmark" size={9} color={colors.onBar} weight="bold" />
                </View>
              ) : null}
            </Touchable>
          ))}
        </View>
      ) : null}
      {photo && !looks ? (
        <View style={styles.photoActions}>
          <Touchable feedback="opacity" onPress={() => setMarking(photo)} accessibilityRole="button" accessibilityLabel={photo.marks.length > 0 ? 'Edit Marks' : 'Mark Up'} testID="mark-up" style={styles.photoAction}>
            <Icon name="pencil.tip" size={14} color={colors.label} />
            <Text variant="button" color={colors.label}>
              {photo.marks.length > 0 ? 'Edit Marks' : 'Mark Up'}
            </Text>
          </Touchable>
          <Touchable feedback="opacity" onPress={() => addPhoto()} accessibilityRole="button" accessibilityLabel="Add Photo" testID="add-photo" style={styles.photoAction}>
            <Icon name="plus" size={14} color={colors.label} weight="medium" />
            <Text variant="button" color={colors.label}>
              Add Photo
            </Text>
          </Touchable>
          {item.status === 'open' && !item.unfinished ? (
            <Touchable feedback="opacity" onPress={() => addPhoto(true)} accessibilityRole="button" accessibilityLabel="Done Photo" testID="add-done-photo" style={styles.photoAction}>
              <Icon name="checkmark" size={14} color={colors.label} weight="medium" />
              <Text variant="button" color={colors.label}>
                Done Photo
              </Text>
            </Touchable>
          ) : null}
          {item.status === 'open' && photo.uri !== '' ? (
            <Touchable
              feedback="opacity"
              onPress={() => {
                live.flush();
                setReusing(photo);
              }}
              accessibilityRole="button"
              accessibilityLabel="Use this photo for another item"
              testID="photo-new-item"
              style={styles.photoAction}
            >
              <Icon name="copy" size={14} color={colors.label} />
              <Text variant="button" color={colors.label}>
                New Item From Photo
              </Text>
            </Touchable>
          ) : null}
          <Touchable feedback="opacity" onPress={removePhoto} accessibilityRole="button" accessibilityLabel="Remove Photo" testID="remove-photo" style={styles.photoAction}>
            <Icon name="trash" size={15} color={colors.destructive} />
            <Text variant="button" color={colors.destructive}>
              Remove
            </Text>
          </Touchable>
        </View>
      ) : null}

      {status ? (
        <View testID="item-status">
          <Banner>{status.detail ? `${status.line}. ${status.detail}` : status.line}</Banner>
        </View>
      ) : null}
      {item.filled && !looks && !filling && item.status === 'open' && (item.unfinished || item.filled.finished) && !item.filled.checked && !item.filled.wrong ? (
        <View style={styles.claude} testID="claude-filled">
          <Text variant="subheadline" color={colors.secondary} style={{ flex: 1 }}>
            {item.filled.finished ? 'Claude added this by itself.' : item.filled.marked ? 'Claude marked the photo and filled this in.' : 'Claude filled this in from the photo.'}
          </Text>
          {item.filled.finished ? (
            <Touchable feedback="opacity" onPress={() => judge(true)} accessibilityRole="button" testID="claude-right" style={styles.photoAction}>
              <Text variant="button" color={colors.label}>
                Looks Right
              </Text>
            </Touchable>
          ) : null}
          <Touchable feedback="opacity" onPress={() => judge(false)} accessibilityRole="button" testID="claude-wrong" style={styles.photoAction}>
            <Text variant="button" color={colors.label}>
              Not Right
            </Text>
          </Touchable>
        </View>
      ) : null}
      <DoneCheckLine item={item} photos={photos} location={room?.label ?? ''} />

      <View style={styles.editor}>
        <ItemEditor
          jobId={jobId}
          itemId={item.id}
          value={live.value}
          set={live.set}
          problem={live.problem}
          showReady={item.status === 'open'}
          locked={looks}
          fillIn={!looks && filler.can && photo && !filling ? { busy: filler.busy, onPress: () => void filler.fillIn(photo, live.value, (patch) => live.set(patch), (marks) => void data.markBarePhoto(item.id, marks)) } : undefined}
          onTwin={!looks && item.unfinished && item.status === 'open' && photos.length > 0 ? { label: 'Add the photo to it instead.', onPress: (twin) => void moveTo(twin) } : undefined}
          askClaude={!looks && item.unfinished && item.status === 'open'}
          holdsUp={holdsUp || undefined}
          onMaterialPhoto={looks || item.status !== 'open' ? undefined : () => afterSheets(() => addPhoto(false, true))}
          photoUri={photo?.uri ?? null}
        >
          {targets.length > 0 && !looks ? (
            <ListSection footer="The photo goes on that item, and this draft comes off the list.">
              <ListRow title={`Add to an Item in ${room?.label ?? 'This Location'}`} icon="plus" accessory="chevron" onPress={() => setMoving(true)} testID="add-to-item" />
            </ListSection>
          ) : null}
          {company && !item.unfinished && item.status !== 'removed' ? (
            <ListSection header={`Confirmed by ${company.name}`} footer={item.confirmedAt || item.companyStart ? undefined : 'They confirm it on their page, with their days and how long it takes.'} testID="company-confirmed">
              {(
                [
                  ['The Work', item.confirmedAt ? `Confirmed ${dayOf(item.confirmedAt)}` : null, 'confirmed-work'],
                  ['Their Days', companyDaysText(item, shortDate) || null, 'confirmed-days'],
                  ['Time It Takes', item.confirmedAt && item.hours ? hoursText(item.hours) : null, 'confirmed-time'],
                ] as const
              ).map(([title, said, testID]) => (
                <ListRow
                  key={title}
                  title={title}
                  field
                  value={said ?? 'Not Yet'}
                  valueColor={said ? colors.ok : colors.quiet}
                  right={said ? <Icon name="checkmark" size={14} color={colors.ok} weight="bold" /> : undefined}
                  testID={testID}
                />
              ))}
            </ListSection>
          ) : null}
          {listed && (follows.length > 0 || !looks) ? (
            <ListSection header="What Comes Next" footer={follows.length > 0 ? 'Ready when this one is complete.' : 'Like paint after a drywall repair. It becomes ready by itself when this one is complete.'} testID="what-comes-next">
              {follows.map((f) => (
                <ListRow
                  key={f.id}
                  title={f.title || 'A draft'}
                  subtitle={options.assigneeName(f) ?? 'Not assigned yet'}
                  accessory="chevron"
                  onPress={() => router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: f.id } })}
                  testID={`follows-${f.id}`}
                />
              ))}
              {looks ? null : (
                <ListRow
                  title="Add the Next Step"
                  icon="plus"
                  tone="tint"
                  onPress={() => {
                    live.flush();
                    setNextStep(true);
                  }}
                  testID="add-next-step"
                />
              )}
            </ListSection>
          ) : null}
          {item.status !== 'removed' && (featureOn('checklist') || (item.checklist ?? []).length > 0) ? (
            <View style={styles.checklist}>
              <Checklist value={item.checklist ?? []} onChange={(checklist) => void data.updateItem(item.id, { checklist })} editable={item.status === 'open' && !looks} />
            </View>
          ) : null}
          {item.status !== 'removed' ? (
            <ListSection style={styles.fold}>
              <ListRow
                title="Comments"
                field
                subtitle={latest ? `${commentAuthor(latest, look)}: ${latest.body}` : undefined}
                value={thread.length > 0 ? String(thread.length) : undefined}
                onPress={() => setShowComments((v) => !v)}
                right={<Icon name={showComments ? 'chevron.down' : 'chevron.right'} size={14} color={colors.quiet} weight="medium" />}
                testID="item-comments-row"
              />
            </ListSection>
          ) : null}
          {item.status !== 'removed' && showComments ? (
            <View style={styles.comments}>
              <CommentThread
                comments={thread}
                onPost={(body, internal) => void data.addComment({ jobId, itemId: item.id, companyId: item.companyId, body, internal })}
                hint={company ? `${company.name} sees comments on its next list.` : person ? 'Only your team sees these.' : 'The company sees comments on its next list.'}
                testID="item-comments"
              />
            </View>
          ) : null}
          {newest ? (
            <ListSection style={styles.fold}>
              <ListRow
                title="History"
                field
                subtitle={`${newest.who} ${newest.action}, ${whenOf(newest.at)}`}
                value={history.length > 1 ? `${history.length}` : undefined}
                onPress={() => setShowHistory((v) => !v)}
                right={<Icon name={showHistory ? 'chevron.down' : 'chevron.right'} size={14} color={colors.quiet} weight="medium" />}
                testID="item-history-row"
              />
            </ListSection>
          ) : null}
          {newest && showHistory ? (
            <ListSection testID="item-history">
              {(allHistory ? history : history.slice(0, HISTORY_SHOWN)).map((line, i, list) => (
                <ActivityRow key={line.key} line={line} time={whenOf(line.at)} timeBelow last={i === list.length - 1 && (allHistory || history.length <= HISTORY_SHOWN)} />
              ))}
              {!allHistory && history.length > HISTORY_SHOWN ? (
                <ListRow title={`Show All ${history.length}`} tone="tint" onPress={() => setAllHistory(true)} testID="history-all" />
              ) : null}
            </ListSection>
          ) : null}
        </ItemEditor>
      </View>
      <PhotoViewer photo={viewing} photos={photos} onClose={() => setViewing(null)} />
      <Modal visible={!!marking} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setMarking(null)}>
        {marking ? (
          <>
            <StatusBar style="light" />
            <MarkupEditor shot={marking} retakeLabel="Cancel" doneLabel="Done" onRetake={() => setMarking(null)} onDone={saveMarks} />
          </>
        ) : null}
      </Modal>
      <Modal visible={!!reusing} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setReusing(null)}>
        {reusing ? (
          <>
            <StatusBar style="light" />
            <MarkupEditor shot={{ uri: reusing.uri, width: reusing.width, height: reusing.height, marks: [] }} retakeLabel="Cancel" doneLabel="Next" onRetake={() => setReusing(null)} onDone={(marks, picture) => void newFromPhoto(marks, picture)} />
          </>
        ) : null}
      </Modal>
      <NextStepSheet jobId={jobId} item={item} photos={photos} visible={nextStep} onClose={() => setNextStep(false)} />
      <PartDoneSheet jobId={jobId} item={item} photos={photos} visible={partDone} onClose={() => setPartDone(false)} />
      <OptionPicker
        visible={moving}
        title="Add to an Item"
        options={targets}
        value={null}
        onSelect={(id) => {
          const target = items.find((i) => i.id === id);
          // The picker slides away first.
          if (target) afterSheets(() => void moveTo(target));
        }}
        onClose={() => setMoving(false)}
        footer="The photo goes on the item you pick, and this draft comes off the list."
      />
      <OptionPicker
        visible={copyingTo}
        title="Copy To"
        options={options.assigneeOptions.filter((o) => o.value !== assigneeKey(item))}
        value={null}
        onSelect={(key) => {
          // The picker slides away first.
          afterSheets(() => void copyTo(key));
        }}
        onClose={() => setCopyingTo(false)}
        footer="They get the same item as their own, with its photos. Each one is completed on its own."
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  claude: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginHorizontal: layout.margin, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: layout.inset, paddingTop: 16, paddingBottom: 12 },
  headText: { flex: 1, minWidth: 0, gap: 6 },
  photoBlock: { marginHorizontal: layout.margin },
  count: { position: 'absolute', left: 8, bottom: 8, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: 'rgba(19, 32, 40, 0.78)' },
  // Under the photo, so they never cover its marks.
  photoActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginHorizontal: layout.margin },
  photoAction: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, backgroundColor: colors.cell, borderWidth: 1, borderColor: colors.borderStrong },
  noPhoto: {
    marginHorizontal: layout.margin,
    height: 96,
    borderWidth: 1.25,
    borderStyle: 'dashed',
    borderColor: colors.quiet,
    backgroundColor: colors.cell,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  thumbs: { flexDirection: 'row', gap: 6, marginHorizontal: layout.margin, marginTop: 8 },
  thumb: { padding: 2, borderWidth: 1, borderColor: 'transparent' },
  thumbDone: { position: 'absolute', right: 3, bottom: 3, width: 14, height: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.okFill },
  doneTag: { position: 'absolute', left: 8, top: 8, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: colors.okFill },
  thumbOn: { borderColor: colors.action },
  editor: { marginTop: 14 },
  checklist: { marginTop: -6, marginBottom: 20 },
  fold: { marginBottom: 12 },
  comments: { marginBottom: 22 },
});
