# Software de Acompanhamento Nutricional — Especificação

Documento de referência do projeto. Tudo o que foi decidido nas conversas de planejamento está aqui.
Quando algo mudar, este arquivo é atualizado primeiro.

- **Usuária:** uma única nutricionista (atendimento remoto). Ninguém mais acessa o sistema.
- **Papel do Nutrium:** continua sendo a ferramenta de prescrição e o app do paciente.
  A inteligência da gestão (anamnese, histórico, questionários, cálculos) fica neste software.

---

## 0. Princípios

1. **Custo zero.** Só serviços gratuitos (ver §12).
2. **IA no "modo B" (copiar e colar).** O sistema não chama nenhuma IA diretamente. Ele monta o pedido
   pronto, **sem dados pessoais**, a nutricionista cola na IA que já assina e cola a resposta de volta.
   O código fica preparado para trocar para IA automática (modo A) no futuro, só com uma configuração.
3. **Cálculos nunca são feitos por IA.** IMC, TMB, GET e meta calórica são código fixo. A IA só interpreta
   texto (fator de atividade) e lê documentos (fotos e exames).
4. **Nada extraído por IA é salvo sem confirmação.** Sempre há uma tela de revisão antes de salvar.
5. **Privacidade.** Nos pedidos para a IA, o paciente aparece só como código (ex.: `P-0042`), sexo e idade.
   Nunca nome, e-mail, telefone ou CPF.

---

## 1. Estrutura de navegação

Menu principal:

- **Pacientes** (tela inicial)
- **Questionários**

Não existe aba "Gráficos": todos os gráficos ficam dentro da ficha de cada paciente.
Gráficos com **muitos registros** (mais de 15, ex.: paciente que se pesa todo dia pelo app): cada registro vira um
pontinho clarinho e, por cima, uma **linha suave com a média de 7 dias** (3 dias antes e 3 depois); o valor do dia
aparece ao passar o mouse. Legenda: "linha: média de 7 dias · pontinhos: cada registro". Vale na ficha e no PDF.

Login: e-mail e senha da nutricionista, com a conta criada no painel do Supabase. O cadastro de novas contas fica desligado, então só ela entra.

---

## 2. Tela inicial — Pacientes

1. **Busca** de paciente por nome.
2. **Calendário de consultas** (Google Agenda, ver §9; sem agenda, planilha do Nutrium), no lugar da antiga
   lista de próximas consultas:
   - visões **Dia, Semana e Mês** (abre em Semana; no celular, em Dia); semana de domingo a sábado;
   - navegação `‹ Hoje ›` para ver semanas, dias ou meses anteriores e seguintes;
   - grade de horários (07h às 20h, ampliada se houver consulta fora disso), consultas posicionadas pelo horário e
     duração, lado a lado quando se sobrepõem; linha vermelha da hora atual; consultas que já passaram ficam apagadas;
   - etiqueta **1ª** para primeira consulta; **⚠️** em laranja para consulta não vinculada;
   - clique numa consulta: abre uma **janela de resumo do paciente** com: última consulta e há quantos dias;
     **Objetivos da consulta** (se a última anotação foi a primeira consulta) ou **Resumo do mês** (se foi retorno);
     objetivo e combinados da última consulta; taxa de resposta dos questionários; telefone. Botão
     `[Abrir ficha do paciente →]`. Numa não vinculada: `Vincular a paciente` (guarda o e-mail do convidado e o
     nome do título, coluna `aliases`) ou `É paciente novo: criar cadastro`;
   - na visão Mês, até 3 consultas por dia e "+N"; clicar no dia abre a visão Dia;
   - **consultas canceladas continuam no calendário**, em vermelho e com o nome riscado (vêm da "fotografia" da
     agenda, tabela `calendar_snapshot`); se a mesma consulta foi para outra data, mostra "→ 03/12". A agenda é relida
     a cada 10 minutos e no botão ↻;
   - **cores (só cinco, a pedido, para não confundir)**, com legenda embaixo do calendário: cinza = sem lembrete;
     🟩 verde = confirmou; 🟨 amarelo = lembrete enviado, sem resposta; 🟦 azul = quer remarcar; 🟥 vermelho =
     cancelada ou disse que não vai. Dois sinais: **⚡ cancelou em cima da hora** (cancelada no próprio dia da consulta
     ou depois de ter confirmado pelo lembrete) e **📩 pediu pelo lembrete para cancelar** (respondeu "não vou" e a
     consulta ainda está na agenda: falta cancelar na Nutrium).
   - (O quadro "Desmarcaram e não remarcaram" foi retirado a pedido: a mensagem para quem cancelou fica em
     Lembretes de consulta → Consultas de hoje.)
3. **🔁 Rotinas** (coluna lateral, acima dos lembretes; tabela `routines`): tarefas que se repetem **todo dia** ou
   **todo mês**, definidas em `[⚙️ Gerenciar]` (texto, frequência e, para as mensais, "a partir do dia" 1–28).
   Ficam na lista até serem ticadas; ticada, a diária volta no dia seguinte e a mensal no mês seguinte (a mensal
   aparece a partir do dia escolhido; se o mês acabar sem fazer, continua aparecendo). Ao ticar, "Desfazer" por 6 s.
   `[▸ Vencimentos]` mostra todas as rotinas programadas, em ordem, com a data em que cada uma vence ("vence hoje",
   "vence amanhã", "vence 25/11"; "venceu" em vermelho se atrasada).
   **✅ Lembretes** (coluna lateral fixa à direita; no celular, no topo): lista simples (tabela `todos`). Pendentes ficam até serem feitos, de um
   dia para o outro. Os marcados como feitos continuam visíveis, riscados, **até a meia-noite** do dia em que
   foram marcados; depois são apagados. Dá para desmarcar e apagar.
4. **📅 Sem consulta remarcada** (antes "Sem retorno há mais de 50 dias"; a pedido, agora lista **todo mundo** atendido
   nos últimos 100 dias, a partir do dia seguinte à consulta, **sem consulta marcada**, não importa há quantos dias;
   coluna "Dias desde a consulta", em laranja acima de 50): só quem **não tem consulta marcada** (na agenda, nos próximos 90 dias, ou
   na planilha). Com consulta marcada, não há aviso. Contam como atualização uma consulta ou uma resposta de
   questionário. Ações: **`[📋 Copiar mensagem]`** (para colar no app de mensagens da Nutrium), **`[📲 WhatsApp]`**
   (abre a conversa com a mensagem pronta; desativado sem telefone). (O `[Lembrar em 7 dias]` foi retirado a pedido.) `[🚫 Perdi este paciente]` (coluna `lost_at`, com
   confirmação): para quem perdeu o acesso à Nutrium ou não tem como receber mensagem. O paciente sai do alerta, da
   lista "Todos os pacientes" e dos questionários; na busca aparece com a etiqueta "🚫 perdido". Volta sozinho se marcar
   consulta de novo (consulta depois da data marcada ou consulta agendada). Abaixo do alerta, `▸ Pacientes perdidos (N)`
   abre a lista com `[Desfazer]`. **Na importação da Nutrium**, o perdido continua perdido (não volta para as listas;
   aviso no resumo); só volta se tiver consulta feita ou marcada depois da data em que foi marcado como perdido. Depois de
   100 dias sem consulta, segue a regra normal (é removido na importação se não tiver anotações suas).
   Coluna **"Último contato seu"**: data da última mensagem de retorno enviada pelos botões (e "há N dias"), ou
   "nenhum ainda".
   **Duas mensagens de retorno**, escolhidas sozinhas pelos dias desde a última consulta: **até 40 dias** (ainda no prazo
   de retorno, que ela marca entre 30 e 40 dias: "já faz [Dias] dias… ainda não temos o seu retorno marcado. Vamos
   agendar?"; chave `whatsapp_return_message_recent`) e **mais de 40 dias** ("senti sua falta…"; chave
   `whatsapp_return_message`). As duas usam [Nome] (primeiro nome) e [Dias] (desde a última consulta) e são editáveis em
   Lembretes de consulta → Mensagem. Ao copiar ou abrir no WhatsApp, a data fica anotada (coluna `return_msg_at`,
   coluna "Último contato seu"). **Ordem em fila:** primeiro quem nunca recebeu mensagem de retorno; quem recebeu vai para o
   **fim da fila**; quando todos já tiverem recebido, o contato mais antigo volta para a frente. 15 visíveis, `[Mostrar mais]` de 10 em 10 e
   `[Mostrar menos]` (volta aos 15).
   Datas nesta lista e em "Todos os pacientes" no formato curto **dd/mm/aa** (ex.: 20/08/26).
5. **Todos os pacientes**: 15 visíveis, `[Mostrar mais]` de 10 em 10 e `[Mostrar menos]`. Filtro **"Atendidos há
   [exatamente | até] [N] dias"** (digita a quantidade de dias; conta da última consulta até hoje) com `[Limpar]`.
   **Não existe ativo/inativo** (decisão da nutricionista: o paciente não formaliza o fim do acompanhamento).
6. **Regra dos 100 dias, na hora:** paciente com mais de 100 dias da última consulta e nada marcado sai da lista
   de pacientes, do alerta de 50 dias e dos questionários, sem esperar a importação. Continua aparecendo **na busca
   por nome**, com a etiqueta "+100 dias". Se marcar consulta, volta sozinho. (Na importação, a regra remove de vez
   os que não têm anotações, ver §8.)
7. Avisos no topo: questionários para enviar hoje e backup semanal.
8. **Botão `[Importar planilha do Nutrium]`** (menu) e **`[+ Cadastro rápido]`** (nome, nascimento, telefone).

## 3. Ficha do paciente

### 3.1 Cabeçalho fixo

- Nome, idade, data de nascimento e telefone.
- Data da última consulta e dias decorridos.
- Envio de questionários: pausar/reativar para aquele paciente (na seção Questionários da ficha).
- Botões:
  - `[▶ Iniciar consulta de hoje]`: cria o registro da consulta com a data do dia e o tipo (inicial, se não há
    consulta anterior; retorno, nos demais casos) e abre o painel de anotações.
  - `[➕ Registrar consulta em outra data]`: cria uma consulta **separada** numa data escolhida (para lançar
    consultas antigas). O tipo é sugerido pela data e pode ser trocado.
  - `[📋 Painel de anotações]`
  - `[➕ Medição / Bioimpedância]`
  - `[📄 Exames laboratoriais]`

### 3.2 Painel lateral de anotações (drawer)

Fica aberto durante o atendimento e permite navegar pela ficha ao fundo sem perder o que está sendo digitado.
Em telas largas, a página abre espaço à direita para o painel. Uma consulta fechada sem nenhuma anotação é
apagada automaticamente (não fica vazia no histórico).
- Botões `[💾 Salvar]` (no topo), `[💾 Salvar e fechar]` e `[➕ Outra consulta]` (no final). Além disso, o texto
  também é salvo sozinho enquanto ela digita.
- O campo "Data desta consulta" muda a data **da mesma consulta** (pede confirmação e não deixa usar uma data
  que já tem outra consulta). Para uma consulta diferente, usa-se `[➕ Outra consulta]`.

**A. Anamnese inicial**

1. Objetivos da consulta: texto livre **+ seleção obrigatória no final**
   (Perda de peso · Recomposição corporal · Manutenção · Ganho de massa).
2. Funcionamento do intestino e água
3. Qualidade do sono
4. Tabaco
5. Álcool
6. Atividade física: texto livre (tipo, dias por semana, duração). É a base do fator de atividade.
7. Doenças diagnosticadas
8. Medicações de uso contínuo
9. Alimentos mal aceitos
10. Alimentos favoritos
11. Alergias e intolerâncias
12. Observações sobre exames iniciais (os valores entram na seção de exames, §3.7)
12a. **Relato alimentar:** rotina alimentar (refeições, horários, o que costuma comer e beber).
13. **Combinados / Conduta:** o que foi alinhado com o paciente (metas, orientações)

**B. Anamnese de retorno** (nesta ordem)

1. **Resumo do mês:** escrito pela nutricionista. Como foi o período: mudanças de medicação, novas doenças,
   acontecimentos. Alimenta o resumo pré-consulta.
2. Relato sobre intestino e água
3. Relato de sono
4. Relato de atividade física: sempre preenchido. **É o texto que o motor de cálculos usa**
   (vale o da anamnese mais recente).
5. Objetivo: mantém o anterior ou altera a seleção.
6. **Adesão ao plano do último mês:** o que o paciente conseguiu seguir, as dificuldades e o balanço do mês em
   relação à conduta combinada. Só existe no retorno.
7. **Combinados / Conduta**

**C. Copiar anotações do dia (para o Nutrium)**

- Botão na ficha (`[📋 Copiar anotações de hoje]`, ou da data mais recente com anotações) e no painel
  (`[📋 Copiar para o Nutrium]`, da data da consulta aberta).
- Junta num texto só: tipo e data da consulta, objetivo, todos os campos preenchidos da anamnese, as medidas
  registradas no dia (com a diferença para o registro anterior) e o último cálculo salvo no dia (dados, TMB,
  fator, GET, meta e macros). Inclui o nome do paciente: é só para colar no Nutrium, não vai para a IA.

