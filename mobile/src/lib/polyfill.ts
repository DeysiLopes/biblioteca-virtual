// Polyfills que o código compartilhado (src/core) espera do browser.
// crypto.randomUUID é usado em progress.ts (id de DiaryEntry) e outros.
import * as ExpoCrypto from 'expo-crypto';

const g = globalThis as unknown as { crypto?: { randomUUID?: () => string } };

if (!g.crypto) g.crypto = {};
if (typeof g.crypto.randomUUID !== 'function') {
  g.crypto.randomUUID = () => ExpoCrypto.randomUUID();
}
