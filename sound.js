(function (root) {
  "use strict";

  var STORAGE_KEY = "bounty_ludo_muted_v1";
  var ctx = null;
  var muted = false;

  try {
    muted = localStorage.getItem(STORAGE_KEY) === "1";
  } catch (err) {
    muted = false;
  }

  function ensureContext() {
    if (muted) {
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

  var LudoSound = {
    unlock: function () {
      ensureContext();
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
      }
      return muted;
    },
    click: function () {
      tone(640, 500, 0.048, "triangle", 0.07, 0);
    },
    roll: function () {
      // Crisp 3D ivory die clacking against wood frame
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
    kill: function () {
      // Punchy impact thud + sharp pluck + triumph pop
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

  root.LudoSound = LudoSound;
})(typeof window !== "undefined" ? window : globalThis);
