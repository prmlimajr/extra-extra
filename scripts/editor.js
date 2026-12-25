/**
 * Editor visual: a página aparece como será publicada, e tudo é feito sobre ela.
 * As mudanças ficam numa cópia local, gravada sozinha seis segundos depois de mudar.
 */
import { MODULE_ID, L, el, icone, botao, seletor } from "./modulo.js";
import {
	MODELOS, FORMAS, MARGEM, MINIMO, criarElemento, novoId, copiar, coresDe, TEMAS, lerLink,
	redimensionar, redimensionarColuna, colunasDoGrupo, dividir, envolver, linhasDeApoio, prender, alinhar
} from "./modelo.js";
import { desenharPagina, desenharElemento, desenharForma, posicionar, acomodar } from "./pagina.js";
import { limparHtml, formatar, formatarTamanho, formatarLink } from "./texto.js";
import { ARTISTICOS } from "./filtros.js";
import { lerJornal, lerEstado, salvarJornal, paginaPronta, pedirPublicacao, dialogo, confirmar, nomeDoDocumento } from "./jornais.js";
import { exportarPdf } from "./pdf.js";
import { exportarJornal, enviarArquivo } from "./arquivo.js";
import { desenharInspetor, listaDeFontes, campoCor } from "./inspetor.js";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const ALCAS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const SIMPLES = ["nome", "lema", "edicao", "data", "preco"];
const HISTORICO = 80;
const ESPERA_SALVAR = 6000;

let prancheta = [];

export class Editor extends ApplicationV2 {
	static DEFAULT_OPTIONS = {
		classes: ["ee", "ee-janela-editor"],
		position: { width: 1240, height: 860 },
		window: { icon: "fa-solid fa-pen-nib", resizable: true }
	};

	static abertos = new Map();

	static abrir(doc, indice = 0) {
		let app = Editor.abertos.get(doc.uuid);
		if (!app) {
			app = new Editor(doc, indice);
			Editor.abertos.set(doc.uuid, app);
		}
		app.render({ force: true });
		return app;
	}

	constructor(doc, indice) {
		super({ id: `ee-editor-${doc.uuid.replaceAll(".", "-")}` });
		this.documento = doc;
		this.jornal = lerJornal(doc);
		this.indice = Math.min(indice, this.jornal.paginas.length - 1);
		this.selecao = new Set();
		this.zoom = null; // null = ajusta à largura
		this.ima = true;
		this.previa = false;
		this.sujo = false;
		this.ferramenta = null;
		this.desfeitos = [];
		this.refeitos = [];
	}

	#edicao = null; // { id, campo, no, trecho }
	#salvando = false;
	#gravado = null; // último conteúdo gravado daqui, em JSON
	#fila = Promise.resolve(); // uma gravação de cada vez
	#relogio = null;
	#fechando = false;
	#conflito = false; // outra pessoa gravou por cima: só salva se o usuário mandar
	#ultimaChave = null;
	#ultimaHora = 0;
	#pendentes = new Map();
	#arrasto = null;
	#observador = null;
	#aoSelecionar = () => this.#guardarTrecho();

