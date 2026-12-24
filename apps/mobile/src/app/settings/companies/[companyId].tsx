// One company: its name, its usual trade, the language of its page, and its people: who gets its
// lists on every job, by email or by text. Admins add and change them and switch them off or back
// on; everyone else can look. A page in Spanish has its list's lines translated by Claude.

import { isAdmin, type Contact } from '@punch/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { CompanyRecordCard } from '@/components/CompanyRecordCard';
import { ContactSheet } from '@/components/ContactSheet';
import { useAddTrade } from '@/components/useAddTrade';
import { colors } from '@/constants/theme';
import { useData } from '@/data/api';
import { useSaveOnLeave, EmptyState, haptic, ListLabeledField, ListRow, ListSection, OptionPicker, Page, useFeedback } from '@/ui';

export default function CompanyScreen() {
  const { companyId } = useLocalSearchParams<{ companyId: string }>();
  const data = useData();
  const company = data.useCompanies().find((c) => c.id === companyId);
  if (!company) {
    return (
      <Page title="Company" backLabel="Companies">
        <EmptyState icon="building" title="Not Found" message="This company is not in the list." />
      </Page>
    );
  }
  return <CompanyDetail key={company.id} companyId={company.id} />;
}

function CompanyDetail({ companyId }: { companyId: string }) {
  const data = useData();
  const feedback = useFeedback();
  const admin = isAdmin(data.useMe());
  const company = data.useCompanies().find((c) => c.id === companyId)!;
  const trades = data.useTrades();
  const addTrade = useAddTrade();
  const all = data
    .useContacts()
    .filter((c) => c.companyId === companyId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const people = all.filter((c) => c.active);
  const off = all.filter((c) => !c.active);
  const [name, setName] = useState(company.name);
  const [picking, setPicking] = useState(false);
  const [pickingLanguage, setPickingLanguage] = useState(false);
  const [open, setOpen] = useState<{ contact: Contact | null } | null>(null);

  async function rename() {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean === company.name) return;
    try {
      await data.updateCompany(company.id, { name: clean });
    } catch (e) {
      haptic.warning();
      setName(company.name);
      feedback.toast({ message: e instanceof Error ? e.message : 'That did not save. Try again.' });
    }
  }

  // Leaving with the name still being typed keeps it.
  useSaveOnLeave(() => {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (admin && clean !== '' && clean !== company.name) data.updateCompany(company.id, { name: clean }).catch(() => undefined);
  });

  /** Off the list of companies, once it is on no open job. */
  async function remove() {
    const { id, name: was } = company!;
    try {
      await data.updateCompany(id, { active: false });
      haptic.heavy();
      router.back();
      feedback.toast({ message: `Removed ${was}`, action: { label: 'Undo', onPress: () => void data.updateCompany(id, { active: true }) } });
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error && e.message ? e.message : 'It was not removed. Try again.' });
    }
  }

  /** Their email and phone, and whether the lists go to them. The icon says by email or by text. */
  const detail = (c: Contact) => [[c.email, c.phone].filter(Boolean).join(' · '), c.getsLists ? '' : 'Does not get the lists'].filter(Boolean).join('\n');

  return (
    <Page title={company.name} backLabel="Companies" tab={{}}>
      <ListSection
        header="Company"
        footer={
          company.language === 'es'
            ? 'Their page is in Spanish: Claude translates their list, and names and room numbers stay as they are. They can switch it to English on the page.'
            : admin
              ? 'A new name changes it on every job.'
              : undefined
        }
      >
        <ListLabeledField
          label="Name"
          value={name}
          onChangeText={setName}
          editable={admin}
          onBlur={() => void rename()}
          autoCapitalize="words"
          returnKeyType="done"
          testID="field-company-name"
        />
        <ListRow
          title="Usual Trade"
          value={trades.find((t) => t.id === company.defaultTradeId)?.name ?? 'None'}
          accessory={admin ? 'chevron' : 'none'}
          onPress={admin ? () => setPicking(true) : undefined}
          testID="company-trade"
        />
        <ListRow
          title="Their Page In"
          value={company.language === 'es' ? 'Spanish' : 'English'}
          accessory={admin ? 'chevron' : 'none'}
          onPress={admin ? () => setPickingLanguage(true) : undefined}
          testID="company-language"
        />
      </ListSection>
      <ListSection
        header="People"
        footer={
          people.length === 0
            ? `Nobody at ${company.name} gets its lists yet.${admin ? ' Add the people who should.' : ''}`
            : 'Each list goes to everyone here who gets the lists: by email, or by text to anyone with only a phone.'
        }
      >
        {people.map((c) => (
          <ListRow
            key={c.id}
            title={c.name || c.email || c.phone || 'Someone'}
            subtitle={detail(c)}
            icon={!c.getsLists ? 'person' : c.email ? 'envelope' : 'message'}
            accessory={admin ? 'chevron' : 'none'}
            onPress={admin ? () => setOpen({ contact: c }) : undefined}
            testID={`contact-${c.id}`}
          />
        ))}
        {admin ? <ListRow title="Add Person" icon="plus" tone="tint" onPress={() => setOpen({ contact: null })} testID="add-contact" /> : null}
      </ListSection>
      <CompanyRecordCard companyId={company.id} />
      {off.length > 0 ? (
        <ListSection header="Switched Off" footer="They get nothing. Switch one back on to send to them again.">
          {off.map((c) => (
            <ListRow
              key={c.id}
              title={c.name || c.email || c.phone || 'Someone'}
              subtitle={[c.email, c.phone].filter(Boolean).join(' · ')}
              value={admin ? 'Switch On' : undefined}
              valueColor={colors.tint}
              onPress={
                admin
                  ? () => {
                      haptic.tap();
                      void data.updateContact(c.id, { active: true });
                      feedback.toast({ message: c.name ? `${c.name} is switched back on` : 'Switched back on' });
                    }
                  : undefined
              }
              testID={`contact-off-${c.id}`}
            />
          ))}
        </ListSection>
      ) : null}
      {admin ? (
        <ListSection footer="Its finished work stays in the history. Add it again by name to bring it back.">
          <ListRow title="Remove Company" tone="destructive" onPress={() => void remove()} testID="company-remove-all" />
        </ListSection>
      ) : null}
      <ContactSheet companyId={company.id} companyName={company.name} contact={open?.contact ?? null} visible={!!open} onClose={() => setOpen(null)} />
      <OptionPicker
        visible={picking}
        title="Usual Trade"
        options={trades.map((t) => ({ value: t.id, label: t.name }))}
        value={company.defaultTradeId}
        onSelect={(tradeId) => {
          setPicking(false);
          void data.updateCompany(company.id, { defaultTradeId: tradeId });
        }}
        onClose={() => setPicking(false)}
        add={addTrade}
      />
      <OptionPicker
        visible={pickingLanguage}
        title="Their Page In"
        options={[
          { value: 'en', label: 'English' },
          { value: 'es', label: 'Spanish', hint: 'Claude translates their list' },
        ]}
        value={company.language ?? 'en'}
        onSelect={(language) => {
          setPickingLanguage(false);
          if (language !== 'en' && language !== 'es') return;
          void data.updateCompany(company.id, { language }).then(() => feedback.toast({ message: language === 'es' ? `${company.name}'s page is in Spanish` : `${company.name}'s page is in English` }));
        }}
        onClose={() => setPickingLanguage(false)}
      />
    </Page>
  );
}
