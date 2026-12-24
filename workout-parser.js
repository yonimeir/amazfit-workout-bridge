(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WorkoutParser = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Parse a time string into integer seconds.
   * Supports: "7:00", "1:30", "1:30'", "1;30", "1m30s", "1m 30", "90s", "1.5m", "7'", "7"
   * Returns null if invalid.
   */
  function parseTimeToSeconds(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return Math.round(raw);
    }
    const s = String(raw)
      .trim()
      .replace(/[׳’′]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/;/g, ':');

    if (!s) return null;

    // 1. Combined h/m/s format: "1h2m3s", "1m30s", "1m 30", "7m", "90s"
    const hmsMatch = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*)?(?:(\d+(?:\.\d+)?)\s*m(?:ins?|inutes?)?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:s(?:ecs?|econds?)?)?)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
      // Avoid matching a bare number like "10" as seconds in hmsMatch (let rule 4 handle bare minutes)
      const hasUnit = /[hms]/i.test(s);
      if (hasUnit) {
        const h = hmsMatch[1] ? parseFloat(hmsMatch[1]) : 0;
        const m = hmsMatch[2] ? parseFloat(hmsMatch[2]) : 0;
        const sec = hmsMatch[3] ? parseFloat(hmsMatch[3]) : 0;
        return Math.round(h * 3600 + m * 60 + sec);
      }
    }

    // 2. Colon format: "HH:MM:SS" or "MM:SS" (with optional trailing ' or m)
    const colonMatch = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*['"m]?$/i);
    if (colonMatch) {
      if (colonMatch[3] !== undefined) {
        return parseInt(colonMatch[1], 10) * 3600 + parseInt(colonMatch[2], 10) * 60 + parseInt(colonMatch[3], 10);
      }
      return parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
    }

    // 3. Explicit seconds: "90s", "45sec"
    const secOnly = s.match(/^(\d+)\s*(?:s|sec|secs|seconds|")$/i);
    if (secOnly) {
      return parseInt(secOnly[1], 10);
    }

    // 4. Plain minutes (optional decimal or trailing '): "7", "7'", "1.5"
    const minOnly = s.match(/^(\d+(?:\.\d+)?)\s*'?$/);
    if (minOnly) {
      return Math.round(parseFloat(minOnly[1]) * 60);
    }

    return null;
  }

  /**
   * Extract a time value from inside an arbitrary segment like "7' HP" or "1:30' recover" or "1m30s rest".
   * Returns { seconds, label } or null.
   */
  function extractTimeToken(segment) {
    if (!segment) return null;
    const s = String(segment)
      .replace(/[׳’′]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/;/g, ':')
      .trim();

    // Priority 1: Explicit MM:SS (e.g. "1:30", "7:00", "01:30'")
    let m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*['"m]?/i);
    if (m) {
      const sec = m[3] !== undefined
        ? parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10)
        : parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const label = cleanLabel(s.replace(m[0], ' '));
      return { seconds: sec, label };
    }

    // Priority 2: Explicit XmYs / Xm / Xs (e.g. "1m30s", "7m", "90s")
    m = s.match(/(\d+)\s*m(?:ins?|inutes?)?\s*(\d+)\s*s(?:ecs?|econds?)?/i);
    if (m) {
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      return { seconds: sec, label: cleanLabel(s.replace(m[0], ' ')) };
    }

    m = s.match(/(\d+(?:\.\d+)?)\s*(h|m|s|min|mins|minute|minutes|sec|secs|seconds)\b/i);
    if (m) {
      const val = parseFloat(m[1]);
      const unit = m[2].toLowerCase();
      let sec = val * 60;
      if (unit.startsWith('h')) sec = val * 3600;
      else if (unit.startsWith('s')) sec = val;
      return { seconds: Math.round(sec), label: cleanLabel(s.replace(m[0], ' ')) };
    }

    // Priority 3: OCR colon-as-dot for two-digit seconds (e.g. "1.30'" or "1.30" or "7.00")
    // Only treat as MM:SS if trailing digits are 00-59, length is exactly 2, and not followed by a unit like m/km/s.
    m = s.match(/(\d{1,2})\.([0-5]\d)(?!\d|\s*(?:km|mi|min|mins|m|s|sec)\b)\s*'?/i);
    if (m) {
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      return { seconds: sec, label: cleanLabel(s.replace(m[0], ' ')) };
    }

    // Priority 4: Minutes with prime mark or plain number (e.g. "7'", "10'", "2")
    m = s.match(/(\d+(?:\.\d+)?)\s*'/);
    if (m) {
      return { seconds: Math.round(parseFloat(m[1]) * 60), label: cleanLabel(s.replace(m[0], ' ')) };
    }

    m = s.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      return { seconds: Math.round(parseFloat(m[1]) * 60), label: cleanLabel(s.replace(m[0], ' ')) };
    }

    return null;
  }

  function cleanLabel(str) {
    return String(str || '')
      .replace(/\b(recover|recovery|rest|run|easy|lap|button|press|times)\b/gi, '')
      .replace(/^[\s,.:;|•\-/]+|[\s,.:;|•\-/]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Format integer seconds into exact Intervals.icu duration syntax.
   * Examples: 420 -> "7m", 90 -> "1m30s", 45 -> "45s", 3600 -> "1h", 3690 -> "1h1m30s"
   */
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

  /**
   * Format integer seconds for UI display ("MM:SS" or "H:MM:SS").
   */
  function secondsToDisplay(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const ss = String(s).padStart(2, '0');
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    }
    return `${m}:${ss}`;
  }

  /**
   * Normalize OCR text from Garmin Connect screenshots or WhatsApp messages.
   */
  function normalizeText(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/[׳’′`]/g, "'")
      .replace(/[״”″]/g, '"')
      .replace(/[×]/g, '*')
      .replace(/;/g, ':')
      .replace(/[^\S\n]+/g, ' ');
  }

  /**
   * Parse Garmin Connect screenshot OCR text OR shorthand coach text.
   * Returns:
   * {
   *   workout: {
   *     name, repeats, runSec, restSec, warmupSec, cooldownSec,
   *     restType: 'recovery' | 'rest',
   *     runLabel, usePressLap: false
   *   },
   *   matched: { repeats, run, rest, warmup, cooldown },
   *   warnings: string[],
   *   detectedWarmupLap: boolean,
   *   detectedCooldownLap: boolean
   * }
   */
  function parseWorkoutText(rawText) {
    const text = normalizeText(rawText);
    const warnings = [];
    const matched = {
      repeats: false,
      run: false,
      rest: false,
      warmup: false,
      cooldown: false
    };

    let repeats = null;
    let runSec = null;
    let restSec = null;
    let warmupSec = null;
    let cooldownSec = null;
    let runLabel = '';
    let detectedWarmupLap = false;
    let detectedCooldownLap = false;
    let explicitName = '';

    // --- 1. Extract structured Garmin "Workout Steps" section ---
    // Matches: "Repeat\n5 Times", "Repeat 5", "5 חזרות"
    const repeatMatch =
      text.match(/Repeat[\s\S]{0,20}?(\d{1,2})\s*(?:Times|Time|x)?/i) ||
      text.match(/(\d{1,2})\s*(?:Times|חזרות)/i);
    if (repeatMatch) {
      const n = parseInt(repeatMatch[1], 10);
      if (n >= 1 && n <= 50) {
        repeats = n;
        matched.repeats = true;
      }
    }

    // Matches: "Run\n7:00, HP" or "Run 7:00" or "ריצה 7:00"
    // Look only in a small window after "Run" up to the next section header
    const runSectionMatch = text.match(/(?:^|\n|\s)(?:Run|ריצה)\s*[:\-]?\s*\n?\s*([^\n]{1,40})/i);
    if (runSectionMatch) {
      const line = runSectionMatch[1].trim();
      const tok = extractTimeToken(line);
      if (tok && tok.seconds >= 10 && tok.seconds <= 10800) {
        runSec = tok.seconds;
        matched.run = true;
        if (tok.label) runLabel = tok.label;
      }
    }

    // Matches: "Recover\n1:30" or "Recovery 1:30" or "Rest 2:00" or "מנוחה 1:30"
    const restSectionMatch = text.match(/(?:^|\n|\s)(?:Recover(?:y)?|Rest|מנוחה|התאוששות)\s*[:\-]?\s*\n?\s*([^\n]{1,40})/i);
    if (restSectionMatch) {
      const line = restSectionMatch[1].trim();
      const tok = extractTimeToken(line);
      if (tok && tok.seconds >= 5 && tok.seconds <= 3600) {
        restSec = tok.seconds;
        matched.rest = true;
      }
    }

    // Warm Up detection
    const warmupMatch = text.match(/Warm\s*Up\s*\n?\s*([^\n]{1,40})/i) || text.match(/חימום\s*\n?\s*([^\n]{1,40})/i);
    if (warmupMatch) {
      const line = warmupMatch[1];
      if (/lap\s*button|press\s*lap|לחיצה/i.test(line)) {
        detectedWarmupLap = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 30 && tok.seconds <= 7200) {
          warmupSec = tok.seconds;
          matched.warmup = true;
        }
      }
    }

    // Cool Down detection
    const cooldownMatch = text.match(/Cool\s*Down\s*\n?\s*([^\n]{1,40})/i) || text.match(/שחרור\s*\n?\s*([^\n]{1,40})/i);
    if (cooldownMatch) {
      const line = cooldownMatch[1];
      if (/lap\s*button|press\s*lap|לחיצה/i.test(line)) {
        detectedCooldownLap = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 30 && tok.seconds <= 7200) {
          cooldownSec = tok.seconds;
          matched.cooldown = true;
        }
      }
    }

    // --- 2. Extract shorthand name/pattern like "5 * (7' HP, 1:30' recover)" or "4 * (10', 2')" ---
    const shorthandParen = text.match(/(\d{1,2})\s*[\*xX]\s*\(\s*([^,)]+?)\s*,\s*([^)]+?)\s*\)/);
    if (shorthandParen) {
      explicitName = shorthandParen[0].replace(/\s+/g, ' ').trim();
      const sRep = parseInt(shorthandParen[1], 10);
      const sRun = extractTimeToken(shorthandParen[2]);
      const sRest = extractTimeToken(shorthandParen[3]);

      if (!matched.repeats && sRep >= 1 && sRep <= 50) {
        repeats = sRep;
        matched.repeats = true;
      }
      if (!matched.run && sRun && sRun.seconds >= 10 && sRun.seconds <= 10800) {
        runSec = sRun.seconds;
        matched.run = true;
      }
      if (!runLabel && sRun && sRun.label) {
        runLabel = sRun.label;
      }
      if (!matched.rest && sRest && sRest.seconds >= 5 && sRest.seconds <= 3600) {
        restSec = sRest.seconds;
        matched.rest = true;
      }
    } else {
      // Shorthand without parentheses: "5x 7m 1m30s" or "4x 10:00 / 2:00" or "5x 7' 1:30' rest"
      const shorthandFlat = text.match(/(\d{1,2})\s*[\*xX]\s*(\d{1,2}(?:[:.]\d{2}|m\d{1,2}s?|[ms']?))\s*(?:[\/,\-]|\s+)(?:\s*(?:rest|recover|recovery)\s*)?(\d{1,2}(?:[:.]\d{2}|m\d{1,2}s?|[ms']))/i);
      if (shorthandFlat) {
        const sRep = parseInt(shorthandFlat[1], 10);
        const sRun = extractTimeToken(shorthandFlat[2]);
        const sRest = extractTimeToken(shorthandFlat[3]);
        if (!matched.repeats && sRep >= 1 && sRep <= 50) {
          repeats = sRep;
          matched.repeats = true;
        }
        if (!matched.run && sRun && sRun.seconds >= 10 && sRun.seconds <= 10800) {
          runSec = sRun.seconds;
          matched.run = true;
        }
        if (!matched.rest && sRest && sRest.seconds >= 5 && sRest.seconds <= 3600) {
          restSec = sRest.seconds;
          matched.rest = true;
        }
      }
    }

    // --- 3. Apply safe fallbacks + emit explicit warnings ---
    if (!matched.repeats) {
      repeats = 4;
      warnings.push('מספר חזרות לא זוהה בבירור — הוזן 4 כברירת מחדל. נא לבדוק.');
    }
    if (!matched.run) {
      runSec = 420;
      warnings.push('זמן הריצה לא זוהה בבירור — נא להזין ידנית.');
    }
    if (!matched.rest) {
      restSec = 90;
      warnings.push('זמן המנוחה לא זוהה בבירור — נא לבדוק/להזין ידנית.');
    }
    if (!matched.warmup) {
      warmupSec = 600; // 10:00 default so Amazfit ALWAYS gets a real warmup step
    }
    if (!matched.cooldown) {
      cooldownSec = 600; // 10:00 default so Amazfit ALWAYS gets a real cooldown step
    }

    const displayName = buildWorkoutName({ repeats, runSec, restSec, runLabel });

    return {
      workout: {
        name: displayName || explicitName,
        repeats,
        runSec,
        restSec,
        warmupSec,
        cooldownSec,
        restType: 'recovery',
        runLabel,
        usePressLap: false
      },
      matched,
      warnings,
      detectedWarmupLap,
      detectedCooldownLap
    };
  }

  function buildWorkoutName(w) {
    const runDisp = secondsToDisplay(w.runSec);
    const restDisp = secondsToDisplay(w.restSec);
    const labelPart = w.runLabel ? ` ${w.runLabel}` : '';
    if (w.restSec > 0) {
      return `${w.repeats} * (${runDisp}${labelPart}, ${restDisp})`;
    }
    return `${w.repeats} * ${runDisp}${labelPart}`;
  }

  /**
   * Build Intervals.icu workout description text that is 100% compatible with both
   * Intervals.icu's parser AND Amazfit/Zepp OS sync.
   *
   * Rules enforced:
   * 1. EVERY step has an explicit duration (never bare "- Press lap", which Intervals.icu drops!).
   * 2. Warmup and Cooldown headers are standalone lines (no leading hyphen).
   * 3. Blank lines separate Warmup, Main set repeat block, and Cooldown.
   * 4. Explicit intensity= tags (warmup, interval, recovery/rest, cooldown) so Zepp never drops rests or flattens steps.
   * 5. Exact integer durations formatted as 7m, 1m30s, 45s (never ambiguous decimals like 1.5m).
   */
  function buildIntervalsDescription(workout) {
    const lines = [];
    const pressLap = workout.usePressLap ? ' press lap' : '';
    const warmupSec = Math.max(0, Math.round(Number(workout.warmupSec) || 0));
    const cooldownSec = Math.max(0, Math.round(Number(workout.cooldownSec) || 0));
    const repeats = Math.max(1, Math.round(Number(workout.repeats) || 1));
    const runSec = Math.max(1, Math.round(Number(workout.runSec) || 60));
    const restSec = Math.max(0, Math.round(Number(workout.restSec) || 0));
    const restType = workout.restType === 'rest' ? 'rest' : 'recovery';
    const restLabel = restType === 'rest' ? 'Rest' : 'Recover';
    const runText = workout.runLabel ? `Run ${workout.runLabel}` : 'Run';

    if (warmupSec > 0) {
      lines.push('Warmup');
      lines.push(`- ${secondsToIntervalsDuration(warmupSec)}${pressLap} intensity=warmup`);
      lines.push('');
    }

    lines.push(`Main set ${repeats}x`);
    lines.push(`- ${runText} ${secondsToIntervalsDuration(runSec)} intensity=interval`);
    if (restSec > 0) {
      lines.push(`- ${restLabel} ${secondsToIntervalsDuration(restSec)} intensity=${restType}`);
    }

    if (cooldownSec > 0) {
      lines.push('');
      lines.push('Cooldown');
      lines.push(`- ${secondsToIntervalsDuration(cooldownSec)}${pressLap} intensity=cooldown`);
    }

    return lines.join('\n');
  }

  function calcTotalDurationSec(workout) {
    const warmupSec = Math.max(0, Math.round(Number(workout.warmupSec) || 0));
    const cooldownSec = Math.max(0, Math.round(Number(workout.cooldownSec) || 0));
    const repeats = Math.max(1, Math.round(Number(workout.repeats) || 1));
    const runSec = Math.max(0, Math.round(Number(workout.runSec) || 0));
    const restSec = Math.max(0, Math.round(Number(workout.restSec) || 0));
    return warmupSec + repeats * (runSec + restSec) + cooldownSec;
  }

  /**
   * Verify the parsed `workout_doc` returned by Intervals.icu POST /events against what we intended to send.
   * Returns { ok, issues: string[], summary: string[] }
   */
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

    let foundWarmup = false;
    let foundCooldown = false;
    let foundRepeat = null;

    for (const step of workoutDoc.steps) {
      if (step.reps && Array.isArray(step.steps)) {
        foundRepeat = step;
        const inner = step.steps.map(s => {
          const tag = s.intensity || (s.recovery ? 'recovery' : 'step');
          return `${secondsToDisplay(s.duration || 0)} (${tag})`;
        }).join(' / ');
        summary.push(`🔁 ${step.reps}x: ${inner}`);
      } else if (step.warmup || step.intensity === 'warmup') {
        foundWarmup = true;
        summary.push(`🔥 חימום: ${secondsToDisplay(step.duration || 0)}${step.press_lap ? ' (press lap)' : ''}`);
        if (expected.warmupSec > 0 && Math.abs((step.duration || 0) - expected.warmupSec) > 1) {
          issues.push(`משך החימום שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expected.warmupSec)}).`);
        }
      } else if (step.cooldown || step.intensity === 'cooldown') {
        foundCooldown = true;
        summary.push(`🧊 שחרור: ${secondsToDisplay(step.duration || 0)}${step.press_lap ? ' (press lap)' : ''}`);
        if (expected.cooldownSec > 0 && Math.abs((step.duration || 0) - expected.cooldownSec) > 1) {
          issues.push(`משך השחרור שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expected.cooldownSec)}).`);
        }
      } else {
        summary.push(`• ${secondsToDisplay(step.duration || 0)}${step.text ? ` (${step.text})` : ''}`);
      }
    }

    if (expected.warmupSec > 0 && !foundWarmup) {
      issues.push('החימום חסר בתשובת Intervals.icu!');
    }
    if (expected.cooldownSec > 0 && !foundCooldown) {
      issues.push('השחרור חסר בתשובת Intervals.icu!');
    }
    if (!foundRepeat) {
      issues.push('בלוק החזרות (Repeat) חסר בתשובת Intervals.icu!');
    } else {
      if (foundRepeat.reps !== expected.repeats) {
        issues.push(`מספר החזרות שחזר (${foundRepeat.reps}) שונה מהמצופה (${expected.repeats}).`);
      }
      const workStep = foundRepeat.steps[0];
      const restStep = foundRepeat.steps[1];
      if (!workStep || Math.abs((workStep.duration || 0) - expected.runSec) > 1) {
        issues.push(`זמן הריצה שחזר (${workStep ? secondsToDisplay(workStep.duration) : 'חסר'}) שונה מהמצופה (${secondsToDisplay(expected.runSec)}).`);
      }
      if (expected.restSec > 0) {
        if (!restStep) {
          issues.push('שלב המנוחה/התאוששות חסר בתשובת Intervals.icu!');
        } else if (Math.abs((restStep.duration || 0) - expected.restSec) > 1) {
          issues.push(`זמן המנוחה שחזר (${secondsToDisplay(restStep.duration)}) שונה מהמצופה (${secondsToDisplay(expected.restSec)}).`);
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
