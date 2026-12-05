// Pepper Pre: editor de planchas (mini Illustrator para armar pliegos)
// Medidas internas en cm. La vista convierte con E.view.s (px de pantalla por cm).
(() => {
'use strict';

const PX_CM = 96 / 2.54;               // 100 % = tamaño real en pantalla
const PT_CM = 2.54 / 72;               // puntos de PDF a cm
const SNAP_PX = 7;                     // distancia del imán, en px de pantalla
const NUDGE = 0.1, NUDGE_GRANDE = 1;   // flechas, en cm
const FORMATOS = [['Súper A3 (33 × 48 cm)', 33, 48], ['A3 (29,7 × 42 cm)', 29.7, 42], ['A4 (21 × 29,7 cm)', 21, 29.7], ['Oficio (21,6 × 33 cm)', 21.6, 33], ['33 × 53 cm', 33, 53], ['33 × 66 cm', 33, 66]];

const E = {
    hoja: { w: 33, h: 48 },
    objs: [],                 // dibujo: {id,tipo:'arte',asset,nombre,x,y,w,h,rot,sang:{t,r,b,l},modo,marcas,bloq} · línea: {id,tipo:'linea',clase,x1,y1,x2,y2,bloq}
    assets: new Map(),        // id -> {kind:'raster'|'svg'|'pdf', img|page, natW, natH, realW, realH, ppp, bytes, pageNum}
    sel: new Set(),
    view: { s: 10, ox: 0, oy: 0 }, ajustado: true,
    tool: 'sel', espacio: false,
    hist: [], fut: [], clip: null, pegadas: 0, ultimoDup: null,
    snapObj: true, snapGrid: false, grilla: true, verSang: true, proporcion: true, sangIgual: true,
    guias: [], drag: null, nextId: 1, nextAsset: 1,
};
let D = {};                   // referencias al DOM
let montado = false;
const divs = new Map();       // id -> div del dibujo

// ---------------------------------------------------------------- utilidades
const $ = id => document.getElementById(id);
const fmt = n => (Math.round(n * 100) / 100).toLocaleString('es-PY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const activo = () => $('tab-editor')?.classList.contains('activo');
const esLinea = o => o.tipo === 'linea';
const porId = id => E.objs.find(o => o.id === id);
const seleccionados = () => E.objs.filter(o => E.sel.has(o.id));
const clonar = x => JSON.parse(JSON.stringify(x));
const S0 = () => ({ t: 0, r: 0, b: 0, l: 0 });

function caja(o, conSangrado) {           // {x,y,w,h} en cm
    if (esLinea(o)) { const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2); return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) }; }
    if (!conSangrado) return { x: o.x, y: o.y, w: o.w, h: o.h };
    const s = o.sang; return { x: o.x - s.l, y: o.y - s.t, w: o.w + s.l + s.r, h: o.h + s.t + s.b };
}
function unir(cajas) {
    if (!cajas.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    cajas.forEach(c => { x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.w); y2 = Math.max(y2, c.y + c.h); });
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function aviso(msg, error, boton) {
    const t = D.toast; t.textContent = msg; t.classList.toggle('error', !!error); t.classList.add('visible');
    t.classList.toggle('con-boton', !!boton);
    if (boton) { const b = document.createElement('button'); b.type = 'button'; b.textContent = boton.texto; b.onclick = () => { t.classList.remove('visible'); boton.fn(); }; t.append(' ', b); }
    clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.remove('visible'), boton ? 12000 : error ? 6000 : 2800);
}

// ---------------------------------------------------------------- historial
const foto = () => JSON.stringify({ objs: E.objs, hoja: E.hoja });
function guardar(f) { E.hist.push(f || foto()); if (E.hist.length > 150) E.hist.shift(); E.fut = []; }
function volver(desde, hacia) {
    if (!desde.length) return;
    hacia.push(foto());
    const d = JSON.parse(desde.pop());
    E.objs = d.objs; E.hoja = d.hoja;
    E.sel = new Set([...E.sel].filter(id => porId(id)));
    if (E.ajustado) ajustar();
    todo();
}
const deshacer = () => volver(E.hist, E.fut);
const rehacer = () => volver(E.fut, E.hist);

// ---------------------------------------------------------------- vista
function ajustar() {
    const w = D.vista.clientWidth, h = D.vista.clientHeight;
    if (!w || !h) return false;
    const pad = Math.min(48, Math.max(16, Math.min(w, h) * 0.06));
    const s = Math.min((w - 2 * pad) / E.hoja.w, (h - 2 * pad) / E.hoja.h);
    E.view = { s, ox: (w - E.hoja.w * s) / 2, oy: (h - E.hoja.h * s) / 2 };
    E.ajustado = true;
    return true;
}
function zoomEn(nuevoS, mx, my) {
    const v = E.view, s = Math.max(1, Math.min(600, nuevoS));
    if (mx == null) { mx = D.vista.clientWidth / 2; my = D.vista.clientHeight / 2; }
    v.ox = mx - (mx - v.ox) * s / v.s; v.oy = my - (my - v.oy) * s / v.s; v.s = s;
    E.ajustado = false; dibujar();
}
function aCm(e) {
    const r = D.vista.getBoundingClientRect();
    return { x: (e.clientX - r.left - E.view.ox) / E.view.s, y: (e.clientY - r.top - E.view.oy) / E.view.s, sx: e.clientX - r.left, sy: e.clientY - r.top };
}

// ---------------------------------------------------------------- importar archivos
async function importar(files) {
    const nuevos = [];
    for (const f of files) {
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        try {
            if (ext === 'pdf' || ext === 'ai' || f.type === 'application/pdf') nuevos.push(...await importarPDF(f, ext));
            else if (ext === 'svg' || f.type === 'image/svg+xml') nuevos.push(await importarSVG(f));
            else if (f.type.startsWith('image/') || /^(png|jpe?g|gif|webp|bmp)$/.test(ext)) nuevos.push(await importarImagen(f));
            else aviso(`«${f.name}» no es un formato que el editor pueda abrir (PDF, AI, SVG, JPG o PNG).`, true);
        } catch (err) {
            console.error(err);
            aviso(err.mensaje || `No se pudo abrir «${f.name}».`, true);
        }
    }
    if (!nuevos.length) return;
    guardar();
    nuevos.forEach(n => { const p = ubicarLibre(n.w, n.h); n.x = p.x; n.y = p.y; E.objs.push(n); });
    E.sel = new Set(nuevos.map(n => n.id));
    todo();
    sugerirSeparar(nuevos);
}
function nuevoArte(assetId, nombre, w, h) {
    return { id: E.nextId++, tipo: 'arte', asset: assetId, nombre, x: 0, y: 0, w, h, rot: 0, sang: S0(), modo: 'estirar', marcas: false, bloq: false };
}
function ajustarAHoja(w, h, nombre) {
    const k = Math.min(1, (E.hoja.w + 1e-3) / w, (E.hoja.h + 1e-3) / h);   // solo se achica si de verdad no entra
    if (k < 1) aviso(`«${nombre}» es más grande que la hoja: lo achiqué al ${Math.round(k * 100)} %.`);
    return [w * k, h * k];
}

// pdf-lib lee TrimBox y BleedBox (pdf.js solo da la CropBox). Se carga recién cuando hace falta.
let pdfLibPromesa = null;
function cargarPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!pdfLibPromesa) {
        const fuentes = ['https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js', 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'];
        pdfLibPromesa = fuentes.reduce((prev, url) => prev.catch(() => new Promise((ok, mal) => {
            const sc = document.createElement('script'); sc.src = url; sc.onload = () => window.PDFLib ? ok(window.PDFLib) : mal(); sc.onerror = () => { sc.remove(); mal(); }; document.head.append(sc);
        })), Promise.reject()).catch(() => { pdfLibPromesa = null; return null; });
    }
    return pdfLibPromesa;
}
async function cajasPDF(bytes) {      // por página: {trim, bleed} en puntos PDF (x, y, ancho, alto), o null si no se pudo leer
    try {
        const PL = await Promise.race([cargarPdfLib(), new Promise(ok => setTimeout(() => ok(null), 6000))]); if (!PL) return null;
        const doc = await PL.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
        return doc.getPages().map(pg => ({ trim: pg.getTrimBox(), bleed: pg.getBleedBox(), crop: pg.getCropBox() }));
    } catch (e) { return null; }
}
function rectVista(vp, b) {           // caja PDF -> rectángulo en la página dibujada (respeta /Rotate)
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle([b.x, b.y, b.x + b.width, b.y + b.height]);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

async function importarPDF(file, ext) {
    const buf = await file.arrayBuffer();
    const cabecera = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(1024, buf.byteLength)));
    if (!cabecera.includes('%PDF')) {
        const e = new Error('sin pdf');
        e.mensaje = ext === 'ai'
            ? `«${file.name}» no tiene PDF adentro. En Illustrator usá Guardar como… y marcá «Crear archivo compatible con PDF».`
            : `«${file.name}» no parece un PDF válido.`;
        throw e;
    }
    if (!window.pdfjsLib) { const e = new Error('pdfjs'); e.mensaje = 'No cargó el lector de PDF. Revisá la conexión a internet y recargá la página.'; throw e; }
    const bytes = buf.slice(0);
    const [pdf, cajas] = await Promise.all([pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise, cajasPDF(buf.slice(0))]);
    let conSangrado = 0;
    const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        // tamaño real = TrimBox (el corte). Lo que sobra hasta la BleedBox es el sangrado que trae el archivo.
        let trim = { x: 0, y: 0, w: vp.width, h: vp.height }, extra = S0();
        const c = cajas && cajas[i - 1];
        if (c) {
            const recorte = (r) => { const x = Math.max(0, r.x), y = Math.max(0, r.y); return { x, y, w: Math.min(vp.width, r.x + r.w) - x, h: Math.min(vp.height, r.y + r.h) - y }; };
            const t = recorte(rectVista(vp, c.trim)), b = recorte(rectVista(vp, c.bleed));
            if (t.w > 1 && t.h > 1) {
                trim = t;
                extra = { t: Math.max(0, t.y - b.y) * PT_CM, l: Math.max(0, t.x - b.x) * PT_CM, r: Math.max(0, (b.x + b.w) - (t.x + t.w)) * PT_CM, b: Math.max(0, (b.y + b.h) - (t.y + t.h)) * PT_CM };
                Object.keys(extra).forEach(k => { extra[k] = Math.round(extra[k] * 1000) / 1000; });
            }
        }
        const realW = trim.w * PT_CM, realH = trim.h * PT_CM;
        const tieneSangrado = extra.t + extra.r + extra.b + extra.l > 0.01;
        if (tieneSangrado) conSangrado++;
        const id = E.nextAsset++;
        E.assets.set(id, { kind: 'pdf', page, natW: vp.width, natH: vp.height, trim, sangArchivo: extra, tieneSangrado, realW, realH, bytes, pageNum: i, doc: pdf, cache: null, pend: null, version: 0 });
        const nombre = pdf.numPages > 1 ? `${file.name} · pág. ${i}` : file.name;
        const [w, h] = ajustarAHoja(realW, realH, nombre);
        const o = nuevoArte(id, nombre, w, h);
        if (tieneSangrado) { const k = w / realW; o.sang = { t: extra.t * k, r: extra.r * k, b: extra.b * k, l: extra.l * k }; o.modo = 'archivo'; }
        out.push(o);
    }
    if (pdf.numPages > 1) aviso(`Se agregaron las ${pdf.numPages} páginas de «${file.name}» a tamaño real${conSangrado ? ', con el sangrado que trae el archivo' : ''}.`);
    else if (conSangrado) aviso(`«${file.name}» entró a su tamaño de corte, con el sangrado que trae el archivo.`);
    return out;
}

