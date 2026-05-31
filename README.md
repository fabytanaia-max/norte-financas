# Norte · App pessoal de finanças

App local e privado para teres clareza financeira: fontes de renda, fluxo, quanto sobra, baldes de alocação e um conselheiro por princípios. Moeda: **CVE**.

## Como usar
1. Abre o `index.html` no navegador (ou instala como app via "Adicionar ao ecrã principal").
2. Adiciona as tuas **fontes de renda** (marca ativa ou passiva) e os **gastos fixos**.
3. Preenche **reserva** e **dívida** (se houver).
4. Lê o **Conselheiro** — ele diz em que degrau estás e o próximo passo certo.
5. Ajusta os **baldes** (% do que sobra) conforme a sugestão.

## Privacidade
- Tudo fica **só neste dispositivo** (localStorage). Sem servidor, sem conta.
- Não sincronizar dados reais para o git.

## Conselheiro IA (opcional)
- Em ⚙ **Definições**, liga uma API compatível com OpenAI:
  - Base URL (ex.: `https://api.openai.com/v1`)
  - Modelo (ex.: `gpt-4o-mini`)
  - Chave de API (fica só no teu dispositivo)
- ⚠️ Ao usar a IA, os teus números são enviados ao fornecedor escolhido. Há **custo por uso**.
- Sem chave, o **conselheiro de regras** funciona na mesma (grátis, offline).

## Aviso
Educação financeira, **não** recomendação de investimento. Não promete retornos.

## Ficheiros
- `index.html` · estrutura · `styles.css` · visual · `app.js` · lógica (dados, regras, IA) · `manifest.webmanifest` · PWA
