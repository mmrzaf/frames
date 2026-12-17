import { readFileSync, renameSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { capture } from './capture/index.ts';
import { cleanProject } from './clean.ts';
import { doctor } from './doctor.ts';
import { FrameError, messageOf, usage } from './errors.ts';
import { json } from './files.ts';
import { inspectAudio, verify } from './inspect/signals.ts';
import { resolveSource } from './inspect/source.ts';
import { compareVisual, contactSheet, inspectVisual } from './inspect/visual.ts';
import { installSignalHandlers } from './lifecycle.ts';
import { analyzeAudio, type MediaKind, prepareMedia, readMedia } from './media/index.ts';
import {
  type CreateOptions,
  createProject,
  discover,
  loadProject,
  type Project,
  ROOT,
  workspace,
} from './project.ts';
import { defaultWorkers, type Progress, renderStills, renderVideo } from './render/index.ts';
import { studio } from './studio.ts';

type Values = Record<string, string | boolean | undefined>;

interface Context {
  root: string;
  positionals: string[];
  values: Values;
  json: boolean;
  /** Print a result: JSON when --json, otherwise the human text. */
  print(result: object, text: string): void;
}

interface Command {
  usage: string;
  summary: string;
  details: string;
  options?: Record<string, { type: 'string' | 'boolean' }>;
  positionals: [min: number, max: number];
  run(c: Context): Promise<number>;
}

const string = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const renderOptions = { from: string, to: string, workers: string, fresh: flag };

function integer(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) usage(`--${name} expects a whole number`);
  return Number(value);
}

function decimal(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/u.test(value)) usage(`--${name} expects a number`);
  return Number(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) usage(`--${name} is required`);
  return value;
}

const rel = (root: string, path: string) => relative(process.cwd(), path) || relative(root, path);

/**
 * Progress on stderr: a live line on a terminal, otherwise a line about every 10 % or 15 s.
 * The rate counts from the first finished frame, so browser start-up does not distort it.
 */
function progressReporter(label: string): (p: Progress) => void {
  let first: number | undefined;
  let lastLine = 0;
  let lastShare = -1;
  return ({ done, total, elapsedSeconds }) => {
    first ??= elapsedSeconds;
    const rate = done > 1 ? (done - 1) / Math.max(elapsedSeconds - first, 1e-3) : 0;
    const eta = rate ? ` · ${((total - done) / rate).toFixed(0)} s left` : '';
    const line = `${label} ${done}/${total} frames${rate ? ` · ${rate.toFixed(1)} fps` : ''}${eta}`;
    if (process.stderr.isTTY) {
      process.stderr.write(`\r${line}\u001b[K${done === total ? '\n' : ''}`);
      return;
    }
    const share = Math.floor((done / total) * 10);
    if (done === total || share > lastShare || elapsedSeconds - lastLine >= 15) {
      process.stderr.write(`${line}\n`);
      lastShare = share;
      lastLine = elapsedSeconds;
    }
  };
}

function summarize(root: string, p: Project) {
  const m = p.manifest;
  return {
    id: p.id,
    path: relative(root, p.directory),
    title: m.title,
    width: m.width,
    height: m.height,
    fps: m.fps,
    durationFrames: m.durationFrames,
    durationSeconds: m.durationFrames / m.fps,
  };
}

