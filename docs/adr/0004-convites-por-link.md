# ADR 0004: Convites da equipe por link de uso unico

## Status

Aceito. O envio por e-mail e o fim do paliativo de contas não confirmadas estão na [ADR 0007](0007-envio-de-email.md): o convite agora também sai por e-mail, e só o link do e-mail retoma uma conta não confirmada.

## Contexto

O dono de uma empresa precisa dar acesso a equipe (recepcao, profissionais, administradores) sem depender do time interno do SaaS. A plataforma ainda nao envia e-mail (nao ha provedor configurado nem fila; a fase 2 traz Redis e tarefas), e o canal mais usado pelos clientes iniciais e o WhatsApp.

## Decisao

- Quem tem `members.manage` cria um convite (`POST /api/v1/invitations/`) com e-mail e papel. A resposta traz um `token` aleatorio (`secrets.token_urlsafe(32)`) uma unica vez; o banco guarda so o SHA-256 dele (`Invitation.token_hash`). O SPA monta o link `/convite/<token>` para copiar ou enviar pelo WhatsApp.
- O link vale 7 dias e funciona uma vez. Um novo convite para o mesmo e-mail (ou `resend`) invalida o anterior; cancelar e um soft delete (`revoked_at`). Convites expirados continuam listados para gerar novo link.
- Aceite publico e com throttle (`auth_invitation`): `GET /api/v1/auth/invitations/<token>/` mostra empresa, papel e se o e-mail ja tem conta; `POST .../accept/` cria a conta (nome + senha validada pelos validadores do Django) ou, se o e-mail ja tem conta, exige a senha atual dela. Em seguida cria ou reativa a `Membership` e inicia a sessao como o `login/` (access no corpo, refresh no cookie httpOnly).
- Regras de acesso (`identity/invitations.py`): ninguem altera o proprio acesso; so proprietario convida, promove ou altera outro proprietario. Assim sempre resta ao menos um proprietario ativo. Desativar um membro corta o acesso na hora, porque toda requisicao confere a `Membership` ativa.
- Tudo e auditado: `identity.invitation_created`, `identity.invitation_revoked`, `identity.invitation_accepted`, `auth.invitation_failed`, `identity.member_updated`.
- O vinculo login-profissional continua em `Professional.membership`, editado na tela do profissional.

## Consequencias

- Quem tiver o link pode criar a conta com aquele e-mail sem provar que o controla (inclusive quem convidou). Como a conta e global, isso bloquearia o dono real do e-mail em convites de outras empresas. Paliativo ate existir envio de e-mail: contas criadas por convite ficam com `User.email_confirmed = False`; para elas, qualquer convite valido trata o aceite como conta nova, troca a senha, encerra as sessoes anteriores (refresh tokens na blacklist), desativa todos os vinculos que a conta tinha (cada empresa afetada recebe `auth.unconfirmed_account_reclaimed` na sua auditoria) e a conta recomeca so com a empresa do convite. Quem recupera a conta nunca herda acesso a dados de outras empresas. Custo aceito: quem tiver um link valido para esse e-mail (inclusive o dono de uma empresa mal-intencionada) pode tirar uma conta nao confirmada das empresas em que ela estava; essas empresas precisam convidar a pessoa de novo.
- Os convites sao revalidados no aceite: quem convidou precisa continuar ativo e com autoridade para aquele papel e para o vinculo existente. Mudar papel ou acesso de um membro cancela os links pendentes para o e-mail dele. Contas confirmadas (criadas pelo time interno ou pelo seed) sempre exigem a senha atual.
- Quando houver envio de e-mail, o link vai direto para o endereco convidado, a confirmacao marca `email_confirmed` e o paliativo sai.
- O link nao pode ser recuperado depois: perdeu, gera outro.

## Alternativas

- Criar a conta com senha provisoria definida pelo dono: rejeitado, o dono conheceria a senha da equipe.
- Esperar o envio de e-mail da fase 2: atrasaria o uso real do produto por equipes.
