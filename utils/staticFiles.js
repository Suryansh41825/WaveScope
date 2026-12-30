import { readFile } from 'node:fs/promises';
import path from 'node:path';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// Returns { body, type } for a file inside `root`, or null if there isn't one.
export async function loadStaticFile(root, urlPath) {
  let relative;
  try {
    relative = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  const file = path.join(root, relative === '/' ? 'index.html' : relative);
  const type = CONTENT_TYPES[path.extname(file).toLowerCase()];
  if (!type || !file.startsWith(root + path.sep)) return null;

  try {
    return { body: await readFile(file), type };
  } catch {
    return null;
  }
}
