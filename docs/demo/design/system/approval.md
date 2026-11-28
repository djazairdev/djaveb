# M04 visual direction approval

- **Decision date:** 2026-11-28.
- **Owner selection:** The user selected visual direction 3 (the partial setup-sheet concept) and requested purple instead of green.
- **Approved target:** [selected-visual-target.png](selected-visual-target.png), revised after selection to use violet accents.
- **Approved shared direction:** adaptive dark/light theme; dark base `#0B0D10`; purple/violet brand accent; restrained translucent glass and white/10 hairlines; bento only for dense readiness/usage metrics; bottom-zone floating glass dock; partial bottom sheets instead of full-screen modals; inline contextual AI guidance without chat bubbles; purposeful 200–300ms spring micro-interactions.
- **Scope:** This approves the shared visual system direction and S05-anchored concept target for M04. It does not approve the generated logo as a final brand asset, the preview copy as final localization, unsupported marketing claims, or the final layout/states of every screen.
- **Implementation token note:** The preview CTA contains slight illustrative tonal shading. The approved primary-action token is a solid purple fill; do not copy the preview shading as a production gradient.
- **Locale interpretation:** A saved in-app language choice takes precedence. On first install, a supported Android system locale is treated as the user's initial language preference, followed by market default and Arabic fallback. Browser `Accept-Language` is not used.
- **Screen gates:** S01–S13 and L01–L06 still require their screen-specific target, state review, and approval in the owning design/implementation ticket before UI code. M05 must ground S01 in this shared system before implementation.
