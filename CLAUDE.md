# CLAUDE.md

Este repositório serve para **criar, atualizar e armazenar addons para Minecraft Bedrock** feitos pelo Claude Code.

## Regra de escopo (obrigatória)

- Trabalhe **somente** na pasta que o usuário pedir, ou na que está sendo editada na sessão atual.
- **Ignore as outras pastas de addons**: não leia, não altere, não reformate, não mova, não apague e não reempacote nada nelas, mesmo que veja um problema.
- Se não estiver claro qual é a pasta da tarefa, pergunte antes de mexer.
- Única exceção: o `README.md` da raiz, onde você adiciona, atualiza ou remove **apenas a linha do addon em que está trabalhando**.

## Idioma

Os addons são **em inglês**: nomes, descrições, textos do jogo, arquivos `.lang` (`en_US.lang`), mensagens de scripts, identificadores, nomes de arquivos e de pastas e comentários no código. Isso vale mesmo que o pedido seja feito em outro idioma. A conversa com o usuário segue o idioma dele.

## Estrutura

Cada addon ativo fica em sua própria pasta na raiz (os arquivados ficam em `archived/`, veja [Addons arquivados](#addons-arquivados)):

```
<addon-name>/
├── BP/                        # behavior pack (se houver)
│   ├── manifest.json
│   └── pack_icon.png
├── RP/                        # resource pack (se houver)
│   ├── manifest.json
│   ├── pack_icon.png
│   └── texts/en_US.lang
└── dist/
    └── <addon-name>.mcaddon   # pacote pronto para download
```

- Nome de pasta em `kebab-case`.
- Gere UUIDs novos e únicos para cada `header` e `module` de cada `manifest.json`. Nunca reutilize UUIDs de outro addon.
- Ao atualizar um addon, **mantenha os UUIDs** e **aumente a versão** no `manifest.json` (e nas dependências entre BP e RP).

## Fluxo de trabalho

Toda criação ou atualização termina com o addon empacotado e o link publicado:

1. **Criar ou editar** os arquivos dentro da pasta do addon.
2. **Validar**: todos os `.json` são válidos, os UUIDs das dependências batem e as referências (texturas, identificadores, scripts) existem.
3. **Empacotar** em `<addon-name>/dist/<addon-name>.mcaddon`. O `.mcaddon` é um zip com as pastas `BP/` e `RP/` (as que existirem). Apague o pacote antigo antes, para não sobrar arquivo removido dentro dele:

   ```bash
   cd <addon-name>
   mkdir -p dist
   rm -f dist/<addon-name>.mcaddon
   zip -r dist/<addon-name>.mcaddon BP RP
   ```

4. **Atualizar o link** no `README.md` da raiz (a página principal do repositório). Addons arquivados não têm link.
5. **Commitar o pacote** junto com o código-fonte: o link só funciona se o `.mcaddon` estiver no repositório.

## Links de download na página principal

O `README.md` da raiz mantém uma seção `## Downloads` com um link para cada addon ativo:

```markdown
## Downloads

| Addon | Version | Description | Download |
|---|---|---|---|
| Addon Name | 1.0.0 | Short description in English. | [Download](https://github.com/Pirata385/Claude-Bedrock-addons/raw/main/<addon-name>/dist/<addon-name>.mcaddon) |
```

Os links apontam para a branch `main`. Se o trabalho estiver em outra branch, avise o usuário que o link só passa a funcionar depois do merge.

## Addons arquivados

Addons arquivados ficam em `archived/<addon-name>/`, com a mesma estrutura interna. Para arquivar um addon:

1. **Mover** a pasta inteira com `git mv <addon-name> archived/<addon-name>`, sem alterar o conteúdo.
2. **Remover o download** do `README.md` da raiz: apague a linha do addon na tabela de `## Downloads`. Addons arquivados não aparecem nessa tabela.
