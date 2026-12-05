// Pepper Pre: planchas de DTF y UV (varios diseños en la misma plancha, se cobra por plancha)
(() => {
'use strict';

const PRODUCTOS = {
    econofast: { nombre: 'DTF Econofast', A4: 22000, A3: 40000, nota: 'El precio incluye un planchado.' },
    premium: { nombre: 'DTF Premium', A4: 30000, A3: 50000, nota: 'El precio incluye un planchado.' },
    uv: { nombre: 'UV adhesivo', A4: 40000, A3: 70000, nota: 'Plancha adhesiva impresa en UV.' },
    barniz: { nombre: 'UV solo barniz', A4: 13000, A3: 25000, nota: 'Solo la capa de barniz UV.' },
};
const HOJA = { A3: [29.7, 42], A4: [21, 29.7] };
const COLORES = ['#cc2326', '#ffed00', '#2b6cb0', '#2f855a', '#e07b00', '#7c3aed', '#db2777', '#0d9488'];
const MAX_UNIDADES = 3000;

let disenos = [{ w: 8, h: 8, cant: 20 }];
const $ = id => document.getElementById(id);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const gs = n => 'Gs. ' + Math.round(n).toLocaleString('es-PY');
const cm = n => (Math.round(n * 100) / 100).toLocaleString('es-PY');

// ------------------------------------------------------------ acomodo (MaxRects, se puede girar cada diseño)
// Cada diseño ocupa su medida + la separación; la hoja se agranda en una separación para que el borde no la pague.
function entra(w, h, W, H) { return (w <= W + 1e-9 && h <= H + 1e-9) || (h <= W + 1e-9 && w <= H + 1e-9); }
function llenarHoja(piezas, W, H, sep) {
    let libres = [{ x: 0, y: 0, w: W + sep, h: H + sep }];
    const puestas = [], resto = [];
    for (const p of piezas) {
        const pw = p.w + sep, ph = p.h + sep;
        let mejor = null;
        for (const f of libres) {
            for (const [w, h, girado] of [[pw, ph, false], [ph, pw, true]]) {
                if (w > f.w + 1e-9 || h > f.h + 1e-9) continue;
                const corto = Math.min(f.w - w, f.h - h), largo = Math.max(f.w - w, f.h - h);
                if (!mejor || corto < mejor.corto - 1e-9 || (Math.abs(corto - mejor.corto) <= 1e-9 && largo < mejor.largo)) mejor = { x: f.x, y: f.y, w, h, girado, corto, largo };
            }
        }
        if (!mejor) { resto.push(p); continue; }
        puestas.push({ x: mejor.x, y: mejor.y, w: mejor.girado ? p.h : p.w, h: mejor.girado ? p.w : p.h, d: p.d, girado: mejor.girado });
        const r = mejor, nuevos = [];
        libres = libres.filter(f => {
            if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) return true;
            if (r.x > f.x) nuevos.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
            if (r.x + r.w < f.x + f.w) nuevos.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
            if (r.y > f.y) nuevos.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
            if (r.y + r.h < f.y + f.h) nuevos.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
            return false;
        });
        libres.push(...nuevos.filter(n => n.w > 1e-9 && n.h > 1e-9));
        libres = libres.filter((a, i) => !libres.some((b, j) => j !== i && a.x >= b.x - 1e-9 && a.y >= b.y - 1e-9 && a.x + a.w <= b.x + b.w + 1e-9 && a.y + a.h <= b.y + b.h + 1e-9 && (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)));
    }
    return { puestas, resto };
}
function llenarTodas(piezas, W, H, sep) {      // hojas iguales hasta que entre todo; null si algo no entra
    if (piezas.some(p => !entra(p.w, p.h, W, H))) return null;
    const hojas = []; let resto = piezas;
    while (resto.length) {
        const r = llenarHoja(resto, W, H, sep);
        if (!r.puestas.length) return null;
        hojas.push(r.puestas); resto = r.resto;
    }
    return hojas;
}
// Prueba todo en A3, todo en A4 y "k planchas A3 + el resto en A4" para encontrar lo más barato.
function opciones(piezas, util, sep, prod) {
    const [A3w, A3h] = util.A3, [A4w, A4h] = util.A4;
    const costo = (a3, a4) => a3.length * prod.A3 + a4.length * prod.A4;
    const out = [];
    const soloA3 = llenarTodas(piezas, A3w, A3h, sep), soloA4 = llenarTodas(piezas, A4w, A4h, sep);
    if (soloA3) out.push({ clave: 'A3', a3: soloA3, a4: [], costo: costo(soloA3, []) }); else out.push({ clave: 'A3', noEntra: true });
    if (soloA4) out.push({ clave: 'A4', a3: [], a4: soloA4, costo: costo([], soloA4) }); else out.push({ clave: 'A4', noEntra: true });
    let mejorMixta = null, a3 = [], resto = piezas;
    while (resto.length) {
        const r = llenarHoja(resto, A3w, A3h, sep);
        if (!r.puestas.length) break;
        a3 = a3.concat([r.puestas]); resto = r.resto;
        if (!resto.length) break;
        const a4 = llenarTodas(resto, A4w, A4h, sep);
        if (a4) { const c = costo(a3, a4); if (!mejorMixta || c < mejorMixta.costo) mejorMixta = { clave: 'mixta', a3, a4, costo: c }; }
    }
    if (mejorMixta && !out.some(o => !o.noEntra && o.costo <= mejorMixta.costo)) out.push(mejorMixta);
    return out;
}

// ------------------------------------------------------------ pantalla
function filas() {
    const cont = $('dtfDisenos');
    cont.innerHTML = disenos.map((d, i) => `
        <div class="dtf-diseno" data-i="${i}">
            <div class="dtf-nombre"><span class="dtf-color" style="background:${COLORES[i % COLORES.length]}"></span>Diseño ${i + 1}</div>
            <div class="campo"><label for="dtfW${i}">Ancho (cm)</label><input type="number" id="dtfW${i}" data-k="w" value="${d.w}" step="0.1" min="0.1"></div>
            <div class="campo"><label for="dtfH${i}">Alto (cm)</label><input type="number" id="dtfH${i}" data-k="h" value="${d.h}" step="0.1" min="0.1"></div>
            <div class="campo"><label for="dtfC${i}">Cantidad</label><input type="number" id="dtfC${i}" data-k="cant" value="${d.cant}" step="1" min="0"></div>
            <button type="button" class="dtf-quitar" data-quitar="${i}" title="Quitar este diseño" aria-label="Quitar diseño ${i + 1}"${disenos.length === 1 ? ' disabled' : ''}>×</button>
            <p class="dtf-aviso" id="dtfAviso${i}" hidden></p>
        </div>`).join('');
}
function montar() {
    const sel = $('dtfProducto');
    sel.innerHTML = Object.entries(PRODUCTOS).map(([k, p]) => `<option value="${k}">${p.nombre} · A4 ${gs(p.A4)} · A3 ${gs(p.A3)}</option>`).join('');
    const cont = $('dtfDisenos');
    cont.addEventListener('input', e => {
        const f = e.target.closest('[data-i]'), k = e.target.dataset.k; if (!f || !k) return;
        disenos[+f.dataset.i][k] = k === 'cant' ? Math.max(0, Math.floor(num(e.target.value))) : Math.max(0, num(e.target.value));
        calcular();
    });
    cont.addEventListener('click', e => {
        const b = e.target.closest('[data-quitar]'); if (!b || disenos.length === 1) return;
        disenos.splice(+b.dataset.quitar, 1); filas(); calcular();
    });
    filas();
}
let montado = false;

function dibujarHoja(hoja, tipo, util, s, veces) {
    const [W, H] = HOJA[tipo], [uw, uh] = util, mx = (W - uw) / 2, my = (H - uh) / 2;
    let r = `<rect x="${mx * s}" y="${my * s}" width="${uw * s}" height="${uh * s}" fill="none" stroke="#b8a99a" stroke-dasharray="4 3"/>`;
    hoja.forEach(p => {
        const c = COLORES[p.d % COLORES.length];
        r += `<rect x="${(mx + p.x) * s}" y="${(my + p.y) * s}" width="${p.w * s}" height="${p.h * s}" fill="${c}" fill-opacity=".8" stroke="#161414" stroke-width=".8"/>`;
    });
    return `<div class="dtf-hoja"><svg width="${W * s}" height="${H * s}" viewBox="0 0 ${W * s} ${H * s}" role="img" aria-label="Plancha ${tipo} con ${hoja.length} diseños">${r}</svg><span>${tipo} · ${hoja.length} diseño${hoja.length === 1 ? '' : 's'}${veces > 1 ? ` · <b>×${veces}</b>` : ''}</span></div>`;
}
function textoOpcion(o) {
    const partes = [];
    if (o.a3.length) partes.push(`${o.a3.length} A3`);
    if (o.a4.length) partes.push(`${o.a4.length} A4`);
    return partes.join(' + ');
}

function calcular() {
    if (!montado) { montar(); montado = true; }
    const prod = PRODUCTOS[$('dtfProducto').value] || PRODUCTOS.econofast;
    $('dtfNotaProducto').textContent = prod.nota + ' Sin mínimo de compra.';
    const sep = Math.max(0, num($('dtfSeparacion').value));
    const util = { A3: [num($('dtfA3Ancho').value) || 27.7, num($('dtfA3Alto').value) || 40], A4: [num($('dtfA4Ancho').value) || 19, num($('dtfA4Alto').value) || 27.7] };
    const margen = num($('dtfMargen').value);

    // avisos por diseño
    disenos.forEach((d, i) => {
        const av = $('dtfAviso' + i); if (!av) return;
        let t = '';
        if (d.w > 0 && d.h > 0) {
            if (!entra(d.w, d.h, ...util.A3)) t = `No entra ni en A3 (área útil ${cm(util.A3[0])} × ${cm(util.A3[1])} cm).`;
            else if (!entra(d.w, d.h, ...util.A4)) t = 'No entra en A4: va solo en planchas A3.';
        }
        av.textContent = t; av.hidden = !t;
    });

    const piezas = [];
    disenos.forEach((d, i) => { if (d.w > 0 && d.h > 0) for (let n = 0; n < d.cant; n++) piezas.push({ w: d.w, h: d.h, d: i }); });
    const total = piezas.length;
    const limpiar = msg => {
        $('dtfPrecioTotal').textContent = gs(0); $('dtfResumen').textContent = msg;
        $('dtfOpciones').innerHTML = `<p class="dtf-vacio">${msg}</p>`; $('dtfPlanchas').innerHTML = ''; $('dtfDesglose').innerHTML = '';
    };
    if (!total) return limpiar('Cargá la medida y la cantidad de al menos un diseño.');
    if (total > MAX_UNIDADES) return limpiar(`Son ${total.toLocaleString('es-PY')} unidades: cargá hasta ${MAX_UNIDADES.toLocaleString('es-PY')} por vez.`);
    piezas.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h || a.d - b.d);

    const ops = opciones(piezas, util, sep, prod);
    const validas = ops.filter(o => !o.noEntra);
    if (!validas.length) return limpiar('Hay un diseño que no entra ni en A3. Revisá las medidas.');
    const masBarata = validas.reduce((a, b) => (b.costo < a.costo || (b.costo === a.costo && b.a3.length + b.a4.length < a.a3.length + a.a4.length)) ? b : a);
    const pedido = $('dtfTamano').value;
    let elegida = pedido === 'auto' ? masBarata : validas.find(o => o.clave === pedido);
    let avisoTam = '';
    if (!elegida) { elegida = masBarata; avisoTam = `No todo entra en ${pedido}: se usa ${textoOpcion(masBarata)}.`; }

    const costo = elegida.costo, ganancia = costo * margen / 100, precio = costo + ganancia;
    const nHojas = elegida.a3.length + elegida.a4.length;
    $('dtfPrecioTotal').textContent = gs(precio);
    $('dtfResumen').innerHTML = `${textoOpcion(elegida)} · ${total} unidad${total === 1 ? '' : 'es'} · <strong>${gs(precio / total)}</strong> por unidad`;

    const nombres = { A3: 'Todo en A3', A4: 'Todo en A4', mixta: 'A3 y A4 combinadas' };
    $('dtfOpciones').innerHTML = (avisoTam ? `<p class="dtf-aviso">${avisoTam}</p>` : '') + ops.map(o => {
        if (o.noEntra) return `<div class="dtf-opcion no-entra"><div><b>${nombres[o.clave]}</b><small>Algún diseño no entra en ${o.clave}</small></div><span class="dtf-monto">—</span></div>`;
        const marca = o === masBarata ? '<span class="dtf-etiqueta">Más barata</span>' : '';
        return `<div class="dtf-opcion${o === elegida ? ' elegida' : ''}"><div><b>${nombres[o.clave]}</b>${marca}<small>${textoOpcion(o)} · ${o.a3.length + o.a4.length} plancha${o.a3.length + o.a4.length === 1 ? '' : 's'}</small></div><span class="dtf-monto">${gs(o.costo * (1 + margen / 100))}</span></div>`;
    }).join('');

    // planchas (las iguales se agrupan)
    const s = 150 / 29.7, grupos = [];
    [['A3', elegida.a3], ['A4', elegida.a4]].forEach(([tipo, hojas]) => hojas.forEach(h => {
        const firma = tipo + h.map(p => [p.x, p.y, p.w, p.h, p.d].map(v => Math.round(v * 100)).join(',')).join(';');
        const g = grupos.find(g => g.firma === firma);
        if (g) g.veces++; else grupos.push({ firma, tipo, h, veces: 1 });
    }));
    const muestra = grupos.slice(0, 8);
    $('dtfPlanchas').innerHTML = muestra.map(g => dibujarHoja(g.h, g.tipo, util[g.tipo], s, g.veces)).join('')
        + (grupos.length > muestra.length ? `<span class="dtf-mas">+ ${grupos.length - muestra.length} planchas distintas más</span>` : '');

    const usado = piezas.reduce((a, p) => a + p.w * p.h, 0);
    const areaUtil = elegida.a3.length * util.A3[0] * util.A3[1] + elegida.a4.length * util.A4[0] * util.A4[1];
    let d = '';
    if (elegida.a3.length) d += `<div class="desglose-row"><span class="label">${prod.nombre} A3</span><span class="valor">${gs(elegida.a3.length * prod.A3)} <small>(${elegida.a3.length} × ${gs(prod.A3)})</small></span></div>`;
    if (elegida.a4.length) d += `<div class="desglose-row"><span class="label">${prod.nombre} A4</span><span class="valor">${gs(elegida.a4.length * prod.A4)} <small>(${elegida.a4.length} × ${gs(prod.A4)})</small></span></div>`;
    d += `<div class="desglose-row sub-total"><span class="label">Costo</span><span class="valor">${gs(costo)}</span></div>`;
    d += `<div class="desglose-row"><span class="label">Ganancia (${margen.toLocaleString('es-PY')} %)</span><span class="valor">${gs(ganancia)}</span></div>`;
    d += `<div class="desglose-row total"><span class="label">Precio de venta</span><span class="valor">${gs(precio)}</span></div>`;
    d += `<div class="desglose-row"><span class="label">Planchas</span><span class="valor">${nHojas}</span></div>`;
    d += `<div class="desglose-row"><span class="label">Aprovechamiento del área útil</span><span class="valor">${Math.round(usado / areaUtil * 100)} %</span></div>`;
    $('dtfDesglose').innerHTML = d;
}

window.calcularDTF = calcular;
window.agregarDisenoDTF = () => {
    const u = disenos[disenos.length - 1] || { w: 8, h: 8 };
    disenos.push({ w: u.w, h: u.h, cant: 10 }); filas(); calcular();
    const i = disenos.length - 1; $('dtfW' + i)?.focus();
};
window.PepperDTF = { llenarHoja, llenarTodas, opciones, PRODUCTOS, get disenos() { return disenos; }, set disenos(v) { disenos = v; filas(); } };
})();
