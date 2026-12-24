# GRIDGO Supplier

Help print shops manage listings, requests, production, handovers and settlements.

Infer the deliverable and observable acceptance criteria from the request. For implementation, choose reversible defaults and continue through verification without waiting for routine approval. Diagnose failures, correct them within scope and rerun checks. If a decision or missing access blocks one part, continue independent work. Preserve existing edits and respect review-only requests. Report the result, evidence and remaining gaps.

The newest request decides how a feature works. This file, the guides, comments and tests describe today's behaviour and are not a reason to keep it. Update them with the feature.

[Shared working defaults and example prompts](https://github.com/gridgoph/gridgo-api/blob/dev/WORKFLOWS.md)

## Project boundaries

- Navigation uses Expo Router, state uses hooks and Zustand, and domain logic lives in `lib/`. Clerk owns identity. Route authenticated requests through `lib/api.ts` with the correct GRIDGO membership. Keep credentials, private URLs and sensitive evidence out of logs and persisted UI state.
- Follow the relevant gridgo-api contract and actual role projection. Keep money in integer PHP centavos. Preserve compatibility with older orders and disabled features.
- Styling uses NativeWind components and semantic tokens in `global.css` and `constants/theme.ts`. Light and dark themes share the same workflows, with accessible status labels. Shared image assets live in `constants/images.ts`.
- Respect the selected shop, worker session and Owner, Manager or Staff permissions. Shop staff and platform hub staff have different rights. Use server eligibility for pending shops, approved services and home printers.
- Actions come from `lib/jobState.ts`, payout stages from `lib/milestones.ts` and readiness from the order’s handover flow. Keep owner finances private. The shop’s payout is based on its own entitlement.

## Acceptance criteria

- For job changes check the applicable deadline, acceptance, holds and recovery. On regular rider-packed orders the shop supplies finished unpacked evidence and waits for review. Check Express and legacy differences when affected.
- Exercise the changed path and a relevant failure or recovery. For UI changes inspect the affected states on a suitable target. Distinguish native behavior from Expo web.
- Run focused Jest tests during iteration. For app changes check `npx tsc --noEmit`, `npm run lint` and `npm test -- --maxWorkers=2` as appropriate to scope. Await React Native Testing Library 14 renders and events. Isolate interacting cases if subsequent renders go blank.

[Engineering reference](ENGINEERING.md) covers implementation details, test pitfalls, [design tokens](ENGINEERING.md#design-tokens) and [style exceptions](ENGINEERING.md#style-exception-list). See [README](README.md) for local setup. Check the [Expo SDK 57 documentation](https://docs.expo.dev/versions/v57.0.0/) for version-sensitive work.
