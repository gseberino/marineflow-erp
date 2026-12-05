# Conexão remota dos equipamentos (Raspberry Pi do cliente)

## Para que serve
Ver de longe como está o Pi de um cliente (versões, disco, memória, temperatura, painel, Cerbo, Wi-Fi, erros) e mandar ações quando algo precisa ser feito, sem ninguém da HBR no local.

## Como funciona
- O Pi roda o agente `hbr-remoto` (systemd, root). Ele chama `POST /functions/v1/equipamento-remoto` com `Authorization: Bearer <WEBHOOK_TOKEN>`, a mesma chave do botão de ajuda. O banco guarda só o SHA-256 da chave (`equipamentos_de_ajuda.token_sha256`).
- Nenhuma porta aberta no Pi. Intervalo dado pelo servidor: 60 s parado, 10 s com movimento recente, 3 s logo depois de entregar uma ação. Estado completo a cada 5 min.
- `{tipo:"contato", status?}` grava `ultimo_contato_em`/`status_remoto` e entrega até uma ação pendente (`entregar_acoes_remotas`, `FOR UPDATE SKIP LOCKED`). `{tipo:"resultado"}` grava saída, código e duração.
- Tudo fica em `acoes_remotas`: quem pediu, quando, por qual canal, o que rodou, a saída (até 200 kB, cortada no meio) e o resultado. Ação não entregue vence em 24 h; entregue sem resposta vira `sem_resposta` após o prazo + 15 min.

## Ações
| tipo | o que faz | prazo padrão / máximo |
|---|---|---|
| status | estado completo agora | 30 s / 60 s |
| erros | `journalctl -p err` das últimas N horas (1–720) | 30 / 60 |
| logs | fonte: sistema, erros, painel, envio, remoto, kiosk (10–5000 linhas) | 30 / 120 |
| recarregar_painel | fecha o navegador do kiosk; o laço reabre | 15 / 30 |
| reiniciar | manda o resultado e reinicia | 15 / 30 |
| atualizar | baixa instalador do repositório num commit fixo (`raw.githubusercontent.com/gseberino/marineflow-erp/<40 hex>/infra/raspberry-ajuda/*.sh`), confere sha256, roda, reinicia se pedido | 600 / 1800 |
| script | bash, sh ou python3, como root ou como o usuário do painel; roda uma vez, com prazo, e o arquivo é apagado | 120 / 1800 |

## Conferência e assinatura (pronto para depois)
Cada ação leva `conteudo_sha256` = sha256 de
`"hbr-acao-v1\n" + equipamento + "\n" + acao + "\n" + tipo + "\n" + json_canonico(parametros) + "\n" + prazo + "\n" + expira_em_s`
(json com chaves ordenadas, sem espaços). O Pi recalcula e recusa se não bater ou se a ação venceu.
A coluna `assinatura` e o `EXIGIR_ASSINATURA="sim"` em `/etc/hbr-remoto.conf` já existem: quando a assinatura do dono (passkey/Face ID) for feita, ela assina esse mesmo hash e o Pi passa a exigir em recarregar_painel, reiniciar, atualizar e script. Nesta versão não há assinatura e o padrão é `"nao"`.

## No assistente (conector do MarineFlow)
- `listar_equipamentos_remotos`, `consultar_estado_do_equipamento`, `resultado_da_acao_remota`: leitura (risco baixo).
- `pedir_acao_ao_equipamento`: leitura (status, erros, logs) é risco baixo; recarregar, reiniciar, atualizar e script são risco médio e pedem confirmação. Só admin.

## Regras de uso
Claude lê a qualquer hora; reiniciar, atualizar e scripts só com OK do Gustavo no chat.