### 3.3 Resumo pré-consulta (IA, modo B)

- Só um botão: `[📋 Copiar pedido de resumo]`. Ele monta o pedido com todas as anamneses, resumos do mês,
  combinados e a evolução do peso, sem dados pessoais. A IA devolve:
  - o resumo do período;
  - pontos de atenção e problemas que ficaram para trás;
  - combinados para conferir;
  - perguntas sugeridas para a consulta.
- A resposta não é colada de volta no sistema (decisão da nutricionista: basta copiar o pedido).

### 3.4 Questionários

- Resumo do último questionário respondido.
- Gráficos de linha das perguntas de escala ao longo do tempo (ex.: intestino de 0 a 5).
- Histórico das respostas, agrupado pelo modelo de questionário que as gerou.

### 3.5 Composição corporal

**Entrada de dados (`[➕ Medição / Bioimpedância]`), por três caminhos:**

1. **Texto livre:** ex. "peso 54,2 cintura 71 gordura 22%". É interpretado por código quando possível;
   se não for, vira um pedido para a IA.
2. **Foto ou print da bioimpedância (modo B):** `[Copiar instruções]` → ela cola na IA junto com a foto →
   a IA devolve um bloco padronizado → `[Colar resultado]`.
3. **Tabela manual.**

Em todos os casos, aparece uma tela de revisão com os valores antes de salvar.

**Lista fixa de medidas:**

- Básicas: peso (kg), altura (cm). O IMC é calculado.
- Circunferências (cm): busto, cintura, quadril, abdômen, braço, coxa.
- **Quadrinhos da ficha** (a pedido, iguais aos do PDF): só **Peso**, **IMC** e, se houver, **Gordura** (% · kg, com a variação em kg e %) e **Massa muscular** (com a variação). Altura, cintura, busto e as demais medidas aparecem só nos gráficos.
- **Editar medidas anteriores:** no "Histórico de medições" da ficha, cada registro tem **✏️ Editar**, que abre a mesma tabela já preenchida (para completar, ex.: incluir o busto, ou corrigir). Registro feito no software: o antigo é trocado inteiro (campo apagado some; data trocada não deixa cópia). Registro vindo da Nutrium: o original fica guardado e o novo, da consulta, passa a valer.
- **% Massa magra** e **% Massa muscular** (03/12/2026, para laudos que vêm em percentual): campos próprios, nunca comparados com os kg. No texto colado, "massa magra 45%" / "massa muscular 38%" vão para os percentuais. Nos quadrinhos, a massa muscular usa kg (esquelética, senão massa magra) e, sem kg, o percentual (variação em %).
- Bioimpedância: % gordura, massa gorda (kg), massa magra (kg), massa muscular esquelética (kg),
  água corporal (%), gordura visceral (nível), TMB do aparelho (kcal).
- O que vier fora da lista é guardado como observação, sem gráfico.

**Origem e prioridade:**

- Do Nutrium, entram **só peso e altura** (ver §8).
- Vale sempre o valor mais recente. Se houver mais de um no mesmo dia, o registrado pela nutricionista
  tem prioridade sobre o registrado pelo paciente no app.
- Cada valor mostra a origem: "consulta" ou "Nutrium (app)".

**Visualização:**

- Gráfico de evolução de cada medida com pelo menos 2 registros. Meses sem dado não quebram a linha.
- Histórico de medições por data e origem, com opção de apagar um registro.
- Salvar uma medida na mesma data substitui o valor anterior daquela data.
- `[📄 Gerar PDF dos gráficos]` para enviar ao paciente.
- `[Relatório de evolução por IA]`: só quando ela pedir (modo B).

### 3.6 Motor de cálculos

**Entradas:** sexo, idade (calculada pela data de nascimento), peso e altura mais recentes, massa magra
(se houver, registrada por ela nos últimos 60 dias), texto de atividade da anamnese mais recente e
objetivo selecionado.

- Gênero "Outro" ou ausente: o sistema pede o sexo para o cálculo.

**Classificação do IMC**

| Adultos (< 60 anos, OMS) | | Idosos (≥ 60 anos, Lipschitz / SISVAN) | |
|---|---|---|---|
| < 18,5 | Baixo peso | < 22 | Baixo peso |
| 18,5–24,9 | Eutrofia | 22–27 | Eutrofia |
| 25–29,9 | Sobrepeso | > 27 | Sobrepeso |
| 30–34,9 | Obesidade I | | |
| 35–39,9 | Obesidade II | | |
| ≥ 40 | Obesidade III | | |

**Fórmulas de TMB.** Todas são calculadas e mostradas lado a lado. A recomendada fica destacada com o
motivo, e ela pode trocar com um clique.

| Fórmula | Equação |
|---|---|
| Mifflin-St Jeor | H: 10·P + 6,25·A − 5·I + 5  ·  M: 10·P + 6,25·A − 5·I − 161 |
| Harris-Benedict revisada (Roza & Shizgal, 1984) | H: 88,362 + 13,397·P + 4,799·A − 5,677·I  ·  M: 447,593 + 9,247·P + 3,098·A − 4,330·I |
| Harris-Benedict com peso ajustado | mesma equação, com P = peso ideal + 0,25 × (peso atual − peso ideal) |
| Katch-McArdle | 370 + 21,6 × massa magra (kg) |

(P = peso em kg, A = altura em cm, I = idade em anos. Peso ideal = IMC 22 × altura² em metros, editável.)

**Regra de recomendação:**

- Eutrofia, sobrepeso ou obesidade: **Mifflin-St Jeor com peso atual.** É a de melhor precisão em adultos
  não hospitalizados, inclusive com obesidade.
- Há massa magra recente e paciente muito ativo ou com muita massa muscular: sugerir **Katch-McArdle**
  como alternativa. Em obesidade, avisar que a bioimpedância pode ser menos precisa.
- Harris-Benedict (com ou sem peso ajustado) sempre disponível para escolha manual.

**Fator de atividade (IA, modo B):** botão que copia um pedido com o relato de atividade mais recente; a IA
responde com o nível e a justificativa, e a nutricionista clica no nível na tela. Sem escolha, não há resultado.

| Nível | Fator |
|---|---|
| Sedentário | 1,2 |
| Levemente ativo | 1,375 |
| Moderadamente ativo | 1,55 |
| Muito ativo | 1,725 |
| Extremamente ativo | 1,9 |

**Meta calórica**

- GET = TMB × fator de atividade.
- Ajuste pelo objetivo. Os percentuais padrão são editáveis nas configurações e ajustáveis em cada cálculo:

  | Objetivo | Ajuste |
  |---|---|
  | Perda de peso | −20% |
  | Recomposição corporal | −10% |
  | Manutenção | 0% |
  | Ganho de massa | +10% |

- **O déficit e o superávit nunca são sugeridos por IA.**
- Alerta se a meta ficar abaixo da TMB.
- **Histórico de cálculos:** cada cálculo é salvo com data, entradas, fórmula, fator, objetivo, ajuste e resultado.
- Peso, altura e massa magra vêm preenchidos (os mais recentes) e podem ser ajustados só para aquele cálculo.
- O ajuste de cada objetivo pode ser salvo como novo padrão (tabela `app_settings`, chave `adjust_defaults`).

**Macronutrientes (passo 6 do motor)**

- **Peso de referência**, sugerido pelo IMC e editável (botões "usar peso atual" e "usar peso ajustado"):
  - Eutrofia ou baixo peso: peso atual.
  - Sobrepeso ou obesidade: peso ajustado = peso ideal + 0,25 × (peso atual − peso ideal); peso ideal = IMC 22 × altura².
  - O peso de referência é usado **só nos macros** (decisão da nutricionista). As fórmulas de TMB mantêm os pesos
    que cada uma usa (peso atual; peso ajustado só na "Harris-Benedict com peso ajustado"; massa magra na Katch-McArdle).
- **Distribuição:** proteína em g/kg do peso de referência, lipídios em % do VET (meta calórica), carboidratos
  completam o VET (1 g de proteína ou carboidrato = 4 kcal; 1 g de lipídio = 9 kcal).
- **Padrão inicial por objetivo** (editável e salvável como padrão, chave `macro_defaults`):

  | Objetivo | Proteína | Lipídios |
  |---|---|---|
  | Perda de peso | 2,0 g/kg | 30% do VET |
  | Ganho de massa (hipertrofia) | 2,0 g/kg | 25% do VET |
  | Recomposição corporal | 1,6 g/kg | 30% do VET |
  | Manutenção | 1,6 g/kg | 30% do VET |

- **Alertas (não bloqueiam):** proteína fora de 1,6–2,2 g/kg (perda de peso, hipertrofia, recomposição) ou
  1,2–1,6 g/kg (manutenção); lipídios fora de 20–35% do VET; carboidratos fora de 40–60% ou negativos.
- A tabela mostra g, g/kg, kcal e % do VET de cada macro, e o cálculo salvo guarda os macros (coluna `macros`).

### 3.7 Exames laboratoriais (final da ficha)

- `[📄 Registrar exame]`: `[Copiar instruções para a IA]` → ela cola na IA e anexa o laudo **lá na IA** → cola a
  resposta ("Nome: valor unidade", "Data: DD/MM/AAAA") → **revisão** (corrige, apaga, acrescenta) → salvar.
- **O arquivo do laudo não é guardado** (decisão da nutricionista). Fica guardada a resposta da IA (coluna `notes`),
  com o botão "Ver resposta da IA".
- Lista padrão de **~85 biomarcadores**, organizada nos grupos que a nutricionista definiu (`LAB_GROUPS`):
  **Hemograma** (série vermelha, branca e plaquetas) com 3 subgrupos — Eritrograma (hemácias, Hb, Ht, VCM, HCM, CHCM,
  RDW), Leucograma (leucócitos totais, neutrófilos, segmentados, bastões, linfócitos, monócitos, eosinófilos,
  basófilos) e Plaquetograma (plaquetas, VPM); **Perfil lipídico** (CT, HDL, LDL, VLDL, não-HDL, TG; complementares
  ApoA1, ApoB, Lp(a)); **Perfil glicêmico** (glicemia de jejum, HbA1c, GME, insulina basal, HOMA-IR, HOMA-Beta,
  peptídeo C, glicemia 2 h no TOTG, frutosamina); **Perfil do ferro** (ferro, ferritina, transferrina, TIBC/CTLF, IST);
  **Vitaminas e minerais** (D, B12, folato, B1, B6, A, E, C, zinco, magnésio, selênio, cálcio total e iônico, PTH);
  **Fígado e vias biliares** (TGO, TGP, GGT, FA, bilirrubinas total/direta/indireta, albumina, TAP, RNI); **Pâncreas**
  (amilase, lipase); **Função renal** (ureia, creatinina, TFG estimada, ácido úrico, sódio, potássio); **Perfil
  tireoidiano** (TSH, T4L, T3L, T3 total, anti-TPO, anti-tireoglobulina); **Marcadores inflamatórios e musculares** (PCR-us, VHS,
  CPK, homocisteína); **Urina**; e **Outros exames** (fora da lista, com o nome do laudo). Conversões automáticas
  conhecidas (mmol/L → mg/dL em glicose e lipídios; nmol/L → ng/mL na vitamina D; mg/dL → mg/L na PCR; g/L → mg/dL em
  ApoA1/ApoB; g/L → g/dL na albumina; µg/dL → mg/L na vitamina A).
- **Leitura dos nomes sem confusão:** o nome do laudo precisa ser **igual** a um nome conhecido (sem acento, maiúsculas,
  parênteses e hífens; também vale o nome sem o trecho entre parênteses). Nunca "começa com": assim "Glicose média
  estimada" não vira "Glicemia de jejum", "VLDL-colesterol" não vira "Colesterol total", "Cálcio iônico" não vira
  "Cálcio" e "Leucócitos (urina tipo I)" não vira o leucócito do sangue. O pedido para a IA traz esses avisos.
- **Exames já salvos em "Outros exames"** (nome que a lista ainda não conhecia) passam para o grupo certo sozinhos
  quando o nome entra na lista (`markerOf` em `js/lib/labs.js`), sem registrar de novo. Ex.: "Saturação de ferro",
  "Saturação da transferrina" → IST (Perfil do ferro); "T3" → T3 total e "FT3" → T3 livre (Perfil tireoidiano).
- **Contagens com ponto de milhar** ("6.500 /µL", "250.000 /µL", "50.000 UFC/mL") são lidas como 6500, 250000, 50000
  (só em contagens; "1.019" na densidade continua 1,019).
- **`[💡 Insights dos exames]`** ao lado do título (modo B, sem dados pessoais: código, sexo e idade): copia um pedido
  para a IA com os exames agrupados, até 3 coletas de cada, a referência e ↑/↓; pede resumo, leitura por grupo e em
  conjunto, evolução, relação com a nutrição, condutas com força da evidência e fonte, e quando encaminhar ao médico.
- **Exames agrupados** na tabela, na ordem acima, com uma linha de título por grupo (e a seção "Hemograma" com os
  títulos menores Eritrograma / Leucograma / Plaquetograma). O pedido de insights segue os mesmos grupos.
