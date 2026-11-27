import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '../assets');
const frontendDir = path.resolve(__dirname, '../../frontend/public/gacha-skins');
const resvgEntry = path.resolve(__dirname, '../../backend/node_modules/@resvg/resvg-js/index.js');
const { Resvg } = await import(pathToFileURL(resvgEntry).href);

const ffmpegBin = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';

const W = 540;
const H = 675;
const FPS = 30;
const DURATION = 4;
const TOTAL_FRAMES = FPS * DURATION;

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c) => (stderr += c.toString()));
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-600)}`));
    });
  });
}

// Deterministic pseudo-random helper for seamless looping particles
function seeded(i) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * SSR #1: AURORA MATRIX
 * Deep obsidian sky + perspective glowing cyber-grid + 3 volumetric emerald/lime/cyan
 * aurora curtains + rising glowing stardust + crisp HUD corner reticles.
 */
function buildAuroraFrame(frameIdx) {
  const t = (frameIdx / TOTAL_FRAMES) * Math.PI * 2; // 0..2PI seamless loop

  // Flowing aurora Bézier curtains
  const wavePath = (baseY, amp1, amp2, phase, thickness) => {
    const pts = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * (W + 80) - 40;
      const nx = (i / steps) * Math.PI * 2;
      const y =
        baseY +
        Math.sin(nx + t + phase) * amp1 +
        Math.cos(nx * 2 - t + phase * 1.4) * amp2;
      pts.push([x, y]);
    }
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const mx = ((pts[i - 1][0] + pts[i][0]) / 2).toFixed(1);
      const my = ((pts[i - 1][1] + pts[i][1]) / 2).toFixed(1);
      d += ` Q ${pts[i - 1][0].toFixed(1)} ${pts[i - 1][1].toFixed(1)} ${mx} ${my}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
    d += ` L ${last[0].toFixed(1)} ${(last[1] + thickness).toFixed(1)}`;
    for (let i = pts.length - 1; i >= 0; i--) {
      d += ` L ${pts[i][0].toFixed(1)} ${(pts[i][1] + thickness * (0.75 + 0.25 * Math.sin(i + t))).toFixed(1)}`;
    }
    return d + ' Z';
  };

  // Perspective grid lines at bottom
  const horizonY = 470;
  let gridSvg = '';
  for (let i = -6; i <= 6; i++) {
    const xTop = W / 2 + i * 38;
    const xBot = W / 2 + i * 135;
    gridSvg += `<line x1="${xTop}" y1="${horizonY}" x2="${xBot}" y2="${H + 20}" stroke="#CDF22B" stroke-opacity="0.16" stroke-width="1"/>`;
  }
  const scrollOffset = (frameIdx / TOTAL_FRAMES) * 1;
  for (let j = 0; j < 8; j++) {
    const p = ((j + scrollOffset) % 8) / 8;
    const y = horizonY + Math.pow(p, 1.85) * (H - horizonY + 15);
    const op = (0.06 + p * 0.22).toFixed(3);
    gridSvg += `<line x1="0" y1="${y.toFixed(1)}" x2="${W}" y2="${y.toFixed(1)}" stroke="#06B6D4" stroke-opacity="${op}" stroke-width="1"/>`;
  }

  // Rising glowing particles (seamless vertical wrap)
  let particlesSvg = '';
  for (let i = 0; i < 34; i++) {
    const px = seeded(i * 3 + 1) * W;
    const baseY = seeded(i * 3 + 2) * H;
    const speed = 1 + Math.floor(seeded(i * 3 + 3) * 2);
    const py = ((baseY - (frameIdx / TOTAL_FRAMES) * H * speed) % H + H) % H;
    const r = 1.1 + seeded(i * 7) * 2.4;
    const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.9));
    const col = i % 3 === 0 ? '#CDF22B' : i % 3 === 1 ? '#22D3EE' : '#34D399';
    particlesSvg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" opacity="${twinkle.toFixed(2)}"/>`;
  }

  // Scanning beam
  const scanY = (((frameIdx / TOTAL_FRAMES) * (H + 140)) % (H + 140)) - 70;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#030914"/>
      <stop offset="52%" stop-color="#061822"/>
      <stop offset="100%" stop-color="#030710"/>
    </linearGradient>
    <linearGradient id="aur1" x1="0" y1="0" x2="1" y2="0.6">
      <stop offset="0%" stop-color="#06B6D4" stop-opacity="0.1"/>
      <stop offset="35%" stop-color="#10B981" stop-opacity="0.72"/>
      <stop offset="68%" stop-color="#CDF22B" stop-opacity="0.78"/>
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0.1"/>
    </linearGradient>
    <linearGradient id="aur2" x1="1" y1="0" x2="0" y2="0.8">
      <stop offset="0%" stop-color="#CDF22B" stop-opacity="0.08"/>
      <stop offset="40%" stop-color="#22D3EE" stop-opacity="0.68"/>
      <stop offset="75%" stop-color="#10B981" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0.08"/>
    </linearGradient>
    <linearGradient id="scan" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#CDF22B" stop-opacity="0"/>
      <stop offset="50%" stop-color="#CDF22B" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#CDF22B" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="horizonGlow" cx="50%" cy="70%" r="55%">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="#06B6D4" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#030914" stop-opacity="0"/>
    </radialGradient>
    <filter id="blurLg" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="22"/>
    </filter>
    <filter id="blurSm" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="8"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <rect width="${W}" height="${H}" fill="url(#horizonGlow)"/>

  <!-- Volumetric Aurora Curtains -->
  <path d="${wavePath(120, 48, 22, 0.2, 165)}" fill="url(#aur1)" filter="url(#blurLg)" opacity="0.82"/>
  <path d="${wavePath(210, 42, 26, 2.1, 140)}" fill="url(#aur2)" filter="url(#blurLg)" opacity="0.76"/>
  <path d="${wavePath(160, 34, 18, 1.1, 52)}" fill="url(#aur1)" filter="url(#blurSm)" opacity="0.88"/>

  <!-- Horizon line & Perspective Grid -->
  <line x1="0" y1="${horizonY}" x2="${W}" y2="${horizonY}" stroke="#CDF22B" stroke-opacity="0.32" stroke-width="1.2"/>
  ${gridSvg}

  <!-- Luminous stardust -->
  ${particlesSvg}

  <!-- Subtle scanning light beam -->
  <rect x="0" y="${scanY.toFixed(1)}" width="${W}" height="64" fill="url(#scan)"/>

  <!-- Outer Precision Frame -->
  <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="18" fill="none" stroke="#CDF22B" stroke-opacity="0.45" stroke-width="1.5"/>
  <path d="M18 46 V18 H46 M${W - 46} 18 H${W - 18} V46 M18 ${H - 46} V${H - 18} H46 M${W - 46} ${H - 18} H${W - 18} V${H - 46}"
        fill="none" stroke="#CDF22B" stroke-width="2.6" stroke-linecap="round"/>
