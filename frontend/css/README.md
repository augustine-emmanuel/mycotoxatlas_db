# Frontend CSS structure

The frontend currently has two page families. Keep their entry points explicit until the legacy stylesheet can be safely decomposed.

## Internal application pages

Pages such as the dashboard, submission workflow, explore, map, studies, profile and admin load:

1. `styles.css` — existing application foundation, layout, components and page styles.
2. `css/institutional.css` — institutional light-theme presentation overrides.

Do not remove `styles.css` while these pages depend on its selectors and variables.

## Modular/public pages

Pages such as the homepage, search, research updates, about, API information, login and policy pages load:

1. `css/base.css` — compatibility entry point; imports `../styles.css` for the shared foundation.
2. `css/layout.css` — public shell and layout patterns.
3. `css/components.css` — reusable components.
4. `css/pages.css` — page-level patterns.
5. `css/institutional.css` — final institutional theme overrides.

Do not add a separate `styles.css` link to pages that already load `base.css`; that would load the foundation twice. The homepage duplicate has been removed.

## Consolidation rules

- Load `institutional.css` last so the theme remains the final presentation layer.
- Keep page scripts, IDs, form names, data attributes and API contracts unchanged during CSS-only work.
- Move rules out of `institutional.css` only after confirming that the destination stylesheet is loaded by every affected page.
- Do not delete legacy selectors based only on a search for class names; JavaScript may create elements dynamically.
- A future migration can split `styles.css` into genuine foundation, layout, component and page modules. Do that as a separate, tested change rather than combining it with visual redesign work.
