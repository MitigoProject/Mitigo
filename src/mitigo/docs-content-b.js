export const DOCS_B = [
  {
    id: "cvss",
    title: "CVSS & scoring",
    topics: [
      {
        slug: "cvss-intro",
        title: "CVSS, explained simply",
        body: `
The Common Vulnerability Scoring System turns “how bad is this, technically?” into a 0-10 number and a severity band. It is a communication tool: it lets a pentester, a developer and an executive share one calibration.

## The moving parts

- **Base metrics** describe the vulnerability itself: attack vector, complexity, privileges, interaction, scope and impact on confidentiality/integrity/availability
- The **vector string** encodes those choices, e.g. CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H
- The **score** (0.0-10.0) and **severity band** (None/Low/Medium/High/Critical) come from the formula

## What CVSS is not

CVSS does not measure business risk, exploit availability or your environment. A 7.5 in the Known Exploited catalog can matter more than a 9.8 with no public exploit. Score honestly, then add context in the impact fields.

## In Mitigo

The editor's calculator computes 3.1 and 4.0 scores live. CVE lookup can import upstream vectors. Projects may derive severity from the score automatically.
`,
      },
      {
        slug: "cvss-31-calculator",
        title: "The CVSS 3.1 calculator",
        body: `
CVSS 3.1 is the version most advisories still publish. Mitigo's calculator walks the eight base metrics:

## The questions

- **Attack Vector** - Network, Adjacent, Local or Physical reach?
- **Attack Complexity** - Low (repeatable) or High (special conditions)?
- **Privileges Required** - None, Low or High, judged in the vulnerable component
- **User Interaction** - must a victim do something?
- **Scope** - Unchanged (same component) or Changed (impact crosses into another component)
- **C/I/A impact** - None/Low/High for confidentiality, integrity, availability

## Using it

Pick every option; the score and severity appear when the vector is complete. The vector string and score flow into the report automatically. Switch versions in the editor (**CVSS version**) - 4.0 offers finer distinctions (see its guide).

## External reference

The official specification lives at first.org/cvss. NVD pages show 3.x vectors for almost every CVE.
`,
      },
      {
        slug: "cvss-40-calculator",
        title: "The CVSS 4.0 calculator",
        body: `
CVSS 4.0 refines 3.1: attack requirements become their own metric, impact splits into vulnerable-system and subsequent-system effects, and scoring handles “not defined” gracefully.

## What's different

- **Attack Requirements (AT)** - beyond complexity: are there special conditions that must hold?
- **Vulnerable system impact (VC/VI/VA)** - harm to the component with the flaw
- **Subsequent system impact (SC/SI/SA)** - harm to other systems reached through it
- **User Interaction** gains Passive vs Active nuance

## In Mitigo

Choose version **4.0** in the editor; the calculator adapts (eleven pickers). New findings default to 4.0. CVE lookup imports whichever vector upstream publishes.

## Which should you use?

Follow your reporting standard. Mixed estates are normal: vendor advisories may say 3.1 while your internal standard says 4.0. Consistency matters more than the version - document yours in Project settings → Severity scheme.
`,
      },
      {
        slug: "cvss-vectors",
        title: "Reading & writing vectors",
        body: `
A vector is a compressed argument. Learn to read one and reviewers trust your scores faster.

## Anatomy

\`\`\`
CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H
\`\`\`

Each segment is metric:value. AV:N means network-reachable; AC:L low complexity; PR:N no privileges; UI:N no interaction; S:U scope unchanged; C/I/A all high impact. That combination is the famous 9.8.

## Writing good vectors

- Answer for the **vulnerable component**, not your test setup
- Privileges Required counts what the attacker must already hold
- Scope changes only when impact genuinely crosses a security boundary
- If you are unsure between two values, pick the one you can defend in one sentence - and put that sentence in the report

## Pasting vectors

Paste a full vector into the editor's vector field; the calculator updates its pickers. Incomplete vectors produce no score until every metric is chosen.
`,
      },
      {
        slug: "severity-bands",
        title: "Severity bands & what they trigger",
        body: `
| Band | CVSS range | Typical meaning |
| --- | --- | --- |
| Critical | 9.0 - 10.0 | Pre-auth RCE, auth bypass, mass data exposure |
| High | 7.0 - 8.9 | Serious compromise needing a foothold or interaction |
| Medium | 4.0 - 6.9 | Real but bounded impact |
| Low | 0.1 - 3.9 | Limited or hard-to-reach impact |
| Info/None | 0.0 | Observations and hardening notes |

## Why bands matter in Mitigo

Projects attach **SLA days per band** (for example Critical 3, High 7, Medium 30, Low 90). Severity changes re-deadline the finding and can trigger notifications. Business-day SLAs skip weekends if enabled.

## Changing severity

Anyone with the edit permission can re-band a finding from its page; the change is audited and the reporter is notified. If your project derives severity from CVSS, the score wins at submission.
`,
      },
      {
        slug: "severity-from-cvss",
        title: "Severity-from-CVSS setting",
        body: `
With **Derive severity from the CVSS score** on (Project settings → Advanced workflow), the server computes the band from the submitted numeric score and uses that as the finding's severity.

## When to enable it

- You want zero debates about band boundaries
- Scores come from the calculator or upstream advisories, so they are consistent
- SLA automation should follow the math

## When to leave it off

- Your team routinely adjusts severity for context (compensating controls, exposure)
- Scores are estimates typed by hand

## Behaviour details

Only applies at creation, only when the score is a valid number 0-10, and only for submitted (non-draft) findings. Later severity edits remain manual and audited. The editor shows a hint when the setting is on.
`,
      },
      {
        slug: "cvss-pitfalls",
        title: "When the score misleads",
        body: `
CVSS is a base-technical measure. Five situations where blind trust hurts:

## 1. Exploited beats theoretical

A KEV-listed 7.5 with ransomware use outranks a speculative 9.8. Check the KEV flag in CVE lookup and say so in impact.

## 2. Exposure changes everything

An internal-only admin flaw and an internet-facing one can share a vector. Scope/exposure belongs in prose (and asset criticality), not score inflation.

## 3. Chained findings

Three Mediums that combine into account takeover deserve a sentence about the chain - or one combined finding.

## 4. Privileges in context

PR:L in acomponent nobody can reach is not PR:L in production. Score the deployed reality your asset describes.

## 5. Vendor vs your environment

Upstream scores assume generic deployments. Note deviations (“vendor scores 9.8; ours is not internet-reachable, hence Medium”) instead of silently rounding.
`,
      },
      {
        slug: "cvss-external",
        title: "CVSS resources & calculators (external)",
        body: `
Authoritative external references worth bookmarking:

## Official sources

- **CVSS specification** - first.org/cvss (3.1 and 4.0 specifications, examples and FAQs)
- **NVD calculator** - nvd.nist.gov/vuln-metrics/cvss (shows the vectors behind published scores)
- **CWE** - cwe.mitre.org (weakness definitions behind CWE ids)
- **OWASP Top 10** - owasp.org/Top10 (category mapping used in the OWASP field)

## Calculators worth trusting

- NVD's calculator (same math as Mitigo's built-in)
- FIRST's CVSS 4.0 calculator for macro-vector exploration

## How Mitigo uses them

CVE lookup imports upstream vectors and recomputes the score locally, so the number in your report is reproducible even if the source page changes. External links in findings always open in a new tab.
`,
      },
    ],
  },
  {
    id: "cve-connectors",
    title: "CVE intelligence & connectors",
    topics: [
      {
        slug: "cve-ids-explained",
        title: "CVE IDs, explained",
        body: `
A CVE (Common Vulnerabilities and Exposures) ID - CVE-2024-3094 - is a globally unique name for a publicly disclosed vulnerability, maintained by the CVE Program.

## Anatomy

- **CVE** - the scheme
- **2024** - the year the ID was reserved/published
- **3094** - a sequence number (four or more digits; famously, the xz backdoor)

## Who publishes them

Suppliers and researchers act as CNAs (CVE Numbering Authorities) and publish records through cve.org. NVD enriches records with CVSS, CWE and references; OSV aggregates CVE records with ecosystem advisories like GHSA.

## In Mitigo

Findings carry an optional CVE field. When present, the editor can enrich the report from OSV and check CISA's Known Exploited list. CVE IDs are identifiers, not scores - always pair them with your own assessment context.
`,
      },
      {
        slug: "cve-lookup-editor",
        title: "Looking up a CVE in the editor",
        body: `
The editor's **CVE and references** section turns a CVE ID into a head start.

## The flow

1. Type the CVE ID (for example CVE-2024-3094)
2. Press **Look up CVE** | Mitigo asks OSV server-side and checks CISA KEV
3. Review the result card: summary, CVSS, CWE, affected packages, references, KEV warning if exploited
4. Any fields still empty - CWE, CVSS vector/score, summary description, affected versions, references - are filled automatically; nothing you already wrote is overwritten

## The KEV warning

If the CVE is in CISA's Known Exploited Vulnerabilities catalog, the result says so in red, with the federal remediation due date. Treat that as a severity-raising fact and reflect it in your impact writing.

## After lookup

Quick links jump to NVD, OSV and CVE.org records for verification.
`,
      },
      {
        slug: "osv-connector",
        title: "The OSV connector",
        body: `
OSV (Open Source Vulnerabilities) is the free, structured vulnerability database run by Google. It unifies CVE records with ecosystem advisories (GHSA, PYSEC, RUSTSEC and many more).

## What Mitigo fetches

On lookup, the server calls OSV's public API for the CVE ID and maps the record to:

- Summary and details text
- CVSS vectors found in the record (best/highest score wins), recomputed locally
- CWE ids from affected-package metadata
- Affected ecosystem/package/version lines, ready for the Affected versions field
- Reference URLs (http/https only)

## Why OSV first

One request, no API key, machine-readable, and it covers both CVE records and downstream ecosystem aliases. If OSV has no record for an ID, lookup says so plainly instead of guessing.

## Privacy

Only the CVE ID leaves Mitigo | never finding content.
`,
      },
      {
        slug: "kev-check",
        title: "CISA KEV: known-exploited check",
        body: `
The Known Exploited Vulnerabilities (KEV) catalog, maintained by CISA, lists vulnerabilities with evidence of active exploitation - the highest-signal triage input that exists.

## What you see in Mitigo

When a looked-up CVE is in KEV, the result card shows:

- Vendor/project and product
- Date added to the catalog
- Federal remediation due date
- Whether ransomware campaign use is **known**
- The required-action text from CISA

## How it's fetched

The server downloads the KEV JSON feed (a few MB) and caches it in memory for six hours. Lookups stay fast and no keys are needed.

## How to use it

KEV presence should raise urgency regardless of score: shorten your internal deadline, mention exploitation in impact, and verify exposure first. External reference: cisa.gov/known-exploited-vulnerabilities-catalog.
`,
      },
      {
        slug: "nvd-feed",
        title: "The NVD latest-CVEs feed",
        body: `
Settings → **Connectors** can load recently modified CVEs from the National Vulnerability Database (last 7 days), each with severity and a link to the NVD record.

## Good for

- Morning threat-intel sweeps
- Checking whether your stack shipped anything noteworthy overnight
- Discovering CVEs to pre-write findings for

## Rate limits

Unauthenticated NVD calls are throttled (roughly a handful per 30 seconds). The feed therefore sometimes answers “try again in a minute” - that is NVD protecting itself, not a Mitigo outage. A free NVD API key raises limits, but Mitigo deliberately needs none.

## Data quality

NVD enriches CVE records with CVSS and CWE, sometimes days after publication. Fresh CVEs may show no score yet; the modified date tells you how stale the enrichment is.
`,
      },
      {
        slug: "ghsa-ecosystems",
        title: "GHSA & package advisories via OSV",
        body: `
Not every vulnerability is a CVE. Ecosystem databases - GitHub Security Advisories (GHSA), PyPI (PYSEC), RustSec (RUSTSEC), Go vulns and more - publish structured advisories that OSV aggregates.

## Why it matters to you

Dependency findings often arrive as GHSA-xxxx-yyyy-zzzz rather than CVEs. OSV records link the two: a GHSA may alias a CVE, carry the same CVSS vector, and list exact affected version ranges per package manager.

## Working with them in Mitigo

- Paste the CVE alias into the CVE field when one exists - lookup resolves through OSV aliases
- Copy affected version ranges from the lookup result into **Affected versions**
- Reference the GHSA URL in the References field for durablesource tracking

## Depth

OSV's own web UI (osv.dev) lets you query by package and version - useful when triaging a lockfile before findings exist.
`,
      },
      {
        slug: "cve-data-quality",
        title: "Aliases, duplicates & data quality",
        body: `
Vulnerability metadata is messy. These habits keep reports trustworthy:

## Aliases

One issue, several names: CVE-2024-3094 might also appear as a GHSA or a distro advisory. OSV records list aliases; pick the CVE as canonical in Mitigo and mention aliases in references.

## Duplicates & rejected records

Sometimes a CVE is split, merged or rejected after publication. If lookup returns a thin record, follow the references - the replacement ID is usually linked there. Note the change in the finding rather than silently swapping IDs.

## Scores that disagree

NVD, the CNA and OSV may carry different vectors. Mitigo recomputes from the vector OSV returned - reproducible, but check the NVD page when stakes are high, and state which source you scored from.

## Stale enrichment

Fresh CVEs often lack CVSS/CWE for days. Score what you can, say what is pending, and update the finding when enrichment lands.
`,
      },
      {
        slug: "cve-to-finding",
        title: "CVE to finding in one minute",
        body: `
A worked flow for “this CVE affects us, now what?”

## Walkthrough (about 60 seconds)

1. **New report** - title it with the product and flaw (“xz-utils CVE-2024-3094 backdoor present in build images”)
2. In **CVE and references**, paste the ID → **Look up CVE**
3. Confirm the fill: CWE, CVSS vector/score, summary, affected versions, references; note any red KEV banner
4. Set the **asset** (the build image or service), endpoint/component, severity (score-derived if your project enables it)
5. Paste your **evidence**: version output from your environment proving presence - the lookup proves the CVE exists, your evidence proves you have it
6. **Submit** - rules and SLA clocks start from here

## The principle

Upstream data accelerates writing; local evidence makes it a finding. Never submit a CVE lookup restyle without deployment-specific proof.
`,
      },
      {
        slug: "connector-limits",
        title: "Connector limits & privacy",
        body: `
## What leaves Mitigo

Only the CVE ID you typed. No finding text, no assets, no user data is sent to OSV, CISA or NVD.

## Where calls happen

All connector traffic is server-side against fixed hosts (api.osv.dev, services.nvd.nist.gov, cisa.gov). Browsers never call them directly, so no CORS surprises and no API keys to manage.

## Failure modes

- **OSV has no record** → lookup reports it; verify the ID or try the alias
- **NVD throttling** → the latest feed asks you to retry shortly
- **KEV feed hiccup** → the check is best-effort; CVE data still returns

## Caching

The KEV catalog is cached in server memory for six hours. Other connectors fetch live, so results are current; both are free public APIs.

## When in doubt

Open the source record (quick links in the editor) and cite it in References. Yourself > any aggregator.
`,
      },
      {
        slug: "epss-scores",
        title: "EPSS scores: exploitation prediction",
        body: `
CVSS says how **bad** a vulnerability is if exploited. EPSS (Exploit Prediction Scoring System, published by FIRST) estimates how **likely** exploitation is in the next 30 days. Mitigo shows both, for free and with no API key.

## Read the EPSS line

Run a CVE lookup in the report editor (or the API Center lookup) and the result card adds a line like this:

> EPSS: 42.1% predicted exploitation probability (percentile 97.4), scored 2026-12-29

- **Probability**: the model-estimated chance this CVE gets exploited soon, as a percentage
- **Percentile**: how this CVE ranks against every scored CVE (97.4 means riskier than 97.4% of them)
- **Scored date**: EPSS republishes daily, so watch the number move over time instead of treating it as fixed

## Use EPSS in triage, step by step

1. Look up the CVE and note CVSS severity **and** EPSS percentile together
2. **Percentile 90 or higher, or KEV-listed**: treat as urgent even at Medium CVSS - exploitation is likely or already happening
3. **Low percentile and not in KEV**: normal queue even at High CVSS - patch in the regular cycle and re-check later
4. Record the reasoning in a comment (for example: KEV-listed with percentile 99 settled it) so the decision stays auditable

EPSS favours vulnerabilities attackers are already reaching for - widely deployed products, public exploit code, ransomware interest. It complements CVSS, exposure and asset criticality; it never replaces them. The same CVE on an internet-facing payment host still outranks a quiet internal one. Mitigo fetches EPSS server-side from FIRST, so lookups need no key of your own.
`,
      },
    ],
  },
  {
    id: "tracker",
    title: "Tracker views",
    topics: [
      {
        slug: "table-view",
        title: "Table view & filters",
        body: `
The table is the workhorse: every finding, sortable by your attention, filterable by severity, status and asset.

## Columns

Reference, title, severity pill, status pill, assignee, and live SLA countdown (red **Overdue** when breached). Click a row to open the finding.

## Filters

- **Severity** - one band at a time
- **Status** - the full lifecycle plus side exits
- **Asset** - slice by system/component

Filters combine. “High + In Progress + Public API” is how you build a morning worklist.

## Header actions

New report, plus one-click jumps to Board, Graph, Timeline, the project report builder and the audit log.
`,
      },
      {
        slug: "board-view",
        title: "Board (Kanban) view",
        body: `
The board groups findings by workflow columns: Reported, Triaged, In Progress, Fixed, Closure Requested, Closed.

## Reading it

Left-to-right is time. A fat **Reported** column means triage is the bottleneck; a fat **Fixed** column means retests are queuing. Click any card to open the finding.

## When board beats table

- Stand-ups and triage sessions (“what are we moving today?”)
- Spotting stuck columns at a glance
- New team members learning the lifecycle visually

## When it doesn’t

Cards carry less detail than table rows, and columns beyond the six shown (drafts, side exits) live only in the table. Switch freely - both views read the same data.
`,
      },
      {
        slug: "graph-view",
        title: "Graph view: reading the network",
        body: `
The graph (D3 force layout) draws findings as nodes linked to their **asset**, **reporter**, **assignee** and **type**. Node size and colour encode severity for findings.

## Interactions

- **Drag** nodes to untangle; they spring back unless you Alt-drag to pin
- **Scroll** to zoom, drag the background to pan
- **Hover** a node to highlight its neighbourhood and dim the rest
- **Click a finding** to open it
- **Reset layout** re-runs the simulation

## Filters

Severity and status dropdowns prune findings; toggles hide people or types; **Include drafts** reveals work-in-progress. Pruning people often reveals pure asset structure.

## Reading patterns

Tight clusters around one asset = systemic weakness. A person-node with many red links = overloaded or filing the same class repeatedly.
`,
      },
      {
        slug: "graph-hubs",
        title: "Graph hubs, clusters & blast radius",
        body: `
The graph earns its keep when you read it as risk geography.

## Hubs

High-degree nodes (many links) are blast-radius multipliers:

- An **asset** linked to nine findings is your patch priority, whatever individual severities say
- A **type** node (e.g. Broken access control) linking twelve findings signals a systemic engineering gap - fix the pattern, not twelve instances
- A **person** node linking to everything often means a single reviewer bottleneck

## Clusters

Colour neighbourhoods suggest shared root causes: same asset + same type + same assignee is usually one epic, not five tickets.

## Talking about it

Screenshot the graph into executive reports? Exports include data, not pictures - describe the hub in prose (“the Public API concentrates 9 of 14 open findings”) and reference the counts. For the numbers behind the picture, Analytics agrees.
`,
      },
      {
        slug: "timeline-view",
        title: "Timeline view: lifecycles",
        body: `
The timeline draws one bar per finding, segmented by status over time. You see ageing, stalls and history per finding at once.

## How to read it

- **Bar length** - age of the finding (within the visible window)
- **Colours** - status segments (legend matches your workflow)
- **Click a bar** to open the finding
- **Hover** for segment dates and the SLA due date

## Modes

**Lifecycle** shows per-finding bars (latest 80 after filtering). **Cumulative** switches to reported-vs-closed growth over 180 days - backlog shape at a glance.

## Spotting trouble

Long single-colour stretches = stalled status. Bars that repeatedly revisit earlier colours = reopen/revalidation loops worth a conversation.
`,
      },
      {
        slug: "timeline-sla",
        title: "Timeline SLA markers",
        body: `
Each bar carries a **diamond** at its SLA due date (computed from the project's per-severity SLA, business days if enabled).

## Colours

- Grey diamond - due date still ahead, or already closed in time
- **Red diamond** - overdue and still open: your escalation list

## The today line

A dashed vertical line marks today. Diamonds left of it that are red are breaches; bars extending past their diamond without closing are the same story told graphically.

## Acting on it

Filter by severity, click the reddest bars, and either fix, reassign or formally risk-accept. The timeline pairs well with the dashboard's overdue counter - same data, visual proof.
`,
      },
      {
        slug: "cumulative-chart",
        title: "Cumulative reported vs closed",
        body: `
The cumulative chart (Analytics page and Timeline → Cumulative mode) plots total findings reported and total closed over the last 180 days.

## Reading the gap

The vertical distance between the lines is the **open backlog**. Widening gap = inflow beats throughput. Parallel lines = stable queue. Converging lines = the team is burning down debt.

## Hover

Any point shows reported-so-far, closed-so-far and the difference on that date - handy for “what did the backlog look like at quarter end?”

## Caveats

Counts follow your visible projects and exclude drafts. History before the window still counts into the totals (the lines start above zero) - that is cumulative by design.
`,
      },
      {
        slug: "tracker-defaults",
        title: "Your default tracker view",
        body: `
Reports can open in Table, Board, Graph or Timeline depending on your preference.

## Set it

**Settings → Appearance and defaults → Tracker default view**. It applies once per session when you open a project's Reports page, then gets out of your way (switching back manually is never fought).

## Pair it with

- **Landing page** preference (Dashboard, Reports tracker, Projects) - where you arrive after sign-in
- **Default severity** for new findings

## Team tip

Pentesters often prefer Table; leads often prefer Graph for reviews and Timeline for SLA audits. There is no wrong default - only several right ones.
`,
      },
      {
        slug: "choosing-views",
        title: "Which view, when",
        body: `
Four lenses, one dataset. A quick field guide:

## Table - daily execution

Filters, SLA countdowns, assignees. Your morning worklist and anything needing precise lists.

## Board - flow

Where work piles up and what moves next. Stand-ups, triage, handoffs.

## Graph - structure

Hubs, clusters, systemic patterns, blast radius. Reviews, planning, “why so many of these?”

## Timeline - time

Ageing, stalls, SLA breaches, retest loops. Audits and deadline marathons.

## The meta-rule

If a question involves **who/what**, think graph. **When/how long**, think timeline. **What next**, think board. **Give me the list**, think table. Analytics numbers arbitrate all four.
`,
      },
      {
        slug: "bulk-triage",
        title: "Bulk triage: many reports at once",
        body: `
When a scanner dump lands as fifty drafts, fixing them one by one is misery. The Reports table can update many findings in a single pass.

## Bulk-update, step by step

1. Filter the Reports list down to the set you mean to touch (project, status, severity, search text)
2. Tick the checkbox on each row (clicking the row itself still opens the report)
3. A bar appears: **N selected**, with **Assign to** and **Severity** dropdowns (both default to No change)
4. Pick an assignee and/or a severity, then click **Apply to selected**
5. Read the confirmation: **Bulk update: X ok, Y failed (permissions?)** - fix the failures one by one

## Rules worth knowing

- Each report is updated individually and checked against **your** permissions - you need the assign permission to set assignees, and edit rights for severity
- Severity changes flow into SLA queues immediately (the new severity deadline applies from now)
- Assignments notify the new owner per report, exactly like single assignment
- Nothing is deleted here; for clean-up use lifecycle side-exits (Duplicate, False Positive) per report

## Pair it with filters

Filter first, then tick. The Assignee dropdown offers **Assigned to me** and **Reported by me** queues (see the My queues guide topic), which makes personal clean-up sessions quick.
`,
      },
      {
        slug: "queue-filters",
        title: "My queues: Assigned to me, Reported by me",
        body: `
Your two most common questions - what is mine to fix, and what did I report that is still open - have one-click answers in the **Assignee** dropdown on the Reports page.

## Use a queue filter, step by step

1. Open the project Reports page
2. Set **Assignee** to **Assigned to me** (everything currently assigned to you) or **Reported by me** (everything you filed, whatever its owner)
3. Stack it with the other filters: status, severity, search text, SLA markers
4. Clear back to **All assignees** when you want the whole project again

## Picking the right queue

- **Assigned to me**: your work list. Pairs with the Dashboard attention queue and the workload card when you are the bottleneck
- **Reported by me**: chasing fixes and closures on findings you raised - watch a report (see the Watching a report guide topic) to get pinged on its comments and status changes
- **A specific person**: hand-over checks - what will land on a colleague while they are away

Filters apply to the current project view; the Dashboard queues already group Assigned to me across projects.
`,
      },
      {
        slug: "workload-by-assignee",
        title: "Workload by assignee",
        body: `
The **Workload by assignee** card on the Overview page shows who is carrying the open work, weighted by severity instead of raw counts - five Mediums are not one Critical.

## Read the card

- People are sorted heaviest first (top 8 shown), each with a bar plus **N open (w W)**
- **w** is the weighted load: Critical counts 5, High 4, Medium 3, Low 2, Info 1 (unknown severities count 3)
- Drafts are excluded, as are closed-side-exit statuses (Closed, Risk Accepted, Duplicate, False Positive)
- **Unassigned** appears when open work has no owner - often the real finding of the exercise

## Use it before assigning, step by step

1. Open the project Overview and check the card
2. Shortlist candidate owners, then compare their **w** values, not just counts
3. Assign with the heaviest load in mind (single assignment on the report, or bulk triage for many)
4. Re-check after a sprint or an import: a single Critical import can quietly double someone's load

Counts flatter; weighted load tells the truth about effort and risk. If one person dominates every week, that is a resourcing conversation the card makes hard to dodge.
`,
      },
    ],
  },
];
