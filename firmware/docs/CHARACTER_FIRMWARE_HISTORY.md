# Character Firmware History

This is a Firmware-focused index of selected repository commits. It is not a complete Git log. A commit records source/document state; it does not itself prove board behavior. Hardware evidence below is limited to the reported scenario and does not imply the current binary was rerun.

| Commit | Change and why it matters | Evidence scope | Not covered / caution |
| --- | --- | --- | --- |
| `fca32bf` | Aligned serial transport with frozen Protocol V0.1; established the initial NDJSON UART path. | Source checkpoint; subsequent build/hardware ping-pong reports belong to their stated sessions. | No motion execution, no guarantee for later protocol revisions. |
| `912f4ca` | Added temporary TMC2209 single-motor STEP/DIR bring-up. | Build and bounded single-motor hardware tests were reported, including direction/profile iterations. | Temporary blocking harness, not the formal executor/controller; no load, multi-axis, or long-term evidence. |
| `5c6a6a0` | Added nonblocking RMT TX stepper execution. | Host/build evidence plus bounded hardware verification of finite yaw pulses and RMT/UART concurrency were recorded. | Not a motion controller; hardware coverage limited to recorded motor, profile, power, and session. |
| `6b5307a` | Firmware single-yaw motion and Stop hardware checkpoint. | Bounded real-device motion/Stop observations are recorded in project history. | Not proof of all later Protocol V0.2 lifecycle, timeout, or closed-loop Stop branches. |
| `f4c49ea` | Closed a Stop-versus-next-transaction race in the firmware workstream. | Software changes and the associated reviewed test evidence are the relevant source proof. | A race fix commit alone is not exhaustive concurrency/fault-injection hardware evidence. |
| `03f1715` | Froze the Protocol V0.2 contract in documentation; important contract baseline consumed by firmware. | Protocol design/freeze checkpoint. | Documentation freeze is not a firmware implementation or runtime validation. See the frozen Root protocol file. |
| `225eb43` | Completed Firmware Protocol V0.2 lifecycle implementation and its bounded hardware integration checkpoint. | Software and reported hardware evidence for the then-current firmware lifecycle. | Does not establish later observer, startup-reference, or feedback-gated semantics. |
| `f93bc27` | Added read-only AS5600 yaw observer V1. | 106/106 host tests, build, and reported Gates A-D: static health, direction/continuity, motion coexistence, and repeated endpoints. | Hardware RAW wrap remained NOT VERIFIED; no calibration or closed-loop control. |
| `f85e8ec` | Added Yaw Startup Reference Semantics V1. | 119/119 host tests, build, pre-hardware review, and SR-1 hardware evidence: first zero establishes energized reference; subsequent +45 motion was measured relative to it. | 100 ms was provisional; no VM sense, product settling value, or absolute mechanical reference. |
| `eff8c38` | Recorded Yaw Characterization V2 energized-reference results in project documentation. | Characterization data and analysis were archived. | Documentation-only checkpoint, not firmware code change, calibration approval, or product accuracy acceptance. |
| `7ddc61e` | Added feedback-verified yaw closed loop V1, including primary finite RMT motion, fresh/stable AS5600 endpoint verification, bounded correction/reverification, timeout arbitration, and unique terminal ownership. | 194/194 host tests, ESP-IDF v5.5.5 build, diff check, pre-hardware audit; CL1_HW1 +15 and CL1_HW2 +45 each passed feedback-gated completion without correction. | Correction was not naturally exercised in those two sessions. Later Root records report normal correction branches but do not preserve runtime Firmware image identity. Product thresholds, abnormal branches, long-term/load behavior, wrap, and product precision remain open. |
| `01944cb` | Added Root engineering memory documents; repository/document checkpoint after the Firmware code checkpoint. | Git documentation state. | Not a Firmware source change and not new hardware evidence. The repository HEAD and Firmware code checkpoint must not be conflated. |

## Related integration checkpoints

These commits are useful when reconstructing Firmware/APP boundary history, but are not Firmware implementation commits:

- `7d653ec`: Desktop yaw motion/Stop end-to-end integration against the earlier open-loop firmware lifecycle.
- `f4678d3`: Desktop Protocol V0.2 lifecycle and hardware integration checkpoint.
- `6698823`: Action Engine Phase 1 integration checkpoint.
- `b16be73`: Character orchestration integration context referenced by later Root hardware reports. Some reported correction hardware branches are associated with this later context, but the flashed Firmware image hash/version is absent; do not assign them to a specific Firmware binary.

## Reading history safely

For each claim, preserve at least: source commit, build/version identity if available, host/build evidence, board/session/power conditions, action and measured/logged result, and uncovered branches. If the original record lacks image identity, mark it unknown. A code commit is not hardware acceptance; a later hardware report does not retroactively prove every earlier commit; and a document-only commit does not change firmware behavior.
