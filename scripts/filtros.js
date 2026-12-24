/**
 * Filtros de imagem.
 *
 * Os ajustes simples (cinza, sépia, brilho, contraste, saturação) usam o filtro CSS. Os
 * artísticos são calculados pixel a pixel num canvas. As funções que recebem ({data, w, h})
 * são puras (ver testes/filtros.test.mjs).
 */

export const ARTISTICOS = ["pb", "lapis", "nanquim", "gravura", "reticula", "pintura", "poster"];
const LADO_MAXIMO = 1100;

const lim = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Brilho, contraste e saturação em porcentagem (100 = sem mudança), como no CSS. */
export function ajustar(data, { brilho = 100, contraste = 100, saturacao = 100 }) {
	const b = brilho / 100;
	const c = contraste / 100;
	const s = saturacao / 100;
	if (b === 1 && c === 1 && s === 1) return;
	for (let i = 0; i < data.length; i += 4) {
		const p = [0, 1, 2].map((k) => lim((data[i + k] * b - 127.5) * c + 127.5));
		const l = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
		for (let k = 0; k < 3; k++) data[i + k] = lim(l + (p[k] - l) * s);
	}
}

/** Estica os tons entre o mais escuro e o mais claro, para fotos escuras não virarem um borrão. */
export function nivelar(data) {
	const contagem = new Uint32Array(256);
	const n = data.length / 4;
	for (let i = 0; i < data.length; i += 4) contagem[Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])]++;
	const corte = n * 0.01;
	let min = 0;
	let max = 255;
	for (let soma = contagem[0]; soma <= corte && min < 255; soma += contagem[++min]);
	for (let soma = contagem[255]; soma <= corte && max > 0; soma += contagem[--max]);
	if (max - min < 16) return;
	const f = 255 / (max - min);
	// e puxa o tom médio para perto do meio da escala
	let media = 0;
	for (let v = 0; v < 256; v++) media += (contagem[v] / n) * (lim((v - min) * f) / 255);
	const gama = Math.min(1.4, Math.max(0.45, Math.log(0.5) / Math.log(Math.min(0.99, Math.max(0.01, media)))));
	for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] = 255 * (lim((data[i] - min) * f) / 255) ** gama;
}

export function luminancia(data, n) {
	const y = new Float32Array(n);
	for (let i = 0, j = 0; i < n; i++, j += 4) y[i] = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
	return y;
}

/** Desfoque de caixa em duas passadas, com janela deslizante. */
export function desfocar(origem, w, h, r) {
	const passada = (src, linhas, tam, passoLinha, passo) => {
		const out = new Float32Array(src.length);
		for (let l = 0; l < linhas; l++) {
			const o = l * passoLinha;
			let soma = 0;
			let n = 0;
			for (let i = 0; i < Math.min(r, tam); i++, n++) soma += src[o + i * passo];
			for (let i = 0; i < tam; i++) {
				if (i + r < tam) { soma += src[o + (i + r) * passo]; n++; }
				if (i - r - 1 >= 0) { soma -= src[o + (i - r - 1) * passo]; n--; }
				out[o + i * passo] = soma / n;
			}
		}
		return out;
	};
	return passada(passada(origem, h, w, w, 1), w, h, 1, w);
}

const cinza = (data, i, v) => { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = lim(v); };

/** Traço de lápis: o claro da imagem dividido pela versão desfocada deixa só os contornos. */
function tracos(y, w, h, forca) {
	const base = desfocar(desfocar(y, w, h, 3 + Math.round(forca * 9)), w, h, 3 + Math.round(forca * 6));
	return y.map((v, i) => Math.min(255, (v * 255) / Math.max(1, base[i])));
}

