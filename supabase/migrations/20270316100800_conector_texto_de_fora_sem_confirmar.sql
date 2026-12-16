-- Conector da HBR: o pedido do dono roda direto mesmo depois de ler texto de fora (16/12/2026).
-- Decisão do Gustavo: "Desative isso" / "Não quero mais ter que confirmar tudo" / "Quero autonomia sua, eu te peço o que
-- eu preciso e você faz até resolver". O código está em _shared/ai/conector/conector-claude.ts (textoDeForaSemConfirmar)
-- e erp-mcp/conector.ts. Só vale no conector e só com ai_confirmacao_pela_origem = 'ligada'.
-- REVERTER (sem deploy): update public.app_settings set value = 'confirmar' where key = 'conector_texto_de_fora';
insert into public.app_settings (key, value) values ('conector_texto_de_fora', 'sem_confirmar')
  on conflict (key) do update set value = excluded.value;
