/** Textos ricos: limpeza do HTML, comandos de formatação e links. */
import { L } from "./modulo.js";
import { lerLink } from "./modelo.js";

const PERMITIDAS = new Set(["P", "BR", "DIV", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "SUB", "SUP", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "UL", "OL", "LI", "A", "HR", "SMALL"]);
const DESCARTADAS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "SVG", "MATH", "HEAD", "TITLE", "META", "LINK", "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA"]);
const ESTILOS = ["color", "background-color", "font-family", "font-size", "font-weight", "font-style", "text-decoration-line", "text-align", "line-height", "letter-spacing", "text-transform", "font-variant-caps"];

/**
 * Mantém só marcas e estilos de texto. O conteúdo vem de colagens e de documentos que outros
 * usuários podem alterar, então é limpo sempre que entra e sempre que é exibido.
 */
export function limparHtml(html) {
	const origem = new DOMParser().parseFromString(`<body>${html ?? ""}</body>`, "text/html").body;
	const destino = document.createElement("div");
	const copiar = (de, para) => {
		for (const no of de.childNodes) {
			if (no.nodeType === 3) { para.append(no.data); continue; }
			if (no.nodeType !== 1) continue;
			const tag = no.tagName.toUpperCase();
			if (DESCARTADAS.has(tag)) continue;
			if (!PERMITIDAS.has(tag)) { copiar(no, para); continue; }
			const novo = document.createElement(tag);
			for (const p of ESTILOS) {
				const v = no.style.getPropertyValue(p);
				if (v && !/url|expression|var\(|[<>\\]/i.test(v)) novo.style.setProperty(p, v);
			}
			if (tag === "A") {
				const link = lerLink(no.dataset.eeLink ?? no.getAttribute("href"));
				if (link) novo.dataset.eeLink = link.texto;
			}
			copiar(no, novo);
			para.append(novo);
		}
	};
	copiar(origem, destino);
	return destino.innerHTML;
}

const EXTRAS = /@\w+\[|\[\[|https?:\/\//;

/** Transforma @UUID[...], [[/r 1d20]] e endereços soltos em links, sem atrasar o desenho. */
export async function enriquecer(no, documento) {
	if (!EXTRAS.test(no.innerHTML)) return;
	const Editor = foundry.applications.ux.TextEditor.implementation;
	const html = await Editor.enrichHTML(no.innerHTML, { secrets: false, relativeTo: documento });
	if (no.isConnected && !no.isContentEditable) no.innerHTML = html;
}

/** Abre um destino de link. `irPara(n)` troca a página do jornal. */
export async function abrirLink(bruto, evento, irPara) {
	const link = lerLink(bruto);
	if (!link) return ui.notifications.warn(L("Link.Invalido"));
	if (link.tipo === "pagina") return irPara?.(link.valor - 1);
	if (link.tipo === "url") return window.open(link.valor, "_blank", "noopener,noreferrer");
	const doc = await fromUuid(link.valor).catch(() => null);
	if (!doc) return ui.notifications.warn(L("Link.NaoEncontrado"));
	return doc._onClickDocumentLink(evento);
}

/* ---------------- Formatação do trecho selecionado ---------------- */

/** Executa um comando de edição no trecho selecionado do texto em edição. */
export function formatar(comando, valor = null) {
	document.execCommand("styleWithCSS", false, true);
	document.execCommand(comando, false, valor);
}

/** O execCommand só conhece tamanhos de 1 a 7: marca com 7 e troca pela medida em pixels. */
export function formatarTamanho(raiz, px) {
	document.execCommand("styleWithCSS", false, false);
	document.execCommand("fontSize", false, "7");
	const novos = [];
	for (const f of raiz.querySelectorAll('font[size="7"]')) {
		const s = document.createElement("span");
		s.style.fontSize = `${px}px`;
		for (const n of f.querySelectorAll("[style]")) n.style.fontSize = "";
		s.append(...f.childNodes);
		f.replaceWith(s);
		novos.push(s);
	}
	if (!novos.length) return;
	// mover os nós desfaz a seleção: refaz, para o próximo comando valer no mesmo trecho
	const sel = window.getSelection();
	sel.setBaseAndExtent(novos[0], 0, novos.at(-1), novos.at(-1).childNodes.length);
}

/** Põe um link no trecho selecionado; sem trecho, insere o texto indicado. Vazio remove. */
export function formatarLink(raiz, destino, texto) {
	if (!destino) return document.execCommand("unlink");
	const sel = window.getSelection();
	if (sel.isCollapsed) {
		const a = document.createElement("a");
		a.dataset.eeLink = destino;
		a.textContent = texto || destino;
		return document.execCommand("insertHTML", false, a.outerHTML);
	}
	document.execCommand("createLink", false, "ee:link");
	for (const a of raiz.querySelectorAll('a[href="ee:link"]')) {
		a.removeAttribute("href");
		a.dataset.eeLink = destino;
	}
}
