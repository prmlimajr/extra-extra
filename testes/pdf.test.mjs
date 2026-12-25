import test from "node:test";
import assert from "node:assert/strict";

globalThis.foundry ??= {};
const { montarPdf } = await import("../scripts/pdf.js");
const pagina = (links = []) => ({ jpeg: new Uint8Array([255, 216, 0, 10, 255, 217]), px: [4, 2], largura: 900, altura: 1240, links });

test("a tabela de posições aponta para cada objeto", () => {
	const t = Buffer.from(montarPdf([pagina(), pagina()], "Edição (1)")).toString("latin1");
	const inicio = Number(/startxref\n(\d+)/.exec(t)[1]);
	assert.ok(t.startsWith("%PDF-1.4") && t.slice(inicio).startsWith("xref\n0 10\n"));
	const linhas = [...t.slice(inicio).matchAll(/^(\d{10}) 00000 n $/gm)];
	assert.equal(linhas.length, 9);
	linhas.forEach(([, p], i) => assert.ok(t.slice(Number(p)).startsWith(`${i + 1} 0 obj\n`), String(i + 1)));
	assert.match(t, /\/Count 2 /);
	assert.match(t, /\/MediaBox \[0 0 675 930\]/);
});

test("links viram áreas clicáveis; destino inexistente é ignorado", () => {
	const links = [
		{ x: 0, y: 0, w: 100, h: 40, url: "https://a.b/c(1)" },
		{ x: 0, y: 0, w: 10, h: 10, pagina: 1 },
		{ x: 0, y: 0, w: 10, h: 10, pagina: 7 }
	];
	const t = Buffer.from(montarPdf([pagina(links), pagina()])).toString("latin1");
	assert.ok(t.includes("/Rect [0 900 75 930] /Border [0 0 0] /A << /S /URI /URI (https://a.b/c\\(1\\)) >>"));
	assert.ok(t.includes("/Dest [7 0 R /Fit]"));
	assert.equal(t.match(/\/Subtype \/Link/g).length, 2);
});
