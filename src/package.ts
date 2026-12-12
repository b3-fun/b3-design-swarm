import { crc32 } from "node:zlib";
import { randomBytes } from "node:crypto";

// Only this single document is served. Keep generated copy out of the
// executable, the manifest and the archive's paths.
const server = `import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const page = readFileSync(new URL("./index.html", import.meta.url));
createServer((req,res) => {
  const path = req.url.split("?")[0];
  if (path === "/healthz") return res.end("ok");
  if (path !== "/" && path !== "/index.html") {
    res.writeHead(404);
    return res.end("Not found");
  }
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(page);
}).listen(8080, "0.0.0.0");
`;
const readme = `# Your Design Swarm page

Open index.html to review the copy, pictures and links. The buttons navigate
to sections on this page. Connect your own booking, checkout or contact URL
before sharing the site with customers.

## Deploy to B3IQ

Use a fresh folder containing only this project. In that folder, with the
B3IQ CLI installed and signed in, check the manifest and preview changes.

    b3iq manifest validate
    b3iq apply --dry-run

Check the new app name, access settings and estimated charges. When you
are ready to start this service, run the following command yourself.

    b3iq apply --yes
    b3iq app status

The site uses link access by default. Keep access links private.
`;
export function projectArchive(html: string) {
  const yaml = `version: 1
name: site-${randomBytes(6).toString("hex")}
description: Single-page site from Design Swarm
services:
  - name: web
    command: [node, server.mjs]
    ports:
      - port: 8080
        access: link
    readiness:
      http:
        port: 8080
        path: /healthz
    egress:
      mode: deny
`;
  // ZIP store format. Four fixed ASCII names and no external archiver.
  const parts: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const [file,value] of Object.entries({"index.html":html, "server.mjs":server, "b3iq.yaml":yaml, "README.md":readme})) {
    const name = Buffer.from(file), data = Buffer.from(value);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20,4); header.writeUInt16LE(33,12);
    header.writeUInt32LE(crc32(data),14);
    header.writeUInt32LE(data.length,18); header.writeUInt32LE(data.length,22); header.writeUInt16LE(name.length,26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20,4); header.copy(entry,6,4,30); entry.writeUInt32LE(offset,42);
    parts.push(header,name,data);
    directory.push(entry,name);
    offset += header.length+name.length+data.length;
  }
  const index = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(directory.length/2,8); end.writeUInt16LE(directory.length/2,10);
  end.writeUInt32LE(index.length,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,index,end]);
}
