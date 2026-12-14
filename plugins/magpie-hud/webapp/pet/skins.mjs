// 互动桌宠「小鹊（Pip）」高工艺矢量皮肤引擎（128x128 精细多层渐变 + 柔光轮廓 + 拟真眼动追踪，零外部图片依赖）
// 皮肤：cyber（赛博灵鹊） | ink（水墨团鹊） | spirit（极简星灵） | pixel（像素机甲鹊） | mecha（星轨灵鹊）
// 状态：idle | sleep | working | waiting | happy | alert
import { svgEl } from "../shared/components.mjs";

export const PET_SKIN_META = [
  { id: "cyber", name: "赛博灵鹊", desc: "深空星眸 + 流光羽翼 + 全息工作护目镜（推荐）" },
  { id: "mecha", name: "星轨灵鹊", desc: "鎏金星盘光环 + 翡翠晶核，旗舰动态观星伴侣" },
  { id: "ink", name: "水墨团鹊", desc: "宣纸润白配靛青翎羽与朱砂微醺，东方雅致美学" },
  { id: "spirit", name: "极简星灵", desc: "星云光球 + 倾斜行星光环，通透轻盈桌面伴侣" },
  { id: "pixel", name: "像素机甲", desc: "精致复古像素小鹊，LED 护目镜与能量呆毛" },
];

function addExpressiveEyes(g, mood, { lx = 50, rx = 78, y = 60, iris = "#38bdf8", happyColor = "#34d399" } = {}) {
  if (mood === "happy") {
    g.append(
      svgEl("path", { d: `M${lx - 7} ${y + 2} Q${lx} ${y - 6} ${lx + 7} ${y + 2}`, fill: "none", stroke: happyColor, "stroke-width": "3.4", "stroke-linecap": "round" }),
      svgEl("path", { d: `M${rx - 7} ${y + 2} Q${rx} ${y - 6} ${rx + 7} ${y + 2}`, fill: "none", stroke: happyColor, "stroke-width": "3.4", "stroke-linecap": "round" }),
    );
    return;
  }
  if (mood === "sleep") {
    g.append(
      svgEl("path", { d: `M${lx - 6} ${y} Q${lx} ${y + 4.5} ${lx + 6} ${y}`, fill: "none", stroke: iris, "stroke-width": "2.8", "stroke-linecap": "round", opacity: "0.8" }),
      svgEl("path", { d: `M${rx - 6} ${y} Q${rx} ${y + 4.5} ${rx + 6} ${y}`, fill: "none", stroke: iris, "stroke-width": "2.8", "stroke-linecap": "round", opacity: "0.8" }),
    );
    return;
  }
  const eyes = svgEl("g", { class: "pet-eyes" });
  const rxR = mood === "waiting" ? 7.2 : 6.4;
  const ryR = mood === "waiting" ? 7.8 : 7.0;
  // 深邃眼白底 + 可阻尼追踪指针的虹膜瞳孔组
  eyes.append(
    svgEl("ellipse", { cx: lx, cy: y, rx: rxR, ry: ryR, fill: "#090d16" }),
    svgEl("ellipse", { cx: rx, cy: y, rx: rxR, ry: ryR, fill: "#090d16" }),
  );
  const pupils = svgEl("g", { class: "pet-pupils" });
  pupils.append(
    svgEl("circle", { cx: lx, cy: y + 0.5, r: rxR - 1.4, fill: iris }),
    svgEl("circle", { cx: rx, cy: y + 0.5, r: rxR - 1.4, fill: iris }),
    svgEl("circle", { cx: lx, cy: y + 1.2, r: 2.5, fill: "#0b1120", opacity: "0.75" }),
    svgEl("circle", { cx: rx, cy: y + 1.2, r: 2.5, fill: "#0b1120", opacity: "0.75" }),
    svgEl("circle", { cx: lx - 2.1, cy: y - 2.3, r: 2.2, fill: "#ffffff" }),
    svgEl("circle", { cx: rx - 2.1, cy: y - 2.3, r: 2.2, fill: "#ffffff" }),
    svgEl("circle", { cx: lx + 2.1, cy: y + 2.4, r: 1.0, fill: "rgba(255,255,255,0.8)" }),
    svgEl("circle", { cx: rx + 2.1, cy: y + 2.4, r: 1.0, fill: "rgba(255,255,255,0.8)" }),
  );
  eyes.append(pupils);
  g.append(eyes);
}

