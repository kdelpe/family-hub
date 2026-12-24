# Port-Margot artwork

The four WebP files beside this note are visual references only. All portraits and family data are fictional. The church views are AI reconstructions based on the supplied Port-Margot photos. Use them as decorative art, never as historical records.

## Integration brief for local Codex

Read the current repo instructions, architecture and designs first. Check git status and keep existing work intact. The art lives under web/src/assets/port-margot. Import art.css once in the relevant frontend entry or adapt its scoped classes to the existing design system. No new dependencies are required.

- Welcome. Use welcome.webp as a layout reference. Apply pm-welcome to the hero. Keep the text “Byenveni lakay nou.” on the left over the canopy, or above the church on phones. Use real HTML for copy and controls. Preserve the existing login, invite and access request flows. Keep private family data behind sign-in.
- Tree. Keep the existing focus view, household grouping, tap to center, View profile and Back to me. Use tree.webp in this docs folder as visual inspiration only. Place an empty aria-hidden pm-landscape element at the bottom behind the graph, outside its zoom transform. Use solid, readable cards above it.
- Brand. Use an empty aria-hidden pm-mark span next to the existing site name. It takes the current text color. Try forest green #17472f on ivory #fff9eb or ivory over the dark photo.
- Theme. The sample CSS follows device preferences. Adapt it to the app's theme selector if one exists. Check landscape tablets and short phones for cropping and overlap. Keep keyboard navigation and visible focus.
- Run make web-check and review desktop and mobile layouts in both themes. Report the diff and any failures. Do not push or deploy.
