/**
 * Exporta o jornal como PDF, sem bibliotecas.
 *
 * Cada página é montada fora da tela com o mesmo desenho do leitor, vira um SVG com estilos,
 * fontes e imagens embutidos, depois uma foto em alta resolução, e entra no PDF com os links
 * clicáveis por cima. `montarPdf` é pura (ver testes/pdf.test.mjs).
 */
import { MODULE_ID, L, el } from "./modulo.js";
import { lerLink } from "./modelo.js";
import { desenharPagina, acomodar } from "./pagina.js";

const ESCALA = 2.5; // 900 px de página viram 2250 pontos de imagem
const QUALIDADE = 0.92;
const PT = 0.75; // 96 px = 72 pt
const ESPERA_IMAGENS = 30000;

/* ---------------- Arquivo PDF ---------------- */

const num = (v) => String(Math.round(v * 100) / 100);
const textoPdf = (s) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase()}>`;
const escapar = (s) => s.replace(/[\\()]/g, "\\$&");

/**
 * paginas: [{ jpeg: Uint8Array, px: [w, h], largura, altura, links: [{ x, y, w, h, url | pagina }] }],
 * com medidas em pixels de tela e y para baixo. `pagina` é o índice de destino, a partir de 0.
 */
export function montarPdf(paginas, titulo = "") {
	const partes = [];
	const posicoes = [];
	let tamanho = 0;
	const codificar = new TextEncoder();
	const por = (v) => {
		const bytes = typeof v === "string" ? codificar.encode(v) : v;
		partes.push(bytes);
		tamanho += bytes.length;
	};
	const objeto = (n, dicionario, fluxo) => {
		posicoes[n] = tamanho;
		por(`${n} 0 obj\n${dicionario}\n`);
		if (fluxo) {
			por("stream\n");
			por(fluxo);
			por("\nendstream\n");
		}
		por("endobj\n");
	};
	// 1 catálogo, 2 lista de páginas, 3 informações; depois três objetos por página
	const nPagina = (i) => 4 + i * 3;

	por("%PDF-1.4\n");
	por(new Uint8Array([37, 200, 201, 202, 203, 10])); // avisa que o arquivo é binário
	objeto(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>");
	objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${nPagina(i)} 0 R`).join(" ")}] >>`);
	objeto(3, `<< /Title ${textoPdf(titulo)} /Producer (Extra! Extra!) >>`);
	paginas.forEach((p, i) => {
		const n = nPagina(i);
		const w = p.largura * PT;
		const h = p.altura * PT;
		const anotacoes = p.links
			.filter((l) => l.url || paginas[l.pagina])
			.map((l) => {
				const area = [l.x * PT, h - (l.y + l.h) * PT, (l.x + l.w) * PT, h - l.y * PT].map(num).join(" ");
				const destino = l.url ? `/A << /S /URI /URI (${escapar(l.url)}) >>` : `/Dest [${nPagina(l.pagina)} 0 R /Fit]`;
				return `<< /Type /Annot /Subtype /Link /Rect [${area}] /Border [0 0 0] ${destino} >>`;
			});
		objeto(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R /Annots [${anotacoes.join(" ")}] >>`);
		const desenho = codificar.encode(`q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`);
		objeto(n + 1, `<< /Length ${desenho.length} >>`, desenho);
		objeto(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.px[0]} /Height ${p.px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
	});
	const inicio = tamanho;
	por(`xref\n0 ${posicoes.length}\n0000000000 65535 f \n`);
	for (const p of posicoes.slice(1)) por(`${String(p).padStart(10, "0")} 00000 n \n`);
	por(`trailer\n<< /Size ${posicoes.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${inicio}\n%%EOF\n`);

	const saida = new Uint8Array(tamanho);
	let o = 0;
	for (const p of partes) {
		saida.set(p, o);
		o += p.length;
	}
	return saida;
}

/* ---------------- Página → imagem ---------------- */

export const nomeDeArquivo = (nome) => nome.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim() || "jornal";
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Busca arquivos e devolve data URLs, uma vez cada. */
export function buscador() {
	const guardados = new Map();
	return (url) => {
		if (url.startsWith("data:")) return Promise.resolve(url);
		if (!guardados.has(url)) {
			guardados.set(
				url,
				fetch(url).then(async (r) => {
					if (!r.ok) throw new Error(`${r.status} ${url}`);
					const blob = await r.blob();
					return new Promise((ok, falha) => {
						const leitor = new FileReader();
						leitor.onload = () => ok(leitor.result);
						leitor.onerror = () => falha(leitor.error);
						leitor.readAsDataURL(blob);
					});
				})
			);
		}
		return guardados.get(url);
	};
}

