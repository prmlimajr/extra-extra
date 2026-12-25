/**
 * Leva um jornal de um computador para outro num arquivo .json, com as imagens dentro.
 *
 * Cada jornal guarda a identidade de origem: ao voltar para um mundo onde já existe, o arquivo
 * pode atualizar o jornal de lá em vez de criar uma cópia.
 */
import { MODULE_ID, L, el } from "./modulo.js";
import { normalizarJornal, copiar } from "./modelo.js";
import { ehJornal, lerJornal, salvarJornal, criarDocumento, nomeDoDocumento } from "./jornais.js";
import { buscador, nomeDeArquivo } from "./pdf.js";

const FORMATO = "extra-extra/jornal";
const VERSAO_ARQUIVO = 1;
const EXTENSOES = {
	"image/png": "png", "image/apng": "apng", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
	"image/svg+xml": "svg", "image/avif": "avif", "image/bmp": "bmp", "image/tiff": "tiff"
};

/* ---------------- Funções puras (ver testes/arquivo.test.mjs) ---------------- */

const elementosComImagem = (jornal) => jornal.paginas.flatMap((p) => p.elementos.filter((e) => e.tipo === "imagem" && e.src));
export const imagensDe = (jornal) => [...new Set(elementosComImagem(jornal).map((e) => e.src))];

export function trocarImagens(jornal, trocas) {
	for (const e of elementosComImagem(jornal)) e.src = trocas.get(e.src) ?? e.src;
	return jornal;
}

/** Lê o conteúdo do arquivo. Lança um erro cuja mensagem é a chave da tradução. */
export function lerArquivo(texto) {
	let d;
	try {
		d = JSON.parse(texto);
	} catch {
		throw new Error("Arquivo.Invalido");
	}
	if (d?.formato !== FORMATO || typeof d.jornal !== "object" || !d.jornal) throw new Error("Arquivo.Invalido");
	if (!(d.versao <= VERSAO_ARQUIVO)) throw new Error("Arquivo.VersaoNova");
	const imagens = Object.entries(d.imagens ?? {}).filter(([, v]) => typeof v === "string" && partes(v));
	return {
		origem: typeof d.origem === "string" ? d.origem : "",
		exportado: Number.isFinite(d.exportado) ? d.exportado : null,
		jornal: normalizarJornal(d.jornal),
		imagens: new Map(imagens)
	};
}

/** Separa uma data URL de imagem. Devolve null para qualquer outro tipo de arquivo. */
function partes(dataUrl) {
	const [, mime, base64] = /^data:([\w/+.-]+)[^,]*;base64,([A-Za-z0-9+/=]*)$/.exec(dataUrl) ?? [];
	return EXTENSOES[mime] ? { mime, base64, extensao: EXTENSOES[mime] } : null;
}

