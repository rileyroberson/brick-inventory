'use strict';

// ──────────────────────────────────────────
//  Brick Inventory — app.js
// ──────────────────────────────────────────

const SYSTEM_PROMPT = `You are an expert at identifying LEGO-compatible construction bricks.
Analyze the image and return ONLY valid JSON — no markdown, no code fences, no explanation.

Return a JSON array. Each element represents one distinct brick type:
{
  "color": "string — common color name, e.g. Red, Yellow, Dark Blue, Light Gray, Orange, White, Black, Tan, Dark Green, Bright Green, Medium Blue, Purple, Reddish Brown",
  "shape": "string — one of: Brick, Plate, Tile, Slope, Inverted Slope, Wedge, Technic Brick, Technic Plate, Arch, Cylinder, Cone, Modified Brick, Other",
  "size": "string — stud dimensions, e.g. 2x4, 1x2, 2x2, 1x1, 2x6, 4x8, 1x4",
  "quantity": integer,
  "notes": "string — special features: transparent, printed, worn, clip, pin hole, etc. Empty string if none."
}

Group identical bricks together (same color + shape + size = one entry).
If you cannot count exactly, give your best conservative estimate.
Return [] if no bricks are visible.`;

// ── Known color → CSS hex mapping ──
const COLOR_MAP = {
  'red':            '#e3000b',
  'bright red':     '#e3000b',
  'yellow':         '#f5cd2f',
  'bright yellow':  '#f5cd2f',
  'blue':           '#006db7',
  'bright blue':    '#006db7',
  'medium blue':    '#5a93c5',
  'dark blue':      '#003a70',
  'green':          '#00a650',
  'bright green':   '#4caf50',
  'dark green':     '#184a1a',
  'orange':         '#f37021',
  'bright orange':  '#f37021',
  'white':          '#ffffff',
  'black':          '#1a1a1a',
  'light gray':     '#c8c8c8',
  'light bluish gray': '#c8c8c8',
  'dark gray':      '#636363',
  'dark bluish gray': '#545955',
  'tan':            '#d9bb7b',
  'brown':          '#6b3f1f',
  'reddish brown':  '#82421a',
  'purple':         '#7b2d8b',
  'dark purple':    '#4b1a5e',
  'pink':           '#f2a0b0',
  'magenta':        '#b3338a',
  'lime':           '#b5d96a',
  'lime green':     '#b5d96a',
  'sand blue':      '#6a8494',
  'sand green':     '#7d9d7e',
  'olive green':    '#7c7b34',
  'dark red':       '#770000',
  'dark orange':    '#a05000',
  'aqua':           '#b3e0d7',
  'medium lavender':'#9478b3',
  'lavender':       '#c9a7df',
  'coral':          '#f08a70',
  'transparent':    '#a8d8f0',
};

function colorHex(colorName) {
  const key = (colorName || '').toLowerCase().trim();
  return COLOR_MAP[key] || '#cccccc';
}

// ── State ──
let imageBase64 = null;
let imageMediaType = 'image/jpeg';
let bricks = [];

// ── DOM refs ──
const apiKeyInput   = document.getElementById('apiKey');
const saveKeyBtn    = document.getElementById('saveKey');
const dropZone      = document.getElementById('dropZone');
const fileInput     = document.getElementById('fileInput');
const preview       = document.getElementById('preview');
const analyzeBtn    = document.getElementById('analyzeBtn');
const clearBtn      = document.getElementById('clearBtn');
const statusEl      = document.getElementById('status');
const statusText    = document.getElementById('statusText');
const errorBanner   = document.getElementById('errorBanner');
const errorText     = document.getElementById('errorText');
const dismissError  = document.getElementById('dismissError');
const resultsSection= document.getElementById('resultsSection');
const inventoryBody = document.getElementById('inventoryBody');
const totalBadge    = document.getElementById('totalBadge');
const addRowBtn     = document.getElementById('addRowBtn');
const pdfBtn        = document.getElementById('pdfBtn');

// ── Init: load saved key ──
const savedKey = sessionStorage.getItem('anthropic_key');
if (savedKey) apiKeyInput.value = savedKey;

