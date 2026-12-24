/**
 * Modelo do jornal: dados, temas, geometria e agenda.
 * Funções puras, sem Foundry nem DOM (ver testes/modelo.test.mjs).
 *
 * jornal  = { versao, nome, lema, edicao, data, preco, tema, cores, textura, largura, altura, paginas }
 * pagina  = { id, secao, elementos }            a ordem dos elementos é a ordem de empilhamento
 * estado  = { publicado, agenda, chat, abrir }  fica separado do conteúdo
 * agenda  = null | { modo: "mundo" | "real", quando }   segundos do mundo ou milissegundos reais
 */

export const VERSAO = 1;
export const MARGEM = 40;
export const VAO = 20;
export const MINIMO = 12;

export const FORMATOS = {
	jornal: [900, 1240],
	tabloide: [760, 1000],
	panfleto: [600, 840],
	paisagem: [1240, 900]
};

const SERIFA = "Georgia, 'Times New Roman', serif";

export const FONTES = {
	"EE Fraktur": `"EE Fraktur", ${SERIFA}`,
	"EE Playfair": `"EE Playfair", ${SERIFA}`,
	"EE Fell": `"EE Fell", ${SERIFA}`,
	"EE Oswald": '"EE Oswald", "Arial Narrow", sans-serif',
	"EE Rye": `"EE Rye", ${SERIFA}`,
	"EE Datilo": '"EE Datilo", "Courier New", monospace',
	Georgia: SERIFA
};
export const NOMES_FONTES = {
	"EE Fraktur": "Unifraktur",
	"EE Playfair": "Playfair Display",
	"EE Fell": "IM Fell English",
	"EE Oswald": "Oswald",
	"EE Rye": "Rye",
	"EE Datilo": "Special Elite",
	Georgia: "Georgia"
};

export const TEMAS = {
	classico: { papel: "#f4efe2", tinta: "#1c1a17", destaque: "#7a1f1a", nome: "EE Fraktur", manchete: "EE Playfair", texto: "Georgia" },
	pergaminho: { papel: "#e8d3a4", tinta: "#3a2412", destaque: "#8a2f16", nome: "EE Fraktur", manchete: "EE Fell", texto: "EE Fell" },
	tabloide: { papel: "#fbfaf6", tinta: "#141414", destaque: "#c9151e", nome: "EE Oswald", manchete: "EE Oswald", texto: "Georgia" },
	faroeste: { papel: "#e6d2ac", tinta: "#2e1d10", destaque: "#94391a", nome: "EE Rye", manchete: "EE Rye", texto: "EE Fell" },
	noir: { papel: "#d9d6cf", tinta: "#111111", destaque: "#4a4a4a", nome: "EE Playfair", manchete: "EE Oswald", texto: "EE Datilo" },
	arcano: { papel: "#1b1830", tinta: "#e6dff5", destaque: "#c9a24b", nome: "EE Fraktur", manchete: "EE Fell", texto: "EE Fell", escuro: true },
	futurista: { papel: "#0b1418", tinta: "#d4f1f2", destaque: "#2fd6c3", nome: "Bruno Ace", manchete: "EE Oswald", texto: "Signika", escuro: true }
};

export const FORMAS = ["retangulo", "elipse", "triangulo", "losango", "hexagono", "estrela", "explosao", "seta", "linha"];
export const TRACOS = ["solid", "double", "dashed", "dotted"];
export const FILTROS = ["nenhum", "cinza", "pb", "sepia", "lapis", "nanquim", "gravura", "reticula", "pintura", "poster"];
export const MODELOS = ["primeira", "noticias", "classificados", "procurado", "branco"];

/* ---------------- Utilidades ---------------- */

export const novoId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
const numero = (v, padrao) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : padrao);
export const copiar = (v) => JSON.parse(JSON.stringify(v));

