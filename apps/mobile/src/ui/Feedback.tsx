// Short messages and choices that float over the app: a toast with Undo after removing an item,
// and the action sheet that asks before throwing away unsaved changes.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Platform } from 'react-native';
import { colors } from '@/constants/theme';
import { ActionSheetHost } from './ActionSheetHost';
import type { ActionSheetRequest, ToastRequest } from './feedback-types';
import { AppToast, showToast } from './Toast';

export type { ActionSheetRequest, ToastRequest } from './feedback-types';

interface FeedbackApi {
  toast: (request: ToastRequest) => void;
  actionSheet: (request: ActionSheetRequest) => void;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

export function useFeedback(): FeedbackApi {
  const api = useContext(FeedbackContext);
  if (!api) throw new Error('useFeedback needs the FeedbackProvider from the root layout');
  return api;
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<ActionSheetRequest | null>(null);

  const showActionSheet = useCallback((request: ActionSheetRequest) => {
    if (Platform.OS === 'ios') {
      const labels = [...request.actions.map((a) => a.label), request.cancelLabel ?? 'Cancel'];
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: request.title,
          message: request.message,
          options: labels,
          cancelButtonIndex: labels.length - 1,
          destructiveButtonIndex: request.actions.flatMap((a, i) => (a.destructive ? [i] : [])),
          tintColor: colors.tint,
        },
        (index) => {
          if (index < request.actions.length) request.actions[index]?.onPress();
          else request.onCancel?.();
        },
      );
      return;
    }
    setSheet(request);
  }, []);

  const api = useMemo<FeedbackApi>(
    () => ({ toast: showToast, actionSheet: showActionSheet }),
    [showActionSheet],
  );

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <AppToast />
      <ActionSheetHost request={sheet} onDone={() => setSheet(null)} />
    </FeedbackContext.Provider>
  );
}
