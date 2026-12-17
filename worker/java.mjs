import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const javaExe = process.platform === 'win32' ? 'java.exe' : 'java';

async function read(file) { try { return await fs.readFile(file, 'utf8'); } catch { return ''; } }
async function dirs(dir) {
  try { return (await fs.readdir(dir, { withFileTypes: true })).filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => path.join(dir, e.name)); }
  catch { return []; }
}
function property(text, key) {
  const line = text.split(/\r?\n/).find(s => s.trimStart().startsWith(key) && /^[\s=:]/.test(s.trimStart().slice(key.length, key.length + 1)));
  return line?.trimStart().slice(key.length).replace(/^\s*[:=]?\s*/, '').trim().replace(/\\([\\: ])/g, '$1') || '';
}
function majorHint(text) {
  const match = String(text).match(/(?:^|[^\d])(\d+)(?:[.\-_+]|$)/);
  if (!match) return null;
  const n = Number(match[1]);
  return n === 1 ? Number(String(text).match(/1\.(\d+)/)?.[1]) || null : n;
}
function expandHome(value) {
  return value.startsWith('~/') || value.startsWith('~\\') ? path.join(os.homedir(), value.slice(2)) : value;
}
async function inspect(home) {
  if (!home) return null;
  home = expandHome(home);
  // macOS JDK bundles may be specified by their bundle directory.
  for (const candidate of [home, path.join(home, 'Contents', 'Home'), path.join(home, 'libexec', 'openjdk.jdk', 'Contents', 'Home')]) {
    const java = path.join(candidate, 'bin', javaExe);
    try {
      const { stdout, stderr } = await exec(java, ['-version'], { timeout: 5000, windowsHide: true });
      const version = (stderr + stdout).match(/(?:version\s+"?|openjdk\s+)(\d+(?:\.\d+)?)/i)?.[1];
      const major = majorHint(version);
      if (major) return { home: candidate, major };
    } catch { /* try the next bundle layout */ }
  }
  return null;
}

export async function buildEnvironment(root, configuredHome = '') {
  const env = { ...process.env };
  const gradle = await read(path.join(root, 'gradle.properties'));
  const studio = await read(path.join(root, '.gradle', 'config.properties'));
  const criteria = await read(path.join(root, 'gradle', 'gradle-daemon-jvm.properties'));
  const javaVersion = (await read(path.join(root, '.java-version'))).trim();
  const sdkman = (await read(path.join(root, '.sdkmanrc'))).match(/^\s*java\s*=\s*([^\r\n#]+)/m)?.[1]?.trim();
  const toolVersions = (await read(path.join(root, '.tool-versions'))).match(/^\s*java\s+([^\s#]+)/m)?.[1];
  const buildScript = (await read(path.join(root, 'build.gradle.kts'))) + '\n' + (await read(path.join(root, 'build.gradle')));
  const minimum = Number(buildScript.match(/JavaVersion\.current\(\)\s*>=\s*JavaVersion\.VERSION_(\d+)/)?.[1]) || 0;
  const explicit = configuredHome.trim() || property(gradle, 'org.gradle.java.home') || property(studio, 'java.home');
  const required = majorHint(property(criteria, 'toolchainVersion')) || majorHint(javaVersion) || majorHint(sdkman || toolVersions || '');
  let selected;
  if (explicit) {
    const home = path.isAbsolute(expandHome(explicit)) ? expandHome(explicit) : path.resolve(root, expandHome(explicit));
    selected = await inspect(home);
    if (!selected) throw new Error(`Configured JDK home is invalid: ${home}. Update the project setting or Android Preview JDK home.`);
  } else {
    const home = os.homedir();
    const candidates = [env.JAVA_HOME, ...await dirs(path.join(home, '.sdkman', 'candidates', 'java')),
      ...await dirs(path.join(home, '.jdks')), ...await dirs(path.join(home, 'Library', 'Java', 'JavaVirtualMachines')),
      ...await dirs('/Library/Java/JavaVirtualMachines'), ...await dirs(path.join(home, '.gradle', 'jdks')),
      '/opt/homebrew/opt/openjdk@21', '/usr/local/opt/openjdk@21', '/opt/homebrew/opt/openjdk@17',
      '/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/opt/android-studio/jbr'];
    const installed = [];
    for (const candidate of [...new Set(candidates.filter(Boolean))]) {
      const jdk = await inspect(candidate);
      if (jdk) installed.push(jdk);
    }
    selected = required ? installed.find(j => j.major === required)
      : installed.find(j => j.major === 21 && j.major >= minimum)
        || installed.filter(j => j.major >= Math.max(17, minimum) && j.major <= 25).sort((a, b) => a.major - b.major)[0];
    if (!selected && required) throw new Error(`Project requests JDK ${required}, but it was not found. Set Android Preview JDK home in plugin settings.`);
    if (!selected && minimum) throw new Error(`Project requires JDK ${minimum} or newer, but no compatible JDK was found. Set Android Preview JDK home in plugin settings.`);
  }
  if (selected) {
    env.JAVA_HOME = selected.home;
    env.PATH = path.join(selected.home, 'bin') + path.delimiter + (env.PATH || '');
  }
  const sdk = property(await read(path.join(root, 'local.properties')), 'sdk.dir');
  if (sdk && !env.ANDROID_HOME) env.ANDROID_HOME = sdk;
  return env;
}
