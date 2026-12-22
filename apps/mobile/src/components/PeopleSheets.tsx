// Adding someone at your company, and the invite that tells them how to sign in. Admins add people:
// an email is enough, and the instructions go to it by themselves: where to get the app, how to sign
// in and what to do first. Their role and which jobs they see can be changed before or after. Nobody is ever deleted; switched off, they can no longer sign in.

import { inviteEmail, isAdmin, isEmail, nameFromEmail, ROLE_HINTS, ROLE_LABELS, ROLES, SEES_LABELS, seesEveryJob, START_PAGE, type Person, type Role, type Sees } from '@punch/core';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Share, type TextInput } from 'react-native';
import { APP_NAME } from '@/constants/app';
import { useData } from '@/data/api';
import { composeEmail } from '@/export/compose';
import { SheetScroll, haptic, ListRow, ListSection, ListTextField, Sheet, useFeedback } from '@/ui';

/**
 * Whether anyone can get the app yet: the Get Started page says so beside itself, and turns this on
 * for every phone with no new build. Null when there is no signal to ask. The preview sends nothing.
 */
async function appIsOpen(): Promise<boolean | null> {
  if (Platform.OS === 'web') return true;
  try {
    const answer = await fetch(`${START_PAGE}open.json`, { cache: 'no-store' });
    const said = (await answer.json().catch(() => null)) as { open?: unknown } | null;
    return said?.open === true;
  } catch {
    return null;
  }
}

/**
 * Sends someone everything they need to get going: where to get the app, the email to sign in with
 * and what to do first. From the app's own address when that is set up; otherwise Mail opens with it
 * written to them, and the share sheet where there is no Mail. `straight` sends it without asking
 * how, for someone just added.
 */
export function useInvite() {
  const feedback = useFeedback();
  const data = useData();
  const company = data.useOrg().name;
  const me = data.useMe();
  const admin = isAdmin(me);
  const words = (person: Pick<Person, 'name' | 'email'>) => inviteEmail({ person, from: me, company, app: APP_NAME, link: START_PAGE });
  const share = async (person: Pick<Person, 'name' | 'email'>) => {
    try {
      await Share.share({ message: words(person).body });
    } catch {
      feedback.toast({ message: `Tell ${person.name} to open ${START_PAGE} and sign in with ${person.email}.` });
    }
  };
  const mail = async (person: Pick<Person, 'name' | 'email'>) => {
    const { subject, body } = words(person);
    const went = await composeEmail({ to: [person.email], subject, body, files: [] }).catch(() => 'unavailable' as const);
    if (went === 'unavailable') return share(person);
    if (went === 'sent') feedback.toast({ message: `Instructions sent to ${person.email}` });
  };
  const email = async (person: Pick<Person, 'id' | 'name' | 'email'>) => {
    try {
      await data.emailInvite(person.id);
      haptic.success();
      feedback.toast({ message: `Instructions sent to ${person.email}` });
    } catch (e) {
      haptic.warning();
      feedback.toast({
        message: e instanceof Error ? e.message : 'The instructions did not go. Check the signal and try again.',
        action: { label: 'Send It Myself', onPress: () => void mail(person) },
      });
    }
  };
  return async (person: Pick<Person, 'id' | 'name' | 'email'>, straight = false) => {
    // Nobody is told to get an app they cannot get yet.
    const open = await appIsOpen();
    if (open !== true) {
      haptic.warning();
      feedback.toast({
        message:
          open === null
            ? `Nothing was sent to ${person.email}. Get a signal, then tap Send Invite.`
            : `${person.name} is added. Nothing was sent: the app is not open to everyone yet.`,
      });
      return;
    }
    if (!admin || !(await data.emailReady())) return mail(person);
    if (straight) return email(person);
    feedback.actionSheet({
      title: `Invite ${person.name}`,
      actions: [
        { label: `Email It From ${APP_NAME}`, onPress: () => void email(person) },
        // The sheet slides away before the share sheet comes up.
        { label: 'Share It Another Way', onPress: () => setTimeout(() => void share(person), 350) },
      ],
    });
  };
}

export function RoleRows({ value, onChange, disabled }: { value: Role; onChange: (role: Role) => void; disabled?: boolean }) {
  return (
    <ListSection header="Role">
      {ROLES.map((role) => (
        <ListRow
          key={role}
          title={ROLE_LABELS[role]}
          subtitle={ROLE_HINTS[role]}
          accessory={value === role ? 'checkmark' : 'none'}
          onPress={disabled ? undefined : () => onChange(role)}
          testID={`role-${role}`}
        />
      ))}
    </ListSection>
  );
}

