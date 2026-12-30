import type { NextConfig } from "next";
import { imageRemotePatterns, PREVIEW_QUALITY, THUMB_QUALITY } from "./src/lib/imageHosts";
import { LEGACY_TAB_REDIRECTS, MAIN_PATH } from "./src/lib/controlCenter/navModel";
import { PHONE_REDIRECTS } from "./src/lib/phone/fullVersion";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // On Vercel only, `next build` skips its type check: it was 108 s of a 165 s
  // build, billed by the CPU minute, and it repeats `npx tsc --noEmit` in the
  // required CI job `verify` (.github/workflows/ci.yml). If that CI step ever
  // goes, this line must go with it. A local `next build` still checks types.
  typescript: {
    ignoreBuildErrors: Boolean(process.env.VERCEL),
  },
  // PDFKit loads font/AFM files via fs.readFileSync relative to its own module
  // directory. Bundling it breaks those paths. Mark it external so Next.js
  // leaves it as a node_modules require at runtime.
  serverExternalPackages: ['pdfkit'],

  // The Image Editor's approved studio reference is read from disk at request
  // time and sent to Bria as `ref_image_url`. It is deliberately NOT in
  // `public/` — nothing in a browser needs it — so Next has no way to know the
  // server depends on it, and without this line it is left out of a deployment
  // whose build tree contains it.
  //
  // This is NOT sufficient on its own: the reference is gitignored, so a build
  // from a git clone has nothing for this to trace. Production is served by the
  // private Supabase Storage bucket instead — see studioReference.ts.
  //
  // SHARP'S NATIVE LIBRARY, WHICH THE TRACER CANNOT SEE
  // ---------------------------------------------------
  // `sharp` is on Next's default externals list, so it is required from
  // node_modules at runtime rather than bundled, and file tracing decides what
  // ships. Tracing follows `require`/`import` — and the binding
  // `@img/sharp-linux-x64/lib/sharp-linux-x64-0.35.2.node` does NOT require its
  // library. It declares `NEEDED: libvips-cpp.so.8.18.3` in its ELF header and
  // finds it through an RPATH of `$ORIGIN/../../sharp-libvips-linux-x64/lib`.
  // That is the dynamic linker's business, invisible to a JavaScript tracer.
  //
  // So the trace shipped the binding, the libvips package.json, its index.js
  // and its stub.node — and left the 18 MB .so behind. Production loaded the
  // binding, dlopen failed, and the function died before any handler ran:
  //
  //     Could not load sharp using linux-x64
  //     ERR_DLOPEN_FAILED: libvips-cpp.so.8.18.3: cannot open shared object file
  //
  // Naming the directory here is what puts it in the bundle. Every route that
  // reaches sharp needs it, not just the Image Editor: the two document routes
  // below carry the same defect and would fail the same way.
  //
  // glibc only. Vercel's Node runtime is Amazon Linux; if it ever moves to
  // musl, add `sharp-libvips-linuxmusl-x64` alongside.
  outputFileTracingIncludes: {
    // Finish pictures are shrunk, watermarked and painted onto the chair with sharp; the chair photos are read from disk.
    '/api/finishes/standard/\\[id\\]': ['./node_modules/@img/sharp-libvips-linux-x64/**/*', './assets/finishes/**', './assets/hotel-catalogue/OpenSans-Semibold.ttf'],
    '/api/finishes/\\[token\\]/chair': ['./node_modules/@img/sharp-libvips-linux-x64/**/*', './assets/finishes/**', './assets/hotel-catalogue/OpenSans-Semibold.ttf'],
    '/api/image-editor/studio': [
      './assets/image-editor/**',
      './node_modules/@img/sharp-libvips-linux-x64/**/*',
    ],
    // Product pictures shrunk for the packing list PDF.
    '/api/orders/packaging/\\[submissionId\\]/pdf': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/image-editor/convert': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/orders/\\[id\\]/documents': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/showroom/quotation/\\[id\\]': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Custom review proofs are re-encoded and hashed (duplicate detection) with sharp.
    '/api/customer-reviews/custom-submissions': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Edit PI Customize image shrinks the product picture with sharp before sending it.
    '/api/orders/pi-edits/regenerate-image': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/orders/pi-edits/interpret-customization': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // A phone photograph of a dispatch paper is shrunk with sharp before it is read.
    '/api/orders/\\[id\\]/dispatch/read-paper': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Quotation Clean up draws its camera guide (an SVG) into a PNG with sharp (6 Dec 2026).
    '/api/quotations/picture': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Make PI draft on the server shrinks a quotation's extra pictures with sharp (9 Dec 2026).
    '/api/quotations/make-pi': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Draft Orders (ClickUp): the pictures of an order's Excel are shrunk with sharp when its products are saved.
    '/api/orders/clickup-drafts/convert': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/orders/clickup-drafts/\\[id\\]/pi-sheet': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Hotel Catalog draws the bed's size guide (an SVG) into a PNG with sharp.
    '/api/image-editor/catalog/collections/\\[id\\]/generate': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // Locking a catalog picture makes its 4K picture with sharp; the catalog PDF shrinks pictures and draws the logo.
    '/api/image-editor/catalog/collections/\\[id\\]': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    // The client's catalogue shrinks pictures with sharp and reads its own fonts and logo from disk.
    '/api/image-editor/catalog/master/pdf': [
      './node_modules/@img/sharp-libvips-linux-x64/**/*',
      './assets/hotel-catalogue/**',
    ],
    // master/ reads the list only, but its code path imports sharp too.
    '/api/image-editor/catalog/master': ['./node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/image-editor/catalog/collections/\\[id\\]/pdf': [
      './node_modules/@img/sharp-libvips-linux-x64/**/*',
      './public/branding/boe-one-logo-horizontal.png',
    ],
  },

  images: {
    // Showroom product images are pasted URLs rather than uploads, so the hosts
    // the optimizer may fetch from are an explicit allowlist — see
    // src/lib/imageHosts.ts, which also decides, on the client, whether a given
    // URL may be sent to the optimizer. Both halves read the same values, so
    // they cannot disagree and produce a 400.
    //
    // In practice that list is BOE's own site, where every stored product image
    // lives; NEXT_PUBLIC_SHOWROOM_IMAGE_HOSTS extends it. A host that is not on
    // it is not broken — the thumbnail simply loads the original, as before.
    remotePatterns: imageRemotePatterns(),

    // Required from Next 16: a quality not on this list is refused with a 400.
    // 35 is what list thumbnails ask for, 55 the edit-page preview; 75 is Next's
    // default, kept so an ordinary <Image> elsewhere still works.
    qualities: [THUMB_QUALITY, PREVIEW_QUALITY, 75],

    // A resized thumbnail is derived from an immutable original, so re-deriving
    // it hourly buys nothing. 31 days keeps repeat visits and page-to-page
    // returns on cache instead of re-downloading and re-encoding.
    minimumCacheTTL: 2678400,
  },

  // The phone-alerts service worker must always be fetched fresh, or a fixed
  // worker would not reach phones for up to a day. It caches nothing itself.
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
      // THE BRAND FILES AND THE WEB MANIFEST ARE KEPT FOR A DAY (2026-11-14).
      //
      // Files in public/ are sent with `max-age=0, must-revalidate`, so the browser asked the server
      // whether each one had changed on EVERY page load (the manifest again on every move between
      // pages), a round trip apiece before it could use a file that has not changed in weeks. They
      // change rarely and are named in code, so a day is plenty; `stale-while-revalidate` lets the
      // browser use the old copy at once for up to a week while it fetches a new one, so a replaced
      // logo still arrives, one visit late at most. The hashed files under /_next/static are already
      // `immutable` and are not touched.
      {
        source: '/brand/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
      {
        source: '/manifest.json',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
    ]
  },

  // Old addresses that must keep working after a page moved.
  //
  // Attendance Requests used to hold a second tab, "Payroll review", at
  // /attendance/requests?tab=review. Those month-by-month salary decisions now
  // live with the month's attendance summary, at Monthly Review → Salary
  // decisions. Temporary (307) on purpose: this is a courtesy for old links, not
  // a statement browsers should cache forever. The destination is still behind
  // AttendanceGuard and its APIs still check the caller, so a redirect grants
  // nothing.
  async redirects() {
    return [
      // A phone opens the phone version (owner, 2026-12-30). A computer, a tablet, and a phone that chose the full
      // version are not touched.
      ...PHONE_REDIRECTS,
      // PERFORMANCE IS RETIRED (owner, 2026-11-13): the BOE Scoreboard replaced it. Old links and bookmarks land
      // where the same information now lives: a person's own score on Modules, the team's day on Team Today.
      // Temporary on purpose, like the rule below; the destinations check access themselves.
      { source: '/performance/team', destination: '/tasks/team-today', permanent: false },
      { source: '/performance', destination: '/modules', permanent: false },
      { source: '/performance/:rest*', destination: '/modules', permanent: false },
      // The Hotel Catalog moved into the Catalog Manager (owner, 30 Dec 2026). Old links and bookmarks still arrive;
      // the destination checks access itself.
      { source: '/image-editor/catalog/:path*', destination: '/catalog-manager/hotel/:path*', permanent: false },
      {
        source: '/attendance/requests',
        has: [{ type: 'query', key: 'tab', value: 'review' }],
        destination: '/attendance/monthly-review?view=decisions',
        permanent: false,
      },
      // The Control Center opens on Access (owner, 24 Dec 2026). ?tab=modules and ?tab=people still reach the page.
      { source: MAIN_PATH, missing: [{ type: 'query' as const, key: 'tab' }], destination: `${MAIN_PATH}/permissions/modules`, permanent: false },
      { source: `${MAIN_PATH}/permissions/authorities`, destination: `${MAIN_PATH}/permissions/modules`, permanent: false },
      // CONTROL CENTER SCREENS THAT WERE ?tab= VIEWS OF ONE PAGE (2026-11-15): each has its own route now.
      // The old address keeps working for bookmarks and old links, from the one list navModel.ts holds.
      ...LEGACY_TAB_REDIRECTS.map(({ tab, href }) => ({
        source: MAIN_PATH,
        has: [{ type: 'query' as const, key: 'tab', value: tab }],
        destination: href,
        permanent: false,
      })),
    ]
  },
};

export default nextConfig;