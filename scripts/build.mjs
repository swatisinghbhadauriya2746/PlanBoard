import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const frontendDir = path.join(rootDir, 'frontend');
const distDir = path.join(rootDir, 'dist');

if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}

if (fs.existsSync(frontendDir)) {
  fs.cpSync(frontendDir, distDir, { recursive: true, force: true });
  console.log('Copied frontend assets to dist/');
} else {
  console.error('Missing frontend directory');
  process.exit(1);
}