function largoCm(txt, ppi) {
    const m = /^\s*([\d.]+)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(txt || '');
    if (!m) return null;
    const v = parseFloat(m[1]);
    switch ((m[2] || 'px').toLowerCase()) {
        case 'mm': return v / 10; case 'cm': return v; case 'in': return v * 2.54;
        case 'pt': return v * PT_CM; case 'pc': return v * 12 * PT_CM; default: return v / ppi * 2.54;
    }
}
async function importarSVG(file) {
    const texto = await file.text();
    const doc = new DOMParser().parseFromString(texto, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== 'svg') { const e = new Error('svg'); e.mensaje = `«${file.name}» no es un SVG válido.`; throw e; }
    const ppi = /Adobe Illustrator/i.test(texto) ? 72 : 96;       // Illustrator escribe px = pt
    const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    const tieneVb = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
    let w = largoCm(svg.getAttribute('width'), ppi), h = largoCm(svg.getAttribute('height'), ppi);
    if (w == null && h == null) { w = tieneVb ? vb[2] / ppi * 2.54 : 5; h = tieneVb ? vb[3] / ppi * 2.54 : 5; }
    else if (w == null) w = tieneVb ? h * vb[2] / vb[3] : h;
    else if (h == null) h = tieneVb ? w * vb[3] / vb[2] : w;
    // tamaño intrínseco en px para que el navegador lo dibuje nítido a cualquier escala
    svg.setAttribute('width', (w / 2.54 * 96).toFixed(3));
    svg.setAttribute('height', (h / 2.54 * 96).toFixed(3));
    const vbFinal = tieneVb ? vb : [0, 0, w / 2.54 * 96, h / 2.54 * 96];      // sin viewBox las unidades son px
    svg.setAttribute('viewBox', vbFinal.join(' '));
    if (!tieneVb) svg.setAttribute('preserveAspectRatio', 'none');
    const svgTexto = new XMLSerializer().serializeToString(svg);
    const img = await cargarImg(URL.createObjectURL(new Blob([svgTexto], { type: 'image/svg+xml' })));
    const id = E.nextAsset++;
    E.assets.set(id, { kind: 'svg', img, natW: w / 2.54 * 96, natH: h / 2.54 * 96, realW: w, realH: h, svgTexto, vb: vbFinal, version: 0 });
    const [ww, hh] = ajustarAHoja(w, h, file.name);
    return nuevoArte(id, file.name, ww, hh);
}
function cargarImg(url) {
    return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { const e = new Error('img'); e.mensaje = 'No se pudo leer la imagen.'; mal(e); }; i.src = url; });
}
async function leerPPP(file) {
    try {
        const dv = new DataView(await file.slice(0, 131072).arrayBuffer());
        if (dv.getUint32(0) === 0x89504E47) {                       // PNG: bloque pHYs
            for (let p = 8; p + 8 < dv.byteLength;) {
                const len = dv.getUint32(p), tipo = String.fromCharCode(dv.getUint8(p + 4), dv.getUint8(p + 5), dv.getUint8(p + 6), dv.getUint8(p + 7));
                if (tipo === 'pHYs' && dv.getUint8(p + 16) === 1) return dv.getUint32(p + 8) * 0.0254;
                if (tipo === 'IDAT') break;
                p += 12 + len;
            }
        } else if (dv.getUint16(0) === 0xFFD8) {                    // JPEG: densidad JFIF
            for (let p = 2; p + 4 < dv.byteLength;) {
                if (dv.getUint8(p) !== 0xFF) break;
                const marca = dv.getUint8(p + 1), len = dv.getUint16(p + 2);
                if (marca === 0xE0 && dv.getUint32(p + 4) === 0x4A464946) {
                    const u = dv.getUint8(p + 11), x = dv.getUint16(p + 12);
                    if (u === 1) return x; if (u === 2) return x * 2.54;
                }
                if (marca === 0xDA) break;
                p += 2 + len;
            }
        }
    } catch (e) { /* sin metadatos */ }
    return null;
}
async function importarImagen(file) {
    const url = URL.createObjectURL(file);
    const [img, ppiArchivo] = await Promise.all([cargarImg(url), leerPPP(file)]);
    const ppp = ppiArchivo && ppiArchivo >= 100 ? ppiArchivo : 300;    // 72 ppp de pantalla no dice nada: se toma 300
    const realW = img.naturalWidth / ppp * 2.54, realH = img.naturalHeight / ppp * 2.54;
    const id = E.nextAsset++;
    E.assets.set(id, { kind: 'raster', img, natW: img.naturalWidth, natH: img.naturalHeight, realW, realH, ppp, version: 0 });
    const [w, h] = ajustarAHoja(realW, realH, file.name);
    return nuevoArte(id, file.name, w, h);
}
function ubicarLibre(w, h) {
    const ocupado = E.objs.filter(o => !esLinea(o)).map(o => caja(o, true));
    const choca = (x, y) => ocupado.some(c => x < c.x + c.w - 1e-6 && x + w > c.x + 1e-6 && y < c.y + c.h - 1e-6 && y + h > c.y + 1e-6);
    for (let y = 0; y + h <= E.hoja.h + 1e-6; y += 0.5) for (let x = 0; x + w <= E.hoja.w + 1e-6; x += 0.5) if (!choca(x, y)) return { x, y };
    return { x: Math.max(0, (E.hoja.w - w) / 2), y: Math.max(0, (E.hoja.h - h) / 2) };
}

