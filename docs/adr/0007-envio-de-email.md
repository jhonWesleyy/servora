# ADR 0007: Envio de e-mail pelo Core com fila no banco

## Status

Aceito.

## Contexto

Até aqui a plataforma não enviava e-mail. O convite da equipe dependia de quem convidava copiar o link, e por isso nenhuma conta criada por convite provava ser dona do endereço (paliativo da ADR 0004). Também não havia como recuperar uma senha esquecida. Os e-mails do produto saem de ações do Core (convidar, aceitar, pedir nova senha), que já é o dono das contas.

## Decisao

- **Fila no banco do Core** (`emails.OutgoingEmail`), no mesmo espírito da fila de saída do Messaging (ADR 0005): `emails.services.queue_email` grava o e-mail na transação da ação e agenda o envio para logo depois do commit (`transaction.on_commit`). Ação desfeita não manda e-mail; e-mail que falhou não se perde. O comando `manage.py send_emails --loop` refaz as tentativas com espera crescente (1 min, 5 min, 30 min, 2 h) e marca como não enviado depois disso.
- **Sem dependência nova**: o envio usa o backend de e-mail do Django. Em desenvolvimento, o backend de console (o e-mail aparece no log do `runserver`); em produção, o SMTP do provedor escolhido, configurado só por variáveis de ambiente (`EMAIL_BACKEND`, `EMAIL_HOST`...). `EMAIL_TIMEOUT` curto, porque o primeiro envio acontece dentro da requisição.
- **O corpo não fica guardado**: ele leva links com token (convite, nova senha), então é apagado assim que o e-mail sai ou desiste de sair. O admin mostra a fila sem o corpo. O registro inteiro (com o destinatário, que é dado pessoal) sai da fila 90 dias depois de enviado ou de desistir, pelo próprio `send_emails`.
- **O comando não morre sozinho**: uma rodada que falha (banco reiniciando, rede) é registrada no log e a conexão é trocada; os e-mails continuam na fila para a rodada seguinte.
- **Convite**: sai por e-mail para o endereço convidado (e no `resend`). Quem convida continua vendo o link para mandar pelo WhatsApp, mas só o link do e-mail leva `?e=`, uma assinatura (`django.core.signing`) do id do convite que quem convida nunca vê. Aceitar com essa prova confirma o e-mail da conta (`User.email_confirmed`).
- **Fim do paliativo da ADR 0004**: uma conta não confirmada só pode ser retomada (senha nova, sessões encerradas, vínculos desativados) por quem abre um convite com a prova de e-mail. Um link copiado sozinho passa a exigir a senha atual da conta, como uma conta confirmada. Quem abre o convite do e-mail e também sabe a senha atual é a dona da conta: entra normalmente, confirma o e-mail e mantém os outros acessos (a tela oferece "Usar minha senha atual").
- **Confirmação de e-mail**: quem cria a conta por um link copiado recebe um e-mail de confirmação (token assinado com o e-mail, 7 dias). O painel mostra um aviso com "Reenviar e-mail" (`POST /me/email-confirmation/`) até a confirmação (`POST /auth/email/confirm/<token>/`, POST para leitores de e-mail que abrem links sozinhos não confirmarem nada). Confirmar exige estar logado na própria conta: o link prova o endereço, a sessão prova a senha. Sem isso, quem convidou poderia criar a conta com a senha dele pelo link copiado e o dono do endereço, ao clicar, confirmaria uma conta que não controla. Sem login, a página pede para entrar e volta ao link; quem não sabe a senha usa "Esqueci minha senha", que cria uma senha só dela e encerra as sessões de quem criou a conta.
- **Nova senha**: `POST /auth/password/forgot/` responde sempre igual, exista ou não a conta, e esse e-mail sai só pelo `send_emails` (enviar na hora deixaria a resposta mais lenta só quando a conta existe). O link (token do Django dentro de um token assinado) vale 2 horas e deixa de valer quando a senha muda ou a pessoa entra. Trocar a senha encerra as outras sessões, confirma o e-mail e já entra.
- **Limites**: throttle por IP (`auth_password` 5/min, `auth_email` 20/min) e no máximo um e-mail de senha ou de confirmação por conta a cada 2 minutos. Convites: um por endereço a cada 2 minutos em cada empresa (uma trava global deixaria uma empresa bloquear e descobrir os convites de outra) (criar ou reenviar logo em seguida responde 429 e o link anterior continua valendo) e no máximo 30 por hora por pessoa (`invitations`), para que o painel de uma empresa não sirva para lotar a caixa de ninguém.
- Tudo auditado: `auth.password_reset_requested` (sem autor, porque qualquer pessoa pode pedir pelo e-mail de outra), `auth.password_reset`, `auth.email_confirmed` (com `via`).

## Consequencias

- Mais um processo para rodar em produção (`send_emails --loop`); sem ele, o primeiro envio ainda acontece, mas não há novas tentativas nem e-mails de nova senha.
- Um provedor lento atrasa a resposta de quem convida em até `EMAIL_TIMEOUT`. Se isso incomodar, o envio pode passar todo para o comando sem mudar quem chama `queue_email`.
- A escolha do provedor (Amazon SES, Resend, Postmark...) e o domínio de envio (SPF, DKIM) ficam para a publicação.
- Quem retoma uma conta não confirmada pela prova de e-mail continua começando só com a empresa do convite: as outras empresas convidam de novo.
- "Esqueci minha senha" numa conta não confirmada mantém os vínculos dela, ao contrário da retomada pelo convite. Todos os vínculos dessa conta vieram de convites para aquele endereço, então ficar com eles é o que cada empresa pediu, e quem prova o endereço é a pessoa convidada. A retomada pelo convite desativa os vínculos porque foi desenhada quando qualquer link copiado retomava a conta (ADR 0004). Se isso incomodar, as duas podem passar a manter os vínculos.

## Alternativas

- Envio direto, sem fila: mais simples, mas um e-mail que falha some.
- Mandar o envio para o worker do Messaging (arq): e-mail de conta é assunto do Core, e o Messaging teria de receber dados pessoais que não são dele.
- Biblioteca de tarefas no Core (Celery, django-tasks): uma dependência e mais um broker para algo que a fila no banco resolve.
- Mailpit no Docker para ver os e-mails em desenvolvimento: fica como opção; o log do Django basta por enquanto.