/** Todas as regras das folhas de estilo, inclusive as de @import e @layer. */
function* regras(lista, base) {
	for (const r of lista) {
		if (r.styleSheet) yield* regrasDaFolha(r.styleSheet, base);
		else {
			yield [r, base];
			if (r.cssRules?.length) yield* regras(r.cssRules, base);
		}
	}
}
function* regrasDaFolha(folha, base) {
	let lista;
	try {
		lista = folha.cssRules;
	} catch {
		return; // folha de outro site: o navegador não deixa ler
	}
	if (lista) yield* regras(lista, folha.href ?? base);
}

const nomesDeFonte = (v) => v.split(",").map((f) => f.trim().replace(/^["']|["']$/g, ""));

/** CSS que o estilo calculado não cobre: as fontes em uso e a letra capitular. */
async function cssEmbutido(usadas, buscar) {
	const partes = [];
	const fonte = async (nome, url, descricao) => {
		try {
			partes.push(`@font-face{font-family:"${nome}";src:url("${await buscar(url)}");${descricao}}`);
		} catch (erro) {
			console.warn(`${MODULE_ID} | fonte fora do PDF`, erro);
		}
	};
	const espera = [];
	for (const folha of document.styleSheets) {
		for (const [r, base] of regrasDaFolha(folha, document.baseURI)) {
			if (r.selectorText?.includes(".ee-") && r.selectorText.includes("::first-letter")) partes.push(r.cssText);
			if (!(r instanceof CSSFontFaceRule)) continue;
			const [nome] = nomesDeFonte(r.style.getPropertyValue("font-family"));
			const url = /url\(\s*["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))?.[1];
			if (!url || !usadas.has(nome)) continue;
			const descricao = ["font-weight", "font-style", "unicode-range"].map((p) => [p, r.style.getPropertyValue(p)]).filter(([, v]) => v);
			espera.push(fonte(nome, new URL(url, base).href, descricao.map((d) => d.join(":")).join(";")));
		}
	}
	// as fontes do Foundry são carregadas por código e não aparecem nas folhas de estilo
	for (const definicoes of [CONFIG.fontDefinitions, game.settings.get("core", "fonts")]) {
		for (const [nome, d] of Object.entries(definicoes ?? {})) {
			if (!usadas.has(nome)) continue;
			for (const f of d.fonts ?? []) if (f.urls?.[0]) espera.push(fonte(nome, new URL(f.urls[0], document.baseURI).href, `font-weight:${f.weight ?? 400};font-style:${f.style ?? "normal"}`));
		}
	}
	await Promise.all(espera);
	return partes.join("\n");
}

async function esperarImagens(pagina) {
	const limite = Date.now() + ESPERA_IMAGENS;
	const prontas = () => [...pagina.querySelectorAll("img")].every((i) => i.complete && !i.classList.contains("ee-carregando"));
	while (!prontas() && Date.now() < limite) await pausa(50);
	// o ajuste de tamanho das imagens reduzidas roda no "load", logo depois
	await pausa(50);
}

function lerLinks(pagina, jornal) {
	const origem = pagina.getBoundingClientRect();
	const links = [];
	for (const no of pagina.querySelectorAll("[data-ee-link]")) {
		const link = lerLink(no.dataset.eeLink);
		if (!link || link.tipo === "uuid") continue; // documentos só abrem dentro do Foundry
		let destino;
		if (link.tipo === "pagina") destino = { pagina: link.valor - 1 };
		else {
			try {
				destino = { url: new URL(link.valor).href.replace(/[^\x21-\x7e]/g, encodeURIComponent) };
			} catch {
				continue;
			}
		}
		for (const r of no.matches("a") ? no.getClientRects() : [no.getBoundingClientRect()]) {
			const x = Math.max(0, r.left - origem.left);
			const y = Math.max(0, r.top - origem.top);
			const w = Math.min(jornal.largura, r.right - origem.left) - x;
			const h = Math.min(jornal.altura, r.bottom - origem.top) - y;
			if (w > 0 && h > 0) links.push({ x, y, w, h, ...destino });
		}
	}
	return links;
}

/** Cópia da página com o estilo calculado de cada nó escrito nele mesmo. */
async function copiaSolta(pagina, buscar, faltas) {
	const copia = pagina.cloneNode(true);
	const originais = [pagina, ...pagina.querySelectorAll("*")];
	const copias = [copia, ...copia.querySelectorAll("*")];
	const usadas = new Set(nomesDeFonte(pagina.style.getPropertyValue("--ee-f-nome")));
	const imagens = [];
	originais.forEach((no, i) => {
		const cs = getComputedStyle(no);
		let texto = "";
		// o preenchimento calculado prevaleceria sobre a cor da letra capitular
		for (const p of cs) if (p !== "-webkit-text-fill-color") texto += `${p}:${cs.getPropertyValue(p)};`;
		if (no === pagina) for (const p of pagina.style) if (p.startsWith("--")) texto += `${p}:${pagina.style.getPropertyValue(p)};`;
		copias[i].setAttribute("style", texto);
		for (const f of nomesDeFonte(cs.fontFamily)) usadas.add(f);
		if (no.localName === "img") imagens.push([no, copias[i]]);
	});
	await Promise.all(
		imagens.map(async ([no, nova]) => {
			nova.removeAttribute("srcset");
			try {
				nova.setAttribute("src", await buscar(no.currentSrc || no.src));
			} catch (erro) {
				console.warn(`${MODULE_ID} | imagem fora do PDF`, erro);
				faltas.add(no.src);
				nova.removeAttribute("src");
				nova.style.visibility = "hidden";
			}
		})
	);
	return { copia, usadas };
}

async function fotografar(pagina, { largura, altura }, buscar, faltas) {
	const { copia, usadas } = await copiaSolta(pagina, buscar, faltas);
	const css = await cssEmbutido(usadas, buscar);
	const w = Math.round(largura * ESCALA);
	const h = Math.round(altura * ESCALA);
	const SVG = "http://www.w3.org/2000/svg";
	const raiz = document.createElementNS(SVG, "svg");
	for (const [k, v] of Object.entries({ width: w, height: h, viewBox: `0 0 ${largura} ${altura}`, preserveAspectRatio: "none" })) raiz.setAttribute(k, v);
	const estilo = document.createElementNS(SVG, "style");
	estilo.textContent = css;
	const quadro = document.createElementNS(SVG, "foreignObject");
	quadro.setAttribute("width", largura);
	quadro.setAttribute("height", altura);
	// o idioma guia a separação de sílabas
	quadro.append(el("div", { lang: document.documentElement.lang || game.i18n.lang }, copia));
	raiz.append(estilo, quadro);
	// caracteres de controle são proibidos em XML
	const xml = new XMLSerializer().serializeToString(raiz).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");

	const img = new Image();
	img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
	await img.decode();
	const canvas = el("canvas", { width: w, height: h });
	const ctx = canvas.getContext("2d");
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, w, h);
	ctx.drawImage(img, 0, 0, w, h);
	const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", QUALIDADE));
	if (!blob) throw new Error("o navegador não gerou a imagem da página");
	return { jpeg: new Uint8Array(await blob.arrayBuffer()), px: [w, h] };
}

/* ---------------- Exportação ---------------- */

let exportando = false;

/** Gera e baixa o PDF. Sai o que o leitor mostra agora: elementos ainda não revelados ficam fora. */
export async function exportarPdf(jornal, documento, nome) {
	if (exportando) return;
	exportando = true;
	const total = jornal.paginas.length;
	const aviso = ui.notifications.info(L("Pdf.Gerando"), { progress: true });
	const buscar = buscador();
	const faltas = new Set();
	// mesmas classes das janelas, para a página herdar os mesmos estilos do leitor
	const conteudo = el("section", { class: "window-content" });
	const palco = el("div", { class: "application ee ee-palco", inert: true, "aria-hidden": "true" }, conteudo);
	document.body.append(palco);
	try {
		const paginas = [];
		for (let i = 0; i < total; i++) {
			const pagina = desenharPagina(jornal, i, { documento });
			conteudo.replaceChildren(pagina);
			await pagina.pronta;
			// sem os ícones das janelas, que não fazem sentido no papel
			for (const ic of pagina.querySelectorAll("i[class*='fa-']")) ic.remove();
			await esperarImagens(pagina);
			await document.fonts.ready;
			acomodar(pagina);
			const links = lerLinks(pagina, jornal);
			paginas.push({ ...(await fotografar(pagina, jornal, buscar, faltas)), largura: jornal.largura, altura: jornal.altura, links });
			aviso?.update?.({ pct: (i + 1) / (total + 1) });
		}
		const arquivo = `${nomeDeArquivo(nome)}.pdf`;
		foundry.utils.saveDataToFile(montarPdf(paginas, nome), "application/pdf", arquivo);
		aviso?.update?.({ pct: 1, message: L("Pdf.Pronto", { nome: arquivo }) });
		if (faltas.size) ui.notifications.warn(L("Pdf.ImagensFora", { n: faltas.size }));
	} catch (erro) {
		console.error(`${MODULE_ID} | pdf`, erro);
		aviso?.remove?.();
		ui.notifications.error(L("Pdf.Falha"));
	} finally {
		palco.remove();
		exportando = false;
	}
}
