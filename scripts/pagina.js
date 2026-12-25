/** Desenha uma página do jornal. O leitor, o editor e as capas da banca usam o mesmo desenho. */
import { el, icone, L } from "./modulo.js";
import { TEMAS, coresDe, cor, familia, venceu, vertices } from "./modelo.js";
import { limparHtml, enriquecer } from "./texto.js";
import { ARTISTICOS, filtroCss, imagemFiltrada } from "./filtros.js";

export const agora = () => ({ mundo: game.time.worldTime, real: Date.now() });

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, atributos) => {
	const no = document.createElementNS(SVG, tag);
	for (const [k, v] of Object.entries(atributos)) no.setAttribute(k, v);
	return no;
};

const LADOS = { t: "Top", d: "Right", b: "Bottom", e: "Left" };
const TRACO = ["solid", "double", "dashed", "dotted"];

/** Fundo, borda, cantos e sombra de uma caixa. */
function vestir(no, e) {
	no.style.backgroundColor = cor(e.fundo);
	if (e.bordaLargura > 0) {
		for (const [l, lado] of Object.entries(LADOS)) {
			if (!e.bordaLados.includes(l)) continue;
			no.style[`border${lado}`] = `${e.bordaLargura}px ${TRACO.includes(e.bordaEstilo) ? e.bordaEstilo : "solid"} ${cor(e.bordaCor) || "var(--ee-tinta)"}`;
		}
	}
	if (e.raio) no.style.borderRadius = `${e.raio}px`;
	if (e.sombra) no.style.boxShadow = "4px 5px 12px rgba(0, 0, 0, 0.35)";
}

function desenharTexto(no, e) {
	const corpo = el("div", { class: `ee-corpo ee-rico ${e.capitular ? "ee-capitular" : ""}`, "data-campo": "html" });
	corpo.innerHTML = limparHtml(e.html);
	Object.assign(corpo.style, {
		fontFamily: familia(e.fonte),
		fontSize: `${e.tamanho}px`,
		lineHeight: e.entrelinha,
		color: cor(e.cor),
		textAlign: e.alinhamento
	});
	if (e.colunas > 1) {
		Object.assign(corpo.style, { columnCount: e.colunas, columnGap: `${e.vao}px`, height: "100%", columnFill: "auto" });
		if (e.fio) corpo.style.columnRule = "1px solid currentColor";
	}
	no.style.padding = `${e.recuo}px`;
	no.style.justifyContent = { start: "flex-start", center: "center", end: "flex-end" }[e.vertical] ?? "flex-start";
	vestir(no, e);
	no.append(corpo);
}

/**
 * O object-fit "cover" descarta o que passa do quadro. Aqui a imagem ganha o tamanho que teria
 * cobrindo o quadro, mas inteira, para que a escala menor que 1 revele o resto dela.
 */
function soltarDoQuadro(quadro, img, e) {
	if (!img.naturalWidth || !img.naturalHeight) return;
	const razao = img.naturalWidth / img.naturalHeight;
	const w = `max(100cqw, ${100 * razao}cqh)`;
	const h = `max(100cqh, ${100 / razao}cqw)`;
	quadro.style.containerType = "size";
	Object.assign(img.style, {
		position: "relative",
		width: w,
		height: h,
		left: `calc((100cqw - ${w}) * ${e.px / 100})`,
		top: `calc((100cqh - ${h}) * ${e.py / 100})`
	});
}