const commands: Record<string, Command> = {
  doctor: {
    usage: 'frame doctor',
    summary: 'Check Node, Chromium, FFmpeg and fonts; renders one real headless screenshot',
    details: 'Run first on a new machine, and whenever a render fails for a reason outside your source.',
    positionals: [0, 0],
    async run(c) {
      const report = await doctor(c.root);
      const lines = report.checks.map(k => `${k.status.toUpperCase().padEnd(7)} ${k.name}: ${k.detail}`);
      c.print(report, [...lines, report.ok ? 'Ready.' : 'Fix the errors above.'].join('\n'));
      return report.ok ? 0 : 1;
    },
  },
  new: {
    usage:
      'frame new <id> [--width N] [--height N] [--fps N] [--frames N | --seconds S] [--seed N] [--title TEXT]',
    summary: 'Create videos/<id>/ (or examples/<name>/) from the template',
    details:
      'Defaults come from frame.json. Nothing existing is overwritten. IDs are lowercase-hyphenated, with optional groups (promo/intro).',
    options: {
      width: string,
      height: string,
      fps: string,
      frames: string,
      seconds: string,
      seed: string,
      title: string,
    },
    positionals: [1, 1],
    async run(c) {
      const v = c.values;
      if (v.frames !== undefined && v.seconds !== undefined) usage('Give --frames or --seconds, not both');
      const options: CreateOptions = {};
      for (const [name, field] of [
        ['width', 'width'],
        ['height', 'height'],
        ['fps', 'fps'],
        ['frames', 'durationFrames'],
        ['seed', 'seed'],
      ] as const) {
        const n = integer(v[name], name);
        if (n !== undefined) options[field] = n;
      }
      const seconds = decimal(v.seconds, 'seconds');
      if (seconds !== undefined) {
        const fps = options.fps ?? workspace(c.root).defaults.fps;
        const frames = seconds * fps;
        if (Math.abs(frames - Math.round(frames)) > 1e-9)
          usage(`${seconds} s is not a whole number of frames at ${fps} fps`);
        options.durationFrames = Math.round(frames);
      }
      if (typeof v.title === 'string') options.title = v.title;
      const p = createProject(c.root, c.positionals[0]!, options);
      const path = relative(c.root, p.directory);
      c.print(
        summarize(c.root, p),
        [
          `Created ${path} (${p.manifest.width}x${p.manifest.height}, ${p.manifest.fps} fps, ${p.manifest.durationFrames} frames)`,
          `Edit ${path}/src/index.ts, then: ./bin/frame still ${p.id} --at 0,${Math.floor(p.manifest.durationFrames / 2)}`,
        ].join('\n'),
      );
      return 0;
    },
  },
  list: {
    usage: 'frame list',
    summary: 'List productions in videos/ and examples/; report invalid ones',
    details: 'Exit 1 when any production fails to load, with the reason.',
    positionals: [0, 0],
    async run(c) {
      const found = discover(c.root);
      const rows = found.projects.map(p => {
        const m = p.manifest;
        return `${p.id.padEnd(32)} ${`${m.width}x${m.height}`.padEnd(10)} ${String(m.fps).padStart(3)} fps ${(m.durationFrames / m.fps).toFixed(1).padStart(7)} s  ${m.title}`;
      });
      for (const bad of found.invalid) rows.push(`INVALID ${bad.id}: ${bad.error}`);
      c.print(
        { productions: found.projects.map(p => summarize(c.root, p)), invalid: found.invalid },
        rows.length ? rows.join('\n') : 'No productions. Create one with ./bin/frame new <id>.',
      );
      return found.invalid.length ? 1 : 0;
    },
  },
  still: {
    usage: 'frame still <id> --at N[,N...] [--workers N]',
    summary: 'Render native-resolution PNGs of source frames; several frames also make a sheet',
    details:
      'Fastest way to look at your work: no video encoding. N are zero-based frame indices, not seconds. Writes build/still-N.png; with several frames also build/stills.png, a labeled contact sheet.',
    options: { at: string, workers: string },
    positionals: [1, 1],
    async run(c) {
      const at = typeof c.values.at === 'string' ? c.values.at : '0';
      if (!/^\d+(,\d+)*$/u.test(at)) usage('--at expects frame numbers like 0 or 0,45,90');
      const project = loadProject(c.root, c.positionals[0]!);
      const result = await renderStills(project, at.split(',').map(Number), {
        workers: integer(c.values.workers, 'workers'),
      });
      let sheet: string | null = null;
      if (result.stills.length > 1) {
        sheet = join(project.directory, 'build', 'stills.png');
        // Made beside the sheet and renamed over it, so a reader never sees half an image.
        const staged = join(project.directory, 'build', `.stills-${process.pid}.png`);
        const fps = project.manifest.fps;
        try {
          await contactSheet(
            result.stills.map(s => s.output),
            result.stills.map(s => `frame ${s.frame}  ${(s.frame / fps).toFixed(2)}s`),
            Math.min(3, result.stills.length),
            staged,
            640,
          );
          renameSync(staged, sheet);
        } finally {
          rmSync(staged, { force: true });
        }
      }
      c.print(
        { ...result, sheet },
        [
          ...result.stills.map(s => `Frame ${s.frame}: ${rel(c.root, s.output)}`),
          ...(sheet ? [`Sheet: ${rel(c.root, sheet)}`] : []),
          `(${result.elapsedSeconds} s) Open the PNG to review it.`,
        ].join('\n'),
      );
      return 0;
    },
  },
  preview: {
    usage: 'frame preview <id> [--from N] [--to N] [--workers N] [--fresh]',
    summary: 'Render a fast half-resolution MP4 draft',
    details: `Same frames and timing as the final at half the pixels. --from/--to are zero-based frame indices, [from, to); a partial draft is written as build/preview-FROM-TO.mp4. Workers default to ${defaultWorkers()} on this machine. An unchanged production is served from cache unless --fresh.`,
    options: renderOptions,
    positionals: [1, 1],
    run: c => renderCommand(c, 'preview'),
  },
  render: {
    usage: 'frame render <id> [--from N] [--to N] [--workers N] [--fresh]',
    summary: 'Render the full-resolution H.264 MP4 (with AAC when audio.json exists)',
    details:
      'Writes build/final.mp4 (or build/final-FROM-TO.mp4 for a range). The output is validated and fully decoded before it replaces the previous one; a failed render never touches it.',
    options: renderOptions,
    positionals: [1, 1],
    run: c => renderCommand(c, 'final'),
  },
  studio: {
    usage: 'frame studio <id> [--port N]',
    summary: 'Open a live, scrubbable preview in your browser (for people; runs until Ctrl-C)',
    details:
      'Serves the production on 127.0.0.1 and reloads when sources change. Agents should use still/preview instead.',
    options: { port: string },
    positionals: [1, 1],
    async run(c) {
      const session = await studio(c.root, c.positionals[0]!, integer(c.values.port, 'port') ?? 0);
      c.print(
        { ok: true, url: session.url },
        `Studio for ${c.positionals[0]}: ${session.url}\nCtrl-C to stop.`,
      );
      await new Promise(() => {});
      return 0;
    },
  },
  capture: {
    usage:
      'frame capture <id> --name NAME (--url URL | --html assets/PAGE.html) [--script src/FILE.ts] [--ready SELECTOR] [--width N --height N] [--device-scale 1|2] [--mobile] [--seconds S [--fps N]]',
    summary: 'Screenshot or record a web page into assets/captures/NAME/',
    details:
      'Without --seconds: one PNG. With --seconds: a silent VP9 WebM recorded in real time plus a final PNG; a --script exporting capture(page) drives clicks and typing. Pointer positions are saved to metadata.json for overlays. Assets are never overwritten. See docs/capture.md.',
    options: {
      name: string,
      url: string,
      html: string,
      script: string,
      ready: string,
      width: string,
      height: string,
      'device-scale': string,
      mobile: flag,
      fps: string,
      seconds: string,
    },
    positionals: [1, 1],
    async run(c) {
      const v = c.values;
      const result = await capture(loadProject(c.root, c.positionals[0]!), {
        name: required(v.name, 'name'),
        url: text(v.url),
        html: text(v.html),
        script: text(v.script),
        ready: text(v.ready),
        width: integer(v.width, 'width'),
        height: integer(v.height, 'height'),
        deviceScale: integer(v['device-scale'], 'device-scale'),
        mobile: v.mobile === true,
        fps: integer(v.fps, 'fps'),
        seconds: decimal(v.seconds, 'seconds'),
      });
      c.print(
        result,
        `Captured ${rel(c.root, result.output)}${result.repeatedFrames ? ` (${result.repeatedFrames} frames repeated because capture fell behind)` : ''}\nUse it in src as asset('${result.asset}')`,
      );
      return 0;
    },
  },
  media: {
    usage:
      'frame media probe <file>\n       frame media prepare <id> --input FILE --name NAME --kind video|audio|image [--from S] [--duration S] [--width N --height N] [--fps N]\n       frame media analyze <id> assets/SOUND',
    summary: 'Inspect, convert or analyze media files for a production',
    details: [
      'probe: compact stream metadata of any local media file.',
      'prepare: convert outside media into assets/media/NAME/ (silent VP9 WebM, 48 kHz stereo WAV or PNG). Times are seconds.',
      'analyze: write assets/SOUND.analysis.json beside a sound: per-frame level, low/mid/high bands (0..1) and onset times, to drive visuals from audio.',
    ].join('\n'),
    options: {
      input: string,
      name: string,
      kind: string,
      from: string,
      duration: string,
      width: string,
      height: string,
      fps: string,
    },
    positionals: [2, 3],
    async run(c) {
      const [sub, target, extra] = c.positionals as [string, string, string | undefined];
      const v = c.values;
      if (sub === 'probe' && extra === undefined) {
        const media = readMedia(target);
        const streams = media.streams.map(
          s =>
            `${s.type}:${s.codec}${s.width ? ` ${s.width}x${s.height}` : ''}${s.fps ? ` ${+s.fps.toFixed(3)}fps` : ''}`,
        );
        c.print(media, `${media.path}\n${media.format}, ${media.duration ?? '?'} s, ${streams.join('; ')}`);
        return 0;
      }
      if (sub === 'prepare' && extra === undefined) {
        const result = await prepareMedia(loadProject(c.root, target), {
          input: required(v.input, 'input'),
          name: required(v.name, 'name'),
          kind: required(v.kind, 'kind') as MediaKind,
          from: decimal(v.from, 'from'),
          duration: decimal(v.duration, 'duration'),
          width: integer(v.width, 'width'),
          height: integer(v.height, 'height'),
          fps: integer(v.fps, 'fps'),
        });
        c.print(result, `Prepared ${rel(c.root, result.output)}\nUse it in src as asset('${result.asset}')`);
        return 0;
      }
      if (sub === 'analyze' && extra !== undefined) {
        const result = await analyzeAudio(loadProject(c.root, target), extra);
        c.print(
          result,
          `Analyzed ${result.seconds} s into ${result.frames} frames, ${result.onsets} onsets: ${rel(c.root, result.output)}\nImport it in src: import analysis from '../${result.asset}' with { type: 'json' };`,
        );
        return 0;
      }
      return usage('Use media probe <file>, media prepare <id> ..., or media analyze <id> assets/SOUND');
    },
  },
  inspect: {
    usage:
      'frame inspect <id|file> [--source preview|final] [--samples N | --at S | --from S --to S --fps N | --audio] [--out DIR]',
    summary: 'Contact sheet, exact frame, short sequence or audio waveform of encoded video',
    details:
      'Default: up to 12 labeled frames spread over the video in one PNG. --at S: one full-resolution frame. --from/--to/--fps: up to 24 frames of a short span, to judge motion. --audio: waveform, loudness and peaks. Times are seconds. For an ID, --source picks preview or final (default: final if it exists).',
    options: {
      source: string,
      samples: string,
      at: string,
      from: string,
      to: string,
      fps: string,
      audio: flag,
      out: string,
    },
    positionals: [1, 1],
    async run(c) {
      const v = c.values;
      const source = resolveSource(c.root, c.positionals[0]!, text(v.source));
      const out = text(v.out);
      if (v.audio === true) {
        if (['samples', 'at', 'from', 'to', 'fps'].some(k => v[k] !== undefined))
          usage('--audio cannot be combined with frame options');
        const r = await inspectAudio(source, out);
        const a = r.audio;
        c.print(
          r,
          r.present
            ? `Waveform: ${rel(c.root, r.output!)}\nPeak ${a?.samplePeakDbfs ?? '?'} dBFS · ${a?.integratedLufs ?? '?'} LUFS · true peak ${a?.truePeakDbtp ?? '?'} dBTP\nWarnings: ${r.warnings.map(w => `${w.code}×${w.count}`).join(', ') || 'none'}`
            : 'No audio stream.',
        );
        return 0;
      }
      const r = await inspectVisual(source, {
        at: decimal(v.at, 'at'),
        from: decimal(v.from, 'from'),
        to: decimal(v.to, 'to'),
        fps: decimal(v.fps, 'fps'),
        samples: integer(v.samples, 'samples'),
        out,
      });
      c.print(
        r,
        `${r.samples.length} frame${r.samples.length === 1 ? '' : 's'}: ${rel(c.root, r.output)}\nOpen the PNG to review it.`,
      );
      return 0;
    },
  },
  compare: {
    usage: 'frame compare <a> <b> [--samples N] [--out DIR]',
    summary: 'Side-by-side sheet of two videos at the same times (A left, B right)',
    details:
      'Arguments are production IDs (their final) or media files. Up to 6 pairs over the common duration.',
    options: { samples: string, out: string },
    positionals: [2, 2],
    async run(c) {
      const [a, b] = c.positionals as [string, string];
      const r = await compareVisual(resolveSource(c.root, a), resolveSource(c.root, b), {
        samples: integer(c.values.samples, 'samples'),
        out: text(c.values.out),
      });
      c.print(r, `${r.pairs.length} pairs: ${rel(c.root, r.output)}`);
      return 0;
    },
  },
  verify: {
    usage: 'frame verify <id|file> [--source preview|final] [--out DIR]',
    summary:
      'Decode everything and check the file against its production; flag black, frozen, silent or clipping spans',
    details:
      'Exit 1 on technical failure (damaged media, wrong size, frame count, duration or audio layout). Black/freeze/silence/peak warnings do not fail: judge them in context. Verification is not a review of how the video looks or sounds.',
    options: { source: string, out: string },
    positionals: [1, 1],
    async run(c) {
      const r = await verify(
        resolveSource(c.root, c.positionals[0]!, text(c.values.source), true),
        text(c.values.out),
      );
      c.print(
        r,
        [
          `${r.ok ? 'Verified' : 'FAILED'}: ${rel(c.root, r.source.path)} (${r.decodedFrames ?? 'no'} video frames)`,
          ...r.errors,
          `Warnings: ${r.warnings.map(w => `${w.code}×${w.count}`).join(', ') || 'none'}`,
          `Report: ${rel(c.root, r.report)}`,
        ].join('\n'),
      );
      return r.ok ? 0 : 1;
    },
  },
  clean: {
    usage: 'frame clean <id>',
    summary: "Delete a production's build/ directory (renders, stills, reports)",
    details: 'Sources and assets are never touched. Refuses while a render of that production is running.',
    positionals: [1, 1],
    async run(c) {
      const r = cleanProject(loadProject(c.root, c.positionals[0]!));
      c.print(r, r.removed ? `Removed ${r.id}/build` : `${r.id} has no build/`);
      return 0;
    },
  },
};