/** Pintura (filtro de Kuwahara): cada ponto recebe a média do quadrante vizinho mais uniforme. */
function kuwahara(data, w, h, r) {
	const W = w + 1;
	const somas = [0, 1, 2, 3].map(() => new Float64Array(W * (h + 1)));
	const quadrados = new Float64Array(W * (h + 1));
	for (let y = 0; y < h; y++) {
		const linha = [0, 0, 0, 0, 0];
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			const l = (data[i] + data[i + 1] + data[i + 2]) / 3;
			const v = [data[i], data[i + 1], data[i + 2], l];
			const o = (y + 1) * W + x + 1;
			for (let k = 0; k < 4; k++) { linha[k] += v[k]; somas[k][o] = somas[k][o - W] + linha[k]; }
			linha[4] += l * l;
			quadrados[o] = quadrados[o - W] + linha[4];
		}
	}
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let melhor = Infinity;
			let cor = null;
			for (let q = 0; q < 4; q++) {
				const x1 = q & 1 ? x : Math.max(0, x - r);
				const x2 = q & 1 ? Math.min(w, x + r + 1) : x + 1;
				const y1 = q & 2 ? y : Math.max(0, y - r);
				const y2 = q & 2 ? Math.min(h, y + r + 1) : y + 1;
				const n = (x2 - x1) * (y2 - y1);
				const area = (t) => (t[y2 * W + x2] - t[y1 * W + x2] - t[y2 * W + x1] + t[y1 * W + x1]) / n;
				const media = area(somas[3]);
				const variancia = area(quadrados) - media * media;
				if (variancia < melhor) { melhor = variancia; cor = [area(somas[0]), area(somas[1]), area(somas[2])]; }
			}
			const i = (y * w + x) * 4;
			data[i] = cor[0];
			data[i + 1] = cor[1];
			data[i + 2] = cor[2];
		}
	}
}

/** Aplica um filtro artístico em `data` (RGBA). A intensidade vai de 0 a 100. */
export function aplicarArtistico(data, w, h, filtro, intensidade = 50) {
	const t = intensidade / 100;
	const n = w * h;
	if (filtro === "pintura") return kuwahara(data, w, h, 2 + Math.round(t * 6));
	if (filtro === "poster") {
		const niveis = 7 - Math.round(t * 5);
		// os degraus valem para o claro e escuro; o matiz é mantido
		const claro = luminancia(data, n);
		for (let i = 0; i < n; i++) {
			const alvo = (Math.round((claro[i] / 255) * (niveis - 1)) / (niveis - 1)) * 255;
			const f = alvo / Math.max(1, claro[i]);
			for (let k = 0; k < 3; k++) data[i * 4 + k] = lim(data[i * 4 + k] * f);
		}
		return;
	}
	const y = luminancia(data, n);
	if (filtro === "pb") {
		for (let i = 0; i < n; i++) cinza(data, i, y[i] < 40 + t * 175 ? 0 : 255);
	} else if (filtro === "lapis") {
		const p = tracos(y, w, h, t);
		for (let i = 0; i < n; i++) {
			// grão do papel, sempre igual para a mesma imagem
			const grao = ((Math.imul(i, 2654435761) >>> 24) / 255 - 0.5) * 22 * (1 - p[i] / 400);
			cinza(data, i, 255 * (p[i] / 255) ** (1.5 + t * 2.5) - (255 - y[i]) * 0.14 + grao);
		}
	} else if (filtro === "nanquim") {
		const p = tracos(y, w, h, 0.25);
		for (let i = 0; i < n; i++) cinza(data, i, p[i] < 200 + t * 45 || y[i] < 20 + t * 45 ? 18 : 255);
	} else if (filtro === "gravura") {
		// linhas onduladas que engrossam no escuro; hachura cruzada nas sombras
		const passo = 9 - t * 5;
		for (let j = 0; j < h; j++) {
			for (let x = 0; x < w; x++) {
				const i = j * w + x;
				const v = y[i] / 255;
				const onda = Math.sin(((j + x * 0.35 + Math.sin(x / 37) * 3) * 2 * Math.PI) / passo) * 0.5 + 0.5;
				const cruzada = Math.sin(((j - x * 0.8) * 2 * Math.PI) / passo) * 0.5 + 0.5;
				const tinta = Math.max(0, Math.min(1, (onda - v) * 4 + 0.4));
				const extra = v < 0.32 ? Math.max(0, Math.min(1, (cruzada - v * 2.4) * 4)) : 0;
				cinza(data, i, v > 0.93 ? 255 : 255 - 230 * Math.max(tinta, extra));
			}
		}
	} else if (filtro === "reticula") {
		const passo = 4 + t * 7;
		const c = Math.SQRT1_2;
		const media = desfocar(y, w, h, Math.max(1, Math.round(passo / 3)));
		for (let j = 0; j < h; j++) {
			for (let x = 0; x < w; x++) {
				const i = j * w + x;
				const u = (((x + j) * c) % passo + passo) % passo - passo / 2;
				const v = (((j - x) * c) % passo + passo) % passo - passo / 2;
				const raio = Math.sqrt((1 - media[i] / 255) / Math.PI) * passo * 1.22;
				cinza(data, i, 128 + (Math.hypot(u, v) - raio) * 170);
			}
		}
	}
}

