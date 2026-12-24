# Beamlore website

One page, built with [Astro](https://astro.build) and [three.js](https://threejs.org). Scrolling drives the car, crashes it and rewinds.

```sh
pnpm install
pnpm dev       # http://localhost:4321
pnpm build     # static files in dist/
```

It runs on MangoPanel at <https://beamlore.mangoapi.dev>, built from the `Dockerfile`. For another address set `SITE`, so the preview picture gets a full link.

| Where | What |
| --- | --- |
| `src/pages/index.astro` | All texts and the download link |
| `src/scene/drive.ts` | Camera, scroll and the timing of the crash |
| `src/scene/crash.ts` | The crash itself, worked out once on load |
| `src/scene/car.ts` | The car and what each profile does to it |
| `src/scene/world.ts` | Road, lights, block and sparks |

`src/scene/shape.ts`, the logo, the font and the colours come from the desktop app.
`public/car.jpg` shows when 3D does not work, `public/preview.jpg` when the link is shared.
