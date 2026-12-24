import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as m from "../scripts/modelo.js";

const caixa = (dados) => m.criarElemento("texto", { x: 100, y: 100, w: 200, h: 100, ...dados });
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test("redimensionar mantém o lado oposto parado", () => {
	assert.deepEqual(m.redimensionar(caixa(), "e", 50, 99), { x: 100, y: 100, w: 250, h: 100 });
	assert.deepEqual(m.redimensionar(caixa(), "nw", 20, 10), { x: 120, y: 110, w: 180, h: 90 });
	const r = m.redimensionar(caixa(), "w", 9999, 0);
	assert.equal(r.w, m.MINIMO);
	assert.equal(r.x + r.w, 300);
});

test("redimensionar girado segue o eixo do elemento", () => {
	// girado 90°, a alça da direita aponta para baixo
	const r = m.redimensionar(caixa({ rot: 90 }), "e", 0, 40);
	perto(r.w, 240);
	perto(r.h, 100);
	perto(r.y + r.h / 2, 170); // o centro desce metade do arrasto
	perto(r.x + r.w / 2, 200);
});

test("redimensionar proporcional", () => {
	const r = m.redimensionar(caixa(), "se", 100, 0, { proporcao: true });
	assert.deepEqual([r.w, r.h], [300, 150]);
});

const tres = () => m.dividir({ x: 40, y: 0, w: 820, h: 300 }, 3).map((r, i) => m.criarElemento("texto", { ...r, id: `c${i}`, grupo: "g" }));

test("a divisa move duas colunas e preserva o vão", () => {
	const cols = tres();
	const r = m.redimensionarColuna(cols, "c0", "e", 30, 0);
	assert.deepEqual(Object.keys(r).sort(), ["c0", "c1"]);
	assert.equal(r.c0.w, cols[0].w + 30);
	assert.equal(r.c1.w, cols[1].w - 30);
	perto(r.c1.x - (r.c0.x + r.c0.w), m.VAO);
	assert.deepEqual(m.redimensionarColuna(cols, "c1", "w", 30, 0), r);
});

test("a vizinha não encolhe além do mínimo", () => {
	const r = m.redimensionarColuna(tres(), "c0", "e", 5000, 0);
	perto(r.c1.w, 40);
});

test("a altura vale para o conjunto e a borda externa só para a coluna", () => {
	const r = m.redimensionarColuna(tres(), "c1", "s", 0, 25);
	assert.deepEqual(Object.values(r).map((c) => c.h), [325, 325, 325]);
	assert.deepEqual(Object.keys(m.redimensionarColuna(tres(), "c2", "e", 10, 0)), ["c2"]);
});

test("ímã escolhe a linha mais próxima", () => {
	assert.deepEqual(m.prender([98, 203], [100, 200], 6), { d: 2, linha: 100 });
	assert.equal(m.prender([50], [100], 6), null);
});

test("agenda pelo tempo do mundo e pela hora real", () => {
	const t = { mundo: 100, real: 5000 };
	assert.ok(m.venceu(null, t));
	assert.ok(m.venceu({ modo: "mundo", quando: 100 }, t));
	assert.ok(!m.venceu({ modo: "mundo", quando: 101 }, t));
	assert.ok(!m.venceu({ modo: "real", quando: 5001 }, t));
	assert.equal(m.normalizarAgenda({ modo: "real", quando: NaN }), null);
});

test("links aceitos e recusados", () => {
	assert.equal(m.lerLink("https://exemplo.com/a").tipo, "url");
	assert.equal(m.lerLink("exemplo.com/a").valor, "https://exemplo.com/a");
	assert.equal(m.lerLink("@UUID[Actor.abc123]{Fulano}").valor, "Actor.abc123");
	assert.equal(m.lerLink("Compendium.mundo.itens.Item.abc").tipo, "uuid");
	assert.equal(m.lerLink("JournalEntry.a1.JournalEntryPage.b2").tipo, "uuid");
	assert.deepEqual([m.lerLink("página: 3").valor, m.lerLink("page:2").valor], [3, 2]);
	for (const ruim of ["javascript:alert(1)", "data:text/html,x", "", "duas palavras", "file:///etc"]) assert.equal(m.lerLink(ruim), null, ruim);
});

test("normalizar descarta lixo e completa o que falta", () => {
	const j = m.normalizarJornal({ tema: "x", cores: { papel: "red;background:url(x)" }, paginas: [{ elementos: [{ tipo: "script" }, { tipo: "texto", x: "12", fundo: 3 }] }] });
	assert.equal(j.tema, "classico");
	assert.equal(j.cores.papel, "");
	assert.equal(j.paginas[0].elementos.length, 1);
	assert.equal(j.paginas[0].elementos[0].x, 12);
	assert.equal(j.paginas[0].elementos[0].fundo, "");
	assert.deepEqual(m.normalizarJornal(j), j);
	assert.equal(m.normalizarJornal({}).paginas.length, 1);
});

test("páginas prontas cabem na folha em todos os formatos", () => {
	for (const [largura, altura] of Object.values(m.FORMATOS)) {
		for (const modelo of m.MODELOS) {
			for (const e of m.montarModelo(modelo, { largura, altura, tema: "classico" }, () => "")) {
				assert.ok(e.w > 0 && e.h > 0, `${modelo} ${largura}`);
				assert.ok(e.x >= 0 && e.y >= 0 && e.x + e.w <= largura + 0.01 && e.y + e.h <= altura + 0.01, `${modelo} ${largura}: ${JSON.stringify([e.x, e.y, e.w, e.h])}`);
			}
		}
	}
});

test("traduções têm as mesmas chaves, e as usadas no código existem", () => {
	const ler = (l) => JSON.parse(readFileSync(new URL(`../lang/${l}.json`, import.meta.url))).EXTRAEXTRA;
	const chaves = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? chaves(v, `${p}${k}.`) : [p + k]));
	const pt = chaves(ler("pt-BR"));
	assert.deepEqual(chaves(ler("en")), pt);
	const pasta = new URL("../scripts/", import.meta.url);
	for (const arq of readdirSync(pasta)) {
		const codigo = readFileSync(new URL(arq, pasta), "utf8");
		for (const [, chave] of codigo.matchAll(/\bL\("([\w.]+)"/g)) assert.ok(pt.includes(chave), `${arq}: ${chave}`);
	}
	const t = ler("pt-BR");
	for (const f of m.FILTROS) assert.ok(t.Filtro[f], f);
	for (const f of m.FORMAS) assert.ok(t.Forma[f], f);
	for (const f of Object.keys(m.TEMAS)) assert.ok(t.Tema[f], f);
	for (const tipo of m.TIPOS) for (const k of Object.keys(m.criarElemento(tipo))) if (["entrelinha", "traco", "opacidade", "px"].includes(k)) assert.ok(t.Campo[k], k);
});