function renderCyber(svg, mood) {
  const defs = svgEl("defs");

  const bodyGrad = svgEl("radialGradient", { id: "cy-body", cx: "38%", cy: "28%", r: "74%" });
  bodyGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#334670" }),
    svgEl("stop", { offset: "58%", "stop-color": "#18233d" }),
    svgEl("stop", { offset: "100%", "stop-color": "#0b101d" }),
  );

  const bellyGrad = svgEl("linearGradient", { id: "cy-belly", x1: "0%", y1: "0%", x2: "0%", y2: "100%" });
  bellyGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#ffffff" }),
    svgEl("stop", { offset: "100%", "stop-color": "#dbeafe" }),
  );

  const neonGrad = svgEl("linearGradient", { id: "cy-neon", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  neonGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#38bdf8" }),
    svgEl("stop", { offset: "55%", "stop-color": "#6366f1" }),
    svgEl("stop", { offset: "100%", "stop-color": "#a855f7" }),
  );

  const auraGrad = svgEl("radialGradient", { id: "cy-aura", cx: "50%", cy: "50%", r: "50%" });
  auraGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": mood === "waiting" ? "rgba(245,158,11,0.34)" : "rgba(56,189,248,0.28)" }),
    svgEl("stop", { offset: "100%", "stop-color": "rgba(56,189,248,0)" }),
  );

  defs.append(bodyGrad, bellyGrad, neonGrad, auraGrad);
  svg.append(defs);

  // 柔和氛围光晕 + 悬浮接地投影
  svg.append(
    svgEl("circle", { cx: 64, cy: 66, r: 46, fill: "url(#cy-aura)" }),
    svgEl("ellipse", { cx: 64, cy: 115, rx: 28, ry: 5.5, fill: "rgba(15, 23, 42, 0.42)", class: "pet-shadow" }),
  );

  const bodyG = svgEl("g", { class: "pet-body-group" });

  // 流光双尾羽
  bodyG.append(
    svgEl("path", { d: "M84 78 Q112 64 118 72 Q107 82 114 88 Q98 92 82 88 Z", fill: "url(#cy-neon)", class: "pet-tail", opacity: "0.94" }),
    svgEl("path", { d: "M86 81 Q106 73 113 75", fill: "none", stroke: "#e0f2fe", "stroke-width": "1.6", "stroke-linecap": "round", opacity: "0.72" }),
  );

  // 灵动冠羽天线
  bodyG.append(
    svgEl("path", { d: "M61 28 Q56 12 69 13", fill: "none", stroke: "url(#cy-neon)", "stroke-width": "3.2", "stroke-linecap": "round" }),
    svgEl("circle", { cx: 70, cy: 13, r: 4.2, fill: mood === "waiting" ? "#fbbf24" : "#38bdf8", class: "pet-antenna-dot" }),
    svgEl("circle", { cx: 69, cy: 12, r: 1.4, fill: "#ffffff" }),
  );

  // 圆润躯干 + 柔光描边
  const strokeCol = mood === "waiting" ? "#f59e0b" : mood === "working" ? "#34d399" : "#60a5fa";
  bodyG.append(svgEl("path", {
    d: "M28 66 C28 36 45 25 64 25 C83 25 100 36 100 66 C100 92 86 105 64 105 C42 105 28 92 28 66 Z",
    fill: "url(#cy-body)",
    stroke: strokeCol,
    "stroke-width": "2",
    "stroke-opacity": "0.7",
  }));

  // 顶部羽毛高光弧
  bodyG.append(svgEl("path", {
    d: "M41 34 Q64 25 87 34",
    fill: "none",
    stroke: "rgba(255,255,255,0.22)",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
  }));

  // 喜鹊柔白腹羽（心形圆弧）
  bodyG.append(svgEl("path", {
    d: "M40 78 C40 61 51 56 64 56 C77 56 88 61 88 78 C88 94 78 102 64 102 C50 102 40 94 40 78 Z",
    fill: "url(#cy-belly)",
    opacity: "0.96",
  }));

  // 左右羽翼（带渐变流光边）
  bodyG.append(
    svgEl("path", { d: "M30 62 C15 67 16 86 31 89 C34 80 34 70 30 62 Z", fill: "#16223b", stroke: "#38bdf8", "stroke-width": "1.6", class: "pet-wing-l" }),
    svgEl("path", { d: "M98 62 C113 67 112 86 97 89 C94 80 94 70 98 62 Z", fill: "#16223b", stroke: "#a855f7", "stroke-width": "1.6", class: "pet-wing-r" }),
  );

  // 脸颊微晕
  bodyG.append(
    svgEl("ellipse", { cx: 39, cy: 67, rx: 5.5, ry: 3.2, fill: "#f472b6", opacity: mood === "happy" ? "0.65" : "0.34" }),
    svgEl("ellipse", { cx: 89, cy: 67, rx: 5.5, ry: 3.2, fill: "#f472b6", opacity: mood === "happy" ? "0.65" : "0.34" }),
  );

  // 星眸与圆润金喙
  addExpressiveEyes(bodyG, mood, { lx: 50, rx: 78, y: 57, iris: "#38bdf8", happyColor: "#34d399" });
  bodyG.append(
    svgEl("path", { d: "M58 63 Q64 60 70 63 Q67 71 64 72 Q61 71 58 63 Z", fill: "#fbbf24", stroke: "#d97706", "stroke-width": "0.9" }),
    svgEl("path", { d: "M61 63.5 Q64 62 67 63.5", fill: "none", stroke: "#fef3c7", "stroke-width": "1.1", "stroke-linecap": "round" }),
  );

  // 工作中放下全息半透明护目镜
  if (mood === "working") {
    bodyG.append(
      svgEl("rect", { x: 37, y: 48, width: 54, height: 17, rx: 8.5, fill: "rgba(56,189,248,0.22)", stroke: "#38bdf8", "stroke-width": "1.8", class: "pet-visor" }),
      svgEl("line", { x1: 44, y1: 56.5, x2: 56, y2: 56.5, stroke: "#bae6fd", "stroke-width": "2.2", "stroke-linecap": "round" }),
      svgEl("line", { x1: 72, y1: 56.5, x2: 84, y2: 56.5, stroke: "#bae6fd", "stroke-width": "2.2", "stroke-linecap": "round" }),
    );
  }

  // 小爪爪
  bodyG.append(
    svgEl("path", { d: "M53 104 L51 110 M56 104 L56 110", stroke: "#fbbf24", "stroke-width": "2.5", "stroke-linecap": "round" }),
    svgEl("path", { d: "M72 104 L72 110 M75 104 L77 110", stroke: "#fbbf24", "stroke-width": "2.5", "stroke-linecap": "round" }),
  );

  svg.append(bodyG);
}