async function renderCommand(c: Context, mode: 'preview' | 'final'): Promise<number> {
  const v = c.values;
  const project = loadProject(c.root, c.positionals[0]!);
  const r = await renderVideo(project, mode, {
    from: integer(v.from, 'from'),
    to: integer(v.to, 'to'),
    workers: integer(v.workers, 'workers'),
    fresh: v.fresh === true,
    onProgress: progressReporter(mode),
  });
  const next =
    mode === 'preview'
      ? `./bin/frame inspect ${r.profile.from === 0 && r.profile.to === project.manifest.durationFrames ? `${project.id} --source preview` : rel(c.root, r.output)}`
      : `./bin/frame verify ${project.id}`;
  c.print(
    r,
    `${r.cached ? 'Unchanged, from cache' : 'Rendered'}: ${rel(c.root, r.output)} (${r.profile.width}x${r.profile.height}, ${r.profile.to - r.profile.from} frames, ${r.elapsedSeconds} s${r.cached ? '' : `, ${r.workers} workers`})\nNext: ${next}`,
  );
  return 0;
}

function helpText(command: Command): string {
  return `Usage: ${command.usage}\n\n${command.summary}.\n${command.details}\n\nAll commands accept --json (one JSON object on stdout) and --help.\n`;
}

function overview(): string {
  const width = Math.max(...Object.keys(commands).map(n => n.length));
  const rows = Object.entries(commands).map(
    ([name, command]) => `  ${name.padEnd(width)}  ${command.summary}`,
  );
  return `Frame: make videos with code, rendered frame by frame in a browser.

Usage: ./bin/frame <command> [options]

${rows.join('\n')}
  ${'help'.padEnd(width)}  help <command>, or help workflow for the production guide

Loop: new → still → preview → inspect → render → verify.
Render ranges and --at for still are frame indices; inspect, capture and media use seconds.
Exit codes: 0 ok, 1 failed, 2 bad command line. --json for machine-readable output.
`;
}