saveKeyBtn.addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  if (key) {
    sessionStorage.setItem('anthropic_key', key);
    saveKeyBtn.textContent = '✓ Saved';
    setTimeout(() => { saveKeyBtn.textContent = 'Save'; }, 1500);
  }
});

// ── Drop zone ──
dropZone.addEventListener('click', () => {
  if (!preview.hidden) return; // image already loaded, don't re-trigger
  fileInput.click();
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) loadFile(file);
});

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
});

function loadFile(file) {
  if (!file.type.startsWith('image/')) {
    showError('Please upload an image file (JPEG, PNG, etc.)');
    return;
  }
  imageMediaType = file.type;

  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target.result;
    // If > 5MB, resize via canvas
    const rawBase64Size = dataUrl.length * 0.75;
    if (rawBase64Size > 5 * 1024 * 1024) {
      resizeImage(dataUrl, (resized) => {
        setPreview(resized);
      });
    } else {
      setPreview(dataUrl);
    }
  };
  reader.readAsDataURL(file);
}

function resizeImage(dataUrl, callback) {
  const img = new Image();
  img.onload = () => {
    const MAX = 1600;
    let w = img.width, h = img.height;
    if (w > MAX || h > MAX) {
      if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
      else       { w = Math.round(w * MAX / h); h = MAX; }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    const resized = canvas.toDataURL('image/jpeg', 0.85);
    imageMediaType = 'image/jpeg';
    callback(resized);
  };
  img.src = dataUrl;
}

function setPreview(dataUrl) {
  imageBase64 = dataUrl.split(',')[1];
  preview.src = dataUrl;
  preview.hidden = false;
  dropZone.querySelector('.drop-inner').style.display = 'none';
  analyzeBtn.disabled = false;
  clearBtn.hidden = false;
}

clearBtn.addEventListener('click', () => {
  imageBase64 = null;
  preview.hidden = true;
  preview.src = '';
  dropZone.querySelector('.drop-inner').style.display = '';
  analyzeBtn.disabled = true;
  clearBtn.hidden = true;
  fileInput.value = '';
  resultsSection.hidden = true;
  bricks = [];
  hideError();
});

// ── Analyze ──
analyzeBtn.addEventListener('click', analyze);

async function analyze() {
  const key = apiKeyInput.value.trim() || sessionStorage.getItem('anthropic_key') || '';
  if (!key) {
    showError('Please enter your Anthropic API key.');
    return;
  }
  if (!imageBase64) {
    showError('Please upload a photo first.');
    return;
  }

  sessionStorage.setItem('anthropic_key', key);
  setStatus(true, 'Sending to Claude…');
  hideError();
  analyzeBtn.disabled = true;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-calls': 'true',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 2048,
        system: SYSTEM_PROMPT,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: imageMediaType,
                data: imageBase64,
              },
            },
            {
              type: 'text',
              text: 'Identify all the bricks in this image and return the JSON array as instructed.',
            },
          ],
        }],
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error?.message || `HTTP ${response.status}`);
    }

    setStatus(true, 'Parsing results…');
    const data = await response.json();
    const raw = data.content?.[0]?.text || '';

    let parsed;
    try {
      // Strip any accidental markdown fences
      const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error('Claude returned unexpected output. Try again with a clearer photo.');
    }

    if (!Array.isArray(parsed) || parsed.length === 0) {
      showError('No bricks detected — try a clearer, well-lit photo with bricks spread out.');
      setStatus(false);
      analyzeBtn.disabled = false;
      return;
    }

    bricks = parsed;
    renderTable(bricks);
    setStatus(false);
    analyzeBtn.disabled = false;

  } catch (err) {
    showError(err.message);
    setStatus(false);
    analyzeBtn.disabled = false;
  }
}

