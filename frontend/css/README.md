# Frontend stylesheet architecture

This folder contains the shared CSS layers used by the MycoToxAtlas frontend. Keep stylesheet order explicit in HTML; do not reintroduce CSS `@import` for local stylesheets.

## Stylesheet responsibilities

| File | Responsibility | Current status |
|---|---|---|
| `../styles.css` | Legacy global foundation: theme variables, reset, shared controls, application shell, tables, maps, and older page-specific rules. | Still the primary foundation for application pages. Migrate rules out incrementally, only after checking all consumers. |
| `base.css` | Public/auth shell page background and minimum-height rules. | Deliberately small; it is not the global reset or token file. |
| `layout.css` | Public shell navigation, section layout, and footer. | Shared by public information pages. |
| `components.css` | Shared public/auth components such as cards, metrics, and form presentation. | Shared component layer. |
| `pages.css` | Page-specific presentation for public information, research updates, and related pages. | Keep page-only selectors here rather than expanding the global foundation. |
| `institutional.css` | Institutional design tokens and the final visual compatibility layer for public and application pages. | Loads last where used; contains legacy overrides that should be reduced gradually. |

## Page loading patterns

### Public shell and information pages

Load in this order:

1. `styles.css`
2. `css/base.css`
3. `css/layout.css`
4. `css/components.css`
5. `css/pages.css`
6. `css/institutional.css`

This preserves the previous cascade while avoiding the indirect CSS import that used to be hidden inside `base.css`.

### Application pages

Load `styles.css` followed by `css/institutional.css`. Add page-specific stylesheets only when the page genuinely needs them. The application shell and several older page-specific rules still live in the legacy foundation; do not remove them until the affected pages have been migrated and tested.

### Special pages

- `offline.html` uses the global foundation and institutional layer, with a minimal standalone layout.
- `auth-callback.html` uses the foundation plus its small inline callback layout.
- `browse.html` and `home.html` are redirects, not independent styled pages.
- `risk_assessment_standalone.html` is a self-contained tool with its own design system. Keep it isolated unless a separate integration is explicitly planned.

## Change rules

- Keep the order above explicit in each HTML document.
- Do not add local CSS `@import` chains; use ordered `<link rel="stylesheet">` elements.
- Put reusable layout, component, and page rules in their corresponding files.
- Keep global tokens and reset rules in the foundation until a deliberate migration replaces them.
- Avoid adding new `!important` declarations to `institutional.css`; prefer correcting selector scope or source order.
- When migrating a selector out of `styles.css`, search all HTML and JavaScript consumers, test light and dark themes, and run desktop/mobile browser checks before deleting the legacy rule.
- Do not consolidate or delete files solely to reduce the number of files. Preserve a clear dependency graph and predictable cascade first.

## Known technical debt

- `styles.css` remains a large legacy foundation and contains both shared and page-specific rules.
- `institutional.css` currently uses many high-priority overrides to bridge older components to the institutional design.
- The next stylesheet refactor should extract well-bounded components from the legacy file, not split it mechanically by line count.
