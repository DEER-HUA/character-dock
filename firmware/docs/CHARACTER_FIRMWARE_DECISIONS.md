# Character Firmware Decisions

Firmware implementation constraints and subsystem decisions. Root-level product and protocol decisions remain authoritative in `docs/CHARACTER_DOCK_DECISIONS.md` and the frozen protocol documents; this file summarizes only Firmware consequences and links rather than copying the wire contract.

## Reference and observer

- **Observer is not mechanical zero.** The AS5600 observer's first healthy sample establishes only its diagnostic session coordinate. It is not homing, an absolute mechanical origin, or a controller position reference.
- **Observer reference is not controller reference.** The observer remains read-only. Controller reference is created by the lazy-arm transaction after driver enable and the provisional settle phase; feedback reference is a separate controller-owned reference operation. Do not merge these states or re-anchor the observer as a side effect of motion reference.
- **Lazy arm includes the first zero target.** From boot the controller is `UNREFERENCED`, EN HIGH, STEP LOW. The first accepted motion, including `target_deg=0`, enables the driver, waits the prototype provisional settle interval, commits controller reference, and then evaluates the requested target. The first zero target takes the software zero-pulse fast path; an already referenced zero-delta request does not repeat arming/reference.
- **Settle is provisional.** The 100 ms interval is a prototype behavior, not a product-calibrated settling time and not evidence that VM is present or mechanics are stable. The board has no VM-sense input.
- **UNKNOWN is locked.** `UNKNOWN_LOCKED` cannot silently return to `UNREFERENCED` or `REFERENCED`; reconnect, observer health, ping, or an absolute target does not restore trust. A separately approved recovery/reference product flow is required.

## Motion transaction and terminal ownership

- A transaction has one owner for terminal completion, Stop, timeout, and fault cleanup. Generation/phase checks reject stale worker/callback work.
- Deadline decisions that authorize irreversible progress are arbitrated atomically with ownership/state changes under the controller lock. `now >= deadline` means timeout wins. Do not move a deadline check outside this arbitration or allow late work to commit reference, start another burst, or claim completion after timeout ownership.
- Do not hold the controller lock while sleeping, waiting for observer samples, invoking blocking executor operations, writing UART, logging, or performing GPIO/RMT cleanup. Claim under lock; perform I/O/cleanup outside it; revalidate ownership where required.
- ACK means request acceptance, not motion completion or physical position verification. Motion terminal is unique and only follows the controller's required execution/feedback path. Stop acknowledgement and the original motion's terminal are distinct lifecycle events; neither alone proves physical stopping.
- `position_valid=true` is bounded open-session logical/feedback-gated confidence under the implemented policy. It is not encoder metrology, mechanical absolute zero, or a product accuracy guarantee. A Stop or fault can invalidate position according to the frozen transaction policy.

## Feedback and correction

- AS5600 remains a read-only observation source. Controller feedback logic may gate completion or request bounded correction, but the observer module itself does not command the motor or rewrite nominal controller position.
- At the `7ddc61e` prototype checkpoint, the success band is at most 0.5 degrees; correction is considered above 0.6 degrees. Midpoint recheck, at most three correction bursts, 18 pulses per burst, 44 total correction pulses, at most one reversal, and a minimum burst size of two pulses are prototype boundaries. Preserve the implementation constants unless an explicitly reviewed change authorizes them; they are not product tuning.
- No YC2 global scale/offset correction is accepted. Characterization residuals do not authorize a multiplier or product accuracy claim.
- The two `7ddc61e` closed-loop hardware cases entered the success band naturally and performed zero correction bursts. Do not mark correction proven by those cases. Root memory records normal positive/negative correction hardware branches in a later integration context with no runtime image identity; preserve that provenance gap. Abnormal sensor, non-convergent, over-budget, and fault branches remain separately bounded/unverified.

## Stop, safety, and executor

- Stop means interrupting current motion while preserving the best available position trust according to the transaction phase; it is not homing and is not equivalent to disabling EN. Normal executor Stop forces STEP idle and leaves EN unchanged. Fault/timeout isolation is a separate path and may disable the driver and invalidate position.
- Keep one finite RMT TX channel per implemented axis, with executor ownership isolated per axis. Current Firmware is yaw-only; do not infer multi-axis allocation or synchronization support.
- The executor must not replay stale queued transactions after stop/re-enable. A completed/reaped transaction and generation ownership must be clean before a later burst is authorized. Host ledger/count assertions do not prove electrical edge count.
- Keep sensor, executor, and controller ownership boundaries explicit. Observer failure handling must not fabricate a position, re-anchor controller state, or silently clear a fault/unknown lock.
- `safety_manager` and `status_reporter` are initialization stubs, not implemented policy engines. Do not describe their names as evidence of centralized safety/status behavior.

## Root references

- Protocol V0.1/V0.2 field and lifecycle contracts: `docs/PROTOCOL_V0.1.md` and `docs/PROTOCOL_V0.2.md` (authoritative; do not restate the full schemas here).
- Project-level yaw sign, UNKNOWN/recovery, product semantics, and evidence policy: `docs/CHARACTER_DOCK_DECISIONS.md` and `docs/CHARACTER_DOCK_ENGINEERING_RULES.md`.
- This file is a Firmware implementation index, not permission to alter frozen contracts or product decisions.
