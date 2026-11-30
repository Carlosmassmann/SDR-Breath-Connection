# SDR WhatsApp da Breath Connection

Next.js + Supabase + Z-API + Claude. A conversa acontece toda no WhatsApp.

## Como funciona
1. Lead manda mensagem no número da Breath Connection → Z-API chama `POST /api/webhook/zapi?secret=...`
2. O webhook salva a mensagem, espera `DEBOUNCE_MS` (junta mensagens seguidas) e chama o Claude com o histórico + base de conhecimento (`lib/knowledge.ts`).
3. Claude responde em até 3 mensagens curtas (com "digitando..." da Z-API) e registra nome/interesse/estágio (`save_lead_info`).
4. **Passagem para humano:** quando Claude chama `transfer_to_human` (saúde, retiro quente, acesso/cobrança, pedido de humano, info faltando), a IA pausa naquela conversa e o `HANDOFF_PHONE` recebe um resumo no WhatsApp.
5. **Controle pelo WhatsApp:** se alguém da equipe responder pelo celular do número, a IA pausa sozinha naquele chat. Enviar `/ia` nesse chat devolve para a IA; `/humano` pausa manualmente.
6. Lead que escreve "parar" sai da lista e não recebe mais respostas.

## Subir
1. **Supabase:** rode `supabase/schema.sql` no SQL Editor.
2. **Z-API:** crie a instância, escaneie o QR code com o número da Breath Connection. Em *Webhooks*, coloque a mesma URL em "Ao receber" e "Ao enviar" (o "Ao enviar" é o que detecta o humano respondendo pelo celular):
   `https://SEU-DOMINIO/api/webhook/zapi?secret=SEU_WEBHOOK_SECRET`
   Ative também "Notificar as enviadas por mim".
3. **Env:** copie `.env.example` para `.env.local` (local) ou cadastre as variáveis na Vercel. Chaves só no `.env`, nunca no chat.
4. **Deploy:** `vercel` (ou GitHub → Vercel). Para testar local, exponha com `ngrok http 3000`.
5. **Preencha `lib/knowledge.ts`:** tudo que está `[PREENCHER]`/`[CONFIRMAR]` (preço e inclusos do retiro, link de compra, reembolso, link da área de membros, status da Black Friday). Enquanto estiver assim, o SDR transfere para humano em vez de inventar.

## Modo teste (trava de segurança)
Com `SDR_MODE=test` (padrão) o bot ignora todo mundo, sem responder nem gravar, exceto: números em `TEST_PHONES`, quem enviar o `ACTIVATION_CODE` exato, ou chats em que a equipe enviar `/ia` pelo celular. Ao aprovar tudo, mude para `SDR_MODE=live` e faça redeploy. Se a tabela `conversations` já existir, rode o `alter table` comentado no fim do `schema.sql`.

## Cuidados
- Z-API usa WhatsApp não oficial: use um número dedicado, não dispare em massa e evite mandar mensagem a quem não escreveu primeiro (risco de banimento).
- O SDR só responde quem escreve para o número (inbound). Recuperação de carrinho/Pix é outra automação.
- Áudios: hoje ele pede o texto. Dá para adicionar transcrição depois.
- `DEBOUNCE_MS` usa a função serverless dormindo; na Vercel Hobby o limite é menor que 60s, mantenha 8000.