- A seção pode ser **recolhida** (clique no título). A tabela mostra **10 linhas**, com `[Mostrar tudo]` e
  `[Mostrar só 10 linhas]`.
- Tabela com um biomarcador por linha e as datas de coleta **em ordem cronológica** nas colunas (as 6 mais recentes),
  mesmo que um exame antigo seja lançado depois; a lista de exames segue a mesma ordem. Gráficos dos que têm 2+ resultados.
- **Valores de referência** (em `js/lib/labs.js` → `REFERENCES`; lipídios pelos alvos desejáveis da SBC 2017,
  glicose pela SBD/ADA, vitamina D pela SBPC/SBEM 2017, anemia pela OMS; faixas por sexo em TGO, TGP, GGT,
  creatinina, ácido úrico, eritrócitos, hemoglobina, hematócrito, ferritina e ferro). **Ajustadas pela idade** do
  paciente (data de nascimento do cadastro; idade em cada coleta) onde a faixa muda: lipídios até 19 anos (SBC),
  triglicerídeos até 9 e de 10 a 19 anos, hemoglobina até 11 e de 12 a 17 anos, ureia e vitamina D a partir de 60
  anos (vitamina D: 20 ng/mL para adultos saudáveis, 30 ng/mL para 60+ / grupos de risco), TSH a partir de 65 anos,
  ferritina feminina a partir de 50 anos. Coluna "Referência" na tabela (com a faixa de idade, ex.: "(65 anos ou
  mais)") e na revisão; observações no ⓘ.
- **Cores:** valor **verde** dentro da faixa, **vermelho com ↑ ou ↓** fora (a seta garante a leitura sem cor).
  Fica sem cor quando não há referência, quando a faixa depende do sexo e o sexo não está no cadastro, ou quando
  a unidade é diferente da padrão. Vale sempre a referência do laudo em caso de dúvida.
- Tabelas `lab_exams` e `lab_results`. Os exames entram no resumo pré-consulta e no quadro de insights, com a
  referência e a marcação "acima/abaixo da ref.".

### 3.7.1 Relatório em PDF para o paciente

- **Ordem das seções** (a pedido): cabeçalho e mensagem → **Composição corporal** → **Combinados** → **Questionários
  semanais** → **Recomendações** → **Exames laboratoriais** (por último; ordem refeita em 14/12/2026). As opções da janela do PDF seguem a mesma ordem.

- **Identidade visual** (a pedido, inspirada na logo: tons claros, verde-oliva, terracota, azul-lavanda, mostarda e
  creme): cabeçalho com a **logo**, "Relatório de acompanhamento nutricional", nome do paciente em fonte serifada,
  idade, "acompanhamento desde" e data de emissão; fileira de pontinhos nas cores da logo; mensagem em destaque;
  **resumo em números** numa fileira de 4 quadrinhos compactos: **Peso**, **IMC** (com classificação), **Gordura** (% · kg) e **Massa muscular** (esquelética da bioimpedância; sem ela, massa magra). Cada um traz o valor atual em destaque e, embaixo, uma etiqueta com a variação desde a 1ª medida (ex.: "−4,4 kg · −3,5% desde 10/06/26"; a variação do percentual de gordura aparece como "%", sem "p.p."); kg de gordura calculados com o peso do mesmo dia quando só há o %, e vice-versa. Sem gordura nem massa muscular, ficam só Peso e IMC (cintura, busto etc. só nos gráficos); gráficos com bordas
  suaves; **exames em tabela** agrupada (último resultado e o anterior, verde dentro da referência e terracota ↑↓
  fora). **Da primeira à penúltima folha:** rodapé simples (uma linha: nome · profissão · CRN · Instagram · contato) e
  o número da página. **Na última folha:** só a assinatura com os pontinhos coloridos, no pé da folha.
- **Combinados** (opção "Combinados da última consulta"): o campo "Combinados / Conduta" da consulta mais recente que o
  tenha preenchido, com a data, logo depois da mensagem. Dividido **linha por linha**: se não couber na folha, só o que
  sobrou vai para a próxima; o quadro bege fecha no pé da folha e reabre no topo da seguinte.
- **Textos longos (Combinados e Recomendações) quebram linha por linha**, não por parágrafo: listas com "-" sem linha em
  branco entre os itens também continuam na folha seguinte. Uma linha que termina em ":" (subtítulo) não fica sozinha
  no pé da folha: vai junto com a linha seguinte.
- **Questionários semanais:** com **uma resposta só**, a resposta completa (cada pergunta e a resposta; escala como
  "4 (de 0 a 5)"); com **várias**: gráficos de linha das escalas; **quadro da evolução semanal** das perguntas de
  múltipla escolha (uma linha por pergunta, uma coluna por semana, as 8 mais recentes; a **primeira opção** de cada
  pergunta é a "dentro do esperado" e aparece como **✓ verde**; as outras aparecem escritas, coloridas; última coluna
  "Dentro do esperado: 3 de 5"); e as respostas escritas de **cada data** ("27/10 · texto"). Pizza não (decisão:
  compara mal e não mostra evolução).
- Para saber qual é a última folha, **o próprio site monta as folhas A4** (`paginate` em `js/views/report.js`): mede
  cada bloco (cabeçalho, mensagem, resumo, cada fileira de gráficos, cada linha da tabela de exames) e distribui nas
  folhas; títulos não ficam sozinhos no pé da folha; a tabela repete o cabeçalho em cada folha; a última folha não
  fica só com a assinatura (puxa ~4 cm de conteúdo da anterior). A impressão usa margem zero (`@page { margin: 0 }`),
  o que também tira o cabeçalho/rodapé automático do navegador.
  As cores de fundo (pontinhos, quadros creme, faixas da tabela) saem **mesmo com "Gráficos de plano de fundo"
  desmarcado** na impressão (`print-color-adjust: exact` em `.rpt`).
- **Logo e dados do rodapé** ficam em Configurações → "Relatório em PDF: sua identidade" (chaves `report_logo`,
  `report_name`, `report_title`, `report_crn`, `report_instagram`, `report_contact` em `app_settings`), **não no código**
  (o repositório é público). A logo é reduzida para 480 px.
  A janela do relatório lê esses dados na hora (vale mesmo se a ficha já estava aberta) e avisa se faltam:
  "✓ Logo e rodapé configurados" ou "⚠️ … ainda não foram salvos" com o link para Configurações.

- `[🖨️ Relatório em PDF]` na ficha: escolhe as partes (composição corporal, exames, questionários), uma mensagem
  opcional e abre a impressão do navegador ("Salvar como PDF"). A página tem só o relatório, em A4.

### 3.8 Histórico de anamneses

Lista cronológica das consultas (data e tipo). Clicando, abre a íntegra.

### 3.9 Quadro de insights (IA, modo B)

- Botão `[📚 Copiar pedido de insights]`, no mesmo cartão do resumo pré-consulta. Mesmo histórico, sem dados
  pessoais, pedindo: pontos de atenção, condutas sugeridas com força da evidência e **fonte com link**, interações
  com medicações e suplementos, exames para acompanhar e perguntas para a próxima consulta.
- A IA é instruída a não inventar referências ("buscar no PubMed: termos" quando não tiver certeza).
- É apoio à decisão e não substitui a conduta da nutricionista.

---

## 4. Questionários

### 4.1 Modelos

- Lista de modelos com nome e status (ativo / inativo). `[➕ Criar novo questionário]`.
- Tipos de pergunta: escala numérica (ex.: 0 a 5), texto livre e múltipla escolha.
- **Um modelo padrão ativo por vez**, enviado a todos os pacientes ativos.
- Não há edição de modelo já usado: para mudar, ela desativa o antigo e cria um novo. As respostas
  antigas continuam no histórico, ligadas ao modelo original, sem ligação com o novo.

### 4.2 Regras de envio

1. A pessoa veio à consulta: a contagem começa da **data da última consulta**.
2. Aparece para envio **7 dias depois da última consulta** (se ainda não recebeu nenhum desde ela) **ou 7 dias depois
   do último questionário enviado** (frequência configurável), até a **véspera** da próxima consulta.
3. Se o dia do envio cair no **dia da consulta**, não envia.
4. Fez a consulta: **zera a contagem** e volta a enviar 7 dias depois.
5. **Não respondeu 2 questionários seguidos: para de enviar** (volta depois da próxima consulta).
6. Mais de 100 dias sem consulta: não envia.
7. **Data de início** (configurável em "Mensagem e frequência", chave `questionnaire_start_date`; a nutricionista usa
   **18/11/2026**): **só recebe questionário quem foi atendido nessa data ou depois**. Quem teve a última consulta
   antes dela não entra na lista (volta a entrar depois de uma nova consulta). O primeiro envio sai 7 dias depois da
   consulta.
8. **"Não enviar para este paciente"** (na lista de envio, no pedido de telefone e em "Não responderam os 2 últimos"):
   pausa os questionários daquele paciente, que sai das listas em vez de ficar pendente. Reativa na ficha.

Outras regras:

| Regra | Valor |
|---|---|
| Lembrete para pendentes | **retirado** (01/12/2026, a pedido). No lugar: o envio seguinte de quem não respondeu aparece em "Envios de hoje" como **⚠️ 2ª tentativa**; se a 2ª também ficar sem resposta, para de receber até a próxima consulta (lista ⛔). Nos enviados, a marca "2ª tentativa". |
| Pausa manual por paciente | na ficha (seção Questionários) |
| Link vence | quando é respondido ou quando o próximo questionário é enviado |

### 4.3 Envio semiautomático pelo WhatsApp (número pessoal)

- **Página Questionários: três abas** — **📨 Envios e respostas** (tudo numa página só, de cima para baixo:
  📊 Taxa de resposta → 📨 Envios de hoje + telefones/pausados → 📋 Questionários enviados),
  **🧩 Modelos** e **⚙️ Mensagem e frequência**.
- **📋 Questionários enviados**: lista de quem já recebeu, com período `[Hoje | 7 dias | 30 dias | Tudo]` (padrão 7 dias)
  e situação `[Todos | 🟢 Respondidos | 🟡 Pendentes | ⚪ Sem resposta]` com as contagens (**Pendente** = enviado há menos
  de 7 dias e ainda sem resposta; **Sem resposta** = 7 dias ou mais sem resposta, ou link vencido por um envio novo —
  mesma regra da taxa de resposta); 15 visíveis e "Mostrar
  mais". Respondido abre as respostas; pendente tem `[📋 Copiar de novo]` e `[📲 WhatsApp]` (mesmo link, não contam como novo envio); sem telefone, no
  lugar do WhatsApp aparece um campo **"📞 DDD + número" com `[Salvar]`** (grava no cadastro e o botão aparece).
  **Canal de cada envio:** colunas `nutrium_at` e `whatsapp_at` em `questionnaire_sends` (anotadas no envio, no
  lembrete e no "de novo"). **Sem coluna nem filtro a mais** (a pedido): os ícones ficam embaixo da data, na coluna
  "Enviado em" — **✉️ dd/mm** (Nutrium) e **📲 dd/mm** (WhatsApp). O link leva `&c=n` ou `&c=w`, e a resposta grava
  **por onde o paciente respondeu** (`answered_via`, função `submit_questionnaire(token, respostas, via)`): o selo
  fica "🟢 Respondido (há 1 dia) · 📲" ou "· ✉️".
  Envios feitos na hora já aparecem na lista.
- Em **"Envios de hoje"**, coluna **"Último questionário"**: situação do último enviado **desde a última consulta** (a
  consulta zera): 🟢 Respondido, 🟡 Pendente ou ⚠️ Sem resposta ao anterior (só um aviso; o envio novo continua
  disponível), com a data; sem nenhum desde a consulta, "primeiro após a consulta".
- Em **"Envios de hoje"**: **lista de conferência** de quem vai receber, todos já marcados,
  com caixa de seleção individual e os botões `[Marcar todos]` / `[Desmarcar todos]`.
- `[Enviar para os selecionados (N)]` abre uma fila: "Enviando 1 de N: Maria — [Abrir WhatsApp]". Cada clique
  abre o WhatsApp na conversa do paciente com a mensagem pronta e o link dele (`https://wa.me/55DDDNUMERO?text=...`);
  ela aperta enviar lá e o sistema passa para o próximo (`[Pular]` e `[Parar]` disponíveis). O WhatsApp exige um
  clique por pessoa, porque o envio sai do número pessoal dela. Cada envio pode ser desfeito.
