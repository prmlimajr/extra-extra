import { test } from "node:test";
import assert from "node:assert/strict";
import { ajustar, nivelar, desfocar, aplicarArtistico, filtroCss, ARTISTICOS } from "../scripts/filtros.js";

const degrade = (w, h) => {
	const d = new Uint8ClampedArray(w * h * 4);
	for (let i = 0; i < w * h; i++) d.set([(i % w) * (255 / (w - 1)), 120, 60, 200], i * 4);
	return d;
};

test("ajustar com 100% não muda nada e brilho 0 dá preto", () => {
	const a = degrade(8, 8);
	const b = a.slice();
	ajustar(b, {});
	assert.deepEqual(b, a);
	ajustar(b, { brilho: 0 });
	assert.deepEqual([...b.slice(0, 4)], [0, 0, 0, 200]);
});

test("desfoque preserva cor uniforme, inclusive nas bordas e com raio maior que a imagem", () => {
	for (const r of [1, 3, 20]) for (const v of desfocar(new Float32Array(35).fill(77), 7, 5, r)) assert.ok(Math.abs(v - 77) < 1e-3);
});

test("todo filtro artístico muda a imagem, sem mexer na transparência", () => {
	for (const f of ARTISTICOS) {
		for (const t of [0, 50, 100]) {
			const d = degrade(40, 30);
			aplicarArtistico(d, 40, 30, f, t);
			assert.notDeepEqual(d, degrade(40, 30), f);
			for (let i = 3; i < d.length; i += 4) assert.equal(d[i], 200, f);
		}
	}
});

test("preto e branco só tem dois tons", () => {
	const d = degrade(40, 30);
	aplicarArtistico(d, 40, 30, "pb", 40);
	assert.deepEqual([...new Set(d.filter((_, i) => i % 4 !== 3))].sort(), [0, 255]);
});

test("filtro CSS", () => {
	const base = { filtro: "nenhum", brilho: 100, contraste: 100, saturacao: 100, inverter: false };
	assert.equal(filtroCss(base), "");
	assert.equal(filtroCss({ ...base, filtro: "cinza", brilho: 120 }), "grayscale(1) brightness(1.2)");
	assert.equal(filtroCss({ ...base, filtro: "lapis", brilho: 120 }), "");
});

test("nivelar abre uma imagem escura e deixa em paz a de um tom só", () => {
	const d = new Uint8ClampedArray(1600 * 4).map((_, i) => (i % 4 === 3 ? 255 : 10 + (Math.floor(i / 4) % 40)));
	nivelar(d);
	assert.deepEqual([Math.min(...d), Math.max(...d.filter((_, i) => i % 4 === 0))], [0, 255]);
	const liso = new Uint8ClampedArray(64).fill(30);
	nivelar(liso);
	assert.ok(liso.every((v) => v === 30));
});
