import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { write } from '../../tests/helpers/fixtures.ts';

/**
 * Synthetic media for screenshots: every picture, clip and recording is generated here
 * (ffmpeg test sources and gradients), never copied from a real library. Without ffmpeg
 * the files are placeholders of the same size, which the dashboard shows with icons.
 */
const DAY = 86_400_000;

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function ff(args: string[]) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'ignore' });
}

async function age(p: string, days: number) {
  const d = new Date(Date.now() - days * DAY);
  await fs.utimes(p, d, d);
}

export async function populateMediaFixture(home: string): Promise<void> {
  const h = (...s: string[]) => path.join(home, ...s);
  const ffmpeg = hasFfmpeg();
  const mk = async (p: string, bytes: number, gen: (() => void) | null, days: number) => {
    await fs.mkdir(path.dirname(p), { recursive: true });
    if (ffmpeg && gen) gen();
    else await write(p, bytes);
    await age(p, days);
  };

  // Videos (Movies): playable H.264 MP4/MOV clips with real sizes from a high bitrate.
  const video = (p: string, src: string, secs: number, rate: string) => () =>
    ff([
      '-f',
      'lavfi',
      '-i',
      `${src}=size=1280x720:rate=30:duration=${secs}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${secs}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-b:v',
      rate,
      '-maxrate',
      rate,
      '-minrate',
      rate,
      '-bufsize',
      rate,
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      p,
    ]);
  await mk(
    h('Movies', 'Holiday drone flight 4K.mp4'),
    180e6,
    video(h('Movies', 'Holiday drone flight 4K.mp4'), 'testsrc2', 24, '60M'),
    420,
  );
  await mk(
    h('Movies', 'Conference keynote.mov'),
    90e6,
    video(h('Movies', 'Conference keynote.mov'), 'smptehdbars', 24, '30M'),
    210,
  );
  await mk(
    h('Movies', 'Exports', 'Product teaser v3.mp4'),
    45e6,
    video(h('Movies', 'Exports', 'Product teaser v3.mp4'), 'testsrc', 12, '30M'),
    35,
  );
  await mk(h('Downloads', 'Product teaser v3.mp4'), 45e6, null, 30);
  // Exact copy for the duplicate check.
  if (ffmpeg)
    await fs.copyFile(
      h('Movies', 'Exports', 'Product teaser v3.mp4'),
      h('Downloads', 'Product teaser v3.mp4'),
    );
  await age(h('Downloads', 'Product teaser v3.mp4'), 30);

  // Screen recordings (Desktop).
  await mk(
    h('Desktop', 'Screen Recording 2026-11-02 at 10.14.22.mov'),
    60e6,
    video(h('Desktop', 'Screen Recording 2026-11-02 at 10.14.22.mov'), 'rgbtestsrc', 20, '24M'),
    41,
  );
  await mk(
    h('Desktop', 'Screen Recording 2026-12-01 at 16.40.05.mov'),
    25e6,
    video(h('Desktop', 'Screen Recording 2026-12-01 at 16.40.05.mov'), 'testsrc2', 10, '20M'),
    12,
  );

  // Photos (Pictures) and screenshots (Desktop): generated gradients and fractals.
  const image =
    (p: string, src: string, size: string, q = 2) =>
    () =>
      ff([
        '-f',
        'lavfi',
        '-i',
        src.includes('=') ? `${src}:size=${size}` : `${src}=size=${size}`,
        '-frames:v',
        '1',
        '-q:v',
        String(q),
        p,
      ]);
  const photos: Array<[string, string, number]> = [
    ['IMG_4021.jpg', 'mandelbrot', 380],
    ['IMG_4022.jpg', 'gradients=c0=0x1d4ed8:c1=0xf97316:c2=0xfacc15:n=3:speed=0.00001', 380],
    ['IMG_4188.jpg', 'gradients=c0=0x0f766e:c1=0x67e8f9:n=2:speed=0.00001', 220],
    ['IMG_4190.jpg', 'cellauto=rule=110', 220],
    ['DSC_0007.jpg', 'gradients=c0=0x7c3aed:c1=0xec4899:c2=0xf59e0b:n=3:speed=0.00001', 900],
    ['DSC_0008.jpg', 'mandelbrot=start_scale=1.5', 900],
    ['Panorama Lisbon.jpg', 'gradients=c0=0x0ea5e9:c1=0xfde68a:c2=0xf97316:n=3:speed=0.00001', 60],
    ['Family 2025.png', 'gradients=c0=0x22c55e:c1=0x14b8a6:c2=0x3b82f6:n=3:speed=0.00001', 160],
  ];
  for (const [name, src, days] of photos) {
    const p = h('Pictures', 'Camera Roll', name);
    await mk(
      p,
      4e6,
      image(
        p,
        src,
        name.startsWith('Panorama') ? '6000x2000' : '4032x3024',
        name.endsWith('.png') ? 2 : 1,
      ),
      days,
    );
  }
  await mk(h('Pictures', 'Exports', 'IMG_4021 copy.jpg'), 4e6, null, 20);
  if (ffmpeg)
    await fs.copyFile(
      h('Pictures', 'Camera Roll', 'IMG_4021.jpg'),
      h('Pictures', 'Exports', 'IMG_4021 copy.jpg'),
    );
  for (const [i, src] of ['testsrc2', 'smptebars', 'rgbtestsrc', 'testsrc'].entries()) {
    const p = h('Desktop', `Screenshot 2026-12-0${i + 1} at 09.1${i}.4${i}.png`);
    await mk(p, 2e6, image(p, src, '2880x1800'), 3 + i * 9);
  }
  // A RAW photo the browser cannot preview: metadata and Open only.
  await mk(h('Pictures', 'RAW', 'DSC_0102.NEF'), 28e6, null, 640);
  await mk(h('Pictures', 'RAW', 'DSC_0103.NEF'), 27e6, null, 640);

  // Audio (Music): voice memos and a podcast export.
  const audio = (p: string, secs: number, f: number) => () =>
    ff([
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${f}:duration=${secs}`,
      '-ar',
      '44100',
      '-ac',
      '2',
      p,
    ]);
  await mk(
    h('Music', 'Podcast episode 12 master.wav'),
    50e6,
    audio(h('Music', 'Podcast episode 12 master.wav'), 280, 330),
    75,
  );
  await mk(
    h('Music', 'Voice Memos', 'Interview notes.m4a'),
    3e6,
    audio(h('Music', 'Voice Memos', 'Interview notes.m4a'), 200, 220),
    15,
  );
  await mk(h('Music', 'Demo loop.mp3'), 4e6, audio(h('Music', 'Demo loop.mp3'), 240, 520), 300);

  // Documents, archives and installers (placeholder bytes: never opened by a preview).
  await write(h('Documents', 'Annual report 2025.pdf'), 18e6);
  await age(h('Documents', 'Annual report 2025.pdf'), 260);
  await write(h('Documents', 'Pitch deck final.key'), 64e6);
  await age(h('Documents', 'Pitch deck final.key'), 95);
  await write(h('Documents', 'Budget 2026.xlsx'), 2.2e6);
  await age(h('Documents', 'Budget 2026.xlsx'), 18);
  await write(h('Downloads', 'design-assets-2025.zip'), 140e6);
  await age(h('Downloads', 'design-assets-2025.zip'), 330);
  await write(h('Downloads', 'old-backups.tar.gz'), 85e6);
  await age(h('Downloads', 'old-backups.tar.gz'), 700);
  await write(h('Downloads', 'Docker.dmg'), 210e6);
  await age(h('Downloads', 'Docker.dmg'), 150);
  await write(h('Downloads', 'Figma-installer.pkg'), 95e6);
  await age(h('Downloads', 'Figma-installer.pkg'), 60);
  await write(h('Downloads', 'ubuntu-24.04-desktop.iso'), 160e6);
  await age(h('Downloads', 'ubuntu-24.04-desktop.iso'), 500);
  // Large miscellaneous file.
  await write(h('Documents', 'VM', 'test-vm-disk.vmdk'), 230e6);
  await age(h('Documents', 'VM', 'test-vm-disk.vmdk'), 410);
}