/** Família CSS de uma fonte. Nomes de fora da lista vão entre aspas, sem caracteres perigosos. */
export const familia = (nome) => (nome ? (FONTES[nome] ?? `"${String(nome).replace(/["\\;{}<>]/g, "")}", ${SERIFA}`) : "");

/** Aceita só cores simples: #hex, rgb(), hsl() ou nome. Qualquer outra coisa vira "". */
export const cor = (v) => (/^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/deg]+\)|[a-z]+)$/i.test(String(v ?? "").trim()) ? String(v).trim() : "");

/** Cores efetivas do jornal: as do tema, trocadas pelas personalizadas. */
export function coresDe(jornal) {
	const t = TEMAS[jornal.tema] ?? TEMAS.classico;
	const c = jornal.cores ?? {};
	return { papel: cor(c.papel) || t.papel, tinta: cor(c.tinta) || t.tinta, destaque: cor(c.destaque) || t.destaque };
}

/* ---------------- Elementos ---------------- */

const COMUM = {
	x: MARGEM,
	y: MARGEM,
	w: 260,
	h: 200,
	rot: 0,
	opacidade: 1,
	bloqueado: false,
	grupo: "",
	link: "",
	agenda: null,
	fundo: "",
	bordaCor: "",
	bordaLargura: 0,
	bordaEstilo: "solid",
	bordaLados: "tdbe",
	raio: 0,
	sombra: false,
	recuo: 0
};

const POR_TIPO = {
	texto: {
		html: "",
		fonte: "",
		tamanho: 15,
		entrelinha: 1.35,
		cor: "",
		alinhamento: "justify",
		vertical: "start",
		colunas: 1,
		vao: VAO,
		fio: false,
		capitular: false
	},
	imagem: {
		src: "",
		ajuste: "cover",
		px: 50,
		py: 50,
		zoom: 1,
		espelhar: false,
		recorte: "",
		fundir: false,
		legenda: "",
		filtro: "nenhum",
		intensidade: 50,
		brilho: 100,
		contraste: 100,
		saturacao: 100,
		inverter: false
	},
	forma: { forma: "retangulo", tracoCor: "", traco: 2, tracoEstilo: "solid" },
	cabecalho: { fonte: "", tamanho: 84, cor: "", mostrarLema: true, mostrarFaixa: true }
};
export const TIPOS = Object.keys(POR_TIPO);

/** Elemento completo do tipo pedido, com os campos que faltam preenchidos. */
export function criarElemento(tipo, dados = {}) {
	return { id: novoId(), tipo, ...copiar(COMUM), ...copiar(POR_TIPO[tipo]), ...dados };
}

/** Descarta campos desconhecidos e troca valores de tipo errado pelo padrão. */
export function normalizarElemento(bruto) {
	if (!TIPOS.includes(bruto?.tipo)) return null;
	const base = { ...COMUM, ...POR_TIPO[bruto.tipo] };
	const e = { id: typeof bruto.id === "string" && bruto.id ? bruto.id : novoId(), tipo: bruto.tipo };
	for (const [k, padrao] of Object.entries(base)) {
		const v = bruto[k];
		if (k === "agenda") e.agenda = normalizarAgenda(v);
		else if (typeof padrao === "number") e[k] = numero(v, padrao);
		else e[k] = typeof v === typeof padrao ? v : padrao;
	}
	e.w = Math.max(MINIMO, e.w);
	e.h = Math.max(MINIMO, e.h);
	e.opacidade = limitar(e.opacidade, 0, 1);
	return e;
}

export const novaPagina = (secao = "", elementos = []) => ({ id: novoId(), secao, elementos });