	get title() {
		return L("Editor.Titulo", { nome: this.documento.name });
	}
	get pagina() {
		return this.jornal.paginas[this.indice];
	}
	get selecionados() {
		return this.pagina.elementos.filter((e) => this.selecao.has(e.id));
	}
	elemento(id) {
		return this.pagina.elementos.find((e) => e.id === id);
	}
	#q(seletorCss) {
		return this.element?.querySelector(seletorCss);
	}
	#no(id) {
		return this.#q(`.ee-pagina > [data-id="${CSS.escape(id)}"]`);
	}

	/* ---------------- Janela ---------------- */

	async _renderHTML(_contexto, opcoes) {
		// a estrutura é montada uma vez; depois cada região se redesenha sozinha
		if (!opcoes.isFirstRender) return null;
		return el(
			"div",
			{ class: "ee-editor" },
			el("div", { class: "ee-barra ee-topo" }),
			el("div", { class: "ee-barra ee-formatacao" }),
			el("div", { class: "ee-ferramentas" }),
			el("div", { class: "ee-mesa", tabindex: 0 }, el("div", { class: "ee-folha" })),
			el("div", { class: "ee-inspetor" }),
			el("div", { class: "ee-barra ee-paginas" })
		);
	}

	_replaceHTML(resultado, conteudo) {
		if (resultado) conteudo.replaceChildren(resultado);
	}

	async _onFirstRender(contexto, opcoes) {
		await super._onFirstRender(contexto, opcoes);
		const mesa = this.#q(".ee-mesa");
		mesa.addEventListener("pointerdown", (ev) => this.#pressionar(ev));
		mesa.addEventListener("dblclick", (ev) => this.#doisCliques(ev));
		mesa.addEventListener("dragover", (ev) => ev.preventDefault());
		mesa.addEventListener("drop", (ev) => this.#soltar(ev));
		mesa.addEventListener("wheel", (ev) => {
			if (!ev.ctrlKey && !ev.metaKey) return;
			ev.preventDefault();
			this.#ampliar(ev.deltaY < 0 ? 1.1 : 1 / 1.1);
		}, { passive: false });
		this.element.addEventListener("keydown", (ev) => this.#tecla(ev));
		document.addEventListener("selectionchange", this.#aoSelecionar);
		this.#observador = new ResizeObserver(() => this.zoom === null && this.#ajustarZoom());
		this.#observador.observe(mesa);
		this.redesenhar();
		document.fonts?.ready.then(() => this.rendered && this.desenharFolha());
	}

	async close(opcoes = {}) {
		this.terminarEdicao();
		if (!opcoes.forcar) {
			await this.#fila;
			// o texto que acabou de fechar pode já ter sido gravado
			if (this.sujo && this.#retrato() === this.#gravado) this.sujo = false;
		}
		if (this.sujo && !opcoes.forcar) {
			this.#fechando = true;
			const r = await DialogV2.wait({
				window: { title: this.title },
				classes: ["ee-dialogo"],
				content: el("p", {}, L("Editor.NaoSalvo")).outerHTML,
				buttons: [
					{ action: "salvar", label: L("Salvar"), icon: "fa-solid fa-floppy-disk", default: true },
					{ action: "descartar", label: L("Editor.Descartar"), icon: "fa-solid fa-trash" },
					{ action: "voltar", label: L("Cancelar"), icon: "fa-solid fa-xmark" }
				],
				rejectClose: false
			}).finally(() => (this.#fechando = false));
			if (r === "salvar") {
				if (!(await this.salvar())) return this;
			} else if (r !== "descartar") return this;
		}
		return super.close(opcoes);
	}

	_onClose(opcoes) {
		super._onClose(opcoes);
		clearTimeout(this.#relogio);
		document.removeEventListener("selectionchange", this.#aoSelecionar);
		this.#observador?.disconnect();
		Editor.abertos.delete(this.documento.uuid);
	}

	/** O diário mudou: carrega a versão nova, ou avisa se houver edição por salvar aqui. */
	aoAtualizar(mudancas) {
		if (!mudancas.flags?.[MODULE_ID]) return;
		if (mudancas.flags[MODULE_ID].jornal && !this.#salvando) {
			if (this.sujo || this.#edicao) {
				this.#conflito = true;
				ui.notifications.warn(L("Editor.MudouFora", { nome: this.documento.name }));
			} else {
				this.#conflito = false;
				this.jornal = lerJornal(this.documento);
				this.indice = Math.min(this.indice, this.jornal.paginas.length - 1);
				this.redesenhar();
			}
		}
		this.#desenharTopo();
	}

	salvar() {
		this.terminarEdicao();
		this.#conflito = false;
		return this.#gravar();
	}

	/** Marca a gravação automática. Conta da primeira mudança, para nunca perder mais que esse tempo. */
	#agendarGravacao(espera = ESPERA_SALVAR) {
		if (this.#relogio) return;
		this.#relogio = setTimeout(() => {
			this.#relogio = null;
			if (!this.rendered || !this.sujo || this.#conflito) return;
			// no meio de um arrasto, ou com a pergunta de fechar aberta, espera mais um pouco
			if (this.#arrasto || this.#fechando) return this.#agendarGravacao(500);
			this.#gravar();
		}, espera);
	}

	/** Conteúdo atual em JSON, com o texto que ainda está sendo digitado. */
	#retrato() {
		const ed = this.#edicao;
		if (!ed || ed.no.innerHTML === ed.antes) return JSON.stringify(this.jornal);
		const j = copiar(this.jornal);
		const alvo = SIMPLES.includes(ed.campo) ? j : j.paginas[this.indice].elementos.find((e) => e.id === ed.id);
		if (alvo) alvo[ed.campo] = this.#valorEditado(ed);
		return JSON.stringify(j);
	}

	#gravar() {
		return (this.#fila = this.#fila.then(() => this.#gravarAgora()));
	}

	async #gravarAgora() {
		clearTimeout(this.#relogio);
		this.#relogio = null;
		this.#salvando = true;
		const enviado = this.#retrato();
		try {
			await salvarJornal(this.documento, JSON.parse(enviado));
			// algo pode ter mudado enquanto gravava
			this.#gravado = enviado;
			this.sujo = this.#retrato() !== enviado;
			if (this.sujo) this.#agendarGravacao();
			return true;
		} catch (erro) {
			console.error(`${MODULE_ID} | salvar`, erro);
			ui.notifications.error(L("Editor.FalhaAoSalvar"));
			return false;
		} finally {
			this.#salvando = false;
			this.#desenharTopo();
		}
	}

	/* ---------------- Histórico e mudanças ---------------- */

	/** Guarda o estado atual antes de uma mudança. Mudanças seguidas com a mesma chave viram uma só. */
	registrar(chave = null) {
		const hora = Date.now();
		const junta = chave && chave === this.#ultimaChave && hora - this.#ultimaHora < 900;
		this.#ultimaChave = chave;
		this.#ultimaHora = hora;
		if (!junta) {
			this.desfeitos.push(JSON.stringify(this.jornal));
			if (this.desfeitos.length > HISTORICO) this.desfeitos.shift();
			this.refeitos = [];
		}
		this.#sujar();
	}

	#sujar() {
		this.#agendarGravacao();
		if (this.sujo && !this.#q(".ee-topo [data-desfazer]:disabled")) return;
		this.sujo = true;
		this.#desenharTopo();
	}

	#voltar(de, para) {
		this.terminarEdicao();
		if (!de.length) return;
		para.push(JSON.stringify(this.jornal));
		this.jornal = JSON.parse(de.pop());
		this.indice = Math.min(this.indice, this.jornal.paginas.length - 1);
		this.#ultimaChave = null;
		this.sujo = true;
		this.#agendarGravacao();
		this.redesenhar();
	}
	desfazer() {
		this.#voltar(this.desfeitos, this.refeitos);
	}
	refazer() {
		this.#voltar(this.refeitos, this.desfeitos);
	}

	/** Mudança em dados do jornal ou da página. */
	mudarJornal(fn, chave = null, refazerPainel = false) {
		this.terminarEdicao();
		this.registrar(chave && `jornal-${chave}`);
		fn();
		this.desenharFolha();
		this.#desenharPaginas();
		if (refazerPainel) this.#desenharPainel();
	}

	/** Mudança de propriedades nos elementos selecionados. */
	mudarElementos(props, chave = null, refazerPainel = false) {
		this.terminarEdicao();
		const alvos = this.selecionados;
		if (!alvos.length) return;
		this.registrar(chave && `${chave}-${[...this.selecao].join()}`);
		for (const e of alvos) {
			Object.assign(e, copiar(props));
			this.#agendarDesenho(e);
		}
		this.#desenharSelecao();
		if (refazerPainel) {
			this.#desenharPainel();
			this.#desenharFormatacao();
		}
	}

	/** Filtros artísticos custam caro: espera o controle deslizante parar um instante. */
	#agendarDesenho(e) {
		clearTimeout(this.#pendentes.get(e.id));
		if (!ARTISTICOS.includes(e.filtro)) return this.#redesenharElemento(e.id);
		this.#pendentes.set(e.id, setTimeout(() => this.rendered && this.#redesenharElemento(e.id), 140));
	}

	#redesenharElemento(id) {
		const e = this.elemento(id);
		const antigo = this.#no(id);
		if (!e || !antigo) return;
		const novo = desenharElemento(e, this.jornal, { editor: true });
		// enquanto o filtro é calculado, a imagem anterior continua na tela
		const img = novo.querySelector("img");
		const anterior = antigo.querySelector("img")?.getAttribute("src");
		if (img && !img.getAttribute("src") && anterior) img.src = anterior;
		antigo.replaceWith(novo);
		if (e.tipo === "cabecalho") acomodar(this.#q(".ee-pagina"));
		this.#conferirCorte(e);
	}

	/* ---------------- Desenho das regiões ---------------- */

	redesenhar() {
		if (!this.element) return;
		for (const id of [...this.selecao]) if (!this.elemento(id)) this.selecao.delete(id);
		this.element.querySelector(".ee-editor").classList.toggle("previa", this.previa);
		this.#desenharTopo();
		this.#desenharFerramentas();
		this.desenharFolha();
		this.#desenharPaginas();
		this.#desenharPainel();
		this.#desenharFormatacao();
	}

	#desenharTopo() {
		if (!this.element) return;
		const estado = lerEstado(this.documento);
		this.#q(".ee-topo").replaceChildren(
			botao({ icone: "fa-floppy-disk", texto: L("Salvar"), classe: this.sujo ? "principal" : "", dica: "Ctrl+S", acao: () => this.salvar() }),
			el("span", { class: "ee-suave" }, L(this.#conflito ? "Editor.Pausado" : this.sujo ? "Editor.PorSalvar" : "Editor.Salvo")),
			botao({ icone: "fa-rotate-left", dica: L("Editor.Desfazer"), "data-desfazer": true, disabled: !this.desfeitos.length, acao: () => this.desfazer() }),
			botao({ icone: "fa-rotate-right", dica: L("Editor.Refazer"), disabled: !this.refeitos.length, acao: () => this.refazer() }),
			el("span", { class: "ee-espaco" }),
			botao({ icone: "fa-magnet", dica: L("Editor.Ima"), ativo: this.ima, acao: () => { this.ima = !this.ima; this.#desenharTopo(); } }),
			botao({ icone: "fa-eye", texto: L("Editor.Previa"), ativo: this.previa, acao: () => this.#alternarPrevia() }),
			botao({ icone: "fa-magnifying-glass-minus", dica: L("Zoom.Menos"), acao: () => this.#ampliar(1 / 1.2) }),
			botao({ icone: "fa-arrows-left-right-to-line", dica: L("Zoom.Largura"), acao: () => this.#ampliar(null) }),
			botao({ icone: "fa-magnifying-glass-plus", dica: L("Zoom.Mais"), acao: () => this.#ampliar(1.2) }),
			botao({ icone: "fa-file-export", dica: L("Arquivo.Exportar"), acao: () => this.#exportar() }),
			botao({ icone: "fa-file-pdf", dica: L("Pdf.Exportar"), acao: () => this.#exportarPdf() }),
			...(game.user.isGM && !estado.publicado
				? [botao({ icone: "fa-bullhorn", texto: L("Publicar.Botao"), acao: async () => (!this.sujo || (await this.salvar())) && pedirPublicacao(this.documento) })]
				: [el("span", { class: "ee-situacao publicado" }, estado.publicado ? L("Estado.Publicado") : "")])
		);
	}

	// as duas exportações usam o que está no editor, mesmo o que ainda não foi salvo
	#exportar() {
		this.terminarEdicao();
		return exportarJornal(copiar(this.jornal), this.documento);
	}
	#exportarPdf() {
		this.terminarEdicao();
		return exportarPdf(copiar(this.jornal), this.documento, nomeDoDocumento(this.jornal));
	}

	#alternarPrevia() {
		this.terminarEdicao();
		this.previa = !this.previa;
		this.selecao.clear();
		this.ferramenta = null;
		this.redesenhar();
	}

	desenharFolha() {
		const folha = this.#q(".ee-folha");
		if (!folha) return;
		const pagina = desenharPagina(this.jornal, this.indice, { editor: !this.previa, documento: this.documento });
		const guias = el("div", { class: "ee-margens", style: { inset: `${MARGEM}px` } });
		folha.replaceChildren(pagina, el("div", { class: "ee-sobre" }, !this.previa && guias, el("div", { class: "ee-alcas" }), el("div", { class: "ee-guias" })));
		this.#ajustarZoom();
		acomodar(pagina);
		if (this.previa) return;
		for (const e of this.pagina.elementos) this.#conferirCorte(e);
		this.#desenharSelecao();
	}

	#ajustarZoom() {
		const mesa = this.#q(".ee-mesa");
		const folha = this.#q(".ee-folha");
		if (!folha) return;
		this.escala = this.zoom ?? Math.max(0.2, (mesa.clientWidth - 40) / this.jornal.largura);
		folha.style.width = `${this.jornal.largura * this.escala}px`;
		folha.style.height = `${this.jornal.altura * this.escala}px`;
		folha.style.setProperty("--z", this.escala);
		for (const camada of folha.children) {
			camada.style.width = `${this.jornal.largura}px`;
			camada.style.height = `${this.jornal.altura}px`;
			camada.style.transform = `scale(${this.escala})`;
		}
	}

	#ampliar(fator) {
		this.zoom = fator ? Math.min(4, Math.max(0.2, this.escala * fator)) : null;
		this.#ajustarZoom();
	}

	/** Marca o texto que não cabe na caixa. */
	#conferirCorte(e) {
		if (e.tipo !== "texto") return;
		const no = this.#no(e.id);
		const corpo = no?.querySelector(".ee-corpo");
		if (!corpo) return;
		const sobra = e.colunas > 1 ? corpo.scrollWidth > corpo.clientWidth + 2 : corpo.offsetHeight + 2 * e.recuo > no.clientHeight + 3;
		no.classList.toggle("ee-cortado", sobra);
	}

	#desenharSelecao() {
		const camada = this.#q(".ee-alcas");
		if (!camada) return;
		const sel = this.selecionados;
		const nos = sel.map((e) => {
			const moldura = el("div", { class: `ee-moldura ${e.bloqueado ? "bloqueado" : ""}`, "data-moldura": e.id });
			posicionar(moldura, e);
			if (sel.length === 1 && !e.bloqueado && this.#edicao?.id !== e.id) {
				const alcas = e.forma === "linha" ? ["e", "w"] : ALCAS;
				moldura.append(...alcas.map((a) => el("div", { class: `ee-alca ${a}`, "data-alca": a })), el("div", { class: "ee-alca giro", "data-alca": "giro" }));
			}
			return moldura;
		});
		// contorno do conjunto e divisas arrastáveis entre as colunas
		const cols = colunasDoGrupo(this.pagina.elementos, sel[0]?.grupo);
		if (cols.length > 1 && !this.#edicao) {
			for (const c of cols) {
				if (this.selecao.has(c.id)) continue;
				const irma = el("div", { class: "ee-moldura irma", "data-moldura": c.id });
				posicionar(irma, c);
				nos.push(irma);
			}
			cols.slice(0, -1).forEach((c, i) => {
				const d = cols[i + 1];
				const x = c.x + c.w;
				nos.push(
					el("div", {
						class: "ee-divisa",
						"data-divisa": c.id,
						"data-tooltip": L("Colunas.Divisa"),
						style: { left: `${x}px`, width: `${Math.max(6, d.x - x)}px`, top: `${Math.min(c.y, d.y)}px`, height: `${Math.max(c.h, d.h)}px` }
					})
				);
			});
		}
		camada.replaceChildren(...nos);
	}

	#desenharPainel() {
		const painel = this.#q(".ee-inspetor");
		const rolagem = painel.scrollTop;
		painel.replaceChildren(...desenharInspetor(this));
		painel.scrollTop = rolagem;
	}

	/* ---------------- Ferramentas ---------------- */

	#desenharFerramentas() {
		const escuro = TEMAS[this.jornal.tema].escuro;
		const t = (chave) => L(`Modelo.${chave}`);
		const usar = (nome, tipo, dados, tamanho) => () => this.#usar({ nome, tipo, dados, tamanho });
		const ferr = (nome, ic, tipo, dados, tamanho) =>
			botao({ icone: ic, texto: L(`Ferramenta.${nome}`), ativo: this.ferramenta?.nome === nome, acao: usar(nome, tipo, dados, tamanho) });
		const menu = (nome, ic, itens) => el("details", { class: "ee-menu" }, el("summary", { class: "ee-botao" }, icone(ic), el("span", {}, L(`Ferramenta.${nome}`))), el("div", { class: "ee-itens" }, itens));

		this.#q(".ee-ferramentas").replaceChildren(
			botao({ icone: "fa-arrow-pointer", texto: L("Ferramenta.selecionar"), ativo: !this.ferramenta, acao: () => this.#usar(null) }),
			ferr("texto", "fa-font", "texto", { html: t("corpo") }, [260, 220]),
			menu("colunas", "fa-table-columns", [2, 3, 4, 5].map((n) =>
				botao({ texto: L("Ferramenta.nColunas", { n }), acao: usar("colunas", "texto", { colunasNovas: n, html: t("corpo") }, [this.jornal.largura - 2 * MARGEM, 300]) })
			)),
			ferr("imagem", "fa-image", "imagem", { fundir: !escuro }, [300, 220]),
			menu("formas", "fa-shapes", FORMAS.map((forma) => {
				const desenho = desenharForma(criarElemento("forma", { forma, w: 30, h: 24, traco: 2 }));
				const b = botao({ dica: L(`Forma.${forma}`), classe: "forma", acao: usar("formas", "forma", { forma }, forma === "linha" ? [300, MINIMO] : [160, 160]) });
				b.append(desenho);
				return b;
			})),
			el("hr"),
			ferr("cabecalho", "fa-heading", "cabecalho", {}, [this.jornal.largura - 2 * MARGEM, 170]),
			ferr("manchete", "fa-bold", "texto", { html: t("manchete"), tamanho: 28, alinhamento: "center", entrelinha: 1.05 }, [this.jornal.largura - 2 * MARGEM, 140]),
			ferr("noticia", "fa-newspaper", "texto", { html: t("materia") }, [380, 420]),
			ferr("secao", "fa-bookmark", "texto", { html: t("secao"), tamanho: 20, alinhamento: "left", bordaLargura: 4, bordaEstilo: "double", bordaLados: "tb", vertical: "center" }, [this.jornal.largura - 2 * MARGEM, 56]),
			ferr("citacao", "fa-quote-left", "texto", { html: t("citacao"), tamanho: 20, alinhamento: "center", bordaLargura: 2, bordaLados: "tb", recuo: 10, vertical: "center" }, [240, 150]),
			ferr("anuncio", "fa-rectangle-ad", "texto", { html: t("anuncio"), alinhamento: "center", bordaLargura: 4, bordaEstilo: "double", recuo: 14, vertical: "center" }, [260, 180])
		);
	}

	#usar(ferramenta) {
		this.terminarEdicao();
		this.ferramenta = ferramenta;
		if (ferramenta) this.selecionar([]);
		this.#desenharFerramentas();
		this.#q(".ee-mesa").classList.toggle("ee-criando", !!ferramenta);
	}

	#criar(area) {
		const { tipo, dados, tamanho } = this.ferramenta;
		const { colunasNovas, ...props } = dados;
		if (area.w < 8 && area.h < 8) {
			// clique simples: tamanho padrão, sem sair da folha
			const [w, h] = tamanho;
			area = { x: Math.max(0, Math.min(area.x, this.jornal.largura - w)), y: Math.max(0, Math.min(area.y, this.jornal.altura - h)), w, h };
		}
		area.w = Math.max(area.w, 30);
		area.h = props.forma === "linha" ? MINIMO : Math.max(area.h, 24);
		this.registrar();
		const grupo = colunasNovas ? novoId() : "";
		const novos = colunasNovas ? dividir(area, colunasNovas).map((r) => criarElemento(tipo, { ...props, ...r, grupo })) : [criarElemento(tipo, { ...props, ...area })];
		this.pagina.elementos.push(...novos);
		this.#usar(null);
		this.desenharFolha();
		this.selecionar([novos[0].id]);
		if (tipo === "imagem") this.escolherImagem(novos[0]);
	}

	/* ---------------- Seleção e ações ---------------- */

	selecionar(ids) {
		this.selecao = new Set(ids);
		this.#desenharSelecao();
		this.#desenharPainel();
		this.#desenharFormatacao();
	}

	excluir() {
		if (!this.selecao.size) return;
		this.terminarEdicao();
		this.registrar();
		this.pagina.elementos = this.pagina.elementos.filter((e) => !this.selecao.has(e.id));
		this.selecao.clear();
		this.redesenhar();
	}

	/** Copia com ids novos; colunas do mesmo conjunto continuam juntas num conjunto novo. */
	#clonar(elementos, desvio) {
		const grupos = {};
		return elementos.map((e) => ({ ...copiar(e), id: novoId(), x: e.x + desvio, y: e.y + desvio, grupo: e.grupo && (grupos[e.grupo] ??= novoId()) }));
	}
	#inserir(novos) {
		if (!novos.length) return;
		this.terminarEdicao();
		this.registrar();
		this.pagina.elementos.push(...novos);
		this.desenharFolha();
		this.selecionar(novos.map((e) => e.id));
	}
	duplicar() {
		this.#inserir(this.#clonar(this.selecionados, 16));
	}
	#copiarSelecao() {
		if (this.selecao.size) prancheta = copiar(this.selecionados);
	}

	ordenar(modo) {
		this.terminarEdicao();
		this.registrar();
		const lista = this.pagina.elementos;
		const sel = this.selecionados;
		const resto = lista.filter((e) => !this.selecao.has(e.id));
		if (modo === "frente") this.pagina.elementos = [...resto, ...sel];
		else if (modo === "fundo") this.pagina.elementos = [...sel, ...resto];
		else {
			const ordem = modo === "subir" ? [...sel].reverse() : sel;
			const d = modo === "subir" ? 1 : -1;
			for (const e of ordem) {
				const i = lista.indexOf(e);
				const vizinho = lista[i + d];
				if (vizinho && !this.selecao.has(vizinho.id)) [lista[i], lista[i + d]] = [vizinho, e];
			}
		}
		this.desenharFolha();
	}

	/** Aplica { id: {x, y, w, h} } como uma mudança só. */
	#aplicar(mapa) {
		this.terminarEdicao();
		this.registrar();
		for (const [id, r] of Object.entries(mapa)) Object.assign(this.elemento(id), r);
		this.desenharFolha();
		this.#desenharPainel();
	}

	alinhar(modo) {
		this.#aplicar(alinhar(this.selecionados.filter((e) => !e.bloqueado), modo, this.jornal));
	}

	#redistribuir(cols, area, vao) {
		dividir(area, cols.length, vao).forEach((r, i) => Object.assign(cols[i], { x: r.x, w: r.w }));
	}
	#medidas(cols) {
		return { area: envolver(cols), vao: cols.length > 1 ? Math.max(0, cols[1].x - cols[0].x - cols[0].w) : undefined };
	}
	#mudarColunas(fn) {
		this.terminarEdicao();
		this.registrar();
		fn();
		this.redesenhar();
	}
	adicionarColuna() {
		const e = this.selecionados[0];
		this.#mudarColunas(() => {
			e.grupo ||= novoId();
			const cols = colunasDoGrupo(this.pagina.elementos, e.grupo);
			const { area, vao } = this.#medidas(cols);
			const nova = { ...copiar(e), id: novoId(), html: L("Modelo.corpo"), agenda: null, link: "" };
			this.pagina.elementos.push(nova);
			cols.splice(cols.indexOf(e) + 1, 0, nova);
			this.#redistribuir(cols, area, vao);
		});
	}
	removerColuna() {
		const e = this.selecionados[0];
		this.#mudarColunas(() => {
			const cols = colunasDoGrupo(this.pagina.elementos, e.grupo);
			const { area, vao } = this.#medidas(cols);
			this.pagina.elementos = this.pagina.elementos.filter((o) => o !== e);
			this.#redistribuir(cols.filter((c) => c !== e), area, vao);
		});
	}
	igualarColunas() {
		this.#mudarColunas(() => {
			const cols = colunasDoGrupo(this.pagina.elementos, this.selecionados[0].grupo);
			const { area, vao } = this.#medidas(cols);
			this.#redistribuir(cols, area, vao);
			for (const c of cols) Object.assign(c, { y: area.y, h: area.h });
		});
	}
	juntarColunas() {
		this.#mudarColunas(() => {
			const grupo = novoId();
			for (const e of this.selecionados) e.grupo = grupo;
		});
	}

	ajustarAltura() {
		const mapa = {};
		for (const e of this.selecionados) {
			const no = this.#no(e.id);
			const corpo = no?.querySelector(".ee-corpo");
			if (!corpo) continue;
			Object.assign(corpo.style, { height: "auto", columnFill: "balance" });
			mapa[e.id] = { h: Math.max(MINIMO, Math.ceil(corpo.offsetHeight + 2 * e.recuo + no.offsetHeight - no.clientHeight)) };
		}
		this.#aplicar(mapa);
	}

	escolherImagem(e) {
		const FilePicker = foundry.applications.apps.FilePicker.implementation;
		new FilePicker({ type: "image", current: e.src, callback: (caminho) => this.#definirImagem(e.id, { src: caminho }) }).render({ force: true });
	}
	#definirImagem(id, props) {
		if (!this.elemento(id)) return;
		this.registrar();
		Object.assign(this.elemento(id), props);
		this.#redesenharElemento(id);
		this.#desenharPainel();
	}

	/* ---------------- Edição de texto na página ---------------- */

	iniciarEdicao(id, campo, { tudo = false, ponto = null } = {}) {
		this.terminarEdicao();
		const e = this.elemento(id);
		const no = this.#no(id)?.querySelector(`[data-campo="${campo}"]`);
		if (!no || e.bloqueado) return;
		this.selecao = new Set([id]);
		this.#edicao = { id, campo, no, trecho: null, antes: no.innerHTML };
		no.contentEditable = "true";
		no.spellcheck = true;
		no.closest(".ee-el").classList.add("ee-em-edicao");
		no.classList.remove("vazia");
		no.addEventListener("input", () => { this.#sujar(); this.#conferirCorte(e); });
		no.addEventListener("paste", (ev) => {
			ev.preventDefault();
			const html = ev.clipboardData.getData("text/html");
			if (html && !SIMPLES.includes(campo)) document.execCommand("insertHTML", false, limparHtml(html));
			else document.execCommand("insertText", false, ev.clipboardData.getData("text/plain"));
		});
		document.execCommand("defaultParagraphSeparator", false, "p");
		no.focus({ preventScroll: true });
		const sel = window.getSelection();
		const cursor = !tudo && ponto && document.caretRangeFromPoint?.(...ponto);
		if (cursor && no.contains(cursor.startContainer)) {
			sel.removeAllRanges();
			sel.addRange(cursor);
		} else {
			sel.selectAllChildren(no);
			if (!tudo) sel.collapseToEnd();
		}
		this.#desenharSelecao();
		this.#desenharPainel();
		this.#desenharFormatacao();
	}

	terminarEdicao() {
		const ed = this.#edicao;
		if (!ed) return;
		this.#edicao = null;
		const e = this.elemento(ed.id);
		if (e && ed.no.innerHTML !== ed.antes) {
			const simples = SIMPLES.includes(ed.campo);
			const valor = this.#valorEditado(ed);
			this.registrar();
			if (simples) this.jornal[ed.campo] = valor;
			else e[ed.campo] = valor;
			if (simples) this.desenharFolha();
			else this.#redesenharElemento(ed.id);
		} else if (e) this.#redesenharElemento(ed.id);
		this.#desenharSelecao();
		this.#desenharFormatacao();
	}

	#valorEditado({ campo, no }) {
		const texto = no.textContent.trim();
		return SIMPLES.includes(campo) || !texto ? texto : limparHtml(no.innerHTML);
	}

	#guardarTrecho() {
		const sel = window.getSelection();
		if (this.#edicao && sel.rangeCount && this.#edicao.no.contains(sel.anchorNode)) this.#edicao.trecho = sel.getRangeAt(0).cloneRange();
	}

	/** Roda um comando no trecho em edição; sem edição, no texto inteiro dos selecionados. */
	#noTexto(fn) {
		if (this.#edicao) {
			const { no, trecho } = this.#edicao;
			if (SIMPLES.includes(this.#edicao.campo)) return;
			no.focus({ preventScroll: true });
			if (trecho) {
				const sel = window.getSelection();
				sel.removeAllRanges();
				sel.addRange(trecho);
			}
			fn(no);
			this.#sujar();
			return;
		}
		const ids = this.selecionados.filter((e) => e.tipo === "texto").map((e) => e.id);
		for (const id of ids) {
			this.iniciarEdicao(id, "html", { tudo: true });
			if (this.#edicao) fn(this.#edicao.no);
			this.terminarEdicao();
		}
		this.selecionar(ids);
	}

	#desenharFormatacao() {
		const barra = this.#q(".ee-formatacao");
		if (!barra) return;
		const e = this.selecionados[0];
		const temTexto = e && (e.tipo === "texto" || e.tipo === "cabecalho" || this.#edicao);
		if (!temTexto) return barra.replaceChildren(el("span", { class: "ee-suave" }, this.previa ? L("Editor.EmPrevia") : L("Editor.DicaTexto")));

		const rico = this.#edicao && !SIMPLES.includes(this.#edicao.campo);
		// com texto em edição a mudança vale para o trecho; sem edição, para o elemento
		const aplicar = (prop, valor, noTrecho) => (rico ? this.#noTexto(noTrecho) : e.tipo !== "imagem" && this.mudarElementos({ [prop]: valor }, prop));
		const cmd = (ic, comando, dica, valor) => {
			const b = botao({ icone: ic, dica: L(`Formatacao.${dica}`), acao: () => this.#noTexto(() => formatar(comando, valor)) });
			b.addEventListener("pointerdown", (ev) => ev.preventDefault());
			return b;
		};
		const alinha = (ic, comando, valor) => {
			const b = botao({ icone: ic, dica: L(`Formatacao.${comando}`), ativo: !rico && e.alinhamento === valor, acao: () => { aplicar("alinhamento", valor, () => formatar(comando)); if (!rico) this.#desenharFormatacao(); } });
			b.addEventListener("pointerdown", (ev) => ev.preventDefault());
			return b;
		};
		const cores = coresDe(this.jornal);
		const soTexto = e.tipo === "texto" || rico;

		barra.replaceChildren(
			...[
				soTexto && seletor([["", L("Formatacao.Estilo")], ["p", L("Formatacao.p")], ["h1", L("Formatacao.h1")], ["h2", L("Formatacao.h2")], ["h3", L("Formatacao.h3")], ["h4", L("Formatacao.h4")], ["blockquote", L("Formatacao.blockquote")]], "", {
					"aria-label": L("Formatacao.Estilo"),
					on: { change: (ev) => { const v = ev.target.value; if (v) this.#noTexto(() => formatar("formatBlock", v)); ev.target.value = ""; } }
				}),
				seletor(listaDeFontes(), rico ? "" : (e.fonte ?? ""), {
					class: "ee-fonte", "aria-label": L("Formatacao.Fonte"),
					on: { change: (ev) => { const v = ev.target.value; aplicar("fonte", v, () => formatar("fontName", v || "inherit")); } }
				}),
				el("input", {
					type: "number", min: 6, max: 300, value: rico ? "" : e.tamanho, placeholder: "px", "data-tooltip": L("Formatacao.Tamanho"), "aria-label": L("Formatacao.Tamanho"),
					on: { change: (ev) => { const v = Math.min(300, Math.max(6, Number(ev.target.value) || 0)); if (ev.target.value) aplicar("tamanho", v, (no) => formatarTamanho(no, v)); } }
				}),
				campoCor(rico ? "" : e.cor, cores.tinta, (v) => aplicar("cor", v, () => formatar("foreColor", v || cores.tinta)), L("Formatacao.Cor")),
				rico && campoCor("", "#ffe066", (v) => this.#noTexto(() => formatar("hiliteColor", v || "transparent")), L("Formatacao.Realce")),
				...(soTexto
					? [
						cmd("fa-bold", "bold", "bold"), cmd("fa-italic", "italic", "italic"), cmd("fa-underline", "underline", "underline"), cmd("fa-strikethrough", "strikeThrough", "strikeThrough"),
						el("span", { class: "ee-separador" }),
						alinha("fa-align-left", "justifyLeft", "left"), alinha("fa-align-center", "justifyCenter", "center"), alinha("fa-align-right", "justifyRight", "right"), alinha("fa-align-justify", "justifyFull", "justify"),
						el("span", { class: "ee-separador" }),
						cmd("fa-list-ul", "insertUnorderedList", "lista"), cmd("fa-list-ol", "insertOrderedList", "listaNumerada"), cmd("fa-minus", "insertHorizontalRule", "fio"),
						rico && botao({ icone: "fa-link", dica: L("Formatacao.link"), acao: () => this.#pedirLinkTexto() }),
						cmd("fa-eraser", "removeFormat", "limpar")
					]
					: [])
			].filter(Boolean)
		);
	}

	/* ---------------- Links ---------------- */

	async #pedirLink(atual) {
		const r = await dialogo({
			titulo: L("Link.Editar"),
			conteudo: el(
				"div",
				{ class: "ee-novo" },
				el("label", { class: "ee-campo" }, el("span", {}, L("Link.Destino")), el("input", { type: "text", name: "link", value: atual, autofocus: true, placeholder: "https://… / Actor.abc123 / pagina:2" })),
				el("p", { class: "ee-dica" }, L("Link.Dica"))
			).outerHTML,
			ok: L("Aplicar"),
			icone: "fa-solid fa-link",
			ler: (form) => ({ valor: form.elements.link.value.trim() })
		});
		if (!r) return undefined;
		if (!r.valor) return "";
		const link = lerLink(r.valor);
		if (!link) ui.notifications.warn(L("Link.Invalido"));
		return link?.texto;
	}

	async #pedirLinkTexto() {
		this.#guardarTrecho();
		const ed = this.#edicao;
		const dentro = ed?.trecho?.startContainer;
		const a = (dentro?.nodeType === 1 ? dentro : dentro?.parentElement)?.closest("a");
		const destino = await this.#pedirLink(a?.dataset.eeLink ?? "");
		if (destino === undefined || this.#edicao !== ed) return;
		if (a && ed.no.contains(a)) {
			// o cursor já está num link: troca o destino ou desfaz o link inteiro
			if (destino) a.dataset.eeLink = destino;
			else a.replaceWith(...a.childNodes);
			this.#sujar();
		} else this.#noTexto((no) => formatarLink(no, destino));
	}

	async pedirLinkElemento() {
		const destino = await this.#pedirLink(this.selecionados[0]?.link ?? "");
		if (destino !== undefined) this.mudarElementos({ link: destino }, null, true);
	}

	/* ---------------- Mouse ---------------- */

	#ponto(ev) {
		const r = this.#q(".ee-pagina").getBoundingClientRect();
		return { x: (ev.clientX - r.left) / this.escala, y: (ev.clientY - r.top) / this.escala };
	}

	#pressionar(ev) {
		if (ev.button !== 0 || this.previa) return;
		// clique na barra de rolagem da mesa
		if (ev.target === ev.currentTarget && (ev.offsetX > ev.target.clientWidth || ev.offsetY > ev.target.clientHeight)) return;
		if (this.#edicao?.no.contains(ev.target)) return;
		this.terminarEdicao();
		for (const m of this.element.querySelectorAll(".ee-menu[open]")) m.open = false;
		ev.preventDefault();
		this.#q(".ee-mesa").focus({ preventScroll: true });
		const inicio = this.#ponto(ev);

		if (this.ferramenta) return this.#arrastar(ev, { tipo: "criar", inicio });
		const divisa = ev.target.closest("[data-divisa]");
		if (divisa) return this.#arrastar(ev, { tipo: "alca", alca: "e", id: divisa.dataset.divisa, inicio });
		const alca = ev.target.closest("[data-alca]");
		if (alca) return this.#arrastar(ev, { tipo: alca.dataset.alca === "giro" ? "giro" : "alca", alca: alca.dataset.alca, id: [...this.selecao][0], inicio });

		const id = ev.target.closest(".ee-el")?.dataset.id;
		if (!id) {
			if (!ev.shiftKey) this.selecionar([]);
			return this.#arrastar(ev, { tipo: "laco", inicio, base: [...this.selecao] });
		}
		if (ev.shiftKey) {
			const ids = new Set(this.selecao);
			if (!ids.delete(id)) ids.add(id);
			return this.selecionar(ids);
		}
		if (!this.selecao.has(id)) this.selecionar([id]);
		this.#arrastar(ev, { tipo: "mover", inicio });
	}

	#arrastar(ev, arrasto) {
		const mesa = this.#q(".ee-mesa");
		this.#arrasto = arrasto;
		arrasto.originais = copiar(this.pagina.elementos);
		// colunas de um conjunto andam juntas
		const grupos = new Set(this.selecionados.map((e) => e.grupo).filter(Boolean));
		arrasto.ids = arrasto.originais.filter((e) => !e.bloqueado && (this.selecao.has(e.id) || grupos.has(e.grupo))).map((e) => e.id);
		const parados = arrasto.originais.filter((e) => (arrasto.tipo === "mover" ? !arrasto.ids.includes(e.id) : e.id !== arrasto.id));
		arrasto.linhas = linhasDeApoio(this.jornal.largura, this.jornal.altura, parados);

		const mover = (e) => this.#mover(e);
		const fim = (e) => {
			mesa.removeEventListener("pointermove", mover);
			mesa.removeEventListener("pointerup", fim);
			mesa.removeEventListener("pointercancel", fim);
			this.#largar(e);
		};
		mesa.setPointerCapture(ev.pointerId);
		mesa.addEventListener("pointermove", mover);
		mesa.addEventListener("pointerup", fim);
		mesa.addEventListener("pointercancel", fim);
	}

	#mover(ev) {
		const a = this.#arrasto;
		const p = this.#ponto(ev);
		let dx = p.x - a.inicio.x;
		let dy = p.y - a.inicio.y;
		if (!a.andou) {
			if (Math.hypot(dx, dy) * this.escala < 4) return;
			a.andou = true;
			if (["mover", "alca", "giro"].includes(a.tipo)) this.registrar();
		}
		const original = (id) => a.originais.find((e) => e.id === id);
		const tol = this.ima && !ev.altKey ? 6 / this.escala : 0;
		const guias = {};
		const mudou = {};

		if (a.tipo === "criar" || a.tipo === "laco") {
			a.area = { x: Math.min(p.x, a.inicio.x), y: Math.min(p.y, a.inicio.y), w: Math.abs(dx), h: Math.abs(dy) };
			return this.#desenharGuias({}, a.area);
		}
		if (a.tipo === "mover") {
			if (!a.ids.length) return;
			if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
			const c = envolver(a.ids.map(original));
			const v = prender([c.x + dx, c.x + dx + c.w / 2, c.x + dx + c.w], a.linhas.v, tol);
			const h = prender([c.y + dy, c.y + dy + c.h / 2, c.y + dy + c.h], a.linhas.h, tol);
			if (v) { dx += v.d; guias.v = v.linha; }
			if (h) { dy += h.d; guias.h = h.linha; }
			for (const id of a.ids) mudou[id] = { x: original(id).x + dx, y: original(id).y + dy };
		} else if (a.tipo === "giro") {
			const e = original(a.id);
			let g = (Math.atan2(p.y - e.y - e.h / 2, p.x - e.x - e.w / 2) * 180) / Math.PI + 90;
			const reto = Math.round(g / 15) * 15;
			if (ev.shiftKey || (tol && Math.abs(g - reto) < 2.5)) g = reto;
			g = Math.round(((g + 540) % 360) - 180);
			mudou[a.id] = { rot: g };
		} else {
			const e = original(a.id);
			if (!e.rot) {
				const lx = a.alca.includes("e") ? e.x + e.w : a.alca.includes("w") ? e.x : null;
				const ly = a.alca.includes("s") ? e.y + e.h : a.alca.includes("n") ? e.y : null;
				const v = lx !== null && prender([lx + dx], a.linhas.v, tol);
				const h = ly !== null && prender([ly + dy], a.linhas.h, tol);
				if (v) { dx += v.d; guias.v = v.linha; }
				if (h) { dy += h.d; guias.h = h.linha; }
			}
			const conjunto = colunasDoGrupo(a.originais, e.grupo).length > 1;
			if (conjunto) {
				// volta ao original quem deixou de mudar quando o arrasto recua
				for (const c of colunasDoGrupo(a.originais, e.grupo)) mudou[c.id] = { x: c.x, y: c.y, w: c.w, h: c.h };
				Object.assign(mudou, redimensionarColuna(a.originais, a.id, a.alca, dx, dy));
			} else mudou[a.id] = redimensionar(e, a.alca, dx, dy, { proporcao: ev.shiftKey });
		}

		for (const [id, r] of Object.entries(mudou)) {
			const e = Object.assign(this.elemento(id), r);
			// formas são desenhadas na medida; o resto só precisa mudar de lugar
			if (e.tipo === "forma" && "w" in r) this.#redesenharElemento(id);
			else posicionar(this.#no(id), e);
			this.#conferirCorte(e);
		}
		this.#desenharSelecao();
		this.#desenharGuias(guias);
	}

	#desenharGuias({ v, h }, area) {
		this.#q(".ee-guias").replaceChildren(
			...[
				v !== undefined && el("div", { class: "ee-guia v", style: { left: `${v}px` } }),
				h !== undefined && el("div", { class: "ee-guia h", style: { top: `${h}px` } }),
				area && el("div", { class: "ee-laco", style: { left: `${area.x}px`, top: `${area.y}px`, width: `${area.w}px`, height: `${area.h}px` } })
			].filter(Boolean)
		);
	}

	#largar(ev) {
		const a = this.#arrasto;
		this.#arrasto = null;
		this.#desenharGuias({});
		if (a.tipo === "criar") return ev.type === "pointerup" && this.#criar(a.area ?? { ...a.inicio, w: 0, h: 0 });
		if (a.tipo === "laco") {
			if (!a.area) return;
			const r = a.area;
			const dentro = this.pagina.elementos.filter((e) => {
				const c = envolver([e]);
				return c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + c.h > r.y;
			});
			return this.selecionar([...a.base, ...dentro.map((e) => e.id)]);
		}
		if (a.andou) this.#desenharPainel();
	}

	#doisCliques(ev) {
		if (this.previa) return;
		const no = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.closest?.(".ee-pagina > .ee-el") && this.element.contains(n))?.closest(".ee-el");
		const e = no && this.elemento(no.dataset.id);
		if (!e || this.#edicao?.id === e.id) return;
		const campo = document.elementsFromPoint(ev.clientX, ev.clientY).map((n) => n.closest?.("[data-campo]")).find((n) => n && no.contains(n))?.dataset.campo;
		if (campo) return this.iniciarEdicao(e.id, campo, { ponto: [ev.clientX, ev.clientY] });
		if (e.tipo === "texto") return this.iniciarEdicao(e.id, "html");
		if (e.tipo === "imagem" && !e.bloqueado) return this.escolherImagem(e);
	}

	/** Imagens do computador, imagens da barra lateral e documentos soltos sobre a página. */
	async #soltar(ev) {
		if (this.previa) return;
		ev.preventDefault();
		ev.stopPropagation();
		const p = this.#ponto(ev);
		const alvo = this.elemento(ev.target.closest(".ee-el")?.dataset.id);
		const arquivo = [...(ev.dataTransfer.files ?? [])].find((f) => f.type.startsWith("image/"));
		const porImagem = (src, extra = {}) => {
			if (alvo?.tipo === "imagem" && !extra.link) return this.#definirImagem(alvo.id, { src });
			this.#inserir([criarElemento("imagem", { x: p.x - 150, y: p.y - 110, w: 300, h: 220, src, fundir: !TEMAS[this.jornal.tema].escuro, ...extra })]);
		};
		if (arquivo) {
			const caminho = await this.#enviar(arquivo);
			return caminho && porImagem(caminho);
		}
		let dados = {};
		try {
			dados = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev) ?? {};
		} catch {
			return;
		}
		if (dados.type === "Tile" && dados.texture?.src) return porImagem(dados.texture.src);
		if (!dados.uuid) return;
		const doc = await fromUuid(dados.uuid);
		if (!doc) return;
		if (this.#edicao && alvo?.id === this.#edicao.id) return this.#noTexto((no) => formatarLink(no, dados.uuid, doc.name));
		if (alvo) {
			this.selecionar([alvo.id]);
			this.mudarElementos({ link: dados.uuid }, null, true);
			return ui.notifications.info(L("Link.Ligado", { nome: doc.name }));
		}
		const img = doc.img ?? doc.thumb ?? doc.src;
		if (img) porImagem(img, { link: dados.uuid });
	}

	async #enviar(arquivo) {
		const caminho = await enviarArquivo(arquivo);
		if (!caminho) ui.notifications.error(L("Imagem.FalhaEnvio"));
		return caminho;
	}

	/* ---------------- Teclado ---------------- */

	#tecla(ev) {
		const ctrl = ev.ctrlKey || ev.metaKey;
		const k = ev.key.toLowerCase();
		// as teclas do editor não podem mover ou apagar fichas da cena
		ev.stopPropagation();
		if (ctrl && k === "s") {
			ev.preventDefault();
			return this.salvar();
		}
		if (this.#edicao?.no.contains(ev.target)) {
			if (k === "escape" || (k === "enter" && SIMPLES.includes(this.#edicao.campo))) {
				ev.preventDefault();
				this.terminarEdicao();
				this.#q(".ee-mesa").focus({ preventScroll: true });
			} else if (ctrl && k === "k" && !SIMPLES.includes(this.#edicao.campo)) {
				ev.preventDefault();
				this.#pedirLinkTexto();
			}
			return;
		}
		if (ev.target.closest("input, select, textarea") || this.previa) return;

		const passo = ev.shiftKey ? 10 : 1;
		const seta = { arrowleft: [-passo, 0], arrowright: [passo, 0], arrowup: [0, -passo], arrowdown: [0, passo] }[k];
		const naMesa = !!ev.target.closest(".ee-mesa");
		const acao = () => {
			if (ctrl) {
				switch (k) {
					case "z": return ev.shiftKey ? this.refazer() : this.desfazer();
					case "y": return this.refazer();
					case "d": return this.duplicar();
					case "c": return this.#copiarSelecao();
					case "x": this.#copiarSelecao(); return this.excluir();
					case "v": return this.#inserir(this.#clonar(prancheta, 16));
					case "a": return this.selecionar(this.pagina.elementos.map((e) => e.id));
				}
				return false;
			}
			if (!naMesa) return false;
			if (k === "delete" || k === "backspace") return this.excluir();
			if (k === "escape") return this.ferramenta ? this.#usar(null) : this.selecionar([]);
			if (k === "enter" && this.selecao.size === 1) {
				const e = this.selecionados[0];
				const campo = { texto: "html", imagem: "legenda", cabecalho: "nome" }[e.tipo];
				return campo && this.iniciarEdicao(e.id, campo);
			}
			if (seta && this.selecao.size) {
				this.registrar(`seta-${[...this.selecao].join()}`);
				for (const e of this.selecionados) {
					if (e.bloqueado) continue;
					e.x += seta[0];
					e.y += seta[1];
					posicionar(this.#no(e.id), e);
				}
				this.#desenharSelecao();
				return this.#desenharPainel();
			}
			return false;
		};
		if (acao() !== false) ev.preventDefault();
	}

	/* ---------------- Páginas ---------------- */

	#desenharPaginas() {
		const barra = this.#q(".ee-paginas");
		const paginas = this.jornal.paginas;
		barra.replaceChildren(
			...paginas.map((p, i) => botao({ texto: `${i + 1}${p.secao ? `. ${p.secao}` : ""}`, ativo: i === this.indice, acao: () => this.irPara(i) })),
			el(
				"details",
				{ class: "ee-menu acima" },
				el("summary", { class: "ee-botao" }, icone("fa-plus"), el("span", {}, L("Pagina.Nova"))),
				el("div", { class: "ee-itens" }, MODELOS.map((m) => botao({ texto: L(`Modelos.${m}`), acao: () => this.#novaPagina(m) })))
			),
			el("span", { class: "ee-espaco" }),
			botao({ icone: "fa-arrow-left", dica: L("Pagina.Antes"), disabled: this.indice === 0, acao: () => this.#moverPagina(-1) }),
			botao({ icone: "fa-arrow-right", dica: L("Pagina.Depois"), disabled: this.indice === paginas.length - 1, acao: () => this.#moverPagina(1) }),
			botao({ icone: "fa-clone", dica: L("Pagina.Duplicar"), acao: () => this.#duplicarPagina() }),
			botao({ icone: "fa-trash", dica: L("Pagina.Excluir"), classe: "perigo", disabled: paginas.length === 1, acao: () => this.#excluirPagina() })
		);
	}

	irPara(i) {
		this.terminarEdicao();
		this.indice = i;
		this.selecao.clear();
		this.redesenhar();
		this.#q(".ee-mesa").scrollTop = 0;
	}

	#mudarPaginas(fn, destino) {
		this.terminarEdicao();
		this.registrar();
		fn(this.jornal.paginas);
		this.irPara(destino);
	}
	#novaPagina(modelo) {
		const secao = modelo === "branco" ? "" : L(`Modelos.${modelo}`);
		this.#mudarPaginas((ps) => ps.splice(this.indice + 1, 0, paginaPronta(modelo, this.jornal, secao)), this.indice + 1);
	}
	#moverPagina(d) {
		this.#mudarPaginas((ps) => ps.splice(this.indice + d, 0, ...ps.splice(this.indice, 1)), this.indice + d);
	}
	#duplicarPagina() {
		const copia = { ...copiar(this.pagina), id: novoId(), elementos: this.#clonar(this.pagina.elementos, 0) };
		this.#mudarPaginas((ps) => ps.splice(this.indice + 1, 0, copia), this.indice + 1);
	}
	async #excluirPagina() {
		if (!(await confirmar(L("Pagina.Excluir"), L("Pagina.Confirmar", { n: this.indice + 1 })))) return;
		this.#mudarPaginas((ps) => ps.splice(this.indice, 1), Math.max(0, this.indice - 1));
	}
}
