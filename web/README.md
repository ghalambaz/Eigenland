# Grund

A responsive React + TypeScript + Tailwind UI prototype for two families planning a shared land purchase and two homes around Hamburg.

## Run locally

```bash
npm install
npm run dev
```

Build static assets:

```bash
npm run build
```

Output is written to `dist/` and can be hosted on any static web host.

## Architecture

- `src/api/`: mock data and asynchronous mock functions. Replace this folder with REST-backed functions later.
- `src/lib/calc.ts`: pure finance calculation and weight normalization.
- `src/copy.ts`: shared interface copy.
- `src/components/`: reusable map and term-note components.
- `src/App.tsx`: page composition and local demo state.

No database, Supabase, real authentication, or AI integration is included. Login is a local demo selector and accepts any password. All map data is illustrative; the map uses OpenFreeMap's Positron style via MapLibre GL.

## Important demo assumptions

- District polygons are approximate rectangles centered on the supplied coordinates, not official administrative boundaries.
- Scores other than official land values are invented sample data.
- The calculation implements the formula in the brief, including state fee rates and editable sample option costs.
- The financing result is an estimate, not a bank offer or construction quote.
