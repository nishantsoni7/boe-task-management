# 2026-12-15 — Fabric Library: AI names each shade's colour

Owner: "the person will upload the fabric image with code and Catalog name but the colors are not mentioned so that AI should self identify and mention it."

No database change.

- Add shades: photos with no colour (not typed, not in the file name) are sent as small thumbnails to the new route `POST /api/inventory/fabrics/colours`, 20 at a time. The names fill the Colour boxes, which the person can change before Add. A colour already there is never replaced. "Name colours with AI" tries again.
- The route: fabric managers only (`fabric_can_manage`), JPEG thumbnails only, `claude-opus-5-5` at low effort with structured output and the server-side refusal fallback; writes nothing. Cost about $0.18 per 300 photos from the ANTHROPIC_API_KEY credit.
- Code: `src/lib/inventory/fabricColours.ts` (+ test), `fabricColoursApi.ts`, `src/app/api/inventory/fabrics/colours/route.ts`, `FabricSheets.tsx`. Dossier 17 §14.