export function SeesRows({ value, role, onChange, disabled }: { value: Sees; role: Role; onChange: (sees: Sees) => void; disabled?: boolean }) {
  // Admins and project managers see every job, whatever Sees says.
  const every = seesEveryJob({ role, sees: 'assigned' });
  return (
    <ListSection
      header="Sees"
      footer={every ? `${role === 'admin' ? 'Admins' : 'Project managers'} see every job.` : 'Their jobs are the ones they are on the team of. Assigning them an item puts them on that job\'s team.'}
    >
      {(['all', 'assigned'] as Sees[]).map((sees) => (
        <ListRow
          key={sees}
          title={SEES_LABELS[sees]}
          accessory={(every ? 'all' : value) === sees ? 'checkmark' : 'none'}
          disabled={every}
          onPress={disabled || every ? undefined : () => onChange(sees)}
          testID={`sees-${sees}`}
        />
      ))}
    </ListSection>
  );
}

export function AddPersonSheet({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded?: (id: string) => void }) {
  const data = useData();
  const feedback = useFeedback();
  const invite = useInvite();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('team');
  const [sees, setSees] = useState<Sees>('all');
  const [tried, setTried] = useState(false);
  const missingName = tried && name.trim() === '' && nameFromEmail(email) === '';
  const badEmail = tried && !isEmail(email);
  const dirty = name !== '' || email !== '' || phone !== '' || role !== 'team' || sees !== 'all';
  const nameField = useRef<ComponentRef<typeof TextInput>>(null);
  const phoneField = useRef<ComponentRef<typeof TextInput>>(null);

  /** Cancel, or Discard Changes: the next Add Person starts empty. */
  function cancel() {
    reset();
    onClose();
  }

  function reset() {
    setName('');
    setEmail('');
    setPhone('');
    setRole('team');
    setSees('all');
    setTried(false);
  }

  async function add() {
    setTried(true);
    // The name out of the email, when none was typed.
    const called = name.trim() || nameFromEmail(email);
    if (called === '' || !isEmail(email)) {
      haptic.warning();
      return;
    }
    try {
      const id = await data.addPerson({ name: called, email, phone: phone.trim() || null, role, sees });
      haptic.success();
      const person = { id, name: called, email: email.trim().toLowerCase() };
      feedback.toast({ message: `Added ${person.name}. They sign in with ${person.email}.` });
      reset();
      onAdded?.(id);
      onClose();
      // Everything they need goes to them now, once the sheet is away.
      setTimeout(() => void invite(person, true), 600);
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error ? e.message : 'That did not save. Try again.' });
    }
  }

  return (
    <Sheet
      visible={visible}
      onClose={cancel}
      title="Add Person"
      left={{ label: 'Cancel', onPress: cancel, testID: 'person-cancel' }}
      right={{ label: 'Add', variant: 'prominent', onPress: () => void add(), testID: 'person-add' }}
      testID="add-person-sheet"
      dirty={dirty}
      what="the new person"
    >
      <SheetScroll contentContainerStyle={{ paddingTop: 12, paddingBottom: 40 }}>
        <ListSection
          footer={badEmail ? 'That email does not look right.' : missingName ? 'Give them a name.' : 'Tap Add and the instructions go to them: how to get the app, sign in and start.'}
          footerTone={missingName || badEmail ? 'danger' : 'default'}
        >
          <ListTextField
            placeholder="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            autoFocus
            onBlur={() => {
              if (name.trim() === '') setName(nameFromEmail(email));
            }}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => nameField.current?.focus()}
            invalid={badEmail}
            accessibilityLabel="Email"
            testID="field-person-email"
          />
          <ListTextField
            ref={nameField}
            placeholder="Name"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => phoneField.current?.focus()}
            invalid={missingName}
            accessibilityLabel="Name"
            testID="field-person-name"
          />
          <ListTextField ref={phoneField} placeholder="Phone (Optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" accessibilityLabel="Phone" testID="field-person-phone" />
        </ListSection>
        <RoleRows value={role} onChange={setRole} />
        <SeesRows value={sees} role={role} onChange={setSees} />
      </SheetScroll>
    </Sheet>
  );
}
