/**
 * Jornais guardados no mundo. Cada edição é um diário (JournalEntry) com o conteúdo nas flags:
 * a permissão do diário decide quem lê, e publicar é dar permissão de Observador a todos.
 */
import { MODULE_ID, FOLHA, L, el } from "./modulo.js";
import { normalizarJornal, normalizarEstado, normalizarAgenda, novaPagina, montarModelo, venceu, copiar, novoId, FORMATOS, TEMAS, MODELOS } from "./modelo.js";
import { agora } from "./pagina.js";

const NIVEL = () => CONST.DOCUMENT_OWNERSHIP_LEVELS;

export const ehJornal = (doc) => !!doc?.flags?.[MODULE_ID]?.jornal;
export const lerJornal = (doc) => normalizarJornal(copiar(doc.flags[MODULE_ID].jornal));
export const lerEstado = (doc) => normalizarEstado(doc.flags[MODULE_ID].estado);
export const jornais = () => game.journal.filter((d) => ehJornal(d) && d.visible);

export const nomeDoDocumento = (j) => [j.nome || L("SemNome"), j.edicao].filter(Boolean).join(" — ");
const textoModelo = (chave) => L(`Modelo.${chave}`);
export const paginaPronta = (modelo, jornal, secao = "") => novaPagina(secao, montarModelo(modelo, jornal, textoModelo));

/** `origem` identifica o jornal que veio de outro mundo (ver arquivo.js). */
export async function criarDocumento(jornal, folder = null, origem = "") {
	return getDocumentClass("JournalEntry").create({
		name: nomeDoDocumento(jornal),
		folder,
		ownership: { default: NIVEL().NONE },
		flags: { core: { sheetClass: FOLHA }, [MODULE_ID]: { jornal, estado: normalizarEstado(), ...(origem && { origem }) } }
	});
}

/** Grava o conteúdo. O nome do diário acompanha o nome e a edição do jornal. */
export function salvarJornal(doc, jornal, opcoes = {}) {
	const mudancas = { [`flags.${MODULE_ID}.jornal`]: jornal };
	if (nomeDoDocumento(jornal) !== nomeDoDocumento(lerJornal(doc))) mudancas.name = nomeDoDocumento(jornal);
	return doc.update(mudancas, opcoes);
}

/** Cópia para a próxima edição, sem publicar. "Nº 7" vira "Nº 8". */
export function novaEdicao(doc) {
	const j = lerJornal(doc);
	j.edicao = /\d+/.test(j.edicao) ? j.edicao.replace(/\d+/, (n) => Number(n) + 1) : j.edicao;
	for (const p of j.paginas) {
		p.id = novoId();
		for (const e of p.elementos) Object.assign(e, { id: novoId(), agenda: null });
	}
	return criarDocumento(j, doc.folder?.id ?? null);
}

/* ---------------- Publicação ---------------- */

export async function publicar(doc, { chat = true, abrir = true } = {}) {
	await doc.update({
		"ownership.default": NIVEL().OBSERVER,
		[`flags.${MODULE_ID}.estado`]: { publicado: true, agenda: null, chat, abrir }
	});
	if (chat) await anunciar(doc);
	if (abrir) await doc.show(false);
}

export const recolher = (doc) =>
	doc.update({ "ownership.default": NIVEL().NONE, [`flags.${MODULE_ID}.estado`]: { ...lerEstado(doc), publicado: false, agenda: null } });

const agendarPublicacao = (doc, agenda, { chat, abrir }) =>
	doc.update({ [`flags.${MODULE_ID}.estado`]: { publicado: false, agenda, chat, abrir } });

function manchete(jornal) {
	for (const e of jornal.paginas[0].elementos) {
		if (e.tipo !== "texto" || !venceu(e.agenda, agora())) continue;
		const h = new DOMParser().parseFromString(e.html, "text/html").querySelector("h1, h2");
		if (h?.textContent.trim()) return h.textContent.trim();
	}
	return "";
}

function anunciar(doc) {
	const j = lerJornal(doc);
	const titulo = manchete(j);
	const cartao = el(
		"div",
		{ class: "ee-anuncio" },
		el("div", { class: "ee-anuncio-grito" }, L("Chat.Grito")),
		el("div", { class: "ee-anuncio-nome" }, nomeDoDocumento(j)),
		titulo && el("div", { class: "ee-anuncio-manchete" }, titulo),
		el("button", { type: "button", "data-ee-abrir": doc.uuid }, L("Chat.Ler"))
	);
	return getDocumentClass("ChatMessage").create({ content: cartao.outerHTML, speaker: { alias: j.nome || L("SemNome") } });
}

