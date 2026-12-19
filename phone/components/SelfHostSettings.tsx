import React, { useEffect, useState } from 'react';
import { Alert, AppState, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { newKey } from '@/lib/selfhost-sync';
import { credentials } from '@/lib/selfhost-secrets';
import type { Vault } from '@/types';

export default function SelfHostSettings({ vault, otherSync }: { vault: Vault; otherSync: boolean }) {
  const { colors } = useTheme();
  const { syncSelfHost, selfHostStatus } = useApp();
  const status = selfHostStatus[vault.id];
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [key, setKey] = useState('');
  const [created, setCreated] = useState(false);
  const [revealed, setRevealed] = useState('');
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const busy = waiting || status?.busy;
  const hint = { color: colors.textMuted, fontSize: 13, lineHeight: 19 };

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(''), 45_000);
    const sub = AppState.addEventListener('change', state => { if (state !== 'active') setRevealed(''); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [revealed]);

  async function run(work: () => Promise<void>) {
    setWaiting(true);
    setError('');
    try { await work(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open secure storage.'); }
    finally { setWaiting(false); }
  }

  function field(label: string, value: string, update: (v: string) => void, secret = false) {
    return (
      <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.textMuted}
        style={[styles.input, { backgroundColor: colors.bgSecondary, borderColor: colors.border, color: colors.textPrimary }]}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType={secret ? 'default' : 'url'}
        secureTextEntry={secret} editable={!busy} value={value} onChangeText={update} />
    );
  }

  function button(label: string, onPress: () => void, disabled = false) {
    return (
      <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={onPress}
        style={[styles.button, { backgroundColor: colors.accent, opacity: busy || disabled ? 0.55 : 1 }]}>
        <Text style={{ color: colors.bgPrimary, fontWeight: '600' }}>{busy ? 'Please wait…' : label}</Text>
      </Pressable>
    );
  }

  function showKey() {
    if (revealed) return setRevealed('');
    void run(async () => setRevealed(vault.selfHost ? (await credentials(vault.id)).key : key));
  }

  const keyView = (
    <>
      <Pressable accessibilityRole="button" disabled={busy} onPress={showKey} style={styles.link}>
        <Text style={{ color: colors.accent }}>{revealed ? 'Hide vault key' : 'Show vault key'}</Text>
      </Pressable>
      {!!revealed && (
        <View style={[styles.key, { backgroundColor: colors.bgSecondary }]}>
          <Text selectable style={{ color: colors.textPrimary, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>{revealed}</Text>
          <Text style={hint}>Save this key privately. It opens this vault on other devices. The server cannot recover it.</Text>
        </View>
      )}
    </>
  );

  function disconnect() {
    Alert.alert('Disconnect SelfHost?', 'This removes the key from this phone. Keep a copy first. Your local files and server history stay in place.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => {
        setRevealed('');
        void run(() => syncSelfHost(vault, 'disconnect'));
      } },
    ]);
  }

  function connect() {
    const config = { url: url.trim(), token: token.trim(), key: key.trim() };
    setRevealed('');
    // A successful link remounts this form. Keep inputs available for a retry.
    void run(() => syncSelfHost(vault, { config, create: created }));
  }

  return (
    <View style={[styles.section, { backgroundColor: colors.bgTertiary }]}>
      {vault.selfHost ? (
        <>
          <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{vault.selfHost.url}</Text>
          <Text style={hint}>End-to-end encrypted · All linked vaults sync every minute while the app is open.</Text>
          {button('Sync now', () => void run(() => syncSelfHost(vault)))}
          <View style={styles.row}>
            {keyView}
          </View>
          <Pressable accessibilityRole="button" disabled={busy} onPress={disconnect} style={styles.link}>
            <Text style={{ color: colors.red }}>Disconnect SelfHost</Text>
          </Pressable>
        </>
      ) : otherSync ? (
        <Text style={hint}>Disconnect Git and WebDAV for this vault before linking SelfHost. Those providers can upload readable copies.</Text>
      ) : (
        <>
          <Text style={hint}>Sync {vault.name} with your own server. Files and names are encrypted on this phone. Use a different device token on each phone.</Text>
          {field('https://sync.example.com', url, setUrl)}
          {field('Device token (nd1_…)', token, setToken, true)}
          {created ? (
            <>
              {keyView}
              <Text style={hint}>Save the new vault key before syncing. You need it to connect another device.</Text>
            </>
          ) : field('Existing vault key (nv1_…)', key, setKey, true)}
          {button(created ? 'Create vault and sync' : 'Join vault and sync', connect, !url.trim() || !key.trim() || !token.trim())}
          <Pressable accessibilityRole="button" disabled={busy} style={styles.link} onPress={() => void run(async () => {
            const generated = created ? '' : await newKey();
            setCreated(!created);
            setKey(generated);
            setRevealed(generated);
          })}>
            <Text style={{ color: colors.accent }}>{created ? 'Use an existing key' : 'Generate a key for a new vault'}</Text>
          </Pressable>
        </>
      )}
      {!!(error || status?.message) && (
        <Text accessibilityLiveRegion="polite" style={[hint, (error || status?.error) ? { color: colors.red } : null]}>
          {error || status?.message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: 16, gap: 12, marginHorizontal: 16, borderRadius: 12 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  button: { borderRadius: 10, padding: 14, alignItems: 'center' },
  link: { minHeight: 40, justifyContent: 'center' },
  key: { borderRadius: 8, padding: 12, gap: 10 },
  row: { gap: 6 },
});