function desenharImagem(no, e, editor) {
	const quadro = el("div", { class: "ee-quadro" });
	vestir(quadro, e);
	if (e.recuo) quadro.style.padding = `${e.recuo}px`;
	const pontos = vertices(e.recorte);
	if (e.recorte === "elipse") quadro.style.clipPath = "ellipse(50% 50%)";
	else if (pontos) quadro.style.clipPath = `polygon(${pontos.map(([x, y]) => `${x}% ${y}%`).join(",")})`;
	if (e.fundir) no.style.mixBlendMode = "multiply";

	if (e.src) {
		const img = el("img", { alt: "", draggable: "false" });
		Object.assign(img.style, {
			objectFit: ["cover", "contain", "fill"].includes(e.ajuste) ? e.ajuste : "cover",
			objectPosition: `${e.px}% ${e.py}%`,
			transformOrigin: `${e.px}% ${e.py}%`,
			transform: `scale(${e.zoom * (e.espelhar ? -1 : 1)}, ${e.zoom})`,
			filter: filtroCss(e)
		});
		// reduzida no modo "cover", a imagem tem de mostrar as partes que estavam cortadas
		if (e.zoom < 1 && img.style.objectFit === "cover") img.addEventListener("load", () => soltarDoQuadro(quadro, img, e));
		if (ARTISTICOS.includes(e.filtro)) {
			img.classList.add("ee-carregando");
			imagemFiltrada(e)
				.then((url) => (img.src = url))
				.catch(() => {
					// sem acesso aos pixels (outro site sem CORS): mostra o original em cinza
					img.src = e.src;
					img.style.filter = "grayscale(1) contrast(1.3)";
					if (editor) quadro.append(el("div", { class: "ee-aviso" }, L("Imagem.SemFiltro")));
				})
				.finally(() => img.classList.remove("ee-carregando"));
		} else img.src = e.src;
		quadro.append(img);
	} else quadro.append(el("div", { class: "ee-sem-imagem" }, icone("fa-image"), editor && el("span", {}, L("Imagem.Escolher"))));
	no.append(quadro);

	if (e.legenda || editor) {
		const legenda = el("div", { class: "ee-legenda ee-rico", "data-campo": "legenda", "data-vazio": L("Imagem.Legenda") });
		legenda.innerHTML = limparHtml(e.legenda);
		if (!e.legenda) legenda.classList.add("vazia");
		no.append(legenda);
	}
}

export function desenharForma(e) {
	const { w, h } = e;
	const linha = e.forma === "linha";
	const t = Math.max(0, e.traco);
	const tinta = cor(e.tracoCor) || "var(--ee-tinta)";
	const raiz = svg("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", height: "100%", preserveAspectRatio: "none" });
	const fundo = cor(e.fundo) || "none";
	const m = t / 2;
	const criar = () => {
		if (linha) return svg("line", { x1: 0, y1: h / 2, x2: w, y2: h / 2 });
		if (e.forma === "elipse") return svg("ellipse", { cx: w / 2, cy: h / 2, rx: Math.max(0, w / 2 - m), ry: Math.max(0, h / 2 - m) });
		const pontos = vertices(e.forma);
		if (!pontos) return svg("rect", { x: m, y: m, width: Math.max(0, w - t), height: Math.max(0, h - t), rx: e.raio });
		const px = ([x, y]) => `${m + (x / 100) * (w - t)},${m + (y / 100) * (h - t)}`;
		return svg("polygon", { points: pontos.map(px).join(" "), "stroke-linejoin": "round" });
	};
	const forma = criar();
	forma.setAttribute("style", `fill:${linha ? "none" : fundo};stroke:${t ? tinta : "none"};stroke-width:${t}`);
	if (e.tracoEstilo === "dashed") forma.setAttribute("stroke-dasharray", `${t * 4 + 2} ${t * 2 + 3}`);
	if (e.tracoEstilo === "dotted") {
		forma.setAttribute("stroke-dasharray", `0 ${t * 2 + 1}`);
		forma.setAttribute("stroke-linecap", "round");
	}
	raiz.append(forma);
	if (e.tracoEstilo === "double" && t >= 2) {
		// miolo do traço na cor de fundo: sobram duas linhas
		const miolo = criar();
		miolo.setAttribute("style", `fill:none;stroke:${!linha && fundo !== "none" ? fundo : "var(--ee-papel)"};stroke-width:${t / 2.5}`);
		raiz.append(miolo);
	}
	if (e.sombra) raiz.style.filter = "drop-shadow(3px 4px 5px rgba(0, 0, 0, 0.4))";
	return raiz;
}

function desenharCabecalho(no, e, jornal, editor) {
	const campo = (nome, classe) =>
		(jornal[nome] || editor) && el("div", { class: `${classe} ${jornal[nome] ? "" : "vazia"}`, "data-campo": nome, "data-vazio": L(`Jornal.${nome}`) }, jornal[nome]);
	const titulo = campo("nome", "ee-nome");
	if (titulo) Object.assign(titulo.style, { fontFamily: familia(e.fonte) || "var(--ee-f-nome)", fontSize: `${e.tamanho}px` });
	no.style.color = cor(e.cor);
	no.style.padding = `${e.recuo}px`;
	vestir(no, e);
	const partes = [titulo, e.mostrarLema && campo("lema", "ee-lema")];
	if (e.mostrarFaixa) partes.push(el("div", { class: "ee-faixa" }, campo("edicao", ""), campo("data", ""), campo("preco", "")));
	no.append(...partes.filter(Boolean));
}

