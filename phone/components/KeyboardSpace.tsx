import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface KeyboardSpaceProps {
  children: React.ReactNode;
  /** For a page or a window (a Modal) that reaches behind the navigation bar. */
  toEdge?: boolean;
}

/**
 * Keeps what is in it above the keyboard on Android.
 *
 * Android draws the app behind the keyboard (edge to edge), so a page no longer
 * gets smaller by itself when the keyboard opens: the line being written, and
 * the editor's toolbar, were left behind it. This makes the page end where the
 * keyboard begins. A text field or a list that gets smaller then scrolls to the
 * cursor by itself.
 *
 * The iPhone has its own way in the places that need one, and is left alone.
 */
export default function KeyboardSpace(props: KeyboardSpaceProps) {
  return Platform.OS === 'android' ? <AndroidKeyboardSpace {...props} /> : <>{props.children}</>;
}

function AndroidKeyboardSpace({ children, toEdge }: KeyboardSpaceProps) {
  // The keyboard may be open already when a page comes up.
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  const { bottom } = useSafeAreaInsets();

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  // The height is without the navigation bar, which most pages stay clear of
  // already (SafeAreaView). A floating keyboard takes no space and gives a height below zero.
  const space = height > 0 ? height + (toEdge ? bottom : 0) : 0;
  return <View style={[styles.fill, { paddingBottom: space }]}>{children}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