function renderInk(svg, mood) {
  const defs = svgEl("defs");
  const paper = svgEl("radialGradient", { id: "ink-paper", cx: "40%", cy: "30%", r: "70%" });
  paper.append(
    svgEl("stop", { offset: "0%", "stop-color": "#ffffff" }),
    svgEl("stop", { offset: "100%", "stop-color": "#e2e8f0" }),
  );
  const inkHead = svgEl("linearGradient", { id: "ink-head", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  inkHead.append(
    svgEl("stop", { offset: "0%", "stop-color": "#334155" }),
    svgEl("stop", { offset: "100%", "stop-color": "#0f172a" }),
  );
  defs.append(paper, inkHead);
  svg.append(defs);

  svg.append(svgEl("ellipse", { cx: 64, cy: 114, rx: 28, ry: 5.5, fill: "rgba(15, 23, 42, 0.3)", class: "pet-shadow" }));
  const bodyG = svgEl("g", { class: "pet-body-group" });

  // 靛青尾羽
  bodyG.append(svgEl("path", { d: "M84 76 Q116 60 112 82 Q100 92 83 88 Z", fill: "#1e3a5f", class: "pet-tail" }));
  // 圆润宣纸团子身
  bodyG.append(svgEl("circle", { cx: 64, cy: 68, r: 38, fill: "url(#ink-paper)", stroke: "#1e293b", "stroke-width": "2.4" }));
  // 墨色头冠
  bodyG.append(svgEl("path", { d: "M27 63 C27 36 47 28 64 28 C81 28 101 36 101 63 C87 51 78 48 64 48 C50 48 41 51 27 63 Z", fill: "url(#ink-head)" }));
  // 羽翼
  bodyG.append(
    svgEl("ellipse", { cx: 29, cy: 73, rx: 8, ry: 14, fill: "#1e3a5f", transform: "rotate(14 29 73)", class: "pet-wing-l" }),
    svgEl("ellipse", { cx: 99, cy: 73, rx: 8, ry: 14, fill: "#1e3a5f", transform: "rotate(-14 99 73)", class: "pet-wing-r" }),
  );
  // 朱砂腮红
  bodyG.append(
    svgEl("circle", { cx: 40, cy: 70, r: 5.5, fill: "#ef4444", opacity: "0.38" }),
    svgEl("circle", { cx: 88, cy: 70, r: 5.5, fill: "#ef4444", opacity: "0.38" }),
  );
  addExpressiveEyes(bodyG, mood, { lx: 51, rx: 77, y: 63, iris: "#38bdf8", happyColor: "#0f172a" });
  bodyG.append(svgEl("path", { d: "M59 68 Q64 65 69 68 L64 76 Z", fill: "#f59e0b" }));
  if (mood === "working") {
    bodyG.append(svgEl("path", { d: "M35 45 Q64 38 93 45", fill: "none", stroke: "#dc2626", "stroke-width": "4", "stroke-linecap": "round" }));
  }
  svg.append(bodyG);
}

function renderPixel(svg, mood) {
  svg.append(svgEl("rect", { x: 36, y: 112, width: 56, height: 5, fill: "rgba(99,132,255,0.28)", class: "pet-shadow" }));
  const bodyG = svgEl("g", { class: "pet-body-group", "shape-rendering": "crispEdges" });
  const px = (x, y, w, h, fill) => svgEl("rect", { x, y, width: w, height: h, fill });
  bodyG.append(
    px(42, 26, 44, 10, "#1e293b"),
    px(32, 36, 64, 48, "#1e293b"),
    px(38, 84, 52, 16, "#1e293b"),
    px(42, 64, 44, 32, "#f1f5f9"),
    px(22, 52, 10, 26, "#38bdf8"),
    px(96, 52, 10, 26, "#8b5cf6"),
    px(100, 70, 16, 10, "#38bdf8"),
    px(58, 16, 10, 10, mood === "waiting" ? "#f59e0b" : "#34d399"),
    px(58, 58, 12, 8, "#fbbf24"),
    px(48, 100, 8, 8, "#f59e0b"),
    px(72, 100, 8, 8, "#f59e0b"),
  );
  const eyeCol = mood === "happy" ? "#34d399" : mood === "waiting" ? "#fbbf24" : "#38bdf8";
  if (mood === "sleep") {
    bodyG.append(px(42, 50, 14, 4, eyeCol), px(72, 50, 14, 4, eyeCol));
  } else {
    bodyG.append(px(44, 45, 11, 11, eyeCol), px(73, 45, 11, 11, eyeCol), px(46, 47, 4, 4, "#ffffff"), px(75, 47, 4, 4, "#ffffff"));
  }
  if (mood === "working") {
    bodyG.append(px(36, 42, 56, 16, "rgba(56,189,248,0.28)"));
  }
  svg.append(bodyG);
}

function renderSpirit(svg, mood) {
  const defs = svgEl("defs");
  const rg = svgEl("radialGradient", { id: "sp-core", cx: "35%", cy: "30%", r: "70%" });
  rg.append(
    svgEl("stop", { offset: "0%", "stop-color": mood === "waiting" ? "#fde68a" : "#bae6fd" }),
    svgEl("stop", { offset: "52%", "stop-color": mood === "waiting" ? "#f59e0b" : "#6366f1" }),
    svgEl("stop", { offset: "100%", "stop-color": "#1e1b4b" }),
  );
  defs.append(rg);
  svg.append(defs);

  svg.append(svgEl("ellipse", { cx: 64, cy: 113, rx: 24, ry: 4.5, fill: "rgba(99,102,241,0.3)", class: "pet-shadow" }));
  const bodyG = svgEl("g", { class: "pet-body-group" });
  bodyG.append(
    svgEl("ellipse", { cx: 64, cy: 66, rx: 50, ry: 18, fill: "none", stroke: "#818cf8", "stroke-width": "2.2", opacity: "0.65", transform: "rotate(-18 64 66)", class: "pet-orbit-ring" }),
    svgEl("circle", { cx: 64, cy: 66, r: 32, fill: "url(#sp-core)", stroke: "rgba(255,255,255,0.45)", "stroke-width": "1.6" }),
  );
  addExpressiveEyes(bodyG, mood, { lx: 53, rx: 75, y: 65, iris: "#ffffff", happyColor: "#ffffff" });
  svg.append(bodyG);
}

function renderMecha(svg, mood) {
  const defs = svgEl("defs");
  const coreGrad = svgEl("radialGradient", { id: "mc-body", cx: "36%", cy: "26%", r: "74%" });
  coreGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#1e3a4c" }),
    svgEl("stop", { offset: "60%", "stop-color": "#0f1e2e" }),
    svgEl("stop", { offset: "100%", "stop-color": "#070d17" }),
  );
  const goldGrad = svgEl("linearGradient", { id: "mc-gold", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  goldGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#fde68a" }),
    svgEl("stop", { offset: "50%", "stop-color": "#f59e0b" }),
    svgEl("stop", { offset: "100%", "stop-color": "#b45309" }),
  );
  const tealGrad = svgEl("linearGradient", { id: "mc-teal", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  tealGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#34d399" }),
    svgEl("stop", { offset: "100%", "stop-color": "#06b6d4" }),
  );
  defs.append(coreGrad, goldGrad, tealGrad);
  svg.append(defs);

  svg.append(svgEl("ellipse", { cx: 64, cy: 115, rx: 28, ry: 5, fill: "rgba(6, 182, 212, 0.28)", class: "pet-shadow" }));
  const bodyG = svgEl("g", { class: "pet-body-group" });

  // 背后鎏金星轨环
  bodyG.append(
    svgEl("circle", { cx: 64, cy: 64, r: 44, fill: "none", stroke: "url(#mc-gold)", "stroke-width": "1.6", "stroke-dasharray": "8 4 2 4", opacity: "0.78", class: "pet-orbit-ring" }),
    svgEl("circle", { cx: 64, cy: 18, r: 3.4, fill: mood === "waiting" ? "#fbbf24" : "#34d399" }),
  );

  // 翎羽尾翼
  bodyG.append(
    svgEl("path", { d: "M84 78 L116 66 L108 79 L115 88 L83 88 Z", fill: "url(#mc-teal)", class: "pet-tail", opacity: "0.9" }),
  );

  // 鎏金镶边躯体
  bodyG.append(svgEl("path", {
    d: "M30 66 C30 37 46 26 64 26 C82 26 98 37 98 66 C98 92 85 104 64 104 C43 104 30 92 30 66 Z",
    fill: "url(#mc-body)",
    stroke: "url(#mc-gold)",
    "stroke-width": "2.2",
  }));

  // 胸前翡翠晶核与雪白腹羽
  bodyG.append(
    svgEl("path", { d: "M42 78 C42 63 52 58 64 58 C76 58 86 63 86 78 C86 93 77 101 64 101 C51 101 42 93 42 78 Z", fill: "#f8fafc", opacity: "0.95" }),
    svgEl("polygon", { points: "64,74 70,81 64,88 58,81", fill: "url(#mc-teal)", stroke: "#0f172a", "stroke-width": "1" }),
  );

  // 机甲羽翼
  bodyG.append(
    svgEl("path", { d: "M31 61 L15 69 L22 86 L32 88 Z", fill: "#0f1e2e", stroke: "url(#mc-gold)", "stroke-width": "1.6", class: "pet-wing-l" }),
    svgEl("path", { d: "M97 61 L113 69 L106 86 L96 88 Z", fill: "#0f1e2e", stroke: "url(#mc-gold)", "stroke-width": "1.6", class: "pet-wing-r" }),
  );

  addExpressiveEyes(bodyG, mood, { lx: 50, rx: 78, y: 56, iris: "#34d399", happyColor: "#fde68a" });
  bodyG.append(
    svgEl("path", { d: "M58 62 Q64 59 70 62 L64 71 Z", fill: "url(#mc-gold)" }),
  );

  if (mood === "working") {
    bodyG.append(
      svgEl("rect", { x: 37, y: 47, width: 54, height: 17, rx: 8.5, fill: "rgba(52,211,153,0.22)", stroke: "#34d399", "stroke-width": "1.8", class: "pet-visor" }),
    );
  }
  svg.append(bodyG);
}

/**
 * 构建小鹊 SVG 节点（128x128 高清画布，支持 5 套皮肤 + 6 种动态情绪）。
 */
export function buildPetSvg(skin = "cyber", mood = "idle", size = 88) {
  const svg = svgEl("svg", {
    class: `pet-svg skin-${skin} mood-${mood}`,
    width: size,
    height: size,
    viewBox: "0 0 128 128",
    "aria-hidden": "true",
  });

  if (skin === "ink") renderInk(svg, mood);
  else if (skin === "pixel") renderPixel(svg, mood);
  else if (skin === "spirit") renderSpirit(svg, mood);
  else if (skin === "mecha") renderMecha(svg, mood);
  else renderCyber(svg, mood);

  // 情绪附属特效（感叹号 / Zzz / 爱心 / 汗滴）
  if (mood === "waiting") {
    const badge = svgEl("g", { class: "pet-fx-alert" });
    badge.append(
      svgEl("circle", { cx: 102, cy: 26, r: 12, fill: "#f59e0b", stroke: "#181004", "stroke-width": "2" }),
      svgEl("text", { x: 102, y: 31, "text-anchor": "middle", fill: "#181004", "font-size": "15", "font-weight": "900" }),
    );
    badge.lastChild.textContent = "!";
    svg.append(badge);
  } else if (mood === "sleep") {
    const z = svgEl("text", { x: 94, y: 30, fill: "#94a3b8", "font-size": "14", "font-weight": "700", class: "pet-fx-zzz" });
    z.textContent = "Zzz";
    svg.append(z);
  } else if (mood === "happy") {
    const h = svgEl("text", { x: 96, y: 28, fill: "#f472b6", "font-size": "17", class: "pet-fx-heart" });
    h.textContent = "♥";
    svg.append(h);
  } else if (mood === "alert") {
    const s = svgEl("path", { d: "M98 22 Q105 31 98 36 Q91 31 98 22 Z", fill: "#38bdf8", class: "pet-fx-sweat" });
    svg.append(s);
  }

  return svg;
}
