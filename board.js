(function (root) {
  "use strict";

  var Config = root.LudoConfig;
  var BOARD = Config.BOARD;
  var PLAYERS = Config.PLAYERS;
  var SVG_NS = "http://www.w3.org/2000/svg";
  var CELL = BOARD.cellSize; // 100 units per cell in 1500x1500 viewBox

  /**
   * Bright v7 reference palette:
   * Red #ff2038/#d10018, Green #00d455/#00963c, Yellow #ffd900/#e0a400, Blue #149cff/#0064d6
   */
  var V7_COLORS = [
    ["#ff2038", "#d10018", "#9e0012"],
    ["#00d455", "#00963c", "#006929"],
    ["#ffd900", "#e0a400", "#a87400"],
    ["#149cff", "#0064d6", "#00469e"]
  ];

  var TRACK_COORDS = [
    [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
    [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
    [0, 7],
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
    [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
    [7, 14],
    [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
    [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
    [14, 7],
    [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
    [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
    [7, 0],
    [6, 0]
  ];

  var HOME_COL_COORDS = [
    [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
    [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
    [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
    [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]]
  ];

  // Exact v7 slot centers inside each 600x600 yard
  var YARD_SLOT_OFFSETS = [
    [2.1, 2.1],
    [2.1, 3.9],
    [3.9, 2.1],
    [3.9, 3.9]
  ];

  var HOME_TRIANGLE_CLUSTERS = [
    [[636, 704], [636, 796], [674, 730], [674, 770]], // Red left
    [[704, 636], [796, 636], [730, 674], [770, 674]], // Green top
    [[864, 704], [864, 796], [826, 730], [826, 770]], // Yellow right
    [[704, 864], [796, 864], [730, 826], [770, 826]]  // Blue bottom
  ];

  function createEl(tag, attrs, parent) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    if (parent) parent.appendChild(el);
    return el;
  }

  function getCellCenterFromGrid(row, col) {
    return { x: col * CELL + CELL / 2, y: row * CELL + CELL / 2 };
  }

  function getStepPoint(playerIndex, step, pawnIndex) {
    if (step === BOARD.yardStep) {
      var origin = PLAYERS[playerIndex].yardOrigin;
      var off = YARD_SLOT_OFFSETS[pawnIndex || 0];
      return {
        x: (origin[1] + off[1]) * CELL,
        y: (origin[0] + off[0]) * CELL
      };
    }
    if (step === BOARD.homeStep) {
      var pt = HOME_TRIANGLE_CLUSTERS[playerIndex][pawnIndex || 0];
      return { x: pt[0], y: pt[1] };
    }
    if (step >= BOARD.homeColumnStart && step <= BOARD.homeColumnEnd) {
      var hc = HOME_COL_COORDS[playerIndex][step - BOARD.homeColumnStart];
      return getCellCenterFromGrid(hc[0], hc[1]);
    }
    var trackIdx = (PLAYERS[playerIndex].startCell + step) % BOARD.trackLength;
    var tc = TRACK_COORDS[trackIdx];
    return getCellCenterFromGrid(tc[0], tc[1]);
  }

  function getStackLayout(count, slotIdx) {
    if (count <= 1) return { dx: 0, dy: 0, scale: 1 };
    if (count === 2) {
      // Clear side-by-side separation so each pawn is unmistakable and easy to tap
      var two = [[-28, 2], [28, 2]];
      return { dx: two[slotIdx][0], dy: two[slotIdx][1], scale: 0.72 };
    }
    if (count === 3) {
      var three = [[0, -24], [-28, 18], [28, 18]];
      return { dx: three[slotIdx][0], dy: three[slotIdx][1], scale: 0.64 };
    }
    if (count === 4) {
      var four = [[-27, -20], [27, -20], [-27, 22], [27, 22]];
      return { dx: four[slotIdx][0], dy: four[slotIdx][1], scale: 0.58 };
    }
    var angle = (Math.PI * 2 * slotIdx) / count - Math.PI / 2;
    var radius = Math.min(36, 28 + count * 1.4);
    return {
      dx: Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius,
      scale: Math.max(0.48, 0.66 - count * 0.025)
    };
  }

  function createBoard(container, callbacks) {
    callbacks = callbacks || {};
    var onPawnClick = callbacks.onPawnClick || function () {};
    var onCellClick = callbacks.onCellClick || null;

    var svg = createEl("svg", {
      viewBox: "0 0 1500 1500",
      class: "ludo-svg",
      "shape-rendering": "geometricPrecision",
      role: "img",
      "aria-label": "15 by 15 Bounty Ludo board"
    });

    var defs = createEl("defs", {}, svg);

    // Sharp, vivid 3D glossy pin gradients (no muddy white blowout at edges)
    V7_COLORS.forEach(function (pair, i) {
      var pg = createEl("radialGradient", { id: "pin-dome-" + i, cx: "36%", cy: "28%", r: "68%" }, defs);
      createEl("stop", { offset: "0%", "stop-color": pair[0] }, pg);
      createEl("stop", { offset: "58%", "stop-color": pair[0] }, pg);
      createEl("stop", { offset: "86%", "stop-color": pair[1] }, pg);
      createEl("stop", { offset: "100%", "stop-color": pair[2] }, pg);

      var sg = createEl("linearGradient", { id: "pin-skirt-" + i, x1: "0", y1: "0", x2: "1", y2: "0" }, defs);
      createEl("stop", { offset: "0%", "stop-color": pair[2] }, sg);
      createEl("stop", { offset: "34%", "stop-color": pair[0] }, sg);
      createEl("stop", { offset: "68%", "stop-color": pair[1] }, sg);
      createEl("stop", { offset: "100%", "stop-color": pair[2] }, sg);
    });

    // Clean bright white board background
    createEl("rect", { x: 0, y: 0, width: 1500, height: 1500, fill: "#ffffff" }, svg);

    var boardLayer = createEl("g", { class: "board-static" }, svg);
    var fxLayer = createEl("g", { class: "board-fx" }, svg);
    var pawnLayer = createEl("g", { class: "board-pawns" }, svg);

    // Draw 52 track cells (exact v7 white cells with #a9b2cc borders)
    var startLookup = {};
    BOARD.startCells.forEach(function (tIdx, seatIdx) { startLookup[tIdx] = seatIdx; });
    var starLookup = {};
    BOARD.starCells.forEach(function (tIdx) { starLookup[tIdx] = true; });

    TRACK_COORDS.forEach(function (coord, trackIndex) {
      var r = coord[0];
      var c = coord[1];
      var isStart = startLookup.hasOwnProperty(trackIndex);
      var isStar = starLookup[trackIndex] === true;
      var fill = isStart ? V7_COLORS[startLookup[trackIndex]][0] : "#ffffff";

      var rect = createEl("rect", {
        x: c * CELL, y: r * CELL, width: CELL, height: CELL,
        fill: fill, stroke: "#a9b2cc", "stroke-width": 4,
        class: "board-cell-interactive"
      }, boardLayer);

      rect.addEventListener("click", function () {
        if (onCellClick) {
          onCellClick({ kind: "track", trackIndex: trackIndex, row: r, col: c });
        }
      });

      if (isStart) {
        var st = createEl("text", {
          x: c * CELL + 50, y: r * CELL + 76,
          "font-size": 84, "font-weight": "bold", "text-anchor": "middle",
          fill: "#ffffff",
          stroke: startLookup[trackIndex] === 2 ? "#9e6d00" : "none",
          "stroke-width": startLookup[trackIndex] === 2 ? 4 : 0,
          "paint-order": "stroke fill",
          "pointer-events": "none"
        }, boardLayer);
        st.textContent = "★";
      } else if (isStar) {
        var star = createEl("text", {
          x: c * CELL + 50, y: r * CELL + 82,
          "font-size": 102, "font-weight": "bold", "text-anchor": "middle",
          fill: "#7d87a8", "pointer-events": "none"
        }, boardLayer);
        star.textContent = "★";
      }
    });

    // Draw 4 bright rounded home columns (steps 51..55, matching v7 rx="15")
    HOME_COL_COORDS.forEach(function (colCoords, playerIdx) {
      var colHex = V7_COLORS[playerIdx][0];
      colCoords.forEach(function (coord, i) {
        var r = coord[0];
        var c = coord[1];
        var step = BOARD.homeColumnStart + i;
        var rect = createEl("rect", {
          x: c * CELL + 4, y: r * CELL + 4, width: CELL - 8, height: CELL - 8, rx: 15,
          fill: colHex, stroke: "#a9b2cc", "stroke-width": 2,
          class: "board-cell-interactive"
        }, boardLayer);
        rect.addEventListener("click", function () {
          if (onCellClick) {
            onCellClick({ kind: "home_col", playerIndex: playerIdx, step: step });
          }
        });
      });
    });

    // Draw 4 clean v7 yards (ONLY pawns in the yards — zero text labels!)
    PLAYERS.forEach(function (meta, idx) {
      var x = meta.yardOrigin[1] * CELL;
      var y = meta.yardOrigin[0] * CELL;
      var color = V7_COLORS[idx][0];

      createEl("rect", {
        x: x, y: y, width: 600, height: 600,
        fill: color, stroke: "#111111", "stroke-width": 8
      }, boardLayer);

      createEl("rect", {
        x: x + 90, y: y + 90, width: 420, height: 420,
        fill: "#ffffff", stroke: "#111111", "stroke-width": 8
      }, boardLayer);

      YARD_SLOT_OFFSETS.forEach(function (off, slotIdx) {
        var cx = (meta.yardOrigin[1] + off[1]) * CELL;
        var cy = (meta.yardOrigin[0] + off[0]) * CELL;
        var slotCircle = createEl("circle", {
          cx: cx, cy: cy + 12, r: 62,
          fill: color, stroke: "#111111", "stroke-width": 5,
          class: "board-cell-interactive"
        }, boardLayer);
        slotCircle.addEventListener("click", function () {
          if (onCellClick) {
            onCellClick({ kind: "yard", playerIndex: idx, step: BOARD.yardStep, slotIndex: slotIdx });
          }
        });
      });
    });

    // Center home triangles with gold divider (#ffd766) & crown (exact v7)
    var triangles = [
      { playerIndex: 0, points: "600,600 750,750 600,900" },
      { playerIndex: 1, points: "600,600 900,600 750,750" },
      { playerIndex: 2, points: "900,600 900,900 750,750" },
      { playerIndex: 3, points: "600,900 750,750 900,900" }
    ];
    triangles.forEach(function (tri) {
      var poly = createEl("polygon", {
        points: tri.points,
        fill: V7_COLORS[tri.playerIndex][0],
        stroke: "#ffd766", "stroke-width": 8,
        class: "board-cell-interactive"
      }, boardLayer);
      poly.addEventListener("click", function () {
        if (onCellClick) {
          onCellClick({ kind: "home", playerIndex: tri.playerIndex, step: BOARD.homeStep });
        }
      });
    });

    var centerCrown = createEl("text", {
      x: 750, y: 788, "font-size": 108, "text-anchor": "middle",
      "pointer-events": "none"
    }, boardLayer);
    centerCrown.textContent = "👑";

    // Create 16 crisp, larger classic 3D glossy pin pawns (NO numbers inside!)
    var pawnNodes = {};
    PLAYERS.forEach(function (meta, pIdx) {
      var pair = V7_COLORS[pIdx];
      for (var i = 0; i < BOARD.pawnsPerPlayer; i++) {
        var pawnId = pIdx + "-" + i;
        var g = createEl("g", {
          class: "pawn-token",
          "data-pawn-id": pawnId,
          role: "button",
          tabindex: "-1",
          "aria-label": meta.defaultName + " pawn " + (i + 1)
        }, pawnLayer);

        // Crisp pulsing movable ring at pawn base
        createEl("circle", {
          class: "pawn-halo",
          cx: 0, cy: 14, r: 46,
          fill: "none", stroke: "#ffe36b", "stroke-width": 10
        }, g);

        // Clean crisp ground contact shadow ellipse
        createEl("ellipse", {
          class: "pawn-shadow-oval",
          cx: 0, cy: 32, rx: 28, ry: 10,
          fill: "#0a1024", opacity: "0.34"
        }, g);

        // Sculpted upright 3D pin silhouette (larger & razor-sharp!)
        var pinLift = createEl("g", { class: "pawn-pin-lift" }, g);

        // Solid white outer shell with razor-sharp dark outline for instant contrast anywhere
        createEl("path", {
          d: "M 0 33 C -11 12 -41 -11 -41 -37 A 41 41 0 1 1 41 -37 C 41 -11 11 12 0 33 Z",
          fill: "#ffffff", stroke: "#181818", "stroke-width": 5, "stroke-linejoin": "round"
        }, pinLift);

        // Sculpted tapered inner colored neck
        createEl("path", {
          d: "M 0 24 C -9 9 -28 -6 -30 -24 A 30 30 0 0 0 30 -24 C 28 -6 9 9 0 24 Z",
          fill: "url(#pin-skirt-" + pIdx + ")", stroke: pair[2], "stroke-width": 2.5
        }, pinLift);

        // Crisp white collar rim separating head from body
        createEl("circle", {
          cx: 0, cy: -37, r: 31,
          fill: "#ffffff", stroke: pair[2], "stroke-width": 3.5
        }, pinLift);

        // Vivid 3D spherical glossy colored dome (clean — no number text!)
        createEl("circle", {
          cx: 0, cy: -37, r: 24,
          fill: "url(#pin-dome-" + pIdx + ")"
        }, pinLift);

        // Crisp top-left glass specular arc highlight
        createEl("ellipse", {
          cx: -8, cy: -47, rx: 10, ry: 5,
          fill: "#ffffff", opacity: "0.82",
          transform: "rotate(-26 -8 -47)"
        }, pinLift);
        createEl("circle", {
          cx: -14, cy: -39, r: 3.2,
          fill: "#ffffff", opacity: "0.7"
        }, pinLift);

        // Tiny glossy inner bead center for unmistakable classic Ludo pin finish
        createEl("circle", {
          cx: 0, cy: -36, r: 6.5,
          fill: "none", stroke: "#ffffff", "stroke-width": 2.2, opacity: "0.4"
        }, pinLift);

        // Generous invisible touch target (>= 44px even on 360px board)
        createEl("circle", {
          class: "pawn-hit",
          cx: 0, cy: -6, r: 54,
          fill: "transparent"
        }, g);

        (function (id) {
          g.addEventListener("click", function (ev) {
            ev.stopPropagation();
            onPawnClick(id);
          });
          g.addEventListener("keydown", function (ev) {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              onPawnClick(id);
            }
          });
        })(pawnId);

        pawnNodes[pawnId] = g;
        var base = getStepPoint(pIdx, BOARD.yardStep, i);
        g.style.transformOrigin = "0px 0px";
        g.style.transform = "translate(" + base.x.toFixed(1) + "px, " + base.y.toFixed(1) + "px) scale(1)";
      }
    });

    container.innerHTML = "";
    container.appendChild(svg);

    function setYardNames(players) {
      players.forEach(function (pl) {
        for (var i = 0; i < pl.pawns.length; i++) {
          var node = pawnNodes[pl.pawns[i].id];
          if (node) {
            node.setAttribute("aria-label", pl.name + " pawn " + (i + 1));
          }
        }
      });
    }

    function applyPawnTransform(pawnId, x, y, scale, durationMs, easing) {
      var node = pawnNodes[pawnId];
      if (!node) return;
      if (durationMs && durationMs > 0) {
        node.style.transition = "transform " + durationMs + "ms " + (easing || "cubic-bezier(0.22, 0.85, 0.32, 1)");
      } else {
        node.style.transition = "none";
      }
      node.style.transformOrigin = "0px 0px";
      node.style.transform = "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px) scale(" + scale.toFixed(3) + ")";
    }

    function render(state, movableIds, options) {
      options = options || {};
      var movableSet = {};
      (movableIds || []).forEach(function (id) { movableSet[id] = true; });
      var selectedTestPawnId = options.selectedTestPawnId || null;

      var groups = {};
      state.players.forEach(function (player) {
        player.pawns.forEach(function (pawn) {
          var key;
          if (pawn.step === BOARD.yardStep) key = "yard-" + pawn.playerIndex + "-" + pawn.pawnIndex;
          else if (pawn.step === BOARD.homeStep) key = "home-" + pawn.playerIndex + "-" + pawn.pawnIndex;
          else if (pawn.step >= BOARD.homeColumnStart) key = "hcol-" + pawn.playerIndex + "-" + pawn.step;
          else key = "track-" + ((player.startCell + pawn.step) % BOARD.trackLength);
          if (!groups[key]) groups[key] = [];
          groups[key].push(pawn);
        });
      });

      var order = [];
      Object.keys(groups).forEach(function (key) {
        var list = groups[key];
        list.sort(function (a, b) {
          var ma = movableSet[a.id] ? 1 : 0;
          var mb = movableSet[b.id] ? 1 : 0;
          if (ma !== mb) return ma - mb;
          if (a.playerIndex !== b.playerIndex) return a.playerIndex - b.playerIndex;
          return a.pawnIndex - b.pawnIndex;
        });

        list.forEach(function (pawn, slotIdx) {
          var base = getStepPoint(pawn.playerIndex, pawn.step, pawn.pawnIndex);
          var isStackedGroup = key.indexOf("track-") === 0 || key.indexOf("hcol-") === 0;
          var layout = isStackedGroup
            ? getStackLayout(list.length, slotIdx)
            : { dx: 0, dy: 0, scale: pawn.step === BOARD.homeStep ? 0.56 : 1 };

          var dx = layout.dx;
          var dy = layout.dy;
          if (isStackedGroup && list.length > 1 && movableSet[pawn.id]) {
            dx *= 1.12;
            dy *= 1.08;
          }

          var node = pawnNodes[pawn.id];
          var isMovable = movableSet[pawn.id] === true;
          var isTestSel = selectedTestPawnId === pawn.id;

          node.classList.toggle("is-movable", isMovable);
          node.classList.toggle("is-test-selected", isTestSel);
          node.setAttribute("tabindex", isMovable ? "0" : "-1");

          if (!options.skipPositions) {
            applyPawnTransform(
              pawn.id,
              base.x + dx,
              base.y + dy + (pawn.step === BOARD.yardStep ? 16 : 0),
              isMovable && list.length === 1 ? Math.max(layout.scale, 1.02) : layout.scale,
              options.transitionMs || 0
            );
          }

          // Use a tighter hit circle when stacked so neighboring pawns never steal taps
          var hit = node.querySelector(".pawn-hit");
          if (hit) hit.setAttribute("r", isStackedGroup && list.length > 1 ? "42" : "56");

          order.push({
            pawnId: pawn.id,
            z: isTestSel ? 5000 : isMovable ? 3000 + Math.round(base.y) : Math.round(base.y)
          });
        });
      });

      order.sort(function (a, b) { return a.z - b.z; });
      order.forEach(function (item) {
        pawnLayer.appendChild(pawnNodes[item.pawnId]);
      });
    }

    function movePawnToStep(pawnId, playerIndex, pawnIndex, step, durationMs, arcBump, easing) {
      var node = pawnNodes[pawnId];
      if (!node) return;
      pawnLayer.appendChild(node);
      var pt = getStepPoint(playerIndex, step, pawnIndex);
      var baseY = step === BOARD.yardStep ? pt.y + 16 : pt.y;
      var yOffset = arcBump ? -18 : 0;
      var scale = step === BOARD.homeStep ? 0.66 : arcBump ? 1.08 : 1;
      applyPawnTransform(pawnId, pt.x, baseY + yOffset, scale, durationMs || 0, easing);
    }

    function pulseRing(playerIndex, step, pawnIndex, color) {
      var pt = getStepPoint(playerIndex, step, pawnIndex);
      var ring = createEl("circle", {
        cx: pt.x, cy: pt.y, r: 22,
        fill: "none", stroke: color || "#ffe36b", "stroke-width": 10,
        class: "fx-ring"
      }, fxLayer);
      setTimeout(function () {
        if (ring.parentNode) ring.parentNode.removeChild(ring);
      }, 520);
    }

    /** Crisp flat kill burst: double expanding rings + flat burst dots + short shake. */
    function playKillBurst(trackIndex, isLeaderKill) {
      var coord = TRACK_COORDS[trackIndex];
      if (!coord) return;
      var cx = coord[1] * CELL + 50;
      var cy = coord[0] * CELL + 50;

      var primaryColor = isLeaderKill ? "#ffe11f" : "#ff2038";
      var ring1 = createEl("circle", {
        cx: cx, cy: cy, r: 18, fill: "none", stroke: primaryColor, "stroke-width": 14, class: "fx-ring-strong"
      }, fxLayer);
      var ring2 = createEl("circle", {
        cx: cx, cy: cy, r: 14, fill: "none", stroke: "#ffffff", "stroke-width": 8, class: "fx-ring"
      }, fxLayer);

      var count = isLeaderKill ? 10 : 8;
      var sparks = [];
      for (var i = 0; i < count; i++) {
        var angle = (Math.PI * 2 * i) / count;
        var dist = isLeaderKill ? 94 : 70;
        var spark = createEl("circle", {
          cx: cx, cy: cy, r: isLeaderKill ? 11 : 8,
          fill: i % 2 === 0 ? primaryColor : "#fff",
          stroke: "#111", "stroke-width": 2
        }, fxLayer);
        spark.style.transition = "transform 340ms ease-out, opacity 340ms ease-out";
        sparks.push({ el: spark, dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist });
      }
      requestAnimationFrame(function () {
        sparks.forEach(function (s) {
          s.el.style.transform = "translate(" + s.dx.toFixed(1) + "px, " + s.dy.toFixed(1) + "px) scale(0.25)";
          s.el.style.opacity = "0";
        });
      });

      if (container && container.classList) {
        container.classList.remove("is-shaking", "is-shaking-heavy");
        void container.offsetWidth;
        container.classList.add(isLeaderKill ? "is-shaking-heavy" : "is-shaking");
      }

      setTimeout(function () {
        [ring1, ring2].forEach(function (el) {
          if (el.parentNode) el.parentNode.removeChild(el);
        });
        sparks.forEach(function (s) {
          if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
        });
      }, 540);
    }

    function getScreenPoint(playerIndex, step, pawnIndex) {
      var pt = getStepPoint(playerIndex, step, pawnIndex);
      var rect = svg.getBoundingClientRect();
      return {
        x: rect.left + (pt.x / 1500) * rect.width,
        y: rect.top + (pt.y / 1500) * rect.height
      };
    }

    function getTrackScreenPoint(trackIndex) {
      var coord = TRACK_COORDS[trackIndex];
      if (!coord) return null;
      var rect = svg.getBoundingClientRect();
      return {
        x: rect.left + ((coord[1] * CELL + 50) / 1500) * rect.width,
        y: rect.top + ((coord[0] * CELL + 50) / 1500) * rect.height
      };
    }

    return {
      svg: svg,
      setYardNames: setYardNames,
      render: render,
      movePawnToStep: movePawnToStep,
      pulseRing: pulseRing,
      playKillBurst: playKillBurst,
      getScreenPoint: getScreenPoint,
      getTrackScreenPoint: getTrackScreenPoint
    };
  }

  root.LudoBoard = {
    TRACK_COORDS: TRACK_COORDS,
    HOME_COL_COORDS: HOME_COL_COORDS,
    createBoard: createBoard,
    getStepPoint: getStepPoint
  };
})(typeof window !== "undefined" ? window : globalThis);