export function normalizarJornal(bruto = {}) {
	const texto = (k, padrao = "") => (typeof bruto[k] === "string" ? bruto[k] : padrao);
	const paginas = (Array.isArray(bruto.paginas) ? bruto.paginas : []).map((p) => ({
		id: typeof p?.id === "string" && p.id ? p.id : novoId(),
		secao: typeof p?.secao === "string" ? p.secao : "",
		elementos: (Array.isArray(p?.elementos) ? p.elementos : []).map(normalizarElemento).filter(Boolean)
	}));
	return {
		versao: VERSAO,
		nome: texto("nome"),
		lema: texto("lema"),
		edicao: texto("edicao"),
		data: texto("data"),
		preco: texto("preco"),
		tema: TEMAS[bruto.tema] ? bruto.tema : "classico",
		cores: { papel: cor(bruto.cores?.papel), tinta: cor(bruto.cores?.tinta), destaque: cor(bruto.cores?.destaque) },
		textura: bruto.textura !== false,
		largura: limitar(numero(bruto.largura, 900), 200, 4000),
		altura: limitar(numero(bruto.altura, 1240), 200, 4000),
		paginas: paginas.length ? paginas : [novaPagina()]
	};
}

/* ---------------- Agenda ---------------- */

export function normalizarAgenda(a) {
	if (!a || !["mundo", "real"].includes(a.modo) || typeof a.quando !== "number" || !Number.isFinite(a.quando)) return null;
	return { modo: a.modo, quando: a.quando };
}

/** Chegou a hora? Sem agenda, sempre. */
export function venceu(agenda, { mundo, real }) {
	const a = normalizarAgenda(agenda);
	return !a || (a.modo === "mundo" ? mundo : real) >= a.quando;
}

export function normalizarEstado(e = {}) {
	return { publicado: !!e?.publicado, agenda: normalizarAgenda(e?.agenda), chat: e?.chat !== false, abrir: e?.abrir !== false };
}

/* ---------------- Links ---------------- */

/**
 * Lê um destino de link: site, documento do Foundry (UUID ou @UUID[...]) ou "pagina:N".
 * Devolve null se não for um destino aceito (javascript:, data: etc.).
 */
export function lerLink(bruto) {
	const v = String(bruto ?? "").trim();
	if (!v) return null;
	const pagina = /^p[aá]g(?:ina|e)?:\s*(\d+)$/i.exec(v) ?? /^page:\s*(\d+)$/i.exec(v);
	if (pagina) return { tipo: "pagina", valor: Number(pagina[1]), texto: `pagina:${Number(pagina[1])}` };
	if (/^(https?:\/\/|mailto:)\S+$/i.test(v)) return { tipo: "url", valor: v, texto: v };
	const uuid = /^@UUID\[([^\]]+)\]/.exec(v)?.[1] ?? v;
	if (/^(Compendium\.[\w-]+\.[\w-]+\.|[A-Z][A-Za-z]+\.)[\w.-]+$/.test(uuid)) return { tipo: "uuid", valor: uuid, texto: uuid };
	if (/^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(v)) return { tipo: "url", valor: `https://${v}`, texto: `https://${v}` };
	return null;
}

/* ---------------- Geometria ---------------- */

const rad = (g) => (g * Math.PI) / 180;
const girar = (x, y, g) => {
	const c = Math.cos(rad(g));
	const s = Math.sin(rad(g));
	return [x * c - y * s, x * s + y * c];
};
const ret = ({ x, y, w, h }) => ({ x, y, w, h });

/**
 * Redimensiona pela alça ("n", "se"...). dx e dy são o arrasto na página. O lado oposto fica
 * parado, mesmo com o elemento girado.
 */
export function redimensionar(e, alca, dx, dy, { proporcao = false, minimo = MINIMO } = {}) {
	const g = e.rot ?? 0;
	const [lx, ly] = girar(dx, dy, -g);
	const sx = alca.includes("e") ? 1 : alca.includes("w") ? -1 : 0;
	const sy = alca.includes("s") ? 1 : alca.includes("n") ? -1 : 0;
	let w = Math.max(minimo, e.w + sx * lx);
	let h = Math.max(minimo, e.h + sy * ly);
	if (proporcao && sx && sy) {
		const f = Math.max(w / e.w, h / e.h);
		w = e.w * f;
		h = e.h * f;
	}
	const [cx, cy] = girar((sx * (w - e.w)) / 2, (sy * (h - e.h)) / 2, g);
	return { x: e.x + e.w / 2 + cx - w / 2, y: e.y + e.h / 2 + cy - h / 2, w, h };
}