// ---------------------------------------------------------------- separar elementos (por capas y por islas)
// Una plancha de Illustrator entra como una sola página. Esto busca los dibujos sueltos que hay adentro
// (y las capas, si el archivo las trae) y convierte cada uno en un objeto. Los PDF y SVG siguen siendo vectoriales:
// cada pieza es un recorte del original que se vuelve a dibujar a la resolución que haga falta.
const areaFuente = a => a.trim || { x: 0, y: 0, w: a.natW, h: a.natH };
const unidadesPorCm = a => areaFuente(a).w / a.realW;
async function configCapa(a, soloId) {
    const cfg = await a.doc.getOptionalContentConfig();
    Object.keys(cfg.getGroups() || {}).forEach(id => cfg.setVisibility(id, id === soloId));
    return cfg;
}
const capasSVG = doc => [...doc.documentElement.children].filter(n => n.nodeName.toLowerCase() === 'g');
async function capasDe(a) {          // [{id, nombre}] cuando el archivo trae más de una capa
    if (a.capa != null) return [];
    if (a.kind === 'pdf' && a.doc) {
        try {
            const g = (await a.doc.getOptionalContentConfig()).getGroups() || {};
            return Object.entries(g).map(([id, gr]) => ({ id, nombre: gr.name || 'Capa' }));
        } catch (e) { return []; }
    }
    if (a.kind === 'svg' && a.svgTexto) {
        const gs = capasSVG(new DOMParser().parseFromString(a.svgTexto, 'image/svg+xml'));
        return gs.map((g, i) => ({ id: i, nombre: g.getAttribute('data-name') || g.getAttribute('inkscape:label') || (g.id || '').replace(/_/g, ' ') || `Capa ${i + 1}` }));
    }
    return [];
}
function textoSVG(a, capa, vb, wPx, hPx) {     // el SVG original con otro viewBox y, si hace falta, una sola capa visible
    const doc = new DOMParser().parseFromString(a.svgTexto, 'image/svg+xml'), svg = doc.documentElement;
    if (capa != null) capasSVG(doc).forEach((g, i) => { if (i !== capa) g.setAttribute('display', 'none'); });
    if (vb) { svg.setAttribute('viewBox', vb.join(' ')); svg.setAttribute('preserveAspectRatio', 'none'); }
    if (wPx) { svg.setAttribute('width', wPx); svg.setAttribute('height', hPx); }
    return new XMLSerializer().serializeToString(svg);
}
async function pintarRegion(a, r, ppu, capa) {  // r en unidades del archivo, ppu = px por unidad
    const W = Math.max(1, Math.ceil(r.w * ppu)), H = Math.max(1, Math.ceil(r.h * ppu));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (a.kind === 'pdf') {
        const vp = a.page.getViewport({ scale: ppu, offsetX: -r.x * ppu, offsetY: -r.y * ppu });
        const op = { canvasContext: ctx, viewport: vp, background: 'rgba(0,0,0,0)' };
        if (capa != null) op.optionalContentConfigPromise = configCapa(a, capa);
        await a.page.render(op).promise;
    } else if (a.kind === 'svg' && a.svgTexto) {
        // se dibuja el recorte como vector, al tamaño pedido
        const vb = a.vb, kx = vb[2] / a.natW, ky = vb[3] / a.natH;
        const txt = textoSVG(a, capa, [vb[0] + r.x * kx, vb[1] + r.y * ky, r.w * kx, r.h * ky], W, H);
        const img = await cargarImg(URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })));
        ctx.drawImage(img, 0, 0, W, H);
    } else ctx.drawImage(a.img, r.x, r.y, r.w, r.h, 0, 0, W, H);
    const mk = a.mascara;
    if (mk) { ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mk.canvas, (mk.x - r.x) * ppu, (mk.y - r.y) * ppu, mk.w * ppu, mk.h * ppu); }
    return c;
}
const esBlanco = (d, k) => d[k] > 242 && d[k + 1] > 242 && d[k + 2] > 242;
function mascara(c, sinBlanco) {
    const W = c.width, H = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, n = W * H;
    let blancos = 0;
    if (sinBlanco == null) { for (let i = 0; i < n; i++) if (d[i * 4 + 3] > 200 && esBlanco(d, i * 4)) blancos++; sinBlanco = blancos > n * 0.25; }
    const m = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const k = i * 4; m[i] = d[k + 3] > 24 && !(sinBlanco && esBlanco(d, k)) ? 1 : 0; }
    return { m, W, H, sinBlanco };
}
function dilatar(m, W, H, r) {
    const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
        const f = y * W; let u = -1e9;
        for (let x = 0; x < W; x++) { if (m[f + x]) u = x; if (x - u <= r) a[f + x] = 1; }
        u = 1e9;
        for (let x = W - 1; x >= 0; x--) { if (m[f + x]) u = x; if (u - x <= r) a[f + x] = 1; }
    }
    for (let x = 0; x < W; x++) {
        let u = -1e9;
        for (let y = 0; y < H; y++) { if (a[y * W + x]) u = y; if (y - u <= r) b[y * W + x] = 1; }
        u = 1e9;
        for (let y = H - 1; y >= 0; y--) { if (a[y * W + x]) u = y; if (u - y <= r) b[y * W + x] = 1; }
    }
    return b;
}
function islas(c, ppc) {          // cajas (en px del canvas) de cada grupo de dibujo separado de los demás
    const { m, W, H, sinBlanco } = mascara(c);
    const dil = dilatar(m, W, H, Math.max(1, Math.round(0.2 * ppc)));   // lo que está a menos de ~4 mm queda junto
    const visto = new Int32Array(W * H), pila = new Int32Array(W * H);
    let cajas = [], et = 0;
    for (let i = 0; i < W * H; i++) {
        if (!dil[i] || visto[i]) continue;
        et++;
        let top = 0, x1 = W, y1 = H, x2 = -1, y2 = -1; pila[top++] = i; visto[i] = et;
        while (top) {
            const p = pila[--top], x = p % W, y = (p - x) / W;
            if (m[p]) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
            if (x > 0 && dil[p - 1] && !visto[p - 1]) { visto[p - 1] = et; pila[top++] = p - 1; }
            if (x < W - 1 && dil[p + 1] && !visto[p + 1]) { visto[p + 1] = et; pila[top++] = p + 1; }
            if (y > 0 && dil[p - W] && !visto[p - W]) { visto[p - W] = et; pila[top++] = p - W; }
            if (y < H - 1 && dil[p + W] && !visto[p + W]) { visto[p + W] = et; pila[top++] = p + W; }
        }
        const chico = 0.05 * ppc;                                      // descarta motas de menos de medio milímetro
        if (x2 >= 0 && (x2 - x1 + 1 >= chico || y2 - y1 + 1 >= chico)) cajas.push({ x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1, et: [et] });
    }
    const dentro = (A, B) => A.x >= B.x && A.y >= B.y && A.x + A.w <= B.x + B.w && A.y + A.h <= B.y + B.h;
    for (let cambio = true; cambio;) {                                  // lo que queda adentro de otro (un texto dentro de un marco) va junto
        cambio = false;
        for (let i = 0; i < cajas.length && !cambio; i++) for (let j = i + 1; j < cajas.length; j++) {
            const A = cajas[i], B = cajas[j];
            if (dentro(A, B) || dentro(B, A)) {
                cajas[i] = { ...unir([A, B]), et: A.et.concat(B.et) }; cajas.splice(j, 1); cambio = true; break;
            }
        }
    }
    cajas.sort((A, B) => (A.y - B.y) || (A.x - B.x));
    // máscara de cada grupo: su zona (el dibujo + ~2 mm), para que el recorte no traiga pedazos de los vecinos
    const r = Math.max(1, Math.round(0.2 * ppc)) + 1;
    cajas.forEach(b => {
        const x = Math.max(0, b.x - r), y = Math.max(0, b.y - r), w = Math.min(W, b.x + b.w + r) - x, h = Math.min(H, b.y + b.h + r) - y;
        const mc = document.createElement('canvas'); mc.width = w; mc.height = h;
        const ctx = mc.getContext('2d'), img = ctx.createImageData(w, h), set = new Set(b.et);
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) if (set.has(visto[(y + yy) * W + x + xx])) img.data[(yy * w + xx) * 4 + 3] = 255;
        ctx.putImageData(img, 0, 0);
        b.mascara = { canvas: mc, x, y, w, h };
    });
    return { cajas, sinBlanco };
}
function cajaTinta(c, sinBlanco) {
    const { m, W, H } = mascara(c, sinBlanco);
    let x1 = W, y1 = H, x2 = -1, y2 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
    return x2 < 0 ? null : { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
}
async function buscarPiezas(a, fino) {   // [{r, capa, nombreCapa}] con r en unidades del archivo
    const R = areaFuente(a), upc = unidadesPorCm(a);
    const ppc0 = Math.min(40, 2400 / Math.max(a.realW, a.realH)), ppu0 = ppc0 / upc;
    const capas = await capasDe(a);
    const grupos = capas.length > 1 ? capas : [{ id: a.capa, nombre: null }];
    const out = [];
    for (const g of grupos) {
        const { cajas, sinBlanco } = islas(await pintarRegion(a, R, ppu0, g.id), ppc0);
        for (const b of cajas) {
            let r = { x: R.x + b.x / ppu0, y: R.y + b.y / ppu0, w: b.w / ppu0, h: b.h / ppu0 };
            const mk = b.mascara, mascara = cajas.length > 1 ? { canvas: mk.canvas, x: R.x + mk.x / ppu0, y: R.y + mk.y / ppu0, w: mk.w / ppu0, h: mk.h / ppu0 } : null;
            if (fino) {                                                 // afinar el borde con un render mucho más grande
                const x = Math.max(R.x, r.x - 2 / ppu0), y = Math.max(R.y, r.y - 2 / ppu0);
                const rr = { x, y, w: Math.min(R.x + R.w, r.x + r.w + 2 / ppu0) - x, h: Math.min(R.y + R.h, r.y + r.h + 2 / ppu0) - y };
                const ppu1 = Math.min(400 / upc, 3000 / Math.max(rr.w, rr.h));
                const t = cajaTinta(await pintarRegion(a, rr, ppu1, g.id), sinBlanco);
                if (t) r = { x: rr.x + t.x / ppu1, y: rr.y + t.y / ppu1, w: t.w / ppu1, h: t.h / ppu1 };
            }
            out.push({ r, capa: g.id, nombreCapa: g.nombre, mascara });
        }
    }
    // marcas de corte de Illustrator (rayitas finas y cortas): no son diseños; se prenden las marcas del diseño al que rodean
    const esMarca = p => Math.min(p.r.w, p.r.h) / upc < 0.06 && Math.max(p.r.w, p.r.h) / upc < 2.5;
    const marcasSueltas = out.filter(esMarca);
    if (marcasSueltas.length && marcasSueltas.length < out.length) {
        const piezas = out.filter(p => !esMarca(p)), m = 2.5 * upc;
        marcasSueltas.forEach(k => {
            const cx = k.r.x + k.r.w / 2, cy = k.r.y + k.r.h / 2;
            const p = piezas.find(p => cx >= p.r.x - m && cx <= p.r.x + p.r.w + m && cy >= p.r.y - m && cy <= p.r.y + p.r.h + m);
            if (p) p.marcas = true;
        });
        out.length = 0; out.push(...piezas);
    }
    const igualAlTodo = out.length === 1 && out[0].capa === a.capa && Math.abs(out[0].r.w - R.w) < R.w * 0.01 && Math.abs(out[0].r.h - R.h) < R.h * 0.01;
    return igualAlTodo ? [] : out;
}
async function assetPieza(a, r, capa, mascara) {
    mascara = mascara || a.mascara || null;
    const upc = unidadesPorCm(a), realW = r.w / upc, realH = r.h / upc;
    if (a.kind === 'pdf') return { ...a, trim: r, reg: r, capa, mascara, sangArchivo: S0(), tieneSangrado: false, realW, realH, cache: null, pend: null, version: 0 };
    if (a.kind === 'svg' && a.svgTexto) {
        const vb = a.vb, kx = vb[2] / a.natW, ky = vb[3] / a.natH, vb2 = [vb[0] + r.x * kx, vb[1] + r.y * ky, r.w * kx, r.h * ky];
        const svgTexto = textoSVG(a, capa, vb2, r.w, r.h);
        const img = await cargarImg(URL.createObjectURL(new Blob([svgTexto], { type: 'image/svg+xml' })));
        const m = mascara && { ...mascara, x: mascara.x - r.x, y: mascara.y - r.y };
        return { kind: 'svg', img, natW: r.w, natH: r.h, realW, realH, svgTexto, vb: vb2, capa, mascara: m, version: 0 };
    }
    const x = Math.floor(r.x), y = Math.floor(r.y), w = Math.ceil(r.x + r.w) - x, h = Math.ceil(r.y + r.h) - y;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const cx = c.getContext('2d'); cx.drawImage(a.img, x, y, w, h, 0, 0, w, h);
    if (mascara) { cx.globalCompositeOperation = 'destination-in'; cx.drawImage(mascara.canvas, mascara.x - x, mascara.y - y, mascara.w, mascara.h); }
    return { kind: 'raster', img: c, natW: w, natH: h, realW: w / upc, realH: h / upc, ppp: a.ppp, version: 0 };
}
function ubicarPieza(o, a, r) {       // recorte del archivo -> caja en la hoja, respetando el giro del objeto
    const R = areaFuente(a);
    const u0 = (r.x - R.x) / R.w, v0 = (r.y - R.y) / R.h, u1 = u0 + r.w / R.w, v1 = v0 + r.h / R.h;
    const gira = { 0: (u, v) => [u, v], 90: (u, v) => [1 - v, u], 180: (u, v) => [1 - u, 1 - v], 270: (u, v) => [v, 1 - u] }[o.rot] || ((u, v) => [u, v]);
    const pts = [gira(u0, v0), gira(u1, v1)];
    const fx1 = Math.min(pts[0][0], pts[1][0]), fx2 = Math.max(pts[0][0], pts[1][0]), fy1 = Math.min(pts[0][1], pts[1][1]), fy2 = Math.max(pts[0][1], pts[1][1]);
    return { x: o.x + fx1 * o.w, y: o.y + fy1 * o.h, w: (fx2 - fx1) * o.w, h: (fy2 - fy1) * o.h };
}
let separando = false;
async function separar() {
    const objs = seleccionados().filter(o => !esLinea(o) && !o.bloq);
    if (!objs.length) { aviso('Seleccioná primero el diseño que querés separar.'); return; }
    if (separando) return;
    separando = true; aviso('Buscando los elementos del diseño…');
    const antes = foto(), nuevos = [];
    let separados = 0, vector = true;
    try {
        for (const o of objs) {
            const a = E.assets.get(o.asset);
            const piezas = await buscarPiezas(a, true);
            if (!piezas.length || !E.objs.includes(o)) continue;
            const hechos = [];
            const varias = piezas.length > 1;
            for (let i = 0; i < piezas.length; i++) {
                const pz = piezas[i], na = await assetPieza(a, pz.r, pz.capa, pz.mascara), id = E.nextAsset++;
                E.assets.set(id, na);
                if (na.kind === 'raster') vector = false;
                const c = ubicarPieza(o, a, pz.r);
                const n = { ...nuevoArte(id, '', c.w, c.h), x: c.x, y: c.y, rot: o.rot, marcas: o.marcas || !!pz.marcas };
                const iguales = piezas.filter(q => q.nombreCapa === pz.nombreCapa);
                n.nombre = [o.nombre, pz.nombreCapa, iguales.length > 1 ? `elemento ${iguales.indexOf(pz) + 1}` : (!pz.nombreCapa && !varias ? 'recortado' : null)].filter(Boolean).join(' · ');
                hechos.push(n);
            }
            const i = E.objs.indexOf(o);
            E.objs.splice(i, 1, ...hechos);
            E.sel.delete(o.id);
            nuevos.push(...hechos); separados++;
        }
    } catch (err) {
        console.error(err); aviso('No se pudo separar este diseño.', true); separando = false; return;
    }
    separando = false;
    if (!separados) { aviso(objs.length === 1 ? 'Este diseño ya es un solo elemento: no hay nada para separar.' : 'Estos diseños ya son elementos sueltos: no hay nada para separar.'); return; }
    guardar(antes);
    E.sel = new Set(nuevos.map(n => n.id));
    todo();
    aviso(nuevos.length === 1
        ? 'Listo: el elemento quedó recortado a su tamaño, sin la hoja vacía alrededor.'
        : `Listo: ${nuevos.length} elementos sueltos. Cada uno se mueve por separado${vector ? ' y sigue siendo vectorial' : ''}.`);
}
async function sugerirSeparar(objs) {  // al subir una plancha armada, ofrecer separarla
    for (const o of objs) {
        const a = E.assets.get(o.asset);
        if (!a || a.kind === 'raster' || a.realW * a.realH < 600) continue;   // solo planchas (A3 o más grandes)
        try {
            const piezas = await buscarPiezas(a, false);
            if (!piezas.length) continue;
            const texto = piezas.length === 1 ? `«${o.nombre}» tiene un solo elemento con hoja vacía alrededor.` : `«${o.nombre}» tiene ${piezas.length} elementos adentro.`;
            aviso(texto, false, { texto: piezas.length === 1 ? 'Recortarlo' : 'Separarlos', fn: () => { if (E.objs.includes(o)) { E.sel = new Set([o.id]); todo(); separar(); } } });
            return;
        } catch (e) { console.error(e); }
    }
}

// ---------------------------------------------------------------- dibujar el arte (con sangrado) en un canvas
const regionPDF = a => a.reg || { x: 0, y: 0, w: a.natW, h: a.natH };   // parte de la página que se dibuja (en puntos)
function fuente(a, ladoPx) {      // devuelve algo dibujable con drawImage, o null si todavía se está preparando
    if (a.kind !== 'pdf') return a.img;
    const objetivo = Math.min(4096, Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(1, ladoPx)))));
    if (a.cache && a.cache.lado >= objetivo) return a.cache.canvas;
    if (!a.pend || a.pend.lado < objetivo) {
        const R = regionPDF(a), lado = objetivo, escala = lado / Math.max(R.w, R.h);
        const vp = a.page.getViewport({ scale: escala, offsetX: -R.x * escala, offsetY: -R.y * escala });
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(R.w * escala)); c.height = Math.max(1, Math.ceil(R.h * escala)); c._escala = escala;
        const opciones = { canvasContext: c.getContext('2d'), viewport: vp, background: 'rgba(0,0,0,0)' };
        if (a.capa != null) opciones.optionalContentConfigPromise = configCapa(a, a.capa);
        const tarea = a.page.render(opciones);
        a.pend = { lado };
        tarea.promise.then(() => {
            if (!a.cache || a.cache.lado < lado) { a.cache = { lado, canvas: c }; a.version++; dibujar(); }
            if (a.pend && a.pend.lado === lado) a.pend = null;
        }).catch(err => { console.error(err); a.pend = null; });
    }
    return a.cache ? a.cache.canvas : null;
}
function pintarArte(o, div) {
    const a = E.assets.get(o.asset); if (!a) return;
    const s = E.view.s, dpr = window.devicePixelRatio || 1, sg = o.sang;
    const totW = (o.w + sg.l + sg.r) * s, totH = (o.h + sg.t + sg.b) * s;
    const res = Math.min(dpr, 4096 / Math.max(totW, totH, 1));
    const geo = [o.w, o.h, o.rot, sg.t, sg.r, sg.b, sg.l, o.modo, a.version].join('|');
    const canvas = div.firstChild;
    canvas.style.width = totW + 'px'; canvas.style.height = totH + 'px';
    if (div._geo === geo && div._s === s) return;
    if (div._geo === geo && div._s !== s && !div._forzar) {           // zoom: estirar ya y redibujar al terminar
        clearTimeout(div._t); div._t = setTimeout(() => { div._forzar = true; pintarArte(o, div); div._forzar = false; }, 140);
        return;
    }
    const L = Math.round(sg.l * s * res), T = Math.round(sg.t * s * res);
    const cw = Math.max(1, Math.round(totW * res)), ch = Math.max(1, Math.round(totH * res));
    const tw = Math.max(1, Math.round(o.w * s * res)), th = Math.max(1, Math.round(o.h * s * res));
    const R = Math.max(0, cw - L - tw), B = Math.max(0, ch - T - th);
    // la página PDF se dibuja más grande que el corte cuando tiene sangrado propio
    const RG = a.kind === 'pdf' ? regionPDF(a) : { x: 0, y: 0, w: a.natW, h: a.natH };
    const tr = a.trim || RG;
    const pagina = Math.max(RG.w / tr.w, RG.h / tr.h);
    const ladoFuente = Math.max(cw, ch) * pagina;
    const src = fuente(a, ladoFuente);
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!src) { ctx.fillStyle = '#f1ece2'; ctx.fillRect(L, T, tw, th); div._geo = null; return; }
    const esc = a.kind === 'pdf' ? src._escala : 1;                               // px de la fuente por punto PDF
    const ox = a.kind === 'pdf' ? RG.x : 0, oy = a.kind === 'pdf' ? RG.y : 0;
    if (o.modo === 'archivo' && a.kind === 'pdf') {                                // sangrado tomado del propio archivo
        const k = (o.rot % 180 ? o.h : o.w) / a.realW, ptPorCm = 1 / (k * PT_CM);
        const sr = desrotar(sg, o.rot);
        const rx = tr.x - sr.l * ptPorCm, ry = tr.y - sr.t * ptPorCm, rw = tr.w + (sr.l + sr.r) * ptPorCm, rh = tr.h + (sr.t + sr.b) * ptPorCm;
        ctx.save(); ctx.translate(cw / 2, ch / 2); ctx.rotate(o.rot * Math.PI / 180);
        const dw = o.rot % 180 ? ch : cw, dh = o.rot % 180 ? cw : ch;
        ctx.drawImage(src, (rx - ox) * esc, (ry - oy) * esc, rw * esc, rh * esc, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
        div._geo = geo; div._s = s; return;
    }
    // corte (trim) con la rotación aplicada
    const tc = document.createElement('canvas'); tc.width = tw; tc.height = th;
    const t = tc.getContext('2d');
    t.imageSmoothingQuality = 'high';
    t.translate(tw / 2, th / 2); t.rotate(o.rot * Math.PI / 180);
    const dw = o.rot % 180 ? th : tw, dh = o.rot % 180 ? tw : th;
    t.drawImage(src, (tr.x - ox) * esc, (tr.y - oy) * esc, tr.w * esc, tr.h * esc, -dw / 2, -dh / 2, dw, dh);
    if (a.mascara && a.kind !== 'raster') {                                      // pieza separada: solo su propio dibujo
        const mk = a.mascara, kx = dw / tr.w, ky = dh / tr.h;
        t.globalCompositeOperation = 'destination-in';
        t.drawImage(mk.canvas, -dw / 2 + (mk.x - tr.x) * kx, -dh / 2 + (mk.y - tr.y) * ky, mk.w * kx, mk.h * ky);
        t.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(tc, L, T);
    // sangrado: estirar el borde o reflejarlo (espejo), por lado
    const pieza = (sx, sy, sw, sh, dx, dy, ddw, ddh, fx, fy) => {
        if (sw <= 0 || sh <= 0 || ddw <= 0 || ddh <= 0) return;
        ctx.save(); ctx.translate(dx + (fx ? ddw : 0), dy + (fy ? ddh : 0)); ctx.scale(fx ? -1 : 1, fy ? -1 : 1);
        ctx.drawImage(tc, sx, sy, sw, sh, 0, 0, ddw, ddh); ctx.restore();
    };
    if (o.modo === 'espejo') {
        const l = Math.min(L, tw), r = Math.min(R, tw), u = Math.min(T, th), b = Math.min(B, th);
        pieza(0, 0, l, th, 0, T, L, th, true, false);                 pieza(tw - r, 0, r, th, L + tw, T, R, th, true, false);
        pieza(0, 0, tw, u, L, 0, tw, T, false, true);                 pieza(0, th - b, tw, b, L, T + th, tw, B, false, true);
        pieza(0, 0, l, u, 0, 0, L, T, true, true);                    pieza(tw - r, 0, r, u, L + tw, 0, R, T, true, true);
        pieza(0, th - b, l, b, 0, T + th, L, B, true, true);          pieza(tw - r, th - b, r, b, L + tw, T + th, R, B, true, true);
    } else {
        pieza(0, 0, 1, th, 0, T, L, th);                              pieza(tw - 1, 0, 1, th, L + tw, T, R, th);
        pieza(0, 0, tw, 1, L, 0, tw, T);                              pieza(0, th - 1, tw, 1, L, T + th, tw, B);
        pieza(0, 0, 1, 1, 0, 0, L, T);                                pieza(tw - 1, 0, 1, 1, L + tw, 0, R, T);
        pieza(0, th - 1, 1, 1, 0, T + th, L, B);                      pieza(tw - 1, th - 1, 1, 1, L + tw, T + th, R, B);
    }
    div._geo = geo; div._s = s;
}

function desrotar(sg, rot) {      // lados del sangrado en pantalla -> lados del archivo sin girar
    let r = { ...sg };
    for (let n = 0; n < (rot / 90) % 4; n++) r = { t: r.r, r: r.b, b: r.l, l: r.t };
    return r;
}

// ---------------------------------------------------------------- render
function dibujar() {
    if (!montado) return;
    const { s, ox, oy } = E.view;
    D.mundo.style.transform = `translate(${ox}px, ${oy}px)`;
    D.hoja.style.width = E.hoja.w * s + 'px'; D.hoja.style.height = E.hoja.h * s + 'px';
    D.hoja.style.backgroundSize = `${s}px ${s}px`;
    D.hoja.classList.toggle('sin-grilla', !E.grilla || s < 4);
    // dibujos
    const vivos = new Set();
    E.objs.forEach((o, i) => {
        if (esLinea(o)) return;
        vivos.add(o.id);
        let div = divs.get(o.id);
        if (!div) { div = document.createElement('div'); div.className = 'ed-obj'; div.dataset.id = o.id; div.append(document.createElement('canvas')); D.objs.append(div); divs.set(o.id, div); }
        const c = caja(o, true);
        div.style.left = c.x * s + 'px'; div.style.top = c.y * s + 'px';
        div.style.width = c.w * s + 'px'; div.style.height = c.h * s + 'px';
        div.style.zIndex = i + 1;
        div.classList.toggle('bloq', !!o.bloq);
        pintarArte(o, div);
    });
    divs.forEach((d, id) => { if (!vivos.has(id)) { d.remove(); divs.delete(id); } });
    // líneas de corte y doblez + marcas de corte
    let l = '';
    E.objs.forEach(o => {
        if (esLinea(o)) {
            const a = `x1="${o.x1 * s}" y1="${o.y1 * s}" x2="${o.x2 * s}" y2="${o.y2 * s}"`;
            l += `<g data-id="${o.id}" class="${E.sel.has(o.id) ? 'sel' : ''}${o.bloq ? ' bloq' : ''}"><line class="ed-l-hit" ${a}/><line class="ed-l ed-l-${o.clase}" ${a}/></g>`;
        } else if (o.marcas) l += marcas(o, s);
    });
    D.lineas.innerHTML = l;
    dibujarUI();
    dibujarReglas();
    D.zoom.textContent = Math.round(s / PX_CM * 100) + ' %';
}
function marcas(o, s) {
    const m = Math.max(o.sang.t, o.sang.r, o.sang.b, o.sang.l) + 0.15, L = 0.5;
    const x1 = o.x, x2 = o.x + o.w, y1 = o.y, y2 = o.y + o.h, p = [];
    [[x1, y1, -1, -1], [x2, y1, 1, -1], [x1, y2, -1, 1], [x2, y2, 1, 1]].forEach(([x, y, dx, dy]) => {
        p.push([x + dx * m, y, x + dx * (m + L), y], [x, y + dy * m, x, y + dy * (m + L)]);
    });
    return p.map(([a, b, c, d]) => `<line class="ed-marca" x1="${a * s}" y1="${b * s}" x2="${c * s}" y2="${d * s}"/>`).join('');
}
function dibujarUI() {
    const s = E.view.s;
    let h = '<defs><pattern id="edRayas" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="rgba(255,237,0,.30)"/><rect width="2.5" height="7" fill="rgba(204,35,38,.55)"/></pattern>'
        + '<pattern id="edRayasMal" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="rgba(204,35,38,.25)"/><rect width="3" height="7" fill="rgba(204,35,38,.9)"/></pattern></defs>';
    const artes = E.objs.filter(o => !esLinea(o));
    const pisa = (A, B) => Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x) > 1e-4 && Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) > 1e-4;
    E.objs.forEach(o => {                                              // zona de sangrado (rayada) y línea de corte del arte
        if (esLinea(o) || !(o.sang.t || o.sang.r || o.sang.b || o.sang.l)) return;
        const t = caja(o, false), f = caja(o, true);
        if (E.verSang) {
            const choca = artes.some(p => p !== o && pisa(f, caja(p, false)));    // el sangrado se mete en otro diseño
            h += `<path class="ed-sangzona${choca ? ' choca' : ''}" fill-rule="evenodd" d="M${f.x * s} ${f.y * s}h${f.w * s}v${f.h * s}h${-f.w * s}Z M${t.x * s} ${t.y * s}v${t.h * s}h${t.w * s}v${-t.h * s}Z"><title>${choca ? 'El sangrado se mete en otro diseño' : 'Zona de sangrado'}</title></path>`;
        }
        h += `<rect class="ed-trim" x="${t.x * s}" y="${t.y * s}" width="${t.w * s}" height="${t.h * s}"/>`;
    });
    const sel = seleccionados();
    sel.forEach(o => {
        if (esLinea(o)) return;
        const c = caja(o, true);
        h += `<rect class="ed-sel" x="${c.x * s}" y="${c.y * s}" width="${c.w * s}" height="${c.h * s}"/>`;
    });
    if (sel.length === 1 && esLinea(sel[0]) && !sel[0].bloq) {
        const o = sel[0];
        h += `<rect class="ed-h" data-h="p1" x="${o.x1 * s - 5}" y="${o.y1 * s - 5}" width="10" height="10"/><rect class="ed-h" data-h="p2" x="${o.x2 * s - 5}" y="${o.y2 * s - 5}" width="10" height="10"/>`;
    } else if (sel.length === 1 && !sel[0].bloq) {
        const c = caja(sel[0], false), x = c.x * s, y = c.y * s, w = c.w * s, hh = c.h * s;
        h += `<rect class="ed-sel ed-sel-trim" x="${x}" y="${y}" width="${w}" height="${hh}"/>`;
        [['nw', x, y], ['n', x + w / 2, y], ['ne', x + w, y], ['e', x + w, y + hh / 2], ['se', x + w, y + hh], ['s', x + w / 2, y + hh], ['sw', x, y + hh], ['w', x, y + hh / 2]]
            .forEach(([k, hx, hy]) => { h += `<rect class="ed-h ed-h-${k}" data-h="${k}" x="${hx - 5}" y="${hy - 5}" width="10" height="10"/>`; });
    } else if (sel.length > 1) {
        const c = unir(sel.map(o => caja(o, true)));
        h += `<rect class="ed-sel ed-sel-grupo" x="${c.x * s}" y="${c.y * s}" width="${c.w * s}" height="${c.h * s}"/>`;
    }
    // guías del imán
    const x0 = -E.view.ox / s, x1 = (D.vista.clientWidth - E.view.ox) / s, y0 = -E.view.oy / s, y1 = (D.vista.clientHeight - E.view.oy) / s;
    E.guias.forEach(g => {
        h += g.eje === 'x' ? `<line class="ed-guia" x1="${g.v * s}" y1="${y0 * s}" x2="${g.v * s}" y2="${y1 * s}"/>` : `<line class="ed-guia" x1="${x0 * s}" y1="${g.v * s}" x2="${x1 * s}" y2="${g.v * s}"/>`;
    });
    D.ui.innerHTML = h;
}
function dibujarReglas() {
    const dpr = window.devicePixelRatio || 1, s = E.view.s;
    const pasos = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
    const menor = pasos.find(p => p * s >= 6) || 100, etiqueta = pasos.find(p => p >= 1 && p * s >= 42) || 100;
    const sel = unir(seleccionados().map(o => caja(o, false)));
    [[D.reglaH, 'x'], [D.reglaV, 'y']].forEach(([cv, eje]) => {
        const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
        cv.width = W * dpr; cv.height = H * dpr;
        const c = cv.getContext('2d'); c.scale(dpr, dpr);
        c.fillStyle = '#fffdf6'; c.fillRect(0, 0, W, H);
        const largo = eje === 'x' ? W : H, o = eje === 'x' ? E.view.ox : E.view.oy, grosor = eje === 'x' ? H : W, total = eje === 'x' ? E.hoja.w : E.hoja.h;
        const a = (p) => o + p * s;
        c.fillStyle = 'rgba(204,35,38,.07)';
        eje === 'x' ? c.fillRect(a(0), 0, total * s, H) : c.fillRect(0, a(0), W, total * s);
        if (sel) { c.fillStyle = 'rgba(255,237,0,.75)'; const p0 = eje === 'x' ? sel.x : sel.y, p1 = eje === 'x' ? sel.w : sel.h; eje === 'x' ? c.fillRect(a(p0), 0, p1 * s, H) : c.fillRect(0, a(p0), W, p1 * s); }
        c.strokeStyle = '#5d5755'; c.fillStyle = '#161414'; c.lineWidth = 1; c.font = '600 10px "DM Sans", system-ui, sans-serif';
        const desde = Math.floor(-o / s / menor) * menor, hasta = (largo - o) / s;
        c.beginPath();
        for (let p = desde; p <= hasta; p += menor) {
            const q = Math.round(a(p)) + 0.5, esEt = Math.abs(p / etiqueta - Math.round(p / etiqueta)) < 1e-6, med = Math.abs(p - Math.round(p)) < 1e-6;
            const t = esEt ? grosor * 0.55 : med ? grosor * 0.35 : grosor * 0.2;
            if (eje === 'x') { c.moveTo(q, H); c.lineTo(q, H - t); } else { c.moveTo(W, q); c.lineTo(W - t, q); }
            if (esEt) {
                const txt = String(Math.round(p * 10) / 10);
                if (eje === 'x') c.fillText(txt, q + 3, 10);
                else { c.save(); c.translate(10, q + 3); c.rotate(-Math.PI / 2); c.textAlign = 'right'; c.fillText(txt, 0, 0); c.restore(); }
            }
        }
        c.stroke();
        c.fillStyle = '#161414'; eje === 'x' ? c.fillRect(0, H - 1, W, 1) : c.fillRect(W - 1, 0, 1, H);
    });
}