/** Põe posição, tamanho e giro no nó. Usado também durante o arrasto. */
export function posicionar(no, e) {
	Object.assign(no.style, {
		left: `${e.x}px`,
		top: `${e.y}px`,
		width: `${e.w}px`,
		height: `${e.h}px`,
		transform: e.rot ? `rotate(${e.rot}deg)` : ""
	});
}

export function desenharElemento(e, jornal, { editor = false, documento = null } = {}) {
	const no = el("div", { class: `ee-el ee-${e.tipo}`, "data-id": e.id });
	posicionar(no, e);
	if (e.opacidade < 1) no.style.opacity = e.opacidade;
	if (e.tipo === "texto") desenharTexto(no, e);
	else if (e.tipo === "imagem") desenharImagem(no, e, editor);
	else if (e.tipo === "forma") no.append(desenharForma(e));
	else desenharCabecalho(no, e, jornal, editor);

	if (editor) {
		if (e.agenda) no.append(el("div", { class: `ee-selo ${venceu(e.agenda, agora()) ? "" : "pendente"}` }, icone("fa-clock")));
	} else {
		if (e.link) {
			no.classList.add("ee-com-link");
			no.dataset.eeLink = e.link;
			no.tabIndex = 0;
			no.setAttribute("role", "link");
		}
		// a troca espera o nó entrar na janela
		no.pronto = new Promise((ok) => setTimeout(ok)).then(() =>
			Promise.all([...no.querySelectorAll(".ee-rico")].map((t) => enriquecer(t, documento).catch((erro) => console.error("extra-extra | links", erro))))
		);
	}
	return no;
}

/** Página pronta, em tamanho natural. No leitor, elementos agendados só entram na hora marcada. */
export function desenharPagina(jornal, indice, opcoes = {}) {
	const tema = TEMAS[jornal.tema] ?? TEMAS.classico;
	const cores = coresDe(jornal);
	const no = el("div", {
		class: `ee-pagina ee-tema-${jornal.tema} ${tema.escuro ? "ee-escuro" : ""} ${jornal.textura ? "ee-textura" : ""} ${opcoes.editor ? "ee-editando" : ""}`,
		style: {
			width: `${jornal.largura}px`,
			height: `${jornal.altura}px`,
			"--ee-papel": cores.papel,
			"--ee-tinta": cores.tinta,
			"--ee-destaque": cores.destaque,
			"--ee-f-nome": familia(tema.nome),
			"--ee-f-manchete": familia(tema.manchete),
			"--ee-f-texto": familia(tema.texto)
		}
	});
	for (const e of jornal.paginas[indice]?.elementos ?? []) {
		if (opcoes.editor || venceu(e.agenda, agora())) no.append(desenharElemento(e, jornal, opcoes));
	}
	// quando os links dos textos terminarem de ser montados
	no.pronta = Promise.all([...no.children].map((n) => n.pronto));
	return no;
}

/** Encolhe o nome do jornal quando ele não cabe na largura do cabeçalho. */
export function acomodar(pagina) {
	for (const nome of pagina.querySelectorAll(".ee-nome")) {
		// parte sempre do tamanho pedido: a medida muda quando a fonte termina de carregar
		const tamanho = Number((nome.dataset.tamanho ??= parseFloat(nome.style.fontSize)));
		nome.style.fontSize = `${tamanho}px`;
		// centralizado, o que passa da esquerda não entra em scrollWidth
		nome.style.placeContent = "center start";
		const sobra = nome.scrollWidth > nome.clientWidth + 1;
		if (sobra) nome.style.fontSize = `${Math.floor((tamanho * nome.clientWidth) / nome.scrollWidth)}px`;
		nome.style.placeContent = "";
	}
}

/** Quais elementos agendados já apareceram: muda quando a página precisa ser redesenhada. */
export const assinatura = (jornal) =>
	jornal.paginas.flatMap((p) => p.elementos.filter((e) => e.agenda && venceu(e.agenda, agora())).map((e) => e.id)).join();