export async function main(argv: string[], root = ROOT): Promise<number> {
  const wantsJson = argv.includes('--json');
  const out = (s: string) => process.stdout.write(s.endsWith('\n') ? s : `${s}\n`);
  try {
    const [name, ...rest] = argv;
    if (name === undefined || name === '--help' || name === '-h') {
      out(overview());
      return 0;
    }
    if (name === '--version' || name === 'version') {
      out(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
      return 0;
    }
    if (name === 'help') {
      const topic = rest[0];
      if (rest.length > 1) usage('help takes at most one topic');
      if (topic === undefined) out(overview());
      else if (topic === 'workflow') out(readFileSync(join(root, 'docs', 'guide.md'), 'utf8'));
      else if (Object.hasOwn(commands, topic)) out(helpText(commands[topic]!));
      else usage(`No help topic "${topic}"`, 'Run ./bin/frame help to list commands.');
      return 0;
    }
    if (!Object.hasOwn(commands, name))
      usage(`Unknown command "${name}"`, 'Run ./bin/frame help to list commands.');
    const command = commands[name]!;
    if (rest.includes('--help') || rest.includes('-h')) {
      out(helpText(command));
      return 0;
    }
    let parsed: { values: Values; positionals: string[]; tokens: { kind: string; name?: string }[] };
    try {
      parsed = parseArgs({
        args: rest,
        options: { ...command.options, json: flag },
        allowPositionals: true,
        strict: true,
        tokens: true,
      }) as typeof parsed;
    } catch (error) {
      return usage(messageOf(error), `Run ./bin/frame help ${name}.`);
    }
    // parseArgs keeps the last of repeated options; a repeat is more likely a mistake than intent.
    const seen = new Set<string>();
    for (const token of parsed.tokens)
      if (token.kind === 'option' && token.name) {
        if (seen.has(token.name))
          usage(`Option --${token.name} is given more than once`, `Run ./bin/frame help ${name}.`);
        seen.add(token.name);
      }
    const [min, max] = command.positionals;
    if (parsed.positionals.length < min || parsed.positionals.length > max)
      usage(`Expected: ${command.usage.split('\n')[0]}`, `Run ./bin/frame help ${name}.`);
    installSignalHandlers();
    return await command.run({
      root,
      positionals: parsed.positionals,
      values: parsed.values,
      json: wantsJson,
      print: (result, human) => out(wantsJson ? json(result) : human),
    });
  } catch (error) {
    const code = error instanceof FrameError ? error.code : 'FAILED';
    const hint = error instanceof FrameError ? error.hint : undefined;
    const message = messageOf(error);
    if (wantsJson) out(json({ ok: false, error: { code, message, ...(hint ? { hint } : {}) } }));
    else process.stderr.write(`frame: ${message}\n${hint ? `hint: ${hint}\n` : ''}`);
    return error instanceof FrameError ? error.exitCode : 1;
  }
}
