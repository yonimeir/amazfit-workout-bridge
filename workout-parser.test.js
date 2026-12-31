const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseTimeToSeconds,
  secondsToIntervalsDuration,
  secondsToDisplay,
  parseWorkoutText,
  buildIntervalsDescription,
  calcTotalDurationSec,
  verifyWorkoutDoc
} = require('./workout-parser.js');

test('parseTimeToSeconds handles MM:SS, OCR typos, h/m/s, and minutes', () => {
  assert.equal(parseTimeToSeconds('7:00'), 420);
  assert.equal(parseTimeToSeconds('1:30'), 90);
  assert.equal(parseTimeToSeconds("1:30'"), 90);
  assert.equal(parseTimeToSeconds('1;30'), 90);
  assert.equal(parseTimeToSeconds('1m30s'), 90);
  assert.equal(parseTimeToSeconds('1m 30'), 90);
  assert.equal(parseTimeToSeconds('45s'), 45);
  assert.equal(parseTimeToSeconds('1.5m'), 90);
  assert.equal(parseTimeToSeconds("7'"), 420);
  assert.equal(parseTimeToSeconds('10'), 600);
  assert.equal(parseTimeToSeconds('1:02:30'), 3750);
  assert.equal(parseTimeToSeconds(''), null);
});

test('secondsToIntervalsDuration outputs exact integer syntax', () => {
  assert.equal(secondsToIntervalsDuration(420), '7m');
  assert.equal(secondsToIntervalsDuration(90), '1m30s');
  assert.equal(secondsToIntervalsDuration(45), '45s');
  assert.equal(secondsToIntervalsDuration(300), '5m');
  assert.equal(secondsToIntervalsDuration(3690), '1h1m30s');
});

test('parses Coach Screenshot 3 (Edit screen): 3* 5\',5\',5\' with 3 runs + recover', () => {
  const ocr = `
Cancel Preview i Update
3* 5',5',5'
Workout Steps
Warm Up
Lap Button Press =
Repeat =
3 Times
Run
5:00, +15
Run
5:00, HP/ 10k pace
Run
5:00, -15
Recover
2:00
Cool Down
Lap Button Press =
+ Add Step
Workout Notes
  `;

  const res = parseWorkoutText(ocr);
  assert.equal(res.workout.repeats, 3);
  assert.equal(res.workout.warmup.mode, 'lap');
  assert.equal(res.workout.warmup.durationSec, 3600);
  assert.equal(res.workout.cooldown.mode, 'lap');
  assert.equal(res.workout.cooldown.durationSec, 3600);
  assert.equal(res.workout.steps.length, 4);

  assert.deepEqual(res.workout.steps[0], { type: 'run', mode: 'time', durationSec: 300, label: '+15' });
  assert.deepEqual(res.workout.steps[1], { type: 'run', mode: 'time', durationSec: 300, label: 'HP/ 10k pace' });
  assert.deepEqual(res.workout.steps[2], { type: 'run', mode: 'time', durationSec: 300, label: '-15' });
  assert.deepEqual(res.workout.steps[3], { type: 'recover', mode: 'time', durationSec: 120, label: '' });
  assert.equal(res.warnings.length, 0);

  // Timed main set only (open Lap warmup/cooldown excluded from timed total): 3*(5+5+5+2) = 51m = 3060s
  assert.equal(calcTotalDurationSec(res.workout), 3060);
  assert.equal(secondsToDisplay(3060), '51:00');
});

test('buildIntervalsDescription uses 1h safety ceiling for Lap warmup/cooldown on Amazfit', () => {
  const desc = buildIntervalsDescription({
    warmup: { enabled: true, mode: 'lap', durationSec: 3600 },
    repeats: 3,
    steps: [
      { type: 'run', mode: 'time', durationSec: 300, label: '+15' },
      { type: 'run', mode: 'time', durationSec: 300, label: 'HP/ 10k pace' },
      { type: 'run', mode: 'time', durationSec: 300, label: '-15' },
      { type: 'recover', mode: 'time', durationSec: 120, label: '' }
    ],
    cooldown: { enabled: true, mode: 'lap', durationSec: 3600 }
  });

  const expected = [
    'Notes: 1) +15 | 2) HP/ 10k pace | 3) -15',
    '',
    'Warmup',
    '- 1h press lap intensity=warmup',
    '',
    'Main set 3x',
    '- Run 5m intensity=interval',
    '- Run 5m intensity=interval',
    '- Run 5m intensity=interval',
    '- Recover 2m intensity=recovery',
    '',
    'Cooldown',
    '- 1h press lap intensity=cooldown'
  ].join('\n');

  assert.equal(desc, expected);
  // Step lines themselves must NOT contain "10k" which Intervals.icu would parse as 10km distance!
  const stepLines = desc.split('\n').filter(l => l.startsWith('- '));
  for (const l of stepLines) {
    assert.ok(!/10k/i.test(l));
  }
});

