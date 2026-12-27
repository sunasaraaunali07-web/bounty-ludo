(function (root) {
  "use strict";

  var isNode = typeof module !== "undefined" && module.exports && typeof require === "function";
  var Config = isNode ? require("./config.js") : root.LudoConfig;
  var STORAGE_KEY = "bounty_ludo_muted_v1";
  var ctx = null;
  var muted = false;
  var decodedKillBuffers = {};
  var preloadStarted = false;

  try {
    if (typeof localStorage !== "undefined") {
      muted = localStorage.getItem(STORAGE_KEY) === "1";
    }
  } catch (err) {
    muted = false;
  }

  /**
   * Look up the kill sound & popup STRICTLY by the victim's own relative step (1-50).
   * Never uses kill count, leader status, killer step, or global track index.
   */
  function getKillReactionForStep(victimStep) {
    var list = (Config && Config.KILL_REACTIONS) || [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (victimStep >= r.minStep && victimStep <= r.maxStep) {
        return {
          minStep: r.minStep,
          maxStep: r.maxStep,
          sound: r.sound,
          text: r.text,
          victimStep: victimStep
        };
      }
    }
    return null;
  }

  /**
   * For a move's kills array, pick ONLY the victim with the highest victimFromStep.
   */
  function selectKillReaction(kills) {
    if (!kills || kills.length === 0) {
      return null;
    }
    var best = kills[0];
    for (var i = 1; i < kills.length; i++) {
      if (kills[i].victimFromStep > best.victimFromStep) {
        best = kills[i];
      }
    }
    return getKillReactionForStep(best.victimFromStep);
  }

  function ensureContext() {
    if (muted || typeof window === "undefined") {
      return null;
    }
    if (!ctx) {
      var AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      try {
        ctx = new AudioCtx();
      } catch (err) {
        return null;
      }
    }
    if (ctx && ctx.state === "suspended") {
      try {
        ctx.resume();
      } catch (err) {
        // Ignore resume failure before gesture
      }
    }
    return ctx;
  }

  /**
   * Preload and decode the configured kill audio files into Web Audio buffers
   * after the first user tap so phone playback is instant and reliable even on AI turns.
   */
  function preloadKillSounds() {
    if (preloadStarted || typeof window === "undefined" || typeof fetch !== "function") {
      return;
    }
    if (window.location && window.location.protocol === "file:") {
      // fetch() is restricted on file://; playKillAudio falls back to HTMLAudioElement.
      return;
    }
    preloadStarted = true;
    var list = (Config && Config.KILL_REACTIONS) || [];
    var ac = ctx || (function () {
      var AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        ctx = new AudioCtx();
        return ctx;
      } catch (err) {
        return null;
      }
    })();
    if (!ac) return;

    list.forEach(function (entry) {
      var url = entry.sound;
      if (!url || decodedKillBuffers[url]) return;
      fetch(url).then(function (res) {
        if (!res || !res.ok) return null;
        return res.arrayBuffer();
      }).then(function (buf) {
        if (!buf) return;
        ac.decodeAudioData(buf.slice(0), function (audioBuf) {
          decodedKillBuffers[url] = audioBuf;
        }, function () {
          // Decode failed — fallback sound will be used silently
        });
      }).catch(function () {
        // Missing or offline file — fallback sound will be used silently
      });
    });
  }

  function tone(freq, endFreq, duration, type, volume, delay) {
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime + (delay || 0);
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume || 0.12, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.025);
  }

  function playNoiseClick(duration, freq, volume, delay) {
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime + (delay || 0);
    var len = Math.max(1, Math.floor(ac.sampleRate * duration));
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
    }
    var src = ac.createBufferSource();
    src.buffer = buf;
    var filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq || 1400, now);
    filter.Q.value = 1.8;
    var gain = ac.createGain();
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start(now);
  }

  function playFallbackKill(isLeaderKill) {
    if (isLeaderKill) LudoSound.leaderKill();
    else LudoSound.kill();
  }

  var LudoSound = {
    getKillReactionForStep: getKillReactionForStep,
    selectKillReaction: selectKillReaction,

    unlock: function () {
      ensureContext();
      preloadKillSounds();
    },
    isMuted: function () {
      return muted;
    },
    toggleMute: function () {
      muted = !muted;
      try {
        localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
      } catch (err) {
        // Ignore storage errors under strict file:// settings
      }
      if (!muted) {
        this.click();
        preloadKillSounds();
      }
      return muted;
    },
    click: function () {
      tone(640, 500, 0.048, "triangle", 0.07, 0);
    },
    roll: function () {
      var offsets = [0, 0.055, 0.115, 0.185, 0.255, 0.33];
      offsets.forEach(function (d, idx) {
        playNoiseClick(0.038, 1200 + (idx % 3) * 380 + Math.random() * 240, 0.095 - idx * 0.008, d);
        tone(220 + idx * 18, 140, 0.03, "triangle", 0.035, d);
      });
    },
    hop: function (stepIdx) {
      var pitch = 390 + Math.min(8, stepIdx || 0) * 30;
      tone(pitch, pitch * 1.24, 0.068, "triangle", 0.085, 0);
      playNoiseClick(0.022, 1900, 0.03, 0.01);
    },
    exitYard: function () {
      tone(440, 554, 0.08, "triangle", 0.1, 0);
      tone(659, 784, 0.13, "triangle", 0.1, 0.065);
    },
    safe: function () {
      tone(587, 587, 0.1, "sine", 0.075, 0);
      tone(880, 932, 0.15, "sine", 0.06, 0.05);
    },
    /**
     * Play the victim-step kill sound (replaces old kill & leader-kill sounds).
     * Falls back cleanly to the generated sound if missing or blocked, with no errors.
     */
    playKillReaction: function (kills, isLeaderKill) {
      var reaction = selectKillReaction(kills);
      if (muted || typeof window === "undefined") {
        return reaction;
      }
      if (!reaction || !reaction.sound) {
        playFallbackKill(isLeaderKill);
        return reaction;
      }

      // 1. Prefer decoded Web Audio buffer (instant & reliable on mobile after first tap)
      var ac = ensureContext();
      var buffer = decodedKillBuffers[reaction.sound];
      if (ac && buffer) {
        try {
          var src = ac.createBufferSource();
          src.buffer = buffer;
          src.connect(ac.destination);
          src.start(0);
          return reaction;
        } catch (err) {
          // Fall through to HTMLAudioElement
        }
      }

      // 2. Fallback to HTMLAudioElement (covers file:// or buffer still loading)
      try {
        var audio = new Audio(reaction.sound);
        audio.preload = "auto";
        var playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(function () {
            playFallbackKill(isLeaderKill);
          });
        }
      } catch (err) {
        playFallbackKill(isLeaderKill);
      }
      return reaction;
    },
    kill: function () {
      tone(190, 52, 0.24, "sawtooth", 0.11, 0);
      playNoiseClick(0.12, 480, 0.14, 0);
      tone(494, 659, 0.11, "triangle", 0.09, 0.11);
      tone(784, 880, 0.14, "triangle", 0.09, 0.18);
    },
    leaderKill: function () {
      tone(180, 48, 0.28, "sawtooth", 0.12, 0);
      playNoiseClick(0.15, 560, 0.16, 0);
      tone(523, 523, 0.09, "triangle", 0.11, 0.11);
      tone(659, 659, 0.09, "triangle", 0.11, 0.18);
      tone(784, 784, 0.1, "triangle", 0.11, 0.25);
      tone(1047, 1175, 0.24, "triangle", 0.13, 0.32);
    },
    crownTransfer: function () {
      tone(784, 784, 0.08, "sine", 0.065, 0);
      tone(1047, 1175, 0.14, "sine", 0.07, 0.055);
      tone(1319, 1319, 0.18, "sine", 0.055, 0.11);
    },
    home: function () {
      tone(523, 523, 0.09, "triangle", 0.1, 0);
      tone(659, 659, 0.09, "triangle", 0.1, 0.07);
      tone(784, 880, 0.16, "triangle", 0.11, 0.14);
    },
    finish: function () {
      var notes = [523, 659, 784, 1047];
      notes.forEach(function (n, idx) {
        tone(n, n, idx === notes.length - 1 ? 0.32 : 0.11, "triangle", 0.12, idx * 0.08);
      });
    },
    win: function () {
      var fanfare = [523, 659, 784, 659, 784, 1047, 1319];
      var delays = [0, 0.09, 0.18, 0.28, 0.37, 0.47, 0.59];
      fanfare.forEach(function (n, idx) {
        tone(n, n, idx === fanfare.length - 1 ? 0.55 : 0.12, "triangle", 0.13, delays[idx]);
      });
    },
    noMove: function () {
      tone(270, 200, 0.12, "sine", 0.07, 0);
    },
    extraRoll: function () {
      tone(660, 880, 0.1, "sine", 0.075, 0);
    },
    scoreTick: function () {
      tone(988, 1319, 0.075, "sine", 0.06, 0);
    }
  };

  if (isNode) {
    module.exports = LudoSound;
  }
  if (root) {
    root.LudoSound = LudoSound;
  }
})(typeof window !== "undefined" ? window : globalThis);
