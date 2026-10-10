# Character Firmware Handover

Firmware subsystem handover snapshot for the Root memory checkpoint at repository HEAD `01944cb` (2026-10-10). Re-read Git and the Root memory before acting; this page is a snapshot, not a live hardware status.

## Current state

- Firmware source checkpoint: `7ddc61e`, feedback-verified yaw closed-loop V1.
- Repository HEAD: `01944cb`, Root engineering-memory documentation commit. The two hashes identify different scopes.
- Firmware source was reported at the `7ddc61e` checkpoint with 194/194 host tests, ESP-IDF v5.5.5 `esp32s3` build, and `git diff --check` passing. These results were not rerun while creating this handover.
- No current board/COM/power state is established by this document. Historical hardware sessions are bounded records, not authorization to connect or move hardware.
- Root workspace had pre-existing modified Root status/decision/next-task/handover documents and untracked memory/editor directories at this snapshot. Firmware source was not the intended dirty scope; preserve all pre-existing changes and re-check `git status` before any future work.

## Verified capability boundaries

- Read-only AS5600 observer V1 and its diagnostic session coordinate exist; hardware RAW wrap and multi-turn tracking are not verified.
- Startup Reference V1 has SR-1 hardware evidence. First accepted request lazily enables and establishes controller reference, then feedback reference; the first target-zero follows the production zero-pulse path. This does not create mechanical absolute zero.
- Feedback-gated completion has bounded hardware evidence at +15 and +45 degrees, both naturally inside the prototype success band with no correction bursts.
- Closed-loop correction/reverification is implemented and host-tested. The two CL1 sessions at the known `7ddc61e` checkpoint did not exercise correction. Root memory reports normal positive/negative correction hardware branches in a later integration context whose flashed Firmware image identity is missing; retain that provenance qualification. Abnormal/non-convergent branches remain pending.
- Protocol V0.2 remains the frozen wire contract. ACK is acceptance; controller terminal/feedback semantics are separate. Do not copy or modify protocol definitions from this summary.

## Open Firmware risks

1. **Wrap and multi-turn:** AS5600 12-bit hardware wrap across the boundary and multi-turn recovery are not verified. Observer continuity loss must not be converted into an inferred angle.
2. **Correction abnormal branches:** Sensor failure during correction, threshold edges, exhausted pulse/time budget, non-convergence, and cleanup/fault outcomes need explicit bounded evidence. Normal positive and negative branches reported elsewhere do not close these cases.
3. **Stop and cleanup boundary:** Historical open-loop Stop/restart evidence does not cover every closed-loop phase. Stop racing reference, feedback wait, correction, deadline, executor completion, and hardware cleanup failures need phase-specific evidence. A terminal result is not physical-stop instrumentation.
4. **Timeout/fault isolation:** Atomic deadline ownership has software review/test evidence, but hardware timeout and injected RMT/GPIO/EN failure isolation are not comprehensively verified.
5. **Long-term/load stability:** No broad long-duration, representative-load, thermal, or repeated-cycle reliability claim is established by the short gates.
6. **Power observability:** There is no VM-sense input. Firmware cannot reliably distinguish VM absent, dropped, or restored while ESP32 remains alive. EN state and a settle delay do not prove motor-supply presence or mechanical stability.
7. **Boot DOWNLOAD:** Root records an occasional DOWNLOAD-mode boot with unresolved cause. Do not assume a cause or alter boot/strapping configuration without a separately authorized investigation.
8. **Image traceability:** Several historical hardware reports lack a flashed image hash/build identifier. Future gates should record repository/source commit, firmware build identity, flashed image identity where available, board, power conditions, and session. Do not attribute later reports to `7ddc61e` without evidence.
9. **Prototype tuning and geometry:** Feedback thresholds/budgets are prototype values, not product limits. No YC2 global scale correction, calibration, closed-loop product precision, or final magnet/PCB geometry is established.
10. **Scope:** Current Firmware is yaw-only. Pitch/roll, multi-axis synchronization, homing, and TMC UART are not established by this checkpoint.

## Handover entry points

- Current cross-project facts and evidence matrix: `docs/CHARACTER_DOCK_PROJECT_STATE.md`.
- Root E0-E5 rules and safety constraints: `docs/CHARACTER_DOCK_ENGINEERING_RULES.md`.
- Frozen product-level decisions: `docs/CHARACTER_DOCK_DECISIONS.md`.
- Frozen wire semantics: `docs/PROTOCOL_V0.1.md` and `docs/PROTOCOL_V0.2.md`.
- Firmware implementation map and evidence scope: `firmware/docs/CHARACTER_FIRMWARE_STATE.md`.
- Firmware-specific invariants: `firmware/docs/CHARACTER_FIRMWARE_DECISIONS.md`.
- Commit index: `firmware/docs/CHARACTER_FIRMWARE_HISTORY.md`.
- Current task selection belongs to the Root task memory; this Firmware handover intentionally does not duplicate product priorities or APP behavior.

Before any Firmware task, verify actual HEAD, status, source, tests, and authorization. Keep source changes, automated results, human observations, hardware evidence, and product decisions separate. Do not build, flash, open a serial port, or operate hardware unless the current task explicitly authorizes it.
