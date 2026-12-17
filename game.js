/* ==========================================================================
   DUSTY ROADS - HIDDEN DANGERS (Full 3D Third-Person Edition)
   Three.js WebGL1/2 Legacy-Optimized + Web Audio Country + Dual-Input
   ========================================================================== */
(function () {
  'use strict';

  if (!window.THREE) {
    var fb = document.getElementById('webglFallback');
    if (fb) fb.hidden = false;
    return;
  }

  var THREE = window.THREE;

  /* ------------------------------------------------------------------------
     1. CONSTANTS, BIOMES & STORAGE
     ------------------------------------------------------------------------ */
  var STORAGE_SETTINGS = 'drhd_settings_v1';
  var STORAGE_RECORDS = 'drhd_records_v1';

  var DEFAULT_SETTINGS = {
    preset: 'medium',
    shadows: 'off',
    antialias: 'off',
    volMaster: 80,
    volMusic: 65,
    volSfx: 85,
    muted: false,
    stickSens: 100
  };

  var DEFAULT_RECORDS = [
    { initials: 'TEX', score: 2400, biome: 'Ranch Polveroso' },
    { initials: 'DOC', score: 1650, biome: 'Ranch Polveroso' },
    { initials: 'KID', score: 1100, biome: 'Ranch Polveroso' },
    { initials: 'RED', score: 700, biome: 'Ranch Polveroso' },
    { initials: 'SAM', score: 350, biome: 'Ranch Polveroso' }
  ];

  var PRESET_CONFIG = {
    ultra: { pixelRatio: 0.75, maxParticles: 45, fogNear: 28, fogFar: 68, shadowSize: 512 },
    medium: { pixelRatio: 1.0, maxParticles: 95, fogNear: 36, fogFar: 92, shadowSize: 1024 },
    high: { pixelRatio: 2.0, maxParticles: 160, fogNear: 46, fogFar: 120, shadowSize: 2048 }
  };

  var BIOMES = [
    {
      id: 0,
      name: 'Ranch Polveroso',
      groundColor: 0xc5884a,
      roadColor: 0x9c6533,
      grassColor: 0xb09044,
      daySky: 0x87bce0,
      duskSky: 0xd9804c,
      nightSky: 0x202c46,
      dayLight: 0xfff0d4,
      duskLight: 0xffa45b,
      nightLight: 0x9ab8e8,
      hemiSky: 0x9dd1f5,
      hemiGround: 0x7c5029
    },
    {
      id: 1,
      name: 'Canyon al Tramonto',
      groundColor: 0xb8563a,
      roadColor: 0x873823,
      grassColor: 0x994a2f,
      daySky: 0xe68449,
      duskSky: 0xb4442e,
      nightSky: 0x2b192e,
      dayLight: 0xffb36e,
      duskLight: 0xff6e40,
      nightLight: 0x8f7fb8,
      hemiSky: 0xff9b5e,
      hemiGround: 0x5c261a
    },
    {
      id: 2,
      name: 'Prateria Notturna',
      groundColor: 0x33475e,
      roadColor: 0x223042,
      grassColor: 0x29524c,
      daySky: 0x162238,
      duskSky: 0x10192b,
      nightSky: 0x0b1220,
      dayLight: 0xa6c8ff,
      duskLight: 0x87b1f5,
      nightLight: 0x739ee8,
      hemiSky: 0x3f5e8c,
      hemiGround: 0x182433
    }
  ];

  var POWERUP_INFO = {
    horse: { label: 'Cavallo Mustang', duration: 9.0, color: 0xd98a3b },
    alpaca: { label: 'Scudo Alpaca', duration: 9.0, color: 0xe8edf2 },
    chicken: { label: 'Planata Gallina', duration: 10.0, color: 0xf7d354 },
    bull: { label: 'Carica Toro', duration: 8.5, color: 0xc93b2b }
  };

  function loadSettings() {
    try {
      var raw = localStorage.getItem(STORAGE_SETTINGS);
      if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
      return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    } catch (e) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings(s) {
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(s));
    } catch (e) {}
  }

  function loadRecords() {
    try {
      var raw = localStorage.getItem(STORAGE_RECORDS);
      if (!raw) return DEFAULT_RECORDS.slice();
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return DEFAULT_RECORDS.slice();
      return parsed.slice(0, 5);
    } catch (e) {
      return DEFAULT_RECORDS.slice();
    }
  }

  function saveRecords(list) {
    try {
      localStorage.setItem(STORAGE_RECORDS, JSON.stringify(list.slice(0, 5)));
    } catch (e) {}
  }

  var settings = loadSettings();
  var records = loadRecords();

  /* ------------------------------------------------------------------------
     2. PRE-ALLOCATED MATH HELPERS (ZERO GC IN LOOP)
     ------------------------------------------------------------------------ */
  var _camFwd = new THREE.Vector3();
  var _camRight = new THREE.Vector3();
  var _c1 = new THREE.Color();
  var _c2 = new THREE.Color();
  var _c3 = new THREE.Color();

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function damp(cur, target, lambda, dt) {
    return lerp(cur, target, 1 - Math.exp(-lambda * dt));
  }

  function dampAngle(cur, target, lambda, dt) {
    var diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return cur + diff * (1 - Math.exp(-lambda * dt));
  }

  /* ------------------------------------------------------------------------
     3. HOLLYWOOD CINEMATIC WESTERN & COUNTRY WEB AUDIO ENGINE
     ------------------------------------------------------------------------ */
  var audio = {
    ctx: null,
    masterGain: null,
    musicGain: null,
    musicPre: null,
    sfxGain: null,
    noiseBuffer: null,
    musicTimer: null,
    stepIdx: 0,
    nextStepTime: 0,
    initialized: false
  };

  function initAudio() {
    if (audio.initialized) {
      if (audio.ctx && audio.ctx.state === 'suspended') {
        audio.ctx.resume().catch(function () {});
      }
      return;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      audio.ctx = new AudioCtx();
      audio.masterGain = audio.ctx.createGain();
      audio.musicGain = audio.ctx.createGain();
      audio.musicPre = audio.ctx.createGain();
      audio.sfxGain = audio.ctx.createGain();

      // Persistent Canyon Slapback Echo Bus (creates Monument Valley wide-screen cinema depth)
      var slapDelay = audio.ctx.createDelay(0.5);
      slapDelay.delayTime.setValueAtTime(0.22, audio.ctx.currentTime);
      var slapFilter = audio.ctx.createBiquadFilter();
      slapFilter.type = 'lowpass';
      slapFilter.frequency.setValueAtTime(1450, audio.ctx.currentTime);
      var slapFeedback = audio.ctx.createGain();
      slapFeedback.gain.setValueAtTime(0.24, audio.ctx.currentTime);
      var slapWet = audio.ctx.createGain();
      slapWet.gain.setValueAtTime(0.32, audio.ctx.currentTime);

      audio.musicPre.connect(audio.musicGain);
      audio.musicPre.connect(slapDelay);
      slapDelay.connect(slapFilter);
      slapFilter.connect(slapWet);
      slapWet.connect(audio.musicGain);
      slapFilter.connect(slapFeedback);
      slapFeedback.connect(slapDelay);

      audio.musicGain.connect(audio.masterGain);
      audio.sfxGain.connect(audio.masterGain);
      audio.masterGain.connect(audio.ctx.destination);

      var sr = audio.ctx.sampleRate;
      var buf = audio.ctx.createBuffer(1, Math.floor(sr * 0.4), sr);
      var data = buf.getChannelData(0);
      for (var i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      audio.noiseBuffer = buf;
      audio.initialized = true;
      audio.nextStepTime = audio.ctx.currentTime + 0.06;
      applyAudioSettings();
      startMusicLoop();
    } catch (e) {}
  }

  function applyAudioSettings() {
    if (!audio.initialized || !audio.ctx) return;
    var now = audio.ctx.currentTime;
    var m = settings.muted ? 0 : settings.volMaster / 100;
    audio.masterGain.gain.setTargetAtTime(m, now, 0.02);
    audio.musicGain.gain.setTargetAtTime((settings.volMusic / 100) * 0.62, now, 0.02);
    audio.sfxGain.gain.setTargetAtTime((settings.volSfx / 100) * 0.85, now, 0.02);
  }

  function disconnectOnEnded(nodes, lastNode) {
    lastNode.onended = function () {
      for (var i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (e) {}
      }
    };
  }

  function playNoteAt(freq, dur, type, gainVal, dest, t) {
    if (!audio.initialized || !audio.ctx) return;
    var osc = audio.ctx.createOscillator();
    var g = audio.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    disconnectOnEnded([osc, g], osc);
  }

  function playNote(freq, dur, type, gainVal, dest, delay) {
    if (!audio.initialized || !audio.ctx) return;
    playNoteAt(freq, dur, type, gainVal, dest, audio.ctx.currentTime + (delay || 0));
  }

  // Hollywood Western Baritone / Acoustic Country Guitar Voice
  function playWesternGuitar(freq, dur, gainVal, t, isTwang) {
    if (!audio.initialized || !audio.ctx) return;
    var osc1 = audio.ctx.createOscillator();
    var osc2 = audio.ctx.createOscillator();
    var lp = audio.ctx.createBiquadFilter();
    var g = audio.ctx.createGain();

    osc1.type = isTwang ? 'sawtooth' : 'triangle';
    osc2.type = 'sawtooth';
    if (isTwang) {
      osc1.frequency.setValueAtTime(freq * 0.94, t);
      osc1.frequency.exponentialRampToValueAtTime(freq, t + 0.045);
      osc2.frequency.setValueAtTime(freq * 1.99, t);
    } else {
      osc1.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq * 2.0, t);
    }

    lp.type = isTwang ? 'bandpass' : 'lowpass';
    lp.frequency.setValueAtTime(isTwang ? 1250 : 2600, t);
    if (!isTwang) lp.frequency.exponentialRampToValueAtTime(680, t + dur);
    else lp.Q.setValueAtTime(1.6, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.009);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    g.connect(audio.musicPre);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.02);
    osc2.stop(t + dur + 0.02);
    disconnectOnEnded([osc1, osc2, lp, g], osc1);
  }

  function playGuitarStrum(chordFreqs, dur, gainVal, t) {
    for (var i = 0; i < chordFreqs.length; i++) {
      playWesternGuitar(chordFreqs[i], dur, gainVal * 0.72, t + i * 0.016, false);
    }
  }

  // Wide-Screen Hollywood Western Strings Swell
  function playWesternStrings(chordFreqs, dur, gainVal, t) {
    if (!audio.initialized || !audio.ctx) return;
    var lp = audio.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(780, t);
    lp.frequency.linearRampToValueAtTime(1180, t + dur * 0.4);
    lp.frequency.linearRampToValueAtTime(650, t + dur);

    var g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + Math.min(0.28, dur * 0.3));
    g.gain.setValueAtTime(gainVal, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    lp.connect(g);
    g.connect(audio.musicPre);

    var nodes = [lp, g];
    var leadOsc = null;
    for (var i = 0; i < chordFreqs.length; i++) {
      var oA = audio.ctx.createOscillator();
      var oB = audio.ctx.createOscillator();
      oA.type = 'sawtooth';
      oB.type = 'triangle';
      oA.frequency.setValueAtTime(chordFreqs[i] * 0.997, t);
      oB.frequency.setValueAtTime(chordFreqs[i] * 1.003, t);
      oA.connect(lp);
      oB.connect(lp);
      oA.start(t);
      oB.start(t);
      oA.stop(t + dur + 0.03);
      oB.stop(t + dur + 0.03);
      nodes.push(oA, oB);
      if (!leadOsc) leadOsc = oA;
    }
    if (leadOsc) disconnectOnEnded(nodes, leadOsc);
  }

  // Heroic Western French Horn / Harmonica Lead with Vibrato LFO
  function playHollywoodHorn(freq, dur, gainVal, t) {
    if (!audio.initialized || !audio.ctx) return;
    var osc1 = audio.ctx.createOscillator();
    var osc2 = audio.ctx.createOscillator();
    var lfo = audio.ctx.createOscillator();
    var lfoGain = audio.ctx.createGain();
    var lp = audio.ctx.createBiquadFilter();
    var g = audio.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq * 0.97, t);
    osc1.frequency.linearRampToValueAtTime(freq, t + 0.04);
    osc2.frequency.setValueAtTime(freq * 0.5, t);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.4, t);
    lfoGain.gain.setValueAtTime(freq * 0.012, t);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, t);
    lp.frequency.linearRampToValueAtTime(2200, t + 0.08);
    lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
    lp.Q.setValueAtTime(1.5, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.05);
    g.gain.setValueAtTime(gainVal * 0.9, t + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    g.connect(audio.musicPre);

    lfo.start(t);
    osc1.start(t);
    osc2.start(t);
    lfo.stop(t + dur + 0.03);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
    disconnectOnEnded([osc1, osc2, lfo, lfoGain, lp, g], osc1);
  }

  function playTimpani(freq, t, gainVal) {
    if (!audio.initialized || !audio.ctx) return;
    var osc = audio.ctx.createOscillator();
    var lp = audio.ctx.createBiquadFilter();
    var g = audio.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.45, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.075);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(290, t);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(lp);
    lp.connect(g);
    g.connect(audio.musicGain);
    osc.start(t);
    osc.stop(t + 0.30);
    disconnectOnEnded([osc, lp, g], osc);
  }

  function playBrushSnare(t, gainVal, isAccent) {
    if (!audio.initialized || !audio.ctx || !audio.noiseBuffer) return;
    var src = audio.ctx.createBufferSource();
    src.buffer = audio.noiseBuffer;
    var bp = audio.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isAccent ? 2950 : 2150, t);
    bp.Q.setValueAtTime(1.15, t);
    var g = audio.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isAccent ? 0.095 : 0.052));
    src.connect(bp);
    bp.connect(g);
    g.connect(audio.musicGain);
    src.start(t);
    src.stop(t + 0.11);
    disconnectOnEnded([src, bp, g], src);
  }

  // 16-Bar Heroic Hollywood Western Score (D Major Mixolydian: D - C - G - A Monument Valley Sweep)
  var WESTERN_SCORE = [
    { bass: [73.42, 110.00], chord: [293.66, 369.99, 440.00], horn: [587.33, 0, 0, 0, 659.25, 0, 739.99, 0] },       // D
    { bass: [73.42, 110.00], chord: [293.66, 369.99, 440.00], horn: [880.00, 0, 0, 0, 0, 0, 739.99, 659.25] },       // D
    { bass: [65.41, 98.00],  chord: [261.63, 329.63, 392.00], horn: [587.33, 0, 0, 523.25, 440.00, 0, 392.00, 0] },  // C (Epic Western Mixolydian!)
    { bass: [98.00, 73.42],  chord: [246.94, 293.66, 392.00], horn: [440.00, 0, 0, 0, 0, 0, 0, 0] },                 // G
    { bass: [73.42, 110.00], chord: [293.66, 369.99, 440.00], horn: [587.33, 0, 0, 0, 659.25, 0, 739.99, 0] },       // D
    { bass: [123.47, 92.50], chord: [246.94, 293.66, 369.99], horn: [987.77, 0, 0, 880.00, 739.99, 0, 659.25, 0] },  // Bm
    { bass: [98.00, 73.42],  chord: [246.94, 293.66, 392.00], horn: [587.33, 0, 659.25, 0, 739.99, 0, 0, 0] },       // G
    { bass: [110.00, 82.41], chord: [277.18, 329.63, 440.00], horn: [659.25, 0, 0, 0, 0, 0, 554.37, 0] },            // A
    { bass: [73.42, 110.00], chord: [293.66, 369.99, 440.00], horn: [587.33, 0, 739.99, 0, 880.00, 0, 1174.66, 0] }, // D (Climactic Horizon!)
    { bass: [92.50, 110.00], chord: [277.18, 369.99, 440.00], horn: [1108.73, 0, 0, 0, 987.77, 0, 880.00, 0] },      // F#m
    { bass: [98.00, 73.42],  chord: [246.94, 293.66, 392.00], horn: [783.99, 0, 0, 739.99, 659.25, 0, 587.33, 0] },  // G
    { bass: [82.41, 98.00],  chord: [246.94, 329.63, 392.00], horn: [659.25, 0, 0, 0, 587.33, 0, 493.88, 0] },       // Em
    { bass: [73.42, 110.00], chord: [293.66, 369.99, 440.00], horn: [587.33, 0, 659.25, 739.99, 880.00, 0, 0, 0] },  // D
    { bass: [65.41, 98.00],  chord: [261.63, 329.63, 392.00], horn: [783.99, 0, 659.25, 0, 523.25, 0, 587.33, 0] },  // C
    { bass: [98.00, 110.00], chord: [246.94, 293.66, 392.00], horn: [659.25, 0, 587.33, 0, 440.00, 0, 493.88, 0] },  // G
    { bass: [110.00, 82.41], chord: [277.18, 329.63, 440.00], horn: [587.33, 0, 0, 0, 0, 0, 0, 0] }                  // A -> D cadence
  ];

  // 8-Bar Spaghetti-Western Showdown Score (Dm - Bb - C - A7 for Boss Battles)
  var BOSS_SCORE = [
    { bass: [73.42, 110.00], chord: [293.66, 349.23, 440.00], horn: [587.33, 0, 0, 659.25, 698.46, 0, 587.33, 0] },  // Dm
    { bass: [73.42, 110.00], chord: [293.66, 349.23, 440.00], horn: [880.00, 0, 0, 0, 698.46, 0, 659.25, 0] },       // Dm
    { bass: [116.54, 87.31], chord: [233.08, 293.66, 349.23], horn: [587.33, 0, 698.46, 0, 932.33, 0, 880.00, 0] },  // Bb
    { bass: [65.41, 98.00],  chord: [261.63, 329.63, 392.00], horn: [783.99, 0, 0, 698.46, 659.25, 0, 523.25, 0] },  // C
    { bass: [73.42, 110.00], chord: [293.66, 349.23, 440.00], horn: [587.33, 0, 698.46, 0, 880.00, 0, 1046.50, 0] }, // Dm
    { bass: [87.31, 65.41],  chord: [261.63, 349.23, 440.00], horn: [880.00, 0, 783.99, 0, 698.46, 0, 659.25, 0] },  // F
    { bass: [98.00, 73.42],  chord: [233.08, 293.66, 392.00], horn: [587.33, 0, 659.25, 0, 698.46, 0, 783.99, 0] },  // Gm
    { bass: [110.00, 82.41], chord: [277.18, 329.63, 440.00], horn: [880.00, 0, 0, 0, 830.61, 0, 659.25, 0] }        // A7
  ];

  function scheduleScoreStep(step, t) {
    var scoreArr = state.bossActive ? BOSS_SCORE : WESTERN_SCORE;
    var barIdx = Math.floor(step / 8) % scoreArr.length;
    var sub = step % 8;
    var bar = scoreArr[barIdx];
    var isPlay = (state.mode === 'playing');
    var volScale = isPlay ? 1.0 : 0.68;

    // 1. Orchestral Timpani + Upright Country Bass Gallop
    if (sub === 0) {
      playTimpani(bar.bass[0], t, 0.28 * volScale);
      playNoteAt(bar.bass[0], 0.28, 'triangle', 0.30 * volScale, audio.musicGain, t);
    } else if (sub === 3) {
      playNoteAt(bar.bass[1], 0.14, 'triangle', 0.22 * volScale, audio.musicGain, t);
    } else if (sub === 4) {
      playTimpani(bar.bass[1], t, 0.22 * volScale);
      playNoteAt(bar.bass[1], 0.26, 'triangle', 0.28 * volScale, audio.musicGain, t);
    } else if (sub === 7) {
      playNoteAt(bar.bass[0] * 1.5, 0.12, 'triangle', 0.18 * volScale, audio.musicGain, t);
    }

    // 2. Hollywood Saddle-Gallop Brush Snare
    if (sub === 2 || sub === 6) {
      playBrushSnare(t, 0.13 * volScale, true);
    } else if (sub === 1 || sub === 3 || sub === 5 || sub === 7) {
      playBrushSnare(t, (sub === 5 ? 0.08 : 0.055) * volScale, false);
    }

    // 3. Sweeping Western Strings Pad (on bar starts)
    if (sub === 0) {
      playWesternStrings(bar.chord, 1.12, 0.10 * volScale, t);
    }

    // 4. Acoustic Country Guitar Strums + Spaghetti-Western Baritone Twang
    if (sub === 2 || sub === 6) {
      playGuitarStrum(bar.chord, 0.22, 0.12 * volScale, t);
    }
    if (sub === 0 || sub === 3 || sub === 5) {
      var twangFreq = bar.chord[sub % bar.chord.length] * 0.5;
      playWesternGuitar(twangFreq, 0.24, 0.13 * volScale, t, true);
    }

    // 5. Heroic French Horn / Harmonica Lead Melody
    var hFreq = bar.horn[sub];
    if (hFreq > 0) {
      var hold = 1;
      for (var k = sub + 1; k < 8 && bar.horn[k] === 0; k++) hold++;
      var noteDur = Math.max(0.22, hold * 0.132);
      playHollywoodHorn(hFreq, noteDur, (state.bossActive ? 0.16 : 0.13) * volScale, t);
    }
  }

  function startMusicLoop() {
    if (audio.musicTimer) return;
    audio.musicTimer = window.setInterval(function () {
      if (!audio.initialized || !audio.ctx || audio.ctx.state !== 'running') return;
      if (state.mode !== 'playing' && state.mode !== 'menu') {
        audio.nextStepTime = audio.ctx.currentTime + 0.05;
        return;
      }
      if (settings.muted || settings.volMaster === 0 || settings.volMusic === 0) {
        audio.nextStepTime = audio.ctx.currentTime + 0.05;
        return;
      }

      var now = audio.ctx.currentTime;
      if (audio.nextStepTime < now - 0.15) audio.nextStepTime = now + 0.03;

      // Look-ahead scheduler: sample-accurate Hollywood gallop tempo (136ms per 8th gallop)
      while (audio.nextStepTime < now + 0.18) {
        scheduleScoreStep(audio.stepIdx, audio.nextStepTime);
        audio.nextStepTime += 0.136;
        audio.stepIdx++;
      }
    }, 45);
  }

  function playSfxWolf() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    var osc1 = audio.ctx.createOscillator();
    var osc2 = audio.ctx.createOscillator();
    var lfo = audio.ctx.createOscillator();
    var lfoGain = audio.ctx.createGain();
    var lp = audio.ctx.createBiquadFilter();
    var g = audio.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(250, t);
    osc1.frequency.linearRampToValueAtTime(410, t + 0.16);
    osc1.frequency.exponentialRampToValueAtTime(175, t + 0.58);

    osc2.frequency.setValueAtTime(253, t);
    osc2.frequency.linearRampToValueAtTime(414, t + 0.16);
    osc2.frequency.exponentialRampToValueAtTime(177, t + 0.58);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(6.5, t);
    lfoGain.gain.setValueAtTime(14, t);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100, t);
    lp.Q.setValueAtTime(2.5, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    g.connect(audio.sfxGain);

    lfo.start(t);
    osc1.start(t);
    osc2.start(t);
    lfo.stop(t + 0.64);
    osc1.stop(t + 0.64);
    osc2.stop(t + 0.64);
    disconnectOnEnded([osc1, osc2, lfo, lfoGain, lp, g], osc1);
  }

  function playSfxHorse() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    for (var i = 0; i < 3; i++) {
      (function (idx) {
        var st = t + idx * 0.11;
        var carrier = audio.ctx.createOscillator();
        var mod = audio.ctx.createOscillator();
        var modGain = audio.ctx.createGain();
        var g = audio.ctx.createGain();

        carrier.type = 'triangle';
        mod.type = 'sine';
        var startF = 1180 - idx * 140;
        var endF = 640 - idx * 40;
        carrier.frequency.setValueAtTime(startF, st);
        carrier.frequency.exponentialRampToValueAtTime(endF, st + 0.1);

        mod.frequency.setValueAtTime(34, st);
        modGain.gain.setValueAtTime(110, st);

        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.22, st + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.105);

        mod.connect(modGain);
        modGain.connect(carrier.frequency);
        carrier.connect(g);
        g.connect(audio.sfxGain);

        mod.start(st);
        carrier.start(st);
        mod.stop(st + 0.115);
        carrier.stop(st + 0.115);
        disconnectOnEnded([carrier, mod, modGain, g], carrier);
      })(i);
    }
  }

  function playSfxCow() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    var osc1 = audio.ctx.createOscillator();
    var osc2 = audio.ctx.createOscillator();
    var bp = audio.ctx.createBiquadFilter();
    var g = audio.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(110, t);
    osc1.frequency.linearRampToValueAtTime(85, t + 0.55);
    osc2.frequency.setValueAtTime(112.5, t);
    osc2.frequency.linearRampToValueAtTime(86.8, t + 0.55);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(300, t);
    bp.Q.setValueAtTime(2.2, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.36, t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(g);
    g.connect(audio.sfxGain);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.65);
    osc2.stop(t + 0.65);
    disconnectOnEnded([osc1, osc2, bp, g], osc1);
  }

  function playSfxChicken() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    for (var i = 0; i < 3; i++) {
      (function (idx) {
        var st = t + idx * 0.095;
        var osc = audio.ctx.createOscillator();
        var g = audio.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(350 + idx * 30, st);
        osc.frequency.exponentialRampToValueAtTime(650 + idx * 45, st + 0.065);
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.26, st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.075);
        osc.connect(g);
        g.connect(audio.sfxGain);
        osc.start(st);
        osc.stop(st + 0.085);
        disconnectOnEnded([osc, g], osc);
      })(i);
    }
  }

  function playSfxAlpaca() {
    playNote(523.25, 0.18, 'sine', 0.22, audio.sfxGain, 0);
    playNote(659.25, 0.2, 'sine', 0.22, audio.sfxGain, 0.07);
    playNote(783.99, 0.28, 'triangle', 0.24, audio.sfxGain, 0.14);
  }

  function playSfxGunshot(isRapid) {
    if (!audio.initialized || !audio.ctx || !audio.noiseBuffer) return;
    var t = audio.ctx.currentTime;
    var src = audio.ctx.createBufferSource();
    src.buffer = audio.noiseBuffer;
    var bp = audio.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isRapid ? 1650 : 1250, t);
    bp.Q.setValueAtTime(0.9, t);

    var g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    var punch = audio.ctx.createOscillator();
    var pg = audio.ctx.createGain();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(190, t);
    punch.frequency.exponentialRampToValueAtTime(52, t + 0.08);
    pg.gain.setValueAtTime(0.28, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

    src.connect(bp);
    bp.connect(g);
    g.connect(audio.sfxGain);

    punch.connect(pg);
    pg.connect(audio.sfxGain);

    src.start(t);
    src.stop(t + 0.12);
    punch.start(t);
    punch.stop(t + 0.095);
    disconnectOnEnded([src, bp, g], src);
    disconnectOnEnded([punch, pg], punch);
  }

  function playSfxSpecialBlast() {
    if (!audio.initialized || !audio.ctx || !audio.noiseBuffer) return;
    playSfxGunshot(false);
    playNote(587.33, 0.15, 'triangle', 0.28, audio.sfxGain, 0);
    playNote(880.0, 0.22, 'sawtooth', 0.20, audio.sfxGain, 0.04);
    playNote(1174.66, 0.35, 'triangle', 0.26, audio.sfxGain, 0.09);
  }

  function playSfxLasso() {
    if (!audio.initialized || !audio.ctx || !audio.noiseBuffer) return;
    var t = audio.ctx.currentTime;
    var src = audio.ctx.createBufferSource();
    src.buffer = audio.noiseBuffer;
    var bp = audio.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(1450, t + 0.12);
    bp.frequency.exponentialRampToValueAtTime(580, t + 0.24);
    bp.Q.setValueAtTime(3.0, t);

    var g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

    src.connect(bp);
    bp.connect(g);
    g.connect(audio.sfxGain);
    src.start(t);
    src.stop(t + 0.26);
    disconnectOnEnded([src, bp, g], src);
  }

  function playSfxJump(doubleJump) {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    var osc = audio.ctx.createOscillator();
    var g = audio.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(doubleJump ? 340 : 210, t);
    osc.frequency.exponentialRampToValueAtTime(doubleJump ? 620 : 440, t + 0.14);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(g);
    g.connect(audio.sfxGain);
    osc.start(t);
    osc.stop(t + 0.16);
    disconnectOnEnded([osc, g], osc);
  }

  function playSfxPickup() {
    playNote(587.33, 0.09, 'triangle', 0.22, audio.sfxGain, 0);
    playNote(880.0, 0.14, 'triangle', 0.24, audio.sfxGain, 0.06);
  }

  function playSfxHit() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    var osc = audio.ctx.createOscillator();
    var g = audio.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.2);
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
    osc.connect(g);
    g.connect(audio.sfxGain);
    osc.start(t);
    osc.stop(t + 0.22);
    disconnectOnEnded([osc, g], osc);
  }

  function playSfxShockwave() {
    if (!audio.initialized || !audio.ctx) return;
    var t = audio.ctx.currentTime;
    var osc = audio.ctx.createOscillator();
    var g = audio.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.42);
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
    osc.connect(g);
    g.connect(audio.sfxGain);
    osc.start(t);
    osc.stop(t + 0.45);
    disconnectOnEnded([osc, g], osc);
  }

  function playSfxBossVictory() {
    playNote(392.0, 0.14, 'triangle', 0.24, audio.sfxGain, 0);
    playNote(493.88, 0.14, 'triangle', 0.24, audio.sfxGain, 0.11);
    playNote(587.33, 0.14, 'triangle', 0.26, audio.sfxGain, 0.22);
    playNote(783.99, 0.36, 'triangle', 0.30, audio.sfxGain, 0.33);
  }

  function playSfxUi() {
    playNote(660, 0.055, 'sine', 0.12, audio.sfxGain, 0);
  }

  /* ------------------------------------------------------------------------
     4. RENDERER, SOFTWARE-WEBGL GUARD & LIGHTING SETUP
     ------------------------------------------------------------------------ */
  var canvas = document.getElementById('gameCanvas');

  var isSoftwareGl = (function () {
    try {
      var probe = document.createElement('canvas');
      var gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch (e) {
      return true;
    }
  })();

  var renderer = null;
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 220);
  camera.position.set(0, 5.2, 11.5);

  function createRenderer() {
    if (renderer) {
      try { renderer.dispose(); } catch (e) {}
    }
    var useAA = settings.antialias === 'on' && !isSoftwareGl;
    var opts = {
      canvas: canvas,
      antialias: useAA,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false
    };

    try {
      renderer = new THREE.WebGLRenderer(opts);
    } catch (e1) {
      if (typeof THREE.WebGL1Renderer === 'function') {
        try {
          renderer = new THREE.WebGL1Renderer(opts);
        } catch (e2) {
          renderer = null;
        }
      }
    }

    if (!renderer) {
      document.getElementById('webglFallback').hidden = false;
      return false;
    }

    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    applyGraphicsSettings();
    return true;
  }

  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
  });
  canvas.addEventListener('webglcontextrestored', function () {
    applyGraphicsSettings();
  });

  scene.background = new THREE.Color(BIOMES[0].daySky);
  scene.fog = new THREE.Fog(BIOMES[0].daySky, 36, 92);

  var hemiLight = new THREE.HemisphereLight(BIOMES[0].hemiSky, BIOMES[0].hemiGround, 0.74);
  hemiLight.position.set(0, 35, 0);
  scene.add(hemiLight);

  var keyLight = new THREE.DirectionalLight(BIOMES[0].dayLight, 1.05);
  keyLight.position.set(16, 26, 14);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 90;
  keyLight.shadow.camera.left = -28;
  keyLight.shadow.camera.right = 28;
  keyLight.shadow.camera.top = 28;
  keyLight.shadow.camera.bottom = -28;
  keyLight.shadow.bias = -0.0006;
  scene.add(keyLight);
  scene.add(keyLight.target);

  var rimLight = new THREE.DirectionalLight(0xffd7a8, 0.28);
  rimLight.position.set(-14, 10, -24);
  scene.add(rimLight);

  function applyGraphicsSettings() {
    if (!renderer) return;
    var cfg = PRESET_CONFIG[settings.preset] || PRESET_CONFIG.medium;
    var dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cfg.pixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);

    var shadowsOn = settings.shadows === 'soft' && !isSoftwareGl;
    renderer.shadowMap.enabled = shadowsOn;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    keyLight.castShadow = shadowsOn;
    if (keyLight.shadow.mapSize.width !== cfg.shadowSize) {
      keyLight.shadow.mapSize.width = cfg.shadowSize;
      keyLight.shadow.mapSize.height = cfg.shadowSize;
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
    }

    if (scene.fog) {
      scene.fog.near = cfg.fogNear;
      scene.fog.far = cfg.fogFar;
    }
  }

  /* ------------------------------------------------------------------------
     5. PROCEDURAL TEXTURES & SHARED LAMBERT MATERIALS
     ------------------------------------------------------------------------ */
  function makeDirtTexture(baseHex, fleckHex) {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = fleckHex;
    for (var i = 0; i < 160; i++) {
      var x = (i * 53) % 128;
      var y = (i * 89) % 128;
      ctx.fillRect(x, y, 3 + (i % 4), 2 + (i % 3));
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    else if ('encoding' in tex && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeWoodTexture() {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#8d5b32';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#6f4421';
    for (var y = 0; y < 64; y += 16) {
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.fillStyle = '#a16b3d';
    for (var i = 0; i < 40; i++) {
      ctx.fillRect((i * 29) % 120, (i * 11) % 60, 14, 2);
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    else if ('encoding' in tex && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  var texDirt = makeDirtTexture('#ffffff', 'rgba(0,0,0,0.12)');
  var texWood = makeWoodTexture();

  var MAT = {
    ground: new THREE.MeshLambertMaterial({ color: BIOMES[0].groundColor, map: texDirt }),
    road: new THREE.MeshLambertMaterial({ color: BIOMES[0].roadColor, map: texDirt }),
    grass: new THREE.MeshLambertMaterial({ color: BIOMES[0].grassColor }),
    wood: new THREE.MeshLambertMaterial({ color: 0xc28a59, map: texWood }),
    woodDark: new THREE.MeshLambertMaterial({ color: 0x6e4323 }),
    barnRed: new THREE.MeshLambertMaterial({ color: 0xa63326 }),
    barnWhite: new THREE.MeshLambertMaterial({ color: 0xede2cf }),
    hay: new THREE.MeshLambertMaterial({ color: 0xe3b94f }),
    metal: new THREE.MeshLambertMaterial({ color: 0x767f88 }),
    steelGalv: new THREE.MeshLambertMaterial({ color: 0x9aa4ad }),
    steelDark: new THREE.MeshLambertMaterial({ color: 0x525a61 }),
    gold: new THREE.MeshLambertMaterial({ color: 0xffc145, emissive: 0x5c3800 }),
    cactus: new THREE.MeshLambertMaterial({ color: 0x458043 }),
    mesa: new THREE.MeshLambertMaterial({ color: 0xa1442c }),
    pine: new THREE.MeshLambertMaterial({ color: 0x1e4d3b }),
    slateRock: new THREE.MeshLambertMaterial({ color: 0x46576e }),
    lanternGlow: new THREE.MeshLambertMaterial({ color: 0xffdd78, emissive: 0xff9d2e }),

    skin: new THREE.MeshLambertMaterial({ color: 0xe8b48a }),
    denim: new THREE.MeshLambertMaterial({ color: 0x2f537d }),
    leather: new THREE.MeshLambertMaterial({ color: 0x5c3419 }),
    poncho: new THREE.MeshLambertMaterial({ color: 0xb34329 }),
    hat: new THREE.MeshLambertMaterial({ color: 0x6b3e1f }),
    bandana: new THREE.MeshLambertMaterial({ color: 0xc9302c }),

    wolfFur: new THREE.MeshLambertMaterial({ color: 0x666d78 }),
    wolfDark: new THREE.MeshLambertMaterial({ color: 0x3b4047 }),
    wolfAlpha: new THREE.MeshLambertMaterial({ color: 0x383e4a }),
    snakeBody: new THREE.MeshLambertMaterial({ color: 0x4f7d32 }),
    snakeBelly: new THREE.MeshLambertMaterial({ color: 0xc9b159 }),
    boarFur: new THREE.MeshLambertMaterial({ color: 0x4f3524 }),
    boarArmor: new THREE.MeshLambertMaterial({ color: 0x2c221d }),
    ivory: new THREE.MeshLambertMaterial({ color: 0xf4ebd9 }),
    eyeAmber: new THREE.MeshLambertMaterial({ color: 0xffc83b, emissive: 0xcc7a00 }),
    eyeRed: new THREE.MeshLambertMaterial({ color: 0xff3b2f, emissive: 0xb3140c }),

    appleRed: new THREE.MeshLambertMaterial({ color: 0xd9322b, emissive: 0x330500 }),
    wheatGold: new THREE.MeshLambertMaterial({ color: 0xf0be43, emissive: 0x4a3000 }),
    horseshoeGold: new THREE.MeshLambertMaterial({ color: 0xffd54f, emissive: 0x704800 }),
    horseCoat: new THREE.MeshLambertMaterial({ color: 0x8f4c24 }),
    alpacaCoat: new THREE.MeshLambertMaterial({ color: 0xf2ece1 }),
    chickenWhite: new THREE.MeshLambertMaterial({ color: 0xf7f4ed }),
    bullCoat: new THREE.MeshLambertMaterial({ color: 0x3d2419 }),
    shieldAura: new THREE.MeshLambertMaterial({ color: 0x88e5ff, emissive: 0x26758f, transparent: true, opacity: 0.42 }),

    bulletPlayer: new THREE.MeshLambertMaterial({ color: 0xffe066, emissive: 0xd98000 }),
    bulletRapid: new THREE.MeshLambertMaterial({ color: 0xfff3a8, emissive: 0xffa61a }),
    bulletSpecial: new THREE.MeshLambertMaterial({ color: 0xffe67a, emissive: 0xff9800 }),
    shockwave: new THREE.MeshLambertMaterial({ color: 0xff6e40, emissive: 0xc92a00, transparent: true, opacity: 0.85 }),
    lassoRope: new THREE.MeshLambertMaterial({ color: 0xe6b553, emissive: 0x4a3200 }),
    reticle: new THREE.MeshBasicMaterial({ color: 0xffc145, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  };

  /* ------------------------------------------------------------------------
     6. COMPOSITE 3-12 PART 3D MODELS (ALL FACING -Z BY DEFAULT)
     ------------------------------------------------------------------------ */
  function setShadow(obj, cast, receive) {
    obj.traverse(function (c) {
      if (c.isMesh) {
        c.castShadow = !!cast;
        c.receiveShadow = !!receive;
      }
    });
  }

  function createCowboyModel() {
    var root = new THREE.Group();

    var contact = new THREE.Mesh(
      new THREE.CircleGeometry(0.65, 14),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.02;
    root.add(contact);

    var bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    var legGeo = new THREE.BoxGeometry(0.24, 0.56, 0.24);
    var bootGeo = new THREE.BoxGeometry(0.26, 0.24, 0.34);

    var legL = new THREE.Group();
    legL.position.set(-0.18, 0.78, 0);
    var legLMesh = new THREE.Mesh(legGeo, MAT.denim);
    legLMesh.position.y = -0.28;
    var bootL = new THREE.Mesh(bootGeo, MAT.leather);
    bootL.position.set(0, -0.64, -0.04);
    legL.add(legLMesh, bootL);

    var legR = new THREE.Group();
    legR.position.set(0.18, 0.78, 0);
    var legRMesh = new THREE.Mesh(legGeo, MAT.denim);
    legRMesh.position.y = -0.28;
    var bootR = new THREE.Mesh(bootGeo, MAT.leather);
    bootR.position.set(0, -0.64, -0.04);
    legR.add(legRMesh, bootR);

    bodyGroup.add(legL, legR);

    var torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.76, 0.46), MAT.barnWhite);
    torso.position.y = 1.16;
    var poncho = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 0.52, 6), MAT.poncho);
    poncho.position.y = 1.26;
    var belt = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.12, 0.50), MAT.leather);
    belt.position.y = 0.84;
    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.08), MAT.gold);
    buckle.position.set(0, 0.84, -0.25);
    bodyGroup.add(torso, poncho, belt, buckle);

    var head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.42), MAT.skin);
    head.position.y = 1.76;
    var bandana = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.45), MAT.bandana);
    bandana.position.y = 1.62;
    bodyGroup.add(head, bandana);

    var hatGroup = new THREE.Group();
    hatGroup.position.y = 1.98;
    var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.06, 10), MAT.hat);
    var crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.28, 8), MAT.hat);
    crown.position.y = 0.15;
    var hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 8), MAT.leather);
    hatBand.position.y = 0.05;
    hatGroup.add(brim, crown, hatBand);
    bodyGroup.add(hatGroup);

    var gunArm = new THREE.Group();
    gunArm.position.set(0.38, 1.38, -0.05);
    var sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.46), MAT.barnWhite);
    sleeve.position.z = -0.22;
    var barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 0.36), MAT.metal);
    barrel.position.set(0, 0.04, -0.52);
    var grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.11), MAT.leather);
    grip.position.set(0, -0.04, -0.38);
    gunArm.add(sleeve, barrel, grip);
    bodyGroup.add(gunArm);

    var lassoArm = new THREE.Group();
    lassoArm.position.set(-0.38, 1.38, 0);
    var lSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.44, 0.20), MAT.barnWhite);
    lSleeve.position.y = -0.18;
    var ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 12), MAT.lassoRope);
    ropeCoil.rotation.y = Math.PI / 2;
    ropeCoil.position.set(-0.06, -0.34, -0.08);
    lassoArm.add(lSleeve, ropeCoil);
    bodyGroup.add(lassoArm);

    var mountHorse = createHorseModel();
    mountHorse.scale.setScalar(1.05);
    mountHorse.visible = false;
    root.add(mountHorse);

    var mountBull = createBullModel();
    mountBull.scale.setScalar(1.1);
    mountBull.visible = false;
    root.add(mountBull);

    var companionAlpaca = createAlpacaModel();
    companionAlpaca.position.set(-0.95, 0, 0.65);
    companionAlpaca.scale.setScalar(0.8);
    companionAlpaca.visible = false;
    root.add(companionAlpaca);

    var shieldSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45, 1), MAT.shieldAura);
    shieldSphere.position.y = 1.1;
    shieldSphere.visible = false;
    root.add(shieldSphere);

    var companionChicken = createChickenModel();
    companionChicken.position.set(0, 2.38, 0);
    companionChicken.scale.setScalar(0.85);
    companionChicken.visible = false;
    bodyGroup.add(companionChicken);

    setShadow(root, true, true);
    root.userData = {
      bodyGroup: bodyGroup,
      legL: legL,
      legR: legR,
      gunArm: gunArm,
      lassoArm: lassoArm,
      mountHorse: mountHorse,
      mountBull: mountBull,
      companionAlpaca: companionAlpaca,
      shieldSphere: shieldSphere,
      companionChicken: companionChicken
    };
    return root;
  }

  function createWolfModel(isBoss) {
    var g = new THREE.Group();
    var mat = isBoss ? MAT.wolfAlpha : MAT.wolfFur;
    var eyeMat = isBoss ? MAT.eyeRed : MAT.eyeAmber;

    var torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.56, 1.15), mat);
    torso.position.y = 0.68;
    var chest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.64, 0.55), isBoss ? MAT.wolfDark : mat);
    chest.position.set(0, 0.72, -0.32);
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.46), mat);
    head.position.set(0, 0.96, -0.68);
    var snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.32), MAT.wolfDark);
    snout.position.set(0, 0.90, -0.98);

    var earL = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), MAT.wolfDark);
    earL.position.set(-0.14, 1.24, -0.62);
    var earR = earL.clone();
    earR.position.x = 0.14;

    var eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), eyeMat);
    eyeL.position.set(-0.15, 1.03, -0.88);
    var eyeR = eyeL.clone();
    eyeR.position.x = 0.15;

    var tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.46), MAT.wolfDark);
    tail.position.set(0, 0.78, 0.72);
    tail.rotation.x = 0.45;

    var legs = [];
    var lPos = [[-0.18, 0.22, -0.38], [0.18, 0.22, -0.38], [-0.18, 0.22, 0.38], [0.18, 0.22, 0.38]];
    var legGeo = new THREE.BoxGeometry(0.16, 0.46, 0.16);
    for (var i = 0; i < 4; i++) {
      var lg = new THREE.Mesh(legGeo, MAT.wolfDark);
      lg.position.set(lPos[i][0], lPos[i][1], lPos[i][2]);
      g.add(lg);
      legs.push(lg);
    }

    if (isBoss) {
      var mane = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.68, 6), MAT.wolfDark);
      mane.rotation.x = -Math.PI / 2;
      mane.position.set(0, 0.95, -0.22);
      g.add(mane);
      g.scale.setScalar(2.45);
    }

    g.add(torso, chest, head, snout, earL, earR, eyeL, eyeR, tail);
    setShadow(g, true, false);
    g.userData = { legs: legs, tail: tail };
    return g;
  }

  function createSnakeModel() {
    var g = new THREE.Group();
    var segs = [];
    for (var i = 0; i < 5; i++) {
      var r = 0.22 - i * 0.025;
      var seg = new THREE.Mesh(
        new THREE.BoxGeometry(r * 1.4, r * 1.4, 0.32),
        i % 2 === 0 ? MAT.snakeBody : MAT.snakeBelly
      );
      seg.position.set(0, 0.18, i * 0.26 - 0.2);
      g.add(seg);
      segs.push(seg);
    }
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.34), MAT.snakeBody);
    head.position.set(0, 0.38, -0.42);
    var eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), MAT.eyeAmber);
    eyeL.position.set(-0.11, 0.43, -0.56);
    var eyeR = eyeL.clone();
    eyeR.position.x = 0.11;
    var tongue = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.22), MAT.bandana);
    tongue.position.set(0, 0.34, -0.66);
    var rattle = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 5), MAT.hay);
    rattle.rotation.x = 0.4;
    rattle.position.set(0, 0.30, 1.02);

    g.add(head, eyeL, eyeR, tongue, rattle);
    setShadow(g, true, false);
    g.userData = { segs: segs, head: head };
    return g;
  }

  function createBoarModel(isBoss) {
    var g = new THREE.Group();
    var furMat = isBoss ? MAT.boarArmor : MAT.boarFur;

    var body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 1.18), furMat);
    body.position.y = 0.68;
    var ridge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.92), MAT.woodDark);
    ridge.position.set(0, 1.08, -0.05);
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.52, 0.48), furMat);
    head.position.set(0, 0.66, -0.72);
    var snout = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.22, 6), MAT.skin);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.58, -1.02);

    var tuskL = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 5), MAT.ivory);
    tuskL.rotation.x = -0.65;
    tuskL.position.set(-0.20, 0.64, -0.96);
    var tuskR = tuskL.clone();
    tuskR.position.x = 0.20;

    var eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), MAT.eyeRed);
    eyeL.position.set(-0.22, 0.78, -0.88);
    var eyeR = eyeL.clone();
    eyeR.position.x = 0.22;

    var legs = [];
    var lGeo = new THREE.BoxGeometry(0.18, 0.36, 0.18);
    var lPos = [[-0.22, 0.18, -0.4], [0.22, 0.18, -0.4], [-0.22, 0.18, 0.4], [0.22, 0.18, 0.4]];
    for (var i = 0; i < 4; i++) {
      var lg = new THREE.Mesh(lGeo, MAT.woodDark);
      lg.position.set(lPos[i][0], lPos[i][1], lPos[i][2]);
      g.add(lg);
      legs.push(lg);
    }

    if (isBoss) {
      var shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.85, 0.55), MAT.metal);
      shoulder.position.set(0, 0.78, -0.35);
      g.add(shoulder);
      g.scale.setScalar(2.35);
    }

    g.add(body, ridge, head, snout, tuskL, tuskR, eyeL, eyeR);
    setShadow(g, true, false);
    g.userData = { legs: legs };
    return g;
  }

  function createHorseModel() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 1.45), MAT.horseCoat);
    body.position.y = 0.88;
    var neck = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.32), MAT.horseCoat);
    neck.position.set(0, 1.24, -0.62);
    neck.rotation.x = 0.35;
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.28, 0.48), MAT.horseCoat);
    head.position.set(0, 1.46, -0.88);
    var mane = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 0.12), MAT.woodDark);
    mane.position.set(0, 1.32, -0.48);
    mane.rotation.x = 0.35;
    var tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.14), MAT.woodDark);
    tail.position.set(0, 0.78, 0.80);
    tail.rotation.x = -0.3;

    var lGeo = new THREE.BoxGeometry(0.16, 0.68, 0.16);
    var lPos = [[-0.18, 0.34, -0.52], [0.18, 0.34, -0.52], [-0.18, 0.34, 0.52], [0.18, 0.34, 0.52]];
    for (var i = 0; i < 4; i++) {
      var lg = new THREE.Mesh(lGeo, MAT.leather);
      lg.position.set(lPos[i][0], lPos[i][1], lPos[i][2]);
      g.add(lg);
    }
    g.add(body, neck, head, mane, tail);
    setShadow(g, true, false);
    return g;
  }

  function createAlpacaModel() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.55, 0.95), MAT.alpacaCoat);
    body.position.y = 0.72;
    var neck = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.26), MAT.alpacaCoat);
    neck.position.set(0, 1.22, -0.36);
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.34), MAT.alpacaCoat);
    head.position.set(0, 1.58, -0.46);
    var earL = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 4), MAT.alpacaCoat);
    earL.position.set(-0.09, 1.78, -0.38);
    var earR = earL.clone();
    earR.position.x = 0.09;
    var lGeo = new THREE.BoxGeometry(0.14, 0.5, 0.14);
    var lPos = [[-0.16, 0.25, -0.32], [0.16, 0.25, -0.32], [-0.16, 0.25, 0.32], [0.16, 0.25, 0.32]];
    for (var i = 0; i < 4; i++) {
      var lg = new THREE.Mesh(lGeo, MAT.alpacaCoat);
      lg.position.set(lPos[i][0], lPos[i][1], lPos[i][2]);
      g.add(lg);
    }
    g.add(body, neck, head, earL, earR);
    setShadow(g, true, false);
    return g;
  }

  function createChickenModel() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.45, 0.55), MAT.chickenWhite);
    body.position.y = 0.35;
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.30, 0.28), MAT.chickenWhite);
    head.position.set(0, 0.62, -0.26);
    var comb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.18), MAT.bandana);
    comb.position.set(0, 0.82, -0.26);
    var beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 4), MAT.gold);
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(0, 0.60, -0.46);
    var wingL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.32), MAT.alpacaCoat);
    wingL.position.set(-0.25, 0.38, 0);
    var wingR = wingL.clone();
    wingR.position.x = 0.25;
    g.add(body, head, comb, beak, wingL, wingR);
    g.userData = { wingL: wingL, wingR: wingR };
    setShadow(g, true, false);
    return g;
  }

  function createBullModel() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.76, 1.42), MAT.bullCoat);
    body.position.y = 0.82;
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.50, 0.46), MAT.bullCoat);
    head.position.set(0, 0.88, -0.84);
    var hornL = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 5), MAT.ivory);
    hornL.rotation.z = 0.5;
    hornL.rotation.x = -0.6;
    hornL.position.set(-0.30, 1.18, -0.92);
    var hornR = hornL.clone();
    hornR.rotation.z = -0.5;
    hornR.position.x = 0.30;
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 5, 10), MAT.gold);
    ring.position.set(0, 0.74, -1.10);
    var lGeo = new THREE.BoxGeometry(0.18, 0.48, 0.18);
    var lPos = [[-0.24, 0.24, -0.48], [0.24, 0.24, -0.48], [-0.24, 0.24, 0.48], [0.24, 0.24, 0.48]];
    for (var i = 0; i < 4; i++) {
      var lg = new THREE.Mesh(lGeo, MAT.woodDark);
      lg.position.set(lPos[i][0], lPos[i][1], lPos[i][2]);
      g.add(lg);
    }
    g.add(body, head, hornL, hornR, ring);
    setShadow(g, true, false);
    return g;
  }

  function createHorseshoeModel() {
    var g = new THREE.Group();
    // U-shaped Horseshoe built from Torus arc + nail tips
    var arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.09, 6, 14, Math.PI * 1.35),
      MAT.horseshoeGold
    );
    arc.rotation.z = -Math.PI * 0.175;
    arc.position.y = 0.46;
    var tipL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.14), MAT.ivory);
    tipL.position.set(-0.34, 0.20, 0);
    var tipR = tipL.clone();
    tipR.position.x = 0.34;
    g.add(arc, tipL, tipR);
    setShadow(g, true, false);
    return g;
  }

  /* ------------------------------------------------------------------------
     7. CLASSIC AMERICAN WINDMILL & TRAVERSABLE 3D STRUCTURES (EXACT HEIGHTS!)
     ------------------------------------------------------------------------ */
  function createAmericanWindmillProp() {
    var g = new THREE.Group();

    // 4-legged tapered steel lattice tower
    var legGeo = new THREE.BoxGeometry(0.14, 9.6, 0.14);
    var corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (var c = 0; c < 4; c++) {
      var leg = new THREE.Mesh(legGeo, MAT.steelDark);
      leg.position.set(corners[c][0] * 0.72, 4.7, corners[c][1] * 0.72);
      leg.rotation.z = corners[c][0] * 0.11;
      leg.rotation.x = -corners[c][1] * 0.11;
      g.add(leg);
    }

    // Horizontal steel lattice cross-braces (3 tiers)
    var braceHeights = [2.4, 5.2, 7.6];
    var braceWidths = [1.85, 1.35, 0.90];
    for (var b = 0; b < 3; b++) {
      var bh = braceHeights[b];
      var bw = braceWidths[b];
      var barF = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.09, 0.09), MAT.steelGalv);
      barF.position.set(0, bh, bw * 0.5);
      var barB = barF.clone(); barB.position.z = -bw * 0.5;
      var barL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, bw), MAT.steelGalv);
      barL.position.set(-bw * 0.5, bh, 0);
      var barR = barL.clone(); barR.position.x = bw * 0.5;
      g.add(barF, barB, barL, barR);
    }

    // Top Gearbox Head + Classic American Tail Vane (rudder fin)
    var headBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 0.85), MAT.steelDark);
    headBox.position.set(0, 9.5, 0);
    var vaneArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 2.2), MAT.steelGalv);
    vaneArm.position.set(0, 9.55, -1.35);
    var vaneFin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.25, 1.25), MAT.steelGalv);
    vaneFin.position.set(0, 9.7, -2.25);
    var vaneStripe = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.42), MAT.barnRed);
    vaneStripe.position.set(0, 9.85, -2.62);
    g.add(headBox, vaneArm, vaneFin, vaneStripe);

    // Classic Multi-Blade Galvanized Turbine Wheel (12 angled fan blades + double rings)
    var rotor = new THREE.Group();
    rotor.position.set(0, 9.55, 0.68);
    var outerRim = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.06, 6, 20), MAT.steelGalv);
    var innerRim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 16), MAT.steelDark);
    var hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 8), MAT.barnRed);
    hubCap.rotation.x = Math.PI / 2;
    rotor.add(outerRim, innerRim, hubCap);

    var bladeGeo = new THREE.BoxGeometry(0.38, 1.35, 0.04);
    for (var i = 0; i < 12; i++) {
      var arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / 12;
      var blade = new THREE.Mesh(bladeGeo, i % 3 === 0 ? MAT.barnWhite : MAT.steelGalv);
      blade.position.y = 1.48;
      blade.rotation.y = 0.42; // pitched fan blade angle
      arm.add(blade);
      rotor.add(arm);
    }

    g.add(rotor);
    g.userData = { rotor: rotor };
    setShadow(g, true, false);
    return g;
  }

  function createCactusProp() {
    var g = new THREE.Group();
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 3.4, 7), MAT.cactus);
    trunk.position.y = 1.7;
    var armL = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 1.2, 6), MAT.cactus);
    armL.position.set(-0.55, 2.0, 0);
    armL.rotation.z = 0.55;
    var armR = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 1.1, 6), MAT.cactus);
    armR.position.set(0.55, 2.3, 0);
    armR.rotation.z = -0.5;
    var flower = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.26, 5), MAT.gold);
    flower.position.y = 3.5;
    g.add(trunk, armL, armR, flower);
    setShadow(g, true, true);
    return g;
  }

  function createMesaRockProp() {
    var g = new THREE.Group();
    var b1 = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.4, 5.2, 6), MAT.mesa);
    b1.position.y = 2.6;
    var b2 = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.1, 3.2, 6), MAT.mesa);
    b2.position.set(1.8, 1.6, -0.6);
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 0.45, 6), MAT.woodDark);
    cap.position.y = 5.3;
    g.add(b1, b2, cap);
    setShadow(g, true, false);
    return g;
  }

  function createPineProp() {
    var g = new THREE.Group();
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 1.8, 6), MAT.woodDark);
    trunk.position.y = 0.9;
    var c1 = new THREE.Mesh(new THREE.ConeGeometry(1.65, 2.4, 7), MAT.pine);
    c1.position.y = 2.5;
    var c2 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.1, 7), MAT.pine);
    c2.position.y = 3.75;
    var c3 = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.7, 7), MAT.pine);
    c3.position.y = 4.85;
    g.add(trunk, c1, c2, c3);
    setShadow(g, true, false);
    return g;
  }

  function createLanternPostProp() {
    var g = new THREE.Group();
    var post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.4, 0.24), MAT.woodDark);
    post.position.y = 1.7;
    var arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.18), MAT.woodDark);
    arm.position.set(0.38, 3.2, 0);
    var lantern = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.36), MAT.lanternGlow);
    lantern.position.set(0.75, 2.9, 0);
    g.add(post, arm, lantern);
    setShadow(g, true, false);
    return g;
  }

  function createHayBaleProp() {
    var g = new THREE.Group();
    var b1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.2), MAT.hay);
    b1.position.y = 0.5;
    var b2 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 1.0), MAT.hay);
    b2.position.set(0.2, 1.4, 0);
    g.add(b1, b2);
    setShadow(g, true, true);
    return g;
  }

  // Playable 3D Structures (Solid 3D colliders + exact heights + bridge ramps!)
  // Barn: tunnel walls at x=+-2.35, roof slab 2.31..2.55, side hay-bale step (y=1.25)
  function createTraversableBarnModel() {
    var g = new THREE.Group();
    var wallL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.32, 5.8), MAT.barnRed);
    wallL.position.set(-2.35, 1.16, 0);
    var wallR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.32, 5.8), MAT.barnRed);
    wallR.position.set(2.35, 1.16, 0);
    var roofDeck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 6.2), MAT.woodDark);
    roofDeck.position.set(0, 2.43, 0); // bottom = 2.31, top = 2.55
    var trimF = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 0.16), MAT.barnWhite);
    trimF.position.set(0, 2.43, 3.06);
    var trimB = trimF.clone();
    trimB.position.z = -3.06;
    // Side hay-bale step for easy climb onto the roof
    var hayStep = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.25, 1.8), MAT.hay);
    hayStep.position.set(-3.35, 0.625, 0);
    // Grapple beam overhead
    var post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.4, 0.26), MAT.woodDark);
    post.position.set(2.2, 3.75, 0);
    var beam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.24, 0.26), MAT.wood);
    beam.position.set(1.0, 4.95, 0);
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 6, 12), MAT.gold);
    ring.position.set(0, 4.6, 0);
    g.add(wallL, wallR, roofDeck, trimF, trimB, hayStep, post, beam, ring);
    setShadow(g, true, true);
    return g;
  }

  // Bridge: deck 1.67..1.95 (depth 5.6, z=-2.8..+2.8) + front/back entry ramps (z=+-2.8..+-4.9)
  function createBridgeModel() {
    var g = new THREE.Group();
    var deck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.28, 5.6), MAT.wood);
    deck.position.set(0, 1.81, 0); // bottom = 1.67, top = 1.95

    var rampAng = Math.atan2(1.95, 2.1); // ~0.7484 rad
    var rampGeo = new THREE.BoxGeometry(4.2, 0.24, 2.95);
    var rampF = new THREE.Mesh(rampGeo, MAT.wood);
    rampF.position.set(0, 0.875, 3.85);
    rampF.rotation.x = rampAng;
    var rampB = new THREE.Mesh(rampGeo, MAT.wood);
    rampB.position.set(0, 0.875, -3.85);
    rampB.rotation.x = -rampAng;

    var postGeo = new THREE.BoxGeometry(0.28, 2.6, 0.28);
    var coords = [[-2.0, 1.3, -2.65], [2.0, 1.3, -2.65], [-2.0, 1.3, 2.65], [2.0, 1.3, 2.65]];
    for (var i = 0; i < 4; i++) {
      var p = new THREE.Mesh(postGeo, MAT.woodDark);
      p.position.set(coords[i][0], coords[i][1], coords[i][2]);
      g.add(p);
    }
    var railL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 5.4), MAT.woodDark);
    railL.position.set(-2.0, 2.45, 0);
    var railR = railL.clone();
    railR.position.x = 2.0;
    var archBeam = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.24, 0.26), MAT.woodDark);
    archBeam.position.set(0, 4.65, 0);
    var pArchL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.3, 0.24), MAT.woodDark);
    pArchL.position.set(-2.0, 3.5, 0);
    var pArchR = pArchL.clone();
    pArchR.position.x = 2.0;
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.07, 6, 12), MAT.gold);
    ring.position.set(0, 4.28, 0);
    g.add(deck, rampF, rampB, railL, railR, archBeam, pArchL, pArchR, ring);
    setShadow(g, true, true);
    return g;
  }

  // Wagon: flat supply cargo top at exact y = 1.45
  function createWagonModel() {
    var g = new THREE.Group();
    var bed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.26, 4.2), MAT.woodDark);
    bed.position.set(0, 0.85, 0); // top 0.98
    var cargoDeck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.47, 3.8), MAT.wood);
    cargoDeck.position.set(0, 1.215, 0); // exact top = 1.45!
    var canvasStripL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 3.6), MAT.barnWhite);
    canvasStripL.position.set(-1.14, 1.30, 0);
    var canvasStripR = canvasStripL.clone();
    canvasStripR.position.x = 1.14;
    var wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.18, 10);
    var wPos = [[-1.38, 0.55, -1.4], [1.38, 0.55, -1.4], [-1.38, 0.55, 1.4], [1.38, 0.55, 1.4]];
    for (var i = 0; i < 4; i++) {
      var w = new THREE.Mesh(wheelGeo, MAT.woodDark);
      w.rotation.z = Math.PI / 2;
      w.position.set(wPos[i][0], wPos[i][1], wPos[i][2]);
      g.add(w);
    }
    g.add(bed, cargoDeck, canvasStripL, canvasStripR);
    setShadow(g, true, true);
    return g;
  }

  // Rock: exact top = 1.80 (cap 0.24 centered at 1.68 -> top 1.80)
  function createRockPlatformModel() {
    var g = new THREE.Group();
    var rock = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.5, 1.6, 7), MAT.mesa);
    rock.position.y = 0.8;
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.24, 7), MAT.slateRock);
    cap.position.y = 1.68; // exact top = 1.80!
    g.add(rock, cap);
    setShadow(g, true, true);
    return g;
  }

  /* ------------------------------------------------------------------------
     8. CELESTIAL BODIES, RETICLE & OBJECT POOLS (BIDIRECTIONAL 3D Z)
     ------------------------------------------------------------------------ */
  var skySun = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false })
  );
  scene.add(skySun);

  var skyMoon = new THREE.Mesh(
    new THREE.SphereGeometry(3.8, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xebf3ff, fog: false })
  );
  scene.add(skyMoon);

  var lockReticle = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.98, 16), MAT.reticle);
  lockReticle.rotation.x = -Math.PI / 2;
  lockReticle.visible = false;
  scene.add(lockReticle);

  var lassoLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 1, 0)
  ]);
  var lassoLine = new THREE.Line(lassoLineGeo, new THREE.LineBasicMaterial({ color: 0xf0be54 }));
  lassoLine.visible = false;
  lassoLine.frustumCulled = false;
  scene.add(lassoLine);

  var lassoLoopMesh = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 12), MAT.lassoRope);
  lassoLoopMesh.visible = false;
  scene.add(lassoLoopMesh);

  var CHUNK_DEPTH = 18;
  var CHUNK_COUNT = 10;
  var terrainPool = [];
  (function initTerrainPool() {
    var groundGeo = new THREE.BoxGeometry(84, 2.0, CHUNK_DEPTH + 0.15);
    var roadGeo = new THREE.BoxGeometry(16.2, 0.1, CHUNK_DEPTH + 0.15);
    var fencePostGeo = new THREE.BoxGeometry(0.24, 1.35, 0.24);
    var fenceRailGeo = new THREE.BoxGeometry(0.12, 0.14, CHUNK_DEPTH);

    for (var i = 0; i < CHUNK_COUNT; i++) {
      var chunk = new THREE.Group();
      var gMesh = new THREE.Mesh(groundGeo, MAT.ground);
      gMesh.position.y = -1.0;
      gMesh.receiveShadow = true;

      var rMesh = new THREE.Mesh(roadGeo, MAT.road);
      rMesh.position.y = 0.01;
      rMesh.receiveShadow = true;

      var fenceGroup = new THREE.Group();
      var sides = [-8.5, 8.5];
      for (var s = 0; s < 2; s++) {
        var sx = sides[s];
        var rail1 = new THREE.Mesh(fenceRailGeo, MAT.wood);
        rail1.position.set(sx, 1.0, 0);
        var rail2 = rail1.clone();
        rail2.position.y = 0.55;
        fenceGroup.add(rail1, rail2);
        for (var pz = -6; pz <= 6; pz += 6) {
          var post = new THREE.Mesh(fencePostGeo, MAT.woodDark);
          post.position.set(sx, 0.67, pz);
          fenceGroup.add(post);
        }
      }

      chunk.add(gMesh, rMesh, fenceGroup);
      var cz = 36 - i * CHUNK_DEPTH;
      chunk.position.set(0, 0, cz);
      scene.add(chunk);
      terrainPool.push({ group: chunk, fenceGroup: fenceGroup, z: cz });
    }
  })();

  var arenaRingGroup = new THREE.Group();
  var ARENA_RADIUS = 16.5;
  (function initArenaRing() {
    var floor = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS + 0.8, ARENA_RADIUS + 0.8, 0.12, 24),
      MAT.road
    );
    floor.position.y = 0.02;
    floor.receiveShadow = true;
    arenaRingGroup.add(floor);

    var postGeo = new THREE.BoxGeometry(0.42, 1.6, 0.42);
    for (var i = 0; i < 20; i++) {
      var ang = (i / 20) * Math.PI * 2;
      var px = Math.cos(ang) * ARENA_RADIUS;
      var pz = Math.sin(ang) * ARENA_RADIUS;
      var pillar = new THREE.Mesh(postGeo, i % 2 === 0 ? MAT.woodDark : MAT.slateRock);
      pillar.position.set(px, 0.8, pz);
      pillar.lookAt(0, 0.8, 0);
      arenaRingGroup.add(pillar);
      if (i % 5 === 0) {
        var lan = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.42, 0.35), MAT.lanternGlow);
        lan.position.set(px, 1.85, pz);
        arenaRingGroup.add(lan);
      }
    }
    arenaRingGroup.visible = false;
    scene.add(arenaRingGroup);
  })();

  var PROP_POOL_SIZE = 44;
  var propPool = [];
  (function initPropPool() {
    for (var i = 0; i < PROP_POOL_SIZE; i++) {
      var slot = {
        group: new THREE.Group(),
        x: 0,
        z: 999,
        collRadius: 0.8,
        collHeight: 2.0,
        active: false,
        variants: {
          windmill: createAmericanWindmillProp(),
          cactus: createCactusProp(),
          mesa: createMesaRockProp(),
          pine: createPineProp(),
          lantern: createLanternPostProp(),
          hay: createHayBaleProp()
        }
      };
      for (var k in slot.variants) {
        slot.variants[k].visible = false;
        slot.group.add(slot.variants[k]);
      }
      scene.add(slot.group);
      propPool.push(slot);
    }
  })();

  var PLATFORM_POOL_SIZE = 18;
  var platformPool = [];
  (function initPlatformPool() {
    for (var i = 0; i < PLATFORM_POOL_SIZE; i++) {
      var g = new THREE.Group();
      var models = {
        barn: createTraversableBarnModel(),
        bridge: createBridgeModel(),
        wagon: createWagonModel(),
        rock: createRockPlatformModel()
      };
      for (var k in models) {
        models[k].visible = false;
        g.add(models[k]);
      }
      g.visible = false;
      scene.add(g);
      platformPool.push({
        active: false,
        type: 'rock',
        group: g,
        models: models,
        x: 0, y: 1.80, z: 0,
        halfW: 1.9, halfD: 1.9,
        hasGrapple: false,
        grappleX: 0, grappleY: 4.6, grappleZ: 0,
        wallHalfW: 0
      });
    }
  })();

  var BULLET_POOL_SIZE = 44;
  var bulletPool = [];
  (function initBulletPool() {
    var geo = new THREE.SphereGeometry(0.16, 6, 6);
    for (var i = 0; i < BULLET_POOL_SIZE; i++) {
      var m = new THREE.Mesh(geo, MAT.bulletPlayer);
      m.visible = false;
      scene.add(m);
      bulletPool.push({
        active: false,
        mesh: m,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0,
        damage: 1,
        isSpecial: false,
        hitRadiusSq: 1.15
      });
    }
  })();

  var MAX_PARTICLES = 160;
  var particlePool = [];
  (function initParticlePool() {
    var geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    for (var i = 0; i < MAX_PARTICLES; i++) {
      var mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      var m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      particlePool.push({
        active: false,
        mesh: m,
        mat: mat,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        gravity: 0,
        isFirefly: false,
        phase: Math.random() * 6.28
      });
    }
  })();

  var SHOCKWAVE_POOL_SIZE = 6;
  var shockwavePool = [];
  (function initShockwavePool() {
    var geo = new THREE.TorusGeometry(1.0, 0.18, 6, 28);
    geo.rotateX(Math.PI / 2);
    for (var i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      var m = new THREE.Mesh(geo, MAT.shockwave);
      m.visible = false;
      scene.add(m);
      shockwavePool.push({
        active: false,
        mesh: m,
        x: 0, z: 0,
        radius: 1.0,
        speed: 13.0,
        maxRadius: 22.0,
        hitPlayer: false
      });
    }
  })();

  var ENEMY_POOL_SIZE = 18;
  var enemyPool = [];
  (function initEnemyPool() {
    for (var i = 0; i < ENEMY_POOL_SIZE; i++) {
      var slot = {
        active: false,
        type: 'wolf',
        group: new THREE.Group(),
        models: {
          wolf: createWolfModel(false),
          snake: createSnakeModel(),
          boar: createBoarModel(false)
        },
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        yaw: 0,
        hp: 2, maxHp: 2,
        aiTimer: 0,
        stunTimer: 0,
        scoreValue: 120
      };
      for (var k in slot.models) {
        slot.models[k].visible = false;
        slot.group.add(slot.models[k]);
      }
      slot.group.visible = false;
      scene.add(slot.group);
      enemyPool.push(slot);
    }
  })();

  var bossModels = {
    wolf: createWolfModel(true),
    boar: createBoarModel(true)
  };
  var bossGroup = new THREE.Group();
  bossGroup.add(bossModels.wolf, bossModels.boar);
  bossGroup.visible = false;
  scene.add(bossGroup);

  var COLLECTIBLE_POOL_SIZE = 24;
  var collectiblePool = [];
  (function initCollectiblePool() {
    for (var i = 0; i < COLLECTIBLE_POOL_SIZE; i++) {
      var g = new THREE.Group();

      var appleGroup = new THREE.Group();
      var appleBody = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), MAT.appleRed);
      appleBody.position.y = 0.36;
      var appleLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.12), MAT.cactus);
      appleLeaf.position.set(0.08, 0.70, 0);
      appleGroup.add(appleBody, appleLeaf);

      var wheatGroup = new THREE.Group();
      var sheaf = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.72, 6), MAT.wheatGold);
      sheaf.position.y = 0.40;
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 6), MAT.bandana);
      band.position.y = 0.36;
      wheatGroup.add(sheaf, band);

      var horseshoeGroup = createHorseshoeModel();

      var horseM = createHorseModel();
      horseM.scale.setScalar(0.55);
      var alpacaM = createAlpacaModel();
      alpacaM.scale.setScalar(0.58);
      var chickenM = createChickenModel();
      chickenM.scale.setScalar(0.85);
      var bullM = createBullModel();
      bullM.scale.setScalar(0.52);

      var glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 14), MAT.gold);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.y = 0.12;

      var models = {
        apple: appleGroup,
        wheat: wheatGroup,
        horseshoe: horseshoeGroup,
        horse: horseM,
        alpaca: alpacaM,
        chicken: chickenM,
        bull: bullM
      };
      for (var k in models) {
        models[k].visible = false;
        g.add(models[k]);
      }
      g.add(glowRing);
      g.visible = false;
      scene.add(g);

      collectiblePool.push({
        active: false,
        type: 'apple',
        group: g,
        models: models,
        glowRing: glowRing,
        x: 0, y: 0, z: 0,
        baseY: 0,
        bobPhase: Math.random() * 6.28,
        reeling: false,
        roamPhase: Math.random() * 6.28,
        originX: 0
      });
    }
  })();

  /* ------------------------------------------------------------------------
     9. GAME STATE & PLAYER OBJECT
     ------------------------------------------------------------------------ */
  var cowboy = createCowboyModel();
  scene.add(cowboy);

  var state = {
    mode: 'menu',
    score: 0,
    minPlayerZ: 0,
    bonusScore: 0,
    biomeIdx: 0,
    biomeCycleCount: 0,
    nextBossScore: 4000,
    bossNumber: 0,
    bossActive: false,
    arenaCenterZ: 0,
    camX: 0, camY: 5.2, camZ: 11.5,
    lookX: 0, lookY: 1.4, lookZ: -6.0,
    spawnCursorZ: -20,
    propCursorZ: 24,
    fireflyTimer: 0,
    bannerTimer: 0,
    shakeTimer: 0,
    shakeIntensity: 0
  };

  var player = {
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    yaw: 0,
    grounded: true,
    crouching: false,
    coyoteTimer: 0,
    jumpBuffer: 0,
    hp: 5,
    maxHp: 5,
    stamina: 100,
    maxStamina: 100,
    horseshoes: 0,
    fireCooldown: 0,
    invulnTimer: 0,
    powerup: null,
    powerupTimer: 0,
    doubleJumpUsed: false,
    lassoTimer: 0,
    lassoTargetX: 0, lassoTargetY: 0, lassoTargetZ: 0,
    lassoPullItem: null,
    walkPhase: 0
  };

  var boss = {
    active: false,
    type: 'wolf',
    name: 'Lupo Alpha Gigante',
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.PI,
    hp: 20, maxHp: 20,
    phase: 'idle',
    timer: 0
  };

  /* ------------------------------------------------------------------------
     10. SPAWNERS & POOL RECYCLING
     ------------------------------------------------------------------------ */
  function spawnParticle(x, y, z, vx, vy, vz, colorHex, life, scale, gravity, isFirefly) {
    var cfg = PRESET_CONFIG[settings.preset] || PRESET_CONFIG.medium;
    var limit = cfg.maxParticles;
    for (var i = 0; i < limit; i++) {
      var p = particlePool[i];
      if (!p.active) {
        p.active = true;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.life = life;
        p.maxLife = life;
        p.gravity = gravity || 0;
        p.isFirefly = !!isFirefly;
        p.mat.color.setHex(colorHex);
        p.mat.opacity = 0.9;
        p.mesh.scale.setScalar(scale || 1);
        p.mesh.position.set(x, y, z);
        p.mesh.visible = true;
        return;
      }
    }
  }

  function spawnBurst(x, y, z, colorHex, count, speed) {
    for (var i = 0; i < count; i++) {
      var theta = Math.random() * Math.PI * 2;
      var spd = (0.3 + Math.random() * 0.7) * speed;
      spawnParticle(
        x, y, z,
        Math.cos(theta) * spd,
        Math.random() * spd + 1.5,
        Math.sin(theta) * spd,
        colorHex,
        0.35 + Math.random() * 0.3,
        0.75 + Math.random() * 0.6,
        -16,
        false
      );
    }
  }

  function spawnBullet(x, y, z, vx, vy, vz, isRapid, isSpecial) {
    for (var i = 0; i < BULLET_POOL_SIZE; i++) {
      var b = bulletPool[i];
      if (!b.active) {
        b.active = true;
        b.x = x; b.y = y; b.z = z;
        b.vx = vx; b.vy = vy; b.vz = vz;
        b.life = isSpecial ? 1.8 : 1.5;
        b.isSpecial = !!isSpecial;
        b.damage = isSpecial ? 10 : (isRapid ? 1.25 : 1.0);
        b.hitRadiusSq = isSpecial ? 3.2 : 1.15;
        b.mesh.material = isSpecial ? MAT.bulletSpecial : (isRapid ? MAT.bulletRapid : MAT.bulletPlayer);
        b.mesh.scale.setScalar(isSpecial ? 3.1 : 1.0);
        b.mesh.position.set(x, y, z);
        b.mesh.visible = true;
        return;
      }
    }
  }

  function spawnShockwave(x, z) {
    for (var i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      var s = shockwavePool[i];
      if (!s.active) {
        s.active = true;
        s.x = x; s.z = z;
        s.radius = 1.0;
        s.speed = 13.0;
        s.maxRadius = 22.0;
        s.hitPlayer = false;
        s.mesh.position.set(x, 0.25, z);
        s.mesh.scale.set(1, 1, 1);
        s.mesh.visible = true;
        return;
      }
    }
  }

  function spawnEnemy(type, x, y, z) {
    var tier = Math.floor(state.score / 2000);
    for (var i = 0; i < ENEMY_POOL_SIZE; i++) {
      var e = enemyPool[i];
      if (!e.active) {
        e.active = true;
        e.type = type;
        e.x = x; e.y = y || 0; e.z = z;
        e.vx = 0; e.vy = 0; e.vz = 0;
        e.yaw = Math.PI;
        e.aiTimer = Math.random() * 1.5;
        e.stunTimer = 0;
        if (type === 'wolf') {
          e.maxHp = 2 + Math.floor(tier * 0.6);
          e.scoreValue = 120;
        } else if (type === 'snake') {
          e.maxHp = 1 + Math.floor(tier * 0.5);
          e.scoreValue = 100;
        } else {
          e.maxHp = 3 + Math.floor(tier * 0.8);
          e.scoreValue = 150;
        }
        e.hp = e.maxHp;
        for (var k in e.models) {
          e.models[k].visible = (k === type);
        }
        e.group.position.set(e.x, e.y, e.z);
        e.group.visible = true;
        return e;
      }
    }
    return null;
  }

  function spawnCollectible(type, x, y, z) {
    for (var i = 0; i < COLLECTIBLE_POOL_SIZE; i++) {
      var c = collectiblePool[i];
      if (!c.active) {
        c.active = true;
        c.type = type;
        c.x = x; c.y = y; c.z = z;
        c.originX = x;
        c.baseY = y;
        c.reeling = false;
        for (var k in c.models) {
          c.models[k].visible = (k === type);
        }
        c.glowRing.visible = (type === 'horseshoe' || type === 'horse' || type === 'alpaca' || type === 'chicken' || type === 'bull');
        c.group.position.set(x, y, z);
        c.group.visible = true;
        return c;
      }
    }
    return null;
  }

  function spawnStructure(type, x, z) {
    for (var i = 0; i < PLATFORM_POOL_SIZE; i++) {
      var p = platformPool[i];
      if (!p.active) {
        p.active = true;
        p.type = type;
        p.x = x;
        p.z = z;
        for (var k in p.models) {
          p.models[k].visible = (k === type);
        }
        if (type === 'barn') {
          p.y = 2.55; // exact roof top
          p.halfW = 2.8;
          p.halfD = 3.1;
          p.hasGrapple = true;
          p.grappleX = x;
          p.grappleY = 4.6;
          p.grappleZ = z;
          p.wallHalfW = 2.35;
        } else if (type === 'bridge') {
          p.y = 1.95; // exact deck top
          p.halfW = 2.2;
          p.halfD = 2.8;
          p.hasGrapple = true;
          p.grappleX = x;
          p.grappleY = 4.28;
          p.grappleZ = z;
          p.wallHalfW = 0;
        } else if (type === 'wagon') {
          p.y = 1.45; // exact cargo deck top
          p.halfW = 1.38;
          p.halfD = 2.1;
          p.hasGrapple = false;
          p.wallHalfW = 0;
        } else {
          p.y = 1.80; // exact rock cap top
          p.halfW = 2.05;
          p.halfD = 2.05;
          p.hasGrapple = false;
          p.wallHalfW = 0;
        }
        p.group.position.set(x, 0, z);
        p.group.visible = true;
        return p;
      }
    }
    return null;
  }

  function configureSideProp(slot, zPos, biomeIdx, forcedSide, forcedType) {
    slot.active = true;
    slot.z = zPos;
    for (var k in slot.variants) {
      slot.variants[k].visible = false;
    }

    var side = forcedSide || (Math.random() < 0.5 ? -1 : 1);
    var dist = 10.5 + Math.random() * 14.0;
    var chosen = forcedType || 'hay';

    if (!forcedType) {
      var r = Math.random();
      if (biomeIdx === 0) {
        if (r < 0.28) { chosen = 'windmill'; dist = 14 + Math.random() * 11; }
        else if (r < 0.65) { chosen = 'hay'; dist = 9.5 + Math.random() * 5; }
        else { chosen = 'lantern'; dist = 9.2; }
      } else if (biomeIdx === 1) {
        if (r < 0.48) { chosen = 'mesa'; dist = 13 + Math.random() * 13; }
        else { chosen = 'cactus'; dist = 9.5 + Math.random() * 9; }
      } else {
        if (r < 0.72) { chosen = 'pine'; dist = 10 + Math.random() * 14; }
        else { chosen = 'lantern'; dist = 9.2; }
      }
    }

    slot.variants[chosen].visible = true;
    var scl = chosen === 'windmill' || chosen === 'lantern' ? 1 : (0.85 + Math.random() * 0.45);
    slot.x = side * dist;
    slot.collRadius = (chosen === 'mesa' ? 2.7 : chosen === 'windmill' ? 1.25 : chosen === 'pine' ? 1.05 : chosen === 'hay' ? 0.95 : chosen === 'cactus' ? 0.55 : 0.35) * scl;
    slot.collHeight = (chosen === 'windmill' ? 9.8 : chosen === 'mesa' ? 5.5 : chosen === 'pine' ? 5.5 : chosen === 'cactus' ? 3.5 : chosen === 'lantern' ? 3.4 : 1.85) * scl;
    slot.group.scale.setScalar(scl);
    slot.group.position.set(slot.x, 0, zPos);
    slot.group.rotation.y = side < 0 ? 0.25 : -0.25;
    slot.group.visible = true;
  }

  function populateInitialScene() {
    for (var i = 0; i < PROP_POOL_SIZE; i++) {
      var pz = 22 - i * 3.4;
      var fSide = null;
      var fType = null;
      if (i === 8) { fSide = -1; fType = 'windmill'; }
      else if (i === 10) { fSide = 1; fType = 'windmill'; }
      else if (i === 7) { fSide = 1; fType = 'hay'; }
      configureSideProp(propPool[i], pz, state.biomeIdx, fSide, fType);
      state.propCursorZ = pz - 3.4;
    }

    // Starter 3D structures & horseshoe ahead on trail
    spawnStructure('barn', 0, -14);
    spawnCollectible('apple', 0, 2.75, -14);
    spawnStructure('wagon', -4.2, -25);
    spawnCollectible('horseshoe', -4.2, 1.65, -25);
    spawnStructure('bridge', 3.4, -38);
    spawnCollectible('wheat', 3.4, 2.15, -38);
  }

  /* ------------------------------------------------------------------------
     11. HUD & UI CONTROLLER
     ------------------------------------------------------------------------ */
  var els = {
    hud: document.getElementById('hud'),
    hpRow: document.getElementById('hudHpRow'),
    staminaText: document.getElementById('hudStaminaText'),
    staminaFill: document.getElementById('hudStaminaFill'),
    hsCount: document.getElementById('hudHorseshoeCount'),
    hsPips: document.getElementById('hudHorseshoePips'),
    specialReady: document.getElementById('hudSpecialReady'),
    powerupBox: document.getElementById('hudPowerup'),
    powerupName: document.getElementById('hudPowerupName'),
    powerupTime: document.getElementById('hudPowerupTime'),
    powerupFill: document.getElementById('hudPowerupFill'),
    bossBox: document.getElementById('hudBoss'),
    bossName: document.getElementById('hudBossName'),
    bossFill: document.getElementById('hudBossHpFill'),
    score: document.getElementById('hudScore'),
    biome: document.getElementById('hudBiome'),
    cycle: document.getElementById('hudCycle'),
    banner: document.getElementById('eventBanner'),
    controlsHint: document.getElementById('controlsHint'),

    screenStart: document.getElementById('screenStart'),
    screenSettings: document.getElementById('screenSettings'),
    screenRecords: document.getElementById('screenRecords'),
    screenPause: document.getElementById('screenPause'),
    screenGameOver: document.getElementById('screenGameOver'),

    goScore: document.getElementById('goScore'),
    goBiome: document.getElementById('goBiome'),
    goReason: document.getElementById('goReason'),
    goNewRecordBox: document.getElementById('goNewRecordBox'),
    recordsBody: document.getElementById('recordsTableBody')
  };

  function showBanner(msg, dur) {
    els.banner.textContent = msg;
    els.banner.classList.add('visible');
    state.bannerTimer = dur || 2.4;
  }

  function renderHpRow() {
    var html = '<span class="hp-label">Salute</span>';
    for (var i = 0; i < player.maxHp; i++) {
      html += '<span class="heart-pip' + (i >= player.hp ? ' lost' : '') + '">♥</span>';
    }
    els.hpRow.innerHTML = html;
  }

  function renderHorseshoeRow() {
    els.hsCount.textContent = String(player.horseshoes);
    var html = '';
    for (var i = 0; i < 5; i++) {
      html += '<span class="hs-pip' + (i < player.horseshoes ? ' filled' : '') + '"></span>';
    }
    els.hsPips.innerHTML = html;
    els.specialReady.hidden = (player.horseshoes < 5);
  }

  function updateHud() {
    els.score.textContent = String(Math.floor(state.score)).padStart(5, '0');
    els.biome.textContent = BIOMES[state.biomeIdx].name;

    var subScore = state.score % 4000;
    var cycLabel = 'Giorno';
    if (state.biomeIdx === 2) cycLabel = subScore < 2000 ? 'Notte Stellata' : 'Notte Fonda';
    else if (state.biomeIdx === 1) cycLabel = subScore < 2000 ? 'Tramonto' : 'Crepuscolo';
    else cycLabel = subScore < 2000 ? 'Giorno' : 'Tramonto';
    els.cycle.textContent = cycLabel;

    var stamPct = Math.round((player.stamina / player.maxStamina) * 100);
    els.staminaText.textContent = stamPct + '%';
    els.staminaFill.style.width = stamPct + '%';

    if (player.powerup && player.powerupTimer > 0) {
      var pInfo = POWERUP_INFO[player.powerup];
      els.powerupBox.hidden = false;
      els.powerupName.textContent = pInfo.label;
      els.powerupTime.textContent = player.powerupTimer.toFixed(1) + 's';
      els.powerupFill.style.width = Math.max(0, (player.powerupTimer / pInfo.duration) * 100) + '%';
    } else {
      els.powerupBox.hidden = true;
    }

    if (boss.active) {
      els.bossBox.hidden = false;
      els.bossName.textContent = boss.name;
      els.bossFill.style.width = Math.max(0, (boss.hp / boss.maxHp) * 100) + '%';
    } else {
      els.bossBox.hidden = true;
    }
  }

  function renderRecordsTable() {
    if (!records.length) {
      els.recordsBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-dust);">Nessun record salvato</td></tr>';
      return;
    }
    var rows = '';
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      rows += '<tr>' +
        '<td class="num">#' + (i + 1) + '</td>' +
        '<td class="initials">' + r.initials + '</td>' +
        '<td class="num">' + r.score + '</td>' +
        '<td>' + r.biome + '</td>' +
      '</tr>';
    }
    els.recordsBody.innerHTML = rows;
  }

  var arcade = { letters: ['A', 'A', 'A'], slot: 0, saved: false, qualifies: false };

  function updateArcadeDom() {
    for (var i = 0; i < 3; i++) {
      var el = document.getElementById('initSlot' + i);
      el.textContent = arcade.letters[i];
      el.classList.toggle('active', i === arcade.slot);
    }
  }

  function stepArcadeLetter(slot, dir) {
    var code = arcade.letters[slot].charCodeAt(0) - 65;
    code = (code + dir + 26) % 26;
    arcade.letters[slot] = String.fromCharCode(65 + code);
    updateArcadeDom();
    playSfxUi();
  }

  function qualifiesForTop5(scoreVal) {
    if (scoreVal <= 0) return false;
    if (records.length < 5) return true;
    return scoreVal > records[records.length - 1].score;
  }

  function commitArcadeRecord() {
    if (arcade.saved) return;
    arcade.saved = true;
    var entry = {
      initials: arcade.letters.join(''),
      score: Math.floor(state.score),
      biome: BIOMES[state.biomeIdx].name
    };
    records.push(entry);
    records.sort(function (a, b) { return b.score - a.score; });
    records = records.slice(0, 5);
    saveRecords(records);
    els.goNewRecordBox.hidden = true;
    showBanner('RECORD SALVATO: ' + entry.initials + ' · ' + entry.score, 2.2);
    playSfxPickup();
  }

  /* ------------------------------------------------------------------------
     12. SETTINGS MODAL WIRING
     ------------------------------------------------------------------------ */
  var settingsReturnScreen = 'menu';

  function syncSettingsUI() {
    function markSeg(id, val) {
      var btns = document.querySelectorAll('#' + id + ' .seg-btn');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('active', btns[i].getAttribute('data-val') === val);
      }
    }
    markSeg('optPreset', settings.preset);
    markSeg('optShadows', settings.shadows);
    markSeg('optAA', settings.antialias);

    document.getElementById('optVolMaster').value = settings.volMaster;
    document.getElementById('valVolMaster').textContent = settings.volMaster + '%';
    document.getElementById('optVolMusic').value = settings.volMusic;
    document.getElementById('valVolMusic').textContent = settings.volMusic + '%';
    document.getElementById('optVolSfx').value = settings.volSfx;
    document.getElementById('valVolSfx').textContent = settings.volSfx + '%';
    document.getElementById('optMute').textContent = settings.muted ? 'Muto' : 'Attivo';
    document.getElementById('optStickSens').value = settings.stickSens;
    document.getElementById('valStickSens').textContent = (settings.stickSens / 100).toFixed(2).replace(/0$/, '') + 'x';
  }

  function bindSegmented(id, key, rebuildRenderer) {
    document.getElementById(id).addEventListener('click', function (e) {
      var btn = e.target.closest('.seg-btn');
      if (!btn) return;
      initAudio();
      playSfxUi();
      settings[key] = btn.getAttribute('data-val');
      saveSettings(settings);
      syncSettingsUI();
      if (rebuildRenderer) createRenderer();
      else applyGraphicsSettings();
    });
  }

  bindSegmented('optPreset', 'preset', false);
  bindSegmented('optShadows', 'shadows', false);
  bindSegmented('optAA', 'antialias', true);

  document.getElementById('optVolMaster').addEventListener('input', function (e) {
    initAudio();
    settings.volMaster = parseInt(e.target.value, 10);
    saveSettings(settings);
    syncSettingsUI();
    applyAudioSettings();
  });
  document.getElementById('optVolMusic').addEventListener('input', function (e) {
    initAudio();
    settings.volMusic = parseInt(e.target.value, 10);
    saveSettings(settings);
    syncSettingsUI();
    applyAudioSettings();
  });
  document.getElementById('optVolSfx').addEventListener('input', function (e) {
    initAudio();
    settings.volSfx = parseInt(e.target.value, 10);
    saveSettings(settings);
    syncSettingsUI();
    applyAudioSettings();
  });
  document.getElementById('optMute').addEventListener('click', function () {
    initAudio();
    playSfxUi();
    settings.muted = !settings.muted;
    saveSettings(settings);
    syncSettingsUI();
    applyAudioSettings();
  });
  document.getElementById('optStickSens').addEventListener('input', function (e) {
    settings.stickSens = parseInt(e.target.value, 10);
    saveSettings(settings);
    syncSettingsUI();
  });

  document.getElementById('btnSettingsReset').addEventListener('click', function () {
    initAudio();
    playSfxUi();
    var prevAA = settings.antialias;
    settings = Object.assign({}, DEFAULT_SETTINGS);
    saveSettings(settings);
    syncSettingsUI();
    applyAudioSettings();
    if (prevAA !== settings.antialias) createRenderer();
    else applyGraphicsSettings();
  });

  document.getElementById('btnSettingsClose').addEventListener('click', function () {
    initAudio();
    playSfxUi();
    els.screenSettings.hidden = true;
    if (settingsReturnScreen === 'pause') els.screenPause.hidden = false;
    else els.screenStart.hidden = false;
  });

  /* ------------------------------------------------------------------------
     13. GAME LIFECYCLE: START, PAUSE, GAME OVER
     ------------------------------------------------------------------------ */
  function resetWorldForRun() {
    state.score = 0;
    state.minPlayerZ = 0;
    state.bonusScore = 0;
    state.biomeIdx = 0;
    state.biomeCycleCount = 0;
    state.nextBossScore = 4000;
    state.bossNumber = 0;
    state.bossActive = false;
    state.arenaCenterZ = 0;
    state.camX = 0;
    state.camY = 5.2;
    state.camZ = 11.5;
    state.lookX = 0;
    state.lookY = 1.4;
    state.lookZ = -6.0;
    state.spawnCursorZ = -22;
    state.shakeTimer = 0;

    player.x = 0; player.y = 0; player.z = 0;
    player.vx = 0; player.vy = 0; player.vz = 0;
    player.yaw = 0;
    player.grounded = true;
    player.crouching = false;
    player.coyoteTimer = 0;
    player.jumpBuffer = 0;
    player.hp = player.maxHp;
    player.stamina = player.maxStamina;
    player.horseshoes = 0;
    player.fireCooldown = 0;
    player.invulnTimer = 0;
    player.powerup = null;
    player.powerupTimer = 0;
    player.doubleJumpUsed = false;
    player.lassoTimer = 0;
    player.lassoPullItem = null;

    boss.active = false;
    bossGroup.visible = false;
    arenaRingGroup.visible = false;
    lockReticle.visible = false;
    lassoLine.visible = false;
    lassoLoopMesh.visible = false;

    var i;
    for (i = 0; i < ENEMY_POOL_SIZE; i++) {
      enemyPool[i].active = false;
      enemyPool[i].group.visible = false;
    }
    for (i = 0; i < COLLECTIBLE_POOL_SIZE; i++) {
      collectiblePool[i].active = false;
      collectiblePool[i].group.visible = false;
    }
    for (i = 0; i < PLATFORM_POOL_SIZE; i++) {
      platformPool[i].active = false;
      platformPool[i].group.visible = false;
    }
    for (i = 0; i < BULLET_POOL_SIZE; i++) {
      bulletPool[i].active = false;
      bulletPool[i].mesh.visible = false;
    }
    for (i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      shockwavePool[i].active = false;
      shockwavePool[i].mesh.visible = false;
    }
    for (i = 0; i < MAX_PARTICLES; i++) {
      particlePool[i].active = false;
      particlePool[i].mesh.visible = false;
    }
    for (i = 0; i < CHUNK_COUNT; i++) {
      terrainPool[i].z = 36 - i * CHUNK_DEPTH;
      terrainPool[i].group.position.z = terrainPool[i].z;
      terrainPool[i].fenceGroup.visible = true;
    }

    MAT.ground.color.setHex(BIOMES[0].groundColor);
    MAT.road.color.setHex(BIOMES[0].roadColor);
    MAT.grass.color.setHex(BIOMES[0].grassColor);

    populateInitialScene();
    renderHpRow();
    renderHorseshoeRow();
    updateHud();
  }

  function startGame() {
    initAudio();
    playSfxUi();
    resetWorldForRun();
    state.mode = 'playing';
    els.screenStart.hidden = true;
    els.screenSettings.hidden = true;
    els.screenRecords.hidden = true;
    els.screenPause.hidden = true;
    els.screenGameOver.hidden = true;
    els.hud.hidden = false;
    showBanner('BIOMA: RANCH POLVEROSO', 2.4);
  }

  function pauseGame() {
    if (state.mode !== 'playing') return;
    state.mode = 'paused';
    els.screenPause.hidden = false;
    playSfxUi();
  }

  function resumeGame() {
    if (state.mode !== 'paused') return;
    state.mode = 'playing';
    els.screenPause.hidden = true;
    playSfxUi();
  }

  function returnToMenu() {
    playSfxUi();
    resetWorldForRun();
    state.mode = 'menu';
    els.hud.hidden = true;
    els.screenPause.hidden = true;
    els.screenGameOver.hidden = true;
    els.screenRecords.hidden = true;
    els.screenSettings.hidden = true;
    els.screenStart.hidden = false;
  }

  function triggerGameOver(reason) {
    state.mode = 'gameover';
    menuCooldown = 0.45;
    els.hud.hidden = true;
    els.screenGameOver.hidden = false;
    els.goScore.textContent = Math.floor(state.score);
    els.goBiome.textContent = BIOMES[state.biomeIdx].name;
    els.goReason.textContent = reason || 'Abbattuto nella frontiera';

    arcade.letters = ['A', 'A', 'A'];
    arcade.slot = 0;
    arcade.saved = false;
    arcade.qualifies = qualifiesForTop5(Math.floor(state.score));
    els.goNewRecordBox.hidden = !arcade.qualifies;
    updateArcadeDom();
  }

  document.getElementById('btnStart').addEventListener('click', startGame);
  document.getElementById('btnSettings').addEventListener('click', function () {
    initAudio();
    playSfxUi();
    settingsReturnScreen = 'menu';
    syncSettingsUI();
    els.screenStart.hidden = true;
    els.screenSettings.hidden = false;
  });
  document.getElementById('btnRecords').addEventListener('click', function () {
    initAudio();
    playSfxUi();
    renderRecordsTable();
    els.screenStart.hidden = true;
    els.screenRecords.hidden = false;
  });
  document.getElementById('btnRecordsClose').addEventListener('click', function () {
    playSfxUi();
    els.screenRecords.hidden = true;
    els.screenStart.hidden = false;
  });
  document.getElementById('btnRecordsClear').addEventListener('click', function () {
    playSfxUi();
    records = [];
    saveRecords(records);
    renderRecordsTable();
  });

  document.getElementById('btnPause').addEventListener('click', pauseGame);
  document.getElementById('btnResume').addEventListener('click', resumeGame);
  document.getElementById('btnPauseSettings').addEventListener('click', function () {
    playSfxUi();
    settingsReturnScreen = 'pause';
    syncSettingsUI();
    els.screenPause.hidden = true;
    els.screenSettings.hidden = false;
  });
  document.getElementById('btnRestart').addEventListener('click', startGame);
  document.getElementById('btnQuitMenu').addEventListener('click', returnToMenu);
  document.getElementById('btnPlayAgain').addEventListener('click', startGame);
  document.getElementById('btnGoMenu').addEventListener('click', returnToMenu);
  document.getElementById('btnSaveRecord').addEventListener('click', commitArcadeRecord);

  var slotArrows = document.querySelectorAll('.slot-arrow');
  for (var sa = 0; sa < slotArrows.length; sa++) {
    slotArrows[sa].addEventListener('click', function () {
      var s = parseInt(this.getAttribute('data-slot'), 10);
      var d = parseInt(this.getAttribute('data-dir'), 10);
      arcade.slot = s;
      stepArcadeLetter(s, d);
    });
  }
  var slotChars = document.querySelectorAll('.slot-char');
  for (var sc = 0; sc < slotChars.length; sc++) {
    slotChars[sc].addEventListener('click', function () {
      arcade.slot = parseInt(this.getAttribute('data-slot'), 10);
      updateArcadeDom();
    });
  }

  /* ------------------------------------------------------------------------
     14. DUAL-INPUT CONTROLLER (FULL-3D + CROUCH + SPECIAL SHOT)
     ------------------------------------------------------------------------ */
  var keys = {};
  var prevInput = { jump: false, specialKey: false, specialPad: false, shoot: false, lasso: false, pause: false, up: false, down: false, left: false, right: false, confirm: false };
  var menuFocusIdx = 0;
  var menuCooldown = 0;

  window.addEventListener('gamepadconnected', function () {
    els.controlsHint.textContent = 'Gamepad: Stick Muovi · A Salto · B / Cerchio Accovacciati · X Spara · Y Lazo · 5 Ferri: Y Speciale';
  });
  window.addEventListener('gamepaddisconnected', function () {
    els.controlsHint.textContent = 'WASD / Frecce: Muovi 3D · Spazio: Salto · C / Shift / Ctrl: Accovacciati · J / Z: Spara · K / X: Lazo · 5 Ferri: Spazio / Y Speciale';
  });

  window.addEventListener('keydown', function (e) {
    initAudio();
    var code = e.code;
    keys[code] = true;

    if (state.mode === 'gameover' && arcade.qualifies && !arcade.saved && !els.goNewRecordBox.hidden) {
      if (e.key && /^[a-zA-Z]$/.test(e.key)) {
        arcade.letters[arcade.slot] = e.key.toUpperCase();
        arcade.slot = Math.min(2, arcade.slot + 1);
        updateArcadeDom();
        playSfxUi();
        return;
      }
      if (code === 'ArrowUp' || code === 'KeyW') { e.preventDefault(); stepArcadeLetter(arcade.slot, 1); return; }
      if (code === 'ArrowDown' || code === 'KeyS') { e.preventDefault(); stepArcadeLetter(arcade.slot, -1); return; }
      if (code === 'ArrowLeft' || code === 'KeyA') { e.preventDefault(); arcade.slot = (arcade.slot + 2) % 3; updateArcadeDom(); return; }
      if (code === 'ArrowRight' || code === 'KeyD') { e.preventDefault(); arcade.slot = (arcade.slot + 1) % 3; updateArcadeDom(); return; }
      if (code === 'Enter') { e.preventDefault(); commitArcadeRecord(); return; }
    }

    if (code === 'Escape') {
      e.preventDefault();
      if (state.mode === 'playing') pauseGame();
      else if (state.mode === 'paused') {
        if (!els.screenSettings.hidden) document.getElementById('btnSettingsClose').click();
        else resumeGame();
      } else if (state.mode === 'menu') {
        if (!els.screenSettings.hidden) document.getElementById('btnSettingsClose').click();
        if (!els.screenRecords.hidden) document.getElementById('btnRecordsClose').click();
      }
    }

    if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown') {
      if (state.mode === 'playing') e.preventDefault();
    }
  });

  window.addEventListener('keyup', function (e) {
    keys[e.code] = false;
  });

  function pollInput() {
    var moveX = 0;
    var moveFwd = 0;

    if (keys['ArrowLeft'] || keys['KeyA']) moveX -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) moveX += 1;
    if (keys['ArrowUp'] || keys['KeyW']) moveFwd += 1;
    if (keys['ArrowDown'] || keys['KeyS']) moveFwd -= 1;

    var spaceHeld = !!keys['Space'];
    var jumpHeld = spaceHeld;
    var crouchHeld = !!(keys['KeyC'] || keys['ShiftLeft'] || keys['ShiftRight'] || keys['ControlLeft'] || keys['ControlRight']);
    var shootHeld = !!(keys['KeyJ'] || keys['KeyZ']);
    var lassoHeld = !!(keys['KeyK'] || keys['KeyX']);
    var yTriHeld = false;
    var pauseHeld = false;

    var navUp = !!keys['ArrowUp'];
    var navDown = !!keys['ArrowDown'];
    var navLeft = !!keys['ArrowLeft'];
    var navRight = !!keys['ArrowRight'];
    var navConfirm = !!keys['Enter'];

    if (navigator.getGamepads) {
      var gps = navigator.getGamepads();
      for (var i = 0; i < gps.length; i++) {
        var gp = gps[i];
        if (!gp) continue;
        var sens = settings.stickSens / 100;
        var ax0 = gp.axes[0] || 0;
        var ax1 = gp.axes[1] || 0;
        if (Math.abs(ax0) > 0.22) {
          moveX += clamp(ax0 * sens, -1, 1);
          if (ax0 < -0.55) navLeft = true;
          if (ax0 > 0.55) navRight = true;
        }
        if (Math.abs(ax1) > 0.22) {
          moveFwd += clamp(-ax1 * sens, -1, 1);
          if (ax1 < -0.55) navUp = true;
          if (ax1 > 0.55) navDown = true;
        }

        var b = gp.buttons;
        if (b[14] && b[14].pressed) { moveX = -1; navLeft = true; }
        if (b[15] && b[15].pressed) { moveX = 1; navRight = true; }
        if (b[12] && b[12].pressed) { moveFwd = 1; navUp = true; }
        if (b[13] && b[13].pressed) { moveFwd = -1; navDown = true; }

        if (b[0] && b[0].pressed) { jumpHeld = true; navConfirm = true; } // A / Cross -> Jump
        if (b[1] && b[1].pressed) { crouchHeld = true; } // B / Circle -> Crouch
        if (b[2] && b[2].pressed) { shootHeld = true; } // X / Square -> Shoot
        if (b[3] && b[3].pressed) { lassoHeld = true; yTriHeld = true; } // Y / Triangle -> Lasso OR Special Shot
        if (b[9] && b[9].pressed) { pauseHeld = true; } // Start
        break;
      }
    }

    var len = Math.sqrt(moveX * moveX + moveFwd * moveFwd);
    if (len > 1) {
      moveX /= len;
      moveFwd /= len;
    }

    var out = {
      moveX: moveX,
      moveFwd: moveFwd,
      jumpHeld: jumpHeld,
      jumpPressed: jumpHeld && !prevInput.jump,
      crouchHeld: crouchHeld,
      shootHeld: shootHeld,
      lassoPressed: lassoHeld && !prevInput.lasso,
      specialPressed: (spaceHeld && !prevInput.specialKey) || (yTriHeld && !prevInput.specialPad),
      pausePressed: pauseHeld && !prevInput.pause,
      upPressed: navUp && !prevInput.up,
      downPressed: navDown && !prevInput.down,
      leftPressed: navLeft && !prevInput.left,
      rightPressed: navRight && !prevInput.right,
      confirmPressed: navConfirm && !prevInput.confirm
    };

    prevInput.jump = jumpHeld;
    prevInput.specialKey = spaceHeld;
    prevInput.specialPad = yTriHeld;
    prevInput.shoot = shootHeld;
    prevInput.lasso = lassoHeld;
    prevInput.pause = pauseHeld;
    prevInput.up = navUp;
    prevInput.down = navDown;
    prevInput.left = navLeft;
    prevInput.right = navRight;
    prevInput.confirm = navConfirm;

    return out;
  }

  function handleMenuNavigation(inp, dt) {
    if (menuCooldown > 0) {
      menuCooldown -= dt;
      return;
    }
    if (inp.pausePressed) {
      if (state.mode === 'playing') pauseGame();
      else if (state.mode === 'paused') resumeGame();
      return;
    }
    if (state.mode === 'playing') return;

    if (state.mode === 'gameover' && arcade.qualifies && !arcade.saved && !els.goNewRecordBox.hidden) {
      if (inp.leftPressed) { arcade.slot = (arcade.slot + 2) % 3; updateArcadeDom(); }
      if (inp.rightPressed) { arcade.slot = (arcade.slot + 1) % 3; updateArcadeDom(); }
      if (inp.upPressed) stepArcadeLetter(arcade.slot, 1);
      if (inp.downPressed) stepArcadeLetter(arcade.slot, -1);
      if (inp.confirmPressed) commitArcadeRecord();
      return;
    }

    var activeList = null;
    if (state.mode === 'menu' && !els.screenStart.hidden) {
      activeList = document.querySelectorAll('#startMenuActions .btn');
    } else if (state.mode === 'paused' && !els.screenPause.hidden) {
      activeList = document.querySelectorAll('#pauseMenuActions .btn');
    }
    if (!activeList || !activeList.length) return;

    if (inp.upPressed) {
      menuFocusIdx = (menuFocusIdx - 1 + activeList.length) % activeList.length;
      playSfxUi();
    } else if (inp.downPressed) {
      menuFocusIdx = (menuFocusIdx + 1) % activeList.length;
      playSfxUi();
    }

    for (var i = 0; i < activeList.length; i++) {
      activeList[i].classList.toggle('nav-focused', i === menuFocusIdx);
    }

    if (inp.confirmPressed && activeList[menuFocusIdx]) {
      activeList[menuFocusIdx].click();
    }
  }

  /* ------------------------------------------------------------------------
     15. WORLD STREAMING, CROUCH SHOOTING, SPECIAL SHOT & BOSS ARENA
     ------------------------------------------------------------------------ */
  function spawnWaveSegment(zPos) {
    var tier = Math.floor(state.score / 2000);
    var spacing = clamp(16.5 - tier * 0.7, 11.5, 16.5);

    if (Math.random() < 0.82) {
      var sx = (Math.random() - 0.5) * 7.8;
      var sRoll = Math.random();
      var sType = sRoll < 0.28 ? 'barn' : (sRoll < 0.54 ? 'bridge' : (sRoll < 0.78 ? 'wagon' : 'rock'));
      if (state.biomeIdx === 1 && sRoll < 0.45) sType = 'rock';
      if (sType === 'barn') sx = clamp(sx, -2.5, 2.5);
      else if (sType === 'bridge') sx = clamp(sx, -4.0, 4.0);
      var st = spawnStructure(sType, sx, zPos - 2.0);

      if (st) {
        var rItem = Math.random();
        if (rItem < 0.25) {
          spawnCollectible('horseshoe', sx, st.y + 0.15, zPos - 2.0);
        } else if (rItem < 0.68 + tier * 0.03) {
          spawnCollectible(Math.random() < 0.5 ? 'apple' : 'wheat', sx, st.y + 0.15, zPos - 2.0);
        } else if (rItem > 0.84) {
          var pList = ['horse', 'alpaca', 'chicken', 'bull'];
          spawnCollectible(pList[Math.floor(Math.random() * pList.length)], sx, st.y + 0.15, zPos - 2.0);
        }
      }
    }

    var gx = (Math.random() - 0.5) * 11.5;
    var gRoll = Math.random();
    if (gRoll < 0.28) {
      spawnCollectible('horseshoe', gx, 0.08, zPos + 2.5);
    } else if (gRoll < 0.62 + tier * 0.04) {
      spawnCollectible(Math.random() < 0.55 ? 'apple' : 'wheat', gx, 0.05, zPos + 2.5);
    } else if (gRoll > 0.87) {
      var pTypes = ['horse', 'alpaca', 'chicken', 'bull'];
      spawnCollectible(pTypes[Math.floor(Math.random() * pTypes.length)], gx, 0.05, zPos + 2.5);
    }

    if (zPos < -18 && Math.random() < Math.min(0.95, 0.72 + tier * 0.06)) {
      var eRoll = Math.random();
      var eType = eRoll < 0.36 ? 'wolf' : (eRoll < 0.74 ? 'snake' : 'boar');
      var ex = (Math.random() - 0.5) * 11.0;
      spawnEnemy(eType, ex, 0, zPos - 4.5);
      if (tier >= 1 && Math.random() < 0.44) {
        spawnEnemy(Math.random() < 0.5 ? 'snake' : 'wolf', -ex * 0.7, 0, zPos - 7.5);
      }
    }

    state.spawnCursorZ = zPos - spacing;
  }

  function triggerBossFight() {
    state.bossActive = true;
    state.arenaCenterZ = player.z - 15.0;

    arenaRingGroup.position.set(0, 0, state.arenaCenterZ);
    arenaRingGroup.visible = true;

    for (var t = 0; t < CHUNK_COUNT; t++) {
      if (Math.abs(terrainPool[t].z - state.arenaCenterZ) < ARENA_RADIUS + 8) {
        terrainPool[t].fenceGroup.visible = false;
      }
    }

    // Push side props out of the circular boss arena floor
    for (var pr = 0; pr < PROP_POOL_SIZE; pr++) {
      var sp = propPool[pr];
      if (!sp.active) continue;
      var sdx = sp.x;
      var sdz = sp.z - state.arenaCenterZ;
      if (sdx * sdx + sdz * sdz < (ARENA_RADIUS + 3.0) * (ARENA_RADIUS + 3.0)) {
        sp.active = false;
        sp.group.visible = false;
      }
    }

    for (var pi = 0; pi < PLATFORM_POOL_SIZE; pi++) {
      platformPool[pi].active = false;
      platformPool[pi].group.visible = false;
    }
    var perchCoords = [[-9.5, -5], [9.5, -5], [-9.5, 5], [9.5, 5]];
    for (var k = 0; k < 4; k++) {
      spawnStructure('rock', perchCoords[k][0], state.arenaCenterZ + perchCoords[k][1]);
    }
    // Spawn a bonus horseshoe inside the arena
    spawnCollectible('horseshoe', 0, 0.1, state.arenaCenterZ + 7);

    for (var ei = 0; ei < ENEMY_POOL_SIZE; ei++) {
      if (enemyPool[ei].active) {
        enemyPool[ei].active = false;
        enemyPool[ei].group.visible = false;
      }
    }

    boss.active = true;
    boss.type = (state.bossNumber % 2 === 0) ? 'wolf' : 'boar';
    boss.name = boss.type === 'wolf' ? 'Lupo Alpha Gigante' : 'Cinghiale Colossale';
    boss.maxHp = 22 + state.bossNumber * 10;
    boss.hp = boss.maxHp;
    boss.x = 0;
    boss.y = 0;
    boss.z = state.arenaCenterZ - 6.0;
    boss.vx = 0; boss.vy = 0; boss.vz = 0;
    boss.yaw = Math.PI;
    boss.phase = 'idle';
    boss.timer = 1.2;

    bossModels.wolf.visible = (boss.type === 'wolf');
    bossModels.boar.visible = (boss.type === 'boar');
    bossGroup.position.set(boss.x, 0, boss.z);
    bossGroup.rotation.y = boss.yaw;
    bossGroup.visible = true;

    if (boss.type === 'wolf') playSfxWolf();
    else playSfxCow();
    showBanner('ARENA BOSS 3D: ' + boss.name.toUpperCase() + '!', 3.2);
  }

  function defeatBoss() {
    boss.active = false;
    state.bossActive = false;
    bossGroup.visible = false;
    arenaRingGroup.visible = false;
    lockReticle.visible = false;

    for (var t = 0; t < CHUNK_COUNT; t++) {
      terrainPool[t].fenceGroup.visible = true;
    }

    state.bonusScore += 1000;
    player.stamina = player.maxStamina;
    if (player.hp < player.maxHp) {
      player.hp++;
      renderHpRow();
    }

    spawnBurst(boss.x, 1.8, boss.z, 0xffaa33, 30, 12);
    playSfxBossVictory();
    state.shakeTimer = 0.45;
    state.shakeIntensity = 0.45;

    state.bossNumber++;
    state.nextBossScore = Math.floor(state.score) + 4000;

    state.biomeCycleCount++;
    state.biomeIdx = state.biomeCycleCount % BIOMES.length;
    var nextBiome = BIOMES[state.biomeIdx];

    state.spawnCursorZ = player.z - 20;
    for (var i = 0; i < PROP_POOL_SIZE; i++) {
      if (propPool[i].z < player.z + 10) {
        configureSideProp(propPool[i], propPool[i].z, state.biomeIdx);
      }
    }

    showBanner('BOSS SCONFITTO! BIOMA: ' + nextBiome.name.toUpperCase(), 3.2);
  }

  function applyPowerup(type) {
    player.powerup = type;
    player.powerupTimer = POWERUP_INFO[type].duration;
    if (type === 'horse') playSfxHorse();
    else if (type === 'alpaca') playSfxAlpaca();
    else if (type === 'chicken') playSfxChicken();
    else if (type === 'bull') playSfxCow();
    showBanner('POWER-UP: ' + POWERUP_INFO[type].label.toUpperCase() + '!', 2.0);
    spawnBurst(player.x, player.y + 1.1, player.z, POWERUP_INFO[type].color, 14, 7);
  }

  function damagePlayer(amount, pushX, pushZ) {
    if (player.invulnTimer > 0) return;
    if (player.powerup === 'alpaca') {
      player.invulnTimer = 0.65;
      playSfxAlpaca();
      spawnBurst(player.x, player.y + 1.0, player.z, 0x88e5ff, 14, 7);
      return;
    }

    player.hp = Math.max(0, player.hp - amount);
    player.invulnTimer = 1.15;
    player.vy = 6.5;
    player.vx = (pushX || 0) * 6.0;
    player.vz = (pushZ || 1) * 6.0;
    state.shakeTimer = 0.25;
    state.shakeIntensity = 0.3;
    playSfxHit();
    spawnBurst(player.x, player.y + 1.0, player.z, 0xcf3d2e, 14, 8);
    renderHpRow();

    if (player.hp <= 0) {
      triggerGameOver(boss.active ? 'Sconfitto da ' + boss.name : 'Abbattuto dai predatori');
    }
  }

  function findAutoAimTarget(crouching) {
    var fwdX = -Math.sin(player.yaw);
    var fwdZ = -Math.cos(player.yaw);

    var bestTarget = null;
    var bestScore = Infinity;

    if (boss.active) {
      var bdx = boss.x - player.x;
      var bdz = boss.z - player.z;
      var bDist = Math.sqrt(bdx * bdx + bdz * bdz);
      if (bDist < 32) {
        bestTarget = { x: boss.x, y: boss.y + (crouching ? 0.9 : 1.55), z: boss.z, isBoss: true };
        bestScore = bDist * 0.6;
      }
    }

    for (var i = 0; i < ENEMY_POOL_SIZE; i++) {
      var e = enemyPool[i];
      if (!e.active) continue;
      // Standing cowboy aims at Wolf/Boar height; Crouching cowboy locks easily onto low Snakes!
      if (!crouching && e.type === 'snake' && Math.abs(player.y - e.y) < 0.6) continue;
      var dx = e.x - player.x;
      var dz = e.z - player.z;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > 24 || dist < 0.01) continue;
      var dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot > 0.25 || dist < 7.0) {
        var score = dist * (1.35 - Math.max(0, dot) * 0.6);
        if (score < bestScore) {
          bestScore = score;
          var targetH = e.type === 'snake' ? 0.35 : 0.78;
          bestTarget = { x: e.x, y: e.y + targetH, z: e.z, isBoss: false };
        }
      }
    }
    return bestTarget;
  }

  function triggerSpecialShot(aimTarget) {
    player.horseshoes = 0;
    renderHorseshoeRow();

    var dirX = -Math.sin(player.yaw);
    var dirY = 0;
    var dirZ = -Math.cos(player.yaw);

    if (aimTarget) {
      var tdx = aimTarget.x - player.x;
      var tdy = aimTarget.y - (player.y + 1.15);
      var tdz = aimTarget.z - player.z;
      var tLen = Math.sqrt(tdx * tdx + tdy * tdy + tdz * tdz) || 1;
      dirX = tdx / tLen;
      dirY = tdy / tLen;
      dirZ = tdz / tLen;
      player.yaw = Math.atan2(-dirX, -dirZ);
    }

    var sx = player.x + dirX * 0.9;
    var sy = player.y + (player.crouching ? 0.55 : 1.25);
    var sz = player.z + dirZ * 0.9;
    spawnBullet(sx, sy, sz, dirX * 38, dirY * 38, dirZ * 38, true, true);
    spawnBurst(sx, sy, sz, 0xffd54f, 20, 10);
    playSfxSpecialBlast();
    state.shakeTimer = 0.30;
    state.shakeIntensity = 0.32;
    showBanner("COLPO SPECIALE FERRO D'ORO!", 2.0);
  }

  function triggerLasso() {
    if (player.lassoTimer > 0) return;

    var bestBeam = null;
    var bestBeamDist = 13.0;
    for (var i = 0; i < PLATFORM_POOL_SIZE; i++) {
      var p = platformPool[i];
      if (!p.active || !p.hasGrapple) continue;
      var dx = p.grappleX - player.x;
      var dy = p.grappleY - player.y;
      var dz = p.grappleZ - player.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < bestBeamDist && dy > 0.8) {
        bestBeamDist = dist;
        bestBeam = p;
      }
    }

    var bestItem = null;
    var bestItemDist = 12.0;
    for (var j = 0; j < COLLECTIBLE_POOL_SIZE; j++) {
      var c = collectiblePool[j];
      if (!c.active || c.reeling) continue;
      var cdx = c.x - player.x;
      var cdy = c.y - player.y;
      var cdz = c.z - player.z;
      var cdist = Math.sqrt(cdx * cdx + cdy * cdy + cdz * cdz);
      if (cdist < bestItemDist) {
        bestItemDist = cdist;
        bestItem = c;
      }
    }

    playSfxLasso();
    player.lassoTimer = 0.28;

    if (bestBeam && (!player.grounded || !bestItem || bestBeamDist < bestItemDist)) {
      player.lassoTargetX = bestBeam.grappleX;
      player.lassoTargetY = bestBeam.grappleY;
      player.lassoTargetZ = bestBeam.grappleZ;
      player.lassoPullItem = null;

      var dirX = bestBeam.grappleX - player.x;
      var dirZ = bestBeam.grappleZ - player.z;
      var horiz = Math.sqrt(dirX * dirX + dirZ * dirZ) || 1;
      player.vy = 13.8;
      player.vx = (dirX / horiz) * 10.0;
      player.vz = (dirZ / horiz) * 10.0;
      player.grounded = false;
      player.doubleJumpUsed = false;
      spawnBurst(bestBeam.grappleX, bestBeam.grappleY, bestBeam.grappleZ, 0xffc145, 8, 5);
    } else if (bestItem) {
      player.lassoTargetX = bestItem.x;
      player.lassoTargetY = bestItem.y + 0.35;
      player.lassoTargetZ = bestItem.z;
      player.lassoPullItem = bestItem;
      bestItem.reeling = true;
    } else {
      var fx = -Math.sin(player.yaw);
      var fz = -Math.cos(player.yaw);
      player.lassoTargetX = player.x + fx * 6.0;
      player.lassoTargetY = player.y + 1.3;
      player.lassoTargetZ = player.z + fz * 6.0;
      player.lassoPullItem = null;
      for (var k = 0; k < ENEMY_POOL_SIZE; k++) {
        var e = enemyPool[k];
        if (!e.active) continue;
        var edx = e.x - player.x;
        var edz = e.z - player.z;
        if (Math.sqrt(edx * edx + edz * edz) < 6.8 && Math.abs(e.y - player.y) < 2.2) {
          e.stunTimer = 0.9;
          e.vx = fx * 7.5;
          e.vz = fz * 7.5;
          spawnBurst(e.x, e.y + 0.8, e.z, 0xf0be54, 6, 4);
        }
      }
    }
  }

  function updateAtmosphere(dt) {
    var b = BIOMES[state.biomeIdx];
    var subScore = state.score % 4000;
    var nightFactor = clamp((subScore - 1500) / 1400, 0, 1);

    _c1.setHex(b.daySky);
    _c2.setHex(nightFactor < 0.5 ? b.duskSky : b.nightSky);
    var blend = nightFactor < 0.5 ? nightFactor * 2 : (nightFactor - 0.5) * 2;
    if (nightFactor < 0.5) {
      _c3.copy(_c1).lerp(_c2, blend);
    } else {
      _c1.setHex(b.duskSky);
      _c3.copy(_c1).lerp(_c2, blend);
    }

    scene.background.lerp(_c3, 1 - Math.exp(-3 * dt));
    if (scene.fog) scene.fog.color.copy(scene.background);

    _c1.setHex(b.dayLight);
    _c2.setHex(b.nightLight);
    keyLight.color.lerp(_c1.lerp(_c2, nightFactor), 1 - Math.exp(-3 * dt));
    keyLight.intensity = lerp(1.1, state.biomeIdx === 2 ? 0.65 : 0.75, nightFactor);

    _c1.setHex(b.hemiSky);
    _c2.setHex(b.hemiGround);
    hemiLight.color.lerp(_c1, 1 - Math.exp(-3 * dt));
    hemiLight.groundColor.lerp(_c2, 1 - Math.exp(-3 * dt));

    _c1.setHex(b.groundColor);
    MAT.ground.color.lerp(_c1, 1 - Math.exp(-2.5 * dt));
    _c1.setHex(b.roadColor);
    MAT.road.color.lerp(_c1, 1 - Math.exp(-2.5 * dt));
    _c1.setHex(b.grassColor);
    MAT.grass.color.lerp(_c1, 1 - Math.exp(-2.5 * dt));

    var isNightBiome = state.biomeIdx === 2 || nightFactor > 0.55;
    skySun.visible = state.biomeIdx !== 2;
    skyMoon.visible = isNightBiome;
    skySun.position.set(player.x * 0.4 + 16, 22 - nightFactor * 14, state.lookZ - 70);
    skyMoon.position.set(player.x * 0.4 - 14, state.biomeIdx === 2 ? 20 : 10 + nightFactor * 9, state.lookZ - 68);

    if (state.biomeIdx === 2) {
      state.fireflyTimer -= dt;
      if (state.fireflyTimer <= 0) {
        state.fireflyTimer = 0.16;
        spawnParticle(
          (Math.random() - 0.5) * 26,
          0.7 + Math.random() * 4.5,
          player.z - 4 - Math.random() * 28,
          (Math.random() - 0.5) * 0.9,
          0.2 + Math.random() * 0.4,
          (Math.random() - 0.5) * 0.9,
          0xc8ff6b,
          2.8,
          0.65,
          0,
          true
        );
      }
    }
  }

  function updateGameplay(dt, inp) {
    var tier = Math.floor(state.score / 2000);

    if (player.powerup) {
      player.powerupTimer -= dt;
      if (player.powerupTimer <= 0) {
        player.powerup = null;
        player.powerupTimer = 0;
      }
    }

    player.stamina = Math.min(player.maxStamina, player.stamina + 4.5 * dt);

    // Crouch state (only on foot)
    player.crouching = !!(inp.crouchHeld && player.grounded && player.powerup !== 'horse' && player.powerup !== 'bull');

    // Camera-Relative 3D XZ Movement
    camera.getWorldDirection(_camFwd);
    _camFwd.y = 0;
    if (_camFwd.lengthSq() < 0.001) _camFwd.set(0, 0, -1);
    else _camFwd.normalize();
    _camRight.set(-_camFwd.z, 0, _camFwd.x);

    var baseSpeed = player.crouching ? 4.8 : 9.0;
    if (player.powerup === 'horse') baseSpeed *= 1.52;
    else if (player.powerup === 'bull') baseSpeed *= 1.45;

    var wishX = _camRight.x * inp.moveX + _camFwd.x * inp.moveFwd;
    var wishZ = _camRight.z * inp.moveX + _camFwd.z * inp.moveFwd;
    var wishLen = Math.sqrt(wishX * wishX + wishZ * wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    if (player.powerup === 'bull' && wishLen < 0.1) {
      wishX = -Math.sin(player.yaw) * 0.72;
      wishZ = -Math.cos(player.yaw) * 0.72;
    }

    player.vx = damp(player.vx, wishX * baseSpeed, player.grounded ? 15 : 8, dt);
    player.vz = damp(player.vz, wishZ * baseSpeed, player.grounded ? 15 : 8, dt);

    if (wishLen > 0.12) {
      var targetYaw = Math.atan2(-wishX, -wishZ);
      player.yaw = dampAngle(player.yaw, targetYaw, 14, dt);
    }

    // Assisted 3D Auto-Aim Target
    var aimTarget = findAutoAimTarget(player.crouching);
    if (aimTarget) {
      lockReticle.visible = true;
      lockReticle.position.set(aimTarget.x, Math.max(0.08, aimTarget.y - 0.55), aimTarget.z);
      lockReticle.rotation.z += dt * 3.5;
    } else {
      lockReticle.visible = false;
    }

    // Special Horseshoe Attack (5/5 -> Spacebar OR Y / Triangle)
    var usedYForSpecial = false;
    if (player.horseshoes >= 5 && inp.specialPressed) {
      triggerSpecialShot(aimTarget);
      usedYForSpecial = true;
    }

    // Jump + Double Jump + Chicken Glide
    if (inp.jumpPressed) player.jumpBuffer = 0.12;
    else player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);

    if (player.grounded) {
      player.coyoteTimer = 0.11;
      player.doubleJumpUsed = false;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    var jumpSpeed = player.powerup === 'horse' ? 16.8 : 14.4;
    if (player.jumpBuffer > 0) {
      if (player.coyoteTimer > 0) {
        player.vy = jumpSpeed;
        player.grounded = false;
        player.crouching = false;
        player.coyoteTimer = 0;
        player.jumpBuffer = 0;
        playSfxJump(false);
        spawnBurst(player.x, player.y + 0.1, player.z, 0xc79d6b, 5, 3.5);
      } else if (player.powerup === 'chicken' && !player.doubleJumpUsed) {
        player.vy = jumpSpeed * 0.92;
        player.doubleJumpUsed = true;
        player.jumpBuffer = 0;
        playSfxChicken();
        spawnBurst(player.x, player.y + 0.3, player.z, 0xffffff, 7, 4);
      }
    }

    var grav = -31.0;
    if (player.powerup === 'chicken' && !player.grounded && player.vy < 0 && inp.jumpHeld) {
      grav = -7.5;
      player.vy = Math.max(player.vy, -3.2);
    }

    // ----------------------------------------------------------------------
    // SUB-STEPPED 3D SOLID PHYSICS SOLVER (NO PASS-THROUGH / NO TUNNELING)
    // ----------------------------------------------------------------------
    var PLAYER_R = 0.42;
    var PLAYER_H = player.crouching ? 1.15 : (player.powerup === 'horse' || player.powerup === 'bull' ? 2.25 : 2.02);
    var subSteps = dt > 0.022 ? 2 : 1;
    var subDt = dt / subSteps;

    function resolveHorizontalBox(minX, maxX, minY, maxY, minZ, maxZ) {
      if (player.y >= maxY - 0.14 || player.y + PLAYER_H <= minY + 0.06) return;
      var exMinX = minX - PLAYER_R;
      var exMaxX = maxX + PLAYER_R;
      var exMinZ = minZ - PLAYER_R;
      var exMaxZ = maxZ + PLAYER_R;
      if (player.x > exMinX && player.x < exMaxX && player.z > exMinZ && player.z < exMaxZ) {
        var penL = player.x - exMinX;
        var penR = exMaxX - player.x;
        var penF = player.z - exMinZ;
        var penB = exMaxZ - player.z;
        var minPen = Math.min(penL, penR, penF, penB);
        if (minPen === penL) { player.x = exMinX; if (player.vx > 0) player.vx = 0; }
        else if (minPen === penR) { player.x = exMaxX; if (player.vx < 0) player.vx = 0; }
        else if (minPen === penF) { player.z = exMinZ; if (player.vz > 0) player.vz = 0; }
        else { player.z = exMaxZ; if (player.vz < 0) player.vz = 0; }
      }
    }

    function resolveHorizontalCylinder(cx, cz, rad, minY, maxY) {
      if (player.y >= maxY - 0.14 || player.y + PLAYER_H <= minY + 0.06) return;
      var dx = player.x - cx;
      var dz = player.z - cz;
      var distSq = dx * dx + dz * dz;
      var minDist = rad + PLAYER_R;
      if (distSq < minDist * minDist) {
        var d = Math.sqrt(distSq) || 0.001;
        var nx = dx / d;
        var nz = dz / d;
        player.x = cx + nx * minDist;
        player.z = cz + nz * minDist;
        var vDot = player.vx * nx + player.vz * nz;
        if (vDot < 0) {
          player.vx -= vDot * nx;
          player.vz -= vDot * nz;
        }
      }
    }

    function resolveVerticalBox(minX, maxX, minY, maxY, minZ, maxZ, prevY) {
      if (player.x + PLAYER_R <= minX || player.x - PLAYER_R >= maxX) return;
      if (player.z + PLAYER_R <= minZ || player.z - PLAYER_R >= maxZ) return;
      // Top deck landing
      if (player.vy <= 0 && prevY >= maxY - 0.20 && player.y <= maxY + 0.05) {
        player.y = maxY;
        player.vy = 0;
        player.grounded = true;
      } else if (player.vy > 0 && prevY + PLAYER_H <= minY + 0.24 && player.y + PLAYER_H >= minY) {
        // Solid ceiling underside bump
        player.y = minY - PLAYER_H;
        player.vy = 0;
      }
    }

    function resolveVerticalCylinder(cx, cz, rad, minY, maxY, prevY) {
      var dx = player.x - cx;
      var dz = player.z - cz;
      var rSum = rad + PLAYER_R * 0.7;
      if (dx * dx + dz * dz > rSum * rSum) return;
      if (player.vy <= 0 && prevY >= maxY - 0.20 && player.y <= maxY + 0.05) {
        player.y = maxY;
        player.vy = 0;
        player.grounded = true;
      } else if (player.vy > 0 && prevY + PLAYER_H <= minY + 0.24 && player.y + PLAYER_H >= minY) {
        player.y = minY - PLAYER_H;
        player.vy = 0;
      }
    }

    for (var step = 0; step < subSteps; step++) {
      player.vy += grav * subDt;
      var prevY = player.y;

      // 1) Horizontal XZ integration + Solid Side Collisions
      player.x += player.vx * subDt;
      player.z += player.vz * subDt;

      // Trail & Circular Arena Boundaries
      if (state.bossActive) {
        var adx = player.x;
        var adz = player.z - state.arenaCenterZ;
        var aDist = Math.sqrt(adx * adx + adz * adz);
        var maxR = ARENA_RADIUS - 1.1;
        if (aDist > maxR && aDist > 0.001) {
          player.x = (adx / aDist) * maxR;
          player.z = state.arenaCenterZ + (adz / aDist) * maxR;
        }
      } else {
        player.x = clamp(player.x, -7.75, 7.75);
        if (player.z > 12.0) {
          player.z = 12.0;
          if (player.vz > 0) player.vz = 0;
        }
      }

      // Structures Horizontal Solids
      for (var ps = 0; ps < PLATFORM_POOL_SIZE; ps++) {
        var pl = platformPool[ps];
        if (!pl.active) continue;
        if (pl.type === 'wagon') {
          resolveHorizontalBox(pl.x - 1.38, pl.x + 1.38, 0, 1.45, pl.z - 2.1, pl.z + 2.1);
        } else if (pl.type === 'rock') {
          resolveHorizontalCylinder(pl.x, pl.z, 2.08, 0, 1.80);
        } else if (pl.type === 'barn') {
          // Solid red side walls (center tunnel stays open!)
          resolveHorizontalBox(pl.x - 2.65, pl.x - 2.05, 0, 2.31, pl.z - 2.95, pl.z + 2.95);
          resolveHorizontalBox(pl.x + 2.05, pl.x + 2.65, 0, 2.31, pl.z - 2.95, pl.z + 2.95);
          // Solid roof rim
          resolveHorizontalBox(pl.x - 2.82, pl.x + 2.82, 2.31, 2.55, pl.z - 3.12, pl.z + 3.12);
          // Solid hay-bale step beside barn
          resolveHorizontalBox(pl.x - 3.93, pl.x - 2.77, 0, 1.25, pl.z - 0.90, pl.z + 0.90);
        } else if (pl.type === 'bridge') {
          // Solid bridge deck rim (underside walk-through stays open!)
          resolveHorizontalBox(pl.x - 2.22, pl.x + 2.22, 1.67, 1.95, pl.z - 2.82, pl.z + 2.82);
          // 4 solid corner posts
          resolveHorizontalCylinder(pl.x - 2.0, pl.z - 2.65, 0.22, 0, 2.6);
          resolveHorizontalCylinder(pl.x + 2.0, pl.z - 2.65, 0.22, 0, 2.6);
          resolveHorizontalCylinder(pl.x - 2.0, pl.z + 2.65, 0.22, 0, 2.6);
          resolveHorizontalCylinder(pl.x + 2.0, pl.z + 2.65, 0.22, 0, 2.6);
          // Solid ramp side walls if approaching sideways below ramp surface
          var dzAbs = Math.abs(player.z - pl.z);
          if (dzAbs > 2.82 && dzAbs < 4.92) {
            var rSurf = 1.95 * (1 - (dzAbs - 2.8) / 2.1);
            if (player.y < rSurf - 0.35) {
              resolveHorizontalBox(pl.x - 2.12, pl.x + 2.12, 0, rSurf, pl.z - 4.92, pl.z + 4.92);
            }
          }
        }
      }

      // Side Scenery Props Horizontal Solids
      for (var prp = 0; prp < PROP_POOL_SIZE; prp++) {
        var sp = propPool[prp];
        if (!sp.active) continue;
        if (Math.abs(sp.z - player.z) > 6.5) continue;
        resolveHorizontalCylinder(sp.x, sp.z, sp.collRadius, 0, sp.collHeight);
      }

      // 2) Vertical Y integration + Solid Floors / Ceilings / Bridge Ramps
      player.y += player.vy * subDt;
      player.grounded = false;

      if (player.y <= 0) {
        player.y = 0;
        player.vy = 0;
        player.grounded = true;
      }

      for (var pv = 0; pv < PLATFORM_POOL_SIZE; pv++) {
        var pvPl = platformPool[pv];
        if (!pvPl.active) continue;
        if (pvPl.type === 'wagon') {
          resolveVerticalBox(pvPl.x - 1.38, pvPl.x + 1.38, 0, 1.45, pvPl.z - 2.1, pvPl.z + 2.1, prevY);
        } else if (pvPl.type === 'rock') {
          resolveVerticalCylinder(pvPl.x, pvPl.z, 2.08, 0, 1.80, prevY);
        } else if (pvPl.type === 'barn') {
          resolveVerticalBox(pvPl.x - 2.82, pvPl.x + 2.82, 2.31, 2.55, pvPl.z - 3.12, pvPl.z + 3.12, prevY);
          resolveVerticalBox(pvPl.x - 3.93, pvPl.x - 2.77, 0, 1.25, pvPl.z - 0.90, pvPl.z + 0.90, prevY);
        } else if (pvPl.type === 'bridge') {
          resolveVerticalBox(pvPl.x - 2.22, pvPl.x + 2.22, 1.67, 1.95, pvPl.z - 2.82, pvPl.z + 2.82, prevY);
          // Walkable sloped wooden ramps (+Z and -Z approaches)
          var rdx = Math.abs(player.x - pvPl.x);
          var rdz = Math.abs(player.z - pvPl.z);
          if (rdx <= 2.15 && rdz >= 2.78 && rdz <= 4.95) {
            var rampY = clamp(1.95 * (1 - (rdz - 2.8) / 2.1), 0, 1.95);
            if (player.vy <= 0 && prevY >= rampY - 0.45 && player.y <= rampY + 0.25) {
              player.y = rampY;
              player.vy = 0;
              player.grounded = true;
            }
          }
        }
      }
    }

    // Directional 3D Shooting (Standing height 1.38 vs Crouching low height 0.45 for Snakes!)
    player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    if (inp.shootHeld && player.fireCooldown <= 0) {
      var isRapid = player.stamina >= 7;
      if (isRapid) {
        player.stamina = Math.max(0, player.stamina - 7);
        player.fireCooldown = 0.13;
      } else {
        player.fireCooldown = 0.34;
      }

      var bSpeed = isRapid ? 36 : 29;
      var dirX = -Math.sin(player.yaw);
      var dirY = 0;
      var dirZ = -Math.cos(player.yaw);
      var muzzleY = player.y + (player.crouching ? 0.45 : (player.powerup === 'horse' || player.powerup === 'bull' ? 1.95 : 1.38));

      if (aimTarget) {
        var tdx = aimTarget.x - player.x;
        var tdy = aimTarget.y - muzzleY;
        var tdz = aimTarget.z - player.z;
        var tLen = Math.sqrt(tdx * tdx + tdy * tdy + tdz * tdz) || 1;
        dirX = tdx / tLen;
        dirY = tdy / tLen;
        dirZ = tdz / tLen;
        player.yaw = Math.atan2(-dirX, -dirZ);
      }

      var mx = player.x + dirX * 0.7;
      var mz = player.z + dirZ * 0.7;
      spawnBullet(mx, muzzleY, mz, dirX * bSpeed, dirY * bSpeed, dirZ * bSpeed, isRapid, false);
      playSfxGunshot(isRapid);
      spawnParticle(mx, muzzleY, mz, dirX * 5, 1.0, dirZ * 5, 0xffd257, 0.12, 1.3, 0, false);
    }

    // Lasso (only if Y wasn't just consumed by Special Shot)
    if (inp.lassoPressed && !usedYForSpecial) triggerLasso();
    if (player.lassoTimer > 0) {
      player.lassoTimer -= dt;
      if (player.lassoPullItem && player.lassoPullItem.active) {
        player.lassoTargetX = player.lassoPullItem.x;
        player.lassoTargetY = player.lassoPullItem.y + 0.35;
        player.lassoTargetZ = player.lassoPullItem.z;
      }
    }

    if (player.invulnTimer > 0) player.invulnTimer -= dt;

    // Score Progression along -Z
    if (!state.bossActive && player.z < state.minPlayerZ) {
      state.minPlayerZ = player.z;
    }
    state.score = Math.floor(-state.minPlayerZ * 14) + state.bonusScore;

    if (!state.bossActive && state.score >= state.nextBossScore) {
      triggerBossFight();
    }

    // Bidirectional 3D Terrain Chunk Wrapping (Supports forward & backward travel!)
    for (var tc = 0; tc < CHUNK_COUNT; tc++) {
      var ch = terrainPool[tc];
      if (ch.z > player.z + CHUNK_DEPTH * 3.5) {
        ch.z -= CHUNK_COUNT * CHUNK_DEPTH;
        ch.group.position.z = ch.z;
        ch.fenceGroup.visible = !state.bossActive || Math.abs(ch.z - state.arenaCenterZ) >= ARENA_RADIUS + 8;
      } else if (ch.z < player.z - CHUNK_DEPTH * 5.8) {
        ch.z += CHUNK_COUNT * CHUNK_DEPTH;
        ch.group.position.z = ch.z;
        ch.fenceGroup.visible = !state.bossActive || Math.abs(ch.z - state.arenaCenterZ) >= ARENA_RADIUS + 8;
      }
    }

    // Side Scenery Props Recycling (Keep generous buffer behind player for backtracking!)
    while (state.propCursorZ > player.z - 86) {
      var recycledProp = null;
      var maxPropZ = -Infinity;
      for (var pIdx = 0; pIdx < PROP_POOL_SIZE; pIdx++) {
        if (propPool[pIdx].z > maxPropZ) {
          maxPropZ = propPool[pIdx].z;
          recycledProp = propPool[pIdx];
        }
      }
      if (recycledProp && maxPropZ > player.z + 44) {
        configureSideProp(recycledProp, state.propCursorZ, state.biomeIdx);
        state.propCursorZ -= 3.2 + Math.random() * 1.2;
      } else {
        break;
      }
    }

    if (!state.bossActive) {
      while (state.spawnCursorZ > player.z - 64) {
        spawnWaveSegment(state.spawnCursorZ);
      }
      for (var pClean = 0; pClean < PLATFORM_POOL_SIZE; pClean++) {
        if (platformPool[pClean].active && platformPool[pClean].z > player.z + 52) {
          platformPool[pClean].active = false;
          platformPool[pClean].group.visible = false;
        }
      }
    }

    // Update 3D Bullets & Solid Wall/Rock Blocking
    for (var bi = 0; bi < BULLET_POOL_SIZE; bi++) {
      var bul = bulletPool[bi];
      if (!bul.active) continue;
      bul.x += bul.vx * dt;
      bul.y += bul.vy * dt;
      bul.z += bul.vz * dt;
      bul.life -= dt;
      bul.mesh.position.set(bul.x, bul.y, bul.z);
      if (bul.isSpecial) {
        bul.mesh.rotation.y += dt * 14;
      }

      if (bul.life <= 0 || bul.y <= 0.02) {
        bul.active = false;
        bul.mesh.visible = false;
        continue;
      }

      // Solid obstacle impact for normal bullets
      var hit = false;
      if (!bul.isSpecial) {
        for (var bp = 0; bp < PLATFORM_POOL_SIZE; bp++) {
          var bPl = platformPool[bp];
          if (!bPl.active) continue;
          if (bPl.type === 'rock') {
            var rdxB = bul.x - bPl.x;
            var rdzB = bul.z - bPl.z;
            if (bul.y < 1.80 && rdxB * rdxB + rdzB * rdzB < 2.05 * 2.05) { hit = true; break; }
          } else if (bPl.type === 'wagon') {
            if (bul.y < 1.45 && Math.abs(bul.x - bPl.x) < 1.38 && Math.abs(bul.z - bPl.z) < 2.1) { hit = true; break; }
          } else if (bPl.type === 'barn') {
            if (Math.abs(bul.z - bPl.z) < 2.95) {
              if (bul.y < 2.31 && (Math.abs(bul.x - (bPl.x - 2.35)) < 0.32 || Math.abs(bul.x - (bPl.x + 2.35)) < 0.32)) {
                hit = true; break;
              }
            }
          }
        }
        if (hit) {
          spawnBurst(bul.x, bul.y, bul.z, 0xd8c3a5, 4, 3);
          bul.active = false;
          bul.mesh.visible = false;
          continue;
        }
      }

      for (var ei = 0; ei < ENEMY_POOL_SIZE; ei++) {
        var en = enemyPool[ei];
        if (!en.active) continue;
        var enemyHitY = en.type === 'snake' ? en.y + 0.34 : en.y + 0.85;
        var enemyYRad = en.type === 'snake' ? 0.50 : 1.05;
        var edx = bul.x - en.x;
        var edz = bul.z - en.z;
        var edy = Math.abs(bul.y - enemyHitY);
        if (edx * edx + edz * edz < bul.hitRadiusSq && edy < (bul.isSpecial ? 1.8 : enemyYRad)) {
          en.hp -= bul.damage;
          en.vx = bul.vx * 0.14;
          en.vz = bul.vz * 0.14;
          spawnBurst(bul.x, bul.y, bul.z, bul.isSpecial ? 0xffd54f : 0xffaa44, 6, 5);
          if (!bul.isSpecial) hit = true; // Special blast pierces normal enemies!
          if (en.hp <= 0) {
            en.active = false;
            en.group.visible = false;
            state.bonusScore += en.scoreValue;
            spawnBurst(en.x, en.y + 0.7, en.z, 0xe87d35, 12, 7);
            if (Math.random() < 0.14) {
              spawnCollectible('horseshoe', en.x, en.y + 0.1, en.z);
            } else if (Math.random() < 0.30 + tier * 0.04) {
              spawnCollectible(Math.random() < 0.55 ? 'apple' : 'wheat', en.x, en.y + 0.1, en.z);
            }
          }
          if (hit) break;
        }
      }

      if (!hit && boss.active) {
        var bdx = bul.x - boss.x;
        var bdy = bul.y - (boss.y + 1.5);
        var bdz = bul.z - boss.z;
        if (bdx * bdx + bdy * bdy + bdz * bdz < (bul.isSpecial ? 6.5 : 4.6)) {
          boss.hp -= bul.damage;
          spawnBurst(bul.x, bul.y, bul.z, bul.isSpecial ? 0xffd54f : 0xff5e40, bul.isSpecial ? 18 : 6, 8);
          hit = true;
          if (boss.hp <= 0) defeatBoss();
        }
      }

      if (hit) {
        bul.active = false;
        bul.mesh.visible = false;
      }
    }

    // Update 3D Enemies (with solid obstacle pushout & physical separation from player)
    for (var ej = 0; ej < ENEMY_POOL_SIZE; ej++) {
      var e2 = enemyPool[ej];
      if (!e2.active) continue;
      if (e2.z > player.z + 50) {
        e2.active = false;
        e2.group.visible = false;
        continue;
      }

      e2.aiTimer += dt;
      if (e2.stunTimer > 0) {
        e2.stunTimer -= dt;
        e2.vx = damp(e2.vx, 0, 8, dt);
        e2.vz = damp(e2.vz, 0, 8, dt);
      } else {
        var dx = player.x - e2.x;
        var dz = player.z - e2.z;
        var dist = Math.sqrt(dx * dx + dz * dz) || 1;
        var speedMult = 1 + tier * 0.11;

        if (dist < 28) {
          var nx = dx / dist;
          var nz = dz / dist;
          e2.yaw = dampAngle(e2.yaw, Math.atan2(-nx, -nz), 10, dt);

          if (e2.type === 'wolf') {
            var wSpd = 5.4 * speedMult;
            e2.vx = damp(e2.vx, nx * wSpd, 6, dt);
            e2.vz = damp(e2.vz, nz * wSpd, 6, dt);
            if (dist < 6.0 && e2.y <= 0.02 && e2.aiTimer > 1.8) {
              e2.vy = 8.4;
              e2.aiTimer = 0;
              playSfxWolf();
            }
          } else if (e2.type === 'snake') {
            var sSpd = (3.4 + Math.sin(e2.aiTimer * 6) * 1.3) * speedMult;
            e2.vx = damp(e2.vx, nx * sSpd, 8, dt);
            e2.vz = damp(e2.vz, nz * sSpd, 8, dt);
            var segs = e2.models.snake.userData.segs;
            for (var sg = 0; sg < segs.length; sg++) {
              segs[sg].position.x = Math.sin(e2.aiTimer * 10 + sg * 0.9) * 0.14;
            }
          } else {
            var bSpd = (dist < 10 ? 7.6 : 4.2) * speedMult;
            e2.vx = damp(e2.vx, nx * bSpd, 5, dt);
            e2.vz = damp(e2.vz, nz * bSpd, 5, dt);
          }
        }
      }

      e2.vy -= 26 * dt;
      e2.x = clamp(e2.x + e2.vx * dt, -7.5, 7.5);
      e2.y += e2.vy * dt;
      e2.z += e2.vz * dt;
      if (e2.y < 0) { e2.y = 0; e2.vy = 0; }

      // Keep enemies from walking through solid rocks, wagons & barn walls
      for (var ep = 0; ep < PLATFORM_POOL_SIZE; ep++) {
        var ePl = platformPool[ep];
        if (!ePl.active) continue;
        if (ePl.type === 'rock' && e2.y < 1.65) {
          var erx = e2.x - ePl.x;
          var erz = e2.z - ePl.z;
          var erd = Math.sqrt(erx * erx + erz * erz) || 0.001;
          if (erd < 2.45) {
            e2.x = ePl.x + (erx / erd) * 2.45;
            e2.z = ePl.z + (erz / erd) * 2.45;
          }
        } else if (ePl.type === 'wagon' && e2.y < 1.35) {
          var wdx = e2.x - ePl.x;
          var wdz = e2.z - ePl.z;
          if (Math.abs(wdx) < 1.8 && Math.abs(wdz) < 2.5) {
            if (Math.abs(wdx) / 1.8 > Math.abs(wdz) / 2.5) e2.x = ePl.x + (wdx >= 0 ? 1.8 : -1.8);
            else e2.z = ePl.z + (wdz >= 0 ? 2.5 : -2.5);
          }
        } else if (ePl.type === 'barn' && e2.y < 2.1 && Math.abs(e2.z - ePl.z) < 3.1) {
          if (Math.abs(e2.x - (ePl.x - 2.35)) < 0.72) e2.x = ePl.x - 2.35 + (e2.x >= ePl.x - 2.35 ? 0.72 : -0.72);
          if (Math.abs(e2.x - (ePl.x + 2.35)) < 0.72) e2.x = ePl.x + 2.35 + (e2.x >= ePl.x + 2.35 ? 0.72 : -0.72);
        }
      }

      e2.group.position.set(e2.x, e2.y, e2.z);
      e2.group.rotation.y = e2.yaw;

      var eLegs = e2.models[e2.type].userData.legs;
      if (eLegs) {
        var swing = Math.sin(e2.aiTimer * 14) * 0.45;
        eLegs[0].rotation.x = swing;
        eLegs[1].rotation.x = -swing;
        eLegs[2].rotation.x = -swing;
        eLegs[3].rotation.x = swing;
      }

      var pdx = player.x - e2.x;
      var pdz = player.z - e2.z;
      var pDistSq = pdx * pdx + pdz * pdz;
      if (pDistSq < 1.25 && Math.abs(player.y - e2.y) < 1.25) {
        var pLen = Math.sqrt(pDistSq) || 1;
        // Physical separation so cowboy and animals never overlap like ghosts
        var sep = 1.15 - pLen;
        if (sep > 0) {
          e2.x -= (pdx / pLen) * sep * 0.6;
          e2.z -= (pdz / pLen) * sep * 0.6;
        }
        if (player.powerup === 'bull') {
          e2.active = false;
          e2.group.visible = false;
          state.bonusScore += e2.scoreValue + 50;
          spawnBurst(e2.x, e2.y + 0.8, e2.z, 0xffaa33, 12, 8);
          playSfxCow();
        } else {
          damagePlayer(1, pdx / pLen, pdz / pLen);
        }
      }
    }

    // Update 3D Boss AI in Circular Arena
    if (boss.active) {
      boss.timer -= dt;
      var bx = player.x - boss.x;
      var bz = player.z - boss.z;
      var bDist = Math.sqrt(bx * bx + bz * bz) || 1;
      var bnx = bx / bDist;
      var bnz = bz / bDist;

      if (boss.phase === 'idle') {
        boss.yaw = dampAngle(boss.yaw, Math.atan2(-bnx, -bnz), 8, dt);
        boss.vx = damp(boss.vx, bnx * 2.8, 5, dt);
        boss.vz = damp(boss.vz, bnz * 2.8, 5, dt);
        if (boss.timer <= 0) {
          boss.phase = Math.random() < 0.52 ? 'telegraph' : 'leap';
          boss.timer = 0.68;
          if (boss.phase === 'leap') {
            boss.vy = 15.0;
            boss.vx = bnx * 7.0;
            boss.vz = bnz * 7.0;
          }
        }
      } else if (boss.phase === 'telegraph') {
        boss.yaw = dampAngle(boss.yaw, Math.atan2(-bnx, -bnz), 12, dt);
        boss.vx = 0; boss.vz = 0;
        bossGroup.position.y = Math.sin(boss.timer * 38) * 0.08;
        if (boss.timer <= 0) {
          boss.phase = 'charge';
          boss.timer = 0.95;
          var cSpd = 15.0 + state.bossNumber * 1.4;
          boss.vx = -Math.sin(boss.yaw) * cSpd;
          boss.vz = -Math.cos(boss.yaw) * cSpd;
          if (boss.type === 'wolf') playSfxWolf();
          else playSfxCow();
        }
      } else if (boss.phase === 'charge') {
        var rFromC = Math.sqrt(boss.x * boss.x + (boss.z - state.arenaCenterZ) * (boss.z - state.arenaCenterZ));
        if (boss.timer <= 0 || rFromC >= ARENA_RADIUS - 2.0) {
          boss.phase = 'recover';
          boss.timer = 0.85;
          boss.vx = 0; boss.vz = 0;
        }
      } else if (boss.phase === 'leap') {
        boss.vy -= 28 * dt;
        if (boss.y <= 0 && boss.vy <= 0) {
          boss.y = 0; boss.vy = 0;
          boss.phase = 'recover';
          boss.timer = 1.05;
          boss.vx = 0; boss.vz = 0;
          playSfxShockwave();
          state.shakeTimer = 0.35;
          state.shakeIntensity = 0.38;
          spawnShockwave(boss.x, boss.z);
          spawnBurst(boss.x, 0.4, boss.z, 0xff6e40, 18, 9);
        }
      } else if (boss.phase === 'recover') {
        boss.vx = damp(boss.vx, 0, 8, dt);
        boss.vz = damp(boss.vz, 0, 8, dt);
        if (boss.timer <= 0) {
          boss.phase = 'idle';
          boss.timer = 0.85;
        }
      }

      boss.x += boss.vx * dt;
      boss.z += boss.vz * dt;
      if (boss.phase === 'leap') boss.y = Math.max(0, boss.y + boss.vy * dt);
      else boss.y = 0;

      var brdx = boss.x;
      var brdz = boss.z - state.arenaCenterZ;
      var brLen = Math.sqrt(brdx * brdx + brdz * brdz);
      if (brLen > ARENA_RADIUS - 1.8 && brLen > 0.001) {
        boss.x = (brdx / brLen) * (ARENA_RADIUS - 1.8);
        boss.z = state.arenaCenterZ + (brdz / brLen) * (ARENA_RADIUS - 1.8);
      }

      bossGroup.position.set(boss.x, boss.y, boss.z);
      bossGroup.rotation.y = boss.yaw;

      var hdx = player.x - boss.x;
      var hdz = player.z - boss.z;
      var hDistSq = hdx * hdx + hdz * hdz;
      if (hDistSq < 4.2 && Math.abs(player.y - boss.y) < 2.2) {
        var hLen = Math.sqrt(hDistSq) || 1;
        player.x = boss.x + (hdx / hLen) * 2.06;
        player.z = boss.z + (hdz / hLen) * 2.06;
        if (player.powerup === 'bull') {
          boss.hp -= 0.7;
          player.vx = (hdx / hLen) * 9;
          player.vz = (hdz / hLen) * 9;
          if (boss.hp <= 0) defeatBoss();
        } else {
          damagePlayer(1, hdx / hLen, hdz / hLen);
        }
      }
    }

    // Update Circular 3D Shockwave Rings
    for (var sw = 0; sw < SHOCKWAVE_POOL_SIZE; sw++) {
      var s = shockwavePool[sw];
      if (!s.active) continue;
      s.radius += s.speed * dt;
      s.mesh.scale.set(s.radius, 1, s.radius);
      if (s.radius >= s.maxRadius) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      var pR = Math.sqrt((player.x - s.x) * (player.x - s.x) + (player.z - s.z) * (player.z - s.z));
      if (!s.hitPlayer && Math.abs(pR - s.radius) < 0.85 && player.y < 0.85) {
        s.hitPlayer = true;
        var pLenS = pR || 1;
        damagePlayer(1, (player.x - s.x) / pLenS, (player.z - s.z) / pLenS);
      }
    }

    // Update Collectibles, Horseshoes & Power-ups
    for (var ci = 0; ci < COLLECTIBLE_POOL_SIZE; ci++) {
      var col = collectiblePool[ci];
      if (!col.active) continue;
      if (col.z > player.z + 48) {
        col.active = false;
        col.group.visible = false;
        continue;
      }

      col.bobPhase += dt * 3.5;
      if (col.reeling) {
        col.x = lerp(col.x, player.x, 1 - Math.exp(-15 * dt));
        col.y = lerp(col.y, player.y + 0.9, 1 - Math.exp(-15 * dt));
        col.z = lerp(col.z, player.z, 1 - Math.exp(-15 * dt));
      } else if (col.type === 'apple' || col.type === 'wheat' || col.type === 'horseshoe') {
        col.y = col.baseY + Math.sin(col.bobPhase) * 0.14;
        col.group.rotation.y += dt * 1.9;
      } else {
        col.roamPhase += dt * 1.6;
        col.x = clamp(col.originX + Math.sin(col.roamPhase) * 2.0, -6.5, 6.5);
        col.y = col.baseY + Math.abs(Math.sin(col.bobPhase)) * 0.12;
        col.group.rotation.y = Math.cos(col.roamPhase) >= 0 ? -Math.PI / 2 : Math.PI / 2;
      }
      col.group.position.set(col.x, col.y, col.z);

      var cdx = col.x - player.x;
      var cdz = col.z - player.z;
      if (cdx * cdx + cdz * cdz < 1.5 && Math.abs(col.y - player.y) < 1.65) {
        col.active = false;
        col.group.visible = false;
        if (col.type === 'apple') {
          player.stamina = Math.min(player.maxStamina, player.stamina + 34);
          if (player.hp < player.maxHp && Math.random() < 0.35) {
            player.hp++;
            renderHpRow();
          }
          state.bonusScore += 50;
          playSfxPickup();
          spawnBurst(col.x, col.y + 0.3, col.z, 0xff4c40, 8, 5);
        } else if (col.type === 'wheat') {
          player.stamina = Math.min(player.maxStamina, player.stamina + 46);
          state.bonusScore += 60;
          playSfxPickup();
          spawnBurst(col.x, col.y + 0.3, col.z, 0xf0be43, 8, 5);
        } else if (col.type === 'horseshoe') {
          player.horseshoes = Math.min(5, player.horseshoes + 1);
          state.bonusScore += 100;
          renderHorseshoeRow();
          playSfxPickup();
          spawnBurst(col.x, col.y + 0.4, col.z, 0xffd54f, 12, 6);
          if (player.horseshoes === 5) {
            showBanner('5 FERRI RACCOLTI! PREMI SPAZIO O Y/TRIANGOLO!', 2.5);
          }
        } else {
          applyPowerup(col.type);
        }
      }
    }

    // Third-Person Chase Camera (Bidirectional Trail + Circular Arena)
    var targetCamX, targetCamY, targetCamZ;
    var targetLookX, targetLookY, targetLookZ;

    if (state.bossActive) {
      var toPlayerX = player.x - boss.x;
      var toPlayerZ = player.z - boss.z;
      var distPB = Math.sqrt(toPlayerX * toPlayerX + toPlayerZ * toPlayerZ);
      var ox = distPB > 0.4 ? toPlayerX / distPB : 0;
      var oz = distPB > 0.4 ? toPlayerZ / distPB : 1;

      targetCamX = player.x + ox * 10.5;
      targetCamY = player.y + 6.4;
      targetCamZ = player.z + oz * 10.5;

      targetLookX = boss.x * 0.55 + player.x * 0.45;
      targetLookY = 1.6;
      targetLookZ = boss.z * 0.55 + player.z * 0.45;
    } else {
      targetCamX = player.x * 0.68;
      targetCamY = player.y + 5.1;
      targetCamZ = player.z + 11.2;

      targetLookX = player.x * 0.85;
      targetLookY = player.y + 1.5;
      targetLookZ = player.z - 8.5;
    }

    state.camX = damp(state.camX, targetCamX, 5.5, dt);
    state.camY = damp(state.camY, targetCamY, 5.5, dt);
    state.camZ = damp(state.camZ, targetCamZ, 5.5, dt);
    state.lookX = damp(state.lookX, targetLookX, 7.0, dt);
    state.lookY = damp(state.lookY, targetLookY, 7.0, dt);
    state.lookZ = damp(state.lookZ, targetLookZ, 7.0, dt);

    var shakeX = 0, shakeY = 0;
    if (state.shakeTimer > 0) {
      state.shakeTimer -= dt;
      shakeX = (Math.random() - 0.5) * state.shakeIntensity;
      shakeY = (Math.random() - 0.5) * state.shakeIntensity;
    }

    camera.position.set(state.camX + shakeX, state.camY + shakeY, state.camZ);
    camera.lookAt(state.lookX, state.lookY, state.lookZ);

    keyLight.position.set(player.x + 16, 26, player.z + 12);
    keyLight.target.position.set(player.x, 0, player.z - 6);

    if (state.bannerTimer > 0) {
      state.bannerTimer -= dt;
      if (state.bannerTimer <= 0) els.banner.classList.remove('visible');
    }

    updateHud();
  }

  function updateCowboyVisuals(dt, elapsed) {
    var ud = cowboy.userData;
    cowboy.position.set(player.x, player.y, player.z);
    cowboy.rotation.y = player.yaw;

    cowboy.visible = !(player.invulnTimer > 0 && Math.floor(player.invulnTimer * 18) % 2 === 0);

    ud.mountHorse.visible = (player.powerup === 'horse');
    ud.mountBull.visible = (player.powerup === 'bull');
    ud.companionAlpaca.visible = (player.powerup === 'alpaca');
    ud.shieldSphere.visible = (player.powerup === 'alpaca');
    ud.companionChicken.visible = (player.powerup === 'chicken');

    var hSpeed = Math.sqrt(player.vx * player.vx + player.vz * player.vz);
    if (player.powerup === 'horse' || player.powerup === 'bull') {
      ud.bodyGroup.position.y = 0.92;
      ud.gunArm.position.y = 1.38;
      ud.legL.rotation.x = -0.35;
      ud.legR.rotation.x = -0.35;
    } else if (player.crouching) {
      // Crouched Gunfighter Stance (body lowered, gun aimed low at snakes!)
      ud.bodyGroup.position.y = -0.44;
      ud.gunArm.position.y = 1.02;
      ud.legL.rotation.x = 0.72;
      ud.legR.rotation.x = -0.58;
    } else {
      ud.bodyGroup.position.y = 0;
      ud.gunArm.position.y = 1.38;
      if (player.grounded && hSpeed > 0.6) {
        player.walkPhase += dt * hSpeed * 1.45;
        var sw = Math.sin(player.walkPhase) * 0.65;
        ud.legL.rotation.x = sw;
        ud.legR.rotation.x = -sw;
      } else if (!player.grounded) {
        ud.legL.rotation.x = 0.35;
        ud.legR.rotation.x = -0.25;
      } else {
        ud.legL.rotation.x = 0;
        ud.legR.rotation.x = 0;
      }
    }

    if (player.powerup === 'alpaca') {
      ud.shieldSphere.rotation.y += dt * 1.8;
      ud.companionAlpaca.position.y = Math.abs(Math.sin(elapsed * 5)) * 0.12;
    }
    if (player.powerup === 'chicken') {
      var flap = Math.sin(elapsed * 18) * 0.55;
      ud.companionChicken.userData.wingL.rotation.z = flap;
      ud.companionChicken.userData.wingR.rotation.z = -flap;
    }

    if (player.lassoTimer > 0) {
      lassoLine.visible = true;
      lassoLoopMesh.visible = true;
      var posAttr = lassoLine.geometry.attributes.position;
      posAttr.setXYZ(0, player.x, player.y + 1.35, player.z);
      posAttr.setXYZ(1, player.lassoTargetX, player.lassoTargetY, player.lassoTargetZ);
      posAttr.needsUpdate = true;
      lassoLoopMesh.position.set(player.lassoTargetX, player.lassoTargetY, player.lassoTargetZ);
      lassoLoopMesh.rotation.y += dt * 14;
    } else {
      lassoLine.visible = false;
      lassoLoopMesh.visible = false;
    }
  }

  function updateAmbientAnimations(dt, elapsed) {
    for (var i = 0; i < PROP_POOL_SIZE; i++) {
      var wm = propPool[i].variants.windmill;
      if (wm && wm.visible && propPool[i].group.visible) {
        wm.userData.rotor.rotation.z -= dt * 1.85;
      }
    }

    for (var j = 0; j < MAX_PARTICLES; j++) {
      var p = particlePool[j];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      if (p.isFirefly) {
        p.x += (p.vx + Math.sin(elapsed * 2.5 + p.phase) * 0.4) * dt;
        p.y += (p.vy + Math.cos(elapsed * 3.1 + p.phase) * 0.3) * dt;
        p.mat.opacity = 0.45 + Math.sin(elapsed * 7 + p.phase) * 0.45;
      } else {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.mat.opacity = clamp(p.life / p.maxLife, 0, 1);
      }
      p.mesh.position.set(p.x, p.y, p.z);
    }
  }

  /* ------------------------------------------------------------------------
     16. MAIN LOOP (SOFTWARE-WEBGL PACING + HARDWARE RAF)
     ------------------------------------------------------------------------ */
  var clock = new THREE.Clock();
  var frameId = 0;

  function afterDraw(cb) {
    var gl = renderer.getContext();
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext && gl.fenceSync) {
      var sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      var poll = function () {
        var st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } else {
      gl.finish();
      frameId = window.setTimeout(cb, 80);
    }
  }

  function tick() {
    var dt = Math.min(clock.getDelta(), 0.05);
    var elapsed = clock.elapsedTime;
    var inp = pollInput();

    handleMenuNavigation(inp, dt);

    if (state.mode === 'playing') {
      updateGameplay(dt, inp);
      updateAtmosphere(dt);
      updateCowboyVisuals(dt, elapsed);
      updateAmbientAnimations(dt, elapsed);
    } else if (state.mode === 'menu') {
      var swayX = Math.sin(elapsed * 0.35) * 2.2;
      camera.position.set(3.2 + swayX, 4.6, 8.8);
      camera.lookAt(0.4, 2.1, -14.0);
      keyLight.position.set(16, 26, 12);
      keyLight.target.position.set(0, 0, -10);
      updateAtmosphere(dt);
      updateCowboyVisuals(dt, elapsed);
      updateAmbientAnimations(dt, elapsed);
    }

    renderer.render(scene, camera);

    if (isSoftwareGl) afterDraw(tick);
    else frameId = window.requestAnimationFrame(tick);
  }

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applyGraphicsSettings();
  });

  if (createRenderer()) {
    resetWorldForRun();
    syncSettingsUI();
    renderRecordsTable();
    tick();
  }
})();
