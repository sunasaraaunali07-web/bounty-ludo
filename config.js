(function (root) {
  "use strict";

  /**
   * Single source of truth for Bounty Ludo points, dice odds, board constants,
   * player palettes, animation timings, and computer player weights.
   * Edit values here to tune scoring, odds, or pacing without touching rules code.
   */
  var LudoConfig = {
    APP: {
      name: "Bounty Ludo",
      tagline: "Points & Leader Bounty Edition",
      version: "1.0.0"
    },

    /** Point awards (edit these to change scoring). */
    POINTS: {
      killNormal: 10,
      killLeader: 15,
      /** Home income awarded per killed pawn, indexed by pawns at home (step 56): [0, 1, 2, 3, 4]. */
      homeIncomeTable: [0, 2, 3, 4, 5],
      /** Finish bonuses indexed by finish order: [1st, 2nd, 3rd, 4th] */
      finish: [50, 35, 20, 0]
    },

    /** Dice probability rules (identical for humans and AI). */
    DICE: {
      sides: 6,
      /** Normal fair odds: each face 1-6 is 1/6. */
      normalProbs: [1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6],
      /** Boost odds when >= 1 pawn in yard and <= 1 pawn on track (0..50). */
      boostSixProb: 0.25,
      boostOtherProb: 0.15,
      /** After this many consecutive 6s in one turn, next roll is 1-5 equally likely. */
      maxConsecutiveSixes: 2,
      /**
       * Anti-dry-spell pity ladder when player has >= 1 pawn in yard and <= 1 pawn on track (0..50).
       * Prevents anyone sitting locked out in their yard for too many turns.
       */
      stuckPity: [
        { minDryRolls: 7, sixProb: 1.0 },
        { minDryRolls: 5, sixProb: 0.5 }
      ],
      /**
       * Gentle anti-dry-spell pity ladder when player has >= 2 pawns on track (0..50)
       * and still has >= 1 pawn waiting in the yard.
       */
      yardPity: [
        { minDryRolls: 12, sixProb: 1.0 },
        { minDryRolls: 9,  sixProb: 0.5 },
        { minDryRolls: 6,  sixProb: 0.3 }
      ]
    },

    /** Standard 15x15 Ludo board geometry constants. */
    BOARD: {
      gridSize: 15,
      cellSize: 100,
      trackLength: 52,
      yardStep: -1,
      startStep: 0,
      maxTrackStep: 50,
      homeColumnStart: 51,
      homeColumnEnd: 55,
      homeStep: 56,
      pawnsPerPlayer: 4,
      finishersToEnd: 3,
      startCells: [0, 13, 26, 39],
      starCells: [8, 21, 34, 47]
    },

    /** Seat order runs clockwise around the board: Red -> Green -> Yellow -> Blue. */
    PLAYERS: [
      {
        index: 0,
        id: "red",
        label: "Red",
        defaultName: "Red",
        defaultType: "human",
        startCell: 0,
        yardOrigin: [0, 0],
        color: "#D63A49",
        dark: "#9A1C28",
        light: "#FBE7E9",
        mid: "#EC8C96",
        textOnLight: "#871722",
        homeColBg: "#F3BAC0"
      },
      {
        index: 1,
        id: "green",
        label: "Green",
        defaultName: "Green",
        defaultType: "computer",
        startCell: 13,
        yardOrigin: [0, 9],
        color: "#1B9A5F",
        dark: "#10673F",
        light: "#E1F5EB",
        mid: "#7CD0A8",
        textOnLight: "#0C5735",
        homeColBg: "#B7E7D0"
      },
      {
        index: 2,
        id: "yellow",
        label: "Yellow",
        defaultName: "Yellow",
        defaultType: "computer",
        startCell: 26,
        yardOrigin: [9, 9],
        color: "#DC9A0E",
        dark: "#946404",
        light: "#FDF3D8",
        mid: "#F4CE72",
        textOnLight: "#6F4900",
        homeColBg: "#F8E1A4"
      },
      {
        index: 3,
        id: "blue",
        label: "Blue",
        defaultName: "Blue",
        defaultType: "computer",
        startCell: 39,
        yardOrigin: [9, 0],
        color: "#2566D1",
        dark: "#16438F",
        light: "#E4EEFC",
        mid: "#87AFEC",
        textOnLight: "#12377A",
        homeColBg: "#BDD3F7"
      }
    ],

    /** Animation and pacing durations in milliseconds. */
    TIMINGS: {
      diceRollMs: 320,
      diceTickMs: 50,
      stepHopMs: 120,          // silky-smooth, crisp (~0.72s for a roll of 6)
      landPauseMs: 80,         // snappy landing beat before kill / next turn
      yardExitMs: 185,
      killReturnMs: 360,       // crisp visible return trip to yard
      killPopupDurationMs: 1400,
      autoPlayDelayMs: 180,
      aiThinkMs: 240,
      aiPostMoveMs: 100,
      popupDurationMs: 1100,
      popupStaggerMs: 110,
      noMovePauseMs: 320,
      extraRollNoticeMs: 160,
      finishPauseMs: 380,
      winScreenDelayMs: 600
    },

    /**
     * Kill sound & popup table keyed STRICTLY by the killed pawn's relative step
     * (1-50 from its own start cell), never by kill count or board track index.
     */
    KILL_REACTIONS: [
      { minStep: 1,  maxStep: 12, sound: "./sounds/kill1.mp3", text: "Aukaat mein reh, ghar ja! 😤" },
      { minStep: 13, maxStep: 25, sound: "./sounds/kill2.mp3", text: "Chal saale, ghar ja! 🏠" },
      { minStep: 26, maxStep: 38, sound: "./sounds/kill3.mp4", text: "Ghar baith kamine! 🤡" },
      { minStep: 39, maxStep: 50, sound: "./sounds/kill4.mp4", text: "Darwaze se wapas ghar, saale! 😈" }
    ],

    /** Heuristic weights for balanced computer players. */
    AI_WEIGHTS: {
      finishGameBonus: 2200,
      finishPointsFactor: 8,
      reachHomeBonus: 360,
      killPointsFactor: 14,
      leaderKillExtraBonus: 120,
      victimProgressFactor: 2.3,
      extraRollBonus: 85,
      exitYardBase: 140,
      exitYardLowActiveBonus: 75,
      enterHomeColumnBonus: 115,
      safeCellLandBonus: 62,
      escapeDangerFactor: 54,
      enterDangerFactor: 62,
      leaderDangerMultiplier: 1.45,
      progressPerStep: 2.5,
      advanceFactor: 0.72,
      jitter: 4
    }
  };

  /** Deep-freeze nested config objects so runtime code cannot mutate them accidentally. */
  function deepFreeze(obj) {
    if (!obj || typeof obj !== "object") {
      return obj;
    }
    Object.freeze(obj);
    Object.keys(obj).forEach(function (key) {
      if (obj[key] && typeof obj[key] === "object" && !Object.isFrozen(obj[key])) {
        deepFreeze(obj[key]);
      }
    });
    return obj;
  }

  deepFreeze(LudoConfig);

  if (typeof module !== "undefined" && module.exports) {
    module.exports = LudoConfig;
  }
  if (root) {
    root.LudoConfig = LudoConfig;
  }
})(typeof window !== "undefined" ? window : globalThis);
