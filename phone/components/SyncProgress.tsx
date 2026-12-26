import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/context/ThemeContext';
import { gitSyncStatus, loadLastSync, type LastSync, type SyncProgress } from '@/lib/sync-progress';

/** The Git sync of a vault as lib/sync-progress.ts has it: the running one's progress, and how the last one ended. */
export function useGitSyncStatus(vaultId: string | null | undefined): { progress: SyncProgress | null; since: number | null; last: LastSync | null } {
  const status = useSyncExternalStore(gitSyncStatus.subscribe, gitSyncStatus.get);
  useEffect(() => {
    if (vaultId) void loadLastSync(vaultId);
  }, [vaultId]);
  const running = vaultId && status.running?.vaultId === vaultId ? status.running : null;
  return {
    progress: running?.progress ?? null,
    since: running?.since ?? null,
    last: (vaultId && status.last[vaultId]) || null,
  };
}

/** "Today, 14:05", or the date and the time for another day. */
export function formatSyncTime(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date(now).toDateString() ? `Today, ${time}` : `${date.toLocaleDateString()}, ${time}`;
}

/** How full the bar is: notes done of the stage's total, or nothing yet while the server is asked for its files. */
function fraction(progress: SyncProgress): number {
  return progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
}

/**
 * A bar for a sync's progress through the notes of its stage. With no sync
 * running it keeps its place, unseen. It is hidden by the track's own
 * opacity: the track has a background, so it is always a view on the
 * screen. A wrapper with nothing but an opacity is left out of the screen's
 * views while it is fully opaque and put back when it is not; done at every
 * sync, that crashed the app on Android as Settings scrolled ("Unable to
 * find parentView for tag").
 */
export function SyncProgressTrack({ progress, height = 4 }: { progress: SyncProgress | null; height?: number }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.track, { height, borderRadius: height / 2, backgroundColor: colors.bgSecondary, opacity: progress ? 1 : 0 }]}>
      <View style={{ width: `${progress ? fraction(progress) * 100 : 0}%`, height, borderRadius: height / 2, backgroundColor: colors.accent }} />
    </View>
  );
}

/**
 * Where the vault stands with its Git remote, in a few words with an icon:
 * up to date, syncing (with how far the stage has got), or failed. The app
 * syncs every few seconds, and most syncs end in one or two, so a sync shows
 * only once it has taken longer than `delay`, a sync with work to do or a
 * slow network; until then the words say how the last one ended, and do not
 * change with every sync. Nothing shows before the vault's first sync ends.
 */
export function GitSyncStatus({ vaultId, onPress, delay = 2000 }: { vaultId: string; onPress?: () => void; delay?: number }) {
  const { colors } = useTheme();
  const { progress, since, last } = useGitSyncStatus(vaultId);
  // The start of the sync the delay has run out for.
  const [late, setLate] = useState<number | null>(null);
  useEffect(() => {
    if (since === null) return;
    const timer = setTimeout(() => setLate(since), delay);
    return () => clearTimeout(timer);
  }, [since, delay]);

  let icon: React.ComponentProps<typeof Ionicons>['name'];
  let color: string;
  let words: string;
  if (progress && since !== null && late === since) {
    icon = 'sync-outline';
    color = colors.accent;
    words = progress.total > 0 ? `Syncing ${progress.done}/${progress.total}` : 'Syncing...';
  } else if (last?.ok) {
    icon = 'cloud-done-outline';
    color = colors.textMuted;
    words = 'Up to date';
  } else if (last) {
    icon = 'cloud-offline-outline';
    color = colors.red;
    words = 'Sync failed';
  } else {
    return null;
  }
  return (
    <TouchableOpacity
      style={styles.status}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`Git sync: ${words}`}
    >
      <Ionicons name={icon} size={13} color={color} />
      <Text style={{ color, fontSize: 12 }}>{words}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  track: {
    width: '100%',
    overflow: 'hidden',
  },
});
