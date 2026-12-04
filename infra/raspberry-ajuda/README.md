# Botão de ajuda do painel Victron (Raspberry Pi)

Instalador do botão "?" que fica sobre o painel do Cerbo GX no Raspberry Pi do cliente.
O pedido de ajuda vai para a função `pedido-de-ajuda` do MarineFlow, que avisa a HBR pelo WhatsApp.

Instalação (terminal do Pi Connect), trocando `<commit>` e `<sha256>` pelos valores da versão aprovada:

```
curl -fsSLo /tmp/hbr-ajuda.sh https://raw.githubusercontent.com/gseberino/marineflow-erp/<commit>/infra/raspberry-ajuda/hbr-ajuda.sh && echo "<sha256>  /tmp/hbr-ajuda.sh" | sha256sum -c && sudo bash /tmp/hbr-ajuda.sh "Nome do cliente" https://okurngvcodmljjicopdp.supabase.co/functions/v1/pedido-de-ajuda
```

O instalador gera a chave do equipamento no próprio Pi e imprime só a impressão digital (SHA-256), que é o que se cadastra em `equipamentos_de_ajuda`.
Desfazer: `sudo bash ~/hbr/backup-original/restaurar.sh` e `sudo reboot`.

## Conexão remota com o MarineFlow (`hbr-remoto.sh`)

Agente que deixa a HBR ver o estado do Pi e mandar ações de longe, sem porta aberta no Pi (é sempre o Pi que chama; funciona no 4G).
Usa a mesma chave do botão de ajuda, então não há cadastro novo. Detalhes: `docs/conexao-remota-dos-equipamentos.md`.

```
curl -fsSLo /tmp/hbr-remoto.sh https://raw.githubusercontent.com/gseberino/marineflow-erp/<commit>/infra/raspberry-ajuda/hbr-remoto.sh && echo "<sha256>  /tmp/hbr-remoto.sh" | sha256sum -c && sudo bash /tmp/hbr-remoto.sh && sudo reboot
```

Fontes em `remoto/` (`hbr-remoto.py` e `instalador.sh`); depois de mudar qualquer um, rode `bash infra/raspberry-ajuda/remoto/montar.sh`.
Testes: `sudo python3 infra/raspberry-ajuda/remoto/teste_agente.py`. Remover: `sudo bash hbr-remoto.sh remover`.
