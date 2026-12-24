/**
 * Extra! Extra!
 *
 * Jornais para o mundo do jogo: banca com as edições, janela de leitura para os jogadores,
 * editor visual para o mestre e publicação na hora marcada.
 */
import { MODULE_ID, L, el, icone, log } from "./modulo.js";
import { Leitor } from "./leitor.js";
import { Editor } from "./editor.js";
import { Banca } from "./banca.js";
import { ehJornal, jornais, publicar, recolher, conferirAgenda } from "./jornais.js";

/** Botão no topo do diretório de diários. */
function botaoNoDiretorio(_app, html) {
	const raiz = html instanceof HTMLElement ? html : html?.[0];
	const acoes = raiz?.querySelector(".header-actions");
	if (!acoes || acoes.querySelector(".ee-abrir-banca")) return;
	acoes.append(el("button", { type: "button", class: "ee-abrir-banca", on: { click: () => Banca.abrir() } }, icone("fa-newspaper"), el("span", {}, L("Banca.Titulo"))));
}

/** Passou o tempo (do mundo ou real): publica o que estava programado e mostra o que surgiu. */
function passarTempo() {
	conferirAgenda();
	for (const app of foundry.applications.instances.values()) if (app instanceof Leitor) app.conferir();
}

Hooks.once("init", () => {
	foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.JournalEntry, MODULE_ID, Leitor, {
		makeDefault: false,
		canBeDefault: false,
		label: "EXTRAEXTRA.Ficha"
	});
	Hooks.on("renderJournalDirectory", botaoNoDiretorio);
	Hooks.on("renderChatMessageHTML", (_mensagem, html) => {
		html.querySelector("[data-ee-abrir]")?.addEventListener("click", async (ev) => {
			const doc = await fromUuid(ev.currentTarget.dataset.eeAbrir);
			if (!doc?.visible) return ui.notifications.warn(L("Link.NaoEncontrado"));
			doc.sheet.render({ force: true });
		});
	});

	const redesenharBanca = foundry.utils.debounce(() => Banca.redesenhar(), 80);
	Hooks.on("createJournalEntry", (doc) => ehJornal(doc) && redesenharBanca());
	Hooks.on("updateJournalEntry", (doc, mudancas) => {
		if (!ehJornal(doc)) return;
		redesenharBanca();
		Editor.abertos.get(doc.uuid)?.aoAtualizar(mudancas);
		// recolhido enquanto o jogador lia
		if (!doc.visible && doc._sheet?.rendered) doc._sheet.close();
	});
	Hooks.on("deleteJournalEntry", (doc) => {
		if (!ehJornal(doc)) return;
		redesenharBanca();
		Editor.abertos.get(doc.uuid)?.close({ forcar: true });
	});
	log("inicializado");
});

Hooks.once("ready", () => {
	game.modules.get(MODULE_ID).api = {
		/** Abre a banca de jornais. */
		abrirBanca: () => Banca.abrir(),
		/** Abre o editor de um jornal (diário). */
		editar: (doc) => (ehJornal(doc) && doc.isOwner ? Editor.abrir(doc) : null),
		/** Jornais que o usuário atual pode ler. */
		jornais,
		/** publicar(diario, { chat, abrir }): útil em macros e gatilhos de cena. */
		publicar,
		recolher
	};
	Hooks.on("updateWorldTime", passarTempo);
	setInterval(passarTempo, 20000);
	passarTempo();
	log("pronto");
});
