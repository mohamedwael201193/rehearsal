import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PASS_MS, answeredOf, autoplay, pause, play, restingState, retotal, seek, shareInView, tick, toggle, touch,
} from '../web/src/play/playbackModel.js';

test('it rests at the end and play from there restarts at zero', () => {
  const rest = restingState(48);
  assert.equal(answeredOf(rest), 48);
  assert.equal(rest.playing, false);
  const started = play(rest);
  assert.deepEqual([started.head, started.playing], [0, true]);
});

test('a full pass takes seven seconds and stops at the end', () => {
  assert.equal(PASS_MS, 7000);
  let s = play(restingState(48));
  s = tick(s, 3500);
  assert.equal(answeredOf(s), 24);
  assert.equal(s.playing, true);
  s = tick(s, 3500);
  assert.deepEqual([answeredOf(s), s.playing], [48, false]);
  assert.equal(tick(s, 100), s);
});

test('pause keeps the place and play resumes there; seek clamps and pauses', () => {
  const half = pause(tick(play(restingState(48)), 3500));
  assert.equal(play(half).head, 24);
  assert.equal(toggle(half).playing, true);
  assert.equal(toggle(toggle(half)).playing, false);
  assert.equal(seek(play(half), 99).head, 48);
  assert.equal(seek(half, -3).head, 0);
  assert.equal(seek(half, 'x').head, 0);
  assert.equal(seek(play(half), 10).playing, false);
});

test('under reduced motion play jumps to the end', () => {
  const s = play(seek(restingState(48), 3), { reduced: true });
  assert.deepEqual([s.head, s.playing], [48, false]);
});

test('a new number of requests keeps the playhead, or stays at the end when resting', () => {
  assert.equal(retotal(restingState(0), 30).head, 30);
  assert.equal(retotal(seek(restingState(48), 20), 30).head, 20);
  assert.equal(retotal(seek(restingState(48), 20), 10).head, 10);
  const running = tick(play(restingState(48)), 3500);
  assert.deepEqual([retotal(running, 50).head, retotal(running, 50).playing], [24, true]);
  assert.equal(retotal(running, 12).playing, false);
});

test('it plays by itself once, from 40 percent in view, and never after a touch', () => {
  const rest = restingState(48);
  assert.equal(autoplay(rest, { share: 0.39 }), rest);
  assert.equal(autoplay(rest, { share: 1, reduced: true }), rest);
  assert.equal(autoplay(touch(rest), { share: 1 }).playing, false);
  assert.equal(autoplay(seek(rest, 48), { share: 1 }).playing, false);
  const first = autoplay(rest, { share: 0.4 });
  assert.deepEqual([first.head, first.playing], [0, true]);
  const done = tick(first, PASS_MS);
  assert.equal(autoplay(done, { share: 1 }), done);
  assert.equal(autoplay(restingState(0), { share: 1 }).playing, false);
});

test('a tall element is measured against the screen', () => {
  assert.equal(shareInView(360, 3000, 900), 0.4);
  assert.equal(shareInView(200, 500, 900), 0.4);
  assert.equal(shareInView(0, 0, 900), 0);
});
