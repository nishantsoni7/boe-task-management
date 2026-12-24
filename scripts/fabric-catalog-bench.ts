// Runs the Fabric Catalog Images engine on photos from a folder and writes the pictures beside them.
//   npx tsx scripts/fabric-catalog-bench.ts <jobs.json> [name]
// jobs.json: [{ "name", "file", "quad": [[x,y] x4], "spots": [[x,y,r]], "width", "height", "folded"? }]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { type Quad, fromBytes, makeCatalogImage } from '../src/lib/fabricCatalog/engine'

type Job = { name: string; file: string; quad: [number, number][]; spots?: [number, number, number][]; folded?: { square: boolean }; width: number; height: number }

async function main() {
  const dir = path.dirname(path.resolve(process.argv[2])), only = process.argv[3]
  for (const job of (JSON.parse(readFileSync(process.argv[2], 'utf8')) as Job[]).filter(j => !only || j.name === only)) {
    // sharp turns an iPhone's Display P3 into sRGB here, as the browser's canvas will.
    const { data, info } = await sharp(path.join(dir, job.file)).rotate().toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const start = Date.now()
    const { image, report } = makeCatalogImage({
      photo: fromBytes(data, info.width, info.height, 3), quad: job.quad.map(([x, y]) => ({ x, y })) as Quad,
      spots: job.spots?.map(([x, y, r]) => ({ x, y, r })), width: job.width, height: job.height, folded: job.folded,
      onProgress: s => console.error(`${job.name} ${((Date.now() - start) / 1000).toFixed(1)}s ${s}`),
    })
    await sharp(Buffer.from(Uint8ClampedArray.from(image.d)), { raw: { width: image.w, height: image.h, channels: 3 } }).withIccProfile('srgb').jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(path.join(dir, `${job.name}.out.jpg`))
    console.log(job.name, 'cpu ' + (process.cpuUsage().user / 1e6).toFixed(1) + 's', `${((Date.now() - start) / 1000).toFixed(1)}s`, JSON.stringify(report, (_, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)))
  }
}
void main()
