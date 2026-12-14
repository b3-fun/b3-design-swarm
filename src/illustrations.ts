import type { ArtDirection, DesignSpec } from "./types.ts";

// The brief may not be repeated in the generated headline. Match the subject
// against the original offer so copy changes don't silently swap the artwork.
const ceramics = /\b(?:pottery|ceramics?|stoneware|porcelain|clay (?:class|workshop|studio)|kilns?)\b/i;
export function ceramicIllustration(topic: string, layout: ArtDirection["layout"]) {
  return ceramics.test(topic) && ["swiss", "bento", "brutalist", "fintech", "organic"].includes(layout);
}

function ceramicArt(dir: ArtDirection) {
  const {ink, accent, bg} = dir.theme;
  const stamp = (x:number,y:number,r:number,color:string) =>
    `<g transform="translate(${x} ${y})" fill="${color}">${Array.from({length:8},(_,i)=>
      `<ellipse rx="${r*.28}" ry="${r*.58}" cy="-${r*.48}" transform="rotate(${i*45})"/>`).join("")}</g>`;
  switch (dir.layout) {
    case "brutalist":
      return `<g transform="rotate(-10 200 142)" stroke="#241910" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
        <path d="M291 88C409 49 379 211 278 196L270 163C333 168 351 101 285 121Z" fill="#fff2d2"/>
        <path d="M96 63Q83 230 170 232L229 231Q306 220 301 63Z" fill="#fff2d2"/>
        <ellipse cx="198" cy="63" rx="102" ry="24" fill="#dd693e"/>
        <path d="M158 159q28 42 69 4M170 126v9m47-10v9M55 90 23 80m45-15L52 42m15 142-29 11m276-145 21-23" />
        </g>${stamp(333,221,22,"#241910")}${stamp(80,232,13,"#241910")}`;
    case "bento":
      return `<rect width="420" height="268" fill="#e7b233"/>
        <path fill="#aa3e20" d="M0 131 212 118l-17 150H0Z"/><path fill="#614c82" d="M208 0H420V268H195Z"/>
        <g transform="rotate(-7 229 117)"><path fill="#f9dfcf" d="M127 15H282L245 60Q398 158 275 250H144Q41 176 170 60Z"/>
        <path d="M253 51Q395 41 329 141L310 121Q357 73 266 78Z" fill="#f9dfcf"/>
        ${stamp(202,150,61,"#b13517")}<circle cx="202" cy="150" r="15" fill="#f7cc3b"/></g>
        ${stamp(48,53,37,"#fff3d9")}${stamp(368,210,24,"#e7b233")}`;
    case "fintech":
      return `<rect width="420" height="268" fill="${bg}"/>
        <g stroke="${ink}" fill="none" stroke-width="1.6">${Array.from({length:26},(_,i)=>{
          const radius = 60 + 64*Math.sin(Math.PI*i/25)**2 - 23*Math.sin(Math.PI*i/13);
          return `<ellipse cx="210" cy="${34+i*8}" rx="${radius.toFixed(2)}" ry="${12+i*.24}"/>`;
        }).join("")}</g>`;
    case "organic":
      return `<rect width="420" height="268" fill="#e4dac4"/><circle cx="288" cy="84" r="65" fill="#bb502b"/>
        <path fill="#794c34" d="M0 210Q227 205 420 176V268H0Z"/>
        <path fill="#1e4237" d="M102 226Q49 132 124 92V30H177V92Q245 138 195 226Z"/>
        <path fill="#fbf2db" d="M170 145Q247 122 366 145Q354 219 308 236H221Q187 213 170 145Z"/>
        <ellipse cx="268" cy="145" rx="98" ry="13" fill="#c7ad80"/>
        <path stroke="#794c34" stroke-width="4" d="M183 173Q266 196 358 171M188 187Q273 210 351 185"/>`;
    default:
      return `<rect width="420" height="268" fill="${accent}"/>
        <path d="M64 51H356Q344 143 248 153H172Q76 143 64 51ZM78 162H342Q307 235 210 235T78 162Z" fill="${ink}"/>
        <ellipse cx="210" cy="51" rx="146" ry="26" fill="${bg}"/>
        <ellipse cx="210" cy="51" rx="110" ry="14" fill="${ink}"/>`;
  }
}

