# คำต้องเชื่อม

Game-night word tiles. Audience: Thai-speaking friends on phones; primary job: submit the next noun before time runs out.

- Canvas `#F3F4FE`; surface `#FCFCFF`; ink `#29294B`; muted `#5A5978` (WCAG AA >= 4.5:1); primary `#6356D8`; mint `#DFF4D6`; coral `#F5B8AA`. All colors and spacing live in `:root` semantic tokens on a 4px grid.
- Display `Mitr`; body `Sarabun` loaded via `next/font/google` with Thai system fallback. No letter spacing in Thai. Minimum text size 12px; numerals use tabular figures.
- Desktop board: player list / current word and input / reset history. Mobile: compact header during play, current word, sticky thumb-zone submit dock, players, reset history.
- Setup & Lobby support random starting player (`randomStarter`) per set, with live lobby re-roll (`pickStarter`) and clear turn announcement.
- Signature: linked, slightly offset word tiles with tactile bottom-lip depth (retained in compact form on mobile). Reserve motion for tile drop-in on word change and countdown ticks; respect `prefers-reduced-motion` and pointer-aware hover states.
- Controls at least 44px high; instant keyboard focus rings; dialog focus restoration; semantic forms and live announcements. Pending checks visibly distinct.