/** O mestre ativo publica as edições cuja hora chegou. */
const publicando = new Set();
export async function conferirAgenda() {
	if (!game.users.activeGM?.isSelf) return;
	for (const doc of game.journal.filter(ehJornal)) {
		const estado = lerEstado(doc);
		if (estado.publicado || !estado.agenda || publicando.has(doc.id) || !venceu(estado.agenda, agora())) continue;
		publicando.add(doc.id);
		try {
			await publicar(doc, estado);
			ui.notifications.info(L("Publicar.Saiu", { nome: doc.name }));
		} catch (erro) {
			console.error(`${MODULE_ID} | publicação programada`, erro);
		} finally {
			publicando.delete(doc.id);
		}
	}
}

/* ---------------- Agenda: campos e leitura ---------------- */

const horaDoMundo = (t) => {
	try {
		return String(game.time.calendar.format(t, "timestamp"));
	} catch {
		return `${Math.floor(t / 86400)}d ${Math.floor((t % 86400) / 3600)}h`;
	}
};
export const descreverAgenda = (a) => (a?.modo === "mundo" ? horaDoMundo(a.quando) : a ? new Date(a.quando).toLocaleString(game.i18n.lang) : "");

const paraCampoLocal = (ms) => {
	const d = new Date(ms);
	return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function camposAgenda(agenda, rotuloAgora) {
	const modo = agenda?.modo ?? "agora";
	const opcao = (valor, texto) => el("label", { class: "ee-opcao" }, el("input", { type: "radio", name: "modo", value: valor, checked: modo === valor }), texto);
	const falta = modo === "mundo" ? Math.max(0, agenda.quando - game.time.worldTime) : 0;
	const n = (nome, valor, texto) => el("label", {}, el("input", { type: "number", name: nome, min: 0, step: 1, value: valor }), texto);
	return el(
		"div",
		{ class: "ee-agenda" },
		opcao("agora", rotuloAgora),
		opcao("mundo", L("Agenda.Mundo")),
		el(
			"div",
			{ class: "ee-agenda-campos" },
			n("dias", Math.floor(falta / 86400), L("Agenda.Dias")),
			n("horas", Math.floor((falta % 86400) / 3600), L("Agenda.Horas")),
			n("minutos", Math.floor((falta % 3600) / 60), L("Agenda.Minutos")),
			el("small", {}, L("Agenda.HoraAtual", { hora: horaDoMundo(game.time.worldTime) }))
		),
		opcao("real", L("Agenda.Real")),
		el("div", { class: "ee-agenda-campos" }, el("input", { type: "datetime-local", name: "real", value: paraCampoLocal(modo === "real" ? agenda.quando : Date.now() + 3600000) }))
	);
}

function lerAgenda(form) {
	const d = new FormData(form);
	const modo = d.get("modo");
	if (modo === "mundo") {
		const falta = Number(d.get("dias") || 0) * 86400 + Number(d.get("horas") || 0) * 3600 + Number(d.get("minutos") || 0) * 60;
		return { modo, quando: game.time.worldTime + falta };
	}
	if (modo === "real") return normalizarAgenda({ modo, quando: new Date(d.get("real") || NaN).getTime() });
	return null;
}

/** Janela de diálogo que devolve `ler(form)`, ou null se for fechada. */
export async function dialogo({ titulo, conteudo, ok, icone = "fa-solid fa-check", ler, largura = 460 }) {
	const r = await foundry.applications.api.DialogV2.wait({
		window: { title: titulo },
		classes: ["ee-dialogo"],
		position: { width: largura },
		content: conteudo,
		buttons: [
			{ action: "ok", label: ok, icon: icone, default: true, callback: (_evento, b) => ler(b.form) },
			{ action: "cancelar", label: L("Cancelar"), icon: "fa-solid fa-xmark", callback: () => null }
		],
		rejectClose: false
	});
	// botão sem resultado devolve o próprio nome
	return r && typeof r === "object" ? r : null;
}

export const confirmar = (titulo, texto) =>
	foundry.applications.api.DialogV2.confirm({ window: { title: titulo }, classes: ["ee-dialogo"], content: el("p", {}, texto).outerHTML, rejectClose: false });

/** Pergunta quando um elemento aparece. Devolve undefined se o diálogo for cancelado. */
export async function pedirAgenda(agenda) {
	const r = await dialogo({
		titulo: L("Agenda.Elemento"),
		conteudo: camposAgenda(agenda, L("Agenda.Sempre")).outerHTML,
		ok: L("Aplicar"),
		ler: (form) => ({ agenda: lerAgenda(form), invalida: form.elements.modo.value === "real" && !lerAgenda(form) })
	});
	if (r?.invalida) ui.notifications.warn(L("Agenda.Invalida"));
	return r?.invalida ? undefined : r?.agenda;
}

export async function pedirPublicacao(doc) {
	const estado = lerEstado(doc);
	const marca = (nome, texto) => el("label", { class: "ee-opcao" }, el("input", { type: "checkbox", name: nome, checked: estado[nome] }), texto);
	const r = await dialogo({
		titulo: L("Publicar.Titulo", { nome: doc.name }),
		conteudo: el("div", {}, camposAgenda(estado.agenda, L("Publicar.Agora")), el("hr"), marca("chat", L("Publicar.Chat")), marca("abrir", L("Publicar.Abrir"))).outerHTML,
		ok: L("Publicar.Botao"),
		icone: "fa-solid fa-bullhorn",
		ler: (form) => ({ agenda: lerAgenda(form), invalida: form.elements.modo.value === "real" && !lerAgenda(form), chat: form.elements.chat.checked, abrir: form.elements.abrir.checked })
	});
	if (!r) return;
	if (r.invalida) return ui.notifications.warn(L("Agenda.Invalida"));
	if (!r.agenda || venceu(r.agenda, agora())) return publicar(doc, r);
	await agendarPublicacao(doc, r.agenda, r);
	ui.notifications.info(L("Publicar.Programado", { quando: descreverAgenda(r.agenda) }));
}

/* ---------------- Jornal novo ---------------- */

export async function pedirJornalNovo() {
	const texto = (nome, valor = "") => el("label", { class: "ee-campo" }, el("span", {}, L(`Jornal.${nome}`)), el("input", { type: "text", name: nome, value: valor, required: nome === "nome", autofocus: nome === "nome" }));
	const lista = (nome, rotulo, opcoes) =>
		el("label", { class: "ee-campo" }, el("span", {}, rotulo), el("select", { name: nome }, opcoes.map(([v, t]) => el("option", { value: v }, t))));
	const temas = Object.entries(TEMAS).map(([id, t], i) =>
		el(
			"label",
			{ class: "ee-tema", style: { background: t.papel, color: t.tinta } },
			el("input", { type: "radio", name: "tema", value: id, checked: i === 0 }),
			el("b", { style: { fontFamily: `"${t.nome}"`, color: t.destaque } }, "Extra!"),
			el("span", {}, L(`Tema.${id}`))
		)
	);
	const dados = await dialogo({
		titulo: L("Novo.Titulo"),
		largura: 560,
		conteudo: el(
			"div",
			{ class: "ee-novo" },
			texto("nome"),
			texto("lema"),
			el("div", { class: "ee-tres" }, texto("edicao", L("Novo.Edicao")), texto("data"), texto("preco")),
			el("div", { class: "ee-campo" }, el("span", {}, L("Jornal.tema")), el("div", { class: "ee-temas" }, temas)),
			el(
				"div",
				{ class: "ee-tres" },
				lista("formato", L("Jornal.formato"), Object.keys(FORMATOS).map((f) => [f, L(`Formato.${f}`)])),
				lista("modelo", L("Novo.Modelo"), MODELOS.map((m) => [m, L(`Modelos.${m}`)]))
			)
		).outerHTML,
		ok: L("Novo.Criar"),
		icone: "fa-solid fa-newspaper",
		ler: (form) => Object.fromEntries(new FormData(form))
	});
	if (!dados?.formato) return null;
	const [largura, altura] = FORMATOS[dados.formato];
	const jornal = normalizarJornal({ ...dados, nome: dados.nome.trim() || L("SemNome"), largura, altura });
	jornal.paginas = [paginaPronta(dados.modelo, jornal, L(`Modelos.${dados.modelo === "branco" ? "primeira" : dados.modelo}`))];
	return criarDocumento(jornal);
}
