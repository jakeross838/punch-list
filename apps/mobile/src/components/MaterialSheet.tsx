// Material: is it ordered, or on site? Ordered takes what it is, the tracking number and the day it
// is expected, and the item waits on the delivery until then. On site makes the item ready again,
// and a photo of the material goes on the item for the company to see.

import { trackingLink, type Material } from '@punch/core';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { layout } from '@/constants/theme';
import { DateField, haptic, ListRow, ListSection, ListTextField, Segmented, Sheet, SheetScroll } from '@/ui';

type Choice = 'none' | Material['state'];

export function MaterialSheet({
  value,
  visible,
  onClose,
  onSave,
  onPhoto,
}: {
  value: Material | null;
  visible: boolean;
  onClose: () => void;
  onSave: (next: Material | null) => void;
  /** Opens the camera for a photo of the material. */
  onPhoto?: () => void;
}) {
  return visible ? <MaterialForm value={value} onClose={onClose} onSave={onSave} onPhoto={onPhoto} /> : null;
}

function MaterialForm({ value, onClose, onSave, onPhoto }: { value: Material | null; onClose: () => void; onSave: (next: Material | null) => void; onPhoto?: () => void }) {
  const [state, setState] = useState<Choice>(value?.state ?? 'none');
  const [what, setWhat] = useState(value?.what ?? '');
  const [tracking, setTracking] = useState(value?.tracking ?? '');
  const [expected, setExpected] = useState<string | null>(value?.expected ?? null);
  const link = trackingLink(tracking);
  const next: Material | null = state === 'none' ? null : { state, what, tracking, expected };

  function save() {
    haptic.success();
    onSave(next);
    onClose();
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Material"
      left={{ label: 'Cancel', onPress: onClose, testID: 'material-cancel' }}
      right={{ label: 'Done', variant: 'prominent', onPress: save, testID: 'material-done' }}
      testID="material-sheet"
    >
      <SheetScroll contentContainerStyle={styles.content}>
        <View style={styles.states}>
          <Segmented<Choice>
            options={[
              ['none', 'Not Set'],
              ['ordered', 'Ordered'],
              ['on_site', 'On Site'],
            ]}
            value={state}
            onChange={setState}
            testID="material-state"
          />
        </View>
        {state !== 'none' ? (
          <ListSection header="What It Is">
            <ListTextField placeholder="Like Trim faucet, brushed nickel" value={what} onChangeText={setWhat} autoCapitalize="sentences" maxLength={120} accessibilityLabel="What the material is" testID="material-what" />
          </ListSection>
        ) : null}
        {state === 'ordered' ? (
          <>
            <ListSection footer="The item waits on the delivery until it is on site.">
              <ListRow title="Expected" titleLines={1} right={<DateField value={expected} onChange={setExpected} label="Expected" testID="material-expected" />} />
            </ListSection>
            <ListSection header="Tracking Number">
              <ListTextField placeholder="The number, or a link to follow it" value={tracking} onChangeText={setTracking} autoCapitalize="none" autoCorrect={false} maxLength={300} accessibilityLabel="Tracking number" testID="material-tracking" />
              {link ? <ListRow title="Track It" icon="arrow.up.right" tone="tint" onPress={() => void Linking.openURL(link)} testID="material-track" /> : null}
            </ListSection>
          </>
        ) : null}
        {state === 'on_site' && onPhoto ? (
          <ListSection footer="The company sees it on its list.">
            <ListRow
              title="Take a Photo of It"
              icon="camera"
              tone="tint"
              onPress={() => {
                save();
                onPhoto();
              }}
              testID="material-photo"
            />
          </ListSection>
        ) : null}
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 48 },
  states: { marginHorizontal: layout.margin, marginBottom: 18 },
});
