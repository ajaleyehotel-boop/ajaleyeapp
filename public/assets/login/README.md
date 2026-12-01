# Ajaleye login page assets for Codex

## Contents
- `reference_full.png`: complete design reference.
- `left_panel_reference.png`, `login_panel_reference.png`: layout crops for visual comparison.
- `restaurant_background_reference.png`: left-hand screenshot crop; **contains text and UI**, not a clean background photograph. Replace with a licensed luxury restaurant interior photo for production.
- `brand_logo_reference_crop.png`: logo screenshot crop, including its dark background; not a transparent vector logo.
- `icons/*.svg`: editable approximate line icons.
- `gold_waves.svg`: recreated decorative line motif.
- `design_tokens.json`: estimated colours and typography.

## Codex implementation prompt
Build a responsive React login page closely matching `reference_full.png`. Desktop has a photographic left panel occupying ~57.4% width and a dark translucent rounded login panel occupying ~42.6%. On the left: top gold AJaleye wordmark area, a bold two-line heading, short description, five hospitality feature icons and a bottom quotation card. On the right: Welcome Back heading, username/email and password inputs with icons, show-password toggle, keep-signed-in checkbox, forgot-password link, wide gold-gradient Sign In button, separator, QR sign-in option, security caption and gold wave decoration. Use CSS gradients, soft borders and subtle glass effects. Match spacing and text carefully. On narrow screens, stack or simplify the left panel and keep the login fully usable. Implement real form validation and accessible labels. Do not claim QR authentication works without a backend. Use the supplied SVGs and design tokens. The screenshot is the source of truth for layout; avoid displaying the left crop directly as a background because it already includes UI text.

## Limitation
The original photograph, transparent wordmark and separate design layers cannot be perfectly recovered from a flattened screenshot.
