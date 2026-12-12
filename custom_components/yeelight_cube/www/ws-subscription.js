// A websocket subscription of the integration's (stream_preview_ws.py), the
// same way for every preview that follows one: opened, its messages to
// `onMessage` until closed, `onFail(error)` when it could not be opened.
// A connection without subscriptions (a test page) opens nothing.

/** Whether an error says Home Assistant does not know the command (an
 * older integration): trying again would never work. */
export const isUnknownCommand = (error) =>
  (error?.code ?? error?.error?.code) === "unknown_command";

/**
 * Open the subscription `message` over `connection`. Returns
 * `{ unsubscribe, close() }`: `unsubscribe` is the promise of Home
 * Assistant's unsubscribe (null when none), `close()` ends it (once).
 */
export function openSubscription(connection, message, onMessage, onFail) {
  const handle = { closed: false, unsubscribe: null };
  if (typeof connection?.subscribeMessage === "function")
    handle.unsubscribe = connection
      .subscribeMessage((event) => {
        if (!handle.closed) onMessage(event);
      }, message)
      .catch((error) => {
        onFail?.(error);
        return null;
      });
  handle.close = () => {
    if (handle.closed) return;
    handle.closed = true;
    handle.unsubscribe?.then((unsubscribe) => unsubscribe?.()).catch(() => {});
  };
  return handle;
}