// ---------------------------------------------------------------- paneles: capas y propiedades
function capas() {
    if (!E.objs.length) { D.capas.innerHTML = '<div class="ed-vacio">Todavía no hay nada en la hoja. Subí, arrastrá o pegá un archivo.</div>'; return; }
    const etiqueta = o => { if (esLinea(o)) return o.clase === 'corte' ? 'CORTE' : 'DOBLEZ'; const a = E.assets.get(o.asset); return a.kind === 'pdf' ? 'PDF' : a.kind === 'svg' ? 'SVG' : 'IMG'; };
    D.capas.innerHTML = [...E.objs].reverse().map(o => {
        const nombre = esLinea(o) ? (o.clase === 'corte' ? 'Línea de corte' : 'Línea de doblez') : o.nombre;
        return `<div class="ed-capa${E.sel.has(o.id) ? ' sel' : ''}${o.bloq ? ' bloq' : ''}" data-capa="${o.id}">
            <span class="ed-capa-tipo ed-capa-${esLinea(o) ? o.clase : 'arte'}">${etiqueta(o)}</span>
            <span class="ed-capa-nombre" title="${nombre.replace(/"/g, '&quot;')}">${nombre.replace(/</g, '&lt;')}</span>
            <button type="button" data-capa-acc="bloq" title="${o.bloq ? 'Desbloquear' : 'Bloquear'}" aria-label="${o.bloq ? 'Desbloquear' : 'Bloquear'}">${o.bloq ? candadoCerrado : candadoAbierto}</button>
            <button type="button" data-capa-acc="borrar" title="Eliminar" aria-label="Eliminar">×</button></div>`;
    }).join('');
}
const candadoAbierto = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5-.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const candadoCerrado = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

