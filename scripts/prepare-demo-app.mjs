import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const app = path.join(root, 'Payload/Runner.app');
const backup = path.join(root, 'demo-sync-backup-20261208/Payload/Runner.app');
const binaryPath = path.join(app, 'Frameworks/App.framework/App');
const plistPath = path.join(app, 'Info.plist');
const hash = data => createHash('sha256').update(data).digest('hex');
function dartStringHash(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) { h = (h + text.charCodeAt(i)) >>> 0; h = (h + (h << 10)) >>> 0; h ^= h >>> 6; }
  h = (h + (h << 3)) >>> 0; h ^= h >>> 11; h = (h + (h << 15)) >>> 0;
  return (h & 0x3fffffff) || 1;
}
// Only display literals change. String storage length, object size, instructions,
// API paths and authentication remain untouched. Recompute cached Dart hashes.
const labels = [
  ['Số dư tài khoản', 'SỐ DƯ MÔ PHỎNG'],
  ['Chuyển tiền thành công', 'MÔ PHỎNG — TIỀN GIẢ'],
  ['Phiên bản đặc biệt mừng Quốc Khánh', 'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT'],
  ['Vui lòng kiểm tra chính xác thông tin trước khi xác nhận giao dịch.', 'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT'],
  ['Thông báo biến động số dư MB Bank', 'MÔ PHỎNG — KHÔNG PHẢI TIỀN THẬT'],
  ['đến với MB Bank', 'TIỀN GIẢ LẬP']
];
const original = await fs.readFile(binaryPath);
const output = Buffer.from(original);
const records = [];
for (const [from, label] of labels) {
  if (label.length > from.length) throw new Error('Label does not fit: ' + label);
  const text = label.padEnd(from.length, ' ');
  const needle = Buffer.from(from, 'utf16le');
  const replacement = Buffer.from(text, 'utf16le');
  const matches = [];
  for (let offset = original.indexOf(needle); offset >= 0; offset = original.indexOf(needle, offset + 1)) {
    if (offset >= 16 && offset % 8 === 0 && original.readBigUInt64LE(offset - 8) === BigInt(from.length * 2) && original.readUInt32LE(offset - 12) === dartStringHash(from)) matches.push(offset);
  }
  if (matches.length === 0 && original.includes(replacement)) continue;
  if (matches.length !== 1) throw new Error('Expected exactly one complete Dart string: ' + from);
  const offset = matches[0];
  replacement.copy(output, offset);
  output.writeUInt32LE(dartStringHash(text), offset - 12);
  records.push({ from, to: label, offset, bytes: replacement.length, hashOffset: offset - 12 });
}
await fs.mkdir(path.join(backup, 'Frameworks/App.framework'), { recursive: true });
for (const [source, destination] of [[binaryPath,path.join(backup,'Frameworks/App.framework/App')],[plistPath,path.join(backup,'Info.plist')]]) {
  try { await fs.copyFile(source, destination, fs.constants.COPYFILE_EXCL); } catch (error) { if (error.code !== 'EEXIST') throw error; }
}
const plist = await fs.readFile(plistPath, 'utf8');
if (!/<key>CFBundleDisplayName<\/key>\s*<string>[^<]*<\/string>/.test(plist)) throw new Error('Missing display name');
const demoPlist = plist.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, '$1DEMO - TIỀN GIẢ LẬP$2');
if (output.length !== original.length) throw new Error('Binary length changed');
await fs.writeFile(binaryPath, output);
await fs.writeFile(plistPath, demoPlist);
if (records.length) await fs.writeFile(path.join(root,'DEMO_APP_PATCH.json'), JSON.stringify({ simulation: true, requiresResigning: true, iosRuntimeTested: false, originalSha256: hash(await fs.readFile(path.join(backup,'Frameworks/App.framework/App'))), patchedSha256: hash(output), binaryBytes: output.length, records }, null, 2) + '\n');
console.log(JSON.stringify({ patchedLabels: records.length, binaryBytes: output.length, requiresResigning: true, iosRuntimeTested: false }));