// ── Table rendering ──
function renderTable(data) {
  inventoryBody.innerHTML = '';
  data.forEach((brick, i) => appendRow(brick, i));
  updateTotal();
  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function appendRow(brick, index) {
  const tr = document.createElement('tr');
  tr.dataset.index = index;

  const hex = colorHex(brick.color);
  const isDark = isColorDark(hex);

  tr.innerHTML = `
    <td>
      <div class="color-cell">
        <span class="color-dot" style="background:${hex};${hex === '#ffffff' ? 'border-color:#aaa;' : ''}"></span>
        <span contenteditable="true" class="editable-color" data-field="color">${esc(brick.color)}</span>
      </div>
    </td>
    <td contenteditable="true" data-field="shape">${esc(brick.shape)}</td>
    <td contenteditable="true" data-field="size">${esc(brick.size)}</td>
    <td contenteditable="true" class="qty-cell" data-field="quantity">${brick.quantity || 1}</td>
    <td contenteditable="true" data-field="notes">${esc(brick.notes || '')}</td>
    <td><button class="btn-danger" title="Remove row">✕</button></td>
  `;

  // Sync edits back to bricks array
  tr.querySelectorAll('[contenteditable]').forEach(cell => {
    cell.addEventListener('input', () => syncRow(tr));
  });

  // Update color dot when color name changes
  const colorSpan = tr.querySelector('.editable-color');
  colorSpan.addEventListener('input', () => {
    const dot = tr.querySelector('.color-dot');
    const newHex = colorHex(colorSpan.textContent.trim());
    dot.style.background = newHex;
  });

  // Delete row
  tr.querySelector('.btn-danger').addEventListener('click', () => {
    tr.remove();
    updateTotal();
  });

  inventoryBody.appendChild(tr);
}

function syncRow(tr) {
  const i = parseInt(tr.dataset.index, 10);
  if (!bricks[i]) bricks[i] = {};
  tr.querySelectorAll('[contenteditable]').forEach(cell => {
    const field = cell.dataset.field;
    if (field) {
      const val = cell.textContent.trim();
      bricks[i][field] = field === 'quantity' ? (parseInt(val, 10) || 0) : val;
    }
  });
  updateTotal();
}

function updateTotal() {
  const rows = inventoryBody.querySelectorAll('tr');
  let total = 0;
  rows.forEach(tr => {
    const qtyCell = tr.querySelector('.qty-cell');
    if (qtyCell) total += parseInt(qtyCell.textContent, 10) || 0;
  });
  totalBadge.textContent = `${total} bricks`;
}

addRowBtn.addEventListener('click', () => {
  const newBrick = { color: 'White', shape: 'Brick', size: '2x4', quantity: 1, notes: '' };
  bricks.push(newBrick);
  appendRow(newBrick, bricks.length - 1);
  updateTotal();
});

// ── Helpers ──
function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function isColorDark(hex) {
  const r = parseInt(hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7),16);
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function setStatus(visible, msg = '') {
  statusEl.hidden = !visible;
  if (msg) statusText.textContent = msg;
}

function showError(msg) {
  errorText.textContent = msg;
  errorBanner.hidden = false;
}

function hideError() {
  errorBanner.hidden = true;
}

dismissError.addEventListener('click', hideError);

// ── PDF Generation ──
pdfBtn.addEventListener('click', generatePDF);

function currentBricksFromTable() {
  const rows = inventoryBody.querySelectorAll('tr');
  const result = [];
  rows.forEach(tr => {
    const cells = tr.querySelectorAll('[contenteditable]');
    if (cells.length < 4) return;
    const color    = cells[0].textContent.trim();
    const shape    = cells[1].textContent.trim();
    const size     = cells[2].textContent.trim();
    const quantity = parseInt(cells[3].textContent.trim(), 10) || 0;
    const notes    = cells[4] ? cells[4].textContent.trim() : '';
    result.push({ color, shape, size, quantity, notes });
  });
  return result;
}

function generatePDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });

  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 36;
  const CONTENT_W = PAGE_W - MARGIN * 2;

  const data = currentBricksFromTable();
  if (!data.length) { showError('No bricks to export.'); return; }

  // ── Group by color ──
  const groups = {};
  data.forEach(b => {
    const key = b.color || 'Unknown';
    if (!groups[key]) groups[key] = [];
    groups[key].push(b);
  });
  const sortedColors = Object.keys(groups).sort();

  // ── Header ──
  drawPageHeader(doc, MARGIN, PAGE_W, CONTENT_W, data);

  let y = MARGIN + 70;

  // ── Grid constants ──
  const COLS = 4;
  const CARD_W = (CONTENT_W - (COLS - 1) * 8) / COLS;
  const CARD_H = 90;
  const BRICK_AREA_H = 44;

  sortedColors.forEach(colorName => {
    const items = groups[colorName];
    const hex = colorHex(colorName);

    // Check if color section header fits
    if (y + 24 > PAGE_H - MARGIN) {
      doc.addPage();
      drawPageHeader(doc, MARGIN, PAGE_W, CONTENT_W, data);
      y = MARGIN + 70;
    }

    // Color section header bar
    drawColorHeader(doc, MARGIN, y, CONTENT_W, colorName, hex);
    y += 28;

    // Cards in a grid
    let col = 0;
    items.forEach(brick => {
      if (y + CARD_H > PAGE_H - MARGIN) {
        doc.addPage();
        drawPageHeader(doc, MARGIN, PAGE_W, CONTENT_W, data);
        y = MARGIN + 70;
        col = 0;
      }

      const x = MARGIN + col * (CARD_W + 8);
      drawBrickCard(doc, x, y, CARD_W, CARD_H, BRICK_AREA_H, brick, hex);

      col++;
      if (col >= COLS) { col = 0; y += CARD_H + 8; }
    });

    if (col > 0) y += CARD_H + 8;
    y += 8; // gap between color groups
  });

  // ── Footer on every page ──
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    drawPageFooter(doc, MARGIN, PAGE_W, PAGE_H, CONTENT_W, i, pageCount);
  }

  const dateStr = new Date().toISOString().slice(0,10);
  doc.save(`brick-inventory-${dateStr}.pdf`);
}

