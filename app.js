(function () {
  "use strict";

  var Config = window.LudoConfig;
  var Engine = window.LudoEngine;
  var AI = window.LudoAI;
  var Sound = window.LudoSound;
  var BoardMod = window.LudoBoard;
  var UIMod = window.LudoUI;

  var TIMINGS = Config.TIMINGS;
  var BOARD = Config.BOARD;
  var PLAYERS = Config.PLAYERS;
  var SAVE_KEY = "bounty_ludo_save_v1";

  function saveGame() {
    if (!state || state.phase === "game_over") {
      clearSavedGame();
      return;
    }
    try {
      var serialized = Engine.serializeGame(state);
      if (serialized) {
        window.localStorage.setItem(SAVE_KEY, serialized);
      }
    } catch (err) {
      // Ignore storage quota or private-mode errors
    }
  }

  function clearSavedGame() {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch (err) {
      // Ignore
    }
  }

  function loadSavedGame() {
    try {
      var raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var restored = Engine.deserializeGame(raw);
      if (!restored) {
        // Safely discard broken, old-format, or finished saves
        window.localStorage.removeItem(SAVE_KEY);
        return null;
      }
      return restored;
    } catch (err) {
      return null;
    }
  }

  // Pull-to-refresh touch fallback for mobile browsers that ignore overscroll-behavior
  (function installPullToRefreshGuard() {
    var startY = 0;
    var scrollEl = null;

    function findScrollableParent(target) {
      var node = target && target.nodeType === 1 ? target : null;
      while (node && node !== document.body && node !== document.documentElement) {
        try {
          var style = window.getComputedStyle(node);
          var oy = style.overflowY;
          if ((oy === "auto" || oy === "scroll") && node.scrollHeight > node.clientHeight + 1) {
            return node;
          }
        } catch (err) {
          break;
        }
        node = node.parentElement;
      }
      return null;
    }

    document.addEventListener("touchstart", function (ev) {
      if (ev.touches.length !== 1) {
        scrollEl = null;
        return;
      }
      startY = ev.touches[0].clientY;
      scrollEl = findScrollableParent(ev.target);
    }, { passive: true });

    document.addEventListener("touchmove", function (ev) {
      if (ev.touches.length !== 1) return;
      var dy = ev.touches[0].clientY - startY;
      // Only guard deliberate downward pulls so taps & inner upward/downward scrolling stay unaffected
      if (dy <= 6) return;
      if (scrollEl && scrollEl.scrollTop > 0) return;
      if (ev.cancelable && (window.scrollY || 0) <= 0) {
        ev.preventDefault();
      }
    }, { passive: false });
  })();

  /**
   * Enable ?test=1 ONLY in local environments (double-clicked file:// or localhost).
   * Public deployments (GitHub Pages, Netlify, custom domains) always disable it.
   */
  function isLocalEnvironment() {
    var proto = window.location.protocol;
    var host = window.location.hostname || "";
    return (
      proto === "file:" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      /\.local$/i.test(host)
    );
  }

  var isTestMode = false;
  try {
    isTestMode = isLocalEnvironment() && new URLSearchParams(window.location.search).get("test") === "1";
  } catch (err) {
    isTestMode = isLocalEnvironment() && window.location.search.indexOf("test=1") !== -1;
  }

  var state = null;
  var isBusy = false;
  var currentLegalMoves = [];
  var lastSeatConfigs = null;
  var sessionId = 0;
  var activeTimers = [];

  var forcedDiceValue = null;
  var testPlaceMode = false;

  var ui = UIMod.createUI({
    onDieClick: function () {
      if (!state || state.players[state.currentPlayerIndex].type !== "human") return;
      performRoll();
    }
  });

  var board = BoardMod.createBoard(ui.els.boardWrap, {
    onPawnClick: function (pawnId) {
      handlePawnPick(pawnId);
    },
    onCellClick: function (cell) {
      handleTestCellClick(cell);
    }
  });

  function schedule(fn, delayMs) {
    var id = setTimeout(function () {
      var idx = activeTimers.indexOf(id);
      if (idx !== -1) activeTimers.splice(idx, 1);
      fn();
    }, delayMs);
    activeTimers.push(id);
    return id;
  }

  function clearAllTimers() {
    while (activeTimers.length > 0) {
      clearTimeout(activeTimers.pop());
    }
  }

  function wait(ms, expectedSession) {
    return new Promise(function (resolve) {
      schedule(function () {
        resolve(expectedSession === sessionId);
      }, ms);
    });
  }

  function selectedTestPawnId() {
    if (!isTestMode || !testPlaceMode || !state) return null;
    var t = ui.getSelectedTestTarget();
    return t.playerIndex + "-" + t.pawnIndex;
  }

  function refreshView(options) {
    options = options || {};
    if (!state) return;

    var player = state.players[state.currentPlayerIndex];
    var showMovable =
      !isBusy &&
      state.phase === "await_move" &&
      player.type === "human" &&
      !(isTestMode && testPlaceMode);

    var movableIds = showMovable
      ? currentLegalMoves.map(function (m) { return m.pawnId; })
      : [];

    board.render(state, movableIds, {
      transitionMs: options.transitionMs || 0,
      selectedTestPawnId: selectedTestPawnId()
    });
    ui.renderPlayers(state, {
      isBusy: isBusy,
      animateCrown: options.animateCrown === true,
      onCrownTransfer: function () { Sound.crownTransfer(); }
    });
    ui.renderPawnPicker(
      state,
      showMovable ? currentLegalMoves : [],
      handlePawnPick,
      isBusy
    );
  }

  function startNewGame(seatConfigs) {
    sessionId += 1;
    clearAllTimers();
    isBusy = false;
    currentLegalMoves = [];
    forcedDiceValue = null;
    testPlaceMode = false;
    lastSeatConfigs = seatConfigs.map(function (c) { return { name: c.name, type: c.type }; });

    clearSavedGame();
    state = Engine.createGame(lastSeatConfigs);
    board.setYardNames(state.players);
    ui.clearLog();
    ui.closeAllModals();
    ui.showScreen("game");
    ui.setUpdateBannerVisible(false);
    ui.setDieFace(1, false);
    ui.syncTestPlayers(state.players);
    ui.updateTestControls(forcedDiceValue, testPlaceMode);

    var first = state.players[state.currentPlayerIndex];
    ui.addLog("Game started! " + first.name + " rolls first.");
    ui.setStatus(first.type === "human" ? first.name + ": tap your die" : first.name + " thinking...");
    refreshView();
    maybeScheduleAITurn();
  }

  function resumeSavedGame(savedState) {
    sessionId += 1;
    clearAllTimers();
    isBusy = false;
    forcedDiceValue = null;
    testPlaceMode = false;
    state = savedState;
    lastSeatConfigs = state.players.map(function (p) { return { name: p.name, type: p.type }; });
    currentLegalMoves = state.phase === "await_move" && state.pendingRoll !== null
      ? Engine.getLegalMoves(state, state.currentPlayerIndex, state.pendingRoll)
      : [];

    board.setYardNames(state.players);
    ui.clearLog();
    ui.closeAllModals();
    ui.showScreen("game");
    ui.setUpdateBannerVisible(false);
    ui.syncTestPlayers(state.players);
    ui.updateTestControls(forcedDiceValue, testPlaceMode);

    var dieToShow = state.phase === "await_move" && state.pendingRoll !== null
      ? state.pendingRoll
      : (state.lastRollMeta && state.lastRollMeta.value) ? state.lastRollMeta.value : 1;
    ui.setDieFace(dieToShow, false);

    var current = state.players[state.currentPlayerIndex];
    ui.addLog("Resumed saved game.");
    if (state.phase === "await_move" && state.pendingRoll !== null) {
      ui.setStatus(current.name + " rolled " + state.pendingRoll + " — tap a glowing pawn");
    } else {
      ui.setStatus(current.type === "human" ? current.name + ": tap your die" : current.name + " thinking...");
    }
    refreshView();
    maybeScheduleAITurn();
  }

  function returnToSetup() {
    sessionId += 1;
    clearAllTimers();
    isBusy = false;
    currentLegalMoves = [];
    forcedDiceValue = null;
    testPlaceMode = false;
    clearSavedGame();
    ui.closeAllModals();
    ui.showScreen("setup");
    syncUpdateBannerVisibility();
  }

  function maybeScheduleAITurn() {
    if (!state || state.phase === "game_over" || isBusy) return;
    var current = state.players[state.currentPlayerIndex];
    if (current.type !== "computer") return;
    var mySession = sessionId;
    isBusy = true;
    ui.renderPlayers(state, { isBusy: true });
    ui.setStatus(current.name + " rolling...");
    schedule(function () {
      if (mySession !== sessionId || !state || state.phase === "game_over") return;
      isBusy = false;
      performRoll();
    }, TIMINGS.aiThinkMs);
  }

  function performRoll() {
    if (!state || state.phase !== "await_roll" || isBusy) return;
    Sound.unlock();

    var mySession = sessionId;
    var rollerIndex = state.currentPlayerIndex;
    var roller = state.players[rollerIndex];
    var forced = isTestMode && forcedDiceValue !== null ? forcedDiceValue : undefined;

    if (forced !== undefined) {
      forcedDiceValue = null;
      ui.updateTestControls(null, testPlaceMode, "Used forced roll " + forced + ". Reset to Auto.");
    }

    isBusy = true;
    currentLegalMoves = [];
    ui.renderPlayers(state, { isBusy: true });
    ui.setStatus(roller.name + " rolling...");

    var rollResult;
    try {
      rollResult = Engine.rollDice(state, Math.random, forced);
    } catch (err) {
      isBusy = false;
      ui.setStatus("Roll error: " + err.message);
      refreshView();
      return;
    }

    // Persist immediately after roll so refreshing mid-animation can never re-roll
    saveGame();

    Sound.roll();
    ui.setDieFace(rollResult.value, true);

    wait(TIMINGS.diceRollMs, mySession).then(function (ok) {
      if (!ok || !state) return;
      ui.setDieFace(rollResult.value, false);

      var tagBits = [];
      if (rollResult.meta.forced) tagBits.push("forced");
      else if (rollResult.meta.sixBlocked) tagBits.push("1–5 only");
      else if (rollResult.meta.boostActive) tagBits.push("boosted");
      var tagStr = tagBits.length ? " (" + tagBits.join(", ") + ")" : "";

      if (rollResult.outcome === "no_moves") {
        Sound.noMove();
        if (rollResult.extraTurn) {
          Sound.extraRoll();
          ui.addLog(roller.name + " rolled 6" + tagStr + " — no move, extra roll!");
          ui.setStatus(roller.name + " rolled 6 — extra roll!");
        } else {
          ui.addLog(roller.name + " rolled " + rollResult.value + tagStr + " — no legal move.");
          ui.setStatus(roller.name + " rolled " + rollResult.value + " — pass");
        }
        refreshView();
        wait(TIMINGS.noMovePauseMs, mySession).then(function (alive) {
          if (!alive) return;
          isBusy = false;
          var next = state.players[state.currentPlayerIndex];
          ui.setStatus(
            rollResult.extraTurn
              ? next.name + ": roll again!"
              : next.type === "human"
                ? next.name + ": tap your die"
                : next.name + " rolling..."
          );
          refreshView();
          maybeScheduleAITurn();
        });
        return;
      }

      currentLegalMoves = rollResult.legalMoves;

      if (roller.type === "computer") {
        ui.setStatus(roller.name + " rolled " + rollResult.value + tagStr);
        refreshView();
        wait(TIMINGS.autoPlayDelayMs, mySession).then(function (alive) {
          if (!alive) return;
          var chosen = AI.chooseMove(state, currentLegalMoves, Math.random);
          if (!chosen) {
            isBusy = false;
            refreshView();
            return;
          }
          executeMove(chosen.pawnId, mySession);
        });
        return;
      }

      if (currentLegalMoves.length === 1) {
        ui.setStatus(roller.name + " rolled " + rollResult.value + tagStr);
        refreshView();
        wait(TIMINGS.autoPlayDelayMs, mySession).then(function (alive) {
          if (!alive) return;
          executeMove(currentLegalMoves[0].pawnId, mySession);
        });
        return;
      }

      isBusy = false;
      ui.setStatus(roller.name + " rolled " + rollResult.value + " — tap a glowing pawn");
      refreshView();
    });
  }

  function handlePawnPick(pawnId) {
    if (!state || isBusy) return;

    if (isTestMode && testPlaceMode) {
      var parts = pawnId.split("-");
      ui.els.testPlayerSelect.value = parts[0];
      ui.els.testPawnSelect.value = parts[1];
      ui.updateTestControls(
        forcedDiceValue,
        testPlaceMode,
        "Selected " + state.players[Number(parts[0])].name + " pawn " + (Number(parts[1]) + 1) + ". Click a board cell."
      );
      refreshView();
      return;
    }

    if (state.phase !== "await_move") return;
    var current = state.players[state.currentPlayerIndex];
    if (current.type !== "human") return;
    if (!currentLegalMoves.some(function (m) { return m.pawnId === pawnId; })) return;

    Sound.unlock();
    isBusy = true;
    executeMove(pawnId, sessionId);
  }

  function showFlyingScorePopups(moveResult) {
    var delay = 0;
    moveResult.scoreEvents.forEach(function (ev) {
      var currentDelay = delay;
      delay += TIMINGS.popupStaggerMs;

      schedule(function () {
        var origin;
        if (typeof ev.trackIndex === "number") {
          origin = board.getTrackScreenPoint(ev.trackIndex);
        } else if (ev.type === "finish") {
          origin = board.getScreenPoint(ev.playerIndex, BOARD.homeStep, 0);
        }
        if (!origin) {
          origin = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        }
        ui.flyScoreToBox(ev.label, ev.type, origin.x, origin.y, ev.playerIndex, function () {
          Sound.scoreTick();
        });
      }, currentDelay);
    });
  }

  function logMoveOutcome(moveResult) {
    var mover = state.players[moveResult.playerIndex];
    var msg;
    if (moveResult.leavesYard) {
      msg = mover.name + " rolled 6 and brought pawn " + (moveResult.pawnIndex + 1) + " out.";
    } else if (moveResult.reachesHome) {
      msg = mover.name + " rolled " + moveResult.roll + " and brought pawn " + (moveResult.pawnIndex + 1) + " home!";
    } else {
      msg = mover.name + " rolled " + moveResult.roll + " (pawn " + (moveResult.pawnIndex + 1) + " → " + moveResult.toStep + ").";
    }

    var kind = "";
    if (moveResult.kills.length > 0) {
      var kParts = moveResult.kills.map(function (k) {
        var vic = state.players[k.victimIndex];
        return vic.name + (k.wasLeaderKill ? " [leader +" + k.killPoints + "]" : " [+" + k.killPoints + "]");
      });
      msg += " Killed " + kParts.join(", ") + "!";
      kind = "kill";
    }

    if (moveResult.justFinished) {
      var ord = moveResult.finishPosition === 1 ? "1st" : moveResult.finishPosition === 2 ? "2nd" : "3rd";
      msg += " Finished " + ord + " (+" + moveResult.finishPoints + ")!";
      kind = "finish";
    } else if (moveResult.extraTurn) {
      msg += " Extra roll!";
    }

    ui.addLog(msg, kind);
  }

  function executeMove(pawnId, mySession) {
    if (!state || mySession !== sessionId) return;

    var playerIndex = state.currentPlayerIndex;
    var mover = state.players[playerIndex];
    var moveResult;
    try {
      moveResult = Engine.applyMove(state, pawnId);
    } catch (err) {
      isBusy = false;
      ui.setStatus("Move error: " + err.message);
      refreshView();
      return;
    }

    // Persist immediately after move (or clear on game over) so reload mid-animation never loses or repeats it
    if (moveResult.gameEnded) {
      clearSavedGame();
    } else {
      saveGame();
    }

    currentLegalMoves = [];
    board.render(state, [], { skipPositions: true });
    ui.renderPawnPicker(state, [], handlePawnPick, true);
    ui.renderPlayers(state, { isBusy: true });

    var chain = Promise.resolve(true);

    if (moveResult.leavesYard) {
      chain = chain.then(function (alive) {
        if (!alive) return false;
        Sound.exitYard();
        board.movePawnToStep(pawnId, playerIndex, moveResult.pawnIndex, 0, TIMINGS.yardExitMs, true);
        return wait(TIMINGS.yardExitMs, mySession);
      }).then(function (alive) {
        if (!alive) return false;
        board.movePawnToStep(pawnId, playerIndex, moveResult.pawnIndex, 0, 80, false);
        board.pulseRing(playerIndex, 0, moveResult.pawnIndex, PLAYERS[playerIndex].color);
        return wait(80, mySession);
      });
    } else {
      // Single continuous smooth glide per cell (zero mid-cell timer stutter!)
      moveResult.pathSteps.forEach(function (step, idx) {
        chain = chain.then(function (alive) {
          if (!alive) return false;
          Sound.hop(idx);
          board.movePawnToStep(pawnId, playerIndex, moveResult.pawnIndex, step, TIMINGS.stepHopMs, false, "cubic-bezier(0.22, 0.88, 0.32, 1)");
          return wait(TIMINGS.stepHopMs, mySession);
        });
      });
    }

    // Crisp beat after landing before kill effect or next turn
    chain = chain.then(function (alive) {
      if (!alive || !state) return false;
      return wait(TIMINGS.landPauseMs || 80, mySession);
    });

    chain.then(function (alive) {
      if (!alive || !state) return false;

      if (moveResult.kills.length > 0) {
        var anyLeader = moveResult.kills.some(function (k) { return k.wasLeaderKill; });
        var reaction = Sound.playKillReaction(moveResult.kills, anyLeader);
        if (reaction && reaction.text) {
          ui.showKillReactionPopup(reaction.text);
        }

        board.playKillBurst(moveResult.targetTrackIndex, anyLeader);
        moveResult.kills.forEach(function (k) {
          board.movePawnToStep(k.victimPawnId, k.victimIndex, k.victimPawnIndex, BOARD.yardStep, TIMINGS.killReturnMs, false, "cubic-bezier(0.22, 0.85, 0.3, 1)");
        });
      } else if (moveResult.reachesHome) {
        Sound.home();
        board.pulseRing(playerIndex, BOARD.homeStep, moveResult.pawnIndex, "#ffe46e");
      } else if (moveResult.safeLanding && !moveResult.leavesYard) {
        Sound.safe();
        board.pulseRing(playerIndex, moveResult.toStep, moveResult.pawnIndex, "#e6a516");
      }

      if (moveResult.justFinished) {
        Sound.finish();
      }

      ui.renderPlayers(state, {
        isBusy: true,
        animateCrown: true,
        onCrownTransfer: function () { Sound.crownTransfer(); }
      });
      showFlyingScorePopups(moveResult);
      logMoveOutcome(moveResult);

      // Unlock smoothly right after the victim lands back in its yard (popup finishes fading on top)
      var afterDelay = moveResult.kills.length > 0
        ? TIMINGS.killReturnMs + 60
        : moveResult.justFinished
          ? TIMINGS.finishPauseMs
          : moveResult.extraTurn
            ? TIMINGS.extraRollNoticeMs
            : TIMINGS.aiPostMoveMs;

      return wait(afterDelay, mySession);
    }).then(function (alive) {
      if (!alive || !state) return;

      board.render(state, [], { transitionMs: 110, selectedTestPawnId: selectedTestPawnId() });

      if (moveResult.gameEnded) {
        isBusy = false;
        var winner = state.players[Engine.getRankings(state)[0].playerIndex];
        ui.setStatus(winner.name + " wins!");
        ui.addLog("Game over! Winner: " + winner.name + "!", "finish");
        refreshView();
        schedule(function () {
          if (mySession !== sessionId) return;
          Sound.win();
          ui.showWinnerModal(state);
          syncUpdateBannerVisibility();
        }, TIMINGS.winScreenDelayMs);
        return;
      }

      isBusy = false;
      var next = state.players[state.currentPlayerIndex];
      if (moveResult.extraTurn) {
        if (moveResult.kills.length === 0 && !moveResult.reachesHome) {
          Sound.extraRoll();
        }
        ui.setStatus(mover.name + ": extra roll!");
      } else {
        ui.setStatus(next.type === "human" ? next.name + ": tap your die" : next.name + " rolling...");
      }

      refreshView();
      maybeScheduleAITurn();
    });
  }

  // ---------- Local-Only Test Mode (?test=1) ----------
  function handleTestCellClick(cell) {
    if (!isTestMode || !testPlaceMode || !state || isBusy) return;
    var target = ui.getSelectedTestTarget();
    var pIdx = target.playerIndex;
    var pawnIdx = target.pawnIndex;
    var player = state.players[pIdx];
    var newStep;

    if (cell.kind === "yard") {
      newStep = BOARD.yardStep;
    } else if (cell.kind === "home") {
      if (cell.playerIndex !== pIdx) {
        ui.updateTestControls(forcedDiceValue, testPlaceMode, "That home triangle belongs to " + state.players[cell.playerIndex].name + ".");
        return;
      }
      newStep = BOARD.homeStep;
    } else if (cell.kind === "home_col") {
      if (cell.playerIndex !== pIdx) {
        ui.updateTestControls(forcedDiceValue, testPlaceMode, "That home column belongs to " + state.players[cell.playerIndex].name + ".");
        return;
      }
      newStep = cell.step;
    } else if (cell.kind === "track") {
      var rel = (cell.trackIndex - player.startCell + BOARD.trackLength) % BOARD.trackLength;
      if (rel > BOARD.maxTrackStep) {
        ui.updateTestControls(forcedDiceValue, testPlaceMode, player.name + " skips track cell " + cell.trackIndex + ".");
        return;
      }
      newStep = rel;
    } else {
      return;
    }

    Engine.setPawnStep(state, pIdx, pawnIdx, newStep);
    if (state.phase === "await_move" && state.currentPlayerIndex === pIdx) {
      currentLegalMoves = Engine.getLegalMoves(state, pIdx, state.pendingRoll);
      if (currentLegalMoves.length === 0) {
        state.phase = "await_roll";
        state.pendingRoll = null;
      }
    }
    ui.updateTestControls(forcedDiceValue, testPlaceMode, "Moved " + player.name + " pawn " + (pawnIdx + 1) + " to step " + newStep + ".");
    refreshView({ transitionMs: 110, animateCrown: true });
  }

  if (isTestMode) {
    ui.initTestPanel({
      onSelectForcedDice: function (val) {
        forcedDiceValue = val;
        ui.updateTestControls(forcedDiceValue, testPlaceMode, val === null ? "Next roll uses normal rules." : "Next roll forced to " + val + " (one-shot).");
      },
      onTogglePlaceMode: function () {
        testPlaceMode = !testPlaceMode;
        ui.updateTestControls(
          forcedDiceValue,
          testPlaceMode,
          testPlaceMode ? "Close menu and click any board cell to place the selected pawn." : "Place mode off."
        );
        refreshView();
      },
      onSelectTestPawn: function () {
        refreshView();
      },
      onQuickStep: function (step) {
        if (!state) return;
        if (isBusy) {
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "Wait for animation to finish first.");
          return;
        }
        var t = ui.getSelectedTestTarget();
        Engine.setPawnStep(state, t.playerIndex, t.pawnIndex, step);
        if (state.phase === "await_move" && state.currentPlayerIndex === t.playerIndex) {
          currentLegalMoves = Engine.getLegalMoves(state, t.playerIndex, state.pendingRoll);
        }
        ui.updateTestControls(forcedDiceValue, testPlaceMode, "Placed " + state.players[t.playerIndex].name + " pawn " + (t.pawnIndex + 1) + " at step " + step + ".");
        refreshView({ transitionMs: 110 });
      },
      onSetTurn: function () {
        if (!state) return;
        if (isBusy) {
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "Wait for animation to finish first.");
          return;
        }
        var t = ui.getSelectedTestTarget();
        if (Engine.setCurrentPlayer(state, t.playerIndex)) {
          currentLegalMoves = [];
          ui.setStatus(state.players[t.playerIndex].name + ": tap your die");
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "Turn set to " + state.players[t.playerIndex].name + ".");
          refreshView();
        } else {
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "That player already finished.");
        }
      },
      onSetSixes: function (count) {
        if (!state) return;
        if (isBusy) {
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "Wait for animation to finish first.");
          return;
        }
        Engine.setConsecutiveSixes(state, count);
        ui.updateTestControls(forcedDiceValue, testPlaceMode, "Consecutive sixes set to " + count + ".");
        refreshView();
      },
      onSetPoints: function (pts) {
        if (!state) return;
        if (isBusy) {
          ui.updateTestControls(forcedDiceValue, testPlaceMode, "Wait for animation to finish first.");
          return;
        }
        var t = ui.getSelectedTestTarget();
        Engine.setPlayerPoints(state, t.playerIndex, pts);
        ui.updateTestControls(forcedDiceValue, testPlaceMode, state.players[t.playerIndex].name + " set to " + Math.max(0, Math.floor(pts || 0)) + " pts.");
        refreshView({ animateCrown: true });
      }
    });
  }

  // ---------- Wire Main & Menu Controls ----------
  ui.els.btnStart.addEventListener("click", function () {
    Sound.unlock();
    Sound.click();
    var configs = ui.getSeatConfigs();
    if (!configs) return;
    startNewGame(configs);
  });

  ui.els.btnSetupRules.addEventListener("click", function () {
    Sound.unlock();
    Sound.click();
    ui.openModal("rules-modal");
  });

  ui.els.btnMenu.addEventListener("click", function () {
    Sound.unlock();
    Sound.click();
    ui.openModal("menu-modal");
  });

  ui.els.menuRules.addEventListener("click", function () {
    Sound.click();
    ui.closeModal("menu-modal");
    ui.openModal("rules-modal");
  });

  ui.updateMuteButton(Sound.isMuted());
  ui.els.menuSound.addEventListener("click", function () {
    var muted = Sound.toggleMute();
    ui.updateMuteButton(muted);
  });

  ui.els.menuLog.addEventListener("click", function () {
    Sound.click();
    ui.closeModal("menu-modal");
    ui.openModal("log-modal");
  });

  ui.els.menuTest.addEventListener("click", function () {
    if (!isTestMode) return;
    Sound.click();
    ui.closeModal("menu-modal");
    ui.openModal("test-modal");
  });

  ui.els.menuRestart.addEventListener("click", function () {
    Sound.click();
    ui.closeModal("menu-modal");
    ui.openModal("restart-modal");
  });

  ui.els.btnConfirmRestart.addEventListener("click", function () {
    Sound.click();
    returnToSetup();
  });

  ui.els.btnPlayAgain.addEventListener("click", function () {
    Sound.click();
    if (lastSeatConfigs) startNewGame(lastSeatConfigs);
    else returnToSetup();
  });

  ui.els.btnWinnerSetup.addEventListener("click", function () {
    Sound.click();
    returnToSetup();
  });

  // Keyboard convenience on desktop
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== " " && ev.key !== "Enter") return;
    if (!state || isBusy || ui.isAnyModalOpen()) return;
    var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "select" || tag === "button" || tag === "textarea") return;
    if (state.phase === "await_roll" && state.players[state.currentPlayerIndex].type === "human") {
      ev.preventDefault();
      performRoll();
    }
  });

  // ---------- PWA Install Prompt + Service Worker (http/https ONLY) ----------
  var deferredInstallPrompt = null;
  var installBtn = document.getElementById("menu-install");

  window.addEventListener("beforeinstallprompt", function (ev) {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    if (installBtn) {
      installBtn.classList.remove("hidden");
    }
  });

  if (installBtn) {
    installBtn.addEventListener("click", function () {
      if (!deferredInstallPrompt) return;
      Sound.click();
      ui.closeModal("menu-modal");
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(function () {
        deferredInstallPrompt = null;
        installBtn.classList.add("hidden");
      }).catch(function () {
        deferredInstallPrompt = null;
      });
    });
  }

  window.addEventListener("appinstalled", function () {
    deferredInstallPrompt = null;
    if (installBtn) {
      installBtn.classList.add("hidden");
    }
  });

  // ---------- Version Display & Safe In-App Update Manager ----------
  ui.setVersionLabel(window.APP_VERSION || "local");

  var waitingWorker = null;
  var reloadingForUpdate = false;

  function canShowUpdateBannerNow() {
    var onSetup = !ui.els.setupScreen.classList.contains("hidden");
    var onWinner = !document.getElementById("winner-modal").classList.contains("hidden");
    return onSetup || onWinner;
  }

  function syncUpdateBannerVisibility() {
    ui.setUpdateBannerVisible(Boolean(waitingWorker) && canShowUpdateBannerNow());
  }

  function markUpdateReady(worker) {
    if (!worker) return;
    waitingWorker = worker;
    syncUpdateBannerVisibility();
  }

  if (ui.els.btnUpdateApp) {
    ui.els.btnUpdateApp.addEventListener("click", function () {
      if (!waitingWorker) return;
      Sound.click();
      ui.els.btnUpdateApp.disabled = true;
      ui.els.btnUpdateApp.textContent = "Updating...";
      try {
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
      } catch (err) {
        window.location.reload();
      }
    });
  }

  // Expose tiny local-only QA hook for testing update banner visibility in browser
  if (isTestMode) {
    window.__simulateUpdateReady = function () {
      waitingWorker = {
        postMessage: function () { window.location.reload(); }
      };
      syncUpdateBannerVisibility();
    };
  }

  if (
    "serviceWorker" in navigator &&
    (window.location.protocol === "https:" || window.location.protocol === "http:")
  ) {
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (reloadingForUpdate) return;
      reloadingForUpdate = true;
      window.location.reload();
    });

    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).then(function (reg) {
        // Already waiting from an earlier background download
        if (reg.waiting && navigator.serviceWorker.controller) {
          markUpdateReady(reg.waiting);
        }

        reg.addEventListener("updatefound", function () {
          var newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", function () {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              markUpdateReady(newWorker);
            }
          });
        });

        // Check immediately on app open
        reg.update().catch(function () {});

        // Check whenever returning to foreground
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            reg.update().catch(function () {});
          }
        });
      }).catch(function () {
        // Ignore registration errors on restricted origins
      });
    });
  }

  // Resume an in-progress saved game on reload (ignores corrupt/old/finished saves safely)
  var savedState = loadSavedGame();
  if (savedState) {
    resumeSavedGame(savedState);
  }
})();
