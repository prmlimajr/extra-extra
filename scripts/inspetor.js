/** Painel lateral do editor: propriedades do jornal, da página ou dos elementos selecionados. */
import { L, el, botao, seletor } from "./modulo.js";
import { FONTES, NOMES_FONTES, TEMAS, FORMATOS, FORMAS, TRACOS, FILTROS, coresDe, trocarFormato, colunasDoGrupo } from "./modelo.js";
import { ARTISTICOS } from "./filtros.js";
import { descreverAgenda, pedirAgenda } from "./jornais.js";

export function listaDeFontes() {
	const proprias = Object.keys(FONTES).map((f) => [f, NOMES_FONTES[f]]);
	const outras = foundry.applications.settings.menus.FontConfig.getAvailableFonts()
		.filter((f) => !FONTES[f])
		.map((f) => [f, f]);
	return [["", L("Campo.FonteDoTema")], ...proprias, ...outras];
}

const paraHex = (v) => {
	if (/^#[0-9a-f]{6}$/i.test(v)) return v;
	const ctx = document.createElement("canvas").getContext("2d");
	ctx.fillStyle = v || "#000000";
	return /^#/.test(ctx.fillStyle) ? ctx.fillStyle : "#000000";
};

/** Seletor de cor com botão para voltar ao padrão. */
export function campoCor(valor, padrao, aoMudar, dica) {
	const entrada = el("input", { type: "color", value: paraHex(valor || padrao), on: { input: (ev) => aoMudar(ev.target.value) } });
	const limpar = botao({
		icone: "fa-rotate-left",
		dica: L("Campo.CorPadrao"),
		classe: "mini",
		acao: () => {
			entrada.value = paraHex(padrao);
			entrada.parentElement.classList.add("padrao");
			aoMudar("");
		}
	});
	entrada.addEventListener("input", () => entrada.parentElement.classList.remove("padrao"));
	return el("span", { class: `ee-cor ${valor ? "" : "padrao"}`, "data-tooltip": dica }, entrada, limpar);
}

const linha = (rotulo, ...campos) => el("label", { class: "ee-linha" }, el("span", {}, rotulo), ...campos);
const grupo = (titulo, ...filhos) => el("fieldset", {}, el("legend", {}, titulo), ...filhos.flat().filter(Boolean));

export function desenharInspetor(editor) {
	const sel = editor.selecionados;
	return sel.length ? painelElementos(editor, sel) : painelJornal(editor);
}

/* ---------------- Jornal e página ---------------- */

function trocarTema(j, tema) {
	Object.assign(j, { tema, cores: { papel: "", tinta: "", destaque: "" } });
	// em papel escuro, a imagem impressa no papel some
	if (TEMAS[tema].escuro) for (const p of j.paginas) for (const e of p.elementos) if (e.tipo === "imagem") e.fundir = false;
}

function painelJornal(editor) {
	const j = editor.jornal;
	const texto = (nome) =>
		linha(L(`Jornal.${nome}`), el("input", { type: "text", value: j[nome], on: { input: (ev) => editor.mudarJornal(() => (j[nome] = ev.target.value), nome) } }));
	const padrao = coresDe({ tema: j.tema });
	const cor = (nome) => linha(L(`Campo.${nome}`), campoCor(j.cores[nome], padrao[nome], (v) => editor.mudarJornal(() => (j.cores[nome] = v), `cor-${nome}`)));
	const formato = Object.entries(FORMATOS).find(([, [w, h]]) => w === j.largura && h === j.altura)?.[0] ?? "";
	return [
		grupo(L("Painel.Jornal"), ["nome", "lema", "edicao", "data", "preco"].map(texto)),
		grupo(
			L("Painel.Aparencia"),
			linha(
				L("Jornal.tema"),
				seletor(Object.keys(TEMAS).map((t) => [t, L(`Tema.${t}`)]), j.tema, {
					on: { change: (ev) => editor.mudarJornal(() => trocarTema(j, ev.target.value), null, true) }
				})
			),
			["papel", "tinta", "destaque"].map(cor),
			linha(L("Campo.textura"), el("input", { type: "checkbox", checked: j.textura, on: { change: (ev) => editor.mudarJornal(() => (j.textura = ev.target.checked)) } })),
			linha(
				L("Jornal.formato"),
				seletor([...(formato ? [] : [["", `${j.largura} × ${j.altura}`]]), ...Object.keys(FORMATOS).map((f) => [f, L(`Formato.${f}`)])], formato, {
					on: { change: (ev) => FORMATOS[ev.target.value] && editor.mudarJornal(() => trocarFormato(j, ...FORMATOS[ev.target.value]), null, true) }
				})
			)
		),
		grupo(
			L("Painel.Pagina"),
			linha(
				L("Campo.secao"),
				el("input", {
					type: "text",
					value: editor.pagina.secao,
					placeholder: L("Campo.secaoExemplo"),
					on: { input: (ev) => editor.mudarJornal(() => (editor.pagina.secao = ev.target.value), "secao") }
				})
			)
		),
		el("p", { class: "ee-dica" }, L("Painel.Dica"))
	];
}

/* ---------------- Elementos ---------------- */

function painelElementos(editor, sel) {
	const e = sel[0];
	const mesmoTipo = sel.every((o) => o.tipo === e.tipo);
	const muda = (nome, valor, refazer) => editor.mudarElementos({ [nome]: valor }, nome, refazer);
	const numero = (nome, { min, max, passo = 1, sufixo } = {}) =>
		linha(
			L(`Campo.${nome}`),
			el("input", {
				type: "number", min, max, step: passo, value: Math.round(e[nome] * 100) / 100,
				on: {
					input: (ev) => {
						const v = Number(ev.target.value);
						if (ev.target.value !== "" && Number.isFinite(v)) muda(nome, Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
					}
				}
			}),
			sufixo && el("small", {}, sufixo)
		);
	const faixa = (nome, min, max, passo = 1) => {
		const saida = el("output", {}, String(e[nome]));
		return linha(
			L(`Campo.${nome}`),
			el("input", { type: "range", min, max, step: passo, value: e[nome], on: { input: (ev) => { saida.value = ev.target.value; muda(nome, Number(ev.target.value)); } } }),
			saida
		);
	};
	const marca = (nome, refazer) => linha(L(`Campo.${nome}`), el("input", { type: "checkbox", checked: e[nome], on: { change: (ev) => muda(nome, ev.target.checked, refazer) } }));
	const escolha = (nome, opcoes, refazer) => linha(L(`Campo.${nome}`), seletor(opcoes, e[nome], { on: { change: (ev) => muda(nome, ev.target.value, refazer) } }));
	const cor = (nome, padrao) => linha(L(`Campo.${nome}`), campoCor(e[nome], padrao, (v) => muda(nome, v)));
	const cores = coresDe(editor.jornal);
	const tracos = TRACOS.map((t) => [t, L(`Traco.${t}`)]);

	const blocos = [];

	blocos.push(
		grupo(
			sel.length > 1 ? L("Painel.Varios", { n: sel.length }) : L(`Tipo.${e.tipo}`),
			el(
				"div",
				{ class: "ee-botoes" },
				[["esquerda", "fa-align-left"], ["centro", "fa-align-center"], ["direita", "fa-align-right"], ["topo", "fa-arrow-up-to-line"], ["meio", "fa-arrows-to-line"], ["base", "fa-arrow-down-to-line"]].map(([modo, ic]) =>
					botao({ icone: ic, dica: L(`Alinhar.${modo}`), acao: () => editor.alinhar(modo) })
				)
			),
			el(
				"div",
				{ class: "ee-botoes" },
				botao({ icone: "fa-angles-up", dica: L("Ordem.Frente"), acao: () => editor.ordenar("frente") }),
				botao({ icone: "fa-angle-up", dica: L("Ordem.Subir"), acao: () => editor.ordenar("subir") }),
				botao({ icone: "fa-angle-down", dica: L("Ordem.Descer"), acao: () => editor.ordenar("descer") }),
				botao({ icone: "fa-angles-down", dica: L("Ordem.Fundo"), acao: () => editor.ordenar("fundo") }),
				botao({ icone: "fa-clone", dica: L("Duplicar"), acao: () => editor.duplicar() }),
				botao({ icone: e.bloqueado ? "fa-lock" : "fa-lock-open", dica: L("Campo.bloqueado"), ativo: e.bloqueado, acao: () => muda("bloqueado", !e.bloqueado, true) }),
				botao({ icone: "fa-trash", dica: L("Excluir"), classe: "perigo", acao: () => editor.excluir() })
			)
		)
	);

	if (mesmoTipo && e.tipo === "texto") blocos.push(...painelTexto(editor, sel, { numero, marca, escolha }));
	if (mesmoTipo && e.tipo === "imagem") blocos.push(...painelImagem(editor, sel, { muda, faixa, marca, escolha }));
	if (mesmoTipo && e.tipo === "forma") {
		blocos.push(
			grupo(
				L("Painel.Forma"),
				escolha("forma", FORMAS.map((f) => [f, L(`Forma.${f}`)]), true),
				e.forma !== "linha" && cor("fundo", cores.papel),
				cor("tracoCor", cores.tinta),
				numero("traco", { min: 0, max: 60 }),
				escolha("tracoEstilo", tracos),
				e.forma === "retangulo" && numero("raio", { min: 0, max: 400 })
			)
		);
	}
	if (mesmoTipo && e.tipo === "cabecalho") blocos.push(grupo(L("Painel.Cabecalho"), marca("mostrarLema"), marca("mostrarFaixa")));

	if (mesmoTipo && e.tipo !== "forma") {
		const lados = [["t", "Topo"], ["d", "Direita"], ["b", "Base"], ["e", "Esquerda"]].map(([l, nome]) =>
			botao({
				texto: L(`Lado.${nome}`),
				ativo: e.bordaLados.includes(l),
				classe: "mini",
				acao: () => muda("bordaLados", e.bordaLados.includes(l) ? e.bordaLados.replace(l, "") : e.bordaLados + l, true)
			})
		);
		blocos.push(
			grupo(
				L("Painel.Caixa"),
				cor("fundo", cores.papel),
				numero("bordaLargura", { min: 0, max: 40 }),
				e.bordaLargura > 0 && [escolha("bordaEstilo", tracos), cor("bordaCor", cores.tinta), el("div", { class: "ee-botoes" }, lados)],
				numero("raio", { min: 0, max: 400 }),
				numero("recuo", { min: 0, max: 200 })
			)
		);
	}

	blocos.push(
		grupo(
			L("Painel.Posicao"),
			sel.length === 1 && el("div", { class: "ee-quatro" }, numero("x"), numero("y"), numero("w", { min: 12 }), numero("h", { min: 12 })),
			numero("rot", { min: -360, max: 360, sufixo: "°" }),
			faixa("opacidade", 0, 1, 0.05),
			marca("sombra")
		),
		grupo(
			L("Painel.Comportamento"),
			linha(
				L("Campo.link"),
				el("span", { class: "ee-valor" }, e.link || L("Nenhum")),
				botao({ icone: "fa-link", dica: L("Link.Editar"), classe: "mini", acao: () => editor.pedirLinkElemento() })
			),
			linha(
				L("Campo.agenda"),
				el("span", { class: "ee-valor" }, e.agenda ? descreverAgenda(e.agenda) : L("Agenda.Sempre")),
				botao({
					icone: "fa-clock",
					dica: L("Agenda.Elemento"),
					classe: "mini",
					acao: async () => {
						const agenda = await pedirAgenda(e.agenda);
						if (agenda !== undefined) muda("agenda", agenda, true);
					}
				})
			)
		)
	);
	return blocos;
}

function painelTexto(editor, sel, { numero, marca, escolha }) {
	const e = sel[0];
	const conjunto = colunasDoGrupo(editor.pagina.elementos, e.grupo);
	const blocos = [
		grupo(
			L("Painel.Texto"),
			numero("entrelinha", { min: 0.7, max: 4, passo: 0.05 }),
			escolha("vertical", [["start", L("Alinhar.topo")], ["center", L("Alinhar.meio")], ["end", L("Alinhar.base")]]),
			marca("capitular"),
			linha(
				L("Campo.colunas"),
				el("input", { type: "number", min: 1, max: 6, value: e.colunas, on: { change: (ev) => editor.mudarElementos({ colunas: Math.min(6, Math.max(1, Math.round(Number(ev.target.value)) || 1)) }, "colunas", true) } })
			),
			e.colunas > 1 && [numero("vao", { min: 0, max: 200 }), marca("fio")],
			el("div", { class: "ee-botoes" }, botao({ icone: "fa-arrows-up-down", texto: L("Texto.AjustarAltura"), acao: () => editor.ajustarAltura() }))
		)
	];
	const podeJuntar = sel.length > 1 && !(conjunto.length && sel.every((o) => o.grupo === e.grupo));
	if (conjunto.length > 1 || podeJuntar || sel.length === 1) {
		blocos.push(
			grupo(
				L("Painel.Colunas"),
				conjunto.length > 1 && el("p", { class: "ee-dica" }, L("Colunas.Dica", { n: conjunto.length })),
				el(
					"div",
					{ class: "ee-botoes" },
					podeJuntar && botao({ icone: "fa-object-group", texto: L("Colunas.Juntar"), acao: () => editor.juntarColunas() }),
					sel.length === 1 && botao({ icone: "fa-plus", texto: L("Colunas.Adicionar"), acao: () => editor.adicionarColuna() }),
					conjunto.length > 1 && [
						sel.length === 1 && botao({ icone: "fa-minus", texto: L("Colunas.Remover"), acao: () => editor.removerColuna() }),
						botao({ icone: "fa-equals", texto: L("Colunas.Igualar"), acao: () => editor.igualarColunas() }),
						botao({ icone: "fa-object-ungroup", texto: L("Colunas.Separar"), acao: () => editor.mudarElementos({ grupo: "" }, null, true) })
					]
				)
			)
		);
	}
	return blocos;
}

function painelImagem(editor, sel, { muda, faixa, marca, escolha }) {
	const e = sel[0];
	return [
		grupo(
			L("Painel.Imagem"),
			sel.length === 1 && el("div", { class: "ee-botoes" }, botao({ icone: "fa-folder-open", texto: L("Imagem.Trocar"), acao: () => editor.escolherImagem(e) })),
			escolha("ajuste", ["cover", "contain", "fill"].map((a) => [a, L(`Ajuste.${a}`)])),
			faixa("px", 0, 100),
			faixa("py", 0, 100),
			faixa("zoom", 0.1, 5, 0.05),
			escolha("recorte", [["", L("Nenhum")], ...FORMAS.filter((f) => !["retangulo", "linha"].includes(f)).map((f) => [f, L(`Forma.${f}`)])]),
			marca("espelhar"),
			marca("fundir")
		),
		grupo(
			L("Painel.Filtros"),
			el("div", { class: "ee-filtros" }, FILTROS.map((f) => botao({ texto: L(`Filtro.${f}`), ativo: e.filtro === f, classe: "mini", acao: () => muda("filtro", f, true) }))),
			ARTISTICOS.includes(e.filtro) && faixa("intensidade", 0, 100),
			faixa("brilho", 0, 200),
			faixa("contraste", 0, 300),
			faixa("saturacao", 0, 300),
			marca("inverter"),
			el(
				"div",
				{ class: "ee-botoes" },
				botao({
					icone: "fa-rotate-left",
					texto: L("Imagem.Original"),
					acao: () => editor.mudarElementos({ filtro: "nenhum", intensidade: 50, brilho: 100, contraste: 100, saturacao: 100, inverter: false }, null, true)
				})
			)
		)
	];
}
