/* 結果画面のグラフ（収入と支出・貯蓄残高）
 * - 2つのグラフは横軸（年齢）を共有し、選んだ年が両方のグラフで連動する
 * - 吹き出しは補助。すべての値は「年ごとの数字（表）」でも読める
 * - 文字は textContent で入れる（innerHTML に値を連結しない）
 * 配色はデータ可視化の基準パレット（カテゴリ1〜3番・状態色）を使用
 */
(function () {
  "use strict";

  const COLOR = {
    living: "#2a78d6",   // カテゴリ1 青
    housing: "#eb6834",  // カテゴリ2 橙
    edu: "#1baf7a",      // カテゴリ3 青緑
    car: "#eda100",      // カテゴリ4 黄
    other: "#e87ba4",    // カテゴリ5 マゼンタ
    homeLoan: "#8a4bd3", // カテゴリ6 紫（住宅ローンの返済。借入れの緑の隣に置く）
    loan: "#008300",     // カテゴリ7 緑
    income: "#0b0b0b",   // 収入の線（主インク）
    balance: "#2a78d6",
    scenario: "#52514e",
    ink: "#0b0b0b",
    ink2: "#52514e",
    muted: "#898781",
    grid: "#e1e0d9",
    base: "#c3c2b7",
    track: "#ecebe5",
    surface: "#ffffff",
    critical: "#d03b3b",
    good: "#006300",
  };
  const NS = "http://www.w3.org/2000/svg";
  const man = (n) => KS.man(n);

  function svgEl(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function svgText(attrs, text, parent) {
    const t = svgEl("text", Object.assign({ "font-family": "inherit" }, attrs), parent);
    t.textContent = text;
    return t;
  }
  // 文字のおおよその幅。画面に置く前（PDF・縮小した見本）にも要るので、描かずに見積もる
  const textWidth = (text, size) => [...text].reduce((w, c) => w + (c.charCodeAt(0) < 256 ? 0.62 : 1), 0) * size;
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
    const n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }
  function yScale(min, max, top, bottom) {
    const step = niceStep((max - min) / 4 || 1);
    const lo = Math.floor(min / step) * step;
    const hi = Math.max(lo + step, Math.ceil(max / step) * step);
    const ticks = [];
    for (let v = lo; v <= hi + 1e-6; v += step) ticks.push(v);
    return { f: (v) => top + (1 - (v - lo) / (hi - lo)) * (bottom - top), ticks, lo, hi };
  }
  function frame(n, W) {
    const L = 52, R = 14;
    const band = (W - L - R) / n;
    return { L, R, W, band, cx: (i) => L + band * (i + 0.5), idxAt: (px) => Math.max(0, Math.min(n - 1, Math.floor((px - L) / band))) };
  }

  function drawYGrid(svg, fr, ys) {
    ys.ticks.forEach((v) => {
      svgEl("line", { x1: fr.L, x2: fr.W - fr.R, y1: ys.f(v), y2: ys.f(v), stroke: v === 0 ? COLOR.base : COLOR.grid, "stroke-width": 1 }, svg);
      svgText({ x: fr.L - 6, y: ys.f(v) + 4, "text-anchor": "end", "font-size": 11, fill: COLOR.muted, style: "font-variant-numeric:tabular-nums" }, Math.round(v).toLocaleString("ja-JP"), svg);
    });
    svgText({ x: 4, y: 12, "font-size": 11, fill: COLOR.muted }, "万円", svg);
  }
  function drawXAxis(svg, fr, points, y) {
    let lastX = -1e9;
    points.forEach((p, i) => {
      const isFirst = i === 0;
      if (!isFirst && p.age % 10 !== 0) return;
      const x = fr.cx(i);
      const halfW = 18;
      if (!isFirst && x - halfW < lastX + 6) return;
      if (!isFirst && x + halfW > fr.W + 10) return;
      lastX = isFirst ? x + 58 : x + halfW;
      svgText({ x, y: y + 14, "text-anchor": isFirst ? "start" : "middle", "font-size": 11, fill: COLOR.ink2 }, isFirst ? `いま ${p.age}歳` : `${p.age}歳`, svg);
      svgText({ x, y: y + 27, "text-anchor": isFirst ? "start" : "middle", "font-size": 10, fill: COLOR.muted }, String(p.year), svg);
    });
  }
  function addCrosshair(svg, fr, top, bottom) {
    const band = svgEl("rect", { x: 0, y: top, width: Math.max(2, fr.band), height: bottom - top, fill: "#0b0b0b", "fill-opacity": 0.05, visibility: "hidden" }, svg);
    const line = svgEl("line", { x1: 0, x2: 0, y1: top, y2: bottom, stroke: COLOR.ink2, "stroke-width": 1, visibility: "hidden" }, svg);
    return (i) => {
      if (i == null) { band.setAttribute("visibility", "hidden"); line.setAttribute("visibility", "hidden"); return; }
      const x = fr.cx(i);
      band.setAttribute("x", x - fr.band / 2);
      line.setAttribute("x1", x); line.setAttribute("x2", x);
      band.setAttribute("visibility", "visible"); line.setAttribute("visibility", "visible");
    };
  }

  // 支出の積み上げの並び（下から）。住宅ローンの返済は、そのほかの借入れの隣に置く
  const SEGS = [
    { key: "living", label: "生活費", color: COLOR.living, get: (p) => p.exp.living },
    { key: "housing", label: "住居費（家賃・税金・修繕）", color: COLOR.housing, get: (p) => p.exp.housing - (p.exp.homeLoan || 0) },
    { key: "edu", label: "教育費", color: COLOR.edu, get: (p) => p.exp.edu },
    { key: "car", label: "車", color: COLOR.car, get: (p) => p.exp.car },
    { key: "other", label: "その他の予定出費", color: COLOR.other, get: (p) => p.exp.other },
    { key: "homeLoan", label: "住宅ローンの返済", color: COLOR.homeLoan, get: (p) => p.exp.homeLoan || 0 },
    { key: "loan", label: "そのほかの借入れの返済", color: COLOR.loan, get: (p) => p.exp.loan },
  ];

  // ② 収入と支出の推移
  function flowChart(r, W) {
    const pts = r.sim0.points, n = pts.length, fr = frame(n, W);
    const T = 20, B = 34, H = 250;
    // 退職金などの一時的な収入は線に含めず、目印で示す（目盛りが引き伸ばされないように）
    const regular = (p) => p.income - Math.round(p.inc.lump || 0);
    const maxV = Math.max(100, ...pts.map((p) => Math.max(regular(p), p.expense)));
    const ys = yScale(0, maxV, T, H - B);
    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "収入と支出の推移のグラフ。支出は下から生活費・住居費・教育費・車・その他・住宅ローンの返済・そのほかの借入れの積み上げ、収入は線。数字は下の表でも確認できます。" });
    drawYGrid(svg, fr, ys);

    // 支出が収入を上回った年（貯蓄が減る年）に、薄い帯を敷く
    pts.forEach((p, i) => {
      if (p.expense <= p.income) return;
      svgEl("rect", { x: fr.cx(i) - fr.band / 2, y: T, width: fr.band, height: H - B - T, fill: COLOR.critical, "fill-opacity": 0.07 }, svg);
    });
    const bw = Math.max(1, Math.min(24, fr.band - 2));
    const rad = Math.min(4, bw / 2);
    pts.forEach((p, i) => {
      const segs = SEGS.filter((s) => s.get(p) > 0);
      let base = 0;
      segs.forEach((s, si) => {
        const c = s.color;
        const v = s.get(p);
        const yTop = ys.f(base + v), yBot = ys.f(base);
        const gap = si > 0 ? 2 : 0;
        const hh = yBot - yTop - gap;
        base += v;
        if (hh <= 0) return;
        const x = fr.cx(i) - bw / 2;
        if (si === segs.length - 1 && rad > 0 && hh > rad) {
          const yb = yTop + hh;
          svgEl("path", { d: `M${x},${yb}V${yTop + rad}Q${x},${yTop} ${x + rad},${yTop}H${x + bw - rad}Q${x + bw},${yTop} ${x + bw},${yTop + rad}V${yb}Z`, fill: c }, svg);
        } else {
          svgEl("rect", { x, y: yTop, width: bw, height: hh, fill: c }, svg);
        }
      });
    });
    const d = pts.map((p, i) => (i ? "L" : "M") + fr.cx(i).toFixed(1) + "," + ys.f(regular(p)).toFixed(1)).join("");
    svgEl("path", { d, fill: "none", stroke: COLOR.income, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    pts.forEach((p, i) => {
      if (!(p.inc.lump > 0)) return;
      const x = fr.cx(i), y = ys.f(regular(p));
      svgEl("path", { d: `M${x},${y - 14}l6,6l-6,6l-6,-6Z`, fill: COLOR.income, stroke: COLOR.surface, "stroke-width": 2 }, svg);
      const left = x > fr.W * 0.6;
      const ly = T + 26;
      svgEl("line", { x1: x, x2: x, y1: y - 14, y2: ly + 4, stroke: COLOR.ink, "stroke-width": 1 }, svg);
      svgText({ x: x + (left ? -5 : 5), y: ly, "text-anchor": left ? "end" : "start", "font-size": 11, fill: COLOR.ink, stroke: COLOR.surface, "stroke-width": 3, "paint-order": "stroke" }, `＋退職金など ${man(p.inc.lump)}`, svg);
    });

    // 定年の線は、年表の「定年」と同じ年に引く。以前は誰でも65歳に「定年」と書いており、定年を60歳にした人や、
    // 働いていない人・定年を過ぎて働いている人（仕事をやめる年齢を仮置き）とも食い違っていた（2026-10-31 B4-5）
    const selfLane = (r.lanes || []).find((l) => l.label === "あなた");
    const rev = selfLane && selfLane.events.find((e) => e._ev === "retire");
    const ri = rev ? rev.offset : -1;
    if (ri > 0 && ri < n) {
      svgEl("line", { x1: fr.cx(ri), x2: fr.cx(ri), y1: T, y2: H - B, stroke: COLOR.base, "stroke-width": 1 }, svg);
      svgText({ x: fr.cx(ri) + 4, y: T + 10, "font-size": 11, fill: COLOR.ink2 }, rev.short === "定年" ? "定年" : "仕事をやめる", svg);
    }
    drawXAxis(svg, fr, pts, H - B);
    const cross = addCrosshair(svg, fr, T, H - B);
    return { svg, fr, cross };
  }

  // ③ 貯蓄残高の推移
  function balanceChart(r, W) {
    const s0 = r.sim0.points, sR = r.simR ? r.simR.points : null, n = s0.length, fr = frame(n, W);
    const T = 20, B = 34, H = 240;
    const vals = s0.map((p) => p.balance).concat(sR ? sR.map((p) => p.balance) : []);
    const ys = yScale(Math.min(0, ...vals), Math.max(100, ...vals), T, H - B);
    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "貯蓄残高の推移のグラフ。数字は下の表でも確認できます。" });

    if (ys.lo < 0) {
      svgEl("rect", { x: fr.L, y: ys.f(0), width: fr.W - fr.L - fr.R, height: H - B - ys.f(0), fill: COLOR.critical, "fill-opacity": 0.06 }, svg);
      svgText({ x: fr.L + 6, y: H - B - 8, "font-size": 11, fill: COLOR.ink2 }, "⚠ マイナス（不足）", svg);
    }
    s0.forEach((p, i) => {
      if (p.expense <= p.income) return;
      svgEl("rect", { x: fr.cx(i) - fr.band / 2, y: T, width: fr.band, height: H - B - T, fill: COLOR.critical, "fill-opacity": 0.07 }, svg);
    });
    drawYGrid(svg, fr, ys);

    const line = (points) => points.map((p, i) => (i ? "L" : "M") + fr.cx(i).toFixed(1) + "," + ys.f(p.balance).toFixed(1)).join("");
    const posLine = s0.map((p, i) => (i ? "L" : "M") + fr.cx(i).toFixed(1) + "," + ys.f(Math.max(0, p.balance)).toFixed(1)).join("");
    svgEl("path", { d: `${posLine}L${fr.cx(n - 1)},${ys.f(0)}L${fr.cx(0)},${ys.f(0)}Z`, fill: COLOR.balance, "fill-opacity": 0.1 }, svg);
    if (sR) svgEl("path", { d: line(sR), fill: "none", stroke: COLOR.scenario, "stroke-width": 2, "stroke-dasharray": "6 4", "stroke-linejoin": "round" }, svg);
    svgEl("path", { d: line(s0), fill: "none", stroke: COLOR.balance, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);

    const last = s0[n - 1];
    const lx = fr.cx(n - 1), lyv = ys.f(last.balance);
    svgEl("circle", { cx: lx, cy: lyv, r: 4, fill: COLOR.balance, stroke: COLOR.surface, "stroke-width": 2 }, svg);
    // グラフの中の文字は、線にもほかの文字にも触れない場所のうち、指している点にいちばん近いところへ置く。
    // 以前は「点の少し上」に決め打ちしていて、下がっていく線と重なって読めなかった（2026-12-13）
    const lines = [s0, sR].filter(Boolean).map((points) => points.map((p, i) => [fr.cx(i), ys.f(p.balance)]));
    const taken = [];   // 先に置いた文字と点の場所 { x0, x1, y0, y1 }
    const boxOf = (x, y, w) => ({ x0: x - w, x1: x, y0: y - 13, y1: y + 4 });   // x は文字の右端、y は文字の下端の線
    const clear = (c) => taken.every((t) => t.x1 < c.x0 || t.x0 > c.x1 || t.y1 < c.y0 || t.y0 > c.y1)
      && lines.every((pts) => pts.every(([bx, by], i) => {
        if (i === 0) return true;
        const [ax, ay] = pts[i - 1];
        if (bx < c.x0 || ax > c.x1) return true;
        // 文字の幅に入っているぶんだけの、線の高さの範囲
        const at = (q) => ay + (by - ay) * (Math.min(Math.max(q, ax), bx) - ax) / (bx - ax);
        return Math.max(at(c.x0), at(c.x1)) < c.y0 || Math.min(at(c.x0), at(c.x1)) > c.y1;
      }));
    // 点 (px, py) を指す文字を置く。maxX は文字の右端の限界、fallback はどこにも空きが無いときの場所（白い縁取りで読めるようにしてある）
    function placeLabel(text, px, py, maxX, fallback) {
      const w = textWidth(text, 12) + 4;
      let best = null;
      for (let x = maxX; x - w >= fr.L; x -= 4) {
        for (let y = T + 12; y <= H - B - 4; y += 2) {
          const c = boxOf(x, y, w);
          const dx = Math.max(c.x0 - px, px - c.x1, 0), dy = Math.max(c.y0 - py, py - c.y1, 0);
          const d = Math.hypot(dx, dy);
          // 同じ近さなら、点の真横・真上に中心が寄っているほう
          const score = d + Math.abs((c.x0 + c.x1) / 2 - px) * 0.05 + Math.abs(y - 4 - py) * 0.05;
          if (d >= 6 && (best === null || score < best.score) && clear(c)) best = { x, y, score };
        }
      }
      const pos = best || fallback;
      taken.push(boxOf(pos.x, pos.y, w));
      svgText({ x: pos.x, y: pos.y, "text-anchor": "end", "font-size": 12, fill: COLOR.ink, "font-weight": 700, stroke: COLOR.surface, "stroke-width": 3, "paint-order": "stroke" }, text, svg);
    }
    if (ys.lo < 0) taken.push(boxOf(fr.L + 6 + textWidth("⚠ マイナス（不足）", 11), H - B - 8, textWidth("⚠ マイナス（不足）", 11)));
    taken.push({ x0: lx - 5, x1: lx + 5, y0: lyv - 5, y1: lyv + 5 });

    if (r.sim0.shortageAge !== null) {
      const si = s0.findIndex((p) => p.age === r.sim0.shortageAge);
      const sx = fr.cx(si), sy = ys.f(0);
      svgEl("circle", { cx: sx, cy: sy, r: 5, fill: COLOR.critical, stroke: COLOR.surface, "stroke-width": 2 }, svg);
      taken.push({ x0: sx - 6, x1: sx + 6, y0: sy - 6, y1: sy + 6 });
      const text = `⚠ ${r.sim0.shortageAge}歳で不足`;
      placeLabel(text, sx, sy, W - 2, { x: Math.min(W - 2, sx + 8 + textWidth(text, 12)), y: sy - 8 });
    }
    placeLabel(`${last.age}歳 ${KSX.balanceText(last)}`, lx, lyv, lx - 6, { x: lx - 6, y: lyv + (lyv < T + 24 ? 16 : -8) });
    drawXAxis(svg, fr, s0, H - B);
    const cross = addCrosshair(svg, fr, T, H - B);
    return { svg, fr, cross };
  }

  // 吹き出しの中身
  function tipContent(r, i) {
    const p = r.sim0.points[i];
    const pr = r.simR ? r.simR.points[i] : null;
    const box = document.createDocumentFragment();
    box.appendChild(h("div", "tip-head", `${p.year}年（${p.age}歳）`));
    const row = (key, label, value, cls) => {
      const d = h("div", "tip-row" + (cls ? " " + cls : ""));
      const k = h("span", "tip-key " + key.type);
      if (key.color) k.style.setProperty("--c", key.color);
      d.appendChild(k);
      d.appendChild(h("b", null, value));
      d.appendChild(h("span", "tip-label", label));
      box.appendChild(d);
    };
    row({ type: "line", color: COLOR.income }, "収入（手取り・一時金を含む）", man(p.income));
    if (p.inc.lump > 0) row({ type: "none" }, "※退職金などの一時金は、線には含めず◆で表示しています", "", "sub");
    [["work", "本人の仕事"], ["spouse", "配偶者の仕事"], ["pension", "年金"], ["allowance", "児童手当"], ["lump", "退職金など"]].forEach(([k, l]) => {
      if (p.inc[k] > 0) row({ type: "none" }, l, man(p.inc[k]), "sub");
    });
    row({ type: "none" }, "支出", man(p.expense));
    SEGS.forEach((s) => {
      const v = s.get(p);
      if (v > 0) row({ type: "rect", color: s.color }, s.label + (s.key === "housing" && p.exp.repair > 0 ? `（うち修繕 ${man(p.exp.repair)}）` : ""), man(v), "sub");
    });
    const flow = p.income - p.expense;
    row({ type: "none" }, flow >= 0 ? "その年の収支（黒字）" : "その年の収支（赤字）", (flow >= 0 ? "＋" : "−") + man(Math.abs(flow)), "flow");
    row({ type: "line", color: COLOR.balance }, "貯蓄残高（運用しない場合）", KSX.balanceText(p));
    if (pr) row({ type: "dash", color: COLOR.scenario }, `貯蓄残高（年${r.ret}%運用・保証なし）`, KSX.balanceText(pr));
    const evs = [];
    r.lanes.forEach((lane) => lane.events.forEach((ev) => { if (ev.offset === i) evs.push(ev.text); }));
    if (r.sim0.shortageAge === p.age) evs.push("⚠ 貯蓄が底をつく見込み");
    if (evs.length) {
      const e = h("div", "tip-events");
      evs.forEach((t) => e.appendChild(h("div", null, "● " + t)));
      box.appendChild(e);
    }
    return box;
  }

  function legend(items) {
    const d = h("div", "viz-legend");
    items.forEach((it) => {
      const s = h("span", "viz-legend-item");
      const k = h("span", "tip-key " + it.type);
      k.style.setProperty("--c", it.color);
      s.appendChild(k);
      s.appendChild(document.createTextNode(it.label));
      d.appendChild(s);
    });
    return d;
  }

  const balanceLegend = (r) => [{ type: "line", color: COLOR.balance, label: "運用しない場合" }].concat(
    r.simR ? [{ type: "dash", color: COLOR.scenario, label: `年${r.ret}%で運用した場合（保証されません）` }] : [],
    [{ type: "band", color: COLOR.critical, label: "支出が収入を上回る年（貯蓄が減る）" }]);

  // 描く幅が変わったら描き直す
  function watchSize(el, draw) {
    draw();
    if (!window.ResizeObserver) return;
    let raf = 0;
    new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }).observe(el);
  }

  // 結果画面の先頭の、操作なしの貯蓄残高のグラフ。年ごとの内訳は「お金の流れ」の章（mount）で見る
  function mountBalance(root, r) {
    const box = h("div", "viz-box");
    root.replaceChildren(legend(balanceLegend(r)), box);
    let lastW = 0;
    watchSize(root, () => {
      const W = Math.max(260, Math.floor(box.clientWidth));
      if (W === lastW) return;
      lastW = W;
      box.replaceChildren(balanceChart(r, W).svg);
    });
  }

  // トップの、例の家庭の見通し。藍色の地に白い線で、細かい目盛りは省く（数字は計算の結果そのもの）
  function heroChart(r) {
    const pts = r.sim0.points, n = pts.length, W = 360, H = 214, L = 8, R = 8, T = 34, B = 24;
    const INK = "#ffffff", SUB = "#c9d8e4", BAD = "#ffb4a8", GROUND = "#123c60";
    const vals = pts.map((p) => p.balance), lo = Math.min(0, ...vals), hi = Math.max(100, ...vals);
    const X = (i) => L + (W - L - R) * i / (n - 1), Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
    const short = r.sim0.shortageAge, y0 = Y(0);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `例の家庭の貯蓄残高の見通しのグラフ。${pts[0].age}歳から${pts[n - 1].age}歳まで。${KSX.conclusionText(r)}。` });
    const line = pts.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + "," + Y(p.balance).toFixed(1)).join("");
    // 0円より上（残高あり）と下（不足）を塗り分ける
    const area = (f) => pts.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + "," + Y(f(p.balance)).toFixed(1)).join("") + `L${X(n - 1)},${y0}L${X(0)},${y0}Z`;
    svgEl("path", { d: area((v) => Math.max(0, v)), fill: INK, "fill-opacity": 0.14 }, svg);
    svgEl("path", { d: area((v) => Math.min(0, v)), fill: BAD, "fill-opacity": 0.25 }, svg);
    const mark = (ev, label) => {
      if (!ev || ev.offset <= 0 || ev.offset >= n) return;
      const x = X(ev.offset);
      svgEl("line", { x1: x, x2: x, y1: 20, y2: H - B, stroke: SUB, "stroke-width": 1, "stroke-dasharray": "2 3" }, svg);
      svgText({ x, y: 14, "text-anchor": "middle", "font-size": 12, fill: INK }, label, svg);
    };
    const all = r.lanes.reduce((xs, l) => xs.concat(l.events), []);
    mark(all.find((e) => e._stage === "univ"), "大学入学");
    mark(r.lanes[0].events.find((e) => e._ev === "retire"), "定年");
    svgEl("line", { x1: L, x2: W - R, y1: y0, y2: y0, stroke: SUB }, svg);
    svgEl("path", { d: line, fill: "none", stroke: INK, "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    svgText({ x: L, y: y0 + 14, "font-size": 11, fill: SUB }, "0円", svg);
    if (short !== null) {
      const i = pts.findIndex((p) => p.age === short), left = X(i) > W / 2;
      svgEl("circle", { cx: X(i), cy: y0, r: 6, fill: BAD, stroke: GROUND, "stroke-width": 2 }, svg);
      svgText({ x: X(i) + (left ? -10 : 10), y: left ? y0 + 21 : y0 - 12, "text-anchor": left ? "end" : "start", "font-size": 14, "font-weight": 700, fill: BAD }, `${short}歳で不足`, svg);
    }
    pts.forEach((p, i) => {
      const end = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
      if (end === "middle" && (p.age % 10 !== 0 || i < 5 || i > n - 6)) return;
      svgText({ x: X(i), y: H - 6, "text-anchor": end, "font-size": 11, fill: SUB }, `${p.age}歳`, svg);
    });
    return svg;
  }

  // 結果画面に組み込む（操作つき）
  function mount(root, r) {
    root.replaceChildren();

    const defs = [
      {
        title: "収入と支出の推移", sub: "1年あたり（万円）。棒＝支出の内訳、線＝収入", build: flowChart,
        legend: [{ type: "line", color: COLOR.income, label: "収入（手取り）" }]
          .concat(SEGS.map((s) => ({ type: "rect", color: s.color, label: s.key === "housing" ? "住居費（家賃・税金・修繕）" : s.label })))
          .concat([{ type: "band", color: COLOR.critical, label: "支出が収入を上回る年（貯蓄が減る）" }]),
      },
      {
        title: "貯蓄残高の推移", sub: "各年の終わりの残高（万円）", build: balanceChart,
        legend: balanceLegend(r),
      },
    ];

    const state = { idx: 0 };
    const charts = defs.map((def) => {
      const card = h("section", "viz-card");
      card.appendChild(h("h3", "viz-title", def.title));
      card.appendChild(h("p", "viz-sub", def.sub));
      if (def.legend) card.appendChild(legend(def.legend));
      const box = h("div", "viz-box");
      box.tabIndex = 0;
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", `${def.title}。左右の矢印キーで年を選ぶと、その年の内訳を表示します。`);
      const tip = h("div", "viz-tip");
      tip.hidden = true;
      tip.setAttribute("aria-live", "polite");
      card.appendChild(box);
      root.appendChild(card);
      return { def, box, tip, chart: null };
    });

    const n = r.sim0.points.length;
    let lastW = 0;
    function draw() {
      const W = Math.max(260, Math.floor(charts[0].box.clientWidth));
      if (W === lastW) return;
      lastW = W;
      const narrow = W < 480;
      charts.forEach((c) => {
        c.chart = c.def.build(r, W);
        c.box.classList.toggle("narrow", narrow);
        c.box.replaceChildren(c.chart.svg, c.tip);
        if (c.tip.hidden === false) c.chart.cross(state.idx);
      });
    }
    function select(i, active, px) {
      state.idx = i;
      charts.forEach((c) => c.chart.cross(i));
      charts.forEach((c) => { if (c !== active) c.tip.hidden = true; });
      if (!active) return;
      active.tip.replaceChildren(tipContent(r, i));
      active.tip.hidden = false;
      if (active.box.classList.contains("narrow")) { active.tip.style.left = ""; return; }
      const bw = active.box.clientWidth, tw = active.tip.offsetWidth;
      const x = px != null ? px : active.chart.fr.cx(i);
      let left = x > bw / 2 ? x - tw - 12 : x + 12;
      active.tip.style.left = Math.max(0, Math.min(bw - tw, left)) + "px";
    }
    function clear() {
      charts.forEach((c) => {
        if (c.box.classList.contains("narrow") && !c.tip.hidden) return; // 狭い画面ではパネルを残す（レイアウトが跳ねないように）
        c.chart.cross(null);
        c.tip.hidden = true;
      });
    }

    charts.forEach((c) => {
      const onPointer = (e) => {
        const rect = c.box.getBoundingClientRect();
        const px = e.clientX - rect.left;
        select(c.chart.fr.idxAt(px), c, px);
      };
      c.box.addEventListener("pointermove", onPointer);
      c.box.addEventListener("pointerdown", onPointer);
      c.box.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && document.activeElement !== c.box) clear(); });
      c.box.addEventListener("focus", () => select(state.idx, c));
      c.box.addEventListener("blur", clear);
      c.box.addEventListener("keydown", (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 5, PageUp: -5 }[e.key];
        let i = state.idx;
        if (step) i += step;
        else if (e.key === "Home") i = 0;
        else if (e.key === "End") i = n - 1;
        else if (e.key === "Escape") { clear(); return; }
        else return;
        e.preventDefault();
        select(Math.max(0, Math.min(n - 1, i)), c);
      });
    });

    watchSize(root, draw);
  }

  // PDF（印刷）用：操作なしのグラフ
  function staticHTML(r, W) {
    const wrap = document.createElement("div");
    [["収入と支出の推移（1年あたり・万円）　線＝収入（手取り）／棒＝支出（下から生活費・住居費・教育費・車・その他・住宅ローンの返済・そのほかの借入れ）", flowChart], ["貯蓄残高の推移（万円）" + (r.simR ? `　実線＝運用しない場合／点線＝年${r.ret}%（保証されません）` : ""), balanceChart]].forEach(([title, build]) => {
      // 印刷でページの境目に割れないよう、1枚ずつ figure にまとめる
      const fig = document.createElement("figure");
      fig.className = "memo-chart";
      fig.appendChild(h("figcaption", "memo-chart-title", title));
      fig.appendChild(build(r, W).svg);
      wrap.appendChild(fig);
    });
    return wrap.innerHTML;
  }

  window.KSV = { mount, mountBalance, heroChart, staticHTML, COLOR };
})();
