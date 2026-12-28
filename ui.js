(function (root) {
  "use strict";

  var Config = root.LudoConfig;
  var Engine = root.LudoEngine;
  var BOARD = Config.BOARD;
  var POINTS = Config.POINTS;
  var DICE = Config.DICE;
  var PLAYERS = Config.PLAYERS;

  var V7_HEX = ["#ff2038", "#00d455", "#ffd900", "#149cff"];
  var FACE_PIPS = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8]
  };

  function prefersReducedMotion() {
    try {
      return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (err) {
      return false;
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ordinal(n) {
    if (n === 1) return "1st";
    if (n === 2) return "2nd";
    if (n === 3) return "3rd";
    return n + "th";
  }

  function buildRulesHtml() {
    var boostSixPct = Math.round(DICE.boostSixProb * 100);
    var homeTable = POINTS.homeIncomeTable;
    var homeTableText = homeTable.map(function (pts, n) {
      return n + "→" + pts;
    }).join(", ");
    return (
      "<h3>Board &amp; Players</h3>" +
      "<ul>" +
      "<li>4 seats clockwise: Red, Green, Yellow, Blue (all 4 Human by default; AI optional).</li>" +
      "<li>Tap the dice box in your player panel to roll.</li>" +
      "<li>Path: start cell (0), 52-cell track (0–50), home column (51–55), home (56).</li>" +
      "</ul>" +
      "<h3>Movement</h3>" +
      "<ul>" +
      "<li>Roll a <strong>6</strong> to leave the yard.</li>" +
      "<li>An <strong>exact roll</strong> is required to reach home (56).</li>" +
      "<li><strong>Safe cells:</strong> all 4 start cells, all 4 star cells, and home columns.</li>" +
      "<li><strong>No blocking:</strong> pawns may pass or share any cell.</li>" +
      "<li>Landing on a non-safe cell with opponents sends <strong>all</strong> of them to their yards (1 kill each).</li>" +
      "<li><strong>Extra roll (non-stacking):</strong> for a 6, a kill, or reaching home. A 6 grants an extra roll even with no legal move.</li>" +
      "<li>If only 1 legal move exists, it plays automatically.</li>" +
      "</ul>" +
      "<h3>Dice Odds (Fair for Everyone)</h3>" +
      "<ul>" +
      "<li>Normally 1–6 each have probability 1/6.</li>" +
      "<li><strong>Start boost:</strong> with ≥1 pawn in yard and <strong>0–1 pawn on track (0–50)</strong>, 6 is <strong>" + boostSixPct + "%</strong> (50% after 5 dry rolls, 100% after 7). Home-lane and finished pawns don't count as on track.</li>" +
      "<li><strong>Yard help:</strong> with ≥1 pawn in yard and 2+ pawns on track (0–50), long dry spells bump 6 odds to 30% (6 dry), 50% (9 dry), and 100% (12 dry). Resets on every 6.</li>" +
      "<li><strong>All out of yard:</strong> fair 1/6 die.</li>" +
      "<li><strong>No third six:</strong> after two 6s in a row, the next roll is 1–5 only (equally likely). Any non-6 resets the count.</li>" +
      "</ul>" +
      "<h3>Scoring &amp; Leader</h3>" +
      "<ul>" +
      "<li><strong>Kill:</strong> +" + POINTS.killNormal + " (or <strong>+" + POINTS.killLeader + "</strong> if victim is sole leader &gt; 0, checked right before each kill).</li>" +
      "<li><strong>Home income:</strong> for every killed pawn, every player <em>except the victim's owner</em> gets points by pawns at home (step 56): <strong>" + homeTableText + "</strong> (killer and finished players included; home-lane pawns don't count).</li>" +
      "<li><strong>Finish points:</strong> 1st +" + POINTS.finish[0] + ", 2nd +" + POINTS.finish[1] + ", 3rd +" + POINTS.finish[2] + ", 4th +" + POINTS.finish[3] + ".</li>" +
      "<li>Game ends when <strong>3 players</strong> finish. Winner: highest points → kills → finish position.</li>" +
      "</ul>"
    );
  }

  function createUI(options) {
    options = options || {};
    var onDieClick = options.onDieClick || function () {};

    var els = {
      appShell: document.getElementById("app-shell"),
      setupScreen: document.getElementById("setup-screen"),
      gameScreen: document.getElementById("game-screen"),
      seatList: document.getElementById("seat-list"),
      setupError: document.getElementById("setup-error"),
      btnStart: document.getElementById("btn-start"),
      btnSetupRules: document.getElementById("btn-setup-rules"),
      btnMenu: document.getElementById("btn-menu"),
      menuRules: document.getElementById("menu-rules"),
      menuSound: document.getElementById("menu-sound"),
      menuLog: document.getElementById("menu-log"),
      menuTest: document.getElementById("menu-test"),
      menuRestart: document.getElementById("menu-restart"),
      menuVersion: document.getElementById("menu-version"),
      updateBanner: document.getElementById("update-banner"),
      btnUpdateApp: document.getElementById("btn-update-app"),
      btnConfirmRestart: document.getElementById("btn-confirm-restart"),
      boardWrap: document.getElementById("board-wrap"),
      statusLine: document.getElementById("status-line"),
      pawnPicker: document.getElementById("pawn-picker"),
      logList: document.getElementById("log-list"),
      popupLayer: document.getElementById("popup-layer"),
      confettiCanvas: document.getElementById("confetti-canvas"),
      rulesContent: document.getElementById("rules-content"),
      winnerTitle: document.getElementById("winner-title"),
      winnerSubtitle: document.getElementById("winner-subtitle"),
      winnerTableWrap: document.getElementById("winner-table-wrap"),
      winnerTieNote: document.getElementById("winner-tie-note"),
      btnPlayAgain: document.getElementById("btn-play-again"),
      btnWinnerSetup: document.getElementById("btn-winner-setup"),
      // Local test mode
      testForcedBadge: document.getElementById("test-forced-badge"),
      testDiceButtons: document.getElementById("test-dice-buttons"),
      testPlayerSelect: document.getElementById("test-player-select"),
      testPawnSelect: document.getElementById("test-pawn-select"),
      testPlaceToggle: document.getElementById("test-place-toggle"),
      testSetTurn: document.getElementById("test-set-turn"),
      testResetSixes: document.getElementById("test-reset-sixes"),
      testTwoSixes: document.getElementById("test-two-sixes"),
      testPointsInput: document.getElementById("test-points-input"),
      testSetPoints: document.getElementById("test-set-points"),
      testHint: document.getElementById("test-hint")
    };

    var playerBoxEls = [
      document.getElementById("pbox-0"),
      document.getElementById("pbox-1"),
      document.getElementById("pbox-2"),
      document.getElementById("pbox-3")
    ];

    // Single flat colored dice element moved into the active player's .slot-btn
    var dieBtn = document.createElement("button");
    dieBtn.type = "button";
    dieBtn.className = "slot-btn";
    dieBtn.setAttribute("aria-label", "Roll dice");
    var dieFaceEl = document.createElement("div");
    dieFaceEl.className = "die";
    dieBtn.appendChild(dieFaceEl);
    dieBtn.addEventListener("click", onDieClick);

    var lastDieValue = 1;
    var lastKnownLeaderId = null;
    var confettiRaf = null;
    var rollTickTimer = null;

    els.rulesContent.innerHTML = buildRulesHtml();

    // Persistent fixed panel structure (no layout shift between turns)
    var boxRefs = playerBoxEls.map(function (box) {
      box.innerHTML =
        '<div class="info">' +
          '<div class="nm-row">' +
            '<span class="crown-ico"></span>' +
            '<span class="nm"></span>' +
            '<span class="rank-pill hidden"></span>' +
          "</div>" +
          '<div class="st">⭐0 ⚔0</div>' +
          '<div class="meta-strip"></div>' +
        "</div>" +
        '<div class="slot"></div>';
      return {
        box: box,
        crown: box.querySelector(".crown-ico"),
        name: box.querySelector(".nm"),
        rank: box.querySelector(".rank-pill"),
        stat: box.querySelector(".st"),
        meta: box.querySelector(".meta-strip"),
        slot: box.querySelector(".slot")
      };
    });

    // All 4 seats default to Human per ui prompt.md (Computer/AI stays selectable)
    var seatDraft = PLAYERS.map(function (meta) {
      return { name: meta.defaultName, type: "human" };
    });

    function renderSetupSeats() {
      els.seatList.innerHTML = "";
      var humanCount = 0;

      seatDraft.forEach(function (seat, idx) {
        if (seat.type === "human") humanCount += 1;
        var meta = PLAYERS[idx];
        var row = document.createElement("div");
        row.className = "seat-row";
        row.style.setProperty("--c", V7_HEX[idx]);

        var dot = document.createElement("span");
        dot.className = "seat-dot";
        dot.style.background = V7_HEX[idx];

        var input = document.createElement("input");
        input.type = "text";
        input.className = "seat-name-input";
        input.value = seat.name;
        input.maxLength = 16;
        input.setAttribute("aria-label", meta.label + " player name");
        input.placeholder = meta.defaultName;
        input.addEventListener("input", function () {
          seatDraft[idx].name = input.value;
        });

        var toggle = document.createElement("div");
        toggle.className = "seat-type-toggle";

        var humanBtn = document.createElement("button");
        humanBtn.type = "button";
        humanBtn.className = "type-btn" + (seat.type === "human" ? " is-active" : "");
        humanBtn.textContent = "Human";
        humanBtn.setAttribute("aria-pressed", String(seat.type === "human"));
        humanBtn.addEventListener("click", function () {
          seatDraft[idx].type = "human";
          hideSetupError();
          renderSetupSeats();
        });

        var aiBtn = document.createElement("button");
        aiBtn.type = "button";
        aiBtn.className = "type-btn" + (seat.type === "computer" ? " is-active" : "");
        aiBtn.textContent = "AI";
        aiBtn.setAttribute("aria-pressed", String(seat.type === "computer"));
        aiBtn.addEventListener("click", function () {
          seatDraft[idx].type = "computer";
          renderSetupSeats();
        });

        toggle.appendChild(humanBtn);
        toggle.appendChild(aiBtn);
        row.appendChild(dot);
        row.appendChild(input);
        row.appendChild(toggle);
        els.seatList.appendChild(row);
      });

      if (humanCount === 0) showSetupError("Please set at least one seat to Human.");
      else hideSetupError();
    }

    function showSetupError(msg) {
      els.setupError.textContent = msg;
      els.setupError.classList.remove("hidden");
    }

    function hideSetupError() {
      els.setupError.textContent = "";
      els.setupError.classList.add("hidden");
    }

    function getSeatConfigs() {
      var configs = seatDraft.map(function (s, idx) {
        return {
          name: (s.name || "").trim() || PLAYERS[idx].defaultName,
          type: s.type
        };
      });
      if (!configs.some(function (c) { return c.type === "human"; })) {
        showSetupError("Please set at least one seat to Human.");
        return null;
      }
      return configs;
    }

    function showScreen(name) {
      var isGame = name === "game";
      els.appShell.classList.toggle("is-game", isGame);
      els.setupScreen.classList.toggle("hidden", isGame);
      els.gameScreen.classList.toggle("hidden", !isGame);
      els.menuRestart.classList.toggle("hidden", !isGame);
      els.menuLog.classList.toggle("hidden", !isGame);
      if (!isGame) {
        stopConfetti();
        stopDieRollTick();
        lastKnownLeaderId = null;
      }
      try {
        window.scrollTo(0, 0);
      } catch (err) {
        // Ignore
      }
    }

    function updateMuteButton(isMuted) {
      els.menuSound.setAttribute("aria-pressed", String(isMuted));
      els.menuSound.textContent = isMuted ? "Sound: Off" : "Sound: On";
    }

    function drawDiePips(n) {
      var active = FACE_PIPS[n] || FACE_PIPS[1];
      var html = "";
      for (var i = 0; i < 9; i++) {
        html += active.indexOf(i) !== -1 ? "<i></i>" : "<span></span>";
      }
      dieFaceEl.innerHTML = html;
    }

    function stopDieRollTick() {
      if (rollTickTimer !== null) {
        clearInterval(rollTickTimer);
        rollTickTimer = null;
      }
      dieFaceEl.classList.remove("is-rolling");
    }

    function setDieFace(value, rolling) {
      var face = value && value >= 1 && value <= 6 ? value : lastDieValue;
      lastDieValue = face;
      stopDieRollTick();

      if (rolling && !prefersReducedMotion()) {
        dieFaceEl.classList.add("is-rolling");
        drawDiePips(1 + Math.floor(Math.random() * 6));
        rollTickTimer = setInterval(function () {
          drawDiePips(1 + Math.floor(Math.random() * 6));
        }, 70);
      } else {
        drawDiePips(face);
      }
    }

    function renderPlayers(state, options) {
      options = options || {};
      var leaderId = Engine.getLeaderId(state);

      if (
        options.animateCrown &&
        !prefersReducedMotion() &&
        lastKnownLeaderId !== null &&
        leaderId !== null &&
        lastKnownLeaderId !== leaderId
      ) {
        animateCrownTransfer(lastKnownLeaderId, leaderId);
        if (options.onCrownTransfer) options.onCrownTransfer();
      }
      lastKnownLeaderId = leaderId;

      state.players.forEach(function (player, idx) {
        var ref = boxRefs[idx];
        var isCurrent = state.phase !== "game_over" && state.currentPlayerIndex === idx;
        var isLeader = leaderId === idx;

        ref.box.classList.toggle("on", isCurrent);
        ref.box.classList.toggle("is-finished", player.finished);
        ref.crown.textContent = isLeader ? "👑" : "";
        ref.name.textContent = player.name;
        ref.name.title = player.name;

        if (player.finished && player.finishPosition) {
          ref.rank.textContent = ordinal(player.finishPosition);
          ref.rank.classList.remove("hidden");
        } else {
          ref.rank.textContent = "";
          ref.rank.classList.add("hidden");
        }

        // Exact v7 stat display: points + kills only (NO home count!)
        ref.stat.textContent = "⭐" + player.points + " ⚔" + player.kills;

        if (isCurrent) {
          if (dieBtn.parentNode !== ref.slot) {
            ref.slot.innerHTML = "";
            ref.slot.appendChild(dieBtn);
          }
          var canRoll = state.phase === "await_roll" && player.type === "human" && !options.isBusy;
          dieBtn.disabled = !canRoll;
          dieBtn.classList.toggle("is-ready", canRoll);
          dieBtn.setAttribute("aria-label", canRoll ? "Roll dice for " + player.name : player.name + " dice");

          var sixBlocked = Engine.isSixBlocked(state);
          var odds = Engine.getDiceOdds(state, idx);
          var sixPct = Math.round(odds[5] * 100);
          var boostActive = !sixBlocked && odds[5] > (1 / 6) + 0.005;
          var metaHtml = "";
          if (boostActive) {
            metaHtml += '<span class="tag-mini is-boost">6:' + sixPct + "%</span>";
          }
          if (state.consecutiveSixes > 0 || sixBlocked) {
            metaHtml +=
              '<span class="six-dots" title="Consecutive sixes">' +
              '<span class="six-dot' + (state.consecutiveSixes >= 1 ? " is-on" : "") + '"></span>' +
              '<span class="six-dot' + (state.consecutiveSixes >= 2 ? " is-on" : "") + '"></span>' +
              "</span>";
          }
          if (sixBlocked) {
            metaHtml += '<span class="tag-mini">1–5</span>';
          }
          ref.meta.innerHTML = metaHtml;
        } else {
          if (dieBtn.parentNode === ref.slot) {
            ref.slot.removeChild(dieBtn);
          }
          ref.meta.innerHTML = player.type === "computer"
            ? '<span class="tag-mini">AI</span>'
            : "";
        }
      });
    }

    function pulseScoreBox(playerIndex) {
      var ref = boxRefs[playerIndex];
      if (!ref) return;
      ref.box.classList.remove("is-score-pulse");
      void ref.box.offsetWidth;
      ref.box.classList.add("is-score-pulse");
    }

    function getPlayerBoxCenter(playerIndex) {
      var ref = boxRefs[playerIndex];
      if (!ref) return { x: window.innerWidth / 2, y: 120 };
      var r = ref.box.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }

    function getCrownCenter(playerIndex) {
      var ref = boxRefs[playerIndex];
      if (!ref) return getPlayerBoxCenter(playerIndex);
      var r = ref.crown.getBoundingClientRect();
      if (r.width === 0) return getPlayerBoxCenter(playerIndex);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }

    function flyScoreToBox(text, kind, fromX, fromY, targetPlayerIndex, onArrive) {
      var dest = getPlayerBoxCenter(targetPlayerIndex);
      var el = document.createElement("div");
      el.className = "fly-score is-" + kind;
      el.textContent = text;
      els.popupLayer.appendChild(el);

      if (prefersReducedMotion()) {
        el.style.transform = "translate(" + dest.x + "px, " + dest.y + "px) translate(-50%, -50%)";
        setTimeout(function () {
          pulseScoreBox(targetPlayerIndex);
          if (onArrive) onArrive();
          if (el.parentNode) el.parentNode.removeChild(el);
        }, 550);
        return;
      }

      var duration = 620;
      var start = performance.now();
      var ctrlX = (fromX + dest.x) / 2;
      var ctrlY = Math.min(fromY, dest.y) - 48;

      function frame(now) {
        var t = Math.min(1, (now - start) / duration);
        var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        var inv = 1 - e;
        var x = inv * inv * fromX + 2 * inv * e * ctrlX + e * e * dest.x;
        var y = inv * inv * fromY + 2 * inv * e * ctrlY + e * e * dest.y;
        var scale = t < 0.25 ? 0.7 + (t / 0.25) * 0.45 : t > 0.8 ? 1.15 - ((t - 0.8) / 0.2) * 0.45 : 1.15;
        var opacity = t > 0.85 ? 1 - (t - 0.85) / 0.15 : 1;

        el.style.transform =
          "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px) translate(-50%, -50%) scale(" + scale.toFixed(2) + ")";
        el.style.opacity = opacity.toFixed(2);

        if (t < 1) requestAnimationFrame(frame);
        else {
          if (el.parentNode) el.parentNode.removeChild(el);
          pulseScoreBox(targetPlayerIndex);
          if (onArrive) onArrive();
        }
      }
      requestAnimationFrame(frame);
    }

    function animateCrownTransfer(fromIdx, toIdx) {
      var fromPt = getCrownCenter(fromIdx);
      var toPt = getCrownCenter(toIdx);
      var el = document.createElement("div");
      el.className = "fly-crown";
      el.textContent = "👑";
      els.popupLayer.appendChild(el);

      var duration = 500;
      var start = performance.now();
      var midX = (fromPt.x + toPt.x) / 2;
      var midY = Math.min(fromPt.y, toPt.y) - 36;

      function step(now) {
        var t = Math.min(1, (now - start) / duration);
        var e = 1 - Math.pow(1 - t, 3);
        var inv = 1 - e;
        var x = inv * inv * fromPt.x + 2 * inv * e * midX + e * e * toPt.x;
        var y = inv * inv * fromPt.y + 2 * inv * e * midY + e * e * toPt.y;
        var scale = 1 + Math.sin(t * Math.PI) * 0.7;
        el.style.transform =
          "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px) translate(-50%, -50%) scale(" + scale.toFixed(2) + ")";
        if (t < 1) requestAnimationFrame(step);
        else if (el.parentNode) el.parentNode.removeChild(el);
      }
      requestAnimationFrame(step);
    }

    function showKillReactionPopup(text) {
      if (!text) return;
      var el = document.createElement("div");
      el.className = "kill-reaction-popup";
      el.textContent = text;
      els.popupLayer.appendChild(el);
      var dur = (Config.TIMINGS && Config.TIMINGS.killPopupDurationMs) || 1500;
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, dur + 80);
    }

    function setVersionLabel(version) {
      if (els.menuVersion) {
        els.menuVersion.textContent = "Version: " + (version || "local");
      }
    }

    function setUpdateBannerVisible(visible) {
      if (els.updateBanner) {
        els.updateBanner.classList.toggle("hidden", !visible);
      }
    }

    function setStatus(text) {
      els.statusLine.textContent = text || "";
    }

    function renderPawnPicker() {
      // No popup picker: user taps directly on whichever movable pawn they want to move.
      if (els.pawnPicker) {
        els.pawnPicker.innerHTML = "";
        els.pawnPicker.classList.add("hidden");
      }
    }

    function clearLog() {
      els.logList.innerHTML = "";
    }

    function addLog(text, kind) {
      var li = document.createElement("li");
      li.className = "log-item" + (kind ? " is-" + kind : "");
      li.textContent = text;
      els.logList.insertBefore(li, els.logList.firstChild);
      while (els.logList.children.length > 20) {
        els.logList.removeChild(els.logList.lastChild);
      }
    }

    function startConfetti() {
      if (prefersReducedMotion()) return;
      var canvas = els.confettiCanvas;
      var ctx = canvas.getContext && canvas.getContext("2d");
      if (!ctx) return;

      stopConfetti();
      canvas.classList.remove("hidden");
      var w = (canvas.width = window.innerWidth);
      var h = (canvas.height = window.innerHeight);
      var colors = ["#ffe11f", "#ff2038", "#00d455", "#149cff", "#ffd900", "#ffffff"];
      var pieces = [];
      for (var i = 0; i < 85; i++) {
        pieces.push({
          x: Math.random() * w,
          y: -20 - Math.random() * h * 0.5,
          vx: (Math.random() - 0.5) * 2.2,
          vy: 2.5 + Math.random() * 3.5,
          size: 6 + Math.random() * 7,
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.16,
          color: colors[i % colors.length]
        });
      }

      var started = performance.now();
      function draw(now) {
        ctx.clearRect(0, 0, w, h);
        var alive = 0;
        for (var i = 0; i < pieces.length; i++) {
          var p = pieces[i];
          p.x += p.vx + Math.sin(now / 260 + i) * 0.5;
          p.y += p.vy;
          p.rot += p.vr;
          if (p.y < h + 20) alive += 1;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
          ctx.restore();
        }
        if (alive > 0 && now - started < 5200) confettiRaf = requestAnimationFrame(draw);
        else stopConfetti();
      }
      confettiRaf = requestAnimationFrame(draw);
    }

    function stopConfetti() {
      if (confettiRaf !== null) {
        cancelAnimationFrame(confettiRaf);
        confettiRaf = null;
      }
      els.confettiCanvas.classList.add("hidden");
    }

    function openModal(id) {
      var modal = document.getElementById(id);
      if (modal) modal.classList.remove("hidden");
      if (id === "menu-modal") els.btnMenu.setAttribute("aria-expanded", "true");
    }

    function closeModal(id) {
      var modal = document.getElementById(id);
      if (modal) modal.classList.add("hidden");
      if (id === "menu-modal") els.btnMenu.setAttribute("aria-expanded", "false");
      if (id === "winner-modal") stopConfetti();
    }

    function closeAllModals() {
      ["menu-modal", "rules-modal", "log-modal", "restart-modal", "test-modal", "winner-modal"].forEach(closeModal);
    }

    function isAnyModalOpen() {
      return ["menu-modal", "rules-modal", "log-modal", "restart-modal", "test-modal", "winner-modal"].some(function (id) {
        var el = document.getElementById(id);
        return el && !el.classList.contains("hidden");
      });
    }

    function showWinnerModal(state) {
      var rankings = Engine.getRankings(state);
      var winner = rankings[0];
      var hasTestAdj = rankings.some(function (r) { return r.testAdjustment !== 0; });

      els.winnerTitle.textContent = winner.name + " Wins!";
      els.winnerSubtitle.textContent =
        "⭐" + winner.points + " pts · ⚔" + winner.kills + " kills · " +
        (winner.finishPosition ? ordinal(winner.finishPosition) + " place" : "Unfinished");

      var rowsHtml = rankings.map(function (r) {
        var finLabel = r.finishPosition ? ordinal(r.finishPosition) + " (+" + r.finishPoints + ")" : "4th";
        return (
          '<tr class="' + (r.rank === 1 ? "is-winner" : "") + '">' +
            "<td>" + r.rank + "</td>" +
            '<td><div class="ranking-name-cell"><span class="ranking-dot" style="background:' + V7_HEX[r.playerIndex] + '"></span>' + escapeHtml(r.name) + "</div></td>" +
            "<td>" + r.kills + "</td>" +
            "<td>" + r.killPoints + "</td>" +
            "<td>" + r.homePoints + "</td>" +
            "<td>" + finLabel + "</td>" +
            (hasTestAdj ? "<td>" + (r.testAdjustment >= 0 ? "+" : "") + r.testAdjustment + "</td>" : "") +
            "<td><strong>" + r.points + "</strong></td>" +
          "</tr>"
        );
      }).join("");

      els.winnerTableWrap.innerHTML =
        '<table class="ranking-table">' +
          "<thead><tr>" +
            "<th>#</th><th>Player</th><th>K</th><th>Kill</th><th>Home</th><th>Fin</th>" +
            (hasTestAdj ? "<th>Adj</th>" : "") +
            "<th>Total</th>" +
          "</tr></thead>" +
          "<tbody>" + rowsHtml + "</tbody>" +
        "</table>";

      els.winnerTieNote.textContent = "Tie-breakers: points → kills → finish position.";
      openModal("winner-modal");
      startConfetti();
    }

    function initTestPanel(handlers) {
      els.menuTest.classList.remove("hidden");
      els.testDiceButtons.innerHTML = "";
      [null, 1, 2, 3, 4, 5, 6].forEach(function (val) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "test-btn" + (val === null ? " is-active" : "");
        btn.setAttribute("data-dice-val", val === null ? "auto" : String(val));
        btn.textContent = val === null ? "Auto" : String(val);
        btn.addEventListener("click", function () {
          handlers.onSelectForcedDice(val);
        });
        els.testDiceButtons.appendChild(btn);
      });

      els.testPlaceToggle.addEventListener("click", handlers.onTogglePlaceMode);
      els.testPlayerSelect.addEventListener("change", handlers.onSelectTestPawn);
      els.testPawnSelect.addEventListener("change", handlers.onSelectTestPawn);

      document.querySelectorAll("[data-quick-step]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          handlers.onQuickStep(Number(btn.getAttribute("data-quick-step")));
        });
      });

      els.testSetTurn.addEventListener("click", handlers.onSetTurn);
      els.testResetSixes.addEventListener("click", function () { handlers.onSetSixes(0); });
      els.testTwoSixes.addEventListener("click", function () { handlers.onSetSixes(2); });
      els.testSetPoints.addEventListener("click", function () {
        handlers.onSetPoints(Number(els.testPointsInput.value));
      });
    }

    function syncTestPlayers(players) {
      if (els.menuTest.classList.contains("hidden")) return;
      var prev = els.testPlayerSelect.value;
      els.testPlayerSelect.innerHTML = "";
      players.forEach(function (pl, idx) {
        var opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = pl.name + " (" + PLAYERS[idx].label + ")";
        els.testPlayerSelect.appendChild(opt);
      });
      if (prev && Number(prev) < players.length) els.testPlayerSelect.value = prev;
    }

    function updateTestControls(forcedValue, placeMode, hintText) {
      if (els.menuTest.classList.contains("hidden")) return;
      els.testForcedBadge.textContent = forcedValue === null ? "Auto" : "Forced: " + forcedValue;
      els.testDiceButtons.querySelectorAll("[data-dice-val]").forEach(function (b) {
        var attr = b.getAttribute("data-dice-val");
        var active = (forcedValue === null && attr === "auto") || (forcedValue !== null && Number(attr) === forcedValue);
        b.classList.toggle("is-active", active);
      });
      els.testPlaceToggle.textContent = placeMode ? "Place on click: ON" : "Place on click: OFF";
      els.testPlaceToggle.classList.toggle("is-active", placeMode);
      els.boardWrap.classList.toggle("test-placing-mode", placeMode);
      if (typeof hintText === "string") els.testHint.textContent = hintText;
    }

    function getSelectedTestTarget() {
      return {
        playerIndex: Number(els.testPlayerSelect.value) || 0,
        pawnIndex: Number(els.testPawnSelect.value) || 0
      };
    }

    document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeModal(btn.getAttribute("data-close-modal"));
      });
    });

    document.querySelectorAll(".modal-backdrop").forEach(function (backdrop) {
      backdrop.addEventListener("click", function (ev) {
        if (ev.target === backdrop && backdrop.id !== "winner-modal") closeModal(backdrop.id);
      });
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        ["menu-modal", "rules-modal", "log-modal", "restart-modal", "test-modal"].forEach(closeModal);
      }
    });

    renderSetupSeats();
    drawDiePips(1);

    return {
      els: els,
      getSeatConfigs: getSeatConfigs,
      showScreen: showScreen,
      updateMuteButton: updateMuteButton,
      setDieFace: setDieFace,
      renderPlayers: renderPlayers,
      flyScoreToBox: flyScoreToBox,
      showKillReactionPopup: showKillReactionPopup,
      setVersionLabel: setVersionLabel,
      setUpdateBannerVisible: setUpdateBannerVisible,
      pulseScoreBox: pulseScoreBox,
      setStatus: setStatus,
      renderPawnPicker: renderPawnPicker,
      clearLog: clearLog,
      addLog: addLog,
      openModal: openModal,
      closeModal: closeModal,
      closeAllModals: closeAllModals,
      isAnyModalOpen: isAnyModalOpen,
      showWinnerModal: showWinnerModal,
      initTestPanel: initTestPanel,
      syncTestPlayers: syncTestPlayers,
      updateTestControls: updateTestControls,
      getSelectedTestTarget: getSelectedTestTarget
    };
  }

  root.LudoUI = {
    createUI: createUI
  };
})(typeof window !== "undefined" ? window : globalThis);