const iconoAlinear = {
    izq: '<path d="M3 2v12M5 4h8v3H5zM5 9h5v3H5z"/>', ch: '<path d="M8 2v12M3 4h10v3H3zM5 9h6v3H5z"/>', der: '<path d="M13 2v12M3 4h8v3H3zM6 9h5v3H6z"/>',
    arr: '<path d="M2 3h12M4 5v8h3V5zM9 5v5h3V5z"/>', cv: '<path d="M2 8h12M4 3v10h3V3zM9 5v6h3V5z"/>', aba: '<path d="M2 13h12M4 3v8h3V3zM9 6v5h3V6z"/>',
};
const botonesAlinear = (titulo) => `<div class="ed-alinear" role="group" aria-label="${titulo}">${Object.entries({ izq: 'Izquierda', ch: 'Centro horizontal', der: 'Derecha', arr: 'Arriba', cv: 'Centro vertical', aba: 'Abajo' })
    .map(([k, t]) => `<button type="button" data-acc="alinear-${k}" title="${t}" aria-label="${t}"><svg viewBox="0 0 16 16">${iconoAlinear[k]}</svg></button>`).join('')}</div>`;

function campo(etq, prop, valor, extra = '') {
    return `<label class="ed-campo"><span>${etq}</span><input type="number" step="0.1" data-p="${prop}" value="${valor == null ? '' : (Math.round(valor * 1000) / 1000)}" ${extra}></label>`;
}
function props() {
    const sel = seleccionados(), P = D.props;
    if (P.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') { valoresProps(); return; }
    let h = '';
    if (!sel.length) {
        const f = FORMATOS.findIndex(([, w, hh]) => w === E.hoja.w && hh === E.hoja.h);
        h += `<h3>Hoja</h3>
            <label class="ed-campo ed-campo-full"><span>Formato</span><select data-p="formato">${FORMATOS.map(([n], i) => `<option value="${i}"${i === f ? ' selected' : ''}>${n}</option>`).join('')}<option value="otro"${f < 0 ? ' selected' : ''}>Otra medida</option></select></label>
            <div class="ed-fila">${campo('Ancho (cm)', 'hw', E.hoja.w, 'min="1"')}${campo('Alto (cm)', 'hh', E.hoja.h, 'min="1"')}</div>
            <h3>Cómo se usa</h3>
            <ul class="ed-atajos">
                <li><b>Subí</b> PDF, AI, SVG, JPG o PNG. Los PDF y AI entran a tamaño real y se ven nítidos a cualquier zoom.</li>
                <li><b>Arrastrá</b> para mover: se pega a los bordes, centros y sangrados de la hoja y de los otros objetos.</li>
                <li><b>Líneas de corte y doblez:</b> elegí la herramienta y arrastrá sobre la hoja. Se pegan a los bordes de los diseños.</li>
                <li><b>Sangrado:</b> seleccioná un diseño y cargá cuánto sangrado querés de cada lado.</li>
            </ul>
            <h3>Atajos</h3>
            <dl class="ed-teclas">
                <dt>V · H · C · D</dt><dd>Seleccionar · mano · línea de corte · doblez</dd>
                <dt>Espacio</dt><dd>Mano mientras lo tenés apretado</dd>
                <dt>Ctrl C · X · V</dt><dd>Copiar · cortar · pegar</dd>
                <dt>Ctrl Mayús V</dt><dd>Pegar en el mismo lugar</dd>
                <dt>Alt + arrastrar</dt><dd>Duplicar arrastrando</dd>
                <dt>Ctrl D</dt><dd>Duplicar (repite el último desplazamiento)</dd>
                <dt>Flechas</dt><dd>Mover 0,1 cm (con Mayús, 1 cm)</dd>
                <dt>R</dt><dd>Girar 90°</dd>
                <dt>Ctrl Mayús G</dt><dd>Separar los elementos de una plancha</dd>
                <dt>Ctrl Z · Ctrl Mayús Z</dt><dd>Deshacer · rehacer</dd>
                <dt>Ctrl 0 · Ctrl 1</dt><dd>Ver la hoja entera · tamaño real</dd>
                <dt>Ctrl + rueda</dt><dd>Zoom donde está el cursor</dd>
                <dt>Supr</dt><dd>Borrar</dd>
            </dl>`;
    } else if (sel.length === 1 && esLinea(sel[0])) {
        const o = sel[0], largo = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
        h += `<h3>Línea</h3>
            <div class="ed-seg" role="group" aria-label="Tipo de línea"><button type="button" data-acc="clase-corte" class="${o.clase === 'corte' ? 'on' : ''}">Corte</button><button type="button" data-acc="clase-doblez" class="${o.clase === 'doblez' ? 'on' : ''}">Doblez</button></div>
            <div class="ed-fila">${campo('X inicio', 'x1', o.x1)}${campo('Y inicio', 'y1', o.y1)}</div>
            <div class="ed-fila">${campo('X final', 'x2', o.x2)}${campo('Y final', 'y2', o.y2)}</div>
            <p class="ed-dato">Largo: <b data-v="largo">${fmt(largo)} cm</b></p>
            <button type="button" class="ed-boton" data-acc="extender">Extender de borde a borde de la hoja</button>
            <h3>Acciones</h3>
            <div class="ed-botones"><button type="button" class="ed-boton" data-acc="duplicar">Duplicar</button><button type="button" class="ed-boton" data-acc="bloquear">${o.bloq ? 'Desbloquear' : 'Bloquear'}</button><button type="button" class="ed-boton peligro" data-acc="borrar">Eliminar</button></div>`;
    } else {
        const artes = sel.filter(o => !esLinea(o));
        if (sel.length === 1) {
            const o = sel[0], a = E.assets.get(o.asset);
            const tipo = a.kind === 'pdf' ? 'PDF vectorial' : a.kind === 'svg' ? 'SVG vectorial' : 'Imagen';
            h += `<h3>Diseño</h3><p class="ed-nombre" title="${o.nombre.replace(/"/g, '&quot;')}">${o.nombre.replace(/</g, '&lt;')}</p><p class="ed-dato"><span class="ed-chip">${tipo}</span> <span data-v="ppp">${textoPPP(o)}</span></p>
                <div class="ed-fila">${campo('X (cm)', 'x', o.x)}${campo('Y (cm)', 'y', o.y)}</div>
                <div class="ed-fila">${campo('Ancho (cm)', 'w', o.w, 'min="0.1"')}${campo('Alto (cm)', 'h', o.h, 'min="0.1"')}</div>
                <label class="ed-check"><input type="checkbox" data-p="proporcion"${E.proporcion ? ' checked' : ''}> Mantener proporción</label>
                <div class="ed-botones"><button type="button" class="ed-boton" data-acc="rotar">Girar 90°</button><button type="button" class="ed-boton" data-acc="real">Tamaño real</button></div>
                <button type="button" class="ed-boton ed-boton-separar" data-acc="separar" title="Ctrl+Mayús+G">Separar elementos</button>
                <p class="ed-ayuda">Si el archivo es una plancha con varios diseños (o uno solo con hoja vacía alrededor), cada dibujo queda suelto y a su tamaño.</p>`;
        } else {
            h += `<h3>${sel.length} objetos seleccionados</h3>`;
            if (artes.length) h += `<button type="button" class="ed-boton ed-boton-separar" data-acc="separar" title="Ctrl+Mayús+G">Separar elementos</button>`;
        }
        if (artes.length) {
            const igual = k => artes.every(o => o.sang[k] === artes[0].sang[k]) ? artes[0].sang[k] : null;
            const modo = artes.every(o => o.modo === artes[0].modo) ? artes[0].modo : '';
            h += `<h3>Sangrado</h3>
                <div class="ed-sang">
                    <div class="ed-sang-t">${campo('Arriba', 's-t', igual('t'), 'min="0"')}</div>
                    <div class="ed-sang-l">${campo('Izquierda', 's-l', igual('l'), 'min="0"')}</div>
                    <div class="ed-sang-c" aria-hidden="true"><span></span></div>
                    <div class="ed-sang-r">${campo('Derecha', 's-r', igual('r'), 'min="0"')}</div>
                    <div class="ed-sang-b">${campo('Abajo', 's-b', igual('b'), 'min="0"')}</div>
                </div>
                <label class="ed-check"><input type="checkbox" data-p="sangIgual"${E.sangIgual ? ' checked' : ''}> Igual en los 4 lados</label>
                <div class="ed-botones ed-botones-chicos"><button type="button" class="ed-boton" data-acc="sang-0">Sin sangrado</button><button type="button" class="ed-boton" data-acc="sang-3">3 mm</button><button type="button" class="ed-boton" data-acc="sang-5">5 mm</button></div>
                <label class="ed-campo ed-campo-full"><span>Cómo se rellena</span><select data-p="modo"><option value="estirar"${modo === 'estirar' ? ' selected' : ''}>Estirar el borde</option><option value="espejo"${modo === 'espejo' ? ' selected' : ''}>Espejo del borde</option>${artes.every(o => E.assets.get(o.asset).tieneSangrado) ? `<option value="archivo"${modo === 'archivo' ? ' selected' : ''}>El que trae el archivo</option>` : ''}${modo ? '' : '<option value="" selected>Mezclado</option>'}</select></label>
                <label class="ed-check"><input type="checkbox" data-p="marcas"${artes.every(o => o.marcas) ? ' checked' : ''}> Marcas de corte en las esquinas</label>`;
        }
        h += `<h3>${sel.length === 1 ? 'Alinear con la hoja' : 'Alinear entre sí'}</h3>${botonesAlinear('Alinear')}
            <h3>Acciones</h3>
            <div class="ed-botones"><button type="button" class="ed-boton" data-acc="duplicar">Duplicar</button><button type="button" class="ed-boton" data-acc="adelante">Traer adelante</button><button type="button" class="ed-boton" data-acc="atras">Enviar atrás</button><button type="button" class="ed-boton" data-acc="bloquear">${sel.every(o => o.bloq) ? 'Desbloquear' : 'Bloquear'}</button><button type="button" class="ed-boton peligro" data-acc="borrar">Eliminar</button></div>`;
    }
    P.innerHTML = h;
}
function textoPPP(o) {
    const a = E.assets.get(o.asset);
    if (a.kind !== 'raster') return 'Se imprime nítido a cualquier tamaño';
    const anchoReal = o.rot % 180 ? o.h : o.w, ppp = Math.round(a.natW / (anchoReal / 2.54));
    return ppp < 150 ? `<b class="ed-mal">${ppp} ppp: puede salir pixelado</b>` : `${ppp} ppp`;
}
function valoresProps() {         // actualiza números sin reconstruir el panel (mientras arrastrás)
    const sel = seleccionados(); if (sel.length !== 1) return;
    const o = sel[0];
    D.props.querySelectorAll('input[data-p]').forEach(i => {
        if (i === document.activeElement) return;
        const k = i.dataset.p;
        if (k in o && typeof o[k] === 'number') i.value = Math.round(o[k] * 1000) / 1000;
        else if (k.startsWith('s-') && o.sang) i.value = o.sang[k.slice(2)];
    });
    const l = D.props.querySelector('[data-v="largo"]'); if (l && esLinea(o)) l.textContent = fmt(Math.hypot(o.x2 - o.x1, o.y2 - o.y1)) + ' cm';
    const p = D.props.querySelector('[data-v="ppp"]'); if (p && !esLinea(o)) p.innerHTML = textoPPP(o);
}
function estado(cm) {
    const sel = seleccionados(), partes = [];
    if (cm) partes.push(`X ${fmt(cm.x)} · Y ${fmt(cm.y)} cm`);
    if (sel.length) { const c = unir(sel.map(o => caja(o, false))); partes.push(sel.length === 1 && esLinea(sel[0]) ? `Línea de ${fmt(Math.hypot(sel[0].x2 - sel[0].x1, sel[0].y2 - sel[0].y1))} cm` : `Selección ${fmt(c.w)} × ${fmt(c.h)} cm`); }
    const ayuda = { sel: 'Clic para elegir · Mayús+clic suma · arrastrá en vacío para elegir varios', mano: 'Arrastrá para moverte por la hoja', corte: 'Arrastrá para dibujar una línea de corte · Mayús la deja recta o a 45°', doblez: 'Arrastrá para dibujar una línea de doblez · Mayús la deja recta o a 45°' };
    partes.push(ayuda[E.espacio ? 'mano' : E.tool]);
    D.estado.textContent = partes.join('   ·   ');
}
function herramienta(t) {
    E.tool = t;
    D.barra.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('activo', b.dataset.tool === t));
    D.vista.dataset.tool = t;
    estado();
}
function todo() { dibujar(); capas(); props(); estado(); D.btnDeshacer.disabled = !E.hist.length; D.btnRehacer.disabled = !E.fut.length; }