/** Nome que depende do conteúdo: imagens diferentes nunca se substituem, e a mesma não se repete. */
export function nomeDaImagem(caminho, dataUrl) {
	const { base64, extensao } = partes(dataUrl);
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < base64.length; i++) {
		const c = base64.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	const marca = [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
	const base = caminho.split(/[?#]/)[0].split("/").pop().replace(/\.\w+$/, "").replace(/^[0-9a-f]{16}-/, "").replace(/%[0-9a-f]{2}/gi, "-").replace(/[^\w-]+/g, "-").slice(0, 60);
	return `${marca}-${base || "imagem"}.${extensao}`;
}

/* ---------------- Imagens no servidor ---------------- */

/** Guarda um arquivo na pasta do módulo neste mundo. Devolve o caminho, ou undefined se falhar. */
export async function enviarArquivo(arquivo) {
	const FilePicker = foundry.applications.apps.FilePicker.implementation;
	const pasta = `worlds/${game.world.id}/${MODULE_ID}`;
	await FilePicker.createDirectory("data", pasta).catch(() => {}); // já existe
	const r = await FilePicker.upload("data", pasta, arquivo, {}, { notify: false }).catch(() => null);
	return r?.path;
}

// imagens de outros sites abrem em qualquer computador: basta o endereço
const ehLocal = (src) => {
	try {
		const url = new URL(src, document.baseURI);
		return url.origin === location.origin && url.protocol !== "blob:";
	} catch {
		return false;
	}
};

/* ---------------- Exportar ---------------- */

const origemDe = (doc) => doc.flags[MODULE_ID].origem || doc.uuid;

export async function exportarJornal(jornal, documento) {
	const buscar = buscador();
	const imagens = {};
	let faltas = 0;
	await Promise.all(
		imagensDe(jornal).filter(ehLocal).map(async (src) => {
			const dados = await buscar(src).catch(() => null);
			if (dados && partes(dados)) imagens[src] = dados;
			else faltas++;
		})
	);
	const conteudo = { formato: FORMATO, versao: VERSAO_ARQUIVO, origem: origemDe(documento), exportado: Date.now(), jornal, imagens };
	const nome = `${nomeDeArquivo(nomeDoDocumento(jornal))}.json`;
	foundry.utils.saveDataToFile(JSON.stringify(conteudo), "application/json", nome);
	ui.notifications.info(L("Arquivo.Exportado", { nome }));
	if (faltas) ui.notifications.warn(L("Arquivo.ImagensFora", { n: faltas }));
}

/* ---------------- Importar ---------------- */

const escolherArquivo = () =>
	new Promise((ok) => {
		const campo = el("input", { type: "file", accept: ".json,application/json" });
		campo.addEventListener("change", () => ok(campo.files[0] ?? null));
		campo.addEventListener("cancel", () => ok(null));
		campo.click();
	});

/** Põe as imagens do arquivo neste mundo e acerta os caminhos. Devolve quantas falharam. */
async function receberImagens(jornal, imagens) {
	const buscar = buscador();
	const trocas = new Map();
	let faltas = 0;
	for (const src of imagensDe(jornal)) {
		const dados = imagens.get(src);
		if (!dados) continue;
		const { mime, base64 } = partes(dados);
		// a mesma imagem já está aqui, no mesmo lugar
		const daqui = ehLocal(src) ? await buscar(src).catch(() => null) : null;
		if (daqui?.slice(daqui.indexOf(",") + 1) === base64) continue;
		const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
		const caminho = await enviarArquivo(new File([bytes], nomeDaImagem(src, dados), { type: mime }));
		if (caminho) trocas.set(src, caminho);
		else faltas++;
	}
	trocarImagens(jornal, trocas);
	return faltas;
}

/** "atualizar", "copiar" ou null. */
async function perguntarDestino(doc, exportado) {
	const data = (ms) => (ms ? new Date(ms).toLocaleString(game.i18n.lang) : "?");
	const r = await foundry.applications.api.DialogV2.wait({
		window: { title: L("Arquivo.Importar") },
		classes: ["ee-dialogo"],
		position: { width: 480 },
		content: el(
			"div",
			{},
			el("p", {}, L("Arquivo.JaExiste", { nome: doc.name })),
			el("p", {}, L("Arquivo.Datas", { arquivo: data(exportado), daqui: data(doc._stats?.modifiedTime) }))
		).outerHTML,
		buttons: [
			{ action: "atualizar", label: L("Arquivo.Atualizar"), icon: "fa-solid fa-arrows-rotate", default: true },
			{ action: "copiar", label: L("Arquivo.Copiar"), icon: "fa-solid fa-copy" },
			{ action: "cancelar", label: L("Cancelar"), icon: "fa-solid fa-xmark" }
		],
		rejectClose: false
	});
	return ["atualizar", "copiar"].includes(r) ? r : null;
}

/** Pede um arquivo e devolve o diário criado ou atualizado, ou null. */
export async function importarJornal() {
	const arquivo = await escolherArquivo();
	return arquivo && receberJornal(await arquivo.text());
}

export async function receberJornal(texto) {
	try {
		const { origem, exportado, jornal, imagens } = lerArquivo(texto);
		const existente = origem && game.journal.find((d) => ehJornal(d) && d.isOwner && origemDe(d) === origem);
		const destino = existente ? await perguntarDestino(existente, exportado) : "novo";
		if (!destino) return null;
		const faltas = await receberImagens(jornal, imagens);
		let doc = existente;
		// a cópia ganha identidade própria, para não disputar com o jornal original
		if (destino === "atualizar") await salvarJornal(existente, jornal);
		else doc = await criarDocumento(jornal, null, destino === "novo" ? origem : "");
		ui.notifications.info(L("Arquivo.Importado", { nome: nomeDoDocumento(jornal) }));
		if (faltas) ui.notifications.warn(L("Arquivo.FalhaImagens", { n: faltas }));
		return doc;
	} catch (erro) {
		console.error(`${MODULE_ID} | importar`, erro);
		ui.notifications.error(L(/^Arquivo\.\w+$/.test(erro.message) ? erro.message : "Arquivo.Falha"));
		return null;
	}
}

/** Exporta a versão salva de um diário. */
export const exportarDocumento = (doc) => exportarJornal(copiar(lerJornal(doc)), doc);