// ── PDF Drawing helpers ──

function drawPageHeader(doc, margin, pageW, contentW, data) {
  // Black header bar
  doc.setFillColor(26, 26, 26);
  doc.rect(0, 0, pageW, 54, 'F');

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(245, 205, 47); // yellow
  doc.text('BRICK INVENTORY', margin, 34);

  // Date + total
  const totalQty = data.reduce((s, b) => s + (b.quantity || 0), 0);
  const dateStr = new Date().toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  doc.setFontSize(9);
  doc.setTextColor(200, 200, 200);
  doc.text(`${dateStr}  •  ${totalQty} total bricks  •  ${data.length} types`, pageW - margin, 34, { align: 'right' });

  // Stud decoration row
  const studColors = ['#e3000b','#f5cd2f','#006db7','#00a650'];
  const studD = 10;
  const studY = 49;
  let sx = margin;
  let ci = 0;
  while (sx + studD < pageW - margin) {
    const [r,g,b] = hexToRgb(studColors[ci % studColors.length]);
    doc.setFillColor(r, g, b);
    doc.circle(sx + studD/2, studY, studD/2, 'F');
    sx += studD + 2;
    ci++;
  }
}

function drawColorHeader(doc, x, y, w, colorName, hex) {
  const [r,g,b] = hexToRgb(hex);
  doc.setFillColor(r, g, b);
  doc.roundedRect(x, y, w, 20, 4, 4, 'F');

  // Overlay for readability
  const dark = isColorDarkRgb(r, g, b);
  doc.setTextColor(dark ? 255 : 26, dark ? 255 : 26, dark ? 255 : 26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(colorName.toUpperCase(), x + 10, y + 13.5);
}

function drawBrickCard(doc, x, y, w, h, brickAreaH, brick, hex) {
  // Card background
  doc.setFillColor(250, 250, 250);
  doc.setDrawColor(210, 210, 210);
  doc.roundedRect(x, y, w, h, 4, 4, 'FD');

  // Draw the brick illustration
  drawBrickIllustration(doc, x + 8, y + 6, w - 16, brickAreaH, brick, hex);

  // Text below illustration
  const textY = y + brickAreaH + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(26, 26, 26);

  const label = `${brick.shape} ${brick.size}`;
  doc.text(label, x + w/2, textY, { align: 'center', maxWidth: w - 8 });

  if (brick.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(120, 120, 120);
    doc.text(brick.notes, x + w/2, textY + 10, { align: 'center', maxWidth: w - 8 });
  }

  // Qty badge
  const badgeW = 32, badgeH = 14;
  const badgeX = x + w - badgeW - 4;
  const badgeY = y + h - badgeH - 4;
  doc.setFillColor(245, 205, 47);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(26, 26, 26);
  doc.text(`×${brick.quantity}`, badgeX + badgeW/2, badgeY + 9.5, { align: 'center' });
}

function drawBrickIllustration(doc, x, y, w, h, brick, hex) {
  const [r,g,b] = hexToRgb(hex);
  const shape = (brick.shape || '').toLowerCase();
  const size  = parseBrickSize(brick.size);

  // Center the brick drawing in the area
  const bW = Math.min(w - 8, 50 + size.cols * 6);
  const bH = shape.includes('plate') || shape.includes('tile') ? 14 :
             shape.includes('slope') ? 22 : 20;
  const bX = x + (w - bW) / 2;
  const bY = y + (h - bH) / 2;

  if (shape.includes('slope') || shape.includes('wedge')) {
    drawSlope(doc, bX, bY, bW, bH, r, g, b);
  } else if (shape.includes('cylinder') || shape.includes('cone')) {
    drawCylinder(doc, bX, bY, bW, bH, r, g, b);
  } else {
    // Standard brick body
    doc.setFillColor(r, g, b);
    doc.setDrawColor(darken(r), darken(g), darken(b));
    doc.roundedRect(bX, bY, bW, bH, 2, 2, 'FD');

    // Studs on top (skip for tiles)
    if (!shape.includes('tile')) {
      const studCount = Math.min(size.cols, Math.floor(bW / 9));
      const studR = 3.5;
      const studSpacing = bW / (studCount + 1);
      for (let i = 0; i < studCount; i++) {
        const sx = bX + studSpacing * (i + 1);
        const sy = bY - studR * 0.8;
        doc.setFillColor(lighten(r), lighten(g), lighten(b));
        doc.circle(sx, sy, studR, 'F');
        doc.setDrawColor(darken(r), darken(g), darken(b));
        doc.circle(sx, sy, studR, 'S');
      }
    }
  }
}

function drawSlope(doc, x, y, w, h, r, g, b) {
  doc.setFillColor(r, g, b);
  doc.setDrawColor(darken(r), darken(g), darken(b));
  // Triangle pointing right
  doc.lines([[w, h], [-w, 0], [0, -h]], x, y + h, [1, 1], 'FD', true);
}

function drawCylinder(doc, x, y, w, h, r, g, b) {
  doc.setFillColor(r, g, b);
  doc.setDrawColor(darken(r), darken(g), darken(b));
  doc.circle(x + w/2, y + h/2, Math.min(w, h)/2, 'FD');
  // Inner circle (stud)
  doc.setFillColor(lighten(r), lighten(g), lighten(b));
  doc.circle(x + w/2, y + h/2, Math.min(w, h)/4, 'F');
}

function parseBrickSize(sizeStr) {
  const m = String(sizeStr || '2x4').match(/(\d+)\s*[x×]\s*(\d+)/i);
  return m ? { rows: parseInt(m[1]), cols: parseInt(m[2]) } : { rows: 2, cols: 4 };
}

function darken(c) { return Math.max(0, c - 50); }
function lighten(c) { return Math.min(255, c + 60); }

function drawPageFooter(doc, margin, pageW, pageH, contentW, pageNum, total) {
  doc.setDrawColor(200, 200, 200);
  doc.line(margin, pageH - 24, pageW - margin, pageH - 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(150, 150, 150);
  doc.text('Generated with Brick Inventory App', margin, pageH - 12);
  doc.text(`Page ${pageNum} of ${total}`, pageW - margin, pageH - 12, { align: 'right' });
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0,2), 16),
    parseInt(h.slice(2,4), 16),
    parseInt(h.slice(4,6), 16),
  ];
}

function isColorDarkRgb(r, g, b) {
  return (r * 299 + g * 587 + b * 114) / 1000 < 160;
}
