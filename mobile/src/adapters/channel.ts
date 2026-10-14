// Adapter nativo de src/core/broadcast/channel.ts — no-op.
// RN não tem BroadcastChannel nem abas; sync entre abas não existe no mobile.
// Mantém a mesma API (subscribe retorna unsubscribe, broadcast é ignorado).
export type SyncBroadcastMessage =
  | { type: 'LIBRARY_UPDATED'; timestamp: number }
  | { type: 'AUTH_STATE_CHANGED'; timestamp: number };

type Listener = (msg: SyncBroadcastMessage) => void;

class LibraryBroadcastChannel {
  public subscribe(_listener: Listener): () => void {
    return () => {};
  }

  public broadcast(_msg: SyncBroadcastMessage): void {
    // single-app, sem abas — nada a propagar
  }
}

export const syncChannel = new LibraryBroadcastChannel();
