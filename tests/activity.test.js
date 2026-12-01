import test from 'node:test';
import assert from 'node:assert/strict';
import { createActivity } from '../scripts/activity.mjs';

function fixture(clock) {
  const { handle } = createActivity(clock);
  const status = () => handle('/api/status', 'GET')[1];
  const admin = (action) => handle('/api/admin', 'POST', { action, session: status().session });
  const play = (path, data, session = status().session) =>
    handle('/api/' + path, data ? 'POST' : 'GET', data, session);
  return { status, admin, play };
}

test('closed activity rejects player data access and invalidates unfinished rounds across reopening', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000001';
  assert.equal(status().session, null);
  assert.equal(play('rankings')[0], 403);
  assert.equal(play('register', { phone })[0], 403);
  assert.equal(play('start', { phone })[0], 403);
  const first = admin('open')[1].session;
  const { id } = play('start', { phone })[1];
  assert.equal(admin('close')[1].confirm, true);
  assert.equal(status().session, first);
  admin('force');
  assert.equal(play('settle', { id, score: 150 }, first)[0], 403);
  const second = admin('open')[1].session;
  assert.notEqual(first, second);
  assert.equal(play('rankings', undefined, first)[0], 403);
  assert.equal(play('settle', { id, score: 150 }, second)[0], 410);
  assert.equal(play('rankings')[1].at(-1).score, 0);
});

test('waiting for players blocks new rounds, records each score once, and closes after the last round', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000002';
  admin('open');
  const first = play('start', { phone })[1];
  const second = play('start', { phone })[1];
  admin('finish');
  assert.equal(play('start', { phone })[0], 409);
  const result = play('settle', { id: first.id, score: 60 })[1];
  assert.equal(result.current.score, 60);
  assert.deepEqual(play('settle', { id: first.id, score: 60 })[1], result);
  assert.equal(play('settle', { id: second.id, score: 30 })[1].current.score, 90);
  assert.equal(status().session, null);
  admin('open');
  const rows = play('rankings')[1];
  assert.equal(rows.find((row) => row.label === '0900-XXX-002').score, 90);
  assert.ok(!JSON.stringify(rows).includes(phone));
});

test('leaving or losing the last game releases a pending close', () => {
  let now = 0;
  const { status, admin, play } = fixture(() => now);
  for (const leave of [true, false]) {
    admin('open');
    const { id } = play('start', { phone: '0900000003' })[1];
    admin('finish');
    if (leave) play('leave', { id });
    else now += 91000;
    assert.equal(status().session, null);
  }
});
