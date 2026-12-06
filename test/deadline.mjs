// Run with node --test test/deadline.mjs (Node 22.18+). No browser or Pi credentials required.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const home = mkdtempSync(join(tmpdir(), 'interview-deadline-'));
process.env.HOME = home;
const { startInterviewServer, getActiveSessions } = await import('../server.ts');
after(() => rmSync(home, { recursive: true, force: true }));

test('answering before expiry clears the deadline and delivers only the answer', async t => {
  const id = crypto.randomUUID();
  const events = [];
  const server = await startInterviewServer({ sessionId: id, sessionToken: id, cwd: home, port: 0, timeout: 0.25,
    questions: { questions: [{ id: 'q', type: 'text', question: 'Name?' }] } }, {
    onSubmit: responses => events.push(responses), onCancel: reason => events.push(reason),
  });
  t.after(() => server.close());
  const responses = [{ id: 'q', value: 'Ada' }];
  const result = await fetch(new URL('/submit', server.url), { method: 'POST', body: JSON.stringify({ token: id, responses }) });
  assert.equal(result.status, 200);
  await delay(1400);
  assert.deepEqual(events, [responses]);
});

for (const connected of [false, true]) {
  test(`server expires even when ${connected ? 'heartbeats continue' : 'no browser connects'}`, async t => {
    const events = [];
    const id = crypto.randomUUID();
    const server = await startInterviewServer({ sessionId: id, sessionToken: id, cwd: home, port: 0, timeout: 0.15,
      questions: { questions: [{ id: 'q', type: 'text', question: 'Name?' }] } }, {
      onSubmit: () => assert.fail('No answer was submitted'), onCancel: reason => events.push(reason),
    });
    t.after(() => server.close());
    if (connected) {
      await fetch(server.url);
      const pulse = setInterval(() => fetch(new URL('/heartbeat', server.url), {
        method: 'POST', body: JSON.stringify({ token: id }),
      }).catch(() => {}), 35);
      t.after(() => clearInterval(pulse));
    }
    await delay(1350);
    assert.deepEqual(events, ['timeout']);
    assert.ok(!getActiveSessions().some(session => session.id === id));
    assert.ok(readdirSync(join(home, '.pi/interview-recovery')).some(name => name.includes(id.slice(0, 8))));
    const late = await fetch(new URL('/submit', server.url), {
      method: 'POST', body: JSON.stringify({ token: id, responses: [] }),
    });
    assert.equal(late.status, 409);
  });
}
