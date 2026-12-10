export class GradientPreviewStore {
  constructor(connection) {
    this.connection = connection;
    this.caches = new Map();
    this.listeners = new Map();
    this.requests = new Map();
    this.subscription = null;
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

  subscribe(entityId, notify) {
    const listeners = this.listeners.get(entityId) || new Set();
    this.listeners.set(entityId, listeners);
    listeners.add(notify);
    this.connect().catch(() => {});
    if (this.cache(entityId).data) {
      queueMicrotask(() => {
        if (listeners.has(notify)) notify();
      });
    }
    return () => {
      if (!listeners.delete(notify)) return;
      if (!listeners.size) this.listeners.delete(entityId);
      if (!this.listeners.size) {
        const subscription = this.subscription;
        this.subscription = null;
        subscription?.ready
          .then((unsubscribe) => unsubscribe())
          .catch(() => {});
      }
    };
  }

  connect() {
    if (this.subscription) return this.subscription.ready;
    const subscription = {};
    this.subscription = subscription;
    subscription.ready = Promise.resolve()
      .then(() =>
        this.connection.subscribeEvents((event) => {
          if (this.subscription !== subscription) return;
          const data = event.data;
          const entityId = data?.entity_id;
          if (!entityId) return;
          const cache = this.cache(entityId);
          const hash = JSON.stringify(data);
          if (cache.responseHash === hash) return;
          cache.data = data;
          cache.responseHash = hash;
          cache.timestamp = Date.now();
          for (const notify of this.listeners.get(entityId) || []) notify();
        }, "yeelight_cube_gradient_preview_response"),
      )
      .catch((error) => {
        if (this.subscription === subscription) this.subscription = null;
        throw error;
      });
    return subscription.ready;
  }

  /**
   * Ask the backend for the lamp's previews (they arrive as an event).
   * Asked again before the request is sent: the same one. Asked once it is
   * on its way (the backend may have read the lamp already): one more
   * request follows it, so the previews are never older than the last
   * change asked about.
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
    const request = this.connect()
      .then(() => {
        if (!this.listeners.has(entityId)) return;
        this.cache(entityId).timestamp = Date.now();
        request.sent = true;
        return hass.callService("yeelight_cube", "preview_gradient_modes", {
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