test('parses Coach Screenshot 2: 5 * (7\' HP, 1:30\' recover)', () => {
  const ocr = `
Workout Name
5 * (7' HP, 1:30' recover)
Workout Steps
Warm Up
Lap Button Press
Repeat
5 Times
Run
7:00, HP
Recover
1:30
Cool Down
Lap Button Press
  `;

  const res = parseWorkoutText(ocr);
  assert.equal(res.workout.repeats, 5);
  assert.equal(res.workout.steps.length, 2);
  assert.deepEqual(res.workout.steps[0], { type: 'run', mode: 'time', durationSec: 420, label: 'HP' });
  assert.deepEqual(res.workout.steps[1], { type: 'recover', mode: 'time', durationSec: 90, label: '' });
  assert.equal(res.workout.warmup.mode, 'lap');
  assert.equal(res.workout.cooldown.mode, 'lap');
  assert.equal(res.warnings.length, 0);

  const desc = buildIntervalsDescription(res.workout);
  assert.match(desc, /- Run HP 7m intensity=interval/);
  assert.match(desc, /- Recover 1m30s intensity=recovery/);
});

test('parses Coach Screenshot 1: 4 * (10\', 2\') with Hebrew note', () => {
  const ocr = `
Workout Name
4 * (10', 2')
Workout Steps
Warm Up
Lap Button Press
Repeat
4 Times
Run
10:00, קצב חצי מרתון
Recover
2:00
Cool Down
Lap Button Press
  `;

  const res = parseWorkoutText(ocr);
  assert.equal(res.workout.repeats, 4);
  assert.equal(res.workout.steps.length, 2);
  assert.equal(res.workout.steps[0].durationSec, 600);
  assert.equal(res.workout.steps[1].durationSec, 120);
  assert.equal(res.warnings.length, 0);
});

test('parses shorthand CSV without parentheses: 3* 5\',5\',5\'', () => {
  const res = parseWorkoutText("3* 5',5',5'");
  assert.equal(res.workout.repeats, 3);
  assert.equal(res.workout.steps.length, 3);
  assert.equal(res.workout.steps[0].durationSec, 300);
  assert.equal(res.workout.steps[1].durationSec, 300);
  assert.equal(res.workout.steps[2].durationSec, 300);
});

test('verifyWorkoutDoc validates all 4 steps in multi-step repeat', () => {
  const expected = {
    warmup: { enabled: true, mode: 'lap', durationSec: 600 },
    repeats: 3,
    steps: [
      { type: 'run', mode: 'time', durationSec: 300 },
      { type: 'run', mode: 'time', durationSec: 300 },
      { type: 'run', mode: 'time', durationSec: 300 },
      { type: 'recover', mode: 'time', durationSec: 120 }
    ],
    cooldown: { enabled: true, mode: 'lap', durationSec: 600 }
  };

  const goodDoc = {
    steps: [
      { duration: 600, warmup: true, press_lap: true },
      {
        reps: 3,
        steps: [
          { duration: 300, intensity: 'interval' },
          { duration: 300, intensity: 'interval' },
          { duration: 300, intensity: 'interval' },
          { duration: 120, intensity: 'recovery' }
        ]
      },
      { duration: 600, cooldown: true, press_lap: true }
    ]
  };
  assert.equal(verifyWorkoutDoc(goodDoc, expected).ok, true);

  const missingStepDoc = {
    steps: [
      { duration: 600, warmup: true },
      { reps: 3, steps: [{ duration: 300 }, { duration: 300 }] },
      { duration: 600, cooldown: true }
    ]
  };
  const bad = verifyWorkoutDoc(missingStepDoc, expected);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.length >= 1);
});
