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
   * Supports: "7:00", "1:30", "1:30'", "1;30", "1m30s", "1m 30", "90s", "1.5m", "7'", "7", "130" (1:30)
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

  function isLapText(str) {
    return /lap\s*button|press\s*lap|לחיצה|לאפ/i.test(String(str || ''));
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
    let warmupLap = false;
    let runLap = false;
    let restLap = false;
    let cooldownLap = false;
    let explicitName = '';

    // --- 1. Extract structured Garmin "Workout Steps" section ---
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

    const runSectionMatch = text.match(/(?:^|\n|\s)(?:Run|ריצה)\s*[:\-]?\s*\n?\s*([^\n]{1,40})/i);
    if (runSectionMatch) {
      const line = runSectionMatch[1].trim();
      if (isLapText(line)) {
        runLap = true;
        matched.run = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 10 && tok.seconds <= 10800) {
          runSec = tok.seconds;
          matched.run = true;
          if (tok.label) runLabel = tok.label;
        }
      }
    }

    const restSectionMatch = text.match(/(?:^|\n|\s)(?:Recover(?:y)?|Rest|מנוחה|התאוששות)\s*[:\-]?\s*\n?\s*([^\n]{1,40})/i);
    if (restSectionMatch) {
      const line = restSectionMatch[1].trim();
      if (isLapText(line)) {
        restLap = true;
        matched.rest = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 5 && tok.seconds <= 3600) {
          restSec = tok.seconds;
          matched.rest = true;
        }
      }
    }

    const warmupMatch = text.match(/Warm\s*Up\s*\n?\s*([^\n]{1,40})/i) || text.match(/חימום\s*\n?\s*([^\n]{1,40})/i);
    if (warmupMatch) {
      const line = warmupMatch[1];
      if (isLapText(line)) {
        warmupLap = true;
        matched.warmup = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 30 && tok.seconds <= 7200) {
          warmupSec = tok.seconds;
          matched.warmup = true;
        }
      }
    }

    const cooldownMatch = text.match(/Cool\s*Down\s*\n?\s*([^\n]{1,40})/i) || text.match(/שחרור\s*\n?\s*([^\n]{1,40})/i);
    if (cooldownMatch) {
      const line = cooldownMatch[1];
      if (isLapText(line)) {
        cooldownLap = true;
        matched.cooldown = true;
      } else {
        const tok = extractTimeToken(line);
        if (tok && tok.seconds >= 30 && tok.seconds <= 7200) {
          cooldownSec = tok.seconds;
          matched.cooldown = true;
        }
      }
    }

    // --- 2. Extract shorthand name/pattern like "5 * (7' HP, 1:30' recover)" ---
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

    // --- 3. Safe fallbacks + warnings ---
    if (!matched.repeats) {
      repeats = 4;
      warnings.push('מספר חזרות לא זוהה בבירור — הוזן 4 כברירת מחדל. נא לבדוק.');
    }
    if (!matched.run || runSec === null) {
      runSec = 420;
      if (!runLap) warnings.push('זמן הריצה לא זוהה בבירור — נא להזין ידנית.');
    }
    if (!matched.rest || restSec === null) {
      restSec = 90;
      if (!restLap) warnings.push('זמן המנוחה לא זוהה בבירור — נא לבדוק/להזין ידנית.');
    }
    if (warmupSec === null) {
      warmupSec = 600; // placeholder duration for Lap or default 10:00
    }
    if (cooldownSec === null) {
      cooldownSec = 600; // placeholder duration for Lap or default 10:00
    }

    const workout = {
      name: '',
      repeats,
      runSec,
      restSec,
      warmupSec,
      cooldownSec,
      restType: 'recovery',
      runLabel,
      warmupLap,
      runLap,
      restLap,
      cooldownLap
    };
    workout.name = buildWorkoutName(workout) || explicitName;

    return {
      workout,
      matched,
      warnings,
      detectedWarmupLap: warmupLap,
      detectedCooldownLap: cooldownLap
    };
  }

  function buildWorkoutName(w) {
    const labelPart = w.runLabel ? ` ${w.runLabel}` : '';
    const runDisp = w.runLap ? 'Lap' : secondsToDisplay(w.runSec);
    if (w.restLap) {
      return `${w.repeats} * (${runDisp}${labelPart}, Lap)`;
    }
    if (w.restSec > 0) {
      return `${w.repeats} * (${runDisp}${labelPart}, ${secondsToDisplay(w.restSec)})`;
    }
    return `${w.repeats} * ${runDisp}${labelPart}`;
  }

  /**
   * Build Intervals.icu workout description text with per-step `press lap` support.
   *
   * Rules enforced:
   * 1. EVERY step keeps an explicit integer duration (Intervals.icu requires it even with `press lap`).
   * 2. Warmup and Cooldown headers are standalone lines (no leading hyphen).
   * 3. Blank lines separate Warmup, Main set repeat block, and Cooldown.
   * 4. Explicit intensity= tags (warmup, interval, recovery/rest, cooldown).
   */
  function buildIntervalsDescription(workout) {
    const lines = [];
    const legacyLap = Boolean(workout.usePressLap);
    const warmupLap = workout.warmupLap !== undefined ? Boolean(workout.warmupLap) : legacyLap;
    const cooldownLap = workout.cooldownLap !== undefined ? Boolean(workout.cooldownLap) : legacyLap;
    const runLap = Boolean(workout.runLap);
    const restLap = Boolean(workout.restLap);

    const warmupSec = Math.max(0, Math.round(Number(workout.warmupSec) || 0));
    const cooldownSec = Math.max(0, Math.round(Number(workout.cooldownSec) || 0));
    const repeats = Math.max(1, Math.round(Number(workout.repeats) || 1));
    const runSec = Math.max(1, Math.round(Number(workout.runSec) || 60));
    const restSec = Math.max(0, Math.round(Number(workout.restSec) || 0));
    const restType = workout.restType === 'rest' ? 'rest' : 'recovery';
    const restLabel = restType === 'rest' ? 'Rest' : 'Recover';
    const runText = workout.runLabel ? `Run ${workout.runLabel}` : 'Run';

    if (warmupSec > 0 || warmupLap) {
      const wuDur = warmupSec > 0 ? warmupSec : 600;
      lines.push('Warmup');
      lines.push(`- ${secondsToIntervalsDuration(wuDur)}${warmupLap ? ' press lap' : ''} intensity=warmup`);
      lines.push('');
    }

    lines.push(`Main set ${repeats}x`);
    lines.push(`- ${runText} ${secondsToIntervalsDuration(runSec)}${runLap ? ' press lap' : ''} intensity=interval`);
    if (restSec > 0 || restLap) {
      const rDur = restSec > 0 ? restSec : 60;
      lines.push(`- ${restLabel} ${secondsToIntervalsDuration(rDur)}${restLap ? ' press lap' : ''} intensity=${restType}`);
    }

    if (cooldownSec > 0 || cooldownLap) {
      const cdDur = cooldownSec > 0 ? cooldownSec : 600;
      lines.push('');
      lines.push('Cooldown');
      lines.push(`- ${secondsToIntervalsDuration(cdDur)}${cooldownLap ? ' press lap' : ''} intensity=cooldown`);
    }

    return lines.join('\n');
  }

  function calcTotalDurationSec(workout) {
    const warmupSec = workout.warmupLap
      ? Math.max(0, Math.round(Number(workout.warmupSec) || 600))
      : Math.max(0, Math.round(Number(workout.warmupSec) || 0));
    const cooldownSec = workout.cooldownLap
      ? Math.max(0, Math.round(Number(workout.cooldownSec) || 600))
      : Math.max(0, Math.round(Number(workout.cooldownSec) || 0));
    const repeats = Math.max(1, Math.round(Number(workout.repeats) || 1));
    const runSec = Math.max(0, Math.round(Number(workout.runSec) || 0));
    const restSec = workout.restLap
      ? Math.max(0, Math.round(Number(workout.restSec) || 60))
      : Math.max(0, Math.round(Number(workout.restSec) || 0));
    return warmupSec + repeats * (runSec + restSec) + cooldownSec;
  }

  function hasLapFlag(step) {
    return Boolean(step && (step.press_lap || step.pressLap));
  }

  /**
   * Verify the parsed `workout_doc` returned by Intervals.icu POST /events against what we intended to send.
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

    const expectWarmup = expected.warmupSec > 0 || Boolean(expected.warmupLap);
    const expectCooldown = expected.cooldownSec > 0 || Boolean(expected.cooldownLap);
    const expectRest = expected.restSec > 0 || Boolean(expected.restLap);
    const expWuSec = expected.warmupSec > 0 ? expected.warmupSec : 600;
    const expCdSec = expected.cooldownSec > 0 ? expected.cooldownSec : 600;
    const expRestSec = expected.restSec > 0 ? expected.restSec : 60;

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
        const lapTag = hasLapFlag(step) || expected.warmupLap ? ' · Lap' : '';
        summary.push(`🔥 חימום: ${secondsToDisplay(step.duration || 0)}${lapTag}`);
        if (expectWarmup && Math.abs((step.duration || 0) - expWuSec) > 1) {
          issues.push(`משך החימום שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expWuSec)}).`);
        }
      } else if (step.cooldown || step.intensity === 'cooldown') {
        foundCooldown = true;
        const lapTag = hasLapFlag(step) || expected.cooldownLap ? ' · Lap' : '';
        summary.push(`🧊 שחרור: ${secondsToDisplay(step.duration || 0)}${lapTag}`);
        if (expectCooldown && Math.abs((step.duration || 0) - expCdSec) > 1) {
          issues.push(`משך השחרור שחזר (${secondsToDisplay(step.duration || 0)}) שונה מהמצופה (${secondsToDisplay(expCdSec)}).`);
        }
      } else {
        summary.push(`• ${secondsToDisplay(step.duration || 0)}${step.text ? ` (${step.text})` : ''}`);
      }
    }

    if (expectWarmup && !foundWarmup) {
      issues.push('החימום חסר בתשובת Intervals.icu!');
    }
    if (expectCooldown && !foundCooldown) {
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
      if (expectRest) {
        if (!restStep) {
          issues.push('שלב המנוחה/התאוששות חסר בתשובת Intervals.icu!');
        } else if (Math.abs((restStep.duration || 0) - expRestSec) > 1) {
          issues.push(`זמן המנוחה שחזר (${secondsToDisplay(restStep.duration)}) שונה מהמצופה (${secondsToDisplay(expRestSec)}).`);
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
