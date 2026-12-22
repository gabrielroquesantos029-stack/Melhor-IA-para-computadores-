# Monte seu PC: site com preços atualizados todo dia

## Colocar no ar (uma vez só, uns 10 minutos)

1. Crie uma conta grátis em https://github.com e entre nela.
2. Abra https://github.com/new, escreva `monte-seu-pc` no nome, deixe marcado **Public** e clique em **Create repository**.
3. No repositório novo, abra **Settings → Pages** e, em **Source**, escolha **GitHub Actions**.
4. Volte para a aba **Code**, clique em **uploading an existing file** e arraste para lá **tudo o que está dentro desta pasta** (não a pasta em si). Confira se a pasta `.github` apareceu na lista. Clique em **Commit changes**.
5. Abra a aba **Actions** e espere a bolinha ficar verde. O link do site aparece ali e em **Settings → Pages**: `https://SEU-USUARIO.github.io/monte-seu-pc/`.

Se a pasta `.github` não aparecer: clique em **Add file → Create new file**, escreva `.github/workflows/precos.yml` no nome e cole o conteúdo desse arquivo.

## O robô

- Roda sozinho todo dia, por volta das 6h17 de Brasília (o GitHub pode atrasar um pouco).
- Para atualizar na hora: **Actions → Preços e site → Run workflow**.
- Lê o preço à vista na KaBuM, na Terabyte, na Pichau e no comparador Hardware Barato. O resultado de cada dia aparece na página da execução.
- Vai devagar, respeita o que cada loja permite aos robôs e para se a loja recusar o acesso. Nesse caso o preço antigo continua, com a data em que foi visto, e depois de 10 dias ganha o aviso "preço antigo".
- Não atualiza OLX, Mercado Livre, Amazon e Magalu.
- Se uma loja mudar a página dela, o robô pode deixar de achar o preço e precisar de ajuste.

## Arquivos

- `index.html`: o site
- `precos.json`: os preços e links; o robô mexe só neste
- `robo/atualizar.mjs`: o robô
- `.github/workflows/precos.yml`: o horário e a publicação
