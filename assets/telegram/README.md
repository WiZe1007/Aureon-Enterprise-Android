# Aureon Telegram visual kit

The generated backgrounds match the website's near-black graphite, smoky glass,
brushed chrome and restrained `#c7ff00` reflections. The quiet center keeps chat
messages readable. Originals are preserved without image edits.

- `aureon-chat-wallpaper-mobile-v1.png`: portrait, 941 × 1672.
- `aureon-chat-wallpaper-desktop-v1.png`: landscape, 1672 × 941.
- `WALLPAPER-PROMPTS.md`: exact final prompts, generated with the built-in image tool.
- Avatar: use the original brand asset `../../favicon-512x512.png` for the channel
  and `@AureonPlatformAlertsBot`; do not regenerate or redraw the logo.

The wallpapers are project assets, not part of the website's public build
allowlist. Keep private invite links and bot credentials out of this directory.

## Telegram appearance

Notification templates live in `crm/server/telegram-notifications.mjs`. They use a
consistent AUREON header, a single status indicator, clear spacing and an inline
platform button. Telegram controls message fonts, bubble colors and button shape;
website CSS cannot be embedded into bot messages.

Bot description and short About text were updated through BotFather. Channel
description was updated through its own settings. Uploading the avatar and profile
art requires Telegram's file picker. Chrome automation needs the ChatGPT
extension's "Allow access to file URLs" setting to upload local assets.

A custom channel wallpaper for all subscribers requires the channel's corresponding
boost level; this differs from changing a user's overall Telegram chat background.
Do not change all of the owner's chat backgrounds as a substitute. Check the channel's
Appearance screen before applying, and do not purchase boosts or subscriptions
without the owner's authorization.

Official documentation: https://core.telegram.org/api/wallpapers and
https://telegram.org/blog/posts-in-stories-and-more.