// ---------------------------------------------------------------- imán (snap)
function objetivos(excluir) {
    const xs = [0, E.hoja.w / 2, E.hoja.w], ys = [0, E.hoja.h / 2, E.hoja.h];
    if (E.snapObj) E.objs.forEach(o => {
        if (excluir.has(o.id)) return;
        if (esLinea(o)) {
            xs.push(o.x1, o.x2); ys.push(o.y1, o.y2);
        } else {
            xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h);
            if (o.sang.l) xs.push(o.x - o.sang.l); if (o.sang.r) xs.push(o.x + o.w + o.sang.r);
            if (o.sang.t) ys.push(o.y - o.sang.t); if (o.sang.b) ys.push(o.y + o.h + o.sang.b);
        }
    });
    return { xs, ys };
}
function iman(valores, metas, grilla) {   // devuelve {d, v} con el desplazamiento más corto, o null
    const lim = SNAP_PX / E.view.s;
    let mejor = null;
    valores.forEach(v => metas.forEach(m => { const d = m - v; if (Math.abs(d) <= lim && (!mejor || Math.abs(d) < Math.abs(mejor.d))) mejor = { d, v: m }; }));
    if (!mejor && grilla && E.snapGrid) { const v = valores[0], m = Math.round(v * 2) / 2; mejor = { d: m - v, v: null }; }
    return mejor;
}
function imanPunto(p, excluir) {
    const { xs, ys } = objetivos(excluir);
    const ix = iman([p.x], xs, true), iy = iman([p.y], ys, true);
    E.guias = [];
    const r = { x: p.x, y: p.y };
    if (ix) { r.x += ix.d; if (ix.v != null) E.guias.push({ eje: 'x', v: ix.v }); }
    if (iy) { r.y += iy.d; if (iy.v != null) E.guias.push({ eje: 'y', v: iy.v }); }
    return r;
}

