const assert = require('assert');
const helper = require('../lib/thinlineLoginHelper');

describe('ThinLine login handoff', function() {
  it('allows the two ThinLine lookups once, in order', function() {
    const broker = helper.createBroker();
    const token = broker.issue({id: 4, email: 'listener@example.test'});
    assert.strictEqual(broker.resolve(token, 'profile'), null);
    assert.strictEqual(broker.resolve(token, 'servers'), 4);
    assert.strictEqual(broker.resolve(token, 'servers'), null);
    assert.strictEqual(broker.resolve(token, 'profile'), 4);
    assert.strictEqual(broker.resolve(token, 'profile'), null);
  });

  it('expires tokens and rejects malformed tokens', function() {
    let clock = 1000;
    const broker = helper.createBroker({ttlMs: 1000, now: () => clock});
    const token = broker.issue({id: 4, email: 'listener@example.test'});
    assert.strictEqual(broker.resolve('wrong', 'servers'), null);
    clock = 2000;
    assert.strictEqual(broker.resolve(token, 'servers'), null);
  });

  it('refuses an unidentified user', function() {
    const broker = helper.createBroker();
    assert.throws(() => broker.issue({id: 4}), /email/);
  });

  it('allows concurrent handoffs for the same user', function() {
    const broker = helper.createBroker();
    const user = {id: 4, email: 'listener@example.test'};
    const first = broker.issue(user);
    const second = broker.issue(user);
    assert.strictEqual(broker.resolve(first, 'servers'), 4);
    assert.strictEqual(broker.resolve(second, 'servers'), 4);
  });
});
