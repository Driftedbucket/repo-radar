// Render assets/logo.svg to PNG/ICO icons. Preferred: run with Electron
//   npx electron scripts/render-icons.js [projectRoot]
// or with plain Node (uses headless Chrome/Edge): node scripts/render-icons.js [projectRoot]
// Rasterises via <canvas>, so output size and transparency are exact.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('-') && !a.endsWith('.js')) || path.join(__dirname, '..'));
const assets = path.join(root, 'assets');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

// Browser-side code: draws the SVG onto a canvas at each size, resolves to { size: dataURL }.
function pageScript(svg, sizes) {
  const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  return `new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const out = {};
      for (const size of ${JSON.stringify(sizes)}) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, size, size);
        out[size] = c.toDataURL('image/png');
      }
      resolve(out);
    };
    img.onerror = () => reject(new Error('SVG failed to load'));
    img.src = ${JSON.stringify(src)};
  })`;
}

const decode = (urls) => Object.fromEntries(Object.entries(urls).map(([k, v]) => [k, Buffer.from(v.split(',')[1], 'base64')]));

async function renderWithElectron(svg, sizes) {
  const { BrowserWindow } = require('electron');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('about:blank');
  const urls = await win.webContents.executeJavaScript(pageScript(svg, sizes));
  win.destroy();
  return decode(urls);
}

// Fallback for plain Node: headless Chrome/Edge dumps the DOM after the script writes the result.
function renderWithBrowser(svg, sizes) {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  const browser = candidates.find((p) => fs.existsSync(p));
  if (!browser) throw new Error('No Electron and no Chrome/Edge found; set CHROME_PATH');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-radar-icons-'));
  try {
    const html = path.join(tmp, 'render.html');
    fs.writeFileSync(html, '<pre id="out"></pre><script>' + pageScript(svg, sizes) +
      '.then((o) => { document.getElementById("out").textContent = JSON.stringify(o); });</script>');
    const dom = execFileSync(browser, ['--headless', '--disable-gpu', '--user-data-dir=' + path.join(tmp, 'profile'),
      '--virtual-time-budget=5000', '--dump-dom', 'file:///' + html.replace(/\\/g, '/')], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
    const json = dom.match(/<pre id="out">([^<]*)<\/pre>/);
    if (!json || !json[1]) throw new Error('Browser did not render the icons');
    return decode(JSON.parse(json[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ICO container with embedded PNG images (supported since Windows Vista).
function buildIco(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // colour planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((im) => im.png)]);
}

async function main(render) {
  const svg = fs.readFileSync(path.join(assets, 'logo.svg'), 'utf8');
  const out = await render(svg, [...new Set([...ICO_SIZES, 32, 64, 512])]);
  const write = (name, buf) => {
    fs.writeFileSync(path.join(assets, name), buf);
    console.log(`wrote assets/${name} (${buf.length} bytes)`);
  };
  write('icon.png', out[256]);
  write('icon-512.png', out[512]); // macOS and Linux installers
  write('tray.png', out[32]);
  write('tray@2x.png', out[64]);
  write('icon.ico', buildIco(ICO_SIZES.map((size) => ({ size, png: out[size] }))));
}

if (process.versions.electron) {
  const { app } = require('electron');
  app.whenReady()
    .then(() => main(renderWithElectron))
    .then(() => app.quit())
    .catch((err) => {
      console.error(err);
      app.exit(1);
    });
} else {
  main(renderWithBrowser).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
