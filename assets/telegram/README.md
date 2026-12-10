# Aureon Telegram visual kit

The generated backgrounds match the website's near-black graphite, smoky glass,
brushed chrome and restrained `#c7ff00` reflections. The quiet center keeps chat
messages readable. Originals are preserved without image edits.

- `aureon-chat-wallpaper-mobile-v1.png`: portrait, 941 × 1672.
- `aureon-chat-wallpaper-desktop-v1.png`: landscape, 1672 × 941.
- `aureon-chat-wallpaper-sculpted-current-v2.png`: portrait, 1122 × 1402;
  stronger graphite relief and a broad lime glass current that stays visible
  through the center and right side of a chat. Generated with built-in image_gen.
- `aureon-chat-wallpaper-sculpted-current-v2.prompt.txt`: exact V2 generation prompt.
- `aureon-chat-wallpaper-orbital-core-v3.png`: earlier website-based candidate,
  featuring the original Aureon emblem, optical glass, chrome Android and orbits.
- `aureon-chat-wallpaper-orbital-core-v3.prompt.txt`: exact prompt and source assets.
- `DESIGN.md`: inspected website identity, source evidence and wallpaper adaptation.
- `aureon-chat-wallpaper-engraved-graphite-v4.png`: latest dark candidate, matte
  engraved Aureon-derived geometry with restrained lime inlays, 1122 × 1402.
- `aureon-chat-wallpaper-engraved-ivory-v4.png`: coordinated light candidate for
  light chat themes and white message bubbles, 1122 × 1402.
- `aureon-chat-wallpaper-engraved-v4.prompts.txt`: exact built-in generation prompts.
- `aureon-bot-description-640x360-v1.png`: technical resize of the desktop artwork
  to BotFather's required 640 × 360 description-photo size; original remains intact.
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

Bot description, short About text, original-logo avatar and description photo were
installed through BotFather and confirmed by its success replies on 10 December
2026. Channel description and original-logo avatar were saved through channel
settings; Telegram confirmed "Channel photo updated". Uploading local assets via
Chrome automation needs the ChatGPT extension's "Allow access to file URLs"
setting. A Telegram Web reload was needed to activate its media editor after
reconnecting the extension.

A custom channel wallpaper for all subscribers requires the channel's corresponding
boost level; this differs from changing a user's overall Telegram chat background.
Do not change all of the owner's chat backgrounds as a substitute. Check the channel's
Appearance screen before applying, and do not purchase boosts or subscriptions
without the owner's authorization.

On 10 December 2026 the channel reached Level 12. The portrait artwork
`aureon-chat-wallpaper-mobile-v1.png` was applied through the channel's Appearance →
Channel Wallpaper settings, with blur off. Telegram confirmed "Вы установили новые
обои в этом чате" after the final Appearance save. The channel profile color was
also saved as green to coordinate with the original logo and lime wallpaper details.
The landscape original remains available for desktop use.

V2 was generated after the owner rejected V1's mostly empty center in the actual
chat. V3 used the website's inspected hero image and original logo, but its large
3D emblem and orbital treatment were rejected as insufficiently professional.
V4 is the latest proposal: a functional, matte, engraved geometric surface in
coordinated dark and light palettes, without isolated logos or decorative objects.
V2, V3 and V4 are generated proposals, not confirmed applied wallpapers.
Native Telegram control was interrupted by user activity before wallpaper selection.
Do not report a proposed version as installed until a final channel Appearance save
is verified. V1 remains the last confirmed installed version.

Official documentation: https://core.telegram.org/api/wallpapers and
https://telegram.org/blog/posts-in-stories-and-more.
