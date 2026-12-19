const store = new Map();
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;
export const isAvailableAsync = async () => true;
export const setItemAsync = async (key, value) => { store.set(key, value); };
export const getItemAsync = async key => store.get(key) ?? null;
export const deleteItemAsync = async key => { store.delete(key); };