// ---------------------------------------------------------------- acciones
function duplicarObjs(lista, dx, dy) {
    const copias = lista.map(o => {
        const c = clonar(o); c.id = E.nextId++; c.bloq = false;
        if (esLinea(c)) { c.x1 += dx; c.x2 += dx; c.y1 += dy; c.y2 += dy; } else { c.x += dx; c.y += dy; }
        return c;
    });
    E.objs.push(...copias);
    E.sel = new Set(copias.map(c => c.id));
    return copias;
}
function duplicar() {
    const sel = seleccionados(); if (!sel.length) return;
    const u = E.ultimoDup;
    let d = u && u.ids.length === E.sel.size && u.ids.every(id => E.sel.has(id)) ? u : null;
    if (!d) {                                   // primera vez: pegado a la derecha; si no entra, abajo
        const c = unir(sel.map(o => caja(o, true)));
        d = c.x + c.w * 2 <= E.hoja.w + 1e-6 ? { dx: c.w, dy: 0 } : { dx: 0, dy: c.h };
    }
    guardar(); const copias = duplicarObjs(sel, d.dx, d.dy); E.ultimoDup = { dx: d.dx, dy: d.dy, ids: copias.map(c => c.id) }; todo();
}
function copiar(cortar) {
    const sel = seleccionados(); if (!sel.length) return;
    E.clip = clonar(sel); E.pegadas = 0;
    if (cortar) { guardar(); E.objs = E.objs.filter(o => !E.sel.has(o.id)); E.sel.clear(); todo(); aviso(`Cortaste ${sel.length === 1 ? '1 objeto' : sel.length + ' objetos'}.`); }
    else aviso(`Copiaste ${sel.length === 1 ? '1 objeto' : sel.length + ' objetos'}. Pegalo con Ctrl+V.`);
}
function pegar(enLugar) {
    if (!E.clip || !E.clip.length) { aviso('No hay nada copiado. Seleccioná algo y apretá Ctrl+C.'); return; }
    guardar();
    E.pegadas = enLugar ? E.pegadas : E.pegadas + 1;
    const d = enLugar ? 0 : 0.5 * E.pegadas;
    const copias = E.clip.map(o => { const c = clonar(o); c.id = E.nextId++; return c; });
    copias.forEach(c => { if (esLinea(c)) { c.x1 += d; c.x2 += d; c.y1 += d; c.y2 += d; } else { c.x += d; c.y += d; } });
    E.objs.push(...copias); E.sel = new Set(copias.map(c => c.id)); todo();
}
function borrar() {
    if (!E.sel.size) return;
    guardar(); E.objs = E.objs.filter(o => !E.sel.has(o.id)); E.sel.clear(); todo();
}
function mover(dx, dy) {
    const sel = seleccionados().filter(o => !o.bloq); if (!sel.length) return;
    guardar();
    sel.forEach(o => { if (esLinea(o)) { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; } else { o.x += dx; o.y += dy; } });
    todo();
}
function rotar() {
    const sel = seleccionados().filter(o => !esLinea(o) && !o.bloq); if (!sel.length) return;
    guardar();
    sel.forEach(o => {
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        [o.w, o.h] = [o.h, o.w]; o.x = cx - o.w / 2; o.y = cy - o.h / 2;
        o.rot = (o.rot + 90) % 360;
        const s = o.sang; o.sang = { t: s.l, r: s.t, b: s.r, l: s.b };   // el sangrado gira con el diseño
    });
    todo();
}
function tamanoReal() {
    const o = seleccionados()[0]; if (!o || esLinea(o)) return;
    const a = E.assets.get(o.asset);
    guardar();
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    [o.w, o.h] = o.rot % 180 ? [a.realH, a.realW] : [a.realW, a.realH];
    o.x = cx - o.w / 2; o.y = cy - o.h / 2; todo();
}
function alinear(k) {
    const sel = seleccionados().filter(o => !o.bloq); if (!sel.length) return;
    const ref = sel.length === 1 ? { x: 0, y: 0, w: E.hoja.w, h: E.hoja.h } : unir(sel.map(o => caja(o, false)));
    guardar();
    sel.forEach(o => {
        const c = caja(o, false); let dx = 0, dy = 0;
        if (k === 'izq') dx = ref.x - c.x; if (k === 'der') dx = ref.x + ref.w - (c.x + c.w); if (k === 'ch') dx = ref.x + ref.w / 2 - (c.x + c.w / 2);
        if (k === 'arr') dy = ref.y - c.y; if (k === 'aba') dy = ref.y + ref.h - (c.y + c.h); if (k === 'cv') dy = ref.y + ref.h / 2 - (c.y + c.h / 2);
        if (esLinea(o)) { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; } else { o.x += dx; o.y += dy; }
    });
    todo();
}
function orden(delta) {
    const ids = E.sel; if (!ids.size) return;
    guardar();
    const arr = E.objs;
    if (delta > 0) { for (let i = arr.length - 2; i >= 0; i--) if (ids.has(arr[i].id) && !ids.has(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; }
    else { for (let i = 1; i < arr.length; i++) if (ids.has(arr[i].id) && !ids.has(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]; }
    todo();
}
function bloquear() {
    const sel = seleccionados(); if (!sel.length) return;
    guardar(); const v = !sel.every(o => o.bloq); sel.forEach(o => o.bloq = v); todo();
}
function ponerSangrado(lado, v) {
    const artes = seleccionados().filter(o => !esLinea(o)); if (!artes.length || v == null || v < 0) return;
    guardar();
    artes.forEach(o => { if (E.sangIgual || lado === '*') o.sang = { t: v, r: v, b: v, l: v }; else o.sang[lado] = v; });
    todo();
}
function hoja(w, h) {
    if (!(w > 0 && h > 0)) return;
    guardar(); E.hoja = { w, h }; ajustar(); todo();
}

function accion(acc) {
    if (acc.startsWith('alinear-')) return alinear(acc.slice(8));
    if (acc.startsWith('sang-')) return ponerSangrado('*', { 'sang-0': 0, 'sang-3': 0.3, 'sang-5': 0.5 }[acc]);
    if (acc.startsWith('clase-')) { const o = seleccionados()[0]; if (o && esLinea(o)) { guardar(); o.clase = acc.slice(6); todo(); } return; }
    ({
        duplicar, borrar, rotar, real: tamanoReal, bloquear, separar,
        adelante: () => orden(1), atras: () => orden(-1),
        extender: () => {
            const o = seleccionados()[0]; if (!o || !esLinea(o)) return;
            const horiz = Math.abs(o.y2 - o.y1) <= Math.abs(o.x2 - o.x1);
            guardar();
            if (horiz) { const y = (o.y1 + o.y2) / 2; Object.assign(o, { x1: 0, x2: E.hoja.w, y1: y, y2: y }); }
            else { const x = (o.x1 + o.x2) / 2; Object.assign(o, { y1: 0, y2: E.hoja.h, x1: x, x2: x }); }
            todo();
        },
        deshacer, rehacer, copiar: () => copiar(false), pegar: () => pegar(false),
        ajustar: () => { ajustar(); dibujar(); }, real100: () => zoomEn(PX_CM),
        'zoom-mas': () => zoomEn(E.view.s * 1.25), 'zoom-menos': () => zoomEn(E.view.s / 1.25),
        vaciar: () => { if (!E.objs.length) return; if (confirm('¿Borrar todo lo que hay en la hoja?')) { guardar(); E.objs = []; E.sel.clear(); todo(); } },
    }[acc] || (() => {}))();
}
function cambioProp(input) {
    const k = input.dataset.p;
    if (k === 'proporcion') { E.proporcion = input.checked; return; }
    if (k === 'sangIgual') { E.sangIgual = input.checked; return; }
    if (k === 'formato') {
        if (input.value === 'otro') { props(); D.props.querySelector('[data-p="hw"]')?.focus(); return; }
        const [, w, h] = FORMATOS[+input.value]; return hoja(w, h);
    }
    if (k === 'hw' || k === 'hh') { const v = num(input.value); if (v > 0) hoja(k === 'hw' ? v : E.hoja.w, k === 'hh' ? v : E.hoja.h); return; }
    const sel = seleccionados();
    if (k === 'modo') {
        if (!input.value) return; guardar();
        sel.forEach(o => {
            if (esLinea(o)) return;
            const a = E.assets.get(o.asset);
            if (input.value === 'archivo' && !a.tieneSangrado) return;
            if (input.value === 'archivo' && !(o.sang.t || o.sang.r || o.sang.b || o.sang.l)) { const k = (o.rot % 180 ? o.h : o.w) / a.realW, f = a.sangArchivo; let sg = { t: f.t * k, r: f.r * k, b: f.b * k, l: f.l * k }; for (let n = 0; n < o.rot / 90; n++) sg = { t: sg.l, r: sg.t, b: sg.r, l: sg.b }; o.sang = sg; }
            o.modo = input.value;
        });
        return todo();
    }
    if (k === 'marcas') { guardar(); sel.forEach(o => { if (!esLinea(o)) o.marcas = input.checked; }); return todo(); }
    const v = num(input.value); if (v == null) return;
    if (k.startsWith('s-')) return ponerSangrado(k.slice(2), Math.max(0, v));
    const o = sel[0]; if (!o) return;
    guardar();
    if (esLinea(o)) o[k] = v;
    else if (k === 'w' || k === 'h') {
        const val = Math.max(0.1, v), ratio = o.w / o.h;
        if (k === 'w') { o.w = val; if (E.proporcion) o.h = val / ratio; } else { o.h = val; if (E.proporcion) o.w = val * ratio; }
    } else o[k] = v;
    todo();
}

// ---------------------------------------------------------------- puntero: mover, escalar, líneas, selección por área, mano
function alApretar(e) {
    if (e.pointerType === 'mouse' && e.button === 2) return;
    if (e.target.closest('.ed-toast')) return;                  // el botón del aviso no es la hoja
    D.vista.focus({ preventScroll: true });
    const p = aCm(e);
    const panear = e.button === 1 || E.tool === 'mano' || E.espacio;
    D.vista.setPointerCapture(e.pointerId);
    if (panear) { E.drag = { tipo: 'pan', sx: e.clientX, sy: e.clientY, ox: E.view.ox, oy: E.view.oy }; D.vista.classList.add('paneando'); return; }
    if (e.button !== 0) return;
    const asa = e.target.closest('[data-h]');
    if (asa) {
        const o = seleccionados()[0];
        E.drag = { tipo: asa.dataset.h === 'p1' || asa.dataset.h === 'p2' ? 'punto' : 'escala', h: asa.dataset.h, o, orig: clonar(o), antes: foto(), cambio: false };
        return;
    }
    if (E.tool === 'corte' || E.tool === 'doblez') {
        const q = imanPunto(p, new Set());
        const o = { id: E.nextId++, tipo: 'linea', clase: E.tool, x1: q.x, y1: q.y, x2: q.x, y2: q.y, bloq: false };
        E.drag = { tipo: 'linea', o, antes: foto() };
        E.objs.push(o); E.sel = new Set([o.id]); dibujar();
        return;
    }
    const t = e.target.closest('[data-id]');
    const o = t && porId(+t.dataset.id);
    if (o && !o.bloq) {
        if (e.shiftKey) {
            if (E.sel.has(o.id)) { E.sel.delete(o.id); todo(); return; }
            E.sel.add(o.id);
        } else if (!E.sel.has(o.id)) E.sel = new Set([o.id]);
        const antes = foto();
        if (e.altKey) duplicarObjs(seleccionados(), 0, 0);
        const sel = seleccionados().filter(x => !x.bloq);
        E.drag = { tipo: 'mover', p0: p, antes, dup: e.altKey, clic: e.shiftKey ? null : o.id, orig: new Map(sel.map(x => [x.id, clonar(x)])), trim: unir(sel.map(x => caja(x, false))), out: unir(sel.map(x => caja(x, true))), cambio: false };
        todo();
        return;
    }
    if (!e.shiftKey) E.sel.clear();
    E.drag = { tipo: 'area', p0: p, base: new Set(E.sel) };
    todo();
}
function alMover(e) {
    const p = aCm(e);
    const d = E.drag;
    if (!d) { estado(p); return; }
    if (d.tipo === 'pan') { E.view.ox = d.ox + e.clientX - d.sx; E.view.oy = d.oy + e.clientY - d.sy; E.ajustado = false; dibujar(); return; }
    if (d.tipo === 'mover') {
        let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const { xs, ys } = objetivos(new Set(d.orig.keys()));
        const T = d.trim, O = d.out;
        const ix = iman([T.x + dx, T.x + T.w / 2 + dx, T.x + T.w + dx, O.x + dx, O.x + O.w + dx], xs, false) || (E.snapGrid ? { d: Math.round((T.x + dx) * 2) / 2 - (T.x + dx), v: null } : null);
        const iy = iman([T.y + dy, T.y + T.h / 2 + dy, T.y + T.h + dy, O.y + dy, O.y + O.h + dy], ys, false) || (E.snapGrid ? { d: Math.round((T.y + dy) * 2) / 2 - (T.y + dy), v: null } : null);
        E.guias = [];
        if (ix && !(e.shiftKey && dx === 0)) { dx += ix.d; if (ix.v != null) E.guias.push({ eje: 'x', v: ix.v }); }
        if (iy && !(e.shiftKey && dy === 0)) { dy += iy.d; if (iy.v != null) E.guias.push({ eje: 'y', v: iy.v }); }
        d.dx = dx; d.dy = dy;
        if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) d.cambio = true;
        d.orig.forEach((o0, id) => {
            const o = porId(id);
            if (esLinea(o)) { o.x1 = o0.x1 + dx; o.x2 = o0.x2 + dx; o.y1 = o0.y1 + dy; o.y2 = o0.y2 + dy; } else { o.x = o0.x + dx; o.y = o0.y + dy; }
        });
        dibujar(); valoresProps(); estado(p); return;
    }
    if (d.tipo === 'escala') {
        const o = d.o, o0 = d.orig, h = d.h, sueltos = new Set([o.id]);
        const { xs, ys } = objetivos(sueltos);
        let x1 = o0.x, y1 = o0.y, x2 = o0.x + o0.w, y2 = o0.y + o0.h;
        E.guias = [];
        const pegar = (v, metas, eje) => { const m = iman([v], metas, true); if (!m) return v; if (m.v != null) E.guias.push({ eje, v: m.v }); return v + m.d; };
        if (h.includes('w')) x1 = Math.min(pegar(p.x, xs, 'x'), x2 - 0.1);
        if (h.includes('e')) x2 = Math.max(pegar(p.x, xs, 'x'), x1 + 0.1);
        if (h.includes('n')) y1 = Math.min(pegar(p.y, ys, 'y'), y2 - 0.1);
        if (h.includes('s')) y2 = Math.max(pegar(p.y, ys, 'y'), y1 + 0.1);
        const prop = (E.proporcion !== e.shiftKey) && h.length === 2;
        if (prop) {
            const k = Math.max((x2 - x1) / o0.w, (y2 - y1) / o0.h), w = o0.w * k, hh = o0.h * k;
            if (h.includes('w')) x1 = x2 - w; else x2 = x1 + w;
            if (h.includes('n')) y1 = y2 - hh; else y2 = y1 + hh;
        }
        Object.assign(o, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }); d.cambio = true;
        dibujar(); valoresProps(); estado(p); return;
    }
    if (d.tipo === 'linea' || d.tipo === 'punto') {
        const o = d.o, fijo = d.tipo === 'linea' ? { x: o.x1, y: o.y1 } : d.h === 'p1' ? { x: o.x2, y: o.y2 } : { x: o.x1, y: o.y1 };
        let q = imanPunto(p, new Set([o.id]));
        const dx = q.x - fijo.x, dy = q.y - fijo.y, ang = Math.atan2(dy, dx), largo = Math.hypot(dx, dy);
        const paso = e.shiftKey ? Math.PI / 4 : Math.PI / 2;
        const redondo = Math.round(ang / paso) * paso;
        if (e.shiftKey || Math.abs(ang - redondo) < 3 * Math.PI / 180) {       // casi recta: la endereza sola
            const nx = Math.abs(Math.cos(redondo)) < 1e-9 ? 0 : Math.cos(redondo), ny = Math.abs(Math.sin(redondo)) < 1e-9 ? 0 : Math.sin(redondo);
            q = nx === 0 ? { x: fijo.x, y: q.y } : ny === 0 ? { x: q.x, y: fijo.y } : { x: fijo.x + nx * largo, y: fijo.y + ny * largo };
            E.guias = E.guias.filter(g => (nx === 0 ? g.eje === 'y' : ny === 0 ? g.eje === 'x' : false));
        }
        if (d.tipo === 'linea' || d.h === 'p2') { o.x2 = q.x; o.y2 = q.y; } else { o.x1 = q.x; o.y1 = q.y; }
        d.cambio = true;
        dibujar(); valoresProps(); estado(p); return;
    }
    if (d.tipo === 'area') {
        const x = Math.min(d.p0.x, p.x), y = Math.min(d.p0.y, p.y), w = Math.abs(p.x - d.p0.x), h = Math.abs(p.y - d.p0.y);
        const s = E.view.s;
        Object.assign(D.area.style, { left: E.view.ox + x * s + 'px', top: E.view.oy + y * s + 'px', width: w * s + 'px', height: h * s + 'px' });
        D.area.hidden = false;
        E.sel = new Set(d.base);
        E.objs.forEach(o => { if (o.bloq) return; const c = caja(o, true); if (c.x <= x + w && c.x + c.w >= x && c.y <= y + h && c.y + c.h >= y) E.sel.add(o.id); });
        dibujar(); estado(p);
    }
}
function alSoltar(e) {
    const d = E.drag; E.drag = null; E.guias = [];
    D.vista.classList.remove('paneando'); D.area.hidden = true;
    if (!d) return;
    try { D.vista.releasePointerCapture(e.pointerId); } catch (_) { }
    if (d.tipo === 'mover') {
        if (d.cambio) { guardar(d.antes); if (d.dup) E.ultimoDup = { dx: d.dx, dy: d.dy, ids: [...E.sel] }; }
        else if (d.dup) { E.objs = E.objs.filter(o => !E.sel.has(o.id)); E.sel = new Set(); }
        else if (d.clic && E.sel.size > 1) E.sel = new Set([d.clic]);     // clic sin arrastrar dentro de un grupo: queda solo ese
    } else if (d.tipo === 'escala' || d.tipo === 'punto') { if (d.cambio) guardar(d.antes); }
    else if (d.tipo === 'linea') {
        const o = d.o;
        if (Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 0.1) { E.objs = E.objs.filter(x => x !== o); E.sel.clear(); }
        else guardar(d.antes);
    }
    todo();
}

// ---------------------------------------------------------------- teclado y portapapeles
function teclado(e) {
    if (!activo()) return;
    const t = e.target, escribiendo = t.closest && t.closest('input, select, textarea, [contenteditable]');
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (escribiendo) { if (e.key === 'Escape') t.blur(); return; }
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? rehacer() : deshacer(); return; }
    if (mod && k === 'y') { e.preventDefault(); rehacer(); return; }
    if (mod && k === 'c') { copiar(false); return; }
    if (mod && k === 'x') { e.preventDefault(); copiar(true); return; }
    if (mod && k === 'v') { E.esperaPegar = { enLugar: e.shiftKey }; setTimeout(() => { if (E.esperaPegar) { const en = E.esperaPegar.enLugar; E.esperaPegar = null; pegar(en); } }, 60); return; }
    if (mod && k === 'f') { e.preventDefault(); pegar(true); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicar(); return; }
    if (mod && e.shiftKey && k === 'g') { e.preventDefault(); separar(); return; }
    if (mod && k === 'a') { e.preventDefault(); E.sel = new Set(E.objs.filter(o => !o.bloq).map(o => o.id)); todo(); return; }
    if (mod && (k === '0')) { e.preventDefault(); ajustar(); dibujar(); return; }
    if (mod && (k === '1')) { e.preventDefault(); zoomEn(PX_CM); return; }
    if (mod && (k === '+' || k === '=')) { e.preventDefault(); zoomEn(E.view.s * 1.25); return; }
    if (mod && k === '-') { e.preventDefault(); zoomEn(E.view.s / 1.25); return; }
    if (mod && e.key === ']') { e.preventDefault(); orden(1); return; }
    if (mod && e.key === '[') { e.preventDefault(); orden(-1); return; }
    if (mod) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); borrar(); return; }
    if (e.key.startsWith('Arrow')) {
        if (!E.sel.size) return;
        e.preventDefault(); const n = e.shiftKey ? NUDGE_GRANDE : NUDGE;
        mover(e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0); return;
    }
    if (e.key === ' ') { e.preventDefault(); if (!E.espacio) { E.espacio = true; D.vista.classList.add('modo-mano'); estado(); } return; }
    if (e.key === 'Escape') { if (E.tool !== 'sel') herramienta('sel'); else { E.sel.clear(); todo(); } return; }
    if (k === 'v') herramienta('sel'); else if (k === 'h') herramienta('mano'); else if (k === 'c') herramienta('corte'); else if (k === 'd') herramienta('doblez'); else if (k === 'r') rotar();
}
function alPegar(e) {
    if (!activo()) return;
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
    const archivos = [...(e.clipboardData?.files || [])];
    const enLugar = E.esperaPegar?.enLugar; E.esperaPegar = null;
    e.preventDefault();
    if (archivos.length) importar(archivos); else pegar(!!enLugar);
}

