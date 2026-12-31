(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WorkoutParser = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function parseTimeToSeconds(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return Math.round(raw);
    }
    const s = String(raw)
      .trim()
      .replace(/[׳’′`]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/;/g, ':');

    if (!s) return null;

    // 1. Combined h/m/s format: "1h2m3s", "1m30s", "1m 30", "7m", "90s"
    const hmsMatch = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*)?(?:(\d+(?:\.\d+)?)\s*m(?:ins?|inutes?)?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:s(?:ecs?|econds?)?)?)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3]) && /[hms]/i.test(s)) {
      const h = hmsMatch[1] ? parseFloat(hmsMatch[1]) : 0;
      const m = hmsMatch[2] ? parseFloat(hmsMatch[2]) : 0;
      const sec = hmsMatch[3] ? parseFloat(hmsMatch[3]) : 0;
      return Math.round(h * 3600 + m * 60 + sec);
    }

    // 2. Colon format: "HH:MM:SS" or "MM:SS"
    const colonMatch = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*['"m]?$/i);
    if (colonMatch) {
      if (colonMatch[3] !== undefined) {
        return parseInt(colonMatch[1], 10) * 3600 + parseInt(colonMatch[2], 10) * 60 + parseInt(colonMatch[3], 10);
      }
      return parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
    }

    // 3. Explicit seconds
    const secOnly = s.match(/^(\d+)\s*(?:s|sec|secs|seconds|")$/i);
    if (secOnly) return parseInt(secOnly[1], 10);

    // 4. Plain minutes (optional decimal or trailing ')
    const minOnly = s.match(/^(\d+(?:\.\d+)?)\s*'?$/);
    if (minOnly) return Math.round(parseFloat(minOnly[1]) * 60);

    return null;
  }

  function cleanLabel(str) {
    return String(str || '')
      .replace(/^[\s,.:;|•\-—–=≡]+/, '')
      .replace(/[\s,.:;|•=≡]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanLabelPreserveSign(str) {
    // Preserve leading +/- for pace cues like "+15" or "-15", only strip comma/colon/OCR noise
    return String(str || '')
      .replace(/^[\s,.:;|•=≡]+/, '')
      .replace(/[\s,.:;|•=≡]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isLapText(str) {
    return /lap\s*button|press\s*lap|לחיצה|לאפ/i.test(String(str || ''));
  }

  /**
   * Extract a time value and trailing coach label from a Garmin step line.
   * Examples:
   *   "5:00, +15"           -> { seconds: 300, label: "+15" }
   *   "5:00, HP/ 10k pace"  -> { seconds: 300, label: "HP/ 10k pace" }
   *   "5:00, -15"           -> { seconds: 300, label: "-15" }
   *   "7:00, HP"            -> { seconds: 420, label: "HP" }
   *   "1:30' recover"       -> { seconds: 90,  label: "" }
   */
  function extractTimeToken(segment) {
    if (!segment) return null;
    const s = String(segment)
      .replace(/[׳’′`]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/;/g, ':')
      .trim();

    // Priority 1: MM:SS or HH:MM:SS
    let m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*['"m]?/i);
    if (m) {
      const sec = m[3] !== undefined
        ? parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10)
        : parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const after = s.slice(m.index + m[0].length);
      const before = s.slice(0, m.index);
      const rawLabel = (cleanLabelPreserveSign(after) || cleanLabel(before))
        .replace(/^(?:recover(?:y)?|rest|run)\b/i, '')
        .trim();
      return { seconds: sec, label: cleanLabelPreserveSign(rawLabel) };
    }

    // Priority 2: XmYs / Xm / Xs
    m = s.match(/(\d+)\s*m(?:ins?|inutes?)?\s*(\d+)\s*s(?:ecs?|econds?)?/i);
    if (m) {
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const after = s.slice(m.index + m[0].length);
      const before = s.slice(0, m.index);
      return { seconds: sec, label: cleanLabelPreserveSign(after || before) };
    }

    m = s.match(/(\d+(?:\.\d+)?)\s*(h|m|s|min|mins|minute|minutes|sec|secs|seconds)\b/i);
    if (m) {
      const val = parseFloat(m[1]);
      const unit = m[2].toLowerCase();
      let sec = val * 60;
      if (unit.startsWith('h')) sec = val * 3600;
      else if (unit.startsWith('s')) sec = val;
      const after = s.slice(m.index + m[0].length);
      const before = s.slice(0, m.index);
      const rawLabel = (cleanLabelPreserveSign(after) || cleanLabel(before))
        .replace(/^(?:recover(?:y)?|rest|run)\b/i, '')
        .trim();
      return { seconds: Math.round(sec), label: cleanLabelPreserveSign(rawLabel) };
    }

    // Priority 3: OCR colon-as-dot ("1.30" or "5.00" with exactly 2 trailing digits 00-59)
    m = s.match(/(\d{1,2})\.([0-5]\d)(?!\d|\s*(?:km|mi|min|mins|m|s|sec)\b)\s*'?/i);
    if (m) {
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const after = s.slice(m.index + m[0].length);
      const before = s.slice(0, m.index);
      return { seconds: sec, label: cleanLabelPreserveSign(after || before) };
    }

    // Priority 4: Minutes with prime mark or bare number ("5'", "10'", "2")
    m = s.match(/(\d+(?:\.\d+)?)\s*'/);
    if (m) {
      const after = s.slice(m.index + m[0].length);
      const before = s.slice(0, m.index);
      const rawLabel = cleanLabelPreserveSign(after || before)
        .replace(/\b(recover|recovery|rest|run)\b/gi, '')
        .trim();
      return { seconds: Math.round(parseFloat(m[1]) * 60), label: cleanLabelPreserveSign(rawLabel) };
    }

    m = s.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const after = s.slice(m.index + m[0].length);
      const rawLabel = cleanLabelPreserveSign(after)
        .replace(/\b(recover|recovery|rest|run)\b/gi, '')
        .trim();
      return { seconds: Math.round(parseFloat(m[1]) * 60), label: cleanLabelPreserveSign(rawLabel) };
    }

    return null;
  }

  function secondsToIntervalsDuration(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (sec === 0) return '0s';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    let out = '';
    if (h > 0) out += `${h}h`;
    if (m > 0) out += `${m}m`;
    if (s > 0) out += `${s}s`;
    return out || '0s';
  }

  function secondsToDisplay(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const ss = String(s).padStart(2, '0');
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    return `${m}:${ss}`;
  }

  function normalizeLines(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/[׳’′`]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/[×]/g, '*')
      .replace(/;/g, ':')
      .split('\n')
      .map(line => line
        // Strip Garmin Edit screen drag handles / stray icons on line edges
        .replace(/^[\s|•°oO0]{0,2}(?=[A-Za-zא-ת])/g, (m) => (/^[oO0]$/.test(m.trim()) ? m : ''))
        .replace(/[\s≡=]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      )
      .filter(Boolean);
  }

  function detectStepHeader(line) {
    // Matches: "Run", "Run 5:00, +15", "ריצה 5:00", "Recover", "Recovery 2:00", "Rest 1:30"
    let m = line.match(/^(?:Run|ריצה)(?:\s+(.+))?$/i);
    if (m) return { type: 'run', rest: (m[1] || '').trim() };

    m = line.match(/^(?:Recover(?:y)?|התאוששות)(?:\s+(.+))?$/i);
    if (m) return { type: 'recover', rest: (m[1] || '').trim() };

    m = line.match(/^(?:Rest|מנוחה)(?:\s+(.+))?$/i);
    if (m) return { type: 'rest', rest: (m[1] || '').trim() };

    return null;
  }

  function parseStepContent(type, content) {
    const c = String(content || '').trim();
    if (!c) return null;
    if (isLapText(c)) {
      return {
        type,
        mode: 'lap',
        durationSec: type === 'run' ? 300 : 60,
        label: ''
      };
    }
    const tok = extractTimeToken(c);
    if (tok && tok.seconds >= 5 && tok.seconds <= 10800) {
      return {
        type,
        mode: 'time',
        durationSec: tok.seconds,
        label: tok.label || ''
      };
    }
    return null;
  }

  /**
   * Parse Garmin Connect Preview OR Edit screenshots, as well as shorthand text.
   * Supports ANY number of steps inside Repeat (e.g. 3* [5:00 +15, 5:00 HP/10k, 5:00 -15, 2:00 recover]).
   */
  function parseWorkoutText(rawText) {
    const lines = normalizeLines(rawText);
    const warnings = [];
    const matched = {
      repeats: false,
      steps: false,
      warmup: false,
      cooldown: false
    };

    let warmup = { enabled: true, mode: 'time', durationSec: 600 };
    let cooldown = { enabled: true, mode: 'time', durationSec: 600 };
    let repeats = null;
    let steps = [];
    let headerName = '';

    // Extract Garmin workout title line if present (e.g. "3* 5',5',5'" or "5 * (7' HP, 1:30' recover)")
    for (const line of lines) {
      if (/^workout\s*steps$/i.test(line)) break;
      if (/^(cancel|preview|update|options|workout\s*name|\d{1,2}:\d{2})$/i.test(line)) continue;
      if (/\d+\s*[\*xX]/.test(line)) {
        headerName = line;
        break;
      }
    }

    // --- 1. Sequential state-machine parser for Garmin Workout Steps ---
    let section = 'header';
    let pendingStepType = null;
    let awaitingRepeatCount = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Ignore UI chrome on Edit/Preview screens
      if (/^(cancel|preview|update|options|schedule\s*workout|\+?\s*add\s*step|workout\s*name)$/i.test(line)) {
        continue;
      }
      if (/^workout\s*notes/i.test(line)) {
        section = 'notes';
        pendingStepType = null;
        continue;
      }
      if (/^workout\s*steps$/i.test(line)) {
        section = 'steps';
        continue;
      }

      if (section === 'notes') continue;

      if (/^warm\s*up\b|^חימום\b/i.test(line)) {
        section = 'warmup';
        pendingStepType = null;
        const inline = line.replace(/^(?:warm\s*up|חימום)\s*[:\-]?\s*/i, '').trim();
        if (inline) {
          const wu = parseStepContent('warmup', inline);
          if (wu) {
            warmup = { enabled: true, mode: wu.mode, durationSec: wu.mode === 'lap' ? 3600 : wu.durationSec };
            matched.warmup = true;
          }
        }
        continue;
      }

      if (/^cool\s*down\b|^שחרור\b/i.test(line)) {
        section = 'cooldown';
        pendingStepType = null;
        const inline = line.replace(/^(?:cool\s*down|שחרור)\s*[:\-]?\s*/i, '').trim();
        if (inline) {
          const cd = parseStepContent('cooldown', inline);
          if (cd) {
            cooldown = { enabled: true, mode: cd.mode, durationSec: cd.mode === 'lap' ? 3600 : cd.durationSec };
            matched.cooldown = true;
          }
        }
        continue;
      }

      if (/^repeat\b/i.test(line) || /^(\d{1,2})\s*(?:times|חזרות)\b/i.test(line)) {
        section = 'repeat';
        pendingStepType = null;
        const rm = line.match(/(\d{1,2})\s*(?:times|time|x|חזרות)?/i);
        if (rm) {
          const n = parseInt(rm[1], 10);
          if (n >= 1 && n <= 50) {
            repeats = n;
            matched.repeats = true;
            awaitingRepeatCount = false;
            continue;
          }
        }
        awaitingRepeatCount = true;
        continue;
      }

      if (section === 'warmup' && !matched.warmup) {
        const wu = parseStepContent('warmup', line);
        if (wu) {
          warmup = { enabled: true, mode: wu.mode, durationSec: wu.mode === 'lap' ? 3600 : wu.durationSec };
          matched.warmup = true;
        }
        continue;
      }

      if (section === 'cooldown' && !matched.cooldown) {
        const cd = parseStepContent('cooldown', line);
        if (cd) {
          cooldown = { enabled: true, mode: cd.mode, durationSec: cd.mode === 'lap' ? 3600 : cd.durationSec };
          matched.cooldown = true;
        }
        continue;
      }

      if (section === 'repeat') {
        if (awaitingRepeatCount) {
          const rm = line.match(/(\d{1,2})\s*(?:times|time|x|חזרות)?/i);
          if (rm) {
            const n = parseInt(rm[1], 10);
            if (n >= 1 && n <= 50) {
              repeats = n;
              matched.repeats = true;
              awaitingRepeatCount = false;
              continue;
            }
          }
          awaitingRepeatCount = false;
        }

        const hdr = detectStepHeader(line);
        if (hdr) {
          if (hdr.rest) {
            const parsed = parseStepContent(hdr.type, hdr.rest);
            if (parsed) {
              steps.push(parsed);
              matched.steps = true;
              pendingStepType = null;
            } else {
              pendingStepType = hdr.type;
            }
          } else {
            pendingStepType = hdr.type;
          }
          continue;
        }

        if (pendingStepType) {
          const parsed = parseStepContent(pendingStepType, line);
          if (parsed) {
            steps.push(parsed);
            matched.steps = true;
            pendingStepType = null;
          }
          continue;
        }

        // Unlabeled time line inside repeat (rare OCR miss on "Run"/"Recover"): infer run unless after last run
        const fallback = parseStepContent('run', line);
        if (fallback && /\d:\d{2}/.test(line)) {
          steps.push(fallback);
          matched.steps = true;
        }
      }
    }

    // --- 2. Shorthand fallback if structured steps were missing ---
    if (!matched.steps || !matched.repeats) {
      const fullText = lines.join('\n');

      // Case A: "5 * (7' HP, 1:30' recover)" or "3 * (5', 5', 5', 2')"
      const parenMatch = fullText.match(/(\d{1,2})\s*[\*xX]\s*\(([^)]+)\)/);
      // Case B: "3* 5',5',5'" (no parentheses, comma-separated)
      const csvMatch = !parenMatch
        ? fullText.match(/(\d{1,2})\s*[\*xX]\s*(\d{1,2}(?:[:.]\d{2}|['m])?(?:\s*,\s*\d{1,2}(?:[:.]\d{2}|['m])?)+)/)
        : null;
      // Case C: "5x 7m 1m30s" (space/slash separated pair)
      const flatMatch = !parenMatch && !csvMatch
        ? fullText.match(/(\d{1,2})\s*[\*xX]\s*(\d{1,2}(?:[:.]\d{2}|m\d{1,2}s?|[ms']?))\s*(?:[\/,\-]|\s+)(?:\s*(?:rest|recover|recovery)\s*)?(\d{1,2}(?:[:.]\d{2}|m\d{1,2}s?|[ms']))/i)
        : null;

      if (parenMatch || csvMatch) {
        const match = parenMatch || csvMatch;
        const sRep = parseInt(match[1], 10);
        if (!matched.repeats && sRep >= 1 && sRep <= 50) {
          repeats = sRep;
          matched.repeats = true;
        }
        if (!matched.steps) {
          const parts = match[2].split(',').map(p => p.trim()).filter(Boolean);
          const parsedParts = parts.map((part, idx) => {
            const isRec = /recover|recovery|rest/i.test(part) || (parts.length === 2 && idx === 1);
            const tok = extractTimeToken(part);
            if (!tok) return null;
            return {
              type: isRec ? 'recover' : 'run',
              mode: 'time',
              durationSec: tok.seconds,
              label: isRec ? '' : (tok.label || '')
            };
          }).filter(Boolean);

          if (parsedParts.length > 0) {
            steps = parsedParts;
            matched.steps = true;
          }
        }
      } else if (flatMatch) {
        const sRep = parseInt(flatMatch[1], 10);
        if (!matched.repeats && sRep >= 1 && sRep <= 50) {
          repeats = sRep;
          matched.repeats = true;
        }
        if (!matched.steps) {
          const sRun = extractTimeToken(flatMatch[2]);
          const sRest = extractTimeToken(flatMatch[3]);
          if (sRun) steps.push({ type: 'run', mode: 'time', durationSec: sRun.seconds, label: sRun.label || '' });
          if (sRest) steps.push({ type: 'recover', mode: 'time', durationSec: sRest.seconds, label: '' });
          if (steps.length > 0) matched.steps = true;
        }
      }
    }

    // --- 3. Safe fallbacks + explicit warnings ---
    if (!matched.repeats) {
      repeats = 3;
      warnings.push('מספר חזרות לא זוהה בבירור — הוזן 3 כברירת מחדל. נא לבדוק.');
    }
    if (!matched.steps || steps.length === 0) {
      steps = [
        { type: 'run', mode: 'time', durationSec: 300, label: '' },
        { type: 'recover', mode: 'time', durationSec: 90, label: '' }
      ];
      warnings.push('שלבי הסט העיקרי לא זוהו בבירור — נא לערוך ידנית.');
    }

    const workout = {
      name: '',
      warmup,
      repeats,
      steps,
      cooldown
    };
    workout.name = headerName || buildWorkoutName(workout);

    return {
      workout,
      matched,
      warnings
    };
  }

  function buildWorkoutName(w) {
    const parts = (w.steps || []).map(s => {
      const dur = s.mode === 'lap' ? 'Lap' : secondsToDisplay(s.durationSec);
      const lbl = s.label ? ` ${s.label}` : '';
      return `${dur}${lbl}`;
    });
    if (parts.length === 0) return `${w.repeats}x`;
    return `${w.repeats} * (${parts.join(', ')})`;
  }

  /**
   * Decide whether a label is safe to put inline before duration in Intervals.icu syntax.
   * Anything with digits (like "10k", "+15", "-15") can collide with distance/power/duration parsing.
   */
  function isInlineSafeLabel(label) {
    if (!label) return false;
    return !/\d/.test(label) && /^[A-Za-z][A-Za-z\s\-/]{0,16}$/.test(label.trim());
  }

  function stepIntensity(type) {
    if (type === 'recover') return 'recovery';
    if (type === 'rest') return 'rest';
    return 'interval';
  }

  function stepKeyword(type) {
    if (type === 'recover') return 'Recover';
    if (type === 'rest') return 'Rest';
    return 'Run';
  }

  /**
   * Build Intervals.icu workout description text supporting multi-step repeats and per-step `press lap`.
   * Rules enforced:
   * 1. EVERY step keeps an explicit integer duration (Intervals.icu requires it even with `press lap`).
   * 2. Labels containing digits (like "+15", "10k pace", "-15") go in top plain-text notes so they
   *    can NEVER be misparsed as distance ("10km") or power/duration tokens.
   * 3. Warmup / Cooldown headers stand alone on their line (no leading hyphen).
   * 4. Blank lines separate Warmup, Main set repeat block, and Cooldown.
   * 5. Explicit intensity= tags on every step for Amazfit/Zepp reliability.
   */
  function buildIntervalsDescription(workout) {
    const lines = [];
    const noteItems = [];

    const steps = Array.isArray(workout.steps) ? workout.steps : [];
    steps.forEach((s, idx) => {
      if (s.label && !isInlineSafeLabel(s.label)) {
        noteItems.push(`${idx + 1}) ${s.label}`);
      }
    });

    if (noteItems.length > 0) {
      lines.push(`Notes: ${noteItems.join(' | ')}`);
      lines.push('');
    }

    if (workout.warmup && workout.warmup.enabled) {
      const fallback = workout.warmup.mode === 'lap' ? 3600 : 600;
      const dur = workout.warmup.durationSec > 0 ? workout.warmup.durationSec : fallback;
      const lap = workout.warmup.mode === 'lap' ? ' press lap' : '';
      lines.push('Warmup');
      lines.push(`- ${secondsToIntervalsDuration(dur)}${lap} intensity=warmup`);
      lines.push('');
    }

    const repeats = Math.max(1, Math.round(Number(workout.repeats) || 1));
    lines.push(`Main set ${repeats}x`);

    for (const s of steps) {
      const fallback = s.mode === 'lap' ? 3600 : 60;
      const dur = s.durationSec > 0 ? s.durationSec : fallback;
      const lap = s.mode === 'lap' ? ' press lap' : '';
      const kw = stepKeyword(s.type);
      const safeLbl = isInlineSafeLabel(s.label) ? ` ${s.label.trim()}` : '';
      const intensity = stepIntensity(s.type);
      lines.push(`- ${kw}${safeLbl} ${secondsToIntervalsDuration(dur)}${lap} intensity=${intensity}`);
    }

    if (workout.cooldown && workout.cooldown.enabled) {
      const fallback = workout.cooldown.mode === 'lap' ? 3600 : 600;
      const dur = workout.cooldown.durationSec > 0 ? workout.cooldown.durationSec : fallback;
      const lap = workout.cooldown.mode === 'lap' ? ' press lap' : '';
      lines.push('');
      lines.push('Cooldown');
      lines.push(`- ${secondsToIntervalsDuration(dur)}${lap} intensity=cooldown`);
    }

    return lines.join('\n');
  }

  function calcTotalDurationSec(workout) {
    // Exclude open Lap steps from timed total so a 60m Amazfit safety ceiling doesn't inflate the displayed duration
    const wu = (workout.warmup && workout.warmup.enabled && workout.warmup.mode !== 'lap')
      ? (workout.warmup.durationSec || 0) : 0;
    const cd = (workout.cooldown && workout.cooldown.enabled && workout.cooldown.mode !== 'lap')
      ? (workout.cooldown.durationSec || 0) : 0;
    const rep = Math.max(1, Math.round(Number(workout.repeats) || 1));
    const inner = (workout.steps || []).reduce((sum, s) => sum + (s.mode === 'lap' ? 0 : (s.durationSec || 0)), 0);
    return wu + rep * inner + cd;
  }

  function hasLapFlag(step) {
    return Boolean(step && (step.press_lap || step.pressLap));
  }

  function verifyWorkoutDoc(workoutDoc, expected) {
    const issues = [];
    const summary = [];

    if (!workoutDoc || !Array.isArray(workoutDoc.steps) || workoutDoc.steps.length === 0) {
      return {
        ok: false,
        issues: ['Intervals.icu לא החזיר שלבים מובנים (workout_doc.steps ריק).'],
        summary: []
      };
    }

    const expWu = Boolean(expected.warmup && expected.warmup.enabled);
    const expCd = Boolean(expected.cooldown && expected.cooldown.enabled);
    const expWuSec = expWu ? (expected.warmup.durationSec || 600) : 0;
    const expCdSec = expCd ? (expected.cooldown.durationSec || 600) : 0;
    const expSteps = Array.isArray(expected.steps) ? expected.steps : [];

    let foundWarmup = false;
    let foundCooldown = false;
    let foundRepeat = null;

    for (const step of workoutDoc.steps) {
      if (step.reps && Array.isArray(step.steps)) {
        foundRepeat = step;
        const inner = step.steps.map(s => {
          const tag = s.intensity || (s.recovery ? 'recovery' : 'step');
          const lapTag = hasLapFlag(s) ? ' · Lap' : '';
          return `${secondsToDisplay(s.duration || 0)}${lapTag} (${tag})`;
        }).join(' / ');
        summary.push(`🔁 ${step.reps}x: ${inner}`);
      } else if (step.warmup || step.intensity === 'warmup') {
        foundWarmup = true;
        const lapTag = hasLapFlag(step) || (expWu && expected.warmup.mode === 'lap') ? ' · Lap' : '';
        summary.push(`🔥 חימום: ${secondsToDisplay(step.duration || 0)}${lapTag}`);
        if (expWu && Math.abs((step.duration || 0) - expWuSec) > 1) {
          issues.push(`משך החימום שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expWuSec)}).`);
        }
      } else if (step.cooldown || step.intensity === 'cooldown') {
        foundCooldown = true;
        const lapTag = hasLapFlag(step) || (expCd && expected.cooldown.mode === 'lap') ? ' · Lap' : '';
        summary.push(`🧊 שחרור: ${secondsToDisplay(step.duration || 0)}${lapTag}`);
        if (expCd && Math.abs((step.duration || 0) - expCdSec) > 1) {
          issues.push(`משך השחרור שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expCdSec)}).`);
        }
      } else {
        summary.push(`• ${secondsToDisplay(step.duration || 0)}${step.text ? ` (${step.text})` : ''}`);
      }
    }

    if (expWu && !foundWarmup) issues.push('החימום חסר בתשובת Intervals.icu!');
    if (expCd && !foundCooldown) issues.push('השחרור חסר בתשובת Intervals.icu!');

    if (!foundRepeat) {
      issues.push('בלוק החזרות (Repeat) חסר בתשובת Intervals.icu!');
    } else {
      if (foundRepeat.reps !== expected.repeats) {
        issues.push(`מספר החזרות שחזר (${foundRepeat.reps}) שונה מהמצופה (${expected.repeats}).`);
      }
      if (foundRepeat.steps.length !== expSteps.length) {
        issues.push(`מספר השלבים בתוך החזרה שחזר (${foundRepeat.steps.length}) שונה מהמצופה (${expSteps.length}).`);
      }
      const checkCount = Math.min(foundRepeat.steps.length, expSteps.length);
      for (let i = 0; i < checkCount; i++) {
        const got = foundRepeat.steps[i];
        const exp = expSteps[i];
        const expSec = exp.durationSec || 60;
        if (Math.abs((got.duration || 0) - expSec) > 1) {
          issues.push(`שלב ${i + 1}: חזר ${secondsToDisplay(got.duration || 0)} במקום ${secondsToDisplay(expSec)}.`);
        }
      }
    }

    return {
      ok: issues.length === 0,
      issues,
      summary
    };
  }

  return {
    parseTimeToSeconds,
    extractTimeToken,
    secondsToIntervalsDuration,
    secondsToDisplay,
    parseWorkoutText,
    buildWorkoutName,
    buildIntervalsDescription,
    calcTotalDurationSec,
    verifyWorkoutDoc
  };
}));
