import React, { useState, useEffect } from 'react';
import { AppProvider, useApp } from '@/context/AppContext';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { ThemeDefinition } from '@/constants/theme';
import { loadCustomThemes } from '@/lib/community';
import { themeToShow } from '@/lib/system-theme';
import KeyboardSpace from '@/components/KeyboardSpace';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppState, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

function AppThemeWrapper({ children }: { children: React.ReactNode }) {
  const { settings, vault } = useApp();
  const [customThemes, setCustomThemes] = useState<ThemeDefinition[]>([]);
  // Changes when the phone goes from light to dark or back, with the app open or not.
  const scheme = useColorScheme();

  useEffect(() => {
    if (vault?.path) {
      loadCustomThemes(vault.path).then(setCustomThemes);
    }
  }, [vault?.path]);

  return (
    <ThemeProvider themeId={themeToShow(settings, scheme)} customThemes={customThemes}>
      {children}
    </ThemeProvider>
  );
}

/**
 * Writes the open note when the app leaves the foreground. Android may close
 * an app in the background without a word, and the unsaved text with it.
 *
 * A vault that syncs over WebDAV is also synced at that moment, so what was
 * just written leaves the phone if the system gives it the time, and again
 * when the app comes back, so what other devices did meanwhile arrives.
 */
function SaveOnBackground() {
  const { flushFile, requestWebDavSync } = useApp();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') flushFile();
      requestWebDavSync();
    });
    return () => subscription.remove();
  }, [flushFile, requestWebDavSync]);
  return null;
}

/**
 * Every page ends above the keyboard. Not the list of notes: what is typed there
 * is typed in windows of their own, and its + button would jump up behind them.
 * Settings is the one page with text fields that reaches behind the navigation bar.
 */
function pageLayout({ children, route }: { children: React.ReactElement; route: { name: string } }) {
  if (route.name === 'index') return children;
  return <KeyboardSpace toEdge={route.name === 'settings'}>{children}</KeyboardSpace>;
}

function ThemedNavigation() {
  const { colors, isDark } = useTheme();

  const navigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.accent,
      background: colors.bgPrimary,
      card: colors.bgSecondary,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.red,
    },
  };

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <Stack
        screenLayout={pageLayout}
        screenOptions={{
          headerStyle: { backgroundColor: colors.bgSecondary },
          headerTintColor: colors.textPrimary,
          contentStyle: { backgroundColor: colors.bgPrimary },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="editor" options={{ headerShown: false }} />
        <Stack.Screen
          name="settings"
          options={{
            presentation: 'modal',
            title: 'Settings',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen name="setup" options={{ headerShown: false }} />
        <Stack.Screen
          name="snippets"
          options={{
            presentation: 'modal',
            title: 'CSS Snippets',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="plugins"
          options={{
            presentation: 'modal',
            title: 'Plugins',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="templates"
          options={{
            presentation: 'modal',
            title: 'Templates',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="recovery"
          options={{
            presentation: 'modal',
            title: 'File Recovery',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="composer"
          options={{
            presentation: 'modal',
            title: 'Note Composer',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="attachments"
          options={{
            presentation: 'modal',
            title: 'Attachments',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="slides"
          options={{
            presentation: 'modal',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="backlinks"
          options={{
            presentation: 'modal',
            title: 'Backlinks',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="frontmatter"
          options={{
            presentation: 'modal',
            title: 'Frontmatter',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
        <Stack.Screen
          name="calendar"
          options={{
            title: 'Calendar',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="flashcards"
          options={{
            title: 'Flashcards',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="graph"
          options={{
            title: 'Graph',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="publish"
          options={{
            presentation: 'modal',
            title: 'Publish',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="trash"
          options={{
            presentation: 'modal',
            title: 'Trash',
            headerStyle: { backgroundColor: colors.bgSecondary },
            headerTintColor: colors.textPrimary,
          }}
        />
      </Stack>
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <SaveOnBackground />
        <AppThemeWrapper>
          <ThemedNavigation />
        </AppThemeWrapper>
      </AppProvider>
    </GestureHandlerRootView>
  );
}
