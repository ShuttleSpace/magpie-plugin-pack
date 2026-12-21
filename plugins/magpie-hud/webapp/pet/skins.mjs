// 互动桌宠「小鹊（Pip）」高拟真多关节矢量皮肤引擎（128x128，零外部图片依赖）
// 默认主推：real（林间喜鹊 Pica pica 写实灵动款），同步保留 cyber / mecha / ink / spirit / pixel 五套经典皮肤。
// 状态 mood：idle | sleep | working | waiting | happy | alert
// 姿态 pose：perch | tilt | hop | fly | glide | preen | picked | sleep | celebrate
import { svgEl } from "../shared/components.mjs";

export const PET_SKIN_META = [
  { id: "real", name: "林间喜鹊", desc: "写实黑白喜鹊 · 蓝绿虹彩飞羽 · 修长分段尾羽与全屏展翅（默认推荐）" },
  { id: "cyber", name: "赛博灵鹊", desc: "深空星眸 + 流光羽翼 + 全息工作护目镜" },
  { id: "mecha", name: "星轨灵鹊", desc: "鎏金星盘光环 + 翡翠晶核，动态观星伴侣" },
  { id: "ink", name: "水墨团鹊", desc: "宣纸润白配靛青翎羽与朱砂微醺，东方雅致美学" },
  { id: "spirit", name: "极简星灵", desc: "星云光球 + 倾斜行星光环，通透轻盈桌面伴侣" },
  { id: "pixel", name: "像素机甲", desc: "精致复古像素小鹊，LED 护目镜与能量呆毛" },
];

const CUSTOM_PACK_TAGS = new Set([
  "defs", "lineargradient", "radialgradient", "stop", "g", "path", "circle", "ellipse", "rect", "polygon", "line",
]);
const customPacks = new Map(); // skinId ("pack:<id>") -> pack

export function setCustomPetPacks(list = []) {
  customPacks.clear();
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || typeof p.skinId !== "string" || typeof p.svg !== "string") continue;
    customPacks.set(p.skinId, p);
  }
}

export function getAllPetSkins() {
  const extras = [...customPacks.values()].map((p) => ({
    id: p.skinId,
    name: p.name || p.id,
    desc: p.desc || "自定义皮肤包",
    custom: true,
  }));
  return [...PET_SKIN_META, ...extras];
}

function cloneSafeSvgNode(node) {
  if (!node || node.nodeType !== 1) return null;
  const tag = String(node.tagName || "").toLowerCase();
  if (!CUSTOM_PACK_TAGS.has(tag)) return null;
  const attrs = {};
  for (const attr of node.attributes || []) {
    const name = String(attr.name || "");
    const lower = name.toLowerCase();
    if (lower.startsWith("on") || lower === "href" || lower === "xlink:href" || lower === "style") continue;
    if (/(?:javascript|vbscript|data)\s*:/i.test(attr.value)) continue;
    attrs[name] = attr.value;
  }
  const canonical = tag === "lineargradient" ? "linearGradient" : tag === "radialgradient" ? "radialGradient" : tag;
  const out = svgEl(canonical, attrs);
  for (const child of node.childNodes || []) {
    const cloned = cloneSafeSvgNode(child);
    if (cloned) out.append(cloned);
  }
  return out;
}

function renderCustomPack(svg, pack) {
  if (!pack?.svg || typeof DOMParser === "undefined") return false;
  try {
    const doc = new DOMParser().parseFromString(pack.svg, "image/svg+xml");
    const parsedSvg = doc?.documentElement;
    if (!parsedSvg || parsedSvg.tagName.toLowerCase() !== "svg") return false;
    const vb = parsedSvg.getAttribute("viewBox");
    if (vb) svg.setAttribute("viewBox", vb);
    const bodyG = svgEl("g", { class: "pet-body-group" });
    for (const child of parsedSvg.childNodes || []) {
      const tag = String(child?.tagName || "").toLowerCase();
      const cloned = cloneSafeSvgNode(child);
      if (!cloned) continue;
      if (tag === "defs") svg.append(cloned);
      else bodyG.append(cloned);
    }
    svg.append(bodyG);
    return true;
  } catch {
    return false;
  }
}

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

/**
 * 写实灵动「林间喜鹊」（Pica pica）：
 * 四分之三修长流线鸟身、乌黑丝绒头胸、雪白肩斑与腹羽、金属蓝绿虹彩覆羽与飞羽、
 * 分段修长尾羽、独立关节分组（头/颈/喙/眼/双翼/尾羽/双爪），支持栖息与展翅飞行双形态！
 */