/** Colunas do mesmo conjunto, da esquerda para a direita. */
export const colunasDoGrupo = (elementos, grupo) => (grupo ? elementos.filter((e) => e.grupo === grupo).sort((a, b) => a.x - b.x) : []);

/**
 * Redimensiona uma coluna do conjunto. Na divisa entre duas colunas, uma cresce e a outra
 * encolhe, mantendo o vão. Topo e base valem para o conjunto inteiro.
 * Devolve { id: {x, y, w, h} } só com as colunas que mudaram.
 */
export function redimensionarColuna(elementos, id, alca, dx, dy, minimo = 40) {
	const alvo = elementos.find((e) => e.id === id);
	const cols = colunasDoGrupo(elementos, alvo.grupo);
	const i = cols.indexOf(alvo);
	const novo = Object.fromEntries(cols.map((c) => [c.id, ret(c)]));
	const lado = alca.includes("e") ? 1 : alca.includes("w") ? -1 : 0;
	if (lado) {
		const esq = lado > 0 ? alvo : cols[i - 1];
		const dir = lado > 0 ? cols[i + 1] : alvo;
		const d = limitar(dx, esq ? minimo - esq.w : -Infinity, dir ? dir.w - minimo : Infinity);
		if (esq) novo[esq.id].w = esq.w + d;
		if (dir) Object.assign(novo[dir.id], { x: dir.x + d, w: dir.w - d });
	}
	if (alca.includes("s")) for (const c of cols) novo[c.id].h = Math.max(minimo, c.h + dy);
	if (alca.includes("n")) {
		const d = Math.min(dy, ...cols.map((c) => c.h - minimo));
		for (const c of cols) Object.assign(novo[c.id], { y: c.y + d, h: c.h - d });
	}
	for (const c of cols) if (["x", "y", "w", "h"].every((k) => novo[c.id][k] === c[k])) delete novo[c.id];
	return novo;
}

/** Divide uma área em n retângulos iguais, lado a lado. */
export function dividir({ x, y, w, h }, n, vao = VAO) {
	const largura = (w - vao * (n - 1)) / n;
	return Array.from({ length: n }, (_, i) => ({ x: x + i * (largura + vao), y, w: largura, h }));
}

/** Caixa que envolve os elementos, contando a rotação. */
export function envolver(elementos) {
	let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const e of elementos) {
		const c = Math.abs(Math.cos(rad(e.rot ?? 0)));
		const s = Math.abs(Math.sin(rad(e.rot ?? 0)));
		const mw = (e.w * c + e.h * s) / 2;
		const mh = (e.w * s + e.h * c) / 2;
		const cx = e.x + e.w / 2;
		const cy = e.y + e.h / 2;
		x1 = Math.min(x1, cx - mw);
		y1 = Math.min(y1, cy - mh);
		x2 = Math.max(x2, cx + mw);
		y2 = Math.max(y2, cy + mh);
	}
	return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Linhas em que o ímã prende: margens, centro e lados dos outros elementos. */
export function linhasDeApoio(largura, altura, outros = []) {
	const v = [0, MARGEM, largura / 2, largura - MARGEM, largura];
	const h = [0, MARGEM, altura / 2, altura - MARGEM, altura];
	for (const o of outros) {
		const c = envolver([o]);
		v.push(c.x, c.x + c.w / 2, c.x + c.w);
		h.push(c.y, c.y + c.h / 2, c.y + c.h);
	}
	return { v, h };
}

/** Menor correção que leva um dos valores a uma das linhas, ou null. */
export function prender(valores, linhas, tolerancia) {
	let melhor = null;
	for (const v of valores) {
		for (const l of linhas) {
			const d = l - v;
			if (Math.abs(d) <= tolerancia && (!melhor || Math.abs(d) < Math.abs(melhor.d))) melhor = { d, linha: l };
		}
	}
	return melhor;
}

