import { artDirection, photoFor, foreground } from "./art.ts";
import { bookingAction, dateAction } from "./schedule.ts";
import { productArt } from "./illustrations.ts";
import { sitePhotoPath } from "./sitePhotos.ts";
import type { DesignSpec, ArtDirection, LayoutArchetype } from "./types.ts";

const esc = (text:string) => text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");

const layouts: Record<LayoutArchetype,string> = {
  swiss: `
    header{border-bottom:3px solid}.intro{align-self:start}h1{font-weight:800}
    .art{background:var(--wash);border-radius:0}article{border-top:3px solid}`,
  keynote: `
    main{display:flex;flex-direction:column;gap:38px;text-align:center;padding-bottom:0}
    .intro{max-width:940px}.summary{margin-inline:auto}.actions{justify-content:center}
    .art{width:min(96%,880px);min-height:330px;aspect-ratio:2.6;border-radius:24px 24px 0 0;
    box-shadow:0 -20px 140px color-mix(in srgb,var(--a) 26%,transparent)}`,
  luxury: `
    @media(min-width:761px){header{width:50%;position:absolute}.menu{display:none}
    main{padding:0;gap:0}.intro{padding:132px 4.4vw 80px}.art{height:100%;aspect-ratio:auto;min-height:max(720px,96svh)}}
    .art{border-radius:0}.brand{font:32px Georgia,serif;letter-spacing:-.06em}
    .primary{background:var(--ink);color:var(--paper)}.kicker{display:none}`,
  bento: `
    main{gap:14px;align-items:stretch;padding-block:12px}
    .intro,article{border-radius:24px;background:var(--wash);padding:3vw}
    .intro{display:flex;flex-direction:column;justify-content:center}
    .art{border-radius:24px}#details{border:0;padding-top:0;gap:14px}
    article:first-child{background:var(--a);color:var(--ai)}`,
  brutalist: `
    .brand,h1,.primary{text-transform:uppercase;font-weight:900}
    .primary,.art{border:3px solid var(--ink);border-radius:0;box-shadow:6px 6px var(--ink)}
    h1{line-height:.92}.art{background:var(--a);rotate:3deg}
    header,#details{border-width:3px}`,
  fintech: `
    .art{background:linear-gradient(135deg,var(--a),color-mix(in srgb,var(--a) 20%,var(--ink)));border-radius:10px}
    main{grid-template-columns:1.14fr 1fr}.primary{border-radius:6px}
    article{padding-left:18px;border-left:2px solid var(--a)}`,
  minimal: `
    main{grid-template-columns:1.25fr .75fr;gap:7vw}.kicker,.mark{display:none}
    .brand{font-weight:500}.art{border-radius:0;aspect-ratio:3/4}
    .primary{background:none;color:inherit;border-radius:0;border-bottom:1px solid;padding:0 0 5px}
    article .serial{display:none}`,
  magazine: `
    header{border-bottom:6px double}.brand{font:italic bold 33px Georgia,serif}
    main{align-items:end;grid-template-columns:1.1fr 1fr}.art{order:-1;aspect-ratio:1;border-radius:0}
    h1{font-family:Georgia,serif;font-weight:400}h2{font-family:Georgia,serif}
    .kicker{display:inline-block;border-block:1px solid;padding:7px 0}`,
  glass: `
    body{background:radial-gradient(ellipse at 78% 28%,color-mix(in srgb,var(--a) 30%,var(--paper)),transparent 55%),var(--paper)}
    .art{border:10px solid color-mix(in srgb,var(--ink) 9%,transparent);border-radius:44px;box-shadow:0 28px 70px #0002}`,
  organic: `
    .art{aspect-ratio:.98;border-radius:52% 52% 18px 18px;background-color:var(--wash)}
    h1{font-style:italic;font-family:Georgia,serif;font-weight:400}
    .brand{font:28px Georgia,serif}#details{background:var(--wash);border:none}`,
  industrial: `
    main{grid-template-columns:1fr 1fr;gap:0;border:1px solid var(--line);padding:0;margin:2vw 4vw}
    .intro{padding:4vw}.art{order:-1;border-radius:0;background-color:var(--wash);height:100%}
    .primary{border-radius:0}.menu,.kicker,.brand{font-family:monospace;text-transform:uppercase}`,
  monochrome: `
    .kicker{display:none}.art{filter:grayscale(1);border-radius:50%;aspect-ratio:1}
    .primary{background:var(--ink);color:var(--paper)}h1{font-weight:400;letter-spacing:-.08em}`,
  gradient: `
    body{background:radial-gradient(circle at 79% 32%,color-mix(in srgb,var(--a) 35%,transparent),transparent 40%),var(--paper)}
    .art{order:-1;rotate:-5deg}.kicker{font-family:inherit;text-transform:none;font-size:18px;letter-spacing:0}
    .primary{box-shadow:0 8px 30px color-mix(in srgb,var(--a) 20%,transparent)}`,
  trust: `
    main{grid-template-columns:1fr 1.12fr}.art{border-radius:50% 8px 8px / 50% 8px 8px}
    .primary{border-radius:6px}#details{background:var(--ink);color:var(--paper)}`,
  newspaper: `
    header{border-block:4px double;margin-top:16px}.brand{font:bold 38px Georgia,serif}
    main{grid-template-columns:1fr 1fr;align-items:start}.intro{display:contents}
    h1{grid-column:1/-1;max-width:unset;font-family:Georgia,serif;letter-spacing:-.065em}
    .art{grid-row:2/5;order:-1;aspect-ratio:1.9;border-radius:0;filter:grayscale(1)}
    .kicker{display:none}.summary{margin:0}.primary{border-radius:0}`,
  split: `
    main{padding:0;gap:0;align-items:stretch;background:var(--wash)}
    .intro{padding:6vw 4vw;align-self:center}.art{min-height:550px;aspect-ratio:auto;background-color:var(--wash);border-radius:0}
    .primary{border-radius:0}.secondary{border-color:currentColor}`,
  poster: `
    main{background:var(--wash)}h1{font-weight:900;text-transform:uppercase}
    .primary{background:var(--a);color:var(--ai);border-radius:0}
    .art{background:var(--paper);border-radius:50%;aspect-ratio:1}`,
  cockpit: `
    .art{order:-1}.intro,.art,article{padding:3vw;background:var(--wash);border-radius:12px;border:1px solid var(--line)}
    main,#details{gap:1vw}.primary{border-radius:4px}`,
  terminal: `
    h1{font-family:monospace;font-size:clamp(38px,4.8vw,76px)}
    .primary{border-radius:2px}.art{background-color:var(--wash);border-radius:2px;border:1px solid var(--line)}
    .kicker:before{content:"$ "}.menu{font-family:monospace}`,
  memo: `
    main{grid-template-columns:1.3fr .7fr}.art{aspect-ratio:3/4;border-radius:0}
    #details{display:block}article{display:grid;grid-template-columns:auto 1fr 2fr;gap:25px;border-top:1px solid var(--line);padding-block:24px}`,
};