// Illustrate the shop itself when no reusable product shot was available.
// Do not manufacture products, ratings or prices to fill a catalog.
function shopArt(s:DesignSpec, d:ArtDirection) {
  const {ink,accent,accentInk,bg} = d.theme;
  const brand = s.brand_name.toUpperCase().replace(/[^A-Z0-9 ]/g,"").slice(0,16).trim() || "SHOP";
  const mark = brand[0];
  const bag = (x:number,y:number,angle:number,paper:string,print:string) => `
    <g transform="translate(${x} ${y}) rotate(${angle} 68 94)">
      <path d="M32 78V42C32-3 103-3 103 42V80" stroke="${ink}" stroke-width="7"/>
      <path d="M10 52H127L141 194H-4Z" fill="${paper}" stroke="${ink}" stroke-width="3"/>
      <path d="M103 78V52M32 52V78" stroke="${print}" stroke-width="5"/>
      <text x="68" y="162" text-anchor="middle" fill="${print}" font-size="87" font-weight="900">${mark}</text>
    </g>`;
  const shadow = `<ellipse cx="210" cy="244" rx="162" ry="12" fill="${ink}" opacity=".15"/>`;
  const stripes = Array.from({length:23},(_,i)=>`<rect x="${i*4}" width="${i%3===1?3:1.5}" height="28"/>`).join("");
  switch (d.index % 5) {
    case 0:
      return `${shadow}<g transform="translate(211 134)">
        <path fill="${accent}" d="M-161-50 0-112 161-50 0 15Z"/>
        <path fill="${ink}" d="M-161-50 0 15V116L-161 51Z"/>
        <path fill="${accent}" d="M161-50 0 15V116L161 51Z"/>
        <path fill="#000" opacity=".2" d="M161-50 0 15V116L161 51Z"/>
        <path fill="${bg}" opacity=".88" d="M-97-75 -64-88 97-24V19L65 32V-11Z"/>
        <text transform="translate(-81 58) skewY(22)" font-weight="900" font-size="${Math.min(27,195/brand.length)}" fill="${bg}" text-anchor="middle">${brand}</text>
        <g transform="translate(43 52) skewY(-22)" fill="${accentInk}">${stripes}</g></g>`;
    case 1:
      return `${shadow}<g transform="rotate(-9 210 125)">
        <rect x="42" y="23" width="336" height="198" rx="12" fill="${accent}"/>
        <path d="M289 23V221" stroke="${accentInk}" stroke-width="2" stroke-dasharray="6 5"/>
        <g transform="translate(345 77) rotate(90)" fill="${accentInk}">${stripes}</g>
        <text x="163" y="147" fill="${accentInk}" font-size="${Math.min(56,330/brand.length)}" text-anchor="middle" font-weight="800">${brand}</text>
        <path d="M66 49h196M66 195h196" stroke="${accentInk}" stroke-width="2"/>
      </g>`;
    case 2:
      return `<rect x="47" width="326" height="268" rx="3" fill="${ink}"/>
        <g stroke="${bg}" opacity=".5"><circle cx="210" cy="134" r="112"/><circle cx="210" cy="134" r="97"/></g>
        <text x="210" y="188" text-anchor="middle" font-family="Georgia,serif" font-size="164" fill="${bg}">${mark}</text>`;
    case 3:
      return `<rect width="420" height="268" rx="18" fill="${accent}"/>
        <path d="M0 104 139 223 241 106 420 194V268H0Z" fill="${ink}" opacity=".35"/>
        ${bag(72,10,-9,bg,ink)}${bag(204,47,8,ink,bg)}`;
    default:
      return `${shadow}<g transform="translate(36 -10) scale(1.12)">${bag(80,12,-8,bg,ink)}</g>
        <g transform="translate(304 93) rotate(14)">
          <path d="${Array.from({length:32},(_,i)=>{
            const r = i%2?55:70; return (i?"L":"M")+r*Math.cos(Math.PI*i/16)+" "+r*Math.sin(Math.PI*i/16)
          }).join("")}Z" stroke="${ink}" stroke-width="3" fill="${accent}"/>
          <path d="M-18 18 18-18M-16-18H18V16" stroke="${accentInk}" stroke-width="8"/>
        </g>`;
  }
}

