/** Janela de leitura: a ficha do diário que guarda o jornal. */
import { L, el, botao } from "./modulo.js";
import { desenharPagina, acomodar, assinatura } from "./pagina.js";
import { ehJornal, lerJornal, lerEstado, pedirPublicacao, recolher, descreverAgenda } from "./jornais.js";
import { abrirLink } from "./texto.js";
import { Editor } from "./editor.js";
import { exportarPdf } from "./pdf.js";

const { DocumentSheetV2 } = foundry.applications.api;

export class Leitor extends DocumentSheetV2 {
	static DEFAULT_OPTIONS = {
		classes: ["ee", "ee-leitor"],
		tag: "div",
		viewPermission: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER,
		position: { width: 760, height: 860 },
		window: { icon: "fa-solid fa-newspaper", resizable: true }
	};

	indice = 0;
	#zoom = null; // null = ajusta à largura da janela
	#observador = null;
	#assinatura = "";

	get title() {
		return this.document.name;
	}

	async _renderHTML() {
		if (!ehJornal(this.document)) return el("div", { class: "ee-vazio" }, L("NaoEhJornal"));
		const jornal = lerJornal(this.document);
		const estado = lerEstado(this.document);
		this.jornal = jornal;
		this.indice = Math.min(this.indice, jornal.paginas.length - 1);
		this.#assinatura = assinatura(jornal);

		const total = jornal.paginas.length;
		const pagina = desenharPagina(jornal, this.indice, { documento: this.document });
		const folha = el("div", { class: "ee-folha" }, pagina);
		const secoes =
			total > 1 &&
			el(
				"select",
				{ "aria-label": L("Leitor.Secoes"), on: { change: (ev) => this.irPara(Number(ev.target.value)) } },
				jornal.paginas.map((p, i) => el("option", { value: i, selected: i === this.indice }, `${i + 1}. ${p.secao || L("Pagina.Numero", { n: i + 1 })}`))
			);
		const dono = this.document.isOwner;
		const situacao = estado.publicado ? L("Estado.Publicado") : estado.agenda ? L("Estado.Programado", { quando: descreverAgenda(estado.agenda) }) : L("Estado.Rascunho");

		return [
			el("div", { class: "ee-mesa", tabindex: 0 }, folha),
			el(
				"div",
				{ class: "ee-barra" },
				botao({ icone: "fa-chevron-left", dica: L("Leitor.Anterior"), acao: () => this.irPara(this.indice - 1), disabled: this.indice === 0 }),
				secoes || el("span", { class: "ee-suave" }, jornal.paginas[0].secao),
				botao({ icone: "fa-chevron-right", dica: L("Leitor.Proxima"), acao: () => this.irPara(this.indice + 1), disabled: this.indice >= total - 1 }),
				el("span", { class: "ee-espaco" }),
				dono && el("span", { class: `ee-situacao ${estado.publicado ? "publicado" : ""}` }, situacao),
				botao({ icone: "fa-magnifying-glass-minus", dica: L("Zoom.Menos"), acao: () => this.#ampliar(1 / 1.2) }),
				botao({ icone: "fa-arrows-left-right-to-line", dica: L("Zoom.Largura"), acao: () => this.#ampliar(null) }),
				botao({ icone: "fa-magnifying-glass-plus", dica: L("Zoom.Mais"), acao: () => this.#ampliar(1.2) }),
				botao({ icone: "fa-file-pdf", dica: L("Pdf.Exportar"), acao: () => exportarPdf(lerJornal(this.document), this.document, this.document.name) }),
				dono && botao({ icone: "fa-pen-nib", texto: L("Editar"), acao: () => Editor.abrir(this.document, this.indice) }),
				// publicar muda a permissão do diário, o que só o mestre pode fazer
				game.user.isGM &&
					!this.document.pack &&
					(estado.publicado
						? botao({ icone: "fa-eye-slash", texto: L("Publicar.Recolher"), acao: () => recolher(this.document) })
						: botao({ icone: "fa-bullhorn", texto: L("Publicar.Botao"), classe: "principal", acao: () => pedirPublicacao(this.document) })),
				estado.publicado && dono && botao({ icone: "fa-eye", dica: L("Publicar.Mostrar"), acao: () => this.document.show(false) })
			)
		];
	}

	_replaceHTML(resultado, conteudo) {
		const rolagem = conteudo.querySelector(".ee-mesa")?.scrollTop ?? 0;
		conteudo.replaceChildren(...[resultado].flat());
		this.rolagem = rolagem;
	}

	async _onFirstRender(contexto, opcoes) {
		await super._onFirstRender(contexto, opcoes);
		const conteudo = this.element.querySelector(".window-content");
		conteudo.addEventListener("click", (ev) => this.#clicar(ev));
		conteudo.addEventListener("keydown", (ev) => {
			if (ev.target.matches("select, input")) return;
			if (ev.key === "Enter" && ev.target.dataset.eeLink) this.#clicar(ev);
			else if (ev.key === "ArrowLeft" || ev.key === "PageUp") this.irPara(this.indice - 1);
			else if (ev.key === "ArrowRight" || ev.key === "PageDown") this.irPara(this.indice + 1);
			else return;
			ev.preventDefault();
			ev.stopPropagation();
		});
		this.#observador = new ResizeObserver(() => this.#ajustar());
		this.#observador.observe(conteudo);
	}

	async _onRender(contexto, opcoes) {
		await super._onRender(contexto, opcoes);
		const pagina = this.element.querySelector(".ee-pagina");
		if (!pagina) return;
		acomodar(pagina);
		document.fonts?.ready.then(() => acomodar(pagina));
		this.#ajustar();
		this.element.querySelector(".ee-mesa").scrollTop = this.rolagem;
	}

	_onClose(opcoes) {
		super._onClose(opcoes);
		this.#observador?.disconnect();
	}

	#ajustar() {
		const mesa = this.element?.querySelector(".ee-mesa");
		const folha = mesa?.querySelector(".ee-folha");
		if (!folha) return;
		const escala = this.#zoom ?? Math.max(0.2, (mesa.clientWidth - 32) / this.jornal.largura);
		this.escala = escala;
		folha.style.width = `${this.jornal.largura * escala}px`;
		folha.style.height = `${this.jornal.altura * escala}px`;
		folha.firstElementChild.style.transform = `scale(${escala})`;
	}

	#ampliar(fator) {
		this.#zoom = fator ? Math.min(4, Math.max(0.2, this.escala * fator)) : null;
		this.#ajustar();
	}

	irPara(i) {
		if (i < 0 || i >= this.jornal.paginas.length || i === this.indice) return;
		this.indice = i;
		this.element.querySelector(".ee-mesa").scrollTop = 0;
		return this.render();
	}

	#clicar(ev) {
		// links do Foundry e rolagens dentro do texto têm tratamento próprio
		if (ev.target.closest("a[data-link], a.inline-roll, a[href]")) return;
		const alvo = ev.target.closest("[data-ee-link]");
		if (!alvo) return;
		ev.preventDefault();
		abrirLink(alvo.dataset.eeLink, ev, (i) => this.irPara(i));
	}

	/** Redesenha se algum elemento agendado apareceu (ou se o relógio do mundo voltou). */
	conferir() {
		if (this.rendered && this.jornal && assinatura(this.jornal) !== this.#assinatura) this.render();
	}
}