// Graphic directions are deliberate alternatives to photography. Draw a unique
// print from the brand and direction, without implying data or customer claims.
function print(s:DesignSpec,d:ArtDirection) {
  const seed = [...s.brand_name].reduce((n,ch)=>n+ch.charCodeAt(0),d.index*23);
  const strokes = Array.from({length:18},(_,i)=>{
    const a = (seed%90)+i*(7+seed%5), size = 155-i*6;
    switch (d.index%4) {
      case 0: return `<ellipse rx="${size}" ry="54" transform="rotate(${a})"/>`;
      case 1: return `<rect x="-${size}" y="-${size}" width="${2*size}" height="${2*size}" rx="${12+i}" transform="rotate(${a})"/>`;
      case 2: return `<circle cx="${i*6-54}" cy="${Math.round(54*Math.cos(a*.045))}" r="${size*.7}"/>`;
      default: return `<path transform="translate(0 ${i*12-105})" d="M-180 0 Q-120 ${-40-i*6} 0 0 T180 0"/>`;
    }
  }).join("");
  return `<svg viewBox="0 0 420 360" aria-hidden="true"><g transform="translate(210 180)" stroke="currentColor" stroke-width="3.5" fill="none">${strokes}</g></svg>`;
}

export function renderLayout(s:DesignSpec,dir:ArtDirection) {
  const d = artDirection(s,dir), t=d.theme, art=s.art??{};
  const site = s.site_photo && sitePhotoPath(s.site_photo.file) && art.image !== "none" && art.image !== "graphic" ? s.site_photo : undefined;
  const photo = site || photoFor(s.image_topic || s.tagline,d,art);
  const credit = photo && "credit" in photo ? photo.credit : undefined;
  const asset=photo ? `background-image:url(/photos/${photo.file});background-size:cover;background-position:center;` : "";
  const cover = photo && !art.placement && !art.bg && ["keynote","glass"].includes(d.layout);
  const graphic = photo ? "" : productArt(s,d) || print(s,d);
  const ink = t.ink, accent = t.accent;
  const display = t.serif ? "Georgia,serif" : t.mono ? "monospace" : "Arial,sans-serif";
  const logo = ["M2 27 14 3l12 24H2ZM9 18h10","M14 0v28M0 14h28M4 4l20 20M4 24 24 4","M1 24 12 3M9 24 20 3M17 24l10-19","M2 14 14 2l12 12-12 12ZM2 14h24"][d.index%4];
  const pieces = s.feature_cards.map((item,i)=>`<article id="part-${i}"><span class="serial">0${i+1}</span><h2>${esc(item.title)}</h2><p>${esc(item.body)}</p></article>`).join("");
  const schedule = s.schedule;
  const target = (label:string, fallback:string) =>
    schedule && (dateAction.test(label) || bookingAction.test(label)) ? "schedule" : fallback;
  const nav = s.feature_cards.map((item,i)=>`<a href="#${target(item.title,"part-"+i)}">${esc(item.title)}</a>`).join("");
  const calendar = schedule ? `<section id="schedule" aria-labelledby="schedule-title" tabindex="-1">
<div><h2 id="schedule-title">${esc(schedule.title)}</h2>
<p>${schedule.sample ? "<strong>Sample schedule</strong> · " : ""}Booking is not connected.</p></div>
<ul>${schedule.dates.map(date=>`<li>${esc(date)}</li>`).join("")}</ul></section>` : "";
  const size = s.headline.length>44?5.1:s.headline.length>32?5.8:6.6;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.brand_name)} — ${esc(s.headline)}</title>