</svg>`;
}

/**
 * SSR #2: SOLAR ECLIPSE
 * Deep obsidian-bronze cosmos + glowing Solar Eclipse corona + rotating volumetric sunburst rays
 * + golden astrolabe orbital rings + rising molten gold stardust.
 */
function buildEclipseFrame(frameIdx) {
  const t = (frameIdx / TOTAL_FRAMES) * Math.PI * 2;
  const deg = (frameIdx / TOTAL_FRAMES) * 360;
  const cx = W / 2;
  const cy = 278;

  // Rotating sunburst rays
  let raysSvg = '';
  const numRays = 16;
  for (let i = 0; i < numRays; i++) {
    const a = (i / numRays) * 360 + deg * 0.25;
    const len = i % 2 === 0 ? 290 : 210;
    const w = i % 2 === 0 ? 18 : 10;
    const op = i % 2 === 0 ? 0.24 : 0.14;
    raysSvg += `<polygon points="${cx},${cy} ${(cx - w).toFixed(1)},${cy - len} ${(cx + w).toFixed(1)},${cy - len}"
      fill="url(#rayGrad)" opacity="${op}" transform="rotate(${a.toFixed(2)} ${cx} ${cy})"/>`;
  }

  // Astrolabe tick marks around orbital ring
  let ticksSvg = '';
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * 360 - deg * 0.5;
    const major = i % 3 === 0;
    const r1 = major ? 156 : 162;
    const r2 = 170;
    ticksSvg += `<line x1="${cx}" y1="${cy - r1}" x2="${cx}" y2="${cy - r2}"
      stroke="#FDE047" stroke-opacity="${major ? 0.55 : 0.25}" stroke-width="${major ? 1.6 : 1}"
      transform="rotate(${a.toFixed(2)} ${cx} ${cy})"/>`;
  }

  // Rising golden embers
  let embersSvg = '';
  for (let i = 0; i < 36; i++) {
    const baseX = seeded(i * 5 + 1) * W;
    const driftX = Math.sin(t + i) * 14;
    const px = (baseX + driftX + W) % W;
    const baseY = seeded(i * 5 + 2) * H;
    const speed = 1 + Math.floor(seeded(i * 5 + 3) * 2);
    const py = ((baseY - (frameIdx / TOTAL_FRAMES) * H * speed) % H + H) % H;
    const r = 1.0 + seeded(i * 11) * 2.3;
    const op = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 2 + i * 2.1));
    const col = i % 3 === 0 ? '#FEF08A' : i % 3 === 1 ? '#F59E0B' : '#FB923C';
    embersSvg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" opacity="${op.toFixed(2)}"/>`;
  }

  const pulseR = 112 + Math.sin(t) * 6;
  const flareAngle = deg;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="cosmos" cx="50%" cy="42%" r="72%">
      <stop offset="0%" stop-color="#3B1D08"/>
      <stop offset="48%" stop-color="#170B06"/>
      <stop offset="100%" stop-color="#070505"/>
    </radialGradient>
    <radialGradient id="coronaGlow" cx="50%" cy="50%" r="50%">
      <stop offset="52%" stop-color="#FEF08A" stop-opacity="0.95"/>
      <stop offset="68%" stop-color="#F59E0B" stop-opacity="0.72"/>
      <stop offset="84%" stop-color="#EA580C" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#EA580C" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rayGrad" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#FDE047" stop-opacity="0.9"/>
      <stop offset="60%" stop-color="#F59E0B" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#EA580C" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FEF08A"/>
      <stop offset="50%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#EA580C"/>
    </linearGradient>
    <filter id="blurGlow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="16"/>
    </filter>
    <filter id="blurSoft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#cosmos)"/>

  <!-- Volumetric Sunburst Rays -->
  <g filter="url(#blurSoft)">${raysSvg}</g>

  <!-- Astrolabe Orbital Rings -->
  <circle cx="${cx}" cy="${cy}" r="170" fill="none" stroke="#F59E0B" stroke-opacity="0.28" stroke-width="1.2"/>
  <circle cx="${cx}" cy="${cy}" r="205" fill="none" stroke="#FDE047" stroke-opacity="0.16" stroke-width="1" stroke-dasharray="8 10"
          transform="rotate(${(deg * 0.5).toFixed(2)} ${cx} ${cy})"/>
  ${ticksSvg}

  <!-- Glowing Corona Halo -->
  <circle cx="${cx}" cy="${cy}" r="${(pulseR + 48).toFixed(1)}" fill="url(#coronaGlow)" filter="url(#blurGlow)"/>
  <circle cx="${cx}" cy="${cy}" r="${pulseR.toFixed(1)}" fill="none" stroke="url(#ringGrad)" stroke-width="5.5" filter="url(#blurSoft)"/>

  <!-- Bright Solar Diamond Flare orbiting eclipse rim -->
  <g transform="rotate(${flareAngle.toFixed(2)} ${cx} ${cy})">
    <circle cx="${cx}" cy="${cy - 98}" r="18" fill="#FEF08A" filter="url(#blurSoft)" opacity="0.92"/>
    <circle cx="${cx}" cy="${cy - 98}" r="6" fill="#FFFFFF"/>
  </g>

  <!-- Obsidian Eclipse Disc -->
  <circle cx="${cx}" cy="${cy}" r="96" fill="#080506" stroke="#FEF08A" stroke-opacity="0.88" stroke-width="2.2"/>

  <!-- Rising Golden Stardust -->
  ${embersSvg}

  <!-- Outer Precision Gold Frame -->
  <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="18" fill="none" stroke="#F59E0B" stroke-opacity="0.52" stroke-width="1.5"/>
  <path d="M18 46 V18 H46 M${W - 46} 18 H${W - 18} V46 M18 ${H - 46} V${H - 18} H46 M${W - 46} ${H - 18} H${W - 18} V${H - 46}"
        fill="none" stroke="#FDE047" stroke-width="2.6" stroke-linecap="round"/>