function renderRealMagpie(svg, mood, pose) {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
  const isSleep = mood === "sleep" || pose === "sleep";

  const defs = svgEl("defs");
  const jetGrad = svgEl("linearGradient", { id: "rm-jet", x1: "20%", y1: "10%", x2: "80%", y2: "95%" });
  jetGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#334155" }),
    svgEl("stop", { offset: "38%", "stop-color": "#111827" }),
    svgEl("stop", { offset: "100%", "stop-color": "#030712" }),
  );
  const iriWing = svgEl("linearGradient", { id: "rm-iri", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  iriWing.append(
    svgEl("stop", { offset: "0%", "stop-color": "#0f766e" }),
    svgEl("stop", { offset: "45%", "stop-color": "#0284c7" }),
    svgEl("stop", { offset: "82%", "stop-color": "#3730a3" }),
    svgEl("stop", { offset: "100%", "stop-color": "#0f172a" }),
  );
  const tailGrad = svgEl("linearGradient", { id: "rm-tail", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  tailGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#0f172a" }),
    svgEl("stop", { offset: "35%", "stop-color": "#0d9488" }),
    svgEl("stop", { offset: "72%", "stop-color": "#1d4ed8" }),
    svgEl("stop", { offset: "100%", "stop-color": "#312e81" }),
  );
  const bellyGrad = svgEl("linearGradient", { id: "rm-belly", x1: "0%", y1: "0%", x2: "0%", y2: "100%" });
  bellyGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#ffffff" }),
    svgEl("stop", { offset: "70%", "stop-color": "#f1f5f9" }),
    svgEl("stop", { offset: "100%", "stop-color": "#cbd5e1" }),
  );
  const beakGrad = svgEl("linearGradient", { id: "rm-beak", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  beakGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#475569" }),
    svgEl("stop", { offset: "100%", "stop-color": "#0f172a" }),
  );
  defs.append(jetGrad, iriWing, tailGrad, bellyGrad, beakGrad);
  svg.append(defs);

  // 接地柔影（飞行中缩淡）
  svg.append(svgEl("ellipse", {
    cx: 60,
    cy: 114,
    rx: isAirborne ? 18 : 26,
    ry: isAirborne ? 3.2 : 4.8,
    fill: isAirborne ? "rgba(15, 23, 42, 0.18)" : "rgba(15, 23, 42, 0.36)",
    class: "pet-shadow",
  }));

  const bodyG = svgEl("g", { class: "pet-body-group" });

  // 1. 远侧翅膀（展翅飞行 / 扑腾 / 报喜时张开）
  const backWing = svgEl("g", { class: "pet-wing-back" });
  if (isAirborne) {
    backWing.append(
      svgEl("path", {
        d: "M58 58 C48 34 28 18 14 22 C18 35 28 45 40 53 L56 64 Z",
        fill: "url(#rm-iri)",
        stroke: "#0f172a",
        "stroke-width": "1.2",
      }),
      // 飞羽白斑
      svgEl("path", {
        d: "M24 27 C31 30 38 36 44 44 L36 46 C30 40 24 34 20 29 Z",
        fill: "#f8fafc",
        opacity: "0.9",
      }),
    );
  }
  bodyG.append(backWing);

  // 2. 修长分段虹彩尾羽（喜鹊灵魂特征：长而优雅、带蓝绿金属光泽）
  const tailG = svgEl("g", { class: "pet-tail-group pet-tail" });
  tailG.append(
    // 下层长尾羽
    svgEl("path", {
      d: isAirborne
        ? "M76 74 L123 64 C125 67 124 72 119 75 L76 83 Z"
        : "M75 76 L122 96 C121 101 116 103 111 101 L71 84 Z",
      fill: "url(#rm-tail)",
      stroke: "#020617",
      "stroke-width": "1.1",
    }),
    // 上层主尾羽（叠层分段）
    svgEl("path", {
      d: isAirborne
        ? "M74 71 L120 55 C122 58 120 63 115 66 L74 78 Z"
        : "M74 72 L119 88 C119 92 115 95 110 94 L70 80 Z",
      fill: "url(#rm-iri)",
      stroke: "#020617",
      "stroke-width": "1.1",
    }),
    // 尾羽金属高光线
    svgEl("path", {
      d: isAirborne ? "M80 71 L115 60" : "M80 77 L113 89",
      fill: "none",
      stroke: "rgba(125, 211, 252, 0.55)",
      "stroke-width": "1.4",
      "stroke-linecap": "round",
    }),
  );
  bodyG.append(tailG);

  // 3. 细巧双爪（栖息抓握 vs 飞行收爪）
  const legsG = svgEl("g", { class: "pet-legs" });
  if (!isAirborne) {
    legsG.append(
      svgEl("path", { d: "M53 91 L51 106 M51 106 L44 109 M51 106 L53 110 M51 106 L57 108", stroke: "#334155", "stroke-width": "2.3", "stroke-linecap": "round", fill: "none" }),
      svgEl("path", { d: "M64 90 L65 105 M65 105 L59 108 M65 105 L67 109 M65 105 L71 107", stroke: "#1e293b", "stroke-width": "2.3", "stroke-linecap": "round", fill: "none" }),
    );
  } else {
    legsG.append(
      svgEl("path", { d: "M58 88 L64 94 M62 87 L68 92", stroke: "#334155", "stroke-width": "2", "stroke-linecap": "round", fill: "none" }),
    );
  }
  bodyG.append(legsG);

  // 4. 流线躯干（乌黑背胸 + 雪白腹羽 + 标志性白色肩斑）
  bodyG.append(
    // 乌黑主身轮廓
    svgEl("path", {
      d: isSleep
        ? "M32 68 C32 49 48 44 65 48 C80 51 89 65 86 80 C83 93 68 96 52 94 C38 92 32 82 32 68 Z"
        : "M35 61 C36 45 50 41 66 47 C79 52 87 65 84 78 C81 91 66 95 52 93 C39 91 34 78 35 61 Z",
      fill: "url(#rm-jet)",
      stroke: "#020617",
      "stroke-width": "1.3",
    }),
    // 洁白圆润腹羽（喜鹊经典黑白分界）
    svgEl("path", {
      d: isSleep
        ? "M40 77 C43 66 56 64 70 70 C78 74 79 86 68 91 C56 95 41 90 40 77 Z"
        : "M42 75 C44 63 57 61 70 67 C78 72 79 85 68 90 C56 94 42 88 42 75 Z",
      fill: "url(#rm-belly)",
    }),
    // 雪白肩斑（scapulars）
    svgEl("path", {
      d: "M49 52 C57 49 69 52 75 59 C68 62 57 62 49 57 Z",
      fill: "#f8fafc",
      opacity: "0.96",
    }),
  );

  // 5. 近侧翅膀（收拢栖息 vs 展翅滑翔/振翅）
  const frontWing = svgEl("g", { class: "pet-wing-front pet-wing-r" });
  if (isAirborne) {
    frontWing.append(
      svgEl("path", {
        d: "M55 62 C64 36 86 16 106 20 C102 36 90 49 76 59 L58 68 Z",
        fill: "url(#rm-iri)",
        stroke: "#020617",
        "stroke-width": "1.3",
      }),
      // 初级飞羽洁白羽镜
      svgEl("path", {
        d: "M70 43 C79 34 90 27 99 26 C95 34 87 42 76 48 Z",
        fill: "#ffffff",
        opacity: "0.92",
      }),
      // 羽轴纹路
      svgEl("path", {
        d: "M64 56 L96 29 M68 59 L92 40 M72 61 L86 49",
        stroke: "rgba(186, 230, 253, 0.45)",
        "stroke-width": "1.1",
        "stroke-linecap": "round",
      }),
    );
  } else {
    frontWing.append(
      svgEl("path", {
        d: "M50 56 C62 55 77 61 85 74 C76 80 62 79 52 71 C49 67 48 61 50 56 Z",
        fill: "url(#rm-iri)",
        stroke: "#020617",
        "stroke-width": "1.2",
      }),
      // 折叠翼白边 + 蓝绿金属光泽
      svgEl("path", {
        d: "M53 59 C63 59 73 63 79 70",
        fill: "none",
        stroke: "#e0f2fe",
        "stroke-width": "2.1",
        "stroke-linecap": "round",
        opacity: "0.86",
      }),
      svgEl("path", {
        d: "M57 65 C65 66 74 70 81 74",
        fill: "none",
        stroke: "rgba(56, 189, 248, 0.55)",
        "stroke-width": "1.3",
        "stroke-linecap": "round",
      }),
    );
  }
  bodyG.append(frontWing);

  // 6. 独立头部关节（头冠 + 灵动尖喙 + 乌黑星眸 + 报喜嫩枝）
  const headG = svgEl("g", { class: "pet-head-group" });
  const hx = isSleep ? 44 : 43;
  const hy = isSleep ? 54 : 44;

  // 头颈轮廓
  headG.append(
    svgEl("circle", { cx: hx, cy: hy, r: 15.5, fill: "url(#rm-jet)", stroke: "#020617", "stroke-width": "1.2" }),
    // 头顶微蓝丝绒高光
    svgEl("path", {
      d: `M${hx - 8} ${hy - 10} Q${hx + 2} ${hy - 15} ${hx + 10} ${hy - 7}`,
      fill: "none",
      stroke: "rgba(148, 163, 184, 0.42)",
      "stroke-width": "2",
      "stroke-linecap": "round",
    }),
    // 喜鹊标志性修长尖喙（上下喙独立分组，支持开口说话动画）
    svgEl("path", {
      d: `M${hx - 13} ${hy - 2} L${hx - 27} ${hy + 2} L${hx - 13} ${hy + 2.5} Z`,
      fill: "url(#rm-beak)",
      stroke: "#020617",
      "stroke-width": "0.9",
      class: "pet-beak-upper",
    }),
    svgEl("path", {
      d: `M${hx - 13} ${hy + 2.4} L${hx - 25} ${hy + 2.5} L${hx - 13} ${hy + 6.5} Z`,
      fill: "url(#rm-beak)",
      stroke: "#020617",
      "stroke-width": "0.9",
      class: "pet-beak-lower",
    }),
    // 喙裂高光线
    svgEl("path", {
      d: `M${hx - 25} ${hy + 2} L${hx - 13} ${hy + 2.5}`,
      stroke: "rgba(226, 232, 240, 0.45)",
      "stroke-width": "0.9",
    }),
  );

  // 眼睛（支持开心笑眼 / 打盹闭眼 / 阻尼眼神追踪）
  const ex = hx - 4.5;
  const ey = hy - 1.5;
  if (mood === "happy") {
    headG.append(
      svgEl("path", { d: `M${ex - 4} ${ey + 1} Q${ex} ${ey - 4} ${ex + 4} ${ey + 1}`, fill: "none", stroke: "#38bdf8", "stroke-width": "2.4", "stroke-linecap": "round" }),
      svgEl("ellipse", { cx: ex + 2.5, cy: ey + 5.5, rx: 3.4, ry: 1.9, fill: "#fb7185", opacity: "0.55" }),
    );
  } else if (isSleep) {
    headG.append(
      svgEl("path", { d: `M${ex - 4} ${ey} Q${ex} ${ey + 3.2} ${ex + 4} ${ey}`, fill: "none", stroke: "#94a3b8", "stroke-width": "2", "stroke-linecap": "round" }),
    );
  } else {
    const eyes = svgEl("g", { class: "pet-eyes" });
    eyes.append(
      svgEl("circle", { cx: ex, cy: ey, r: 4.5, fill: "#020617", stroke: "rgba(226,232,240,0.45)", "stroke-width": "0.9" }),
    );
    const pupils = svgEl("g", { class: "pet-pupils" });
    pupils.append(
      svgEl("circle", { cx: ex, cy: ey, r: 2.8, fill: mood === "waiting" ? "#f59e0b" : mood === "working" ? "#34d399" : "#1e293b" }),
      svgEl("circle", { cx: ex - 1.3, cy: ey - 1.3, r: 1.35, fill: "#ffffff" }),
      svgEl("circle", { cx: ex + 1.2, cy: ey + 1.2, r: 0.65, fill: "rgba(255,255,255,0.75)" }),
    );
    eyes.append(pupils);
    headG.append(eyes);
  }

  // 报喜/任务完成时衔来翠绿嫩枝
  if (pose === "celebrate" || mood === "happy") {
    headG.append(
      svgEl("path", { d: `M${hx - 24} ${hy + 2} Q${hx - 32} ${hy + 6} ${hx - 36} ${hy + 1}`, fill: "none", stroke: "#854d0e", "stroke-width": "1.6", "stroke-linecap": "round" }),
      svgEl("ellipse", { cx: hx - 33, cy: hy - 1, rx: 3.6, ry: 2, fill: "#34d399", transform: `rotate(-25 ${hx - 33} ${hy - 1})` }),
      svgEl("ellipse", { cx: hx - 30, cy: hy + 6, rx: 3.1, ry: 1.7, fill: "#10b981", transform: `rotate(25 ${hx - 30} ${hy + 6})` }),
    );
  }

  // 工作中在头侧浮现微光状态环
  if (mood === "working") {
    headG.append(
      svgEl("circle", { cx: ex, cy: ey, r: 7.5, fill: "none", stroke: "#34d399", "stroke-width": "1.2", "stroke-dasharray": "4 3", opacity: "0.75", class: "pet-visor" }),
    );
  }

  bodyG.append(headG);
  svg.append(bodyG);
}

function renderCyber(svg, mood, pose = "perch") {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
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
    svgEl("stop", { offset: "0%", "stop-color": mood === "waiting" ? "rgba(245,158,11,0.34)" : isAirborne ? "rgba(56,189,248,0.36)" : "rgba(56,189,248,0.28)" }),
    svgEl("stop", { offset: "100%", "stop-color": "rgba(56,189,248,0)" }),
  );

  defs.append(bodyGrad, bellyGrad, neonGrad, auraGrad);
  svg.append(defs);

  svg.append(
    svgEl("circle", { cx: 64, cy: 66, r: 46, fill: "url(#cy-aura)" }),
    svgEl("ellipse", {
      cx: 64,
      cy: 115,
      rx: isAirborne ? 18 : 28,
      ry: isAirborne ? 3.5 : 5.5,
      fill: isAirborne ? "rgba(15, 23, 42, 0.22)" : "rgba(15, 23, 42, 0.42)",
      class: "pet-shadow",
    }),
  );

  const bodyG = svgEl("g", { class: "pet-body-group" });
  bodyG.append(
    svgEl("path", { d: "M84 78 Q112 64 118 72 Q107 82 114 88 Q98 92 82 88 Z", fill: "url(#cy-neon)", class: "pet-tail", opacity: "0.94" }),
    svgEl("path", { d: "M86 81 Q106 73 113 75", fill: "none", stroke: "#e0f2fe", "stroke-width": "1.6", "stroke-linecap": "round", opacity: "0.72" }),
  );
  bodyG.append(
    svgEl("path", { d: "M61 28 Q56 12 69 13", fill: "none", stroke: "url(#cy-neon)", "stroke-width": "3.2", "stroke-linecap": "round" }),
    svgEl("circle", { cx: 70, cy: 13, r: 4.2, fill: mood === "waiting" ? "#fbbf24" : "#38bdf8", class: "pet-antenna-dot" }),
    svgEl("circle", { cx: 69, cy: 12, r: 1.4, fill: "#ffffff" }),
  );
  if (isAirborne || mood === "working" || mood === "waiting") {
    bodyG.append(
      svgEl("circle", { cx: 70, cy: 13, r: 7.5, fill: "none", stroke: mood === "waiting" ? "#fbbf24" : "#38bdf8", "stroke-width": "1.3", class: "pet-cyber-pulse" }),
    );
  }
  const strokeCol = mood === "waiting" ? "#f59e0b" : mood === "working" ? "#34d399" : "#60a5fa";
  bodyG.append(svgEl("path", {
    d: "M28 66 C28 36 45 25 64 25 C83 25 100 36 100 66 C100 92 86 105 64 105 C42 105 28 92 28 66 Z",
    fill: "url(#cy-body)",
    stroke: strokeCol,
    "stroke-width": "2",
    "stroke-opacity": "0.7",
  }));
  bodyG.append(svgEl("path", {
    d: "M41 34 Q64 25 87 34",
    fill: "none",
    stroke: "rgba(255,255,255,0.22)",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
  }));
  bodyG.append(svgEl("path", {
    d: "M40 78 C40 61 51 56 64 56 C77 56 88 61 88 78 C88 94 78 102 64 102 C50 102 40 94 40 78 Z",
    fill: "url(#cy-belly)",
    opacity: "0.96",
  }));
  bodyG.append(
    svgEl("path", {
      d: isAirborne ? "M31 60 C10 46 8 68 27 80 C32 74 34 66 31 60 Z" : "M30 62 C15 67 16 86 31 89 C34 80 34 70 30 62 Z",
      fill: "#16223b",
      stroke: "#38bdf8",
      "stroke-width": "1.6",
      class: "pet-wing-l",
    }),
    svgEl("path", {
      d: isAirborne ? "M97 60 C118 46 120 68 101 80 C96 74 94 66 97 60 Z" : "M98 62 C113 67 112 86 97 89 C94 80 94 70 98 62 Z",
      fill: "#16223b",
      stroke: "#a855f7",
      "stroke-width": "1.6",
      class: "pet-wing-r",
    }),
  );
  const headG = svgEl("g", { class: "pet-head-group" });
  headG.append(
    svgEl("ellipse", { cx: 39, cy: 67, rx: 5.5, ry: 3.2, fill: "#f472b6", opacity: mood === "happy" ? "0.65" : "0.34" }),
    svgEl("ellipse", { cx: 89, cy: 67, rx: 5.5, ry: 3.2, fill: "#f472b6", opacity: mood === "happy" ? "0.65" : "0.34" }),
  );
  addExpressiveEyes(headG, mood, { lx: 50, rx: 78, y: 57, iris: "#38bdf8", happyColor: "#34d399" });
  headG.append(
    svgEl("path", { d: "M58 63 Q64 60 70 63 L64 67 Z", fill: "#fbbf24", stroke: "#d97706", "stroke-width": "0.9" }),
    svgEl("path", { d: "M59 64.5 L69 64.5 Q67 71 64 72 Q61 71 59 64.5 Z", fill: "#f59e0b", stroke: "#d97706", "stroke-width": "0.8", class: "pet-beak-lower" }),
    svgEl("path", { d: "M61 63.5 Q64 62 67 63.5", fill: "none", stroke: "#fef3c7", "stroke-width": "1.1", "stroke-linecap": "round" }),
  );
  if (mood === "working") {
    headG.append(
      svgEl("rect", { x: 37, y: 48, width: 54, height: 17, rx: 8.5, fill: "rgba(56,189,248,0.22)", stroke: "#38bdf8", "stroke-width": "1.8", class: "pet-visor" }),
      svgEl("line", { x1: 44, y1: 56.5, x2: 56, y2: 56.5, stroke: "#bae6fd", "stroke-width": "2.2", "stroke-linecap": "round" }),
      svgEl("line", { x1: 72, y1: 56.5, x2: 84, y2: 56.5, stroke: "#bae6fd", "stroke-width": "2.2", "stroke-linecap": "round" }),
    );
  }
  bodyG.append(headG);
  bodyG.append(
    svgEl("path", { d: "M53 104 L51 110 M56 104 L56 110", stroke: "#fbbf24", "stroke-width": "2.5", "stroke-linecap": "round" }),
    svgEl("path", { d: "M72 104 L72 110 M75 104 L77 110", stroke: "#fbbf24", "stroke-width": "2.5", "stroke-linecap": "round" }),
  );
  svg.append(bodyG);
}

function renderInk(svg, mood, pose = "perch") {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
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

  if (isAirborne || mood === "working" || mood === "happy") {
    svg.append(svgEl("circle", {
      cx: 64,
      cy: 68,
      r: 44,
      fill: "none",
      stroke: mood === "happy" ? "rgba(239, 68, 68, 0.4)" : "rgba(30, 58, 95, 0.45)",
      "stroke-width": "2.2",
      "stroke-dasharray": "10 6",
      class: "pet-ink-halo",
    }));
  }
  svg.append(svgEl("ellipse", {
    cx: 64,
    cy: 114,
    rx: isAirborne ? 18 : 28,
    ry: isAirborne ? 3.4 : 5.5,
    fill: isAirborne ? "rgba(15, 23, 42, 0.16)" : "rgba(15, 23, 42, 0.3)",
    class: "pet-shadow",
  }));
  const bodyG = svgEl("g", { class: "pet-body-group" });
  bodyG.append(svgEl("path", { d: "M84 76 Q116 60 112 82 Q100 92 83 88 Z", fill: "#1e3a5f", class: "pet-tail" }));
  bodyG.append(svgEl("circle", { cx: 64, cy: 68, r: 38, fill: "url(#ink-paper)", stroke: "#1e293b", "stroke-width": "2.4" }));
  bodyG.append(svgEl("path", { d: "M27 63 C27 36 47 28 64 28 C81 28 101 36 101 63 C87 51 78 48 64 48 C50 48 41 51 27 63 Z", fill: "url(#ink-head)" }));
  bodyG.append(
    svgEl("ellipse", { cx: 29, cy: isAirborne ? 67 : 73, rx: 8, ry: 14, fill: "#1e3a5f", transform: isAirborne ? "rotate(42 29 67)" : "rotate(14 29 73)", class: "pet-wing-l" }),
    svgEl("ellipse", { cx: 99, cy: isAirborne ? 67 : 73, rx: 8, ry: 14, fill: "#1e3a5f", transform: isAirborne ? "rotate(-42 99 67)" : "rotate(-14 99 73)", class: "pet-wing-r" }),
  );
  const headG = svgEl("g", { class: "pet-head-group" });
  headG.append(
    svgEl("circle", { cx: 40, cy: 70, r: 5.5, fill: "#ef4444", opacity: mood === "happy" ? "0.58" : "0.38" }),
    svgEl("circle", { cx: 88, cy: 70, r: 5.5, fill: "#ef4444", opacity: mood === "happy" ? "0.58" : "0.38" }),
  );
  addExpressiveEyes(headG, mood, { lx: 51, rx: 77, y: 63, iris: "#38bdf8", happyColor: "#0f172a" });
  headG.append(
    svgEl("path", { d: "M59 68 Q64 65 69 68 L64 71 Z", fill: "#f59e0b" }),
    svgEl("path", { d: "M60 69 L68 69 L64 76 Z", fill: "#d97706", class: "pet-beak-lower" }),
  );
  if (mood === "working") {
    headG.append(svgEl("path", { d: "M35 45 Q64 38 93 45", fill: "none", stroke: "#dc2626", "stroke-width": "4", "stroke-linecap": "round" }));
  }
  bodyG.append(headG);
  svg.append(bodyG);
}

function renderPixel(svg, mood, pose = "perch") {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
  svg.append(svgEl("rect", {
    x: isAirborne ? 44 : 36,
    y: 112,
    width: isAirborne ? 40 : 56,
    height: isAirborne ? 4 : 5,
    fill: isAirborne ? "rgba(99,132,255,0.18)" : "rgba(99,132,255,0.28)",
    class: "pet-shadow",
  }));
  const bodyG = svgEl("g", { class: "pet-body-group", "shape-rendering": "crispEdges" });
  const px = (x, y, w, h, fill, cls = "") => svgEl("rect", cls ? { x, y, width: w, height: h, fill, class: cls } : { x, y, width: w, height: h, fill });
  if (isAirborne) {
    bodyG.append(
      px(48, 106, 8, 8, "#38bdf8", "pet-pixel-jet"),
      px(72, 106, 8, 8, "#8b5cf6", "pet-pixel-jet"),
    );
  }
  bodyG.append(
    px(42, 26, 44, 10, "#1e293b"),
    px(32, 36, 64, 48, "#1e293b"),
    px(38, 84, 52, 16, "#1e293b"),
    px(42, 64, 44, 32, "#f1f5f9"),
    px(22, isAirborne ? 46 : 52, 10, 26, "#38bdf8", "pet-wing-l"),
    px(96, isAirborne ? 46 : 52, 10, 26, "#8b5cf6", "pet-wing-r"),
    px(100, 70, 16, 10, "#38bdf8", "pet-tail"),
    px(58, 16, 10, 10, mood === "waiting" ? "#f59e0b" : "#34d399"),
    px(48, 100, 8, 8, "#f59e0b"),
    px(72, 100, 8, 8, "#f59e0b"),
  );
  const headG = svgEl("g", { class: "pet-head-group" });
  const eyeCol = mood === "happy" ? "#34d399" : mood === "waiting" ? "#fbbf24" : "#38bdf8";
  if (mood === "sleep") {
    headG.append(px(42, 50, 14, 4, eyeCol), px(72, 50, 14, 4, eyeCol));
  } else {
    headG.append(px(44, 45, 11, 11, eyeCol), px(73, 45, 11, 11, eyeCol), px(46, 47, 4, 4, "#ffffff"), px(75, 47, 4, 4, "#ffffff"));
  }
  headG.append(
    px(58, 58, 12, 4, "#fbbf24"),
    px(60, 62, 8, 4, "#f59e0b", "pet-beak-lower"),
  );
  if (mood === "working") {
    headG.append(px(36, 42, 56, 16, "rgba(56,189,248,0.28)"));
  }
  bodyG.append(headG);
  svg.append(bodyG);
}

function renderSpirit(svg, mood, pose = "perch") {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
  const defs = svgEl("defs");
  const rg = svgEl("radialGradient", { id: "sp-core", cx: "35%", cy: "30%", r: "70%" });
  rg.append(
    svgEl("stop", { offset: "0%", "stop-color": mood === "waiting" ? "#fde68a" : "#bae6fd" }),
    svgEl("stop", { offset: "52%", "stop-color": mood === "waiting" ? "#f59e0b" : "#6366f1" }),
    svgEl("stop", { offset: "100%", "stop-color": "#1e1b4b" }),
  );
  defs.append(rg);
  svg.append(defs);

  svg.append(svgEl("ellipse", {
    cx: 64,
    cy: 113,
    rx: isAirborne ? 16 : 24,
    ry: isAirborne ? 3 : 4.5,
    fill: isAirborne ? "rgba(99,102,241,0.18)" : "rgba(99,102,241,0.3)",
    class: "pet-shadow",
  }));
  const bodyG = svgEl("g", { class: "pet-body-group" });
  bodyG.append(
    svgEl("ellipse", { cx: 64, cy: 66, rx: 50, ry: 18, fill: "none", stroke: "#818cf8", "stroke-width": "2.2", opacity: "0.68", transform: "rotate(-18 64 66)", class: "pet-orbit-ring" }),
    svgEl("circle", { cx: 64, cy: 66, r: 32, fill: "url(#sp-core)", stroke: "rgba(255,255,255,0.45)", "stroke-width": "1.6", class: "pet-talk-core" }),
  );
  if (isAirborne || mood === "working" || mood === "happy") {
    bodyG.append(
      svgEl("circle", { cx: 24, cy: 48, r: 2.6, fill: "#bae6fd", class: "pet-spirit-spark" }),
      svgEl("circle", { cx: 104, cy: 44, r: 3.1, fill: "#c4b5fd", class: "pet-spirit-spark" }),
      svgEl("circle", { cx: 98, cy: 84, r: 2.2, fill: "#fde68a", class: "pet-spirit-spark" }),
    );
  }
  const headG = svgEl("g", { class: "pet-head-group" });
  addExpressiveEyes(headG, mood, { lx: 53, rx: 75, y: 65, iris: "#ffffff", happyColor: "#ffffff" });
  bodyG.append(headG);
  svg.append(bodyG);
}

function renderMecha(svg, mood, pose = "perch") {
  const isAirborne = pose === "fly" || pose === "glide" || pose === "picked" || pose === "celebrate";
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

  svg.append(svgEl("ellipse", {
    cx: 64,
    cy: 115,
    rx: isAirborne ? 18 : 28,
    ry: isAirborne ? 3.2 : 5,
    fill: isAirborne ? "rgba(6, 182, 212, 0.16)" : "rgba(6, 182, 212, 0.28)",
    class: "pet-shadow",
  }));
  const bodyG = svgEl("g", { class: "pet-body-group" });
  bodyG.append(
    svgEl("circle", { cx: 64, cy: 64, r: 44, fill: "none", stroke: "url(#mc-gold)", "stroke-width": "1.6", "stroke-dasharray": "8 4 2 4", opacity: "0.78", class: "pet-orbit-ring" }),
    svgEl("circle", { cx: 64, cy: 18, r: 3.4, fill: mood === "waiting" ? "#fbbf24" : "#34d399" }),
  );
  bodyG.append(
    svgEl("path", { d: "M84 78 L116 66 L108 79 L115 88 L83 88 Z", fill: "url(#mc-teal)", class: "pet-tail", opacity: "0.9" }),
  );
  bodyG.append(svgEl("path", {
    d: "M30 66 C30 37 46 26 64 26 C82 26 98 37 98 66 C98 92 85 104 64 104 C43 104 30 92 30 66 Z",
    fill: "url(#mc-body)",
    stroke: "url(#mc-gold)",
    "stroke-width": "2.2",
  }));
  bodyG.append(
    svgEl("path", { d: "M42 78 C42 63 52 58 64 58 C76 58 86 63 86 78 C86 93 77 101 64 101 C51 101 42 93 42 78 Z", fill: "#f8fafc", opacity: "0.95" }),
    svgEl("polygon", { points: "64,74 70,81 64,88 58,81", fill: "url(#mc-teal)", stroke: "#0f172a", "stroke-width": "1", class: "pet-core-gem" }),
  );
  bodyG.append(
    svgEl("path", { d: isAirborne ? "M31 59 L10 53 L18 78 L32 82 Z" : "M31 61 L15 69 L22 86 L32 88 Z", fill: "#0f1e2e", stroke: "url(#mc-gold)", "stroke-width": "1.6", class: "pet-wing-l" }),
    svgEl("path", { d: isAirborne ? "M97 59 L118 53 L110 78 L96 82 Z" : "M97 61 L113 69 L106 86 L96 88 Z", fill: "#0f1e2e", stroke: "url(#mc-gold)", "stroke-width": "1.6", class: "pet-wing-r" }),
  );
  const headG = svgEl("g", { class: "pet-head-group" });
  addExpressiveEyes(headG, mood, { lx: 50, rx: 78, y: 56, iris: "#34d399", happyColor: "#fde68a" });
  headG.append(
    svgEl("path", { d: "M58 62 Q64 59 70 62 L64 66 Z", fill: "url(#mc-gold)" }),
    svgEl("path", { d: "M59 63.5 L69 63.5 L64 71 Z", fill: "#d97706", class: "pet-beak-lower" }),
  );
  if (mood === "working") {
    headG.append(
      svgEl("rect", { x: 37, y: 47, width: 54, height: 17, rx: 8.5, fill: "rgba(52,211,153,0.22)", stroke: "#34d399", "stroke-width": "1.8", class: "pet-visor" }),
    );
  }
  bodyG.append(headG);
  svg.append(bodyG);
}

/**
 * 构建小鹊 SVG 节点（128x128 高清画布，支持 6 套内置皮肤 + 声明式安全皮肤包 + 6 种情绪 + 三段睡觉接力）。
 */
export function buildPetSvg(skin = "real", mood = "idle", size = 92, pose = "perch", sleepStage = "awake") {
  const safeSkinCls = String(skin || "real").replace(/[^a-z0-9_-]/gi, "-");
  const stageCls = sleepStage && sleepStage !== "awake" ? ` stage-${sleepStage}` : "";
  const svg = svgEl("svg", {
    class: `pet-svg skin-${safeSkinCls} mood-${mood} pose-${pose}${stageCls}`,
    width: size,
    height: size,
    viewBox: "0 0 128 128",
    "aria-hidden": "true",
  });

  const customPack = customPacks.get(skin);
  if (customPack && renderCustomPack(svg, customPack)) {
    // 自定义安全声明式皮肤包已渲染
  } else if (skin === "cyber") renderCyber(svg, mood, pose);
  else if (skin === "ink") renderInk(svg, mood, pose);
  else if (skin === "pixel") renderPixel(svg, mood, pose);
  else if (skin === "spirit") renderSpirit(svg, mood, pose);
  else if (skin === "mecha") renderMecha(svg, mood, pose);
  else renderRealMagpie(svg, mood, pose);

  // 情绪附属特效（感叹号 / Zzz / 爱心 / 汗滴；三段睡觉仅在 sleep-loop 显示 Zzz）
  if (mood === "waiting") {
    const badge = svgEl("g", { class: "pet-fx-alert" });
    badge.append(
      svgEl("circle", { cx: 102, cy: 26, r: 12, fill: "#f59e0b", stroke: "#181004", "stroke-width": "2" }),
      svgEl("text", { x: 102, y: 31, "text-anchor": "middle", fill: "#181004", "font-size": "15", "font-weight": "900" }),
    );
    badge.lastChild.textContent = "!";
    svg.append(badge);
  } else if (mood === "sleep" && (sleepStage === "sleep-loop" || sleepStage === "awake")) {
    const z = svgEl("text", { x: 94, y: 30, fill: "#94a3b8", "font-size": "14", "font-weight": "700", class: "pet-fx-zzz" });
    z.textContent = "Zzz";
    svg.append(z);
  } else if (mood === "happy") {
    const h = svgEl("path", { d: "M96 27c-3.2-2.6-5.5-5-5.5-7.4a3.1 3.1 0 0 1 5.5-2 3.1 3.1 0 0 1 5.5 2c0 2.4-2.3 4.8-5.5 7.4Z", fill: "#2bc4d8", class: "pet-fx-heart" });
    svg.append(h);
  } else if (mood === "alert") {
    const s = svgEl("path", { d: "M98 22 Q105 31 98 36 Q91 31 98 22 Z", fill: "#38bdf8", class: "pet-fx-sweat" });
    svg.append(s);
  }

  return svg;
}