${credit ? `<meta name="author" content="Photography by ${esc(credit)}">` : ""}
<style>
*{box-sizing:border-box;margin:0;min-width:0}html{scroll-padding:20px}
body{--paper:${t.bg};--ink:${ink};--a:${accent};--ai:${foreground(accent)};--line:color-mix(in srgb,var(--ink) 22%,transparent);--wash:color-mix(in srgb,var(--ink) 6%,var(--paper));
background:var(--paper);color:var(--ink);font:16px/1.54 Arial,sans-serif;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:4px}
header,footer,.brand,.menu,.actions,.primary{display:flex;align-items:center;gap:20px}
header,footer{justify-content:space-between;padding:24px 4.5vw}
header{border-bottom:1px solid var(--line)}
.brand{font:700 26px/1.05 ${display};letter-spacing:-.045em;gap:10px}
.mark{flex:none}.menu{flex-wrap:wrap;justify-content:end;font-size:14px}
main{padding:clamp(38px,5.5vw,100px) 4.5vw;display:grid;grid-template-columns:1fr 1fr;gap:4vw;align-items:center;min-height:clamp(520px,48vw,830px)}
.kicker,.serial{font:600 12px/1.35 monospace;letter-spacing:.12em;text-transform:uppercase}
.kicker{margin-bottom:24px}
h1{font:${t.serif?400:600} clamp(39px,${size}vw,118px)/1.00 ${display};letter-spacing:-.051em;text-wrap:balance}
.summary{font-size:clamp(17px,1.55vw,24px);line-height:1.45;max-width:47ch;margin:23px 0 30px;opacity:.84;text-wrap:pretty}
.primary{display:inline-flex;max-width:100%;font-size:15px;line-height:1.3;gap:24px;padding:15px 21px;border-radius:40px;color:var(--ai);background:var(--a);font-weight:600}
.primary:hover{text-decoration:none;filter:brightness(1.1);transform:translateY(-1px)}
.actions{flex-wrap:wrap;row-gap:12px}.secondary{font-size:15px;border-bottom:1px solid}
.art{display:grid;place-items:center;aspect-ratio:1.23;overflow:hidden;border-radius:16px;width:100%}
.art svg{display:block;width:96%;max-height:100%}
#details{display:grid;grid-template-columns:repeat(3,1fr);gap:5vw;border-top:1px solid var(--line);padding:3.4vw 4.5vw 5vw}
h2{font:500 clamp(22px,2.2vw,42px)/1.05 ${display};letter-spacing:-.04em;margin:18px 0 10px}
article p{opacity:.83;max-width:44ch}article:target{outline:2px solid currentColor;outline-offset:5px}
footer{border-top:1px solid var(--line);font-size:14px;flex-wrap:wrap}
${layouts[d.layout]}
${schedule ? `#schedule{display:flex;align-items:center;flex-wrap:wrap;gap:24px;justify-content:space-between;padding:32px 4.5vw;background:var(--wash);border-top:1px solid var(--line)}
#schedule h2{margin:0 0 8px}#schedule p{font-size:14px}#schedule ul{list-style:none;display:flex;gap:8px;flex-wrap:wrap}
#schedule li{padding:10px 14px;border:1px solid var(--line);border-radius:8px;background:var(--paper);font-weight:600;font-variant-numeric:tabular-nums}
#schedule:target{box-shadow:inset 4px 0 var(--a)}
@media(max-width:760px){#schedule{padding:24px 5vw;gap:16px}#schedule li{font-size:15px;padding:8px 10px}}` : ""}
.art{${asset}}
${cover ? `main{display:grid;grid-template-columns:1fr;position:relative;min-height:clamp(500px,53vw,920px);padding:6vw 5vw;isolation:isolate}
.intro{position:relative;margin:auto;color:white;z-index:1;text-align:center;max-width:900px}
.summary{margin-inline:auto}.actions{justify-content:center}
main .art{position:absolute;inset:0;min-height:0;aspect-ratio:auto;height:100%;width:100%;max-width:none;border:0;box-shadow:none;border-radius:0}
main .art:after{content:"";position:absolute;inset:0;background:linear-gradient(#09070578,#060503ac)}
@media(max-width:760px){main{justify-content:center}main .intro{margin:auto}}
` : ""}

