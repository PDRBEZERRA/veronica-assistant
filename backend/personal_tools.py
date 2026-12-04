"""Declarações das ferramentas pessoais usadas na sessão Gemini Live."""

def tool(name, description, fields, required=()):
    return {
        "name": name, "description": description,
        "parameters": {"type": "OBJECT", "properties": fields, "required": list(required)}
    }


date = {"type": "STRING", "description": "Data local AAAA-MM-DD. Use a data atual fornecida na sessão para referências relativas."}
time = {"type": "STRING", "description": "Horário local HH:MM."}
event = {"data": date, "hora": time, "titulo": {"type": "STRING", "description": "Assunto concreto do compromisso ou lembrete."}}

vector = {"type":"ARRAY","items":{"type":"NUMBER"},"description":"Três números na ordem X, Y, Z."}
holo_part = {"type":"OBJECT","properties":{
    "forma":{"type":"STRING","enum":["esfera","caixa","cilindro","cone","anel"]},
    "posicao":vector,"tamanho":vector,"rotacao":vector
},"required":["forma","posicao","tamanho"]}

PERSONAL_TOOLS = [
    tool("criar_holograma","Crie e mostre um modelo 3D na palma pela webcam. Para cachorro, raposa ou cavalo do catálogo envie apenas o nome do animal, sem partes. Para outros pedidos componha uma figura reconhecível com 1 a 48 peças proporcionais incluindo detalhes, simetria e silhueta. Eixo Y para cima, tamanho positivo é a dimensão total em cada eixo, rotação opcional em graus. Use esta ferramenta para hologramas, inclusive ao substituir o objeto atual.",{"nome":{"type":"STRING"},"partes":{"type":"ARRAY","items":holo_part}},["nome"]),
    tool("remover_holograma","Feche o holograma da câmera quando solicitado.",{}),
    tool("ativar_modo", "Ao ouvir Verônica, modo X, ative X. Para sair use normal. Adote o estilo retornado nas próximas respostas. Informe falhas nas ações.", {"nome":{"type":"STRING"}}, ["nome"]),
    tool("agir_no_computador", "Execute uma única ação explicitamente pedida no Windows. A Veronica mostra o destino e pede autorização para cada ação. Use para aplicativos e arquivos pessoais. Aguarde o resultado. Se o usuário negar, pare. Se faltarem destinatário, conteúdo ou alvo, pergunte. Para caminhos relativos a base é a Área de Trabalho. Use Documentos/ ou Downloads/ quando solicitado.", {
        "acao": {"type": "STRING", "enum": ["abrir_app", "criar_pasta", "criar_txt", "criar_docx", "editar_txt", "apagar_arquivo", "desinstalar", "enviar_email"]},
        "alvo": {"type": "STRING", "description": "Nome do aplicativo instalado, caminho do arquivo ou pasta, ou endereço exato de e-mail informado."},
        "conteudo": {"type": "STRING", "description": "Texto a gravar ou enviar. Use string vazia para criar um documento em branco."},
        "trecho_anterior": {"type": "STRING", "description": "Ao editar apenas parte de um TXT, trecho exato a substituir. Omita apenas para trocar todo o conteúdo por pedido explícito."},
        "assunto": {"type": "STRING", "description": "Assunto do e-mail."}
    }, ["acao", "alvo"]),
    tool("tocar_musica", "Toque a música pedida no YouTube Music pelo Pear Desktop deste PC. Use para pedidos como 'toca Welcome to the Jungle do Guns N’ Roses'. Separe título e artista. Só confirme se o player confirmar a reprodução.", {
        "titulo": {"type": "STRING", "description": "Nome da faixa solicitada."},
        "artista": {"type": "STRING", "description": "Nome do artista, quando informado."}
    }, ["titulo"]),
    tool("tocar_playlist", "Reproduza uma playlist do YouTube Music no Pear Desktop. Use quando pedirem uma playlist, não uma faixa isolada. Se só disserem 'minhas playlists', pergunte qual; se houver opções ambíguas, peça para escolher. Aceite o nome, link ou ID. Só confirme após o Pear confirmar a reprodução.", {
        "playlist": {"type": "STRING", "description": "Nome, link ou ID da playlist, sem o pedido de modo aleatório."},
        "aleatorio": {"type": "BOOLEAN", "description": "Verdadeiro quando o usuário pedir para embaralhar ou tocar em ordem aleatória."}
    }, ["playlist"]),
    tool("registrar_sono", "Registre automaticamente relatos reais de sono da própria pessoa. A data identifica o dia de acordar. Envie somente os campos relatados. Correções atualizam o mesmo dia. Pergunte se a data for ambígua. Ignore planos, hipóteses e falas sobre terceiros.", {
        "data": date, "dormiu": time, "acordou": time,
        "minutos": {"type": "INTEGER", "description": "Duração do sono explicitamente informada, em minutos."},
        "cochilos": {"type": "INTEGER", "description": "Total de cochilos explicitamente relatados."},
        "descansou": {"type": "BOOLEAN", "description": "Se a pessoa relatou ter descansado ao longo do dia, mesmo sem informar a quantidade."},
        "descansos": {"type": "INTEGER", "description": "Número de pausas para descansar, mesmo sem dormir. Se disse que não descansou, use 0; pergunte quantas vezes se não souber."},
        "descansado": {"type": "BOOLEAN", "description": "Se a pessoa disse que acordou ou se sente descansada."}
    }, ["data"]),
    tool("consultar_sono", "Consulte o histórico de sono e abra o painel de monitoramento.", {}),
    tool("criar_lembrete", "Prepare o lembrete por voz, mas só salve depois que a pessoa confirmar explicitamente no painel. Resolva 'disso' pelo contexto. Se faltar assunto, data ou horário, pergunte antes. Use a mensagem do resultado e só confirme que está no Google quando google for saved.", event, event.keys()),
    tool("criar_compromisso", "Prepare o compromisso por voz, mas só salve depois que a pessoa confirmar explicitamente no painel. Se a pessoa informou a data sem horário, crie um evento de dia inteiro omitindo hora. Esclareça datas ambíguas. Use a mensagem do resultado: só confirme que está no Google quando google for saved.", event, ["data","titulo"]),
    tool("consultar_agenda", "Abra e consulte os compromissos e lembretes da agenda da Veronica no dia, semana ou mês solicitado.", {
        "periodo": {"type": "STRING", "enum": ["dia", "semana", "mes"]}, "data": date
    }, ["periodo"]),
    tool("noticias_hoje", "Busque as principais manchetes do dia, abra o radar e responda usando as fontes retornadas.", {})
]
PERSONAL_NAMES = {x["name"] for x in PERSONAL_TOOLS}
