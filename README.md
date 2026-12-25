# Extra! Extra!

Módulo do Foundry VTT (v13/v14) para o mestre criar jornais do mundo do jogo: notícias, anúncios, classificados e cartazes de procurado. Funciona com qualquer sistema.

## Como usar

1. No diretório de **Diários**, clique em **Banca de jornais** e depois em **Novo jornal**.
2. Escolha nome, lema, tema, formato e a primeira página. O editor abre com um modelo pronto para alterar.
3. Edite sobre a própria página. As mudanças são salvas sozinhas seis segundos depois de feitas; **Ctrl+S** salva na hora. Num jornal já publicado, os jogadores veem cada salvamento.
4. Clique em **Publicar**. Antes disso, só o mestre vê o jornal.

Cada edição é um diário comum: dá para organizar em pastas, exportar, pôr em compêndio e citar com `@UUID`. Na banca, **Nova edição a partir desta** copia o jornal e soma um ao número.

## Editor

| O quê | Como |
| --- | --- |
| Criar | Escolha a ferramenta à esquerda e arraste na página. Um clique cria no tamanho padrão. |
| Mover, redimensionar, girar | Arraste o elemento, as alças ou a bolinha acima dele. O ímã encaixa nas margens e nos vizinhos (Alt suspende). Shift mantém a proporção. |
| Colunas | **Colunas** cria um conjunto de 2 a 5. Arraste a divisa entre elas: uma cresce e a outra encolhe. A altura vale para todas. O painel adiciona, remove, iguala ou separa. |
| Escrever | Clique duas vezes no texto, na legenda ou no cabeçalho. Com um trecho selecionado, a barra formata só o trecho. Sem edição aberta, formata o elemento inteiro. |
| Texto cortado | A etiqueta vermelha avisa que o texto não coube. Use **Ajustar altura ao texto** ou aumente a caixa. |
| Imagens | Clique duas vezes para escolher, ou solte um arquivo sobre a página (vai para `worlds/<mundo>/extra-extra`). |
| Filtros | Escala de cinza, preto e branco, sépia, lápis, nanquim, gravura, retícula, pintura e pôster, mais brilho, contraste, saturação e negativo. A imagem original não é alterada. |
| Páginas e seções | Na barra de baixo. O nome da seção aparece no índice do leitor. |

Atalhos: Ctrl+Z, Ctrl+Shift+Z, Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+D, Ctrl+A, Ctrl+K (link no trecho), Delete, setas (Shift anda 10) e Esc.

### Links

Textos, imagens e formas aceitam um site, o UUID de um documento do Foundry ou `pagina:2`. Arrastar um ator, item, cena ou diário da barra lateral para um elemento cria o link. No texto também valem `@UUID[...]` e rolagens como `[[/r 1d20]]`.

## Publicação programada

- **O jornal inteiro:** em **Publicar**, escolha daqui a quanto tempo no mundo do jogo ou uma data e hora reais. É preciso haver um mestre conectado na hora. Se não houver, o jornal sai quando o próximo mestre entrar.
- **Um elemento:** em **Link e hora → Aparece**, um elemento de um jornal já publicado pode surgir só no momento marcado.

O Foundry envia os diários a todos os clientes, então um jogador que mexa no console do navegador consegue ler o que ainda não saiu. É a mesma limitação dos diários comuns.

## Editar em outro computador

1. Na banca ou no editor, clique em **Exportar para outro computador**. O arquivo `.json` leva todas as páginas e as imagens guardadas no Foundry.
2. No outro computador, com o módulo ativo, abra a banca e clique em **Importar jornal**. As imagens vão para `worlds/<mundo>/extra-extra`.

O jornal importado entra como rascunho. Se ele já existir no mundo, dá para atualizar o que está lá ou criar uma cópia. Atualizar substitui tudo: não junta mudanças feitas nos dois lados. Links para documentos do Foundry só funcionam onde esses documentos existem, e as horas marcadas no tempo do jogo seguem o relógio de cada mundo.

O arquivo contém também os elementos ainda não revelados, então não o entregue aos jogadores: para eles, use o PDF.

## Exportar como PDF

O botão com o ícone de PDF, no leitor e no editor, baixa o jornal inteiro em um arquivo. Sai o que os leitores veem no momento: elementos ainda não revelados ficam fora. Links para sites e para outras páginas do jornal funcionam no PDF; links para documentos do Foundry aparecem só como texto. Cada página é uma imagem em alta resolução, então o texto não pode ser selecionado.

## Macros

```js
const jornal = game.modules.get("extra-extra").api;
jornal.abrirBanca();
jornal.publicar(game.journal.getName("A Gazeta — Nº 1"), { chat: true, abrir: true });
jornal.recolher(game.journal.getName("A Gazeta — Nº 1"));
```

## Desenvolvimento

`node --test testes/*.test.mjs`

As fontes incluídas são livres (SIL OFL e Apache 2.0). As licenças estão em `fonts/licencas`.
