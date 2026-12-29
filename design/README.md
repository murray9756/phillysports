# PhillySports.com design reference

Mockups from December 2026. Use them as the target for layout, color and feel.

**Look at these first:** `bar-scene.jpg` (the bar picture, no labels) and `screenshots/homepage-desktop.png` (the same picture as the homepage).

| Page | Screenshot | Working page |
| --- | --- | --- |
| Homepage, desktop | screenshots/homepage-desktop.png | homepage-desktop.html |
| Homepage, phone | screenshots/homepage-phone.png | homepage-phone.html |
| Inside the bar | screenshots/room-bar.png | room-bar.html |
| Call Booth | screenshots/room-call-booth.png | room-call-booth.html |
| How the rooms connect | screenshots/navigation-flow.png | navigation-flow.html |
| Coming-soon page | screenshots/coming-soon.png | coming-soon.html |

## How to use them

- The homepage is one picture with clickable areas on top. Labels and live counts are real HTML, never baked into the picture.
- The mockups have fixed sizes (1440px desktop, 390px phone). Build the real pages to fit any screen, and position labels by percentage so they stay on their rooms.
- Colors: background #140F0C, cream #F4E9D8, orange #FF8A3D (PhillySports), blue #5EC8F2 (PhillEsports). Fonts: Bebas Neue for headings, Inter for text.
- All names, scores, counts and countdown numbers are made-up samples. Never ship them as real data.

## Not final

- The bar picture is an AI-generated draft. Final art is due February 12, 2027. Before launch, confirm commercial-use rights and check up close for logos and warped faces. Keep it easy to swap.
- The chat in room-bar.html is our own, not Discord. See "The chat" in CLAUDE.md. The mockup shows several rooms, but v1 starts with one.
- CLAUDE.md wins if it conflicts with a mockup. For example, the Card Shop appears here but is not in v1.
