import test from "node:test";
import assert from "node:assert/strict";

globalThis.foundry ??= {};
globalThis.CONST ??= {};
const a = await import("../scripts/arquivo.js");
const { normalizarJornal } = await import("../scripts/modelo.js");
const png = "data:image/png;base64,AAAA";
const jornal = () => normalizarJornal({ nome: "G", paginas: [{ elementos: [{ tipo: "imagem", src: "x/a b.png" }, { tipo: "imagem", src: "x/a b.png" }, { tipo: "imagem" }, { tipo: "texto", html: "<p>oi</p>" }] }] });
const arquivo = (d) => JSON.stringify({ formato: "extra-extra/jornal", versao: 1, origem: "JournalEntry.a", exportado: 5, jornal: jornal(), imagens: {}, ...d });

test("ida e volta preserva o jornal", () => {
	const j = jornal();
	const r = a.lerArquivo(arquivo({ jornal: j, imagens: { "x/a b.png": png } }));
	assert.deepEqual(r.jornal, j);
	assert.equal(r.imagens.get("x/a b.png"), png);
	assert.equal(r.origem, "JournalEntry.a");
});

test("recusa arquivos errados, de versão nova e anexos que não são imagem", () => {
	for (const t of ["{", "null", "[]", '{"jornal":{}}', arquivo({ jornal: null })]) assert.throws(() => a.lerArquivo(t), /Arquivo\.Invalido/);
	assert.throws(() => a.lerArquivo(arquivo({ versao: 2 })), /Arquivo\.VersaoNova/);
	assert.equal(a.lerArquivo(arquivo({ imagens: { p: "data:text/html;base64,AAAA", q: "http://x", r: 3 } })).imagens.size, 0);
});

test("imagens: lista sem repetir, troca de caminho e nome pelo conteúdo", () => {
	const j = jornal();
	assert.deepEqual(a.imagensDe(j), ["x/a b.png"]);
	a.trocarImagens(j, new Map([["x/a b.png", "y.png"]]));
	assert.deepEqual(a.imagensDe(j), ["y.png"]);
	const n = a.nomeDaImagem("../x/a%20b.jpeg?v=1", png);
	assert.match(n, /^[0-9a-f]{16}-a-b\.png$/);
	assert.equal(a.nomeDaImagem(`z/${n}`, png), n);
	assert.notEqual(a.nomeDaImagem("a b.png", "data:image/png;base64,AAAB"), n);
});
