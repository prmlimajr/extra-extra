/** Constantes e utilidades comuns. */
export const MODULE_ID = "extra-extra";
export const FOLHA = `${MODULE_ID}.Leitor`;

export const L = (chave, dados) => {
	const c = `EXTRAEXTRA.${chave}`;
	return dados ? game.i18n.format(c, dados) : game.i18n.localize(c);
};

export const log = (...args) => console.log(`${MODULE_ID} |`, ...args);

/**
 * Cria um elemento. Atributos: `class`, `style` (objeto), `data` (objeto), `on` (objeto de
 * eventos) e qualquer outro atributo. Filhos em texto entram como texto, nunca como HTML.
 */
export function el(tag, atributos = {}, ...filhos) {
	const no = document.createElement(tag);
	for (const [k, v] of Object.entries(atributos ?? {})) {
		if (v === undefined || v === null || v === false) continue;
		if (k === "class") no.className = v;
		else if (k === "style") {
			for (const [p, x] of Object.entries(v)) {
				if (x === "" || x === undefined || x === null) continue;
				if (p.startsWith("--")) no.style.setProperty(p, x);
				else no.style[p] = x;
			}
		} else if (k === "data") for (const [p, x] of Object.entries(v)) no.dataset[p] = x;
		else if (k === "on") for (const [p, x] of Object.entries(v)) no.addEventListener(p, x);
		else no.setAttribute(k, v === true ? "" : v);
	}
	for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) no.append(f);
	return no;
}

export const icone = (nome) => el("i", { class: `fa-solid ${nome}`, inert: true });

export function botao({ icone: ic, texto, dica, classe = "", acao, ativo, ...resto }) {
	return el(
		"button",
		{
			type: "button",
			class: `ee-botao ${classe} ${ativo ? "ativo" : ""}`,
			"data-tooltip": dica,
			"aria-label": dica ?? texto,
			on: { click: acao },
			...resto
		},
		ic && icone(ic),
		texto && el("span", {}, texto)
	);
}

/** Lista com rótulo: [[valor, texto], ...]. */
export function seletor(opcoes, valor, atributos = {}) {
	return el("select", atributos, opcoes.map(([v, t]) => el("option", { value: v, selected: String(v) === String(valor) }, t)));
}
