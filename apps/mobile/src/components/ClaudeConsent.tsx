// Asked once, at the camera, the first time someone could use Claude: what it does, what goes to
// Anthropic for the answer, and that it can be wrong. Nothing goes until they allow it, the server
// keeps their answer and asks nothing without it, and it changes any time under Me. Not Now leaves
// everything else in the app as it is, and is not asked again on this phone.

import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { agreeToClaude, useClaudeAsk } from '@/ai/claude';
import { colors } from '@/constants/theme';
import { useData } from '@/data/api';
import { kept } from '@/data/kept';
import { sitePageUrl } from '@/data/links';
import { Button, haptic, Sheet, SheetScroll, Text, useFeedback } from '@/ui';
import { draftFill } from './draftFill';

/** Who said Not Now on this phone. */
const notNow = kept('punch.claudeNotNow');

const POINTS: [string, string][] = [
  ['What it does', 'When you take a photo, it marks the problem on it and fills in the title, the location and the company. It also reads plans and lists, and writes down what you say.'],
  ['What is sent', 'The photos, plans and lists you use it on, what you type or say, and the names on the job: the job itself, its locations, its companies and the people on it.'],
  ['Who gets it', 'Anthropic, the company that makes Claude, only to answer you. Its commercial terms do not let it train its models on what is sent.'],
  ['Check its work', 'Claude can be wrong. What it fills in is there for you to change.'],
];

/** The words and the two buttons. onAnswer: once their answer is kept. */
export function ClaudeConsentSheet({ visible, onClose, onAnswer }: { visible: boolean; onClose: () => void; onAnswer?: () => void }) {
  const feedback = useFeedback();
  const [saving, setSaving] = useState(false);
  const allow = async () => {
    setSaving(true);
    try {
      await agreeToClaude(true);
      // What was turned away before is asked again.
      draftFill.resume();
      haptic.success();
      onAnswer?.();
      onClose();
    } catch (e) {
      haptic.warning();
      feedback.toast({ message: e instanceof Error ? e.message : 'That did not save. Try again.' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Claude" testID="claude-consent">
      <SheetScroll>
        <View style={styles.body}>
          <Text variant="title2">Let Claude fill in your photos?</Text>
          <Text color={colors.secondary}>Claude is an AI. It saves you typing on a walk, and you decide whether to use it.</Text>
          {POINTS.map(([title, words]) => (
            <View key={title} style={styles.point}>
              <Text variant="label" color={colors.secondary}>
                {title}
              </Text>
              <Text>{words}</Text>
            </View>
          ))}
          <Button label="Allow Claude" onPress={() => void allow()} disabled={saving} testID="claude-allow" />
          <Button label="Not Now" variant="plain" onPress={onClose} disabled={saving} testID="claude-not-now" />
          <Text variant="footnote" color={colors.secondary} align="center">
            You can change this any time under Me.
            <Text variant="footnote" weight="600" color={colors.tint} accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(sitePageUrl('privacy')).catch(() => undefined)}>
              {' Privacy Policy'}
            </Text>
          </Text>
        </View>
      </SheetScroll>
    </Sheet>
  );
}

/** At the camera: asks once, when Claude is on here and this person has not answered. */
export function ClaudeConsent() {
  const me = useData().useMe();
  const ask = useClaudeAsk();
  const said = notNow.useValue();
  return <ClaudeConsentSheet visible={ask && !!me && said !== me.id} onClose={() => me && notNow.set(me.id)} />;
}

const styles = StyleSheet.create({
  body: { padding: 20, gap: 18 },
  point: { gap: 4 },
});
