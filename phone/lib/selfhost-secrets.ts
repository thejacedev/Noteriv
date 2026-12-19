import * as SecureStore from 'expo-secure-store';
import type { Config, Pin } from '@/lib/selfhost-core';

export type Credentials = Config & { pin: Pin | null };
const slot = (id: string) => 'noteriv.selfhost.' + id;
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export async function credentials(id: string): Promise<Credentials> {
  const data = await SecureStore.getItemAsync(slot(id), options);
  if (!data) throw new Error('This phone needs its device token and vault key again. Disconnect and reconnect.');
  return JSON.parse(data);
}

export async function remember(id: string, value: Credentials) {
  if (!(await SecureStore.isAvailableAsync())) throw new Error('Secure storage is unavailable on this device.');
  await SecureStore.setItemAsync(slot(id), JSON.stringify(value), options);
}

export async function forget(id: string) {
  await SecureStore.deleteItemAsync(slot(id), options);
}