/** Alinha à caixa da seleção ou, com um elemento só, às margens da página. */
export function alinhar(elementos, modo, pagina) {
	const area =
		elementos.length > 1
			? envolver(elementos)
			: { x: MARGEM, y: MARGEM, w: pagina.largura - 2 * MARGEM, h: pagina.altura - 2 * MARGEM };
	const saida = {};
	for (const e of elementos) {
		const c = envolver([e]);
		const p = { x: e.x, y: e.y };
		if (modo === "esquerda") p.x += area.x - c.x;
		if (modo === "centro") p.x += area.x + area.w / 2 - (c.x + c.w / 2);
		if (modo === "direita") p.x += area.x + area.w - (c.x + c.w);
		if (modo === "topo") p.y += area.y - c.y;
		if (modo === "meio") p.y += area.y + area.h / 2 - (c.y + c.h / 2);
		if (modo === "base") p.y += area.y + area.h - (c.y + c.h);
		saida[e.id] = p;
	}
	return saida;
}

/** Troca o tamanho da folha e leva os elementos junto, na mesma proporção. */
export function trocarFormato(jornal, largura, altura) {
	const fx = largura / jornal.largura;
	const fy = altura / jornal.altura;
	for (const p of jornal.paginas) for (const e of p.elementos) Object.assign(e, { x: e.x * fx, y: e.y * fy, w: e.w * fx, h: e.h * fy });
	Object.assign(jornal, { largura, altura });
}

/** Vértices (0 a 100) das formas poligonais, para o SVG e para o recorte de imagens. */
export function vertices(forma) {
	const roda = (n, raios, inicio = -90) =>
		Array.from({ length: n }, (_, i) => {
			const a = rad(inicio + (360 * i) / n);
			const r = raios[i % raios.length];
			return [50 + r * Math.cos(a), 50 + r * Math.sin(a)].map((v) => Math.round(v * 100) / 100);
		});
	switch (forma) {
		case "triangulo": return [[50, 0], [100, 100], [0, 100]];
		case "losango": return [[50, 0], [100, 50], [50, 100], [0, 50]];
		case "hexagono": return [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]];
		case "estrela": return roda(10, [50, 20]);
		case "explosao": return roda(32, [50, 41]);
		case "seta": return [[0, 30], [62, 30], [62, 0], [100, 50], [62, 100], [62, 70], [0, 70]];
		default: return null;
	}
}

/* ---------------- Páginas prontas ---------------- */

