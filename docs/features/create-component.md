# Create component

The wizard at `/components/new` (scratch) and `/components/new?from={id}` (clone). Spec:
[`openspec/specs/create-component-wizard`](../../openspec/specs/) once archived; the key's character
rule is [`component-key-format`](../../openspec/specs/component-key-format/spec.md).

- **New Component** (component list, command palette) shows for `CREATE_COMPONENTS` or
  `CREATE_FROM_TEMPLATE`. A `CREATE_FROM_TEMPLATE`-only user finds the regular profiles disabled
  with the registry's reason and creates from templates.
- **Copy** (list row) and **Clone** (component page) need `CREATE_COMPONENTS`: they open the
  regular wizard.
- `/components/new` has no route guard; the registry refuses a create the user may not make.

## Profile step

- Tiles are the registry's `regular` profiles and, for a new component, its templates
  (`GET /rest/api/4/component-profiles`), in its order, with its titles and descriptions. A template
  tile is marked "Template" and shows its version. Administrators change them in service-config and
  reload the registry; the Portal has no profile list of its own. A clone is offered no templates.
- A profile the registry marks unusable is disabled with the registry's reason.
- While the profiles load the page shows a skeleton; when they cannot be loaded it shows an error
  with Retry instead of the wizard. The wizard opens on a freshly fetched list and keeps it while
  open, so a later failed refetch does not close it.
- When the registry has no `regular` profile (none configured in service-config), the step says so
  and offers the template tiles, if any, beside External / Internal, "Has explicit distribution?"
  and Solution (explicit external only). The create then names no profile and no field rules apply
  — unless a profile has the chosen classification: its tile is then shown and selected, and the
  create uses it.
- Picking a template replaces the steps with Parameters and Review & create, staying on Profile
  until Next as a regular profile does (see "From a template"); picking a regular profile again returns to the regular steps with what was typed.
- Scratch pre-selects the first usable regular profile; a template is never pre-selected. A clone
  pre-selects the first usable profile whose
  classification matches the source and whose key rule the source's key passes, else the first
  usable one whose classification matches; when no profile has the classification it sets it
  directly, starting from the source's, and names no profile; when only profiles the user may not
  use have it, it opens on the Profile step and cannot be created.
- The profile sets solution, external and explicit distribution; "Has explicit distribution?" is
  asked only when the profile's explicit value is `ask`.
- The Copyright field starts from the configured default (field-config `defaultValue`, then the
  registry component defaults, then the first configured option) for every classification, not
  only explicit external. A copyright the user enters or clears is kept.

## Checks and create

- The chosen profile's field rules are checked while typing, against the request the wizard would
  send, and shown under the matching field. A rule the browser cannot compile, or on a path the
  wizard does not know, is left to the registry.
- A rule failing on a field the step shows no error for is listed at the top of that step.
- Create sends the profile id. A rejection on `profile` opens the Profile step; a rule rejection on
  a create-request path (e.g. `baseConfiguration.jira.projectKey`) opens that field's step, which
  shows the message at its top.
- Create stays disabled while field settings load or when they fail to load; Review says why.
- The editor's Solution toggle does not use the profile rules yet
  ([TD-006](../tech-debt/TD-006-solution-key-patterns-second-source.md)).

- The rules only the Portal enforces (Jira project key and full version format required; VCS path,
  branch and tag unless the build system needs none; `ssh://` VCS URL on the ecosystem Bitbucket
  host; supported group-ID prefix) are one function over the create request
  (`lib/component/portalCreateRules.ts`), shared with template review.
- **Distribution rows (all types, never gated):** the Distribution step offers repeatable rows of
  every family — Maven GAV (with an optional extension and classifier), Docker image, package,
  generic path (CRS SYS-098) — to ANY classification; CRS accepts coordinates for any combination, so the old explicit+external-only
  gate was Portal UX, not a server rule. A fully blank row sends nothing; a partially filled one
  blocks with a field-level message (`makeCreateSchema`'s superRefine — "Artifact ID is required"
  etc.); a Maven extension or classifier counts as filling the row, so it needs both the groupId
  and the artifactId. The one server-side rule the Portal mirrors: an explicit+external component needs at
  least one row of some family (CRS rule #6) — shown at the section top, with the message
  constant shared with template review (`COORDINATE_REQUIRED_MESSAGE`). The supported-prefix
  check applies to every sent Maven groupId regardless of classification. fileUrl distributions
  are editor-only; per-range variants and more rows are added post-create on the editor's
  Distribution tab.

## From a template

- **Parameters**: one input per parameter, chosen by type — text input, dropdown, chips (several
  values, the `labels` list), people picker. Defaults are pre-filled; a person default arrives as
  the current user. Required, number of values, maximum length, pattern, option and maximum
  selection are checked as the user types, and nothing is sent to the registry.
- **Next** runs one dry run (`POST /component-templates/{id}/components?dryRun=true`) with the
  values and overrides only — never the Jira task key, whose format the registry checks first. A
  parameter problem keeps the user on Parameters; otherwise Review opens.
- **Review & create** shows the rendered component grouped as on the regular Review, with every
  problem: the registry's and the Portal-only rules' on the rendered component. A problem names
  the parameters its field came from, each a link back; one on a field the template fixes is a
  template problem to report to an administrator. The registry reports its create rules one
  problem at a time, so a fix can reveal the next.
- Fields the template marks overridable can be edited, are checked while typing, and run a new dry
  run when the user leaves them — for a `CREATE_COMPONENTS` holder only. Anyone else sees them
  read-only, with "Values come from the template and cannot be changed." when the template has any.
- Changing a parameter discards the shown run; Review is reached only through Next.
- **Create** sends the same body with `dryRun=false`, the Jira task key (required) and the comment.
  A 422 keeps the user on Review with the returned problems; a 404 (the template was withdrawn by a
  reload) returns to the Profile step without that template.

## Fields added at create

- **Labels** (General → Classification): picked from the registry's labels list.
- **Build Tasks** (Build): blank is not sent; offered and sent only when `build.buildTasks` is
  editable for the user (the registry rejects build tasks the user may not edit).
- Labels follow `component.labels`: readonly shows them disabled and a clone keeps the source's;
  hidden removes the field and sends none.
- A clone starts with the source's labels, and with its build tasks when the user may edit them.
- **Auto release** is never copied by a clone: it is off on every new component.
- None of the vulnerability flags is sent on create: an external component is always on for **Generate Vulnerability Issues**, an internal one starts off; **Automatic merge of no-impact fixes** and **Automatic release of no-impact fixes** are off. A clone never copies either, and a template cannot set them; consent is given in the editor. The wizard does not show them.


## Systems at create

The General step uses the editor's `ChipsInput` and `useSystemsDictionary` to select several
systems from the full `/components/meta/systems/dictionary`, including codes not yet used by a
component. A new form starts with the non-blank `component-defaults.system`; a clone copies its
source's systems, including an empty selection. Users can remove every system. Review and the
create request use the selection in the form. `component.system` field policy hides or disables
the control; a field the user may not edit is omitted from the request.
