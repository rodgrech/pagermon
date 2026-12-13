'use strict';

const crypto = require('crypto');

// Tokens are deliberately process-local: a restart invalidates outstanding links.
// The radio site calls /api/user/servers, then /api/user/me with this token.
const DEFAULT_TTL_MS = 60 * 1000;

function createBroker(options) {
  const ttlMs = options && options.ttlMs || DEFAULT_TTL_MS;
  const now = options && options.now || Date.now;
  const randomBytes = options && options.randomBytes || crypto.randomBytes;
  const pending = new Map();

  function prune() {
    const current = now();
    for (const [token, entry] of pending) {
      if (entry.expiresAt <= current) pending.delete(token);
    }
  }

  function issue(user) {
    if (!user || !Number.isSafeInteger(Number(user.id)) || !user.email) {
      throw new Error('An active CWA user with an email is required');
    }
    prune();
    const token = randomBytes(32).toString('base64url');
    pending.set(token, {
      userId: Number(user.id),
      expiresAt: now() + ttlMs,
      serversRead: false,
    });
    return token;
  }

  function resolve(token, stage) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    prune();
    const entry = pending.get(token);
    if (!entry) return null;
    if (stage === 'servers') {
      if (entry.serversRead) return null;
      entry.serversRead = true;
      return entry.userId;
    }
    if (stage === 'profile' && entry.serversRead) {
      pending.delete(token);
      return entry.userId;
    }
    return null;
  }

  return { issue, resolve };
}

module.exports = { createBroker, broker: createBroker() };