</svg>`;
}

async function renderLoop(name, frameBuilder) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `fnc-ssr-${name}-`));
  try {
    console.log(`[ssr-hd] Rendering ${TOTAL_FRAMES} SVG frames for ${name}...`);
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      const svg = frameBuilder(i);
      const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: W } });
      const png = resvg.render().asPng();
      const file = path.join(tmpDir, `frame_${String(i).padStart(4, '0')}.png`);
      await fs.writeFile(file, png);
    }

    const outPath = path.join(assetsDir, `${name}.mp4`);
    await runFfmpeg([
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      path.join(tmpDir, 'frame_%04d.png'),
      '-vf',
      'scale=1080:1350:flags=lanczos,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '19',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      outPath,
    ]);

    await fs.mkdir(frontendDir, { recursive: true });
    await fs.copyFile(outPath, path.join(frontendDir, `${name}.mp4`));

    const stat = await fs.stat(outPath);
    console.log(`[ssr-hd] Done: ${name}.mp4 (${Math.round(stat.size / 1024)} KB)`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  await fs.mkdir(assetsDir, { recursive: true });
  await renderLoop('aurora-matrix-ssr', buildAuroraFrame);
  await renderLoop('solar-eclipse-ssr', buildEclipseFrame);
}

main().catch((err) => {
  console.error('[ssr-hd] Failed:', err);
  process.exit(1);
});
