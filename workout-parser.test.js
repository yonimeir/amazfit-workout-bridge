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

test('secondsToIntervalsDuration outputs exact integer Intervals.icu syntax', () => {
  assert.equal(secondsToIntervalsDuration(420), '7m');
  assert.equal(secondsToIntervalsDuration(90), '1m30s');
  assert.equal(secondsToIntervalsDuration(45), '45s');
  assert.equal(secondsToIntervalsDuration(600), '10m');
  assert.equal(secondsToIntervalsDuration(120), '2m');
  assert.equal(secondsToIntervalsDuration(3690), '1h1m30s');
});

test('secondsToDisplay formats MM:SS cleanly', () => {
  assert.equal(secondsToDisplay(420), '7:00');
  assert.equal(secondsToDisplay(90), '1:30');
  assert.equal(secondsToDisplay(45), '0:45');
  assert.equal(secondsToDisplay(3750), '1:02:30');
});

test('parses Coach Screenshot 2 EXACT OCR text with auto Lap Press on Warmup/Cooldown', () => {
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
  assert.equal(res.workout.runSec, 420);
  assert.equal(res.workout.restSec, 90);
  assert.equal(res.workout.runLabel, 'HP');
  assert.equal(res.workout.warmupSec, 600);
  assert.equal(res.workout.cooldownSec, 600);
  assert.equal(res.workout.warmupLap, true);
  assert.equal(res.workout.cooldownLap, true);
  assert.equal(res.workout.runLap, false);
  assert.equal(res.workout.restLap, false);
  assert.equal(res.warnings.length, 0);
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
  assert.equal(res.workout.runSec, 600);
  assert.equal(res.workout.restSec, 120);
  assert.equal(res.workout.warmupLap, true);
  assert.equal(res.workout.cooldownLap, true);
  assert.equal(res.warnings.length, 0);
});

test('parses Lap Button Press on Run/Recover steps too', () => {
  const ocr = `
Warm Up
10:00
Repeat
3 Times
Run
Lap Button Press
Recover
1:30
Cool Down
5:00
  `;
  const res = parseWorkoutText(ocr);
  assert.equal(res.workout.warmupLap, false);
  assert.equal(res.workout.warmupSec, 600);
  assert.equal(res.workout.runLap, true);
  assert.equal(res.workout.restLap, false);
  assert.equal(res.workout.restSec, 90);
  assert.equal(res.workout.cooldownLap, false);
  assert.equal(res.workout.cooldownSec, 300);
  assert.equal(res.warnings.length, 0);
});

test('parses shorthand and OCR typos (; and .)', () => {
  const r1 = parseWorkoutText("5 * (7' HP, 1:30' recover)");
  assert.equal(r1.workout.repeats, 5);
  assert.equal(r1.workout.runSec, 420);
  assert.equal(r1.workout.restSec, 90);
  assert.equal(r1.workout.runLabel, 'HP');

  const r2 = parseWorkoutText('6x (3:00, 1:30)');
  assert.equal(r2.workout.repeats, 6);
  assert.equal(r2.workout.runSec, 180);
  assert.equal(r2.workout.restSec, 90);

  const r3 = parseWorkoutText('5x 7m 1m30s');
  assert.equal(r3.workout.repeats, 5);
  assert.equal(r3.workout.runSec, 420);
  assert.equal(r3.workout.restSec, 90);

  const r4 = parseWorkoutText('Repeat 5 Times\nRun\n7;00\nRecover\n1;30');
  assert.equal(r4.workout.repeats, 5);
  assert.equal(r4.workout.runSec, 420);
  assert.equal(r4.workout.restSec, 90);

  const r5 = parseWorkoutText('Repeat 5 Times\nRun\n7.00\nRecover\n1.30');
  assert.equal(r5.workout.repeats, 5);
  assert.equal(r5.workout.runSec, 420);
  assert.equal(r5.workout.restSec, 90);
});

test('buildIntervalsDescription supports per-step press lap with explicit durations', () => {
  const desc = buildIntervalsDescription({
    repeats: 5,
    runSec: 420,
    restSec: 90,
    warmupSec: 600,
    cooldownSec: 600,
    restType: 'recovery',
    runLabel: 'HP',
    warmupLap: true,
    runLap: false,
    restLap: true,
    cooldownLap: true
  });

  const expected = [
    'Warmup',
    '- 10m press lap intensity=warmup',
    '',
    'Main set 5x',
    '- Run HP 7m intensity=interval',
    '- Recover 1m30s press lap intensity=recovery',
    '',
    'Cooldown',
    '- 10m press lap intensity=cooldown'
  ].join('\n');

  assert.equal(desc, expected);
  assert.ok(!/\d+\.\d+m/.test(desc));
});

test('buildIntervalsDescription omits press lap when all per-step flags are false', () => {
  const desc = buildIntervalsDescription({
    repeats: 5,
    runSec: 420,
    restSec: 90,
    warmupSec: 600,
    cooldownSec: 300,
    restType: 'rest',
    runLabel: '',
    warmupLap: false,
    runLap: false,
    restLap: false,
    cooldownLap: false
  });

  assert.equal(desc, [
    'Warmup',
    '- 10m intensity=warmup',
    '',
    'Main set 5x',
    '- Run 7m intensity=interval',
    '- Rest 1m30s intensity=rest',
    '',
    'Cooldown',
    '- 5m intensity=cooldown'
  ].join('\n'));
});

test('buildIntervalsDescription keeps step if Lap flag is on even with 0 sec', () => {
  const desc = buildIntervalsDescription({
    repeats: 4,
    runSec: 600,
    restSec: 0,
    warmupSec: 0,
    cooldownSec: 0,
    restType: 'recovery',
    runLabel: '',
    warmupLap: true,
    runLap: false,
    restLap: true,
    cooldownLap: false
  });

  assert.equal(desc, [
    'Warmup',
    '- 10m press lap intensity=warmup',
    '',
    'Main set 4x',
    '- Run 10m intensity=interval',
    '- Recover 1m press lap intensity=recovery'
  ].join('\n'));
});

test('calcTotalDurationSec computes exact workout length', () => {
  const total = calcTotalDurationSec({
    warmupSec: 600,
    repeats: 5,
    runSec: 420,
    restSec: 90,
    cooldownSec: 600,
    warmupLap: true,
    cooldownLap: true
  });
  assert.equal(total, 3750);
  assert.equal(secondsToDisplay(total), '1:02:30');
});

test('verifyWorkoutDoc passes on valid response and catches missing steps', () => {
  const expected = {
    warmupSec: 600,
    repeats: 5,
    runSec: 420,
    restSec: 90,
    cooldownSec: 600,
    warmupLap: true,
    cooldownLap: true
  };

  const goodDoc = {
    steps: [
      { duration: 600, warmup: true, intensity: 'warmup', press_lap: true },
      {
        reps: 5,
        steps: [
          { duration: 420, intensity: 'interval', text: 'Run HP' },
          { duration: 90, intensity: 'recovery', text: 'Recover' }
        ]
      },
      { duration: 600, cooldown: true, intensity: 'cooldown', press_lap: true }
    ]
  };
  assert.equal(verifyWorkoutDoc(goodDoc, expected).ok, true);

  const brokenDoc = {
    steps: [{ reps: 5, steps: [{ duration: 420 }] }]
  };
  const badRes = verifyWorkoutDoc(brokenDoc, expected);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.issues.length >= 3);
});
