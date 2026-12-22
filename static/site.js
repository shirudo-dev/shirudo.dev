/* SPDX-License-Identifier: BSD-2-Clause */
/* Copyright (c) 2026 Authors of shirudo */

(function () {
	"use strict";

	/*
	 * The toggle of the documentation: an explicit choice overrides the
	 * system preference. A cookie for shirudo.dev and its subdomains
	 * carries it between the site and the documentation. The storage of
	 * the page's origin keeps it as well, for a page opened from a file,
	 * which some browsers give no cookies. Where neither can be written,
	 * the choice lasts the page.
	 */
	function remember(theme) {
		var cookie = "shirudo-theme=" + theme +
			     "; path=/; max-age=31536000; samesite=lax";
		var host = location.hostname;

		if (host === "shirudo.dev" || /\.shirudo\.dev$/.test(host))
			cookie += "; domain=shirudo.dev";
		if (location.protocol === "https:")
			cookie += "; secure";
		try {
			document.cookie = cookie;
		} catch (e) {
			/* a sandboxed frame has no cookies */
		}
		try {
			localStorage.setItem("shirudo-theme", theme);
		} catch (e) {
			/* storage can be turned off */
		}
	}

	function theme() {
		var button = document.querySelector(".theme-toggle");
		var root = document.documentElement;
		var media = window.matchMedia("(prefers-color-scheme: dark)");

		if (!button)
			return;
		var current = function () {
			return root.getAttribute("data-theme") ||
			       (media.matches ? "dark" : "light");
		};
		var label = function () {
			var next = current() === "dark" ? "light" : "dark";

			button.textContent = next === "dark" ? "Dark" : "Light";
			button.setAttribute("aria-label", "Switch to the " + next +
					    " theme");
		};
		button.addEventListener("click", function () {
			var next = current() === "dark" ? "light" : "dark";

			root.setAttribute("data-theme", next);
			remember(next);
			label();
		});
		media.addEventListener("change", label);
		label();
		button.hidden = false;
	}

	/* "/" goes to the search of the documentation, as it does there. */
	function search() {
		var input = document.querySelector(".search input");

		if (!input)
			return;
		document.addEventListener("keydown", function (event) {
			var active = document.activeElement;

			if (event.key !== "/" || active === input ||
			    /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))
				return;
			event.preventDefault();
			input.focus();
		});
	}

	/* The link of the bar to the page the reader is on. */
	function here() {
		document.querySelectorAll(".links a").forEach(function (link) {
			if (link.href === location.href.split("#")[0])
				link.setAttribute("aria-current", "page");
		});
	}

	/*
	 * The shield of the front page. build.py writes the symbol of the
	 * logo into .ascii, a character for each cell from RAMP by the share
	 * of the cell that the symbol covers. This reads the shares back and
	 * draws the field anew about 20 times a second:
	 *
	 * - The field opens with the first of SCENES, a console in which a
	 *   target boots, and a scan wipes it away for the shield. The
	 *   console comes back AGAIN to twice AGAIN seconds after, with the
	 *   next of SCENES, wiped in and out by a scan. Typing "reboot" on
	 *   the page brings the first back at once. The console has two
	 *   panes, the operator's on the left and the target's on the
	 *   right.
	 * - A line runs down the shield every SCAN seconds and shows hex
	 *   digits where it crosses it.
	 * - The characters of the shield follow a slow wave of brightness.
	 * - The colors are those of the first of PALETTES. One scan in about
	 *   four from it brings another palette down the shield, and the next
	 *   scan takes it back. A click on the shield starts a scan with
	 *   another palette at once, and so does "phrack" typed on the page,
	 *   with the palette of that name.
	 * - After one scan in about three, one to three meteors fly at the
	 *   shield from the left and the right. Each stops HIT lines from
	 *   it: the field around the shield lights up where it hits, the
	 *   shield flashes and sends out a ring, which fades as it spreads
	 *   and toward the borders of the field, and the meteor breaks into
	 *   sparks that fly back out. The accent shows around the shield at
	 *   no other time.
	 *
	 * With reduced motion, it draws the shield once and stops, and a
	 * click or the word change its colors without a scan.
	 */
	var RAMP = " .:-=+*#%@";
	var BODY = " .:-=+*o%$@";
	var HEX = "0123456789abcdef";
	var RING = " .-=+";
	var SCAN = 13, SWEEP = 1.4, ODDS = 0.25;
	var SPEED = 3.5, REACH = 14;
	var ATTACK = 0.3, HIT = 2.2;
	var METEOR = "@%*+=-:.";
	var TRAIL = ["y2", "y2", "y1", "y1", "y1", "g1", "g0", "g0"];
	var SPARK = "*+'.";
	var WALL = " :=##";

	/*
	 * The scenes of the console come from the transcripts of scenes/,
	 * which build.py writes into #scenes as lists of lines, in the order
	 * of their names. One of them opens the field, and each time the
	 * console comes back it plays another. A line that starts with a
	 * prompt is a command, typed KEY seconds a key and in TYPING seconds
	 * at most, WAIT seconds after the output before it. What the command
	 * printed follows after SLOW seconds if WORKS matches the command and
	 * after QUICK otherwise, then a line every LINE seconds; the output of
	 * the commands LISTING matches is code. The lines before the first
	 * prompt are from the console of a booting target, BOOT seconds
	 * apart, and STARTING seconds before a unit starts.
	 */
	var AGAIN = 45, KEY = 0.04, TYPING = 1.2;
	var WAIT = 0.9, QUICK = 0.4, SLOW = 1.0, LINE = 0.04;
	var BOOT = 0.03, STARTING = 0.15;
	var PROMPT = /^(target#|operator\$)(?: (.*))?$/;
	var WORKS = /\b(build|push|put-shields|append|install|load|unload|attest|curl|python3|sh|systemctl)\b/;
	var LISTING = /^(cat|grep|sed) .*\.(c|lua|java|toml)\b/;
	var MARKUP = { "<": "&lt;", ">": "&gt;", "&": "&amp;" };
	/* What the upatches, shirudo and the kernel refuse, in their words. */
	var REFUSED = new RegExp("(: |^| )(" + [
		"refused", "did not run", "errno 13", "SPLICE_BLOCKED",
		"refused by the guard", "Operation not permitted",
		"Permission denied", "Protocol not supported",
		"must be superuser to unmount\\."
	].join("|") + ")$|alert [a-z/ ]+$|rejected candidate");

	var pad = function (text, width) {
		text = String(text);
		while (text.length < width)
			text += " ";
		return text;
	};
	/* Tabs to the next of every eighth column, as a terminal shows them. */
	var expand = function (text) {
		return text.replace(/[^\t]*\t/g, function (run) {
			return pad(run.slice(0, -1), (run.length + 7) & ~7);
		});
	};

	/*
	 * The class of each character of a line: a prompt in the color of
	 * the scan, the program that speaks in the accent, labels and
	 * digests dim, every OK bright, every NOTE in the color of the scan
	 * and what shirudo or the kernel refuses in the accent. In a
	 * listing, keywords take the accent, strings and the preprocessor
	 * the color of the scan, and comments are dim.
	 */
	var tint = function (text, listing) {
		var cls = [], m, i;
		var fill = function (from, to, k) {
			for (i = from; i < to; i++)
				cls[i] = k;
		};
		var re;

		fill(0, text.length, "g2");
		if (listing) {
			re = /\b(char|const|int|struct|return|if|SEC|BPF_PROG|local|function|for|in|do|then|break|end|package|public|private|final|class|static|void|byte|boolean|while|throw|new)\b|"[^"]*"|^#\w+/g;
			while ((m = re.exec(text)))
				fill(m.index, m.index + m[0].length,
				     /^["#]/.test(m[0]) ? "y1" : "r3");
			if ((m = /\/\/.*|--.*|^\s*\/?\*.*/.exec(text)))
				fill(m.index, text.length, "g1");
			return cls;
		}
		if ((m = /^(target#|operator\$) /.exec(text)))
			fill(0, m[0].length - 1, "y2");
		else if (/^\[  OK  \]/.test(text))
			fill(0, 8, "g1");
		else if ((m = /^[a-z][a-z-]*( [a-z]+)?: (?=\S)/.exec(text)))
			fill(0, m[0].length - 1, "r3");
		else if ((m = /^ *[A-Z][A-Za-z -]*(\(\d+\))?:/.exec(text)))
			fill(0, m[0].length, "g1");
		re = /\bOK\b|\bok$|\bNOTE\b|\b[0-9a-f]{12,}/g;
		while ((m = re.exec(text)))
			fill(m.index, m.index + m[0].length,
			     m[0] === "NOTE" ? "y1" : /^ok$/i.test(m[0]) ? "g3" : "g1");
		if ((m = REFUSED.exec(text)))
			fill(m.index + (m[1] || "").length, m.index + m[0].length, "r3");
		return cls;
	};

	/*
	 * A scene from what play does with its three verbs: say prints a
	 * line wait seconds after the one before, type types a command after
	 * its prompt, KEY seconds a key and in TYPING seconds at most, and
	 * list prints a listing a line at a time. A cursor blinks at the
	 * last prompt. Each line belongs to a pane: the operator's, 0, from
	 * an operator prompt on, or the target's, 1, for the boot before
	 * the first prompt and from a target prompt on.
	 */
	var scene = function (play) {
		var lines = [], at = 0, pane = 1;
		var say = function (wait, text, listing) {
			text = expand(text);
			at += wait;
			lines.push({ at: at, text: text, typed: 0, pane: pane,
				     cls: tint(text, listing) });
		};
		var type = function (wait, prompt, command) {
			var time = Math.min(TYPING, command.length * KEY);

			pane = /^operator/.test(prompt) ? 0 : 1;
			at += wait;
			lines.push({ at: at, text: prompt + command, pane: pane,
				     typed: prompt.length,
				     rate: command.length ? time / command.length : 0,
				     cls: tint(prompt + command) });
			at += time;
		};
		var list = function (wait, gap, source, listing) {
			source.forEach(function (text, i) {
				say(i ? gap : wait, text, listing);
			});
		};

		play(say, type, list);
		lines.end = at + 2.5;
		return lines;
	};

	var replay = function (lines) {
		return scene(function (say, type) {
			var after = "", listing = false, works = false;

			lines.forEach(function (text) {
				var m = PROMPT.exec(text);

				if (m) {
					type(after ? WAIT : 0.3, m[1] + " ", m[2] || "");
					after = "command";
					listing = LISTING.test(m[2] || "");
					works = WORKS.test(m[2] || "");
				} else if (after === "command") {
					say(works ? SLOW : QUICK, text, listing);
					after = "output";
				} else if (after === "output") {
					say(LINE, text, listing);
				} else {
					say(/^ +Starting /.test(text) ? STARTING : BOOT,
					    text);
				}
			});
		});
	};
	var SCENES = (function () {
		var data = document.getElementById("scenes");

		return data ? JSON.parse(data.textContent).map(replay) : [];
	})();

	/*
	 * The colors of the characters, in the order of SLOTS: four for the
	 * shield from dim to bright, three for its rings and two for the
	 * line of the scan. "shirudo" has the grays of the documentation, the
	 * accent of its dark theme and the color of the target's prompt.
	 * "phrack" has the 16 colors of a DOS text screen as phrack.org uses
	 * them. The others are dark themes of Omarchy, with the colors of
	 * their text for the shield and the ramp of their accent for the
	 * rings and the scan.
	 */
	var SLOTS = ["g0", "g1", "g2", "g3", "r1", "r2", "r3", "y1", "y2"];
	var PALETTES = {
		"shirudo": ["#39414c", "#5d6675", "#9ba5b3", "#e3e8ee",
			    "#5e3a46", "#9b5f70", "#e8899f", "#7d5f33", "#efb35c"],
		"phrack": ["#555", "#aaa", "#aaa", "#fff",
			   "#00a", "#55f", "#5ff", "#0aa", "#ff5"],
		"tokyo-night": ["#414868", "#8b93b8", "#a9b1d6", "#c0caf5",
				"#39482e", "#678549", "#9ece6a", "#678549", "#daecc6"],
		"catppuccin": ["#585b70", "#9399b2", "#cdd6f4", "#cdd6f4",
			       "#34415c", "#5b76a4", "#89b4fa", "#5b76a4", "#d2e2fd"],
		"gruvbox": ["#665c54", "#a89984", "#d4be98", "#d4be98",
			    "#354440", "#56746d", "#7daea3", "#56746d", "#cee0dc"],
		"matte-black": ["#333", "#8a8a8a", "#bebebe", "#eaeaea",
				"#4b310a", "#925b0b", "#e68e0d", "#925b0b", "#f6d4a3"],
		"everforest": ["#475258", "#918f84", "#d3c6aa", "#d3c6aa",
			       "#374c4c", "#587f7b", "#7fbbb3", "#587f7b", "#cee5e2"],
		"hackerman": ["#2d3450", "#a4b2ca", "#ddf7ff", "#ddf7ff",
			      "#2b5037", "#539e65", "#82fb9c", "#539e65", "#d0fdd9"],
		"nord": ["#4c566a", "#9fa7b4", "#d8dee9", "#d8dee9",
			 "#384452", "#596e85", "#81a1c1", "#596e85", "#cfdbe7"],
		"osaka-jade": ["#53685b", "#969978", "#c1c497", "#f7e8b2",
			       "#1e372c", "#35614d", "#509475", "#35614d", "#bcd6cb"],
		"retro-82": ["#2a6b78", "#9ab69b", "#f6dcac", "#f6dcac",
			     "#4c3b2f", "#9c6d49", "#faa968", "#9c6d49", "#fddec6"],
		"ristretto": ["#72696a", "#aca1a2", "#e6d9db", "#e6d9db",
			      "#5a3830", "#a05f4d", "#f38d70", "#a05f4d", "#fad4c9"],
		"lumon": ["#304860", "#a0c1d8", "#d6e2ee", "#f2fcff",
			  "#314956", "#5a839a", "#8bc9eb", "#5a839a", "#d3eaf7"],
		"ethereal": ["#6d7db6", "#b6a6b2", "#ffcead", "#ffcead",
			     "#282b4c", "#4f538d", "#7d82d9", "#4f538d", "#ced0f1"]
	};
	var NAMES = Object.keys(PALETTES);
	var HOME = NAMES[0];

	function shield() {
		var pre = document.querySelector(".ascii");
		var still = window.matchMedia("(prefers-reduced-motion: reduce)");

		if (!pre)
			return;
		var lines = pre.textContent.split("\n");
		var rows = lines.length;
		var cols = Math.max.apply(null, lines.map(function (l) {
			return l.length;
		}));
		var cover = new Float32Array(rows * cols);
		var dist = new Float32Array(rows * cols);
		var fade = new Float32Array(rows * cols);
		var top = rows, bottom = -1, left = cols, right = -1;
		var edge = [];
		var r, c, i;

		for (r = 0; r < rows; r++) {
			for (c = 0; c < cols; c++) {
				var v = RAMP.indexOf(lines[r].charAt(c));

				cover[r * cols + c] = v > 0 ? v / (RAMP.length - 1) : 0;
			}
		}
		var inside = function (r, c) {
			return r >= 0 && r < rows && c >= 0 && c < cols &&
			       cover[r * cols + c] >= 0.4;
		};

		/* The cells of the shield on its edge, and its bounds. */
		for (r = 0; r < rows; r++) {
			for (c = 0; c < cols; c++) {
				if (!inside(r, c))
					continue;
				top = Math.min(top, r);
				bottom = Math.max(bottom, r);
				left = Math.min(left, c);
				right = Math.max(right, c);
				if (!inside(r - 1, c) || !inside(r + 1, c) ||
				    !inside(r, c - 1) || !inside(r, c + 1))
					edge.push([r, c]);
			}
		}
		if (!edge.length)
			return;

		/* How far each cell is from the shield, in lines: a column is
		 * about half as wide as a line is high. */
		for (r = 0; r < rows; r++) {
			for (c = 0; c < cols; c++) {
				var best = Infinity;

				if (inside(r, c)) {
					dist[r * cols + c] = 0;
					continue;
				}
				for (i = 0; i < edge.length; i++) {
					var dy = r - edge[i][0];
					var dx = (c - edge[i][1]) / 2;
					var d = dx * dx + dy * dy;

					if (d < best)
						best = d;
				}
				dist[r * cols + c] = Math.sqrt(best);
			}
		}

		/* How much of a ring shows in each cell: all of it but within 3
		 * lines or 8 columns of the border of the field, which has no
		 * frame. */
		for (r = 0; r < rows; r++) {
			for (c = 0; c < cols; c++)
				fade[r * cols + c] = Math.max(0, Math.min(1, r / 3,
					(rows - 1 - r) / 3, c / 8, (cols - 1 - c) / 8));
		}

		/*
		 * The meteors of an attack. Positions are in lines, with x half
		 * the column. A meteor starts outside the field and flies at a
		 * point near the middle of the shield, until it comes within HIT
		 * lines of the shield.
		 */
		var midX = (left + right) / 4, midY = (top + bottom) / 2;
		var gap = function (r, c) {
			r = Math.max(0, Math.min(rows - 1, r));
			c = Math.max(0, Math.min(cols - 1, c));
			return dist[r * cols + c];
		};
		var meteor = function (t0, angle) {
			var ux = Math.cos(angle), uy = Math.sin(angle);
			var out = 1 + Math.min(
				ux > 0 ? ((cols - 1) / 2 - midX) / ux :
				ux < 0 ? -midX / ux : Infinity,
				uy > 0 ? (rows - 1 - midY) / uy :
				uy < 0 ? -midY / uy : Infinity);
			var sx = midX + ux * out, sy = midY + uy * out;
			var tx = midX + (Math.random() - 0.5) * 8;
			var ty = midY + (Math.random() - 0.5) * 6;
			var len = Math.sqrt((tx - sx) * (tx - sx) +
					     (ty - sy) * (ty - sy));
			var dx = (tx - sx) / len, dy = (ty - sy) / len;
			var path, r = 0, c = 0, k;

			for (path = 0; path < len; path += 0.1) {
				r = Math.round(sy + dy * path);
				c = Math.round((sx + dx * path) * 2);
				if (r >= 0 && r < rows && c >= 0 && c < cols &&
				    dist[r * cols + c] <= HIT)
					break;
			}

			/* Away from the shield, where the distance grows, and the
			 * way the meteor would bounce, which its sparks fan out
			 * from. */
			var nx = gap(r, c + 1) - gap(r, c - 1);
			var ny = (gap(r + 1, c) - gap(r - 1, c)) / 2;
			var norm = Math.sqrt(nx * nx + ny * ny);

			if (norm < 0.01) {
				nx = -dx;
				ny = -dy;
			} else {
				nx /= norm;
				ny /= norm;
			}
			var dot = dx * nx + dy * ny;
			var away = Math.atan2(dy - 2 * dot * ny, dx - 2 * dot * nx);
			var speed = 10 + Math.random() * 4;
			var sparks = [];

			for (k = 0; k < 16; k++) {
				var a = away + (Math.random() - 0.5) * 2.2;
				var v = 5 + Math.random() * 12;

				sparks.push({
					vx: Math.cos(a) * v,
					vy: Math.sin(a) * v,
					life: 0.45 + Math.random() * 0.6
				});
			}
			return {
				t0: t0, sx: sx, sy: sy, dx: dx, dy: dy,
				speed: speed, path: path, hit: t0 + path / speed,
				px: sx + dx * path, py: sy + dy * path,
				sparks: sparks
			};
		};

		/* One to three meteors, from the left or the right, between 65
		 * degrees above and 35 below, and apart. */
		var attack = null, next = Infinity;
		var launch = function (t) {
			var count = 1 + (Math.random() < 0.5 ? 1 : 0) +
				(Math.random() < 0.3 ? 1 : 0);
			var angles = [], meteors = [], end = t;
			var m, tries;

			for (m = 0; m < count; m++) {
				var angle = m % 2 ? Math.PI : 0;

				for (tries = 0; tries < 20; tries++) {
					var a = (Math.random() - 0.65) * 1.75;

					if (Math.random() < 0.5)
						a = Math.PI - a;
					var near = angles.some(function (b) {
						return Math.abs(Math.atan2(Math.sin(a - b),
							Math.cos(a - b))) < 0.6;
					});

					if (!near) {
						angle = a;
						break;
					}
				}
				angles.push(angle);
				meteors.push(meteor(t + m * (0.5 + Math.random() * 0.4),
						    angle));
				end = Math.max(end, meteors[m].hit + 2.6);
			}
			return { meteors: meteors, end: end };
		};

		/*
		 * The console at s seconds into its scene, as the rows of the
		 * field show it, each a text and the class of each character.
		 * The operator's pane is on the left and the target's on the
		 * right, under a dim description of what the machine does.
		 * Lines wrap at the width of a pane and a pane scrolls once
		 * its lines fill it. A phone shows the middle of the field, so
		 * its panes are narrower.
		 */
		var narrow = window.matchMedia("(max-width: 640px)");
		var term = null, due = AGAIN;
		var WIDE = (cols - 3) >> 1, NARROW = 29;
		var IDLE = ["operator$ ", "target# "];
		var ABOUT = [
			["OPERATOR: Builds upatches, pushes them to an OCI registry and verifies each target's evidence."],
			["TARGET: Pulls signed upatches, loads them into the kernel and reports TPM-signed evidence."]
		];

		/* A line of text in the dim color, and a label at its start,
		 * such as "TARGET:", in the color of the prompts. */
		var dim = function (text) {
			var label = /^[A-Z]+:/.exec(text);
			var size = label ? label[0].length : 0;

			return { at: 0, text: text, typed: 0,
				 cls: text.split("").map(function (ch, i) {
					 return i < size ? "y2" : "g1";
				 }) };
		};

		/* The last height rows of some lines at s seconds. A pane that
		 * has printed nothing shows its bare prompt. */
		var flow = function (lines, s, width, height, idle) {
			var shown = [], last = null;
			var j, p;

			if (!lines.length || lines[0].at > s)
				lines = [{ at: 0, text: idle, typed: idle.length,
					   rate: 0, cls: tint(idle) }];
			for (j = 0; j < lines.length && lines[j].at <= s; j++) {
				var line = lines[j];
				var text = line.text;

				if (line.rate)
					text = text.slice(0, line.typed +
						Math.floor((s - line.at) / line.rate));
				for (p = 0; p === 0 || p < text.length; p += width)
					shown.push([text.slice(p, p + width),
						    line.cls.slice(p, p + width)]);
				last = line;
			}
			/* A cursor after a prompt, which blinks while it waits. */
			if (last && last.typed &&
			    (s - last.at < (last.text.length - last.typed) *
			     (last.rate || 0) || Math.floor(s * 2) % 2 === 0)) {
				var row = shown[shown.length - 1];

				if (row[0].length < width)
					shown[shown.length - 1] = [row[0] + "_",
						row[1].concat(["g3"])];
			}
			return shown.slice(-height);
		};

		var tty = function (s) {
			var width = narrow.matches ? NARROW : WIDE;
			var rule = dim(pad("", width).replace(/ /g, "-"));
			var out = [], r;

			/* Each pane: its description, a rule, then its lines. The
			 * rules of both are in the same row. */
			var heads = ABOUT.map(function (text) {
				return flow(text.map(dim), 0, width, rows, "");
			});
			var top = Math.max(heads[0].length, heads[1].length);
			var panes = [0, 1].map(function (n) {
				var shown = flow(term.scene.filter(function (line) {
					return line.pane === n;
				}), s, width, rows - top - 1, IDLE[n]);

				while (heads[n].length < top)
					heads[n].push(["", []]);
				return heads[n].concat([[rule.text, rule.cls]], shown);
			});

			for (r = 0; r < rows; r++) {
				var left = panes[0][r] || ["", []];
				var right = panes[1][r] || ["", []];
				var cls = left[1].slice();

				cls.length = width;
				out.push([pad(left[0], width) + " | " + right[0],
					  cls.concat(["g1", "g1", "g1"], right[1])]);
			}
			return { x0: (cols - 2 * width - 3) >> 1, rows: out };
		};

		/*
		 * The palettes: the colors of the classes g0 to y2 are those of
		 * the palette the shield has, and those of og0 to oy2 are those
		 * of the palette a scan is replacing, which the cells below its
		 * line keep until it reaches them.
		 */
		var now = HOME, was = HOME;
		var paint = function (name, prefix) {
			PALETTES[name].forEach(function (color, at) {
				pre.style.setProperty("--" + prefix + SLOTS[at], color);
			});
		};
		var other = function () {
			var names = NAMES.filter(function (name) {
				return name !== now;
			});

			return names[Math.random() * names.length | 0];
		};

		/* What the next scan brings: back to the first palette from
		 * another one, and from the first now and then another one,
		 * phrack in about a third of those. */
		var choose = function () {
			if (now !== HOME || Math.random() >= ODDS)
				return HOME;
			if (Math.random() < 0.3)
				return "phrack";
			return NAMES[2 + (Math.random() * (NAMES.length - 2) | 0)];
		};

		/* A scan starts at time from and takes span seconds. */
		var from = 0, span = 0, clock = 0;
		var begin = function (t, name) {
			was = now;
			now = name;
			paint(was, "o");
			paint(now, "");
			from = t;
			span = SWEEP;
		};

		/* The scenes in an order shuffled anew for each round, in
		 * which every scene plays once. The scene that played last,
		 * at the end of the round before or by a reboot, is not dealt
		 * next unless it is the only one left. */
		var deck = [], last = -1;
		var deal = function () {
			var i, j, k;

			if (!deck.length) {
				for (i = 0; i < SCENES.length; i++)
					deck.push(i);
				for (i = deck.length - 1; i > 0; i--) {
					j = Math.floor(Math.random() * (i + 1));
					k = deck[i];
					deck[i] = deck[j];
					deck[j] = k;
				}
			}
			i = deck.length - 1;
			if (deck[i] === last && i > 0) {
				deck[i] = deck[0];
				deck[0] = last;
			}
			return deck.pop();
		};

		/* Scene n of the console from time t, in place of the scans
		 * and attacks until it ends; the next scan comes as after any
		 * other. */
		var boot = function (t, n) {
			var scene = SCENES[n];

			term = { start: t, end: t + SWEEP + scene.end + SWEEP,
				 scene: scene };
			last = n;
			attack = null;
			next = Infinity;
		};

		var frame = function (t, steady) {
			var line = -Infinity;
			var out = [];

			clock = t;
			if (term && (steady || t >= term.end)) {
				term = null;
				from = t;
				span = 0;
				due = t + AGAIN * (1 + Math.random());
			}
			if (!steady && !term && t < from + span)
				line = top - 1 + (bottom - top + 3) * (t - from) / span;
			else if (!steady && !term &&
				 t >= from + span + SCAN - SWEEP) {
				if (t >= due && SCENES.length) {
					boot(t, deal());
				} else {
					begin(t, choose());
					line = top - 1;
					next = Math.random() < ATTACK ?
						t + SWEEP + 0.8 + Math.random() * 1.5 :
						Infinity;
				}
			}

			/* With the console up, a line wipes down the whole field:
			 * the console above it on the way in, the shield above it
			 * on the way out. */
			var view = null, wipe = -Infinity, leaving = false;

			if (term) {
				var into = t - term.start;
				var remain = term.end - t;

				view = tty(Math.min(into - SWEEP, term.scene.end));
				if (into < SWEEP) {
					wipe = -1 + (rows + 1) * into / SWEEP;
				} else if (remain < SWEEP) {
					wipe = -1 + (rows + 1) * (1 - remain / SWEEP);
					leaving = true;
				} else {
					wipe = Infinity;
				}
			}
			if (!steady && !attack && t >= next) {
				attack = launch(t);
				next = Infinity;
			}
			if (steady || (attack && t > attack.end))
				attack = null;

			/* The meteors and their sparks over the field, the hits
			 * the shield takes now, and how bright it flashes. */
			var over = [], hits = [], flash = 0;
			var mark = function (y, x, ch, cls) {
				var my = Math.round(y), mx = Math.round(x * 2);
				var at = my * cols + mx;

				if (my >= 0 && my < rows && mx >= 0 && mx < cols &&
				    cover[at] <= 0.05 && !over[at])
					over[at] = [ch, cls];
			};

			(attack ? attack.meteors : []).forEach(function (m) {
				var run = (t - m.t0) * m.speed;
				var since = t - m.hit;
				var j;

				for (j = 0; j < METEOR.length; j++) {
					var at = run - j * 0.6;
					var x = m.sx + m.dx * at, y = m.sy + m.dy * at;

					if (at < 0 || at > m.path)
						continue;
					mark(y, x, METEOR.charAt(j), TRAIL[j]);
					/* A glow on both sides of the head. */
					if (j > 0 && j < 4) {
						mark(y + m.dx * 0.8, x - m.dy * 0.8,
						     j < 2 ? "*" : ":", j < 2 ? "y1" : "g1");
						mark(y - m.dx * 0.8, x + m.dy * 0.8,
						     j < 2 ? "*" : ":", j < 2 ? "y1" : "g1");
					}
				}
				if (since < 0)
					return;
				hits.push(m);
				flash += Math.exp(-since / 0.12);
				m.sparks.forEach(function (p) {
					var f = (1 - Math.exp(-3 * since)) / 3;
					var age = since / p.life;

					if (age < 1)
						mark(m.py + p.vy * f, m.px + p.vx * f,
						     SPARK.charAt(age * SPARK.length | 0),
						     age < 0.4 ? "y2" : age < 0.75 ? "y1" : "g1");
				});
			});
			flash = Math.min(1, flash);

			/* Whether the shield at r, c is near a hit it took in the
			 * last 0.35 seconds. */
			var struck = function (r, c, t) {
				return hits.some(function (h) {
					var ex = c / 2 - h.px, ey = r - h.py;

					return t - h.hit < 0.35 &&
					       ex * ex + ey * ey < 5.5 * 5.5;
				});
			};

			for (r = 0; r < rows; r++) {
				var html = "", run = "", cls = null;
				var o = r > line + 0.7 && line > -Infinity ? "o" : "";
				var wiping = view && Math.abs(wipe - r) < 0.6;
				var shell = view && !wiping &&
					(wipe === Infinity || (leaving ? r > wipe : r < wipe)) ?
					view.rows[r] || ["", []] : null;

				for (c = 0; c < cols; c++) {
					var at = r * cols + c;
					var share = cover[at];
					var ch = " ", k = null;
					var past = line - r;

					if (shell) {
						ch = shell[0].charAt(c - view.x0) || " ";
						k = shell[1][c - view.x0] || null;
					} else if (wiping) {
						ch = share > 0.05 ?
							HEX.charAt(Math.random() * 16 | 0) : "-";
						k = share > 0.05 ? "y2" : "y1";
					} else if (share > 0.05 && Math.abs(past) < 0.7) {
						ch = HEX.charAt(Math.random() * 16 | 0);
						k = "y2";
					} else if (share > 0.05) {
						var wave = steady ? 0.5 : 0.5 + 0.5 *
							Math.sin(c * 0.19 - r * 0.37 + t * 1.4) *
							Math.cos(c * 0.07 + r * 0.21 - t * 0.6);
						var b = Math.min(1, share * (0.8 + 0.2 * wave) +
								 0.15 * flash);

						ch = BODY.charAt(Math.round(b * (BODY.length - 1)));
						k = past > 0 && past < 3 || struck(r, c, t) ? "r3" :
						    b > 0.88 ? "g3" : b > 0.62 ? "g2" :
						    b > 0.35 ? "g1" : "g0";
					} else if (Math.abs(past) < 0.6 &&
						   c >= left - 4 && c <= right + 4) {
						ch = "-";
						k = "y1";
					} else if (over[at]) {
						ch = over[at][0];
						k = over[at][1];
					} else if (hits.length && dist[at] > 1.2) {
						var s = 0, w = 0, j;

						/* Each hit lights the field up near it, HIT
						 * lines from the shield, and sends out a ring
						 * from there. */
						for (j = 0; j < hits.length; j++) {
							var since = t - hits[j].hit;
							var radius = since * SPEED * 1.6;
							var off = dist[at] - HIT - radius;
							var ex = c / 2 - hits[j].px;
							var ey = r - hits[j].py;

							if (radius < REACH)
								s += Math.exp(-off * off / 0.35) *
									(1 - radius / REACH) * 0.75;
							w += Math.exp(-Math.pow(dist[at] - HIT, 2) / 1.2) *
								Math.max(0, 1 - Math.sqrt(ex * ex + ey * ey) / 9) *
								Math.exp(-since / 0.4) * 1.8;
						}
						s *= fade[at];
						w *= fade[at];
						var n = Math.min(RING.length - 1,
								 Math.floor(s * RING.length));
						var m = Math.min(WALL.length - 1,
								 Math.floor(w * WALL.length));

						if (m > 0 && w >= s) {
							ch = WALL.charAt(m);
							k = w > 0.6 ? "r3" : w > 0.3 ? "r2" : "r1";
						} else if (n > 0) {
							ch = RING.charAt(n);
							k = s > 0.65 ? "r3" : s > 0.35 ? "r2" : "r1";
						}
					}
					if (k)
						k = o + k;
					if (ch === " ")
						k = cls;
					if (k !== cls) {
						html += cls ? '<span class="' + cls + '">' +
							run + "</span>" : run;
						run = "";
						cls = k;
					}
					run += MARKUP[ch] || ch;
				}
				html += cls ? '<span class="' + cls + '">' + run +
					"</span>" : run;
				out.push(html);
			}
			pre.innerHTML = out.join("\n");
		};

		var start = null, last = 0, request = 0, shown = true;
		var loop = function (ms) {
			request = requestAnimationFrame(loop);
			if (start === null)
				start = ms;
			if (ms - last < 50)
				return;
			last = ms;
			frame((ms - start) / 1000, false);
		};
		var run = function () {
			if (!request && shown && !document.hidden && !still.matches)
				request = requestAnimationFrame(loop);
		};
		var stop = function () {
			cancelAnimationFrame(request);
			request = 0;
		};

		/* A palette asked for by a click or a word: at once without
		 * motion, otherwise with a scan unless one is running. */
		var swap = function (name) {
			if (term)
				return;
			if (still.matches) {
				now = name;
				paint(now, "");
				frame(0, true);
			} else if (clock >= from + span) {
				begin(clock, name);
			}
		};
		var typed = "";

		pre.parentNode.addEventListener("click", function () {
			swap(other());
		});
		document.addEventListener("keydown", function (event) {
			if (event.key.length !== 1 ||
			    /^(INPUT|TEXTAREA|SELECT)$/.test(
				    document.activeElement.tagName))
				return;
			typed = (typed + event.key).slice(-6).toLowerCase();
			if (typed === "phrack" && now !== "phrack")
				swap("phrack");
			if (typed === "reboot" && !term && !still.matches &&
			    SCENES.length)
				boot(clock, 0);
		});

		paint(HOME, "");
		paint(HOME, "o");
		pre.style.visibility = "visible";
		pre.style.animation = "none";
		/* The console from the first frame, past the wipe it has no
		 * shield for. */
		if (!still.matches && SCENES.length)
			boot(-SWEEP, deal());
		frame(0, still.matches);

		/* No frames while the shield is off the screen or the tab is
		 * in the background. */
		if ("IntersectionObserver" in window) {
			var watch = new IntersectionObserver(function (entries) {
				shown = entries[0].isIntersecting;
				if (shown)
					run();
				else
					stop();
			});

			watch.observe(pre);
		}
		document.addEventListener("visibilitychange", function () {
			if (document.hidden)
				stop();
			else
				run();
		});
		still.addEventListener("change", function () {
			if (still.matches) {
				stop();
				frame(0, true);
			} else {
				run();
			}
		});
		run();
	}

	document.addEventListener("DOMContentLoaded", function () {
		theme();
		search();
		here();
		shield();
	});
})();