${art.accent ? ".primary{background:var(--a);color:var(--ai);border:1px solid var(--line)}" : ""}
${art.placement==="center"||art.image==="none" ? "main{display:flex;flex-direction:column;text-align:center;justify-content:center}.intro{display:block;align-self:center;max-width:950px}.summary{margin:24px auto}.actions{justify-content:center}.art{order:1;max-width:800px}" : ""}
${art.placement && art.placement!=="center" && art.image!=="none" ? `main{display:grid;grid-template-columns:1fr 1fr;text-align:left}.intro{display:block}.art{grid-row:auto;order:${art.placement==="left"?-1:1};align-self:center}` : ""}
${art.font ? `h1,h2,.brand{font-family:${display};font-style:normal}` : ""}
${art.monochrome?"body{filter:grayscale(1)}":""}
${art.quiet?".kicker,.serial,.secondary{display:none}h1{font-weight:400;text-transform:none}.art{rotate:0deg;box-shadow:none}":""}
@media(max-width:900px){.menu{display:none}header{padding:20px 4vw}.brand{font-size:24px}}
@media(max-width:760px){main{display:flex;flex-direction:column;align-items:stretch;gap:28px;padding:36px 5vw;min-height:0}.intro{display:block;width:100%}.art{order:2;height:auto;min-height:0;aspect-ratio:1.22;margin:auto;rotate:0deg}h1{font-size:clamp(39px,8.5vw,60px)}.summary{margin:18px auto 24px}.intro,.art,article{padding:0}#details{grid-template-columns:1fr;gap:24px;padding:30px 5vw}#details article{display:block;padding:16px}article p{max-width:none}.kicker{margin-bottom:16px}}
@media(max-width:640px){.brand{font-size:23px}.intro{background:none;border:0}.actions{gap:14px}.primary{min-height:44px;padding:12px 16px}.secondary{display:inline-block;padding:8px 0}h1{font-size:clamp(34px,${size*1.85}vw,55px)}body{font-size:16px}}
</style></head><body data-layout="${d.layout}">
<header id="top"><a class="brand" href="#top"><svg class="mark" width="29" height="29" viewBox="0 0 28 28" aria-hidden="true"><path d="${logo}" stroke="currentColor" stroke-width="3.4" fill="none"/></svg>${esc(s.brand_name)}</a><nav class="menu">${nav}</nav></header>
<main><div class="intro"><div class="kicker">${esc(s.eyebrow)}</div><h1>${esc(s.headline)}</h1><p class="summary">${esc(s.subheadline)}</p>
<div class="actions"><a class="primary" href="#${target(s.cta_primary,"details")}">${esc(s.cta_primary)} <span aria-hidden="true">↗</span></a>${art.singleAction ? "" : `<a class="secondary" href="#${target(s.cta_secondary,schedule?"details":"part-1")}">${esc(s.cta_secondary)}</a>`}</div></div>
${art.image==="none"?"":`<div class="art"${photo?` role="img" aria-label="${esc(photo.alt)}"`:""}>${graphic}</div>`}</main>
${calendar}<section id="details">${pieces}</section><footer><strong>${esc(s.brand_name)}</strong>${site ? `<span>Image from ${esc(site.source)}</span>` : credit ? `<span>Photo · ${esc(credit)}</span>` : ""}<a href="#top">Back to top ↑</a></footer>
</body></html>`;
}
