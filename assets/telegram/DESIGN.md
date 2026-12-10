# Aureon website reference for Telegram artwork

Source: https://aureonenterprise-global.com/ — inspected 10 December 2026.
Scope: the homepage hero and partnership orbital graphic, plus their source images.
Live branding, page text and image URLs were retrieved with Firecrawl (HTTP 200).
The hero and partnership viewport screenshots were visually inspected in the browser.
The browser used the light theme; Firecrawl extracted the dark theme. The wallpaper
uses the site's established dark palette. No Telegram theme settings were changed.

## Design tokens

| Role | Value | Evidence |
| --- | --- | --- |
| Dark background | `#050505` | Live branding extraction |
| Primary/accent | `#c7ff00` | Live branding extraction and inspected logo |
| Secondary green-black | `#142003` | Live branding extraction |
| Primary light text | `#f3f3ef` | Live branding extraction |
| Orbital blue | `#154cff` | Source styling; visually present in hero poster |
| Body family | Inter | Live branding extraction |
| Heading family | Barlow Condensed | Live branding extraction |

Headings are condensed and uppercase. Primary buttons are lime with dark text,
straight edges and thin borders. Secondary buttons are outlined and transparent.
Partnership cards have softer corners and muted surfaces around an orbital core.
The page uses spacious sections and fine dividers. Spacing and card radii here are
visual descriptions, not a measured implementation specification.

## Inspected imagery and layout

The hero places large text to the left of an angled optical-glass phone and raised
silver Android emblem. Its polished rails, fine elliptical tracks and sparse blue
and lime orbital nodes establish the material language. The partnership section
uses the lime Aureon mark inside a circular black core with surrounding orbit lines.
Four information cards surround that core on the website.

Reference assets:

- [Hero poster](https://aureonenterprise-global.com/hero-android-motion-poster.jpg):
  local `../../hero-android-motion-poster.jpg`; inspected pixels.
- Original Aureon emblem: local `../../favicon-512x512.png`; inspected pixels.
- [Brand-film poster](https://aureonenterprise-global.com/aureon-brand-film-poster.jpg):
  local `../../aureon-brand-film-poster.jpg`; inspected pixels.

## Wallpaper adaptation

V3 reinterprets those existing materials as a portrait orbital core, with the Aureon
mark on a smoked-glass medallion and a smaller silver Android tile. Principal forms
sit toward the right, where they can remain visible beside left-aligned chat posts.
Broad, subdued orbital paths extend through the rest of the frame. This placement
is a proposed adaptation for a chat, not a layout copied from the homepage.

Use `aureon-chat-wallpaper-orbital-core-v3.png`. The exact built-in image generation
prompt and input roles are in `aureon-chat-wallpaper-orbital-core-v3.prompt.txt`.
No headlines, website controls or message bubbles are baked into the artwork.
The original references and earlier wallpaper versions remain intact.

## Verification and limits

The generated artwork was visually inspected for the brand mark, Android motif,
palette, material treatment and absence of accidental text. It is a generated
composition, not an exact reproduction of the website. Chat cropping and bubble
colors depend on the Telegram client and personal theme. V3 has not been installed
or verified inside Telegram; V1 is the last confirmed applied channel wallpaper.

## V4 revision after owner feedback

The owner rejected V3's promotional 3D composition as insufficiently professional.
V4 uses the brand's angular vocabulary as an all-over shallow engraving instead of
a focal emblem, Android badge or orbital objects. It has graphite and mineral-ivory
versions, each with only a few small lime enamel inlays. The light version is the
suggested pairing for the white message bubbles in the supplied Telegram screenshot.
Both V4 images were visually inspected as generated assets; neither was installed
or rendered in Telegram. Exact prompts are in
`aureon-chat-wallpaper-engraved-v4.prompts.txt`.
