// Damage: who is responsible, what happened, and what it costs: the repair, the hours of our
// supervision it takes up and the days it costs the schedule. The back charge adds up as it is typed.
// Every change is kept in the item's History, so there is a paper trail from the first day.

import { backCharge, moneyText, personOfKey, readCount, readMoney, type Damage } from '@punch/core';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { colors, layout } from '@/constants/theme';
import { useFormOptions } from './ItemForm';
import { haptic, ListLabeledField, ListRow, ListSection, ListSwitchRow, ListTextField, OptionPicker, Sheet, SheetScroll, Text } from '@/ui';

const typed = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function DamageSheet(props: { jobId: string; value: Damage | null; month: number | null; visible: boolean; onClose: () => void; onSave: (next: Damage | null) => void }) {
  return props.visible ? <DamageForm {...props} /> : null;
}

function DamageForm({ jobId, value, month, onClose, onSave }: { jobId: string; value: Damage | null; month: number | null; onClose: () => void; onSave: (next: Damage | null) => void }) {
  const [on, setOn] = useState(true);
  const [companyId, setCompanyId] = useState<string | null>(value?.companyId ?? null);
  const [note, setNote] = useState(value?.note ?? '');
  const [cost, setCost] = useState(typed(value?.cost));
  const [hours, setHours] = useState(typed(value?.hours));
  const [days, setDays] = useState(typed(value?.days));
  const [picking, setPicking] = useState(false);
  // Only companies are charged back.
  const companies = useFormOptions(jobId, '').assigneeOptions.filter((o) => !personOfKey(o.value));
  const bad = (text: string, read: (t: string) => number | null) => text.trim() !== '' && read(text) === null;
  const wrong = bad(cost, readMoney) || bad(hours, readCount) || bad(days, readCount);
  const damage: Damage = { companyId, note, cost: readMoney(cost), hours: readCount(hours), days: readCount(days) };
  const charge = backCharge(damage, month);

  function save() {
    if (on && wrong) {
      haptic.warning();
      return;
    }
    haptic.success();
    onSave(on ? damage : null);
    onClose();
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Damage"
      left={{ label: 'Cancel', onPress: onClose, testID: 'damage-cancel' }}
      right={{ label: 'Done', variant: 'prominent', onPress: save, disabled: on && wrong, testID: 'damage-done' }}
      testID="damage-sheet"
    >
      <SheetScroll contentContainerStyle={styles.content}>
        <ListSection>
          <ListSwitchRow title="This Is Damage" value={on} onValueChange={setOn} testID="damage-on" />
        </ListSection>
        {on ? (
          <>
            <ListSection>
              <ListRow
                title="Responsible"
                field
                value={companies.find((c) => c.value === companyId)?.label ?? 'Not Known Yet'}
                accessory="chevron"
                onPress={() => setPicking(true)}
                testID="damage-company"
              />
            </ListSection>
            <ListSection header="What Happened">
              <ListTextField multiline placeholder="What was damaged, how and when" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={1000} accessibilityLabel="What happened" testID="damage-note" />
            </ListSection>
            <ListSection header="Back Charge" footer={wrong ? 'Numbers only.' : 'Leave blank what is not known yet.'} footerTone={wrong ? 'danger' : 'default'}>
              <ListLabeledField label="Repair" placeholder="Dollars" value={cost} onChangeText={setCost} keyboardType="decimal-pad" invalid={bad(cost, readMoney)} testID="damage-cost" />
              <ListLabeledField label="Our Hours" placeholder="Hours" value={hours} onChangeText={setHours} keyboardType="decimal-pad" invalid={bad(hours, readCount)} testID="damage-hours" />
              <ListLabeledField label="Days Lost" placeholder="Days" value={days} onChangeText={setDays} keyboardType="decimal-pad" invalid={bad(days, readCount)} testID="damage-days" />
              <ListRow title="Total" right={<Text weight="600" tabular testID="damage-total">{moneyText(charge.total)}</Text>} />
            </ListSection>
            <Text variant="footnote" color={colors.secondary} style={styles.note} testID="damage-how">
              {charge.needsRate
                ? 'Our hours and days lost count once Job Setup says what a month of supervision costs.'
                : charge.supervision + charge.delay > 0
                  ? `Our hours ${moneyText(charge.supervision)}, days lost ${moneyText(charge.delay)}, from ${moneyText(month ?? 0)} a month of supervision.`
                  : 'Repair, plus supervision for our hours and for each day lost.'}
            </Text>
          </>
        ) : null}
      </SheetScroll>
      <OptionPicker
        visible={picking}
        title="Responsible"
        options={[{ value: '', label: 'Not Known Yet' }, ...companies]}
        value={companyId ?? ''}
        onSelect={(id) => setCompanyId(id === '' ? null : id)}
        onClose={() => setPicking(false)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 48 },
  note: { marginHorizontal: layout.margin + 4, marginTop: -8 },
});
