import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '../assets');
const ffmpegBin = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-600)}`));
    });
  });
}

/**
 * Generate 4-second seamless 1080x1350 30fps H.264 yuv420p MP4 background loops
 * for SSR video card skins:
 *  1. aurora-matrix-ssr.mp4 : flowing emerald-lime-cyan aurora waves on dark obsidian grid
 *  2. solar-eclipse-ssr.mp4 : warm golden-amber solar corona waves on deep onyx sky
 */
async function main() {
  await fs.mkdir(assetsDir, { recursive: true });

  const specs = [
    {
      name: 'aurora-matrix-ssr.mp4',
      // Smooth 540x675 mathematical aurora plasma upscaled cleanly to 1080x1350 + crisp dark grid lines
      lavfi: [
        `nullsrc=s=360x450:r=30:d=4`,
        `geq=` +
          `r='clip(10 + 26*sin(2*PI*T/4 + X/52 + Y/85) + 18*cos(2*PI*T/4 - Y/46), 6, 68)':` +
          `g='clip(34 + 62*sin(2*PI*T/4 + X/44 - Y/64) + 38*cos(2*PI*T/4 + (X+Y)/72), 14, 165)':` +
          `b='clip(38 + 54*cos(2*PI*T/4 - X/48 + Y/58) + 28*sin(2*PI*T/4 + Y/40), 18, 150)'`,
        `scale=1080:1350:flags=bicubic`,
        `drawgrid=w=72:h=72:t=1:c=0xCDF22B@0.09`,
        `drawbox=x=28:y=28:w=1024:h=1294:color=0xCDF22B@0.32:t=2`,
        `format=yuv420p`,
      ].join(','),
    },
    {
      name: 'solar-eclipse-ssr.mp4',
      // Warm obsidian + glowing gold/amber corona waves (no purple/violet)
      lavfi: [
        `nullsrc=s=360x450:r=30:d=4`,
        `geq=` +
          `r='clip(28 + 82*exp(-((hypot(X-180,Y-225)-108)*(hypot(X-180,Y-225)-108))/1450)*(0.75+0.25*sin(2*PI*T/4 + atan2(Y-225,X-180)*3)) + 16*sin(2*PI*T/4 + Y/50), 10, 195)':` +
          `g='clip(18 + 56*exp(-((hypot(X-180,Y-225)-108)*(hypot(X-180,Y-225)-108))/1450)*(0.75+0.25*sin(2*PI*T/4 + atan2(Y-225,X-180)*3)) + 10*cos(2*PI*T/4 + X/55), 8, 145)':` +
          `b='clip(10 + 16*exp(-((hypot(X-180,Y-225)-108)*(hypot(X-180,Y-225)-108))/1450), 6, 48)'`,
        `scale=1080:1350:flags=bicubic`,
        `drawbox=x=28:y=28:w=1024:h=1294:color=0xF59E0B@0.35:t=2`,
        `format=yuv420p`,
      ].join(','),
    },
  ];

  for (const spec of specs) {
    const outPath = path.join(assetsDir, spec.name);
    console.log(`[video-worker] Generating ${spec.name} ...`);
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      spec.lavfi,
      '-t',
      '4',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      outPath,
    ]);
    const stat = await fs.stat(outPath);
    console.log(`[video-worker] Ready: ${spec.name} (${Math.round(stat.size / 1024)} KB)`);
  }
}

main().catch((err) => {
  console.error('[video-worker] Failed to generate loops:', err);
  process.exit(1);
});
