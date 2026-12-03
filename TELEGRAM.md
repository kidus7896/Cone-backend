# Sign-in codes through Telegram

Instead of SMS, Cone can send the 6-digit sign-in code through a Telegram bot. It is free and works
for testing live. People link their phone number once: they open the bot, tap Start, then tap
"Share my phone number". Telegram itself confirms the number belongs to that account.

## Set up
1. In Telegram, open **@BotFather**, send `/newbot`, pick a name (Cone) and a username that ends in
   `bot` (for example `ConeEthiopiaBot`). BotFather replies with a **token**. Keep it secret.
2. In `.env` set:
   ```
   SMS_PROVIDER=telegram
   TELEGRAM_BOT_TOKEN=<the token>
   TELEGRAM_BOT_USERNAME=<the bot username, without @>
   ```
3. Add the new table: `npx prisma migrate dev --name telegram_link`
4. Restart the server (`npm run dev`). You should see `Telegram bot started`.
5. In Telegram open your bot, tap **Start**, then **Share my phone number**.
6. In the app or website, request a code. It arrives in the bot chat.

## Notes
- Run only one copy of the server per bot token (two copies fight over the bot's messages).
- A number that has not linked Telegram gets a message telling them how to link it.
- In development the code is also printed in the server log, so staff numbers without Telegram can still sign in.
- If the token ever leaks, send `/revoke` to BotFather and put the new token in `.env`.
- Telegram can stay as a sign-in option after launch, next to SMS.