/** Elementos de uma página pronta. `t(chave)` devolve o texto de exemplo já com HTML. */
export function montarModelo(modelo, { largura: W, altura: H, tema }, t) {
	const M = MARGEM;
	const util = W - 2 * M;
	const fundir = !TEMAS[tema]?.escuro;
	const texto = (x, y, w, h, html, extra) => criarElemento("texto", { x, y, w, h, html, ...extra });
	const imagem = (x, y, w, h, extra) => criarElemento("imagem", { x, y, w, h, fundir, ...extra });
	const linha = (y, extra) => criarElemento("forma", { forma: "linha", x: M, y, w: util, h: MINIMO, ...extra });
	const colunas = (area, n, htmls, extra) => {
		const grupo = novoId();
		return dividir(area, n).map((r, i) => criarElemento("texto", { ...r, grupo, html: htmls[i] ?? t("corpo"), ...extra }));
	};
	const titulo = (x, y, w, h, html, tamanho, extra) => texto(x, y, w, h, html, { tamanho, alinhamento: "center", entrelinha: 1.05, ...extra });

	if (modelo === "primeira") {
		const topo = Math.round(H * 0.15);
		const y1 = M + topo + 14;
		const yFoto = y1 + Math.round(H * 0.13);
		const hFoto = Math.round(H * 0.27);
		const yCol = yFoto + hFoto + 16;
		const hAnuncio = Math.round(H * 0.12);
		const wFoto = Math.round(util * 0.64);
		return [
			criarElemento("cabecalho", { x: M, y: M - 10, w: util, h: topo + 10, tamanho: Math.round(W * 0.09) }),
			titulo(M, y1, util, yFoto - y1 - 10, t("manchete"), Math.round(W * 0.025)),
			imagem(M, yFoto, wFoto, hFoto, { legenda: t("legenda") }),
			texto(M + wFoto + VAO, yFoto, util - wFoto - VAO, hFoto, t("lateral"), { bordaLargura: 1, bordaLados: "e", recuo: 12 }),
			...colunas({ x: M, y: yCol, w: util, h: H - M - hAnuncio - 16 - yCol }, 3, [t("corpo"), t("corpo2"), t("corpo3")]),
			titulo(M, H - M - hAnuncio, util, hAnuncio, t("anuncio"), 16, { bordaLargura: 4, bordaEstilo: "double", recuo: 10, vertical: "center" })
		];
	}
	if (modelo === "noticias") {
		const meio = Math.round(H * 0.5);
		const alto = Math.round(H * 0.11);
		return [
			titulo(M, M, util, 40, t("secao"), 20, { alinhamento: "left" }),
			linha(M + 40, { tracoEstilo: "double", traco: 4 }),
			titulo(M, M + 62, util, alto, t("noticia"), 17),
			...colunas({ x: M, y: M + 72 + alto, w: util, h: meio - M - 90 - alto }, 3, [t("corpo"), t("corpo2"), t("corpo3")]),
			linha(meio),
			imagem(M, meio + 24, Math.round(util * 0.4), H - M - meio - 24, { legenda: t("legenda") }),
			texto(M + Math.round(util * 0.4) + VAO, meio + 24, util - Math.round(util * 0.4) - VAO, H - M - meio - 24, t("materia"), { colunas: 2, fio: true })
		];
	}
	if (modelo === "classificados") {
		const topo = M + 74;
		const n = W > 700 ? 3 : 2;
		const altura = (H - M - topo - 2 * VAO) / 3;
		const caixas = [];
		for (let i = 0; i < 3; i++) {
			for (const [j, r] of dividir({ x: M, y: topo + i * (altura + VAO), w: util, h: altura }, n).entries()) {
				const estilo = ["solid", "double", "dashed"][(i + j) % 3];
				caixas.push(
					titulo(r.x, r.y, r.w, r.h, t(`classificado${((i * n + j) % 3) + 1}`), 15, {
						entrelinha: 1.3, bordaEstilo: estilo, bordaLargura: estilo === "double" ? 4 : 1, recuo: 14, vertical: "center"
					})
				);
			}
		}
		return [titulo(M, M, util, 50, t("classificados"), 22), linha(M + 54, { tracoEstilo: "double", traco: 4 }), ...caixas];
	}
	if (modelo === "procurado") {
		const y = (f) => Math.round(H * f);
		return [
			criarElemento("forma", { x: M / 2, y: M / 2, w: W - M, h: H - M, traco: 6, tracoEstilo: "double" }),
			titulo(M, y(0.06), util, y(0.13), t("procurado"), Math.round(W * 0.066), { vertical: "center" }),
			titulo(M, y(0.19), util, y(0.05), t("vivoOuMorto"), Math.round(W * 0.024), { vertical: "center" }),
			imagem(Math.round(W * 0.2), y(0.26), Math.round(W * 0.6), y(0.4), { filtro: "sepia", bordaLargura: 3 }),
			titulo(M, y(0.68), util, y(0.08), t("nomeProcurado"), Math.round(W * 0.036), { vertical: "center" }),
			titulo(M * 2, y(0.76), W - 4 * M, y(0.08), t("crimes"), 18, { entrelinha: 1.3 }),
			titulo(M, y(0.85), util, y(0.09), t("recompensa"), Math.round(W * 0.036), { vertical: "center" })
		];
	}
	return [];
}