// Original inline art stays in the downloaded HTML. No remote images or script.
export function productArt(s: DesignSpec, dir: ArtDirection): string | null {
  const t = dir.theme;
  const ink = t.ink, surface = t.bg, accent = t.accent;
  const topic = [s.brand_name, s.tagline, s.headline, s.subheadline].join(" ");
  if (ceramicIllustration(s.image_topic || topic, dir.layout)) {
    return `<svg viewBox="0 0 420 268" role="img" aria-label="Studio ceramics" fill="none" xmlns="http://www.w3.org/2000/svg">${ceramicArt(dir)}</svg>`;
  }
  if (s.feature_cards.some(card=>card.tag === "Catalog") || /\b(?:online shop|storefront|smoke shop|head shop|online store|free shipping|shop by category)\b/i.test(s.image_topic || topic)) {
    return `<svg viewBox="0 0 420 268" role="img" aria-label="Store branding study" fill="none" xmlns="http://www.w3.org/2000/svg" font-family="Arial,sans-serif">${shopArt(s,dir)}</svg>`;
  }
  // Leave some directions typographic or abstract, especially the poster styles.
  if (!["swiss","bento","split","trust","glass","luxury","organic","magazine","memo","keynote","brutalist","industrial"].includes(dir.layout)) return null;
  const wrap = (label: string, art: string) =>
    `<svg viewBox="0 0 420 268" role="img" aria-label="${label}" fill="none" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif">${art}</svg>`;
  const panel = `<rect x="8" y="8" width="404" height="252" rx="18" fill="${surface}" stroke="${ink}" stroke-opacity=".22"/>`;

  if (/stripe|payment|billing|checkout/i.test(topic)) {
    if (dir.index % 2) return wrap("A checkout with card and wallet options", panel + `
      <g fill="${ink}"><text x="38" y="43" font-size="13">Order summary</text><text x="38" y="80" font-size="28" font-weight="700">$84.00</text></g>
      <rect x="38" y="102" width="344" height="40" rx="9" fill="${ink}"/><text x="210" y="127" text-anchor="middle" font-weight="600" font-size="14" fill="${surface}">Pay with wallet</text>
      <rect x="38" y="154" width="344" height="38" rx="9" stroke="${ink}" stroke-opacity=".35"/>
      <path d="M54 166h22v14H54zm0 4h22" stroke="${ink}" stroke-width="1.6"/>
      <text x="95" y="178" font-size="14" fill="${ink}">••••  ••••  ••••  0428</text>
      <rect x="38" y="203" width="344" height="38" rx="9" fill="${accent}" fill-opacity=".16"/>
      <text x="210" y="228" text-anchor="middle" font-size="14" font-weight="600" fill="${ink}">Pay $84.00</text>`);
    return wrap("Two overlapping payment cards", `
      <g transform="rotate(10 232 140)"><rect x="102" y="54" width="282" height="172" rx="16" fill="${accent}"/>
      <path d="M102 97H384" stroke="${ink}" stroke-width="27"/><path d="M302 192h60" stroke="${surface}" stroke-width="10"/></g>
      <g transform="rotate(-9 176 140)"><rect x="32" y="45" width="282" height="172" rx="16" fill="${ink}"/>
      <g stroke="${surface}" stroke-opacity=".22">${Array.from({length:16},(_,i)=>`<path d="M${150+i*9} 45q-8 60-105 ${i*4+68}"/>`).join("")}</g>
      <rect x="56" y="97" width="38" height="28" rx="5" fill="${surface}"/><path d="M56 111h38M70 97v28m10-28v28" stroke="${ink}"/>
      <text x="57" y="182" letter-spacing="2" fill="${surface}" font-size="16">••••  0428</text>
      <circle cx="258" cy="177" r="16" fill="${accent}"/><circle cx="277" cy="177" r="16" fill="${surface}" opacity=".8"/></g>`);
  }
  if (/airbnb|lodging|cabin rentals?|vacation|hotel/i.test(topic)) {
    return wrap("A lakeside cabin and its reflection", `
      <rect width="420" height="268" rx="14" fill="${t.bg2}"/><circle cx="305" cy="78" r="48" fill="${accent}"/>
      <path d="M0 145 98 45l47 43 31-19 92 77 88-33 64 33v50H0Z" fill="${ink}" opacity=".16"/>
      <path d="M0 175 80 121l67 42 98-49 66 51 109-39v78H0Z" fill="${ink}" opacity=".35"/>
      <path d="M0 210q139-60 420-25v24H0Z" fill="${ink}"/>
      ${[42,80,97,118,303,330,361,375,398].map((x,i)=>`<path transform="translate(${x} 191)scale(${.6+(i*17%11)/14})" d="M0-90l-16 44h6l-15 27h8L-27 0h54L16-19h8L9-46h6Z" fill="${ink}"/>`).join("")}
      <path d="M123 184 181 85h70l55 99Z" fill="${ink}"/><path d="M133 180 181 96l48 84Z" fill="${accent}"/>
      <path d="M180 100v83m-32-33h66m-60-9v41m53-41v41" stroke="${ink}" stroke-width="4"/>
      <g stroke="${ink}" stroke-width="2" opacity=".45"><path d="M71 221h306m-292 8h72m44 0h82m-185 8h201m-174 8h45m8 0h38"/></g>`);
  }
  if (/manhattan|jfk|aerohop|air taxi|evtol/i.test(topic)) {
    return wrap("Electric flight over the city", `
      <circle cx="277" cy="118" r="94" fill="${accent}" opacity=".16"/>
      <g fill="${ink}" opacity=".33">${Array.from({length:21},(_,i)=>`<path d="M${i*20} 241v-${24+(i*29)%60}h16V241Z"/>`).join("")}</g>
      <path d="M24 212Q242 31 390 181" stroke="${accent}" stroke-width="2" stroke-dasharray="5 5"/>
      <g transform="translate(208 90) rotate(12)" fill="${ink}">
        <path d="M-63 0h90q22 0 48 19-20 13-76 11L-41 9h-22zM-45 6l-25-22h13l32 21zM-6 6l-32-37h16L19 3z"/>
        <path d="M22 5q22 0 37 12H35Z" fill="${surface}"/><path d="M-56-6v-7m97 18v-17" stroke="${ink}" stroke-width="4"/>
        <path d="M-88-13h63m36 0h60" stroke="${ink}" stroke-width="3"/>
        <path d="M-8 11h22" stroke="${accent}" stroke-width="6"/></g>
      <circle cx="24" cy="212" r="6" fill="${accent}"/><circle cx="390" cy="181" r="6" fill="${accent}"/>`);
  }
  if (/linear|issue tracking|sprint planning|roadmap/i.test(topic)) {
    const issues = ["Review mobile navigation", "Test the signup flow", "Publish release notes"];
    return wrap("Issue list with cycle progress", panel+`<text x="34" y="52" font-size="21" font-weight="600" fill="${ink}">Cycle 24</text>
      <path d="M34 75h350" stroke="${ink}" opacity=".1" stroke-width="6"/><path d="M34 75h210" stroke="${accent}" stroke-width="6"/>
      ${issues.map((title,i)=>`<g transform="translate(36 ${117+i*52})" fill="${ink}"><circle r="7" cx="6" cy="-4" fill="${i===0?accent:"none"}" stroke="${i===0?accent:ink}"/><text x="28" font-size="14">${title}</text><text x="305" font-size="12" opacity=".7">${["Done","Review","Open"][i]}</text><path d="M0 20h350" stroke="${ink}" opacity=".1"/></g>`).join("")}`);
  }
  if (/coffee|espresso|roast(?:er|ery)|café/i.test(topic)) {
    if (dir.layout === "magazine") {
      const leaf = (x: number, y: number, angle: number, scale: number) =>
        `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">
        <path d="M0 0Q50-74 144-3Q86 59 0 0" fill="#39785f"/>
        <path d="M0 0 144-3M23 0l24-21M41 0l32-23M59 0l31-18M76 0l32-12M25 0l23 16M43 0l29 18M62 0l32 14M83 0l25 10" stroke="#b3c792" stroke-width="1.4"/></g>`;
      return wrap("Coffee cherries and leaves", `
        <rect width="420" height="268" fill="#f2d6bd"/><circle cx="210" cy="134" r="111" fill="#fcecd7"/>
        <path d="M17 268Q170 160 341 31" stroke="#543f27" stroke-width="6"/>
        ${leaf(110,200,247,1.25)}${leaf(145,174,23,1.3)}${leaf(198,136,240,1)}${leaf(235,108,19,1.15)}
        ${leaf(279,78,233,.68)}${leaf(290,71,1,.78)}${leaf(254,98,105,.9)}
        ${[[106,171],[152,196],[145,155],[171,173],[179,133],[199,147],[218,115],[243,92],[225,78],[270,94],[272,67]].map(([x,y], i) =>
          `<g transform="translate(${x} ${y}) rotate(${i*41})"><ellipse rx="18" ry="20" fill="${i%2 ? "#db3436" : "#b6182c"}" stroke="#641c1a" stroke-width="1.5"/><path d="M-11-3Q-8-14 0-12" stroke="#ff9181" stroke-width="4" stroke-linecap="round"/></g>`).join("")}`);
    }
    if (dir.layout === "organic") {
      const shade = "#113c30";
      return wrap("Coffee terraces at sunrise", `<defs><clipPath id="land"><rect width="420" height="268" rx="120"/></clipPath></defs>
        <g clip-path="url(#land)"><rect width="420" height="268" fill="#f4dda9"/>
        <circle cx="261" cy="102" r="69" fill="#e5723f"/>
        <path fill="#90a669" d="M0 85q72-20 124 8t130 19T420 60v210H0z"/>
        <path fill="#457550" d="M0 157Q110 40 216 152T420 112v156H0z"/>
        <path fill="${shade}" d="M0 253Q260 94 420 126v144H0z"/>
        <g stroke="#f5db9f" stroke-width="1.6" opacity=".78">${Array.from({length:14},(_,i) =>
          `<path d="M${i*40-65} 290Q${i*31+143} 150 420 141"/>`).join("")}</g>
        <path d="M0 153Q159 177 230 268H0z" fill="${shade}"/>
        <path d="M0 177Q123 189 199 268M0 197Q98 201 162 268M0 218Q75 220 116 268M0 238Q41 240 70 268" stroke="#f4dda9" stroke-width="2"/>
        <path d="M80 55q10 0 13 6 4-7 13-6M56 36q8 0 10 4 3-5 10-4" stroke="${shade}" stroke-width="3"/></g>`);
    }
    if (dir.layout === "brutalist" || dir.layout === "swiss" || dir.layout === "industrial") {
      const pack = (x: number, angle: number, color: string, label: string) => `
        <g transform="translate(${x} 16) rotate(${angle} 73 114)" stroke="#1b1512" stroke-width="3" fill="${color}">
          <path d="M3 0H143L137 66l9 160H0L9 66z"/><path d="M5 12h136M1 211h144"/>
          <g stroke="none" fill="#1b1512" text-anchor="middle" font-weight="900">
            <text x="73" y="53" font-size="20" letter-spacing="-1">${label}</text>
            <text x="73" y="193" font-size="10" letter-spacing="2">WHOLE BEAN</text></g>
          <circle cx="73" cy="115" r="47" fill="#fff5db"/>
          <path d="M33 139 58 99l14 16 16-23 26 46Q73 181 33 139" fill="#191412"/>
          <circle cx="62" cy="85" r="8" fill="${color}" stroke="none"/>
        </g>`;
      const twin = dir.layout === "brutalist";
      return wrap("Single-origin coffee bags", `<ellipse cx="210" cy="240" rx="174" ry="17" fill="#201817" opacity=".22"/>
        ${twin ? pack(61, -11, "#b8a6ff", "COLOMBIA") : ""}${pack(twin ? 205 : 137, twin ? 10 : -7, twin ? "#ff683c" : accent, "ETHIOPIA")}`);
    }
    return wrap("Coffee cup viewed from above", `<ellipse cx="212" cy="151" rx="164" ry="101" fill="${ink}" opacity=".09"/>
      <circle cx="201" cy="133" r="119" fill="${t.bg2}" stroke="${ink}" stroke-opacity=".34"/>
      <rect x="261" y="118" width="79" height="30" rx="14" stroke="${ink}" stroke-width="6"/>
      <circle cx="201" cy="133" r="87" fill="${surface}" stroke="${ink}" stroke-width="3"/>
      <circle cx="201" cy="133" r="75" fill="#6c3521" stroke="#cb925d" stroke-width="7"/>
      <path d="M201 108c25-54 104-8 0 69-104-77-25-123 0-69" fill="#efcd97"/>
      <path d="M201 129c15-32 65-5 0 38-65-43-15-70 0-38" fill="#fff4df"/>`);
  }
  return null;
}
