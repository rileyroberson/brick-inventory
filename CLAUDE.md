# Brick Inventory App

A static web app (GitHub Pages compatible) that lets you photograph a pile of LEGO-compatible bricks and generates a printable PDF inventory sheet. Uses Claude's vision API called directly from the browser.

## Project Overview

You buy random bulk bricks from a local store and need to catalog what you got. Upload a photo → Claude identifies the bricks → download a styled PDF inventory sheet.

## Architecture

**Fully static — no server, no build step.** Everything runs in the browser.

- `index.html` — single-page app, all JS inline or in a `<script src>` sibling file
- `app.js` — main application logic
- `style.css` — styling

Deploy by pushing to the `gh-pages` branch (or `main` with Pages configured to root).

## Tech Stack (all via CDN, no npm)

- **Claude API** (`claude-haiku-4-5`) — vision analysis, called directly from browser (~$0.002/photo)
- **jsPDF** — PDF generation (`https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js`)
- **jsPDF-AutoTable** — table layout in PDF (`https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js`)
- Vanilla JS, no frameworks

## Features

### Core Flow
1. User enters their Anthropic API key (stored in `sessionStorage`, never persisted to disk or sent anywhere but Anthropic)
2. User uploads a photo of their bricks (drag-and-drop or file picker)
3. App sends image to Claude with a vision prompt
4. Claude returns structured JSON: array of `{ color, shape, size, quantity, notes }`
5. App displays a live preview table
6. User can edit quantities/notes inline before generating PDF
7. "Generate PDF" button creates and downloads the inventory sheet

### PDF Design
Reference image: `EXAMPLE.png` — an official LEGO parts catalog spread showing a dense grid of brick thumbnails, each with a small colored illustration and label. Replicate this style.

Design should evoke LEGO without infringing — use:
- Bold, rounded sans-serif fonts (embed via jsPDF or use built-in Helvetica-Bold)
- A color palette of primary colors (red, yellow, blue, green, black, white) for accents
- Header: "Brick Inventory" with date and total count
- Footer: small "Generated with Brick Inventory App"
- Page size: Letter (8.5x11)

**PDF Layout — Grid of Brick Cards (NOT a plain table):**

Each brick type gets a small "card" in a grid layout (4–5 columns across):
- Draw a schematic brick using jsPDF primitives:
  - Plate (thin): short filled rectangle in the brick's color, 2–3 small filled circles on top (studs)
  - Brick (standard): taller filled rectangle in the brick's color, circles on top
  - Slope: filled triangle/polygon in the brick's color
  - Tile: flat rectangle, no studs
  - For unknown shapes: generic rectangle with studs
- Below the drawing: bold color name, shape, size (e.g. "2x4")
- Bottom of card: "Qty: 8" in a small badge
- Cards are organized into color-grouped sections with a colored section header bar
- Stud-dot decorative border row at the top of each page (row of circles using doc.circle())

### Claude Vision Prompt
Use this system prompt when calling the API:

```
You are an expert at identifying LEGO-compatible construction bricks.
Analyze the image and return ONLY valid JSON — no markdown, no explanation.

Return an array of objects. Each object represents a distinct brick type found:
{
  "color": "string (e.g. Red, Yellow, Dark Blue, Light Gray)",
  "shape": "string (e.g. Plate, Brick, Slope, Tile, Technic Beam, Modified Brick)",
  "size": "string (e.g. 2x4, 1x2, 2x2, 1x1, 2x6)",
  "quantity": number,
  "notes": "string (any special features: transparent, printed, worn, etc. Empty string if none.)"
}

If you cannot identify specific quantities, estimate conservatively.
Group identical bricks together.
Return [] if no bricks are visible.
```

## API Call Pattern

Call Claude directly from the browser using `fetch`:

```javascript
const response = await fetch('https://api.anthropic.com/v1/messages', {
  method: 'POST',
  headers: {
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-calls': 'true'
  },
  body: JSON.stringify({
    model: 'claude-haiku-4-5',
    max_tokens: 2048,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: imageMediaType,  // 'image/jpeg', 'image/png', etc.
            data: base64ImageData
          }
        },
        {
          type: 'text',
          text: 'Identify all the bricks in this image and return JSON as instructed.'
        }
      ]
    }],
    system: SYSTEM_PROMPT
  })
});
```

Note: The `anthropic-dangerous-direct-browser-calls: true` header is required for browser-side API calls.

## UI Layout

```
┌─────────────────────────────────────────────┐
│  🧱 Brick Inventory              [API Key 🔑] │
├─────────────────────────────────────────────┤
│                                             │
│   [ Drop image here or click to upload ]    │
│                                             │
├─────────────────────────────────────────────┤
│  [Analyze Bricks]  (disabled until image)   │
├─────────────────────────────────────────────┤
│  Results:                                   │
│  ┌────────┬────────┬──────┬─────┬────────┐  │
│  │ Color  │ Shape  │ Size │ Qty │ Notes  │  │
│  ├────────┼────────┼──────┼─────┼────────┤  │
│  │  Red   │ Brick  │ 2x4  │  8  │        │  │
│  │ Yellow │ Plate  │ 1x2  │ 12  │        │  │
│  └────────┴────────┴──────┴─────┴────────┘  │
│                          [Download PDF]     │
└─────────────────────────────────────────────┘
```

- Qty and Notes cells should be editable (`contenteditable` or `<input>`)
- Show a spinner/loading state while Claude processes
- Show error messages inline (invalid API key, no bricks found, etc.)

## Error Handling

- Invalid API key → show friendly message with link to console.anthropic.com
- No bricks detected → show "No bricks found — try a clearer photo"
- JSON parse error from Claude → fall back to showing raw text, don't crash
- File too large → warn user before sending (resize images > 5MB client-side using Canvas API before encoding to base64)

## Image Preprocessing

Before sending to Claude, if image is > 5MB:
- Draw to a canvas at reduced scale
- Re-export as JPEG at 0.85 quality
- This stays entirely client-side

## PDF Generation Notes

Use jsPDF with autoTable:
- Add a decorative "stud" pattern row of colored circles at the top using `doc.circle()`
- Use `autoTable` for the brick data table with alternating row colors
- Color-code the "Color" column text to match the brick color where possible
- Include the image thumbnail in the PDF (top-right corner, small)
- Session metadata: date generated, total brick count

## Security Notes

- API key is stored in `sessionStorage` only (cleared when tab closes)
- Never log the API key to console
- No analytics, no external requests except to api.anthropic.com
- Add a clear disclaimer in the UI: "Your API key is sent directly to Anthropic and is not stored by this app."

## File Structure

```
/
├── index.html
├── app.js
├── style.css
└── CLAUDE.md
```

Keep it simple — resist the urge to add a bundler or framework. This should be deployable by dragging files into a GitHub repo.

## GitHub Pages Setup Note

In the README or index.html comments, document:
1. Fork the repo
2. Go to Settings → Pages → Source: main branch, root folder
3. Visit the generated URL
4. Enter your API key and start inventorying
