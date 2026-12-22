// Damages: everything on the job marked as damage, by who is responsible, with what each back charge
// comes to. Back Charge makes the page to send: each one's photo, what happened, the day it was
// written down and by whom, and what the amount is made of. Only our own team sees any of it.

import { backCharge, backChargePrintout, damageGroups, footerText, itemNumberLabel, moneyText, type DamageGroup, type Item, type Photo, type PrintPhoto, type Printout } from '@punch/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { colors, layout } from '@/constants/theme';
import { useData, useLooksOnly } from '@/data/api';
import { DocPreview } from '@/export/DocPreview';
import { makePdf, printFonts, printPhoto, sharePdf } from '@/export/printing';
import { dayOf, EmptyState, haptic, ListRow, ListSection, Page, Sheet, SheetScroll, Text, useFeedback } from '@/ui';

const ON_THE_PHONE = Platform.OS !== 'web';

export default function DamagesScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const data = useData();
  const feedback = useFeedback();
  const looks = useLooksOnly();
  const job = data.useJobs().find((j) => j.id === jobId);
  const items = data.useItems(jobId);
  const photos = data.usePhotos(jobId);
  const locations = data.useLocations(jobId);
  const companies = data.useCompanies();
  const people = data.usePeople();
  const org = data.useOrg();
  // The day each was first marked as damage, and by whom: the start of its paper trail.
  const activity = data.useActivity(jobId);
  const loggedOf = (item: Item) => {
    const first = activity.filter((a) => a.itemId === item.id && a.field === 'damage').sort((a, b) => a.at.localeCompare(b.at))[0];
    return { at: first?.at ?? item.createdAt, by: people.find((p) => p.id === (first ? first.personId : item.createdBy))?.name ?? '' };
  };
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ printout: Printout; fontCss: string } | null>(null);
  const month = job?.supervisionMonth ?? null;
  const groups = looks ? [] : damageGroups(items, month);
  const nameOf = (id: string | null) => (id ? (companies.find((c) => c.id === id)?.name ?? 'A company') : 'Not Known Yet');
  const room = (id: string) => locations.find((l) => l.id === id)?.label ?? '';
  const total = groups.reduce((n, g) => n + g.total, 0);

  async function send(g: DamageGroup) {
    if (busy) return;
    haptic.tap();
    setBusy(true);
    try {
      const pictures = new Map<string, PrintPhoto>();
      for (const i of g.items) {
        const p: Photo | undefined = photos.find((x) => x.itemId === i.id && !x.done && x.uri !== '');
        if (!p) continue;
        try {
          pictures.set(i.id, { src: await printPhoto(p.uri), width: p.width, height: p.height, marks: p.marks });
        } catch {
          // That photo is left off; the rest still prints.
        }
      }
      const settings = { job: { name: job?.name ?? 'Job', address: job?.address ?? '' }, builder: org.name, logo: org.logo, date: new Date(), photo: pictures.size > 0 ? (id: string) => pictures.get(id) : undefined };
      const lines = g.items.map((item) => ({ item, room: room(item.locationId), logged: loggedOf(item) }));
      const printout = backChargePrintout(nameOf(g.companyId), lines, month, settings);
      if (!ON_THE_PHONE) setPreview({ printout, fontCss: await printFonts() });
      else await sharePdf(await makePdf(printout, footerText(printout, settings)), printout.title);
    } catch {
      haptic.warning();
      feedback.toast({ message: 'The back charge did not come out. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Damages" backLabel={job?.name} subtitle={groups.length > 0 ? `${moneyText(total)} in all` : undefined} tab={{ active: 'jobs', jobId }}>
      {groups.length === 0 ? (
        <EmptyState icon="exclamationmark.circle.fill" title="No Damage" message={looks ? 'Only the team that works the job sees this.' : 'When something is damaged, take its photo, then set Damage under Details on the item.'} />
      ) : null}
      {groups.some((g) => g.needsRate) ? (
        <ListSection footer="Our time and lost days are left out until then.">
          <ListRow title="Set What a Month of Supervision Costs" icon="slider" tone="tint" onPress={() => router.push({ pathname: '/jobs/[jobId]/setup', params: { jobId } })} testID="damages-rate" />
        </ListSection>
      ) : null}
      {groups.map((g) => (
        <ListSection key={g.companyId ?? 'none'} header={nameOf(g.companyId)} headerRight={<Text variant="label" weight="600" tabular testID={`damages-total-${g.companyId ?? 'none'}`}>{moneyText(g.total)}</Text>}>
          {g.items.map((i) => (
            <ListRow
              key={i.id}
              title={i.title || 'A draft'}
              subtitle={[`Item ${itemNumberLabel(i)}`, room(i.locationId), dayOf(loggedOf(i).at)].filter(Boolean).join(' · ')}
              value={moneyText(backCharge(i.damage!, month).total)}
              accessory="chevron"
              onPress={() => router.push({ pathname: '/jobs/[jobId]/items/[itemId]', params: { jobId, itemId: i.id } })}
              testID={`damage-${i.id}`}
            />
          ))}
          {g.companyId ? <ListRow title="Make the Back Charge" icon="doc" tone="tint" disabled={busy} onPress={() => void send(g)} testID={`back-charge-${g.companyId}`} /> : null}
        </ListSection>
      ))}
      <Sheet visible={!!preview} onClose={() => setPreview(null)} title="Back Charge" right={{ label: 'Done', variant: 'prominent', onPress: () => setPreview(null), testID: 'back-charge-done' }} testID="back-charge-sheet">
        <SheetScroll>
          {preview ? <DocPreview printout={preview.printout} fontCss={preview.fontCss} /> : null}
          <Text variant="footnote" color={colors.secondary} align="center" style={styles.note}>
            On the iPhone this opens as a PDF, ready to send by email or text.
          </Text>
        </SheetScroll>
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({ note: { marginHorizontal: layout.inset, marginBottom: 24 } });
