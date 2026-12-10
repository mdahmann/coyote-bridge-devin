// Compare exact bytes and membership, including tracked dotfiles. Never hash untracked local settings.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';

const name = 'MANIFEST.sha256';
const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
if (!paths.includes(name)) throw Error('Run from the repository root with a tracked manifest.');
const lines = paths.filter(path => path !== name).sort().map(path => {
  if (/[\r\n\\]/.test(path) || !lstatSync(path).isFile()) throw Error('Unsupported file in source tree');
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  return digest + '  ' + path + '\n';
});
if (process.argv[2] === '--write') {
  if (!lstatSync(name).isFile()) throw Error('Expected a regular manifest file');
  writeFileSync(name, lines.join(''));
} else if (!lstatSync(name).isFile() || readFileSync(name, 'utf8') !== lines.join('')) {
  throw Error('Source file list or contents changed. Review the diff, stage new files and run npm run manifest.');
}
console.log('Source manifest · ' + lines.length + ' files');