- **📋 Copiar para a Nutrium** (a nutricionista é remunerada pelas mensagens enviadas na Nutrium e não quer lotar o
  WhatsApp): na fila há `[📋 Copiar para a Nutrium]` ao lado de `[📲 Abrir WhatsApp]`, e cada linha tem `[📋 Copiar]`.
  Copia a mensagem com o link do paciente para colar no chat da Nutrium e **já marca como enviado** ("✓ Enviado
  (copiado)", com Desfazer). Vale também para os **reenvios** (`[📋 Copiar lembrete]`), para quem está **sem telefone**
  (não precisa de telefone pela Nutrium) e para os **lembretes de consulta** (fila, linha e "Sem telefone"; nos já
  enviados, `[📋 Copiar de novo]` com o mesmo link de confirmação).
- Lista separada de **reenvios**.
- **Pedido de telefone:** quem já está no prazo mas não tem telefone aparece em "📞 Atualize os telefones para
  enviar", com um campo para digitar o WhatsApp ali mesmo; ao salvar, entra na lista de envio já marcado.
- **"⛔ Não responderam os 2 últimos"** fica visível na tela de envios, com as datas dos dois envios sem resposta
  (sugere contato pessoal). Esses pacientes não aparecem nos lembretes.

### 4.3.1 Lembretes de consulta (página própria no menu: "Lembretes de consulta", logo depois de "Pacientes" e antes de "Questionários")

Separada de "Questionários" (que fica só com o semanal). Três abas (a aba "Confirmar comparecimento" foi
retirada a pedido: o comparecimento se marca só ao vivo, em "Consultas de hoje"):

1. **📋 Consultas de hoje** (no topo da primeira aba, sempre visível): cada consulta do dia com a resposta do
   paciente (✅ confirmou, 📅 quer remarcar com dias/horários e recado, ❌ não vai, ⏳ sem resposta, ou "sem lembrete
   enviado") e "(já passou)" para as que terminaram. Título: "Consultas de hoje (quarta, 25/11/2026 · 8 consultas)";
   sem linha de resumo com as contagens (retirada a pedido: ela já lê na tabela).
   Colunas: Horário · Paciente · Confirmação · **Compareceu?** (Veio/Faltou ou motivo do cancelamento) · **Mensagem** (📋 📲
   e "✉️ dd/mm" / "não enviada", só para quem cancelou ou faltou). As páginas usam a largura da tela (até 1560 px;
   a ficha do paciente continua mais estreita por causa da gaveta), e a coluna de Rotinas/Lembretes tem 270 px. Coluna **"Compareceu?"** com
   `[✔ Veio]` / `[✖ Faltou]` / `[Limpar]` para marcar ao vivo (mesma tabela `appointment_attendance`, entra nas
   estatísticas); "veio" automático se houver consulta registrada no dia. **Veio/Faltou só para quem confirmou ou não
   respondeu** (sem lembrete: "fora das estatísticas"): quem respondeu pelo link "quero remarcar" ou "não vou" já fica resolvido
   ("pediu para remarcar pelo link", entra nas estatísticas). O recado do paciente aparece cortado (~70 letras) com
   `ver tudo` / `ver menos`, para não estragar a tabela.
   **Consultas canceladas continuam na lista** com a etiqueta **🚫 Cancelada** (horário riscado) e o motivo para
   escolher: `[Faltou]` (conta como **falta**) · `[Cancelou]` (pela Nutrium ou pelo lembrete; não conta como falta,
   **exceto se o paciente tinha confirmado pelo lembrete**: aí conta como falta e a linha mostra "⚠️ Tinha confirmado no
   lembrete: conta como falta"). Não há botão de "pediu para remarcar": se a mesma consulta reaparece em outra data,
   mostra só a etiqueta "📅 Remarcada para dd/mm" (uma vez, na coluna Compareceu?; no Horário fica só "🚫 Cancelada"); quem pediu para remarcar pelo link aparece como "pediu para remarcar pelo link".
   Quem respondeu "não vou" pelo link aparece como "🚫 Cancelou pelo lembrete" (com "cancele na Nutrium" enquanto a
   consulta ainda estiver na agenda).
   Em toda consulta cancelada (e em quem cancelou pelo lembrete): dois botões só com ícone, `[📋]` (copiar) e `[📲]` (WhatsApp), com a
   mensagem genérica perguntando se quer remarcar ([Nome], [Data] — “consulta de [Data]” vira “de hoje”, “de amanhã”,
   “de ontem” ou “do dia 25/11”; editável em Mensagem → "Mensagem para quem cancelou",
   chave `whatsapp_rebook_message`), e ao lado o aviso curto "✉️ dd/mm" (enviada) ou "não enviada" (usa a
   coluna `return_msg_at`, a mesma do "último contato").
   **Quem faltou** (marcado `[Faltou]`, numa consulta normal ou cancelada) recebe outra mensagem nos mesmos ícones 📋 📲:
   "te aguardei [Minutos] minutos na chamada, mas você não compareceu…", com **[Minutos] = 10 na primeira consulta e 5 no
   retorno** (ela não pode esperar mais sem atrasar as seguintes; primeira consulta = sem consulta anterior registrada).
   Editável em Mensagem → "Mensagem para quem faltou" (chave `whatsapp_noshow_message`). Se a paciente remarcar, resolvido; se não responder, depois de
   50 dias sem consulta entra no alerta "Sem retorno", onde aparece a data do último contato.
   Como funciona: o Google tira da agenda as consultas canceladas no Nutrium,
   então o software guarda uma **"fotografia" da agenda** (tabela `calendar_snapshot`, de 3 dias atrás a 60 dias à
   frente, atualizada no máximo a cada 2 minutos ao abrir a tela inicial ou os lembretes). Uma consulta que estava na
   fotografia e sumiu da agenda vira "cancelada". Limitação: só reconhece consultas que o software já tinha visto
   antes do cancelamento. Proteção: se a agenda vier vazia de repente (erro do Google), nada é marcado como cancelado.
   **📲 Enviar lembretes:** consultas da data escolhida (padrão: **amanhã**; na sexta, escolher segunda), pela agenda
   do Google (sem agenda, planilha do Nutrium); canceladas não entram. Todos marcados, seleção individual,
   `[Marcar todos]` / `[Desmarcar todos]`, fila de envio pelo WhatsApp. Coluna **Resposta** do paciente
   (✅ confirmou, 📅 quer remarcar, ❌ não vai, ⏳ sem resposta, com o recado se houver). Sem telefone: campo para
   digitar ali mesmo. Não vinculados: aviso para vincular pelo calendário.
2. **📊 Estatísticas**. Período: `[30 dias | 90 dias | Por mês | Desde o início]`; em "Por mês", escolhe **de [mês] até
   [mês]** (um mês só ou vários, ex.: ago/26 a dez/26). **Contam só as consultas que receberam lembrete, a partir do
   primeiro lembrete enviado.** Uma **tabela compacta** (Situação · Consultas · % · Como conta), em grupos:
   - ✅ **Confirmou e veio** / **Confirmou e faltou** (inclui quem desmarcou depois de confirmar);
   - ⏳ **Não respondeu e veio** / **Não respondeu e faltou**;
   - ⚡ **Desmarcou em cima da hora** (cancelada no próprio dia da consulta, ou depois de confirmar);
   - ✖ **Falta sem aviso** (marcada como "Faltou": não avisou, não pediu para remarcar, não apareceu).
   Mais "Quem mais falta". Consultas sem "Veio / Faltou" marcado ficam fora das porcentagens (aparece a contagem).
3. **⚙️ Mensagem:** texto com **[Nome]**, **[Quando]**, **[Data]**, **[Hora]**, **[Link da consulta]** (videochamada do
   evento) e **[Link de confirmação]** (avisa se o link de confirmação ficar de fora).

**Confirmação pelo paciente:** cada lembrete leva um link único (`…/c.html?t=CÓDIGO`, tabela `appointment_reminders`,
coluna `token`). A página mostra o dia e a hora da consulta e três botões: ✅ Confirmo · 📅 Preciso remarcar ·
❌ Não vou poder ir. Em **"Preciso remarcar"**, o paciente marca os **dias da semana** que ficam melhores (**segunda a sexta**; não há atendimento aos sábados) e
**uma ou mais faixas de horário** (09:00 às 11:00, 11:00 às 13:00, 14:00 às 17:00), obrigatórios, com a observação "Às sextas, só até 13:00"
(se marcar só a sexta, a faixa da tarde fica desativada), e pode deixar um
recado (coluna `response_prefs`). Em "Enviar lembretes" aparece "🗓️ seg, qua · 9h–11h, 14h–17h" e o recado.
Pode mudar a resposta até o dia da consulta. Sem login: só as funções
`get_appointment(token)` e `respond_appointment(token, resposta, recado)`.

**Calendário da tela inicial:** ✅/📅/❌ ao lado do horário e consulta com falta riscada ("· faltou").
Aviso na tela inicial: "N pacientes com consulta amanhã para lembrar".

### 4.4 Link e resposta sem login

- Cada envio gera um código aleatório de 128 bits (link `…/q.html?t=CÓDIGO`), ligado no banco a:
  paciente, modelo e data de envio.
- O formulário abre com "Olá, [primeiro nome]!" e não mostra nenhum outro dado.
- A resposta cai direto no histórico do paciente.
- O paciente só consegue usar duas funções do banco: `get_questionnaire(token)` (lê o próprio questionário)
  e `submit_questionnaire(token, respostas)` (responde uma vez). As tabelas continuam fechadas para quem não está logado.
- Ao enviar um novo questionário, o link anterior ainda sem resposta vence.
- As respostas entram no pedido de resumo pré-consulta (as 12 mais recentes) e contam como atividade no alerta de 50 dias.

### 4.4.1 Taxa de resposta

- No topo de "Envios e respostas" (acima dos envios de hoje), com o mesmo seletor de período das estatísticas dos lembretes
  (`[30 dias | 90 dias | Por mês (de… até…) | Desde o início]`):
  - de **todos** os questionários enviados no período (1º envio e 2ª tentativa), em quadros separados que **somam 100%**:
    **Respondidos**, **Pendentes** (menos de 7 dias, ainda no prazo) e **Sem resposta** (7 dias sem resposta ou link
    vencido); o último é o que falta para 100%, para não dar 99% ou 101% no arredondamento;
  - **tempo para preencher** (valor típico/mediana, de quando o paciente **abre o link** até enviar; a abertura fica em
    `questionnaire_sends.opened_at`, gravada pelo `get_questionnaire`, por isso só conta a partir de 01/12/2026).
  - **Saíram** (a pedido): efeito do lembrete, "tempo até responder", taxa por envio (1º / 2ª tentativa), quadro "em
    aberto" e a taxa por paciente desta página (ela fica só na ficha).
- Na ficha (seção Questionários): taxa do paciente e quanto tempo costuma levar para preencher.

### 4.5 Log de disparos e respostas

| Paciente | Questionário | Enviado em | Status |
|---|---|---|---|
| Maria Silva | Acompanhamento semanal | 05/11/2026 | 🟢 Respondido (há 2 dias), clicável para ver o resumo |
| João Santos | Acompanhamento semanal | 06/11/2026 | 🟡 Pendente (há 5 dias) |

---

## 5. Sem ativo/inativo

- O sistema não tem a escolha "ativo/inativo". O que tira um paciente das listas é só a regra dos 100 dias
  (sem consulta e sem nada marcado), e ele volta sozinho ao marcar consulta. Dados antigos com `status = 'inativo'`
  são ignorados.

---

## 6. Fluxo diário

```
Durante o dia
  ├─ Home mostra as consultas do dia (Google Agenda)
  ├─ Paciente novo → cadastro rápido (nome, nascimento, telefone)
  └─ [Iniciar consulta] → anota a anamnese no painel lateral

Envios
  └─ Questionários → "Envios e respostas" → "Envios de hoje" → conferir a lista → [Enviar para os selecionados]

Final do dia (montagem dos planos)
  ├─ Exporta a planilha no Nutrium (chega por e-mail)
  ├─ [Importar planilha do Nutrium] → revisão dos não encontrados
  ├─ Motor de cálculos → meta calórica
  └─ Monta e entrega o plano no Nutrium
```

---

## 7. Data da última consulta

- **A partir do uso do software:** última consulta iniciada no software (`[Iniciar consulta]`).
- **Histórico anterior:** aba "Consultas" da planilha do Nutrium, considerando só datas até hoje.
- **Consulta que não aconteceu não conta** (a planilha do Nutrium não diz se a consulta foi cancelada): uma data da
  planilha é ignorada, como última consulta e como próxima consulta, se **sumiu do Google Agenda** (fotografia
  `calendar_snapshot`) ou foi marcada **Faltou / Cancelou** em Consultas de hoje (função `nutrium_slot_off` na visão
  `patient_overview`). Vale daqui para frente: cancelamentos de antes da fotografia (iniciada em 24/11/2026) não são
  reconhecidos (decisão da nutricionista: não precisa corrigir os antigos).
  Datas repetidas no mesmo dia contam como uma consulta.
- *A verificar:* se consultas canceladas aparecem na exportação. Se aparecerem, o sistema usa a agenda
  para descartá-las.

---

## 8. Importação da planilha do Nutrium

**Como exportar:** no Nutrium, menu do usuário → Privacidade e notificações → "Exportar informações de
todos os clientes". O arquivo chega por e-mail. Usar o **.xlsx** exatamente como chega, sem editar.
O .csv tem problema de acentuação.

**Abas usadas:**

| Aba | Colunas | O que o sistema usa |
|---|---|---|
| Perfil do paciente | E-mail, Nome, Data de nascimento, Gênero, Telefone, Data de registro, Etiquetas, Local de consulta (+ colunas sempre vazias) | Cadastro |
| Consultas | E-mail, Data, Hora de início, Hora de término | Histórico de consultas antigas |
| Medições | E-mail, Medição, Data, Valor, Unidade, Registrada por | **Só "Peso" e "Altura"**. O resto é ignorado |

**Cruzamento com os pacientes do sistema (nesta ordem):**

1. **E-mail.** Pacientes sem e-mail têm um e-mail interno da Nutrium (`k1234567@patients.nutrium.com`),
   que também funciona como ID.
2. Nome (sem acentos, minúsculas, sem espaços extras) + data de nascimento.
3. Se nenhum bater, entra na **tela de revisão**: "X pacientes não encontrados: vincular a um existente
   ou criar novo".

**Regras:**

- Mesma pessoa com duas contas (e-mails diferentes): juntar num paciente só. O e-mail da conta com data
  mais recente vira o principal e o antigo fica guardado como secundário.
- Telefone: o do sistema prevalece (no Nutrium quase sempre está vazio).
- **Regra dos 100 dias:** fica fora da base quem está há **mais de 100 dias da última consulta e não tem consulta
  marcada**. Uma consulta futura conta como atividade (quem marcou fica). Sem nenhuma consulta, vale a data de
  registro. Uma consulta registrada no software nos últimos 100 dias também conta.
  - Quem ainda não está no sistema: não é importado.
  - Quem já está no sistema: é **removido automaticamente** na importação.
  - Exceção: se tiver anotações da nutricionista (consulta registrada no software ou resumo salvo), **não é apagado**:
    só some das listas (pela regra da tela) e continua aparecendo na busca.
  - Se a pessoa marcar consulta de novo, volta na importação seguinte.
- Fora isso, a importação nunca apaga dados do sistema, só acrescenta ou atualiza.

---

## 9. Google Agenda

- Conexão em **⚙️ Configurações**: a nutricionista cola o **endereço secreto no formato iCal** da agenda
  (Google Agenda → Configurações → a agenda → "Integrar agenda"). Fica em `app_settings` (`calendar_ics_url`).
- O navegador não pode ler a agenda do Google direto. Quem busca é o banco: função `fetch_calendar()` com a
  extensão `http` do Supabase, só para usuária logada e só para endereços `https://calendar.google.com/calendar/ical/…`.
- Só considera eventos cujo título começa com **"Consulta de nutrição - "** e que não estão cancelados.
- Vínculo com o paciente: 1º pelo **e-mail do convidado**, 2º pelo **nome no título** (ou nome alternativo salvo),
  3º "não vinculado" na home. O e-mail da dona da agenda (organizador, ou que aparece em muitas consultas) nunca
  é usado no vínculo.
- Reagendamentos e cancelamentos são feitos no Nutrium e refletidos na agenda. A home lê a agenda ao abrir
  (guarda por 5 minutos) e tem o botão `[↻ Atualizar]`.
- O telefone **não** vem pela agenda.

## 10. IA no modo B: como funciona na tela

1. Botão `[Copiar pedido para a IA]`: copia o texto com as instruções e os dados, sem identificação pessoal.
2. A nutricionista cola na IA que já assina (e anexa a foto ou o PDF, quando for o caso).
3. A IA responde num formato padronizado (instruído no pedido).
4. Botão `[Colar resposta]` → o sistema lê → tela de revisão → `[Confirmar e salvar]`.

É usado em: resumo pré-consulta, pergunta sobre o histórico, fator de atividade, leitura de bioimpedância,
leitura de exames, relatório de evolução e quadro de insights.

---

## 11. Segurança e LGPD

- Acesso só com o e-mail e a senha dela (novos cadastros desligados no Supabase).
- Sem camadas extras de criptografia, por decisão da usuária (uso pessoal).
- Banco com regras de acesso: o paciente só consegue gravar a resposta do próprio link, sem ler nada.
- Pedidos para a IA sem dados pessoais (código do paciente).
- Backup semanal (ver §12).
- O repositório do código é **público** (exigência do GitHub Pages gratuito). Ele nunca contém dados de pacientes.
- Recomendação: incluir no termo de atendimento que são usadas ferramentas digitais de acompanhamento.

---

## 12. Infraestrutura (custo zero)

| Parte | Serviço | Observação |
|---|---|---|
| Banco de dados e login | Supabase (plano gratuito) — **única conta nova** | 500 MB de banco (o sistema guarda só texto; nenhum arquivo). Pausa após 7 dias sem uso. O uso aparece em ⚙️ Configurações → "Espaço usado" (função `db_usage()`) |
| Site | GitHub Pages (gratuito) | Exige repositório público (só o código). Atualiza sozinho a cada mudança |
| Código | GitHub (repositório `consultorio_nutri`, em outra conta) | Versão de tudo e histórico de mudanças |
| Agenda | Endereço secreto iCal do Google Agenda | Gratuito, sem Google Cloud |
| WhatsApp | links `wa.me` | Gratuito |
| IA | modo B (assinatura que ela já tem) | Sem custo extra |
| Backup | botão `[⬇️ Baixar backup agora]` em Configurações (arquivo .json com todas as tabelas, sem o endereço secreto da agenda) + aviso semanal na tela inicial | O plano gratuito do Supabase não faz backup. A cópia automática no Google Drive exigiria Google Cloud (fora, por decisão de custo zero/simplicidade): ela guarda o arquivo numa pasta do Drive |

---

## 13. Ordem de construção

| Fase | Entrega | Já dá para usar? |
|---|---|---|
| 1 | Login, cadastro rápido, importação do Nutrium, ficha, painel de anotações, iniciar consulta, histórico de anamneses, resumo pré-consulta e pergunta sobre o histórico (modo B) | Sim: substitui as anotações |
| 2 | Medições (texto, foto via IA modo B, tabela), gráficos, motor de cálculos com sugestão de fator pela IA, histórico de cálculos | Sim: cálculos rápidos |
| 3 | Google Agenda na home, alerta de 50 dias | Sim |
| 4 | Questionários: modelos, links, envios de hoje, reenvios, log, gráficos na ficha | Sim |
| 5 | (IA modo B já antecipada nas Fases 1 e 2) | – |
| 6 | Exames laboratoriais, PDF dos gráficos, relatório por IA, quadro de insights, backup automático | Sim |

---

## 14. Pendências

- [ ] Verificar se consultas canceladas aparecem na aba "Consultas" da exportação.
- [ ] Definir as perguntas do primeiro questionário padrão.
- [ ] Detalhar o quadro de insights.

## Menu de cima

"Consultório Nutri" (sem o emoji, a pedido; com os pontinhos da logo) (leva à tela inicial, com a lista de pacientes) · Lembretes de consulta · Questionários ·
Recomendações · Condutas · Importar Nutrium · ⚙️ Configurações. O link "Pacientes" foi retirado (fazia o mesmo que o nome do consultório).

## Copiar o nome do paciente
Na **ficha do paciente**, depois do 💬 vem o botão **📲**: abre a conversa no WhatsApp (`https://wa.me/<número>`),
sem mensagem escrita. Só aparece quando o paciente tem telefone cadastrado.
Depois vem o **👤**: abre o **perfil do paciente na Nutrium, na aba Informações**
(`https://app.nutrium.com/patients/<número>/information`, na aba "nutrium"). O número não vem na planilha: na primeira
vez o botão pede para colar o endereço do perfil (qualquer endereço com `/patients/<número>`), e ele fica guardado em
`patients.nutrium_id`. O **✎** ao lado troca ou apaga o link.
- **O 👤 aparece em todo lugar com nome de paciente** (junto do ⧉ e do 💬): calendário (janela do paciente), lembretes de
  consulta, questionários, listas da tela inicial e ficha. Ao clicar: usa o número já salvo (também vem no
  `patient_overview.nutrium_id`), senão pergunta ao banco e à extensão; se ninguém souber, a extensão procura pela busca
  da Nutrium e salva. Com a extensão 1.7.2+, o perfil abre na aba da Nutrium já aberta. O ✎ (colar o link à mão) fica
  só na ficha.
- **Com a extensão 1.6+ o número é aprendido sozinho:** sempre que ela abre um perfil na Nutrium (`/patients/<número>/…`),
  a extensão anota o número junto com as linhas com cara de nome do topo da página (só neste computador,
  `chrome.storage.local`; linhas que aparecem em 3+ perfis, como o nome dela, não contam). Ao abrir a ficha, o site
  pergunta à extensão e, se ela conhecer o paciente, salva o número e o 👤 já vira link. Se não conhecer, o 👤 abre a
  Nutrium com o aviso "abra o perfil de Fulano": quando ela entra no perfil (a página precisa mostrar o nome pedido), a
  extensão avisa o site, que salva o número, e leva para a aba Informações. Sem a extensão, continua o "colar o endereço".
  Versão 1.6.1: `app.nutrium.com/patients` não existe (404). O 👤 abre a **página inicial** da Nutrium até a extensão
  aprender o endereço da lista de pacientes: a página de onde ela entra num perfil (referrer ou troca de página) vira o
  lugar que o 👤 abre (`listUrl`; conversas e perfis não contam; um endereço com "patient/client" não é trocado por um sem).
  Versão 1.6.2: página de erro (título "Erro" / "Página não encontrada") nunca vira lista; se o endereço guardado der
  erro, a extensão o esquece (`badPaths`) e, com um pedido aberto, vai para a página inicial mantendo o aviso.
  **Versão 1.7: procura sozinha.** O 👤 de um paciente desconhecido abre as conversas da Nutrium, abre o "Enviar
  mensagem", busca o nome no "Enviar para" (mesmo caminho das mensagens) e pega os números ligados ao paciente escolhido
  (valor do campo e números dos dados do resultado do Select2). Vai para `/patients/<número>/information` e só guarda se a
  página mostrar o nome pedido; senão tenta o próximo número (até 4) e, sem nenhum, volta ao modo manual ("abra o perfil
  de Fulano"). Nada é enviado: o quadro de mensagem é só usado para a busca.
  Versão 1.7.1: na busca pelo "Enviar para", a extensão anota o **endereço que a Nutrium consulta** (`searchUrl`, tirado da
  lista de requisições da página, com o nome trocado por `__Q__`). Dali em diante o 👤 abre a página inicial da Nutrium e
  pergunta direto a esse endereço (`fetch` com o login dela), pega os números dos itens com o nome e vai para o perfil,
  sem abrir as mensagens. Se a pergunta direta falhar, esquece o endereço e volta pelo caminho das mensagens.

Ao lado do **⧉** há o botão **💬**: copia o nome e abre (ou volta para) a aba de conversas da Nutrium
(`https://app.nutrium.com/professionals/conversations`, sempre a mesma aba, de nome "nutrium"); lá ela cola o nome na
busca. A Nutrium não tem endereço próprio para a conversa de cada paciente nem API para enviar mensagens; uma extensão
do Chrome que deixe a mensagem escrita na caixa do chat (ela aperta Enter) é o próximo passo possível, se ela quiser.

Ao lado do nome do paciente, um botãozinho **⧉** copia o nome (mostra "✓ copiado"), para colar na busca da Nutrium
sem digitar. Aparece em: **título da ficha do paciente**, **janelinha do paciente no calendário**, Sem retorno há mais de 50 dias (e Pacientes perdidos), Lembretes de consulta (lista de envio,
já enviados, sem telefone e Consultas de hoje) e Questionários (envios de hoje, lembretes, sem telefone, não
responderam os 2 últimos e Questionários enviados).

## Recomendações (menu de cima: "Recomendações")

Biblioteca de **textos prontos** que a nutricionista monta (ex.: uso de creatina, como comprar e usar whey protein)
para copiar e colar para o paciente. Tabela `recommendations` (título, categoria opcional, texto).

- **Lista** (não cartões, a pedido), separada por categoria (título de cada categoria): uma linha por recomendação,
  com o título, a primeira linha do texto e `[📋 Copiar]` (copia só o texto), `[✏️ Editar]` e `[Apagar]`. Clicar no
  título (▸) abre o texto inteiro ali mesmo (▾ fecha).
- **Busca** no topo (sem acento e por várias palavras, procura no título, na categoria e no texto) e **filtro por
  categoria** (botões com a contagem).
- `[+ Nova recomendação]` abre o editor: título, categoria (sugere as já usadas) e texto.
- Entra no backup. Nada de dado de paciente: são textos gerais.
- **Switch liga/desliga "Ativa / Inativa"** em cada recomendação (coluna `active`, padrão ativa): só as ativas aparecem para
  escolher na ficha do paciente (nem toda recomendação é para mandar ao paciente). As inativas ficam esmaecidas. Se o
  banco ainda não tiver a coluna (schema.sql não rodado), a página avisa o que fazer.
- **Na ficha do paciente, lateral esquerda (afastada 48 px da área central) — "💬 Recomendações":** lista das ativas, por categoria, com busca e um
  **botão liga/desliga** para aquele paciente (tabela `patient_recommendations`). Ex.: paciente diabética e anêmica →
  liga "Anemia…" e "Diabetes…". Mostra quantas estão ligadas e `copiar ligadas` (título e texto de cada uma). Uma que
  for desativada depois continua aparecendo para quem já a tinha ligada, marcada "(inativa)". **Com o painel da consulta
  aberto, a lateral continua visível** (220 px, letra um pouco menor) e a página usa a largura toda; só em telas
  estreitas (até 1150 px) ela some. No celular, vai para baixo.
- **As ligadas entram no PDF** automaticamente (seção "Recomendações", logo depois dos Combinados; sem opção na janela
  do PDF), **separadas pela categoria** definida na aba Recomendações (faixa com o nome da categoria, ex.:
  "Doenças/Condições", "Sono"; sem categoria = "Outras"): título e texto, em parágrafos (texto longo continua na
  folha seguinte).

## Condutas (menu de cima: "Condutas")

Mesmo esquema de Recomendações (lista por categoria, busca, filtro, `[📋 Copiar]`, `[✏️ Editar]`, `[Apagar]`), mas
para **anotações da nutricionista**: condutas de suplementação (doses, forma de uso, duração), protocolos e ajustes.
Mesma tabela `recommendations`, coluna `kind` = `'conduta'` (as recomendações são `'recomendacao'`, o padrão); cada
página mostra só o seu tipo.

## Tamanho da letra

Letra menor no site todo (a pedido): raiz `html { font-size: 14px }` (títulos, números e botões em rem diminuem
juntos, ~12%) e texto corrido em 13,5 px; painel da consulta com 430 px. O **PDF não muda**: ao imprimir, a raiz volta
a 16 px (`html:has(body.printing)`), e as folhas são medidas já nesse tamanho.

## Envio pela Nutrium com a extensão do Chrome (pasta `extensao-nutrium/`)

A Nutrium não tem API para mensagens nem endereço por conversa (`/professionals/conversations` é a lista). Para não
precisar colar tudo à mão, há uma **extensão do Chrome** (instalada uma vez, "Carregar sem compactação"; passo a passo
no `extensao-nutrium/README.md`):

- No site, todo **"📋 Copiar"** de mensagem para paciente (questionário, lembrete do questionário, lembrete de consulta,
  retorno, quem cancelou/faltou, recomendações ligadas) passa por `deliverNutrium` (`js/lib/nutriumext.js`): copia a
  mensagem como sempre e, **se a extensão estiver instalada**, pede para ela preencher a Nutrium.
- A extensão abre (ou volta para) a aba de conversas da Nutrium, clica em **"Enviar mensagem"**, escolhe o paciente em
  **"Enviar para"** (digita o nome e clica na opção com o mesmo nome), preenche o **Assunto** e a **Mensagem** e mostra
  um aviso. **Não clica em enviar**: a nutricionista confere e envia. Se não achar o paciente, avisa para escolher à mão.
- Não guarda senha (o login na Nutrium é feito por ela). Pedidos com mais de 2 minutos são descartados.
- Versão 1.1: espera até 30 s a Nutrium carregar; procura o botão "Enviar mensagem" em qualquer elemento clicável;
  funciona também em quadros internos da página (`all_frames`) e quando a aba já estava aberta na mesma página (a
  extensão avisa a página de novo). Com a extensão, o **💬** ao lado do nome também abre o "Enviar mensagem" com o
  paciente já escolhido (sem assunto e sem mensagem).
- Versão 1.2: aviso fixo com o passo a passo (1/4 procurando o botão, 2/4 abrindo, 3/4 paciente, 4/4 assunto e
  mensagem); tenta três jeitos de clicar no botão; se travar, aviso laranja com **"📋 Copiar informações para o
  Claude"**, que copia só a estrutura técnica da tela (etiquetas, classes, tipos, placeholders e os rótulos fixos), sem
  nenhum texto de paciente, para ajustar a extensão à tela real da Nutrium.
- Versão 1.2.1: o botão real da Nutrium é um `div.nds-btn-primary-blue` com ícone de seta cujo nome fica grudado no
  texto ("Enviar mensagemarrow_forward"); a busca passou a aceitar isso.
- Versão 1.3: espera o quadro terminar de abrir; escreve como se fosse digitado (`insertText`) e **confere se o
  assunto e a mensagem continuaram lá** (até 5 tentativas, a Nutrium pode limpar o quadro ao abrir); o paciente é
  escolhido **só entre os itens que aparecem ao digitar** no "Enviar para" (ignora o mesmo nome na lista de conversas
  atrás do quadro) e confere se o nome ficou no campo; só diz "Pronto" se tudo ficou certo, senão mostra o que falta e o
  botão de diagnóstico (com o resultado de cada etapa).
- Versão 1.3.1: a conferência do paciente só vale com a lista **fechada** e o nome visível no campo (antes, o nome na
  própria lista aberta enganava a conferência); se o clique na opção não escolher, tenta pelo **teclado** (seta para
  baixo + Enter); o aviso "Pronto" também tem o botão "ℹ️ informações" (diagnóstico).
- Versão 1.4: o "Enviar para" da Nutrium é um **Select2 3.x** sobre `<select name="conversation[recipient_id]">`
  escondido (descoberto pelo diagnóstico). A extensão escolhe a opção com o nome do paciente **direto nesse `<select>`**
  (preferindo o nome exato) e dispara "change", e o Select2 atualiza o campo visível; se não bastar, abre o Select2
  (`a.select2-choice`), digita na busca (`.select2-input`) e clica no resultado (`.select2-result-selectable`). Testada
  com o Select2 3.5.4 de verdade.
- Versão 1.5: o `<select>` do destinatário vem **vazio (0 opções)**: a Nutrium busca os pacientes no servidor conforme
  se digita. Por isso a extensão (permissão nova "scripting") roda, dentro da própria página da Nutrium, os comandos do
  Select2 dela pelo jQuery da página: `select2('open')`, digita o nome na busca, espera até ~8 s o resultado do servidor
  (prefere o nome exato; tenta de novo com primeiro + último nome e depois só o primeiro) e escolhe o resultado. Aceita o
  campo como `<select>` ou `<input type="hidden">`. Testada com Select2 3.5.4 com busca atrasada (imitando o servidor).
- Versão 1.5.1: a página pode ter **mais de um** campo `recipient_id` e **mais de um jQuery** (o diagnóstico real deu
  "Select2 não encontrado no campo"). A extensão fica com o campo cujo Select2 está visível, usa o jQuery que guarda o
  Select2 e, se nenhum guardar, imita a pessoa (mousedown no `a.select2-choice`, digita na `.select2-input`, mouseup no
  resultado). A lista aberta do Select2 3.5 **continua com a classe `select2-display-none`**: vale o que aparece na tela.
- Versão 1.5.2: na Nutrium real, o jQuery global não guarda o Select2 e o mousedown sintético **não abriu** a lista.
  Agora a extensão acha a instância do Select2 também pelos dados que o jQuery 2/3 grava no próprio elemento
  (propriedade `jQuery…`), procura todos os jQuery da página, e tenta abrir de vários jeitos, um de cada vez: comando
  `open()`, mousedown, teclado (seta para baixo com keyCode de verdade) e clique. Escolhe o resultado por
  `highlight()` + `selectHighlighted()` quando tem a instância. O diagnóstico mostra qual jeito abriu, versões do jQuery
  e quantos itens vieram (nunca nomes). Testada também numa imitação que ignora eventos sintéticos e esconde o jQuery.
- Versão 1.5.3: o diagnóstico real mostrou o jQuery 3.7 com Select2 na página, mas o campo **ainda sem o Select2 montado**
  na hora ("caixa: -"): a Nutrium monta o "Enviar para" depois de abrir a janela. A extensão agora procura de novo a
  cada 200 ms, por até ~8 s, até achar a caixa do Select2 visível e a instância (ou, depois de 3 s com a caixa, segue
  imitando a pessoa). Testada numa imitação que monta o Select2 2,5 s depois de abrir a janela.
- **Assuntos** de cada tipo em Configurações → "📨 Envio pela Nutrium" (chave `nutrium_subjects`), com padrões:
  Questionário semanal · Lembrete: questionário semanal · Lembrete de consulta · Vamos agendar seu retorno? · Remarcar
  consulta · Sua consulta de hoje · Recomendações. O quadro mostra se a extensão está instalada neste navegador.
- Testada numa imitação da tela da Nutrium (a real não é acessível ao desenvolvimento): pode precisar de ajuste se a
  Nutrium usar outra estrutura no "Enviar para".


## Paciente particular e atendimentos do mês (01/12/2026)

- **Paciente particular:** chave "Particular" na ficha (ao lado de "Questionários: ativos"), marcada à mão
  (`patients.particular`, também no `patient_overview`). Onde o nome aparece com os botões ⧉ 💬 👤 (lembretes,
  questionários, listas, janela do calendário, ficha) vai a etiqueta discreta **"particular"** (lilás); na lista "Todos
  os pacientes" também, e no calendário um **"P"** pequeno depois do nome. Filtro **"Só particulares"** em "Todos os
  pacientes".
- **📊 Atendimentos do mês** (coluna da **esquerda** da tela inicial, a pedido; ‹ › e **"🔎 Ver outro mês"**; sem
  legenda; **"▸ Ver quais"** lista as consultas contadas): **só conta a consulta que está como "veio" na coluna
  "Compareceu?"** dos lembretes de consulta (marcada à mão como Veio ou, sem marcação, com consulta registrada no
  software nesse dia; faltou/cancelou/remarcou ou sem marcação não contam). **Tipo:** paciente marcado como
  **particular** → Particulares; senão, pelo **horário marcado na agenda**: **1 hora → Primeiras consultas**, **30 min →
  Retornos** (não importa quanto durou de verdade). O mesmo paciente no mesmo dia conta uma vez só (evento repetido na
  agenda). Meses de antes da agenda: consultas da planilha da Nutrium, com o mesmo critério de "veio".

- **Lembretes de consulta já enviados** (01/12/2026, igual aos questionários): mostram por onde foram mandados
  (**✉️ dd/mm** Nutrium e/ou **📲 dd/mm** WhatsApp; colunas `appointment_reminders.nutrium_at` / `whatsapp_at`) e têm
  **📋 Copiar de novo** e **📲 WhatsApp**, que mandam a mesma mensagem com o mesmo link de confirmação e anotam o canal
  (para mandar pelos dois: copiar para a Nutrium e também pelo WhatsApp).
- **Links do paciente (questionário e confirmação de consulta) com internet instável** (01/12/2026): ao abrir, a página
  tenta falar com o banco até 4 vezes (espera 1 s, 2 s e 4 s) antes de mostrar "Não foi possível abrir"; essa tela
  sugere trocar entre Wi-Fi e dados móveis e tem o botão **"Tentar de novo"**.
- **Fila "Enviar para os selecionados"** (questionários e lembretes de consulta, 02/12/2026): **📋 Copiar para a Nutrium**
  e **📲 Abrir WhatsApp** podem ser feitos os dois para o mesmo paciente (mesma mensagem e mesmo link; o 2º só anota o
  canal no mesmo envio). O botão feito fica com ✓; a fila **só passa para o próximo quando os dois foram feitos** (ou
  quando o paciente não tem WhatsApp). Para mandar só por um, **"Próximo →"** (antes de fazer qualquer um, "Pular").
- **Sem telefone na lista de envio** (02/12/2026): em questionários e lembretes de consulta, quem não tem telefone entra
  também na lista principal de envio (e na fila "Enviar para os selecionados") com a etiqueta "sem telefone" e o
  **📲 WhatsApp desativado** (só 📋 Nutrium); continua também na lista de baixo para salvar o telefone.
- Em "Envios de hoje" o enviado mostra **✓ Enviado ✉️ 📲** conforme os canais feitos (antes ficava "✓ Enviado
  (copiado)" mesmo depois do WhatsApp).
- **Paciente com 2 perfis na Nutrium** (03/12/2026): a importação junta numa ficha todos os perfis ligados a ela (pelos
  e-mails guardados em `patients.emails` e por nome + nascimento) e soma consultas e peso/altura de todos. Na ficha, a
  linha **"Perfis da Nutrium"** mostra cada perfil (e-mail; sem e-mail, "ID <número> (sem e-mail)", o mesmo ID do perfil
  na Nutrium) e o principal, com **"Não usar este perfil"**: o e-mail sai da ficha e vai para `patients.nutrium_ignored`,
  e o perfil fica fora de todas as importações seguintes (cadastro, consultas e medições; como a importação refaz os
  dados da Nutrium, a próxima já sai só com os perfis em uso). "voltar a usar" desfaz.
- **Gráficos com muitos registros** (04/12/2026): margem nas pontas (3% do período, mínimo 1 dia) para o primeiro e o
  último ponto aparecerem inteiros; embaixo, sempre a data da primeira e da última medida (e algumas no meio). Com mais de
  12 registros, o gráfico ocupa a **largura toda e fica mais baixo** (ficha e PDF); no PDF, os demais continuam em pares.
- **Última folha do PDF** (04/12/2026): só puxa conteúdo da folha anterior quando a última ficaria **só com a
  assinatura**, e então leva o mínimo (último parágrafo inteiro, sem cortar no meio). Antes puxava ~4 cm e deixava espaço
  vazio na folha anterior quando o texto passava um pouquinho da página.
- **Assinatura do PDF mais compacta** (04/12/2026): a medida da assinatura não conta mais a margem de cima (~9 mm) que
  na folha não existe, o espaço acima dos pontinhos diminuiu e ela fica a 6 mm da borda. Assim cabe mais texto na
  última folha junto com a assinatura.
- **Formatação de texto** (04/12/2026): barrinha **B · • Tópicos · Título · Subtítulo 1 · Subtítulo 2** em cima das caixas
  de Combinados (consulta), Recomendações/Condutas e das mensagens (questionário, lembrete de consulta, retorno, cancelou,
  faltou). Marcas simples no texto (`js/lib/richtext.js`): `**negrito**`, linha com `- ` = tópico, `# ` título, `## `
  subtítulo 1, `### ` subtítulo 2. **PDF** e lista de Recomendações: formatado de verdade (títulos não ficam sozinhos no
  pé da folha). **WhatsApp** (`whatsappUrl`): títulos e negrito viram `*negrito*`, tópicos `•`. **Nutrium**
  (`deliverNutrium`) e "📋 Copiar" das Recomendações: texto simples, sem as marcas, tópicos `•`.
- **Atalhos e imagens nos textos** (04/12/2026): a barrinha acompanha a rolagem (fica no alto da caixa enquanto se
  escreve). Atalhos: **Ctrl+B** negrito · **Ctrl+Shift+8** tópicos · **Alt+1** título · **Alt+2** subtítulo 1 ·
  **Alt+3** subtítulo 2. Nos **Combinados** e nas **Recomendações/Condutas** dá para **colar imagem (Ctrl+V)** ou
  "🖼️ Imagem" (arquivo): reduzida no navegador (lado maior 1100 px, JPEG) e guardada na tabela `text_images`; o texto
  guarda `[imagem:ID]` numa linha própria (miniaturas embaixo da caixa; apagar a linha tira a imagem). Aparece na lista
  de Recomendações e no **PDF** (até ~6,5 cm de altura; carregada antes de montar as folhas). Nas mensagens de
  WhatsApp/Nutrium as imagens ficam de fora (vão só como texto).
- **Caixas de texto longas** (04/12/2026): ao crescer junto com o texto, a caixa encolhia por um instante para medir e a
  janela com rolagem própria (ex.: modal de editar recomendação) pulava para o início/fim. Agora a rolagem de quem rola
  (modal e página) é guardada e devolvida na hora (`fitHeight` em common.js). No Chrome/Edge novos a caixa usa o
  `field-sizing: content` do próprio navegador (cresce sem encolher para medir); a medida antiga fica só como reserva.
- **Espaçamento fiel no PDF** (05/12/2026): nos combinados e recomendações, cada linha em branco vira o espaço de uma
  linha (até 3 seguidas; antes várias viravam um espacinho só), títulos/subtítulos têm respiro antes, e o recuo do
  começo da linha (subitens "o …") é mantido.
- **Tamanho e posição das imagens** (05/12/2026): embaixo da caixa de texto, cada miniatura tem **Tamanho**
  (Automático · Pequena 30% · Média 50% · Grande 75% · Largura toda) e **posição** (⬅ esquerda · ↔ centro · ➡ direita).
  A escolha fica na própria marca: `[imagem:ID|50%|centro]`. PDF e tela de Recomendações respeitam (a largura é da
  área do texto; altura proporcional, com limite para não passar da folha).
- **Imagens no fim da folha do PDF** (09/12/2026; sem redução desde 11/12/2026, a pedido dela, que corta as imagens
  para diagramar): quando uma imagem não cabe no espaço que sobra na folha, o PDF (1) **divide** a imagem numa faixa
  lisa (o fundo entre os quadros de um infográfico, sem atravessar desenho ou texto), com pelo menos 3 cm no pé da folha
  e 2 cm na seguinte, continuando o resto no topo da próxima folha; (2) se não houver onde cortar, ela vai inteira para
  a folha seguinte. A imagem **não é mais reduzida** para caber (só se for mais alta que uma folha inteira e não tiver
  onde cortar). As faixas são achadas no navegador na hora de gerar o PDF (`imageCuts` em `js/lib/textimages.js`).
- **Combinados prontos** (05/12/2026, igual às Recomendações): aba **Combinados** no menu (tabela `recommendations`
  com `kind = 'combinado'`), com título, categoria, busca, texto formatado/imagens e chave **Ativa/Inativa**. Na lateral
  esquerda da ficha, abaixo de Recomendações, o quadro **🤝 Combinados** lista os ativos com uma chave por paciente
  (mesma tabela `patient_recommendations`). No PDF, a seção **Combinados** junta o texto da última consulta e os
  combinados ligados (só o texto, sem o título, emendados com uma quebra de linha, como um texto único); a opção da janela do PDF vale para os dois.
- **Textos prontos** (05/12/2026): aba própria no menu (`kind = 'texto'`) para os textos colados à mão (boas-vindas,
  pedido de exames…): sem chave Ativa/Inativa, não vão para a ficha nem para o PDF; só copiar/editar/apagar.
  Recomendações e Combinados continuam com a chave e vão para a ficha e o PDF. No editor, o campo **"Onde fica"** move
  um texto entre Recomendações, Combinados, Textos prontos e Condutas.
- **Painel de anotações** (05/12/2026): na primeira consulta, o campo "Objetivos da consulta" passou a se chamar
  **"Resumo geral"** (mesma chave `objetivos`; também na janelinha do calendário). Os **combinados prontos** saíram da
  lateral da ficha e ficam **dentro do campo "Combinados / Conduta"** do painel: as chaves para ligar os que valem para
  o paciente (a seleção continua por paciente) e, embaixo, a caixa **"Extras"** (texto livre com formatação e imagens).
  No PDF sai tudo junto como um texto só.
- **Pedido de exames** (05/12/2026): na primeira consulta, "Observações sobre exames" (antes "…exames iniciais") fica
  logo depois de "Medicações de uso contínuo", seguido do bloco **🧪 Pedido de exames**; nos retornos, o bloco fica antes
  de "Adesão ao plano". O botão **"Novo pedido de exames"** usa o texto pronto com "exame" no título (aba Textos
  prontos primeiro; se houver mais de um, escolhe-se na lista) e abre a impressão de uma **folha separada** (salvar
  como PDF): cabeçalho com logo, "Pedido de exames", nome do paciente, data, o texto formatado e, no final, linha de
  **assinatura** com nome, profissão · CRN e contato. O pedido fica anotado na consulta
  (`anamnesis.pedido_exames = { at, title, textId }`) com **🖨️ Imprimir de novo** e **Desfazer**. O bloco mostra a
  data do **último pedido** feito em outra consulta ("há N dias"). Sem mudança no banco.
- **Botões da ficha** (07/12/2026): só **"▶ Iniciar consulta"** (abre com a data de hoje; para outra data, troca-se a
  data no painel — consulta ainda em branco troca sem pergunta). Saíram "Registrar consulta em outra data" e "Painel de
  anotações"; o painel abre pelo **Histórico de anamneses** ("✏️ Abrir" na linha ou "Editar no painel").
- **Pedido de exames ajustável por paciente** (07/12/2026): "Novo pedido de exames" abre uma janela com o pedido
  padrão (texto pronto): cada **tópico** vira uma **caixinha** (todas marcadas; "marcar/desmarcar todos"), subtítulos
  aparecem como grupos e as demais linhas (título, orientações) ficam fixas; caixa **"Exames extras"** (um por linha,
  entram na lista logo depois do último exame); "Ver como fica a folha". O texto ajustado fica salvo na consulta
  (`pedido_exames.text`) e é o que o "Imprimir de novo" usa; o padrão em Textos prontos não muda.
- **Pedido de exames com grupos** (07/12/2026): no texto padrão, uma linha que termina em ":" (ex.: "Vitaminas:") seguida
  de exames em tópicos vira **grupo**, com caixinha geral (marca/desmarca todos; fica "parcial" quando só alguns); grupo
  sem nenhum exame marcado sai da folha. A linha **"Indicação clínica:"** vira campo editável na janela (padrão
  "Avaliação e acompanhamento nutricional"). Os extras entram num grupo **"Outros:"** logo depois do último exame. Na
  folha, nomes dos grupos em negrito e a lista de exames em **duas colunas** (cada grupo inteiro numa coluna), para
  caber numa página com a assinatura.
- **Carimbo e assinatura no pedido de exames** (07/12/2026): em Configurações → "Relatório em PDF: sua identidade",
  campo **"Carimbo e assinatura"**: a foto/escaneamento é limpa no navegador (fundo do papel vira transparente, corta as
  sobras, até 900 px) e guardada **só no banco** (`app_settings.signature_stamp`, nunca no código, que é público). Com
  ela, o fim da folha do pedido de exames mostra a imagem do carimbo + assinatura **por cima** da linha de
  assinatura (que continua com nome, profissão · CRN e contato).
- **Pedido de exames para fazer depois** (07/12/2026): no bloco do painel, **"📌 Pedir exames depois"** (com lembrete
  opcional, ex.: "incluir B9 e zinco") só marca a pendência (`pedido_exames = { pending: true, markedAt, note }`) e a
  anamnese segue; "🧪 Fazer agora" continua. A pendência aparece no **topo da ficha** ("Pedido de exames pendente") e na
  **coluna da esquerda da tela inicial** ("🧪 Pedidos de exames pendentes", com paciente, data da consulta e lembrete).
  "Fazer pedido" (de qualquer um desses lugares) abre a janela das caixinhas com o lembrete à vista; ao gerar o PDF a
  pendência vira "✓ Pedido feito". "Desfazer" tira a pendência.
- **Estatística dos lembretes de consulta** (07/12/2026): saiu a aba "Estatísticas"; o quadro **📊 Confirmação e
  comparecimento** fica no topo de "Enviar lembretes" (como nos questionários). É **do mês** (zera na virada; ‹ › e
  campo de mês para os anteriores, desde o primeiro lembrete; usa os dados já guardados). **Pizza em dois anéis**: dentro,
  Confirmaram × Não confirmaram; fora, em cada grupo, quem veio e quem não veio (verde = confirmaram, âmbar = não
  confirmaram; escuro = veio, claro = não veio; cores validadas). Ao lado, a legenda com números e % do grupo; só contam
  consultas com lembrete e "Veio/Faltou" (não veio inclui quem desmarcou depois de confirmar). "Ver detalhes do mês":
  desmarcou em cima da hora e falta sem aviso, com a base escrita embaixo ("% sobre os N lembretes enviados para
  consultas do mês que já aconteceram"); a lista "quem mais falta" saiu, a pedido.
- **Estética da marca no site** (07/12/2026): o site segue o visual do relatório em PDF — fundo creme (#f7f3ea),
  cartões quase brancos com borda bege, verde-oliva (#55654f) nos botões, abas e links, terracota nos avisos, lavanda da
  logo nos destaques azuis, títulos em fonte com serifa (Georgia) e os pontinhos coloridos da logo ao lado do nome no
  topo. Vale também para o questionário e a confirmação que o paciente abre. Gráficos da ficha em verde-oliva validado
  (#5e7f2f). As cores de situação do calendário (confirmou, sem resposta, quer remarcar, cancelou) não mudaram.
  Implementado como um bloco de tema no fim de `css/style.css` (fácil de ajustar ou desfazer).
- **Ícone da aba do navegador** (07/12/2026): depois do login, o site lê a logo de Configurações (`report_logo`) e usa
  uma miniatura (64 px) como ícone da aba; a miniatura fica guardada no navegador (localStorage, só conveniência) para
  já aparecer na próxima abertura, inclusive na tela de login. Sem logo, fica o ícone padrão. Nada vai para o código.
- **Questionários só contam consulta que aconteceu** (08/12/2026; caso real: consulta cancelada uma semana antes, que
  só estava na planilha, fez uma paciente atendida há 124 dias aparecer como "primeiro após a consulta"). A "última
  consulta" dos questionários (página e aviso da tela inicial) vem de `js/lib/attended.js`: consulta registrada no
  software; ou marcada como Veio; ou evento da agenda do Google que já passou, não cancelado e sem faltou/cancelou/
  remarcou; a planilha da Nutrium só vale para o período **antes do começo da agenda** (sem agenda: planilha menos as
  canceladas conhecidas e as marcadas como faltou/cancelou/remarcou). `nutrium_slot_off` (usado no patient_overview)
  passou a contar também "remarcou".
- **Rosca da taxa de resposta dos questionários** (08/12/2026): os quadradinhos Respondidos/Pendentes/Sem resposta
  viraram uma **rosca** (verde = respondidos, âmbar = pendentes, terracota = sem resposta; cores validadas), com a % de
  respondidos em destaque no meio e, ao lado, a legenda com número e % de cada parte, o total enviado no período e o
  "Tempo para preencher". Mesmo seletor de período de antes.
- **"Por mês" com um campo só** (08/12/2026): no seletor de período (`usePeriod`), "Por mês" mostra **uma lista** com os
  meses que têm dados (nos questionários, os meses em que houve envio), do mais recente ao mais antigo ("Dezembro de
  2026"…); escolhe-se um mês e pronto (saiu o "de … até …").

- **Prescrições** (09/12/2026): na aba **Textos prontos**, cada texto tem a chave **Ativo / Inativo** (coluna
  `recommendations.doc_active`, padrão inativo). Ativo com “exame” no título → é o texto do **pedido de exames** (se
  houver algum ativo, o pedido usa só os ativos). Os outros ativos (magnésio, melatonina, vitaminas…) aparecem no quadro
  **💊 Prescrições** da lateral da ficha, abaixo de Recomendações, com uma chave por paciente (mesma tabela
  `patient_recommendations`). **🖨️ Gerar prescrição** junta os ligados (título em negrito + texto) numa janela onde dá
  para ajustar o texto e a data só para este paciente, e imprime uma **folha separada** do relatório, com o mesmo
  cabeçalho e assinatura/carimbo do pedido de exames (`printDocument` em `examreq.js`). Não entra no PDF do relatório.
- **Ajustar textos só neste PDF** (09/12/2026): na janela do relatório, **✏️ Ajustar textos só neste PDF** abre os
  Combinados e cada recomendação ligada, já prontos, para editar à mão, e uma troca rápida **Trocar [juntas] por
  [juntos] → Trocar em todos** (palavra inteira, mantém a maiúscula do começo). Vale só para aquele PDF: os textos
  prontos e a consulta não mudam. "Desfazer os ajustes" volta ao original.
- **Confirmou por mensagem** (09/12/2026): em Lembretes de consulta (lista de envio e Consultas de hoje), lembrete
  enviado e sem resposta ganha o botão **💬 Confirmou por mensagem**: grava `response = 'confirmado'` e
  `response_via = 'mensagem'` (coluna nova em `appointment_reminders`). Conta como confirmado nas estatísticas;
  aparece "✅ Confirmou · 💬 por mensagem" com **desfazer**.
- **Filtros de período dos questionários** (10/12/2026): nas estatísticas, além de 30 dias · 90 dias · Por mês ·
  Desde o início, há **Intervalo** (de / até, por dia). Na lista **Questionários enviados**: **Hoje** (padrão) ·
  **Escolher dia** (abre em ontem) · **Mês** (lista dos meses com envios) · **Tudo**.
- **Consulta remarcada no mesmo dia** (14/12/2026): o lembrete já enviado é o mesmo (mesmo link), então ao abrir
  Lembretes de consulta, se o horário da agenda mudou, o `event_time` do lembrete é atualizado para o novo (a página
  do link mostra o horário guardado) e a resposta anterior volta para "sem resposta" (era para o horário antigo).
- **Retorno: novos campos** (14/12/2026): no painel do retorno, depois de Objetivo, **Mudanças no corpo**
  (`mudancas_corpo`: mudanças percebidas no último mês); e **dentro da caixa do pedido de exames**, embaixo dos botões, o campo
  **Observações** (desde 14/12/2026) (`exames_obs`, mesmo campo da primeira consulta: "vai mandar pelo WhatsApp", "faz semana que vem"…).
  Entram também no texto do dia, no histórico e no pedido de resumo para a IA (que leem a lista de campos).
- **Faixas ideais na Composição corporal** (15/12/2026, na ficha e no PDF — no PDF, "ideal: …" com a bolinha em cada quadrinho e uma legenda pequena com as referências; `js/lib/bodyref.js`, `compositionRefs` em `body.js`): cada quadrinho mostra
  "ideal: …" com bolinha verde (dentro) ou âmbar (abaixo/acima), calculado em código pela idade e sexo do cadastro.
  IMC: OMS 18,5–24,9 (adultos) ou Lipschitz 22–27 (60 anos ou mais). Peso: a faixa de IMC × altura². Gordura (%):
  Gallagher et al. 2000 — mulheres 20–39: 21–32,9; 40–59: 23–33,9; 60+: 24–35,9 · homens 20–39: 8–19,9; 40–59:
  11–21,9; 60+: 13–24,9. Massa muscular esquelética (% do peso; em kg é dividida pelo peso do mesmo dia): Janssen et
  al. 2002 — mínimo 37% (homens) e 27,6% (mulheres), sem teto; não aparece quando o que há é massa magra. Sem data de
  nascimento: aviso para cadastrar; menor de 18: aviso para usar as curvas de IMC por idade; sem sexo: só peso e IMC.
- **Busca por nome nos questionários enviados e envio mais seguro** (16/12/2026): a lista **Questionários enviados**
  tem uma busca por nome que procura em todos os envios (ignora o período). E o envio agora **grava primeiro e só depois
  copia** a mensagem (questionários e lembretes de consulta): antes, se a gravação falhasse (internet ou login caído),
  a mensagem já tinha sido copiada com um link que não existia no banco ("link inválido") e o envio não aparecia na lista.
- **Detalhe do erro nos links do paciente** (16/12/2026): a tela "Não foi possível abrir" (questionário e confirmação
  de consulta) mostra embaixo, pequeno, "Detalhe para a nutricionista: …" — "sem conexão com o servidor (…)" quando o
  celular não alcança o Supabase (internet, bloqueador, VPN, rede da empresa) ou "servidor CÓDIGO: mensagem" quando o
  banco recusou. Pelo print dá para saber a causa.
- **Evolução semanal dos questionários também na ficha** (16/12/2026): o quadro das perguntas de múltipla escolha que
  ia só para o PDF (✓ verde = dentro do esperado; em cores, o que pede atenção; "x de y" no fim) aparece também na
  seção 📝 Questionários da ficha, a partir de 2 respostas, com as 12 semanas mais recentes (no PDF, 8). Mesmo
  componente nos dois lugares (`js/views/qgrid.js`).
- **Seção Questionários da ficha reorganizada** (16/12/2026): saiu o quadro "Última resposta". Ordem: taxa de resposta
  → **Evolução semanal** (desde a 1ª resposta) → **Respostas escritas** (perguntas abertas: cada pergunta com as
  respostas da mais recente para a mais antiga, com a data) → gráficos das notas, se houver → Histórico de respostas
  (fechado, abre data por data, como antes).
- **Período das estatísticas dos questionários** (16/12/2026): só **Por mês** (padrão, abre no mês mais recente com
  envios) · **Intervalo** · **Desde o início**. Saíram "30 dias" e "90 dias".
- **Setinhas nos períodos dos questionários** (16/12/2026): nas estatísticas, "Por mês" tem ‹ › ao lado da lista de
  meses. Em **Questionários enviados**, o dia virou um controle separado com ‹ › (abre em **Hoje**; mostra Ontem /
  Amanhã / dia da semana; botão "Hoje" para voltar), e ao lado ficam **Mês** (com ‹ ›) e **Tudo**. Dias à frente (até
  14) mostram a **previsão** de quem vai receber naquele dia, pelas mesmas regras da lista "a enviar" (`sendPlan` com
  a data), marcando "2ª tentativa" e quem "já está na lista de hoje".
- **Confirmou sem lembrete** (16/12/2026): em Lembretes de consulta, quem ainda não recebeu lembrete tem
  "💬 já confirmou (sem lembrete)" (lista de envio e Consultas de hoje) — para quem remarcou/confirmou conversando com
  ela. Grava um registro em `appointment_reminders` **sem link** (`token` vazio), já `response = 'confirmado'`,
  `response_via = 'mensagem'`; aparece com a etiqueta "sem lembrete" (sem os botões de reenviar) e "desfazer" apaga o
  registro. **Estatísticas:** conta como consulta com lembrete confirmada. Se o horário mudar depois, o registro só
  acompanha o horário novo e continua confirmado.
- **Controle de período mais limpo** (16/12/2026): um só padrão (`Stepper` e `TextTabs` em `common.js`) — abas só de
  texto (sem caixa) e, ao lado, **‹ rótulo ›**: as setinhas andam um dia/mês e clicar no rótulo abre o calendário do
  aparelho (sem campo de data à mostra). Estatísticas dos questionários: Mês · Intervalo · Desde o início. Questionários
  enviados: Dia ("Hoje · qua 16/12", "voltar para hoje") · Mês · Tudo. **Enviar lembretes**: só ‹ Amanhã · qui 17/12 ›
  (saiu o botão "Amanhã" e o campo de data; "voltar para amanhã" quando estiver em outro dia). As estatísticas dos
  lembretes continuam como estavam.
- Seletor de dia (questionários enviados e enviar lembretes): o atalho "voltar para hoje" / "voltar para amanhã" aparece logo embaixo do dia escolhido, só quando outro dia está selecionado.
- Estatística dos lembretes de consulta: ao lado de "‹ mês ›" fica só o ícone 📅 (abre o calendário para escolher um mês mais distante), sem a caixa repetindo o mês.
- Taxa de resposta dos questionários: só por mês ("‹ mês › 📅", igual aos lembretes de consulta). As opções "Intervalo" e "Desde o início" foram retiradas a pedido dela.
- Gráficos de "Confirmação e comparecimento" e "Taxa de resposta": ao trocar de mês, as fatias deslizam até os valores novos e os números contam até o valor (sem a tela sumir). Visual com pontas arredondadas e o total no meio. Quem pede "menos movimento" no aparelho vê os valores direto.
- Evolução de fotos (dentro de Composição corporal): fotos por data e posição (frente, lado, costas, outra), coladas com Ctrl+V, escolhidas ou arrastadas; reduzidas no navegador (lado maior 1400 px) e guardadas na tabela body_photos (só a nutricionista logada vê). Vistas "Antes × depois" (escolhe as duas datas; abre na primeira e na última) e "Linha do tempo". Clicar amplia, troca a posição ou apaga. Não entram no PDF por enquanto.
- Fotos: cada foto tem "✏️ Corrigir" (data e posição) e "🗑️ Apagar" embaixo; na janela de adicionar, as fotos recém-coladas têm a posição para trocar e o botão de tirar.
- PDF: opção "Evolução em fotos (antes × depois)" na janela do relatório, ligada quando o paciente tem fotos; escolhe as duas datas (abre na primeira e na última). Entra logo depois da composição corporal, uma linha por posição (frente, lado, costas, outra), com "sem foto" quando faltar.
- PDF, evolução em fotos: dois comparativos para marcar, cada um com as duas datas ajustáveis, nesta ordem (pedido dela): "De agora" (penúltima × última) primeiro e "Desde o início" (primeira × última) embaixo. "De agora" vem desmarcado quando só há fotos de 2 datas (seria igual ao outro).
- Questionários por paciente: "X de Y respondidos" desde a última consulta (envios a partir do dia da consulta), na coluna "Desde a consulta" da lista "Questionários enviados" (a lista "Envios de hoje" não mostra, a pedido dela) e na ficha (📝 Questionários). Verde = respondeu todos, terracota = nenhum. O total geral nas estatísticas foi retirado a pedido dela.
- PDF: os ajustes de texto ("Ajustar textos do PDF") e a mensagem ficam guardados por paciente (coluna patients.report_edits, com reserva no aparelho) ao gerar o PDF, e voltam na próxima vez. Cada ajuste guarda o texto original; se ele mudou (ex.: combinados de uma consulta nova), aquele ajuste não volta e aparece um aviso.
- Consulta cancelada e remarcada para o mesmo dia (evento novo na agenda): a cancelada não aparece mais (nem nos lembretes do dia, nem na lista de comparecimento/estatísticas, nem no calendário), para o paciente não aparecer duas vezes. Vale pelo paciente (ou pelo nome) e pela data.
- Prescrição (PDF): cada texto entra com título de destaque ("## Título" no texto), com bolinha colorida e uma linha fina separando do item anterior.
- PDF do relatório, Recomendações: cada título com bolinha colorida, em negrito, e uma linha fina separando do item anterior (como na prescrição); o primeiro de cada categoria fica sem a linha.
- PDF: título que é uma frase inteira (termina em ponto ou passa de 80 letras) conta como texto: não é mais arrastado para a folha seguinte junto com uma imagem que não coube (deixava um buraco em branco). Títulos curtos continuam presos ao que vem depois.
- Etiquetas dos pacientes (tabelas tags e patient_tags): nome + cor escolhida (10 cores). Na ficha, embaixo do nome: as etiquetas e o botão "🏷️ Etiquetas" (marcar/desmarcar, criar, editar nome e cor, apagar). Aparecem também na lista "Todos os pacientes" (com filtro por etiqueta, que inclui quem já saiu da lista) e no resumo da consulta ao clicar no calendário ("lembre de perguntar").
- Encaminhamento médico: na janela do pedido de exames, um botão alterna "🧪 Pedido de exames" / "🩺 Encaminhamento médico"; também há o botão "🩺 Encaminhamento médico" no quadro do pedido de exames do painel da consulta. Só um campo, a pedido dela: "Motivo do encaminhamento" (a folha tem o texto fixo "Encaminho … para avaliação médica", o motivo e o agradecimento; data de hoje). Sai na mesma folha do pedido (cabeçalho, assinatura e carimbo) com o título "Encaminhamento"; "o/a paciente" segue o sexo cadastrado. Não marca o pedido de exames como feito e não fica guardado (o PDF é o registro).
