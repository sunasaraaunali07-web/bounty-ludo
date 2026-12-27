(function (root) {
  "use strict";

  var isNode = typeof module !== "undefined" && module.exports && typeof require === "function";
  var Config = isNode ? require("./config.js") : root.LudoConfig;
  var Engine = isNode ? require("./engine.js") : root.LudoEngine;

  var BOARD = Config.BOARD;
  var W = Config.AI_WEIGHTS;

  /**
   * Count how many opponent pawns can legally reach `trackIndex` on their next roll (1-6).
   * Respects safe cells and each opponent's home-column peel-off at step 50.
   */
  function countThreats(state, playerIndex, trackIndex) {
    if (trackIndex === null || Engine.isSafeTrackCell(trackIndex)) {
      return 0;
    }
    var threats = 0;
    for (var i = 0; i < state.players.length; i++) {
      if (i === playerIndex) {
        continue;
      }
      var opp = state.players[i];
      if (opp.finished) {
        continue;
      }
      for (var p = 0; p < opp.pawns.length; p++) {
        var oppStep = opp.pawns[p].step;
        if (oppStep < BOARD.startStep || oppStep > BOARD.maxTrackStep) {
          continue;
        }
        var oppTrack = Engine.toTrackIndex(i, oppStep);
        var dist = (trackIndex - oppTrack + BOARD.trackLength) % BOARD.trackLength;
        if (dist >= 1 && dist <= 6 && oppStep + dist <= BOARD.maxTrackStep) {
          threats += 1;
        }
      }
    }
    return threats;
  }

  /**
   * Evaluate a single legal move in a balanced way using the real engine
   * on a cloned state (no rule duplication, no cheating).
   */
  function scoreMove(state, move, rng) {
    var playerIndex = state.currentPlayerIndex;
    var activeBefore = Engine.countActivePawns(state.players[playerIndex]);
    var leaderBefore = Engine.getLeaderId(state);
    var fromTrack = Engine.toTrackIndex(playerIndex, move.fromStep);
    var dangerBefore = countThreats(state, playerIndex, fromTrack);

    var sim = Engine.cloneState(state);
    var result = Engine.applyMove(sim, move.pawnId);

    var leaderAfter = Engine.getLeaderId(sim);
    var amLeader = leaderAfter === playerIndex || leaderBefore === playerIndex;
    var dangerMult = amLeader ? W.leaderDangerMultiplier : 1;

    var toTrack = move.targetTrackIndex;
    var dangerAfter = countThreats(sim, playerIndex, toTrack);

    var score = 0;

    // 1. Finishing / winning
    if (result.gameEnded && sim.winnerIndex === playerIndex) {
      score += W.finishGameBonus;
    }
    if (result.justFinished) {
      score += result.finishPoints * W.finishPointsFactor + 180;
    }

    // 2. Bringing a pawn home (unlocks home points on future kills!)
    if (move.reachesHome) {
      score += W.reachHomeBonus;
    }

    // 3. Kills & leader bounty
    var myScoreGain = 0;
    for (var se = 0; se < result.scoreEvents.length; se++) {
      var ev = result.scoreEvents[se];
      if (ev.playerIndex === playerIndex && ev.type !== "finish") {
        myScoreGain += ev.amount;
      }
    }
    score += myScoreGain * W.killPointsFactor;

    for (var k = 0; k < result.kills.length; k++) {
      var kill = result.kills[k];
      if (kill.wasLeaderKill) {
        score += W.leaderKillExtraBonus;
      }
      if (kill.victimFromStep > 0) {
        score += kill.victimFromStep * W.victimProgressFactor;
      }
    }

    // 4. Extra roll bonus (non-stacking; directly reflects engine outcome)
    if (result.extraTurn) {
      score += W.extraRollBonus;
    }

    // 5. Bringing a new pawn out of yard
    if (move.leavesYard) {
      score += W.exitYardBase;
      if (activeBefore < 2) {
        score += W.exitYardLowActiveBonus;
      }
    }

    // 6. Entering home column & using safe cells
    if (move.fromStep <= BOARD.maxTrackStep && move.toStep >= BOARD.homeColumnStart && move.toStep < BOARD.homeStep) {
      score += W.enterHomeColumnBonus;
    } else if (toTrack !== null && Engine.isSafeTrackCell(toTrack) && (fromTrack === null || !Engine.isSafeTrackCell(fromTrack))) {
      score += W.safeCellLandBonus;
    }

    // 7. Danger management (escape threat / avoid stepping into threat)
    var dangerDelta = dangerAfter - dangerBefore;
    if (dangerDelta < 0) {
      score += (-dangerDelta) * W.escapeDangerFactor * dangerMult;
    } else if (dangerDelta > 0) {
      score -= dangerDelta * W.enterDangerFactor * dangerMult;
    }

    // 8. Steady forward progress
    if (!move.leavesYard) {
      var stepDelta = move.toStep - move.fromStep;
      score += stepDelta * W.progressPerStep + move.toStep * W.advanceFactor;
    }

    // Small random tie-breaking jitter so computer games feel varied and natural
    var rand = typeof rng === "function" ? rng : Math.random;
    score += (rand() - 0.5) * W.jitter;

    return score;
  }

  /**
   * Pick the highest-scoring legal move for the current computer player.
   */
  function chooseMove(state, legalMoves, rng) {
    if (!legalMoves || legalMoves.length === 0) {
      return null;
    }
    if (legalMoves.length === 1) {
      return legalMoves[0];
    }

    var bestMove = legalMoves[0];
    var bestScore = -Infinity;
    for (var i = 0; i < legalMoves.length; i++) {
      var s = scoreMove(state, legalMoves[i], rng);
      if (s > bestScore) {
        bestScore = s;
        bestMove = legalMoves[i];
      }
    }
    return bestMove;
  }

  var LudoAI = {
    countThreats: countThreats,
    scoreMove: scoreMove,
    chooseMove: chooseMove
  };

  if (isNode) {
    module.exports = LudoAI;
  }
  if (root) {
    root.LudoAI = LudoAI;
  }
})(typeof window !== "undefined" ? window : globalThis);
