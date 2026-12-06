# Etapa 4 — operação nativa e corte controlado

A partir desta versão, sem configuração explícita, a agenda usa native e o
controle de IA usa database. O painel confirma reservas manuais em uma única
transação PostgreSQL e registra evento de auditoria. A Lara continua usando
as regras aprovadas e as verificações de identidade, disponibilidade, pagamento
e aprovação médica. Não há fallback automático para n8n ou Google no modo
nativo. Os adaptadores antigos foram preservados para rollback explícito;
não foram removidos nem desativados no servidor.

## Antes da publicação

- CI completo aprovado, inclusive teste de reserva concorrente pelo painel.
- Conferir ambiente de homologação isolado com as variáveis native/database.
- Confirmar regras oficiais da clínica e conciliar horários reais.
- Validar credenciais OpenAI e reconexão Evolution com número de teste.
- Salvar configuração do webhook legado e confirmar rota nativa autenticada.
- Confirmar que o fluxo n8n não responde antes de liberar saída nativa.
- Habilitar ingestão, validar fila, só então liberar envios e verificar respostas.
- Conservar rollback documentado. Não excluir serviço, fluxo ou dados sem autorização.

Este documento não representa um corte efetivado. A main e o ambiente de
produção permanecem fora do escopo desta alteração na branch test.
