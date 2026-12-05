import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const exec = promisify(execFile);
export async function convertArtifact(file: string, engine: string) {
  if (engine !== 'pptx' && engine !== 'plantuml')
    return new Response('Unsupported conversion', { status: 400 });
  const dir = await mkdtemp(path.join(tmpdir(), 'atlas-preview-'));
  try {
    const slides = engine === 'pptx',
      input = path.join(dir, slides ? 'source.pptx' : 'source.puml');
    if ((await stat(file)).size > 50 * 1024 * 1024)
      return new Response('File exceeds 50 MiB', { status: 413 });
    await writeFile(input, await readFile(file));
    let cmd = slides ? process.env.ATLAS_SOFFICE || 'soffice' : 'plantuml';
    let args = slides
      ? [
          '-env:UserInstallation=' + pathToFileURL(path.join(dir, 'profile')).href,
          '--headless',
          '--convert-to',
          'pdf',
          '--outdir',
          dir,
          input,
        ]
      : ['-tsvg', '-charset', 'UTF-8', input];
    if (!slides && process.env.ATLAS_PLANTUML_JAR) {
      cmd = 'java';
      args = ['-DPLANTUML_SECURITY_PROFILE=SANDBOX', '-jar', process.env.ATLAS_PLANTUML_JAR, ...args];
    }
    await exec(cmd, args, {
      cwd: dir,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, PLANTUML_SECURITY_PROFILE: 'SANDBOX' },
    });
    const output = path.join(dir, slides ? 'source.pdf' : 'source.svg');
    if ((await stat(output)).size > 50 * 1024 * 1024) throw Error('Output exceeds 50 MiB');
    return new Response(new Uint8Array(await readFile(output)), {
      headers: {
        'Content-Type': slides ? 'application/pdf' : 'image/svg+xml',
        'Content-Disposition': 'attachment',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return new Response(
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'Install ' +
          (engine === 'pptx' ? 'LibreOffice' : 'PlantUML and Java') +
          ' and check atlas-docs doctor.'
        : 'Conversion failed. Check the file and converter.',
      { status: 422 },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
