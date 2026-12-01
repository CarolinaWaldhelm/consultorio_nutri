# Extensão "Consultório Nutri → Nutrium"

Quando você copia uma mensagem para a Nutrium no Consultório Nutri (questionário, lembrete de consulta, retorno,
quem cancelou ou faltou, recomendações), esta extensão abre a Nutrium, clica em **Enviar mensagem**, escolhe o
paciente em **Enviar para** e preenche o **Assunto** e a **Mensagem**. **Quem clica em enviar é sempre você.**

Ela não guarda senha: você faz o login na Nutrium normalmente. Os assuntos de cada tipo de mensagem ficam em
Consultório Nutri → Configurações → "Envio pela Nutrium".

## Como instalar (uma vez só, no Google Chrome)

1. Baixe o projeto: https://github.com/CarolinaWaldhelm/consultorio_nutri/archive/refs/heads/main.zip
2. Abra o arquivo baixado e **extraia** (botão direito → "Extrair tudo…"). Vai aparecer uma pasta
   `consultorio_nutri-main`, e dentro dela a pasta **`extensao-nutrium`**.
3. No Chrome, digite na barra de endereço: `chrome://extensions` e aperte Enter.
4. Ligue o **"Modo do desenvolvedor"** / **"Modo de programador"** (chave no canto superior direito).
5. Clique em **"Carregar sem compactação"** / **"Carregar expandida"** e escolha a pasta **`extensao-nutrium`**.
6. Volte ao Consultório Nutri e aperte **Ctrl + Shift + R**. Em Configurações deve aparecer "✓ Extensão instalada".

Não apague a pasta depois: o Chrome usa a extensão a partir dela.

## Quando houver atualização

Baixe o projeto de novo, substitua a pasta `extensao-nutrium` pela nova e, em `chrome://extensions`, clique no
botão de **recarregar** (↻) da extensão.

## Perfil do paciente na Nutrium (versão 1.6)

Sempre que você abre o perfil de um paciente na Nutrium, a extensão anota o número dele (fica só neste computador).
Na ficha do Consultório, o botão 👤 passa a abrir direto o perfil, na aba Informações. Se a extensão ainda não
conhece o paciente, o 👤 abre a Nutrium: entre no perfil da pessoa uma vez e pronto.
