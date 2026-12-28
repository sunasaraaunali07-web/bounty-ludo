(function (root) {
  "use strict";

  var Config = (typeof module !== "undefined" && module.exports && typeof require === "function")
    ? require("./config.js")
    : root.LudoConfig;

  var BOARD = Config.BOARD;
  var DICE = Config.DICE;
  var POINTS = Config.POINTS;
  var PLAYERS = Config.PLAYERS;

  var START_SET = {};
  BOARD.startCells.forEach(function (idx) { START_SET[idx] = true; });
  var STAR_SET = {};
  BOARD.starCells.forEach(function (idx) { STAR_SET[idx] = true; });

  /**
   * Check whether a global track cell index (0-51) is safe from kills.
   */
  function isSafeTrackCell(trackIndex) {
    return trackIndex !== null && (START_SET[trackIndex] === true || STAR_SET[trackIndex] === true);
  }

  /**
   * Convert a player's local pawn step (-1..56) to its global track index (0..51),
   * or null if the pawn is in the yard, home column, or home.
   */
  function toTrackIndex(playerIndex, step) {
    if (step < BOARD.startStep || step > BOARD.maxTrackStep) {
      return null;
    }
    return (PLAYERS[playerIndex].startCell + step) % BOARD.trackLength;
  }

  /**
   * Count pawns for a player currently in a given category.
   */
  function countPawnsAtHome(player) {
    var count = 0;
    for (var i = 0; i < player.pawns.length; i++) {
      if (player.pawns[i].step === BOARD.homeStep) {
        count += 1;
      }
    }
    return count;
  }

  function countPawnsInYard(player) {
    var count = 0;
    for (var i = 0; i < player.pawns.length; i++) {
      if (player.pawns[i].step === BOARD.yardStep) {
        count += 1;
      }
    }
    return count;
  }

  function countActivePawns(player) {
    var count = 0;
    for (var i = 0; i < player.pawns.length; i++) {
      var s = player.pawns[i].step;
      if (s >= BOARD.startStep && s <= BOARD.homeColumnEnd) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Count pawns currently on the shared outer track (0..50 ONLY).
   * Excludes yard (-1), home column (51..55), and home (56).
   */
  function countPawnsOnTrack(player) {
    var count = 0;
    for (var i = 0; i < player.pawns.length; i++) {
      var s = player.pawns[i].step;
      if (s >= BOARD.startStep && s <= BOARD.maxTrackStep) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Create a fresh 4-player game state.
   * seatConfigs: optional array of { name, type } for seats 0..3.
   */
  function createGame(seatConfigs) {
    var players = PLAYERS.map(function (meta, idx) {
      var cfg = (seatConfigs && seatConfigs[idx]) || {};
      var cleanName = typeof cfg.name === "string" && cfg.name.trim()
        ? cfg.name.trim().slice(0, 16)
        : meta.defaultName;
      var type = cfg.type === "human" || cfg.type === "computer"
        ? cfg.type
        : meta.defaultType;

      var pawns = [];
      for (var p = 0; p < BOARD.pawnsPerPlayer; p++) {
        pawns.push({
          id: idx + "-" + p,
          playerIndex: idx,
          pawnIndex: p,
          step: BOARD.yardStep
        });
      }

      return {
        index: idx,
        id: meta.id,
        name: cleanName,
        type: type,
        startCell: meta.startCell,
        points: 0,
        kills: 0,
        leaderKills: 0,
        killPoints: 0,
        homePoints: 0,
        finishPoints: 0,
        testAdjustment: 0,
        finishPosition: null,
        finished: false,
        rollsWithoutSix: 0,
        pawns: pawns
      };
    });

    return {
      players: players,
      currentPlayerIndex: 0,
      phase: "await_roll", // "await_roll" | "await_move" | "game_over"
      pendingRoll: null,
      consecutiveSixes: 0,
      lastRollMeta: null,
      finishOrder: [],
      turnNumber: 1,
      moveCount: 0,
      winnerIndex: null
    };
  }

  /**
   * Boost rule: active when the player has >= 1 pawn in the yard
   * and <= 1 pawn on the shared track (0..50).
   * Pawns in the home column (51..55) or at home (56) do NOT count as on track.
   */
  function isBoostActive(state, playerIndex) {
    var player = state.players[playerIndex];
    if (!player) {
      return false;
    }
    return countPawnsInYard(player) >= 1 && countPawnsOnTrack(player) <= 1;
  }

  /**
   * Determine whether the "no third six" restriction applies to the next roll.
   */
  function isSixBlocked(state) {
    return state.consecutiveSixes >= DICE.maxConsecutiveSixes;
  }

  function makeSixWeightedProbs(sixProb) {
    if (sixProb >= 1) {
      return [0, 0, 0, 0, 0, 1];
    }
    var other = (1 - sixProb) / 5;
    return [other, other, other, other, other, sixProb];
  }

  function lookupPitySixProb(ladder, dryRolls) {
    if (!ladder) return null;
    for (var i = 0; i < ladder.length; i++) {
      if (dryRolls >= ladder[i].minDryRolls) {
        return ladder[i].sixProb;
      }
    }
    return null;
  }

  /**
   * Return the exact probability array [P(1), P(2), P(3), P(4), P(5), P(6)]
   * for the specified player's next roll in the current state.
   * Priority:
   *   1. No-third-six (consecutiveSixes >= 2): strictly 1-5 equally likely.
   *   2. pawnsInYard >= 1 AND pawnsOnTrack <= 1: stuckPity ladder (>=7: 100%, >=5: 50%), else 25%.
   *   3. pawnsInYard >= 1 AND pawnsOnTrack >= 2: yardPity ladder (>=12: 100%, >=9: 50%, >=6: 30%), else 1/6.
   *   4. pawnsInYard === 0: fair 1/6 die.
   */
  function getDiceOdds(state, playerIndex) {
    if (isSixBlocked(state)) {
      return [0.2, 0.2, 0.2, 0.2, 0.2, 0];
    }
    var player = state.players[playerIndex];
    if (!player) {
      return DICE.normalProbs.slice();
    }
    var pawnsInYard = countPawnsInYard(player);
    var pawnsOnTrack = countPawnsOnTrack(player);
    var dry = player.rollsWithoutSix || 0;

    if (pawnsInYard >= 1 && pawnsOnTrack <= 1) {
      var stuckProb = lookupPitySixProb(DICE.stuckPity, dry);
      if (stuckProb !== null) {
        return makeSixWeightedProbs(stuckProb);
      }
      var o = DICE.boostOtherProb;
      return [o, o, o, o, o, DICE.boostSixProb];
    }

    if (pawnsInYard >= 1 && pawnsOnTrack >= 2) {
      var yardProb = lookupPitySixProb(DICE.yardPity, dry);
      if (yardProb !== null) {
        return makeSixWeightedProbs(yardProb);
      }
    }

    return DICE.normalProbs.slice();
  }

  /**
   * Sample a die face (1-6) using the provided probability array and rng.
   */
  function sampleFromProbs(probs, rng) {
    var r = (rng || Math.random)();
    if (r >= 1) {
      r = 0.999999999;
    }
    if (r < 0) {
      r = 0;
    }
    var cumulative = 0;
    for (var i = 0; i < probs.length; i++) {
      cumulative += probs[i];
      if (probs[i] > 0 && r < cumulative) {
        return i + 1;
      }
    }
    for (var j = probs.length - 1; j >= 0; j--) {
      if (probs[j] > 0) {
        return j + 1;
      }
    }
    return 1;
  }

  /**
   * Return the single player index with strictly highest points (> 0),
   * or null if tied or all scores are 0.
   */
  function getLeaderId(state) {
    var bestPoints = 0;
    var leader = null;
    var tied = false;

    for (var i = 0; i < state.players.length; i++) {
      var pts = state.players[i].points;
      if (pts > bestPoints) {
        bestPoints = pts;
        leader = i;
        tied = false;
      } else if (pts === bestPoints && pts > 0) {
        tied = true;
      }
    }
    if (bestPoints <= 0 || tied) {
      return null;
    }
    return leader;
  }

  /**
   * Return the next unfinished player index clockwise after fromIndex.
   */
  function getNextUnfinishedPlayer(state, fromIndex) {
    var n = state.players.length;
    for (var offset = 1; offset <= n; offset++) {
      var idx = (fromIndex + offset) % n;
      if (!state.players[idx].finished) {
        return idx;
      }
    }
    return null;
  }

  /**
   * Compute legal moves for a player given a rolled value (1-6).
   */
  function getLegalMoves(state, playerIndex, roll) {
    var player = state.players[playerIndex];
    if (!player || player.finished || roll < 1 || roll > DICE.sides) {
      return [];
    }
    var moves = [];
    for (var i = 0; i < player.pawns.length; i++) {
      var pawn = player.pawns[i];
      if (pawn.step === BOARD.homeStep) {
        continue;
      }
      if (pawn.step === BOARD.yardStep) {
        if (roll === DICE.sides) {
          moves.push({
            pawnId: pawn.id,
            playerIndex: playerIndex,
            pawnIndex: pawn.pawnIndex,
            fromStep: pawn.step,
            toStep: BOARD.startStep,
            targetTrackIndex: toTrackIndex(playerIndex, BOARD.startStep),
            leavesYard: true,
            reachesHome: false
          });
        }
        continue;
      }
      var nextStep = pawn.step + roll;
      if (nextStep <= BOARD.homeStep) {
        moves.push({
          pawnId: pawn.id,
          playerIndex: playerIndex,
          pawnIndex: pawn.pawnIndex,
          fromStep: pawn.step,
          toStep: nextStep,
          targetTrackIndex: toTrackIndex(playerIndex, nextStep),
          leavesYard: false,
          reachesHome: nextStep === BOARD.homeStep
        });
      }
    }
    return moves;
  }

  /**
   * Roll the dice for the current player.
   * forcedValue (1-6) bypasses RNG and six-blocking for test mode / unit tests only.
   */
  function rollDice(state, rng, forcedValue) {
    if (state.phase !== "await_roll") {
      throw new Error("Cannot roll dice while in phase: " + state.phase);
    }

    var playerIndex = state.currentPlayerIndex;
    var sixBlocked = isSixBlocked(state);
    var boostActive = !sixBlocked && isBoostActive(state, playerIndex);
    var probs = getDiceOdds(state, playerIndex);
    var forced = false;
    var value;

    if (typeof forcedValue === "number" && forcedValue >= 1 && forcedValue <= DICE.sides) {
      value = Math.floor(forcedValue);
      forced = true;
    } else {
      value = sampleFromProbs(probs, rng);
    }

    var prevSixes = state.consecutiveSixes;
    var rollerPlayer = state.players[playerIndex];
    if (value === DICE.sides) {
      state.consecutiveSixes = prevSixes + 1;
      if (rollerPlayer) rollerPlayer.rollsWithoutSix = 0;
    } else {
      state.consecutiveSixes = 0;
      if (rollerPlayer) {
        rollerPlayer.rollsWithoutSix = countPawnsInYard(rollerPlayer) >= 1
          ? (rollerPlayer.rollsWithoutSix || 0) + 1
          : 0;
      }
    }

    var legalMoves = getLegalMoves(state, playerIndex, value);
    var meta = {
      playerIndex: playerIndex,
      value: value,
      boostActive: boostActive,
      sixBlocked: sixBlocked,
      forced: forced,
      probs: probs,
      consecutiveSixesAfter: state.consecutiveSixes
    };
    state.lastRollMeta = meta;

    if (legalMoves.length === 0) {
      var extraTurn = value === DICE.sides;
      state.pendingRoll = null;
      state.phase = "await_roll";
      if (!extraTurn) {
        var nextIdx = getNextUnfinishedPlayer(state, playerIndex);
        if (nextIdx !== null) {
          state.currentPlayerIndex = nextIdx;
          state.turnNumber += 1;
        }
      }
      return {
        value: value,
        playerIndex: playerIndex,
        meta: meta,
        legalMoves: [],
        outcome: "no_moves",
        extraTurn: extraTurn,
        nextPlayerIndex: state.currentPlayerIndex
      };
    }

    state.pendingRoll = value;
    state.phase = "await_move";
    return {
      value: value,
      playerIndex: playerIndex,
      meta: meta,
      legalMoves: legalMoves,
      outcome: "await_move",
      extraTurn: false,
      nextPlayerIndex: playerIndex
    };
  }

  /**
   * Collect opponent pawns occupying a given global track index,
   * ordered clockwise starting from the killer seat (for deterministic sequential leader checks).
   */
  function findKillableOpponents(state, killerIndex, trackIndex) {
    if (trackIndex === null || isSafeTrackCell(trackIndex)) {
      return [];
    }
    var victims = [];
    var n = state.players.length;
    for (var offset = 1; offset < n; offset++) {
      var oppIdx = (killerIndex + offset) % n;
      var opp = state.players[oppIdx];
      for (var p = 0; p < opp.pawns.length; p++) {
        var pawn = opp.pawns[p];
        if (toTrackIndex(oppIdx, pawn.step) === trackIndex) {
          victims.push({
            playerIndex: oppIdx,
            pawnIndex: p,
            pawnId: pawn.id,
            victimFromStep: pawn.step
          });
        }
      }
    }
    return victims;
  }

  /**
   * Build final rankings ordered by:
   * 1. Higher points
   * 2. More kills
   * 3. Better finishing position (1 < 2 < 3 < unfinished(4))
   */
  function getRankings(state) {
    return state.players.slice().sort(function (a, b) {
      if (b.points !== a.points) {
        return b.points - a.points;
      }
      if (b.kills !== a.kills) {
        return b.kills - a.kills;
      }
      var posA = a.finishPosition === null ? state.players.length : a.finishPosition;
      var posB = b.finishPosition === null ? state.players.length : b.finishPosition;
      if (posA !== posB) {
        return posA - posB;
      }
      return a.index - b.index;
    }).map(function (player, idx) {
      return {
        rank: idx + 1,
        playerIndex: player.index,
        id: player.id,
        name: player.name,
        type: player.type,
        points: player.points,
        kills: player.kills,
        leaderKills: player.leaderKills,
        killPoints: player.killPoints,
        homePoints: player.homePoints,
        finishPoints: player.finishPoints,
        testAdjustment: player.testAdjustment,
        finishPosition: player.finishPosition,
        pawnsHome: countPawnsAtHome(player)
      };
    });
  }

  /**
   * Apply a chosen legal move for the current player.
   * Handles movement, kills (sequential leader check + home points), finish bonus,
   * game end after 3 finishers, non-stacking extra roll, and turn advancement.
   */
  function applyMove(state, pawnId) {
    if (state.phase !== "await_move" || state.pendingRoll === null) {
      throw new Error("No move is currently awaited.");
    }

    var playerIndex = state.currentPlayerIndex;
    var roll = state.pendingRoll;
    var legalMoves = getLegalMoves(state, playerIndex, roll);
    var move = null;
    for (var i = 0; i < legalMoves.length; i++) {
      if (legalMoves[i].pawnId === pawnId) {
        move = legalMoves[i];
        break;
      }
    }
    if (!move) {
      throw new Error("Illegal move for pawn " + pawnId + " with roll " + roll);
    }

    var player = state.players[playerIndex];
    var pawn = player.pawns[move.pawnIndex];

    var pathSteps = [];
    if (move.leavesYard) {
      pathSteps.push(BOARD.startStep);
    } else {
      for (var s = move.fromStep + 1; s <= move.toStep; s++) {
        pathSteps.push(s);
      }
    }

    // Move pawn to destination.
    pawn.step = move.toStep;
    state.moveCount += 1;

    var kills = [];
    var scoreEvents = [];

    // Resolve kills on non-safe track cells.
    var victims = findKillableOpponents(state, playerIndex, move.targetTrackIndex);
    for (var v = 0; v < victims.length; v++) {
      var victimInfo = victims[v];
      var victimPlayer = state.players[victimInfo.playerIndex];
      var victimPawn = victimPlayer.pawns[victimInfo.pawnIndex];

      // Check leader JUST BEFORE each kill is scored.
      var leaderBefore = getLeaderId(state);
      var wasLeaderKill = leaderBefore !== null && leaderBefore === victimInfo.playerIndex;
      var killPts = wasLeaderKill ? POINTS.killLeader : POINTS.killNormal;

      // Return killed pawn to yard BEFORE or AFTER awarding home points?
      // Home points only count pawns at home (step 56), and a killed pawn is on the track,
      // so sending it to the yard does not affect anyone's home count.
      victimPawn.step = BOARD.yardStep;

      player.kills += 1;
      player.points += killPts;
      player.killPoints += killPts;
      if (wasLeaderKill) {
        player.leaderKills += 1;
      }

      scoreEvents.push({
        type: wasLeaderKill ? "leader_kill" : "kill",
        playerIndex: playerIndex,
        victimIndex: victimInfo.playerIndex,
        amount: killPts,
        label: wasLeaderKill ? "+" + killPts + " leader kill" : "+" + killPts + " kill",
        trackIndex: move.targetTrackIndex
      });

      var homeAwards = [];
      for (var h = 0; h < state.players.length; h++) {
        if (h === victimInfo.playerIndex) {
          continue;
        }
        var homes = countPawnsAtHome(state.players[h]);
        var homePts = POINTS.homeIncomeTable[homes] || 0;
        if (homePts > 0) {
          state.players[h].points += homePts;
          state.players[h].homePoints += homePts;
          homeAwards.push({
            playerIndex: h,
            amount: homePts,
            pawnsHome: homes
          });
          scoreEvents.push({
            type: "home_points",
            playerIndex: h,
            victimIndex: victimInfo.playerIndex,
            amount: homePts,
            label: "+" + homePts + " home pts",
            trackIndex: move.targetTrackIndex
          });
        }
      }

      kills.push({
        killerIndex: playerIndex,
        victimIndex: victimInfo.playerIndex,
        victimPawnId: victimInfo.pawnId,
        victimPawnIndex: victimInfo.pawnIndex,
        victimFromStep: victimInfo.victimFromStep,
        trackIndex: move.targetTrackIndex,
        wasLeaderKill: wasLeaderKill,
        leaderBefore: leaderBefore,
        killPoints: killPts,
        homeAwards: homeAwards
      });
    }

    // Check finishing (all 4 pawns home).
    var justFinished = false;
    var finishPosition = null;
    var finishPoints = 0;
    var gameEnded = false;

    if (!player.finished && countPawnsAtHome(player) === BOARD.pawnsPerPlayer) {
      justFinished = true;
      player.finished = true;
      state.finishOrder.push(playerIndex);
      finishPosition = state.finishOrder.length;
      player.finishPosition = finishPosition;
      finishPoints = POINTS.finish[finishPosition - 1] || 0;
      player.points += finishPoints;
      player.finishPoints += finishPoints;

      var ord = finishPosition === 1 ? "1st" : finishPosition === 2 ? "2nd" : finishPosition === 3 ? "3rd" : finishPosition + "th";
      if (finishPoints > 0) {
        scoreEvents.push({
          type: "finish",
          playerIndex: playerIndex,
          amount: finishPoints,
          finishPosition: finishPosition,
          label: "+" + finishPoints + " " + ord + " finish"
        });
      }

      if (state.finishOrder.length >= BOARD.finishersToEnd) {
        gameEnded = true;
        state.phase = "game_over";
        state.pendingRoll = null;
        var rankings = getRankings(state);
        state.winnerIndex = rankings[0].playerIndex;
      }
    }

    // Non-stacking extra roll rule: one extra roll for 6, kill, or reaching home.
    // A player who just finished their 4th pawn does not get an extra roll.
    var extraRollReasons = [];
    if (roll === DICE.sides) extraRollReasons.push("6");
    if (kills.length > 0) extraRollReasons.push("kill");
    if (move.reachesHome) extraRollReasons.push("home");

    var extraTurn = !gameEnded && !justFinished && extraRollReasons.length > 0;
    var safeLanding = move.targetTrackIndex !== null && isSafeTrackCell(move.targetTrackIndex);

    state.pendingRoll = null;
    if (!gameEnded) {
      state.phase = "await_roll";
      if (!extraTurn) {
        var nextIdx = getNextUnfinishedPlayer(state, playerIndex);
        if (nextIdx !== null) {
          state.currentPlayerIndex = nextIdx;
          state.turnNumber += 1;
        }
      }
    }

    return {
      playerIndex: playerIndex,
      pawnId: pawnId,
      pawnIndex: move.pawnIndex,
      roll: roll,
      fromStep: move.fromStep,
      toStep: move.toStep,
      leavesYard: move.leavesYard,
      reachesHome: move.reachesHome,
      safeLanding: safeLanding,
      targetTrackIndex: move.targetTrackIndex,
      pathSteps: pathSteps,
      kills: kills,
      scoreEvents: scoreEvents,
      justFinished: justFinished,
      finishPosition: finishPosition,
      finishPoints: finishPoints,
      extraTurn: extraTurn,
      extraRollReasons: extraRollReasons,
      gameEnded: gameEnded,
      nextPlayerIndex: state.currentPlayerIndex,
      leaderAfter: getLeaderId(state)
    };
  }

  /**
   * Fast explicit clone of game state (used by AI and tests without mutating live state).
   */
  function cloneState(state) {
    var players = new Array(state.players.length);
    for (var i = 0; i < state.players.length; i++) {
      var p = state.players[i];
      var pawns = new Array(p.pawns.length);
      for (var j = 0; j < p.pawns.length; j++) {
        var pw = p.pawns[j];
        pawns[j] = {
          id: pw.id,
          playerIndex: pw.playerIndex,
          pawnIndex: pw.pawnIndex,
          step: pw.step
        };
      }
      players[i] = {
        index: p.index,
        id: p.id,
        name: p.name,
        type: p.type,
        startCell: p.startCell,
        points: p.points,
        kills: p.kills,
        leaderKills: p.leaderKills,
        killPoints: p.killPoints,
        homePoints: p.homePoints,
        finishPoints: p.finishPoints,
        testAdjustment: p.testAdjustment,
        finishPosition: p.finishPosition,
        finished: p.finished,
        rollsWithoutSix: p.rollsWithoutSix || 0,
        pawns: pawns
      };
    }
    return {
      players: players,
      currentPlayerIndex: state.currentPlayerIndex,
      phase: state.phase,
      pendingRoll: state.pendingRoll,
      consecutiveSixes: state.consecutiveSixes,
      lastRollMeta: state.lastRollMeta,
      finishOrder: state.finishOrder.slice(),
      turnNumber: state.turnNumber,
      moveCount: state.moveCount,
      winnerIndex: state.winnerIndex
    };
  }

  /**
   * Test-mode helper: move a specific pawn directly to any valid step (-1..56).
   * Keeps player.finished synced cleanly without awarding points.
   */
  function setPawnStep(state, playerIndex, pawnIndex, step) {
    var player = state.players[playerIndex];
    if (!player || !player.pawns[pawnIndex]) {
      return false;
    }
    var clamped = Math.max(BOARD.yardStep, Math.min(BOARD.homeStep, Math.floor(step)));
    player.pawns[pawnIndex].step = clamped;

    // Re-sync finished status cleanly only if removing a pawn from home.
    var homeCount = countPawnsAtHome(player);
    if (homeCount < BOARD.pawnsPerPlayer && player.finished) {
      player.finished = false;
      player.finishPosition = null;
      state.finishOrder = state.finishOrder.filter(function (idx) { return idx !== playerIndex; });
      if (state.phase === "game_over") {
        state.phase = "await_roll";
        state.winnerIndex = null;
      }
    }
    return true;
  }

  function setCurrentPlayer(state, playerIndex) {
    if (playerIndex < 0 || playerIndex >= state.players.length) {
      return false;
    }
    if (state.players[playerIndex].finished) {
      return false;
    }
    state.currentPlayerIndex = playerIndex;
    state.pendingRoll = null;
    if (state.phase !== "game_over") {
      state.phase = "await_roll";
    }
    return true;
  }

  function setPlayerPoints(state, playerIndex, targetPoints) {
    var player = state.players[playerIndex];
    if (!player) {
      return false;
    }
    var pts = Math.max(0, Math.floor(Number(targetPoints) || 0));
    var base = player.killPoints + player.homePoints + player.finishPoints;
    player.points = pts;
    player.testAdjustment = pts - base;
    return true;
  }

  function setConsecutiveSixes(state, count) {
    state.consecutiveSixes = Math.max(0, Math.min(DICE.maxConsecutiveSixes, Math.floor(Number(count) || 0)));
    return true;
  }

  var SAVE_FORMAT_VERSION = 1;

  function isNonNegInt(v) {
    return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= 0;
  }

  function isIntInRange(v, min, max) {
    return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= min && v <= max;
  }

  /**
   * Serialize a game state into a versioned JSON string suitable for localStorage.
   * Returns null for finished or invalid states.
   */
  function serializeGame(state) {
    if (!state || (state.phase !== "await_roll" && state.phase !== "await_move")) {
      return null;
    }
    var payload = {
      saveVersion: SAVE_FORMAT_VERSION,
      savedAt: Date.now(),
      state: cloneState(state)
    };
    return JSON.stringify(payload);
  }

  /**
   * Parse and strictly validate a saved game payload (JSON string or object).
   * Returns a clean cloned state ready to resume, or null if corrupt/outdated/game_over.
   */
  function deserializeGame(raw) {
    var parsed = raw;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return null;
      }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (parsed.saveVersion !== SAVE_FORMAT_VERSION) {
      return null;
    }
    var s = parsed.state;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      return null;
    }
    if (s.phase !== "await_roll" && s.phase !== "await_move") {
      return null;
    }
    if (!Array.isArray(s.players) || s.players.length !== PLAYERS.length) {
      return null;
    }
    if (!Array.isArray(s.finishOrder) || s.finishOrder.length >= BOARD.finishersToEnd) {
      return null;
    }
    if (!isIntInRange(s.currentPlayerIndex, 0, PLAYERS.length - 1)) {
      return null;
    }
    if (!isIntInRange(s.consecutiveSixes, 0, 10)) {
      return null;
    }
    if (!isNonNegInt(s.turnNumber) || s.turnNumber < 1 || !isNonNegInt(s.moveCount)) {
      return null;
    }
    if (s.winnerIndex !== null && s.winnerIndex !== undefined) {
      return null;
    }

    var players = [];
    for (var i = 0; i < PLAYERS.length; i++) {
      var p = s.players[i];
      var meta = PLAYERS[i];
      if (!p || typeof p !== "object" || Array.isArray(p)) {
        return null;
      }
      if (p.index !== i || p.id !== meta.id) {
        return null;
      }
      if (typeof p.name !== "string" || !p.name.trim()) {
        return null;
      }
      if (p.type !== "human" && p.type !== "computer") {
        return null;
      }
      if (
        !isNonNegInt(p.points) ||
        !isNonNegInt(p.kills) ||
        !isNonNegInt(p.leaderKills) ||
        !isNonNegInt(p.killPoints) ||
        !isNonNegInt(p.homePoints) ||
        !isNonNegInt(p.finishPoints) ||
        !isNonNegInt(p.rollsWithoutSix)
      ) {
        return null;
      }
      var testAdj = p.testAdjustment === undefined ? 0 : p.testAdjustment;
      if (typeof testAdj !== "number" || !isFinite(testAdj) || Math.floor(testAdj) !== testAdj) {
        return null;
      }
      if (typeof p.finished !== "boolean") {
        return null;
      }
      if (p.finished) {
        if (!isIntInRange(p.finishPosition, 1, BOARD.finishersToEnd - 1)) {
          return null;
        }
      } else if (p.finishPosition !== null) {
        return null;
      }
      if (!Array.isArray(p.pawns) || p.pawns.length !== BOARD.pawnsPerPlayer) {
        return null;
      }
      var pawns = [];
      for (var j = 0; j < BOARD.pawnsPerPlayer; j++) {
        var pw = p.pawns[j];
        if (!pw || typeof pw !== "object" || Array.isArray(pw)) {
          return null;
        }
        if (pw.id !== i + "-" + j || pw.playerIndex !== i || pw.pawnIndex !== j) {
          return null;
        }
        if (!isIntInRange(pw.step, BOARD.yardStep, BOARD.homeStep)) {
          return null;
        }
        pawns.push({
          id: pw.id,
          playerIndex: i,
          pawnIndex: j,
          step: pw.step
        });
      }
      var playerObj = {
        index: i,
        id: meta.id,
        name: p.name.trim().slice(0, 16),
        type: p.type,
        startCell: meta.startCell,
        points: p.points,
        kills: p.kills,
        leaderKills: p.leaderKills,
        killPoints: p.killPoints,
        homePoints: p.homePoints,
        finishPoints: p.finishPoints,
        testAdjustment: testAdj,
        finishPosition: p.finishPosition,
        finished: p.finished,
        rollsWithoutSix: p.rollsWithoutSix,
        pawns: pawns
      };
      if (playerObj.finished && countPawnsAtHome(playerObj) !== BOARD.pawnsPerPlayer) {
        return null;
      }
      players.push(playerObj);
    }

    var seenFinishers = {};
    var finishOrder = [];
    for (var f = 0; f < s.finishOrder.length; f++) {
      var fIdx = s.finishOrder[f];
      if (!isIntInRange(fIdx, 0, PLAYERS.length - 1) || seenFinishers[fIdx]) {
        return null;
      }
      if (!players[fIdx].finished || players[fIdx].finishPosition !== f + 1) {
        return null;
      }
      seenFinishers[fIdx] = true;
      finishOrder.push(fIdx);
    }
    for (var k = 0; k < players.length; k++) {
      if (players[k].finished && !seenFinishers[k]) {
        return null;
      }
    }

    if (players[s.currentPlayerIndex].finished) {
      return null;
    }

    var pendingRoll = null;
    if (s.phase === "await_move") {
      if (!isIntInRange(s.pendingRoll, 1, DICE.sides)) {
        return null;
      }
      pendingRoll = s.pendingRoll;
    } else if (s.pendingRoll !== null) {
      return null;
    }

    var lastRollMeta = null;
    if (s.lastRollMeta && typeof s.lastRollMeta === "object" && !Array.isArray(s.lastRollMeta)) {
      var m = s.lastRollMeta;
      if (isIntInRange(m.playerIndex, 0, PLAYERS.length - 1) && isIntInRange(m.value, 1, DICE.sides)) {
        lastRollMeta = {
          playerIndex: m.playerIndex,
          value: m.value,
          boostActive: Boolean(m.boostActive),
          sixBlocked: Boolean(m.sixBlocked),
          forced: Boolean(m.forced),
          probs: Array.isArray(m.probs) && m.probs.length === DICE.sides ? m.probs.slice() : DICE.normalProbs.slice(),
          consecutiveSixesAfter: isNonNegInt(m.consecutiveSixesAfter) ? m.consecutiveSixesAfter : 0
        };
      }
    }

    var restored = {
      players: players,
      currentPlayerIndex: s.currentPlayerIndex,
      phase: s.phase,
      pendingRoll: pendingRoll,
      consecutiveSixes: s.consecutiveSixes,
      lastRollMeta: lastRollMeta,
      finishOrder: finishOrder,
      turnNumber: s.turnNumber,
      moveCount: s.moveCount,
      winnerIndex: null
    };

    if (restored.phase === "await_move") {
      if (getLegalMoves(restored, restored.currentPlayerIndex, restored.pendingRoll).length === 0) {
        return null;
      }
    }

    return restored;
  }

  var LudoEngine = {
    SAVE_FORMAT_VERSION: SAVE_FORMAT_VERSION,
    createGame: createGame,
    cloneState: cloneState,
    serializeGame: serializeGame,
    deserializeGame: deserializeGame,
    toTrackIndex: toTrackIndex,
    isSafeTrackCell: isSafeTrackCell,
    countPawnsAtHome: countPawnsAtHome,
    countPawnsInYard: countPawnsInYard,
    countActivePawns: countActivePawns,
    countPawnsOnTrack: countPawnsOnTrack,
    isBoostActive: isBoostActive,
    isSixBlocked: isSixBlocked,
    getDiceOdds: getDiceOdds,
    getLeaderId: getLeaderId,
    getNextUnfinishedPlayer: getNextUnfinishedPlayer,
    getLegalMoves: getLegalMoves,
    rollDice: rollDice,
    findKillableOpponents: findKillableOpponents,
    applyMove: applyMove,
    getRankings: getRankings,
    // Test mode helpers
    setPawnStep: setPawnStep,
    setCurrentPlayer: setCurrentPlayer,
    setPlayerPoints: setPlayerPoints,
    setConsecutiveSixes: setConsecutiveSixes
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = LudoEngine;
  }
  if (root) {
    root.LudoEngine = LudoEngine;
  }
})(typeof window !== "undefined" ? window : globalThis);