// ---------------------------------------------------------------- montaje
function montar() {
    D = {
        vista: $('edVista'), mundo: $('edMundo'), hoja: $('edHoja'), objs: $('edObjs'), lineas: $('edLineas'), ui: $('edUI'), area: $('edArea'),
        reglaH: $('edReglaH'), reglaV: $('edReglaV'), capas: $('edCapas'), props: $('edProps'), estado: $('edEstado'), toast: $('edToast'),
        barra: $('edBarra'), zoom: $('edZoom'), btnDeshacer: $('edDeshacer'), btnRehacer: $('edRehacer'), archivo: $('edArchivo'),
    };
    const v = D.vista;
    v.addEventListener('pointerdown', alApretar);
    v.addEventListener('pointermove', alMover);
    v.addEventListener('pointerup', alSoltar);
    v.addEventListener('pointercancel', alSoltar);
    v.addEventListener('pointerleave', () => { if (!E.drag) estado(); });
    v.addEventListener('wheel', e => {
        e.preventDefault();
        const f = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        if (e.ctrlKey || e.metaKey) { const p = aCm(e); zoomEn(E.view.s * Math.exp(-e.deltaY * f * 0.0018), p.sx, p.sy); }
        else { E.view.ox -= (e.shiftKey ? e.deltaY : e.deltaX) * f; E.view.oy -= (e.shiftKey ? 0 : e.deltaY) * f; E.ajustado = false; dibujar(); }
    }, { passive: false });
    v.addEventListener('dblclick', e => { if (!e.target.closest('[data-id]') && E.tool === 'sel') { ajustar(); dibujar(); } });
    v.addEventListener('contextmenu', e => e.preventDefault());
    // soltar archivos
    v.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); v.classList.add('soltando'); } });
    v.addEventListener('dragleave', e => { if (e.target === v) v.classList.remove('soltando'); });
    v.addEventListener('drop', e => { e.preventDefault(); v.classList.remove('soltando'); if (e.dataTransfer.files.length) importar([...e.dataTransfer.files]); });
    D.archivo.addEventListener('change', () => { importar([...D.archivo.files]); D.archivo.value = ''; });
    document.addEventListener('keydown', teclado);
    document.addEventListener('keyup', e => { if (e.key === ' ' && E.espacio) { E.espacio = false; D.vista.classList.remove('modo-mano'); estado(); } });
    document.addEventListener('paste', alPegar);
    window.addEventListener('blur', () => { E.espacio = false; D.vista.classList.remove('modo-mano'); });
    // barra y paneles
    D.barra.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.tool) herramienta(b.dataset.tool); else if (b.dataset.acc) accion(b.dataset.acc);
    });
    D.props.addEventListener('click', e => { const b = e.target.closest('[data-acc]'); if (b) accion(b.dataset.acc); });
    D.props.addEventListener('change', e => { if (e.target.dataset.p) cambioProp(e.target); });
    D.props.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.p) { e.target.blur(); } });
    D.props.addEventListener('focusout', () => setTimeout(() => { if (!D.props.contains(document.activeElement)) props(); }, 0));
    D.capas.addEventListener('click', e => {
        const fila = e.target.closest('[data-capa]'); if (!fila) return;
        const id = +fila.dataset.capa, o = porId(id), acc = e.target.closest('[data-capa-acc]')?.dataset.capaAcc;
        if (acc === 'borrar') { guardar(); E.objs = E.objs.filter(x => x.id !== id); E.sel.delete(id); return todo(); }
        if (acc === 'bloq') { guardar(); o.bloq = !o.bloq; if (o.bloq) E.sel.delete(id); return todo(); }
        if (e.shiftKey) E.sel.has(id) ? E.sel.delete(id) : E.sel.add(id); else E.sel = new Set([id]);
        todo();
    });
    $('edSnapObj').addEventListener('change', e => E.snapObj = e.target.checked);
    $('edSnapGrid').addEventListener('change', e => E.snapGrid = e.target.checked);
    $('edGrid').addEventListener('change', e => { E.grilla = e.target.checked; dibujar(); });
    $('edVerSang')?.addEventListener('change', e => { E.verSang = e.target.checked; dibujar(); });
    new ResizeObserver(() => { if (E.ajustado) ajustar(); dibujar(); }).observe(v);
    montado = true;
    herramienta('sel');
}

window.inicializarEditor = function () {
    if (!montado) montar();
    if (window.matchMedia('(min-width: 1025px)').matches) document.getElementById('ed').scrollIntoView({ block: 'start' });
    if (E.ajustado) ajustar();
    todo();
};
window.PepperEditor = { E, importar, ajustar, deshacer, rehacer, copiar, pegar, duplicar, rotar, accion, todo, separar };   // para pruebas
})();
