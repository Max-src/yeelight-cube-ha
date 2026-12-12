// The Text card's previews of each lamp (every text mode's and font's tile),
// shared by its cards over one connection. One websocket subscription per
// lamp (yeelight_cube/text_previews, stream_preview_ws.py) while a card
// shows them: the tiles at once, at the steps of a scrolling text, and after
// a card asks (request: after a change). The subscription asks for what the
// cards show (the modes, the fonts, or both).
import { decodeFrame, STREAM_RETRY_MS } from "./stream-frames.js";
import { isUnknownCommand, openSubscription } from "./ws-subscription.js";

const decodeFrames = (frames) =>
  Object.fromEntries(Object.entries(frames || {}).map(([key, text]) => [key, decodeFrame(text)]));

// What a card shows: the modes' tiles, the fonts' tiles.
const ALL = Object.freeze({ modes: true, fonts: true });

export class GradientPreviewStore {
  constructor(connection) {
    this.connection = connection;
    this.caches = new Map();
    // Per lamp: each card's notify and what it shows.
    this.listeners = new Map();
    this.requests = new Map();
    // Per lamp: its subscription ({ key, handle, retry }).
    this.follows = new Map();
  }

  cache(entityId) {
    if (!this.caches.has(entityId)) {
      this.caches.set(entityId, {
        data: null,
        timestamp: 0,
        responseHash: null,
      });
    }
    return this.caches.get(entityId);
  }

  /** New previews for `entityId` (`hash`: their content): kept, and told. */
  receive(entityId, data, hash) {
    const cache = this.cache(entityId);
    if (cache.responseHash === hash) return;
    cache.data = data;
    cache.responseHash = hash;
    cache.timestamp = Date.now();
    for (const notify of this.listeners.get(entityId)?.keys() || []) notify();
  }

  /**
   * A card follows the lamp's previews (`needs`: what it shows, modes and
   * fonts); returns what stops it. The previews it already has are told
   * at once.
   */
  subscribe(entityId, notify, needs = ALL) {
    const listeners = this.listeners.get(entityId) || new Map();
    this.listeners.set(entityId, listeners);
    listeners.set(notify, { ...ALL, ...needs });
    this.follow(entityId);
    if (this.cache(entityId).data) {
      queueMicrotask(() => {
        if (listeners.has(notify)) notify();
      });
    }
    return () => {
      if (!listeners.delete(notify)) return;
      if (listeners.size) {
        // The others may show less: asked again for what they show.
        this.follow(entityId);
        return;
      }
      this.listeners.delete(entityId);
      this.stopFollowing(entityId);
    };
  }

  /** What the lamp's cards show, together. */
  needs(entityId) {
    const all = [...(this.listeners.get(entityId)?.values() || [])];
    return { modes: all.some((need) => need.modes), fonts: all.some((need) => need.fonts) };
  }

  /**
   * The lamp's subscription, for what its cards show: kept while it asks
   * for that, made again otherwise. Ended by the integration (the light
   * reloaded) or failed: made again after STREAM_RETRY_MS while a card
   * still shows it; an integration without the command: never (the
   * previews then stay as the cards draw them).
   */
  follow(entityId) {
    const needs = this.needs(entityId);
    const key = `${needs.modes}|${needs.fonts}`;
    const current = this.follows.get(entityId);
    if (current && current.key === key) return;
    this.stopFollowing(entityId);
    const follow = { key, handle: null, retry: null };
    const again = () => {
      follow.handle?.close();
      if (follow.retry || this.follows.get(entityId) !== follow) return;
      follow.retry = setTimeout(() => {
        follow.retry = null;
        if (this.follows.get(entityId) !== follow) return;
        this.follows.delete(entityId);
        if (this.listeners.has(entityId)) this.follow(entityId);
      }, STREAM_RETRY_MS);
    };
    follow.handle = openSubscription(
      this.connection,
      { type: "yeelight_cube/text_previews", entity_id: entityId, ...needs },
      (message) => {
        if (message?.ended) return again();
        const previews = message?.text_previews;
        if (!previews) return;
        // The integration sends changed tiles only: their base64 tells them.
        const hash = [
          ...Object.values(previews.previews || {}),
          ...Object.values(previews.font_previews || {}),
          previews.text, previews.angle, previews.brightness, previews.full_panel,
        ].join("|");
        this.receive(entityId, {
          ...previews,
          previews: decodeFrames(previews.previews),
          font_previews: decodeFrames(previews.font_previews),
        }, hash);
      },
      (error) => {
        if (!isUnknownCommand(error)) again();
      },
    );
    this.follows.set(entityId, follow);
  }

  stopFollowing(entityId) {
    const follow = this.follows.get(entityId);
    if (!follow) return;
    this.follows.delete(entityId);
    clearTimeout(follow.retry);
    follow.retry = null;
    follow.handle?.close();
  }

  /**
   * Ask the integration to draw the lamp's previews again (after a
   * change): they come over its subscription, to every card showing it,
   * when they changed. Asked again before the request is sent: the same
   * one. Asked once it is on its way: one more follows it, so the previews
   * are never older than the last change asked about.
   */
  request(hass, entityId) {
    const current = this.requests.get(entityId);
    if (current) {
      if (!current.sent) return current;
      if (!current.again)
        current.again = current.then(
          () => this.request(hass, entityId),
          () => this.request(hass, entityId),
        );
      return current.again;
    }
    const request = Promise.resolve()
      .then(() => {
        if (!this.listeners.has(entityId)) return;
        this.cache(entityId).timestamp = Date.now();
        request.sent = true;
        // Not subscribed yet: its first message is the previews now.
        if (!this.follows.get(entityId)?.handle?.unsubscribe) return;
        const connection = hass?.connection || this.connection;
        if (typeof connection?.sendMessagePromise !== "function") return;
        return connection.sendMessagePromise({
          type: "yeelight_cube/text_previews/refresh",
          entity_id: entityId,
        });
      })
      .finally(() => {
        if (this.requests.get(entityId) === request)
          this.requests.delete(entityId);
      });
    this.requests.set(entityId, request);
    return request;
  }
}

const stores = new WeakMap();

export function gradientPreviewStore(connection) {
  if (!stores.has(connection))
    stores.set(connection, new GradientPreviewStore(connection));
  return stores.get(connection);
}
