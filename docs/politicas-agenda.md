# Políticas operacionais da agenda CEDIPI

A Lara interpreta o pedido do WhatsApp; o serviço nativo autoriza a operação.
A IA não pode alterar a configuração de regras nem contornar as validações
transacionais de disponibilidade, identificação, revisão, pagamento e aprovação médica.

## Configuração inicial (backend)

A migration 012 cria o armazenamento compartilhado em PostgreSQL para rascunho, versão aprovada e histórico de alterações. A tela Regras de Agendamento e a API /api/agenda/policies são exclusivas de administradores. A API e o worker consultam a versão vigente no mesmo banco. CEDIPI_AGENDA_POLICY_JSON fica apenas como configuração de testes sem versão aprovada; em produção a aprovação precisa existir no banco. Nenhum prazo ou multa novo foi aprovado
pela clínica nesta entrega. Em produção, configuração ausente, não aprovada,
inválida ou regra ausente encaminha para revisão; fora de produção, ausência
de configuração mantém as restrições técnicas existentes para testes.

Campos: version (string), approved (boolean), actions (objeto).
Ações: availability, list, book, reschedule, cancel.
Cada ação possui mode: allow, handoff ou deny.
minOriginalNoticeHours e minTargetNoticeHours são opcionais; aplicam-se
quando a data correspondente existe. lateAction: deny ou handoff.
feeReview: true encaminha para conferência humana; não cobra ou calcula multa.
Prazos são avaliados no relógio do servidor, inclusive no instante da transação.
O limite exato é inclusivo. As restrições existentes da agenda continuam válidas.
A consulta list exige o telefone vinculado à conversa. Cancelar conserva histórico,
sem exclusão definitiva. Eventos de mutação registram a versão da política.

Exemplo SOMENTE FICTÍCIO para homologação, não utilizar como regra clínica:

```json
{"version":"exemplo-nao-aprovado","approved":false,"actions":{"availability":{"mode":"allow"},"list":{"mode":"allow"},"book":{"mode":"allow"},"reschedule":{"mode":"allow","minOriginalNoticeHours":24,"lateAction":"handoff"},"cancel":{"mode":"allow","minOriginalNoticeHours":24,"lateAction":"deny"}}}
```

## Levantamento com a clínica (pendente)

- Consultar horários: horizonte, antecedência, quais exames/médicos, bloqueios.
- Consultar agendamentos: identificação, escopo, dados que podem ser revelados.
- Agendar: antecedência, limite futuro, confirmação, pagamentos e exceções.
- Remarcar: antecedência original e novo horário, limite de alterações, condições
  de adiantamento, troca de médico e exceções.
- Cancelar: prazo, multa, devolução de adiantamento, exceções e autorização.
- Pre-reservas e confirmação médica/financeira: regras atuais do catálogo,
  validação humana e expiração, a revisar com a clínica.

## Próxima evolução

Exibir o histórico administrativo na tela e registrar auditoria das decisões negadas; parametrizar regras
por procedimento, médico, condição financeira, número de remarcações e
exceções aprovadas. As regras atuais de pré-reserva e aprovação médica
continuam em vigor e não foram substituídas. Não ativar produção antes de
aprovar políticas, validar agenda e WhatsApp e homologar o corte do n8n.