/** Filtro CSS equivalente aos ajustes que não precisam de canvas. */
export function filtroCss(e) {
	const p = [];
	if (!ARTISTICOS.includes(e.filtro)) {
		if (e.filtro === "cinza") p.push("grayscale(1)");
		if (e.filtro === "sepia") p.push("sepia(0.85)");
		if (e.brilho !== 100) p.push(`brightness(${e.brilho / 100})`);
		if (e.contraste !== 100) p.push(`contrast(${e.contraste / 100})`);
		if (e.saturacao !== 100) p.push(`saturate(${e.saturacao / 100})`);
	}
	if (e.inverter) p.push("invert(1)");
	return p.join(" ");
}

/* ---------------- Navegador ---------------- */

const cache = new Map();
const CACHE_MAXIMO = 80;

function carregar(src) {
	return new Promise((ok, falha) => {
		const img = new Image();
		if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
		img.onload = () => ok(img);
		img.onerror = () => falha(new Error(`imagem indisponível: ${src}`));
		img.src = src;
	});
}

async function gerar(src, e) {
	const img = await carregar(src);
	const f = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
	const w = Math.max(1, Math.round((img.naturalWidth || 512) * f));
	const h = Math.max(1, Math.round((img.naturalHeight || 512) * f));
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	ctx.drawImage(img, 0, 0, w, h);
	const pixels = ctx.getImageData(0, 0, w, h);
	const { data } = pixels;
	// transparência vira branco nos cálculos, e o recorte original é mantido
	for (let i = 0; i < data.length; i += 4) {
		const a = data[i + 3] / 255;
		if (a < 1) for (let k = 0; k < 3; k++) data[i + k] = data[i + k] * a + 255 * (1 - a);
	}
	if (e.filtro !== "pintura") nivelar(data);
	ajustar(data, e);
	aplicarArtistico(data, w, h, e.filtro, e.intensidade);
	ctx.putImageData(pixels, 0, 0);
	const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
	return URL.createObjectURL(blob);
}

/** URL da imagem com o filtro artístico. Rejeita se a imagem não carregar ou vier sem CORS. */
export function imagemFiltrada(e) {
	const chave = JSON.stringify([e.src, e.filtro, e.intensidade, e.brilho, e.contraste, e.saturacao]);
	if (cache.has(chave)) return cache.get(chave);
	const p = gerar(e.src, e);
	cache.set(chave, p);
	p.catch(() => cache.delete(chave));
	if (cache.size > CACHE_MAXIMO) {
		const [antiga, url] = cache.entries().next().value;
		cache.delete(antiga);
		url.then((u) => setTimeout(() => URL.revokeObjectURL(u), 10000)).catch(() => {});
	}
	return p;
}
