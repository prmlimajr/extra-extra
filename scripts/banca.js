/** Banca de jornais: as edições que o usuário pode ler, com a capa em miniatura. */
import { L, el, botao } from "./modulo.js";
import { desenharPagina, acomodar } from "./pagina.js";
import { jornais, lerJornal, lerEstado, descreverAgenda, pedirJornalNovo, pedirPublicacao, recolher, novaEdicao, confirmar } from "./jornais.js";
import { Editor } from "./editor.js";
import { exportarDocumento, importarJornal } from "./arquivo.js";

const LARGURA_CAPA = 210;

export class Banca extends foundry.applications.api.ApplicationV2 {
	static DEFAULT_OPTIONS = {
		id: "ee-banca",
		classes: ["ee", "ee-janela-banca"],
		position: { width: 780, height: 680 },
		window: { icon: "fa-solid fa-newspaper", resizable: true }
	};

	static #app = null;
	static abrir() {
		Banca.#app ??= new Banca();
		return Banca.#app.render({ force: true });
	}
	static redesenhar() {
		if (Banca.#app?.rendered) Banca.#app.render();
	}

	get title() {
		return L("Banca.Titulo");
	}

	async #novo() {
		const doc = await pedirJornalNovo();
		if (doc) Editor.abrir(doc);
	}

	async #importar() {
		const doc = await importarJornal();
		if (doc) Editor.abrir(doc);
	}

	#cartao(doc) {
		const j = lerJornal(doc);
		const estado = lerEstado(doc);
		const escala = LARGURA_CAPA / j.largura;
		const capa = desenharPagina(j, 0, { documento: doc });
		capa.style.transform = `scale(${escala})`;
		const situacao = estado.publicado ? L("Estado.Publicado") : estado.agenda ? L("Estado.Programado", { quando: descreverAgenda(estado.agenda) }) : L("Estado.Rascunho");
		const mestre = game.user.isGM;
		return el(
			"article",
			{ class: "ee-cartao" },
			el(
				"button",
				{ type: "button", class: "ee-capa", "aria-label": `${L("Ler")}: ${doc.name}`, style: { width: `${LARGURA_CAPA}px`, height: `${Math.min(j.altura * escala, 290)}px` }, on: { click: () => doc.sheet.render({ force: true }) } },
				el("div", { inert: true }, capa)
			),
			el("h3", {}, j.nome || L("SemNome")),
			el("div", { class: "ee-suave" }, [j.edicao, j.data].filter(Boolean).join(" · ")),
			doc.isOwner && el("div", { class: `ee-situacao ${estado.publicado ? "publicado" : ""}` }, situacao),
			doc.isOwner &&
				el(
					"div",
					{ class: "ee-botoes" },
					botao({ icone: "fa-pen-nib", dica: L("Editar"), acao: () => Editor.abrir(doc) }),
					mestre &&
						(estado.publicado
							? botao({ icone: "fa-eye-slash", dica: L("Publicar.Recolher"), acao: () => recolher(doc) })
							: botao({ icone: "fa-bullhorn", dica: L("Publicar.Botao"), acao: () => pedirPublicacao(doc) })),
					mestre && botao({ icone: "fa-copy", dica: L("Banca.NovaEdicao"), acao: async () => Editor.abrir(await novaEdicao(doc)) }),
					botao({ icone: "fa-file-export", dica: L("Arquivo.Exportar"), acao: () => exportarDocumento(doc) }),
					botao({ icone: "fa-trash", dica: L("Excluir"), classe: "perigo", acao: async () => (await confirmar(L("Excluir"), L("Banca.Confirmar", { nome: doc.name }))) && doc.delete() })
				)
		);
	}

	async _renderHTML() {
		const lista = jornais().sort((a, b) => (b._stats?.createdTime ?? 0) - (a._stats?.createdTime ?? 0));
		return el(
			"div",
			{ class: "ee-banca" },
			el(
				"header",
				{ class: "ee-hero" },
				el("div", {}, el("p", {}, L("Banca.Sobretitulo")), el("h1", {}, "Extra! Extra!")),
				game.user.isGM &&
					el(
						"div",
						{ class: "ee-botoes" },
						botao({ icone: "fa-file-import", texto: L("Arquivo.Importar"), acao: () => this.#importar() }),
						botao({ icone: "fa-plus", texto: L("Banca.Novo"), classe: "principal", acao: () => this.#novo() })
					)
			),
			lista.length
				? el("div", { class: "ee-estante" }, lista.map((d) => this.#cartao(d)))
				: el("div", { class: "ee-vazio" }, L(game.user.isGM ? "Banca.VaziaMestre" : "Banca.Vazia"))
		);
	}

	_replaceHTML(resultado, conteudo) {
		const rolagem = conteudo.querySelector(".ee-estante")?.scrollTop ?? 0;
		conteudo.replaceChildren(resultado);
		const estante = conteudo.querySelector(".ee-estante");
		if (estante) estante.scrollTop = rolagem;
	}

	async _onRender(contexto, opcoes) {
		await super._onRender(contexto, opcoes);
		for (const p of this.element.querySelectorAll(".ee-pagina")) acomodar(p);
	}
}
