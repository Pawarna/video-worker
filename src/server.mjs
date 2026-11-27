import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '../assets');
const ffmpegBin = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';
const PORT = Number.parseInt(process.env.PORT || '3100', 10);
const WORKER_SECRET = (process.env.WORKER_SECRET || 'dev-fnc-video-worker-secret').trim();

function getR2ClientIfConfigured() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const publicBase = (process.env.R2_PUBLIC_BASE_URL || 'https://cdn.fnc.web.id').replace(/\/+$/, '');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return {
    bucket,
    publicBase,
    client: new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}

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

function probeVideoDuration(filePath) {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegBin, ['-hide_banner', '-i', filePath], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', () => resolve(4));
    proc.on('close', () => {
      const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(stderr);
      if (!m) return resolve(4);
      const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      resolve(Number.isFinite(secs) && secs > 0.5 ? secs : 4);
    });
  });
}

async function resolveBackgroundVideo(bgVideoKey, bgVideoUrl, tmpDir) {
  const safeKey = String(bgVideoKey || '')
    .replace(/[^a-z0-9_-]/gi, '')
    .trim();
  if (safeKey) {
    const localCandidate = path.join(assetsDir, `${safeKey}.mp4`);
    try {
      await fs.access(localCandidate);
      return localCandidate;
    } catch {
      // Fallback to remote URL if not bundled
    }
  }

  if (bgVideoUrl && /^https?:\/\//i.test(bgVideoUrl)) {
    const hash = crypto.createHash('sha256').update(bgVideoUrl).digest('hex').slice(0, 16);
    const cacheDir = path.join(os.tmpdir(), 'fnc-video-worker-bg-cache');
    await fs.mkdir(cacheDir, { recursive: true });
    const cachedPath = path.join(cacheDir, `${hash}.mp4`);
    try {
      await fs.access(cachedPath);
      return cachedPath;
    } catch {
      const res = await fetch(bgVideoUrl);
      if (!res.ok) {
        throw new Error(`Gagal mengunduh bgVideoUrl (${res.status})`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(cachedPath, buf);
      return cachedPath;
    }
  }

  // Fallback default bundled loop
  const fallback = path.join(assetsDir, 'aurora-matrix-ssr.mp4');
  await fs.access(fallback);
  return fallback;
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '16mb' }));
app.use('/assets', express.static(assetsDir, { maxAge: '365d', immutable: true }));

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'fnc-video-worker',
    r2_configured: Boolean(getR2ClientIfConfigured()),
    timestamp: new Date().toISOString(),
  });
});

app.post('/render-video', async (req, res) => {
  const providedSecret = String(req.get('X-Worker-Secret') || '').trim();
  if (!WORKER_SECRET || providedSecret !== WORKER_SECRET) {
    return res.status(401).json({ ok: false, error: 'Unauthorized worker secret' });
  }

  const { bgVideoKey, bgVideoUrl, overlayPngBase64, outputKey, durationSec } = req.body || {};
  if (!overlayPngBase64 || typeof overlayPngBase64 !== 'string') {
    return res.status(400).json({ ok: false, error: 'overlayPngBase64 wajib diisi' });
  }

  const duration = Math.min(60, Math.max(3, Number(durationSec) || 30));
  const jobId = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const tmpDir = path.join(os.tmpdir(), `fnc-render-${jobId}`);

  try {
    await fs.mkdir(tmpDir, { recursive: true });
    const cleanBase64 = overlayPngBase64.replace(/^data:image\/png;base64,/, '');
    const overlayPath = path.join(tmpDir, 'overlay.png');
    const outPath = path.join(tmpDir, 'output.mp4');
    await fs.writeFile(overlayPath, Buffer.from(cleanBase64, 'base64'));

    const bgPath = await resolveBackgroundVideo(bgVideoKey, bgVideoUrl, tmpDir);
    const bgDuration = await probeVideoDuration(bgPath);
    const singleCycle = Math.min(duration, Math.max(2, Math.min(bgDuration, 10)));

    if (duration > singleCycle + 0.5) {
      // Fast 2-pass render: composite 1 seamless loop cycle, then stream-copy + mux silent AAC to target duration
      const cyclePath = path.join(tmpDir, 'cycle.mp4');
      await runFfmpeg([
        '-y',
        '-stream_loop',
        '-1',
        '-i',
        bgPath,
        '-i',
        overlayPath,
        '-filter_complex',
        '[0:v]scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350,setsar=1[bg];[1:v]scale=1080:1350[ov];[bg][ov]overlay=0:0:format=auto,format=yuv420p[out]',
        '-map',
        '[out]',
        '-t',
        String(singleCycle),
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-g',
        '30',
        '-pix_fmt',
        'yuv420p',
        '-an',
        cyclePath,
      ]);

      await runFfmpeg([
        '-y',
        '-stream_loop',
        '-1',
        '-i',
        cyclePath,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-t',
        String(duration),
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        outPath,
      ]);
    } else {
      await runFfmpeg([
        '-y',
        '-stream_loop',
        '-1',
        '-i',
        bgPath,
        '-i',
        overlayPath,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-filter_complex',
        '[0:v]scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350,setsar=1[bg];[1:v]scale=1080:1350[ov];[bg][ov]overlay=0:0:format=auto,format=yuv420p[out]',
        '-map',
        '[out]',
        '-map',
        '2:a',
        '-t',
        String(duration),
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        outPath,
      ]);
    }

    const mp4Buffer = await fs.readFile(outPath);
    const r2 = getR2ClientIfConfigured();
    const cleanOutputKey = String(outputKey || `canvas-videos/${jobId}.mp4`).replace(/^\/+/, '');

    if (r2) {
      await r2.client.send(
        new PutObjectCommand({
          Bucket: r2.bucket,
          Key: cleanOutputKey,
          Body: mp4Buffer,
          ContentType: 'video/mp4',
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
      return res.status(200).json({
        ok: true,
        url: `${r2.publicBase}/${cleanOutputKey}`,
        size: mp4Buffer.length,
        width: 1080,
        height: 1350,
        duration,
      });
    }

    return res.status(200).json({
      ok: true,
      mp4Base64: mp4Buffer.toString('base64'),
      size: mp4Buffer.length,
      width: 1080,
      height: 1350,
      duration,
    });
  } catch (err) {
    console.error('[video-worker] Render error:', err);
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Gagal merender video kartu',
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.listen(PORT, () => {
  console.log(`[video-worker] Listening on http://0.0.0.0:${PORT}`);
});
