import type { SitePhoto } from "./types.ts";

// The expression is constant. It reads images Vision's page already loaded.
// It cannot fetch extra assets, navigate, submit a form or bypass canvas CORS.
export const capturePictures = String.raw`(() => {
  const candidates = [], seen = new Set();
  for (let i = 0; i < Math.min(300, document.images.length); i++) {
    const image = document.images[i], w = image.naturalWidth, h = image.naturalHeight;
    const url = image.currentSrc || image.src;
    if (!image.complete || w < 220 || h < 180 || w/h < .5 || w/h > 2.15 ||
        !/^https?:\/\//.test(url) || url.length > 2048 ||
        image.closest('nav, header, footer, [role="dialog"]')) continue;
    const path = url.split('?')[0], alt = image.alt.slice(0,100);
    const key = path.replace(/[-_](?:mobile|desktop)[-_]\d+x\d+(?=[-_.])/gi,'');
    if (seen.has(key) || /logo|sprite|badge|\.(?:svg|gif)\b|placeholder|favicon|banner|promo|avatar|trustpilot|gift.card|coupon|payment.method/i.test(path+' '+alt)) continue;
    seen.add(key);
    const link = image.closest('a')?.pathname?.slice(0,512) || '';
    const category = link.match(/\/(?:collections?|category|products?)\/([a-z0-9_-]+)/i)?.[1];
    const score = Number(!!category)*4 + Number(!!image.closest('main, article'))*2 +
      Number(!!alt) + Number(Math.min(w,h) >= 450) + Number(image.width >= 210);
    candidates.push({image, score, caption: alt || category?.replace(/[-_]+/g,' ') || ''});
  }
  const shots = [], prints = [];
  let budget = 256*1024;
  for (const {image,caption} of candidates.sort((a,b)=>b.score-a.score).slice(0,14)) {
    if (shots.length >= 6 || budget < 2048) break;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      const ctx = canvas.getContext('2d', {alpha:false});
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,8,8);
      ctx.drawImage(image,0,0,8,8);
      const pixels = ctx.getImageData(0,0,8,8).data;
      // Skip blank placeholders and resized versions of the same picture.
      const luma = Array.from({length:64},(_,i)=>pixels[i*4]+pixels[i*4+1]+pixels[i*4+2]);
      if (Math.max(...luma) - Math.min(...luma) < 60 ||
          prints.some(p=>p.reduce((n,x,i)=>n+Math.abs(x-pixels[i]),0)<2000)) continue;
      for (const edge of [840,520]) {
        const scale = Math.min(1, edge / Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width = Math.round(image.naturalWidth*scale);
        canvas.height = Math.round(image.naturalHeight*scale);
        ctx.fillStyle = '#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const webp = canvas.toDataURL('image/webp', .81).split(',')[1];
        if (webp.length <= Math.min(budget,65536)) {
          shots.push({caption,webp});
          prints.push(pixels);
          budget -= webp.length;
          break;
        }
      }
    } catch { /* A cross-origin or unavailable picture is optional. */ }
  }
  return shots;
})()`;

export type Capture = { photo: SitePhoto; bytes: Buffer };

// Page JavaScript can alter evaluate results. Accept just one bounded, lossy
// WebP frame, without metadata, animation, a supplied filename or a live URL.
function webpFrame(base64: unknown) {
  if (typeof base64 !== "string" || base64.length > 65536 || base64.length < 256 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return;
  let b = Buffer.from(base64, "base64");
  if (b.toString("base64") !== base64 || b.toString("latin1",0,4) !== "RIFF" ||
      b.readUInt32LE(4)+8 !== b.length || b.toString("latin1",8,12) !== "WEBP") return;
  // Some Chrome builds attach the canvas ICC profile. Remove it and the
  // extended header so only the actual pixel chunk ever leaves the studio.
  if (b.toString("latin1",12,16) === "VP8X" && b.readUInt32LE(16) === 10 &&
      b[20] === 32 && b.toString("latin1",30,34) === "ICCP") {
    const size = b.readUInt32LE(34), offset = 38 + size + size%2;
    if (offset + 18 >= b.length) return;
    b = Buffer.concat([b.subarray(0,12),b.subarray(offset)]);
    b.writeUInt32LE(b.length-8,4);
  }
  if (b.toString("latin1",12,16) !== "VP8 " ||
      b.readUInt32LE(16)+(b.readUInt32LE(16)%2)+20 !== b.length ||
      (b[20]&1) !== 0 || b.readUIntBE(23,3) !== 0x9d012a) return;
  const width = b.readUInt16LE(26), height = b.readUInt16LE(28);
  if (width < 220 || height < 180 || width > 840 || height > 840 || width/height < .5 || width/height > 2.15) return;
  return {bytes:b, width, height};
}

export function readPictures(value: unknown, page: string): Capture[] {
  const origin = URL.parse(page);
  if (!origin || !/^https?:$/.test(origin.protocol) || !Array.isArray(value)) return [];
  const photos: Capture[] = [], source = origin.hostname.slice(0,255);
  let remaining = 192*1024;
  for (const item of value.slice(0,6)) {
    const frame = webpFrame(item?.webp);
    if (!frame || frame.bytes.length > remaining || photos.some(p=>p.bytes.equals(frame.bytes))) continue;
    const alt = typeof item.caption === "string" ?
      item.caption.slice(0,96).replace(/[<>\p{C}]/gu," ").replace(/\s+/g," ").trim() : "";
    const {width,height,bytes} = frame;
    photos.push({photo:{width,height,source,alt:alt || "Image from "+source},bytes});
    remaining -= bytes.length;
  }
  // The opening row uses a split, a wide cover, and a tall crop, in order.
  // Keep this order in the scrape so the copy and artwork agree on slots.
  if (photos.length >= 3) {
    const ratio = (p: Capture) => p.photo.width/p.photo.height;
    const take = (fit: number) => {
      const match = photos.reduce((a,b)=> Math.abs(ratio(a)-fit) <= Math.abs(ratio(b)-fit) ? a : b);
      return photos.splice(photos.indexOf(match),1)[0];
    };
    const cover = take(1.8), tall = take(.72);
    photos.splice(1,0,cover,tall);
  }
  return photos;
}

export function sitePhotoPath(file: string) {
  return /^site-((?:des|frk)_[a-f0-9]{12})-([0-5])\.webp$/.exec(file);
}

// Interleave graphics for small catalogs unless photography was requested.
export function choosePhoto(photos: SitePhoto[], runId: string, index: number, force = false, keep?: number) {
  if (!photos.length) return;
  if (!force && keep === undefined && index >= photos.length && index%8 >= Math.min(photos.length,4)) return;
  const slot = keep !== undefined && photos[keep] ? keep : index%photos.length;
  return {...photos[slot],slot,file:`site-${runId}-${slot}.webp`};
}
