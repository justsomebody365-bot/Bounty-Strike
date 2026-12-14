// One-off asset prep: splits the textures out of Soldier.glb and drops the unused T-pose clip, so the client can load
// everything without fetch/blob URLs (needed for the single-file build). Usage: node tools/prep-soldier.mjs <Soldier.glb>
import fs from 'fs';
const src = process.argv[2] || 'Soldier.glb', b = fs.readFileSync(src);
const jl = b.readUInt32LE(12); const json = JSON.parse(b.slice(20, 20 + jl).toString()); const binAll = b.slice(20 + jl + 8); let bin = binAll;
const view = i => { const v = json.bufferViews[i]; return bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };
json.images.forEach((im, i) => fs.writeFileSync(`client/assets/soldier_${/diffuse/.test(im.name) ? 'diffuse' : 'normal'}.jpg`, view(im.bufferView)));
const cut = Math.min(...json.images.map(im => json.bufferViews[im.bufferView].byteOffset));
const imgViews = new Set(json.images.map(im => im.bufferView));
if (json.bufferViews.some((v, i) => !imgViews.has(i) && (v.byteOffset || 0) + v.byteLength > cut)) throw new Error('images are not at the end of the buffer');
bin = bin.slice(0, cut); json.buffers[0].byteLength = cut; json.bufferViews = json.bufferViews.filter((v, i) => !imgViews.has(i));
delete json.images; delete json.textures; delete json.samplers;
for (const m of json.materials) { delete m.normalTexture; delete m.pbrMetallicRoughness.baseColorTexture; }
json.animations = json.animations.filter(a => a.name !== 'TPose');
let js = Buffer.from(JSON.stringify(json)); while (js.length % 4) js = Buffer.concat([js, Buffer.from(' ')]);
const out = Buffer.alloc(12 + 8 + js.length + 8 + bin.length);
out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16); js.copy(out, 20);
out.writeUInt32LE(bin.length, 20 + js.length); out.writeUInt32LE(0x004e4942, 24 + js.length); bin.copy(out, 28 + js.length);
fs.writeFileSync('client/assets/soldier.glb', out);
console.log('wrote soldier.glb', out.length, 'bytes; images', fs.statSync('client/assets/soldier_diffuse.jpg').size, fs.statSync('client/assets/soldier_normal.jpg').size);
