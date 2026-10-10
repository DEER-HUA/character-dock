# Character Firmware State

This file records Firmware-subsystem implementation facts. The Root memory is authoritative for cross-project state, product decisions, and evidence policy; this file does not replace it.

## Snapshot and identity

- Repository HEAD at the memory snapshot: `01944cb` (`docs: add character dock engineering memory`).
- Firmware code checkpoint: `7ddc61e` (`feat(firmware): add feedback-verified yaw closed loop v1`).
- These identifiers are different on purpose: `01944cb` is the repository/document checkpoint; `7ddc61e` is the firmware implementation checkpoint. A later repository HEAD does not imply the firmware source changed.
- The recorded `7ddc61e` software evidence is 194/194 host tests, ESP-IDF v5.5.5 `esp32s3` build, and `git diff --check`. These are historical records, not commands rerun for this memory task.
- Runtime image identity is not consistently preserved in the hardware records. Do not infer that a particular board image was built from or flashed from a commit unless the session record says so.

## Architecture map

| Area | Responsibility and current boundary |
| --- | --- |
| `main/app_main.c` | Initializes the single yaw controller with STEP GPIO4, DIR GPIO5, EN GPIO6; configures the serialized log/transport path; initializes serial transport and protocol; initializes the status stub; registers motion/stop handlers when controller initialization succeeds; starts the read-only yaw observer; then runs the NDJSON receive/protocol-dispatch loop. There is no separate `command_handler` component. |
| `components/serial_transport` | UART0 NDJSON framing and serialized TX sink. Protocol frames and ESP logs share the sink so writes do not byte-interleave. Firmware framing limits and exact wire semantics remain defined by the frozen Root protocol documents. |
| `components/protocol` | Parses and validates incoming requests, including strict JSON lexical checks before cJSON; dispatches ping, motion, and stop callbacks; emits ACK, errors, and motion terminal results. It is not the motion planner or hardware owner. See Root `docs/PROTOCOL_V0.1.md` and `docs/PROTOCOL_V0.2.md` for the authoritative contracts. |
| `components/motion_controller` | Owns the single-axis yaw transaction lifecycle, reference state, feedback verification, correction decisions, deadline/Stop ownership, position validity, and the unique terminal result. It delegates pulse output to the executor and reads observer snapshots through the feedback layer. |
| `components/motion_controller/motion_transaction.[ch]` | Holds transaction/generation/phase ownership, reference and position state, terminal ownership, and pulse-ledger bookkeeping. Its transitions are exercised by host tests; it is not a hardware measurement source. |
| `components/stepper_executor` | Single-axis finite-pulse RMT TX executor, non-DMA in the validated setup. It owns STEP/DIR/EN electrical actions, finite burst lifecycle, stop, and fault cleanup. Normal Stop stops STEP and preserves the driver-enable state; fault isolation is a separate path. |
| `components/yaw_observer` | AS5600 I2C sampling on GPIO8/9 and publication of diagnostic snapshots. Its own boot/session reference is diagnostic only; positive yaw maps to decreasing sensor RAW. Sampling gaps invalidate continuity rather than estimating unseen movement. |
| `components/yaw_feedback` | Consumes cached observer snapshots and evaluates sample health/freshness/stability and measured yaw for the controller. It is not a sensor bus driver, GPIO/RMT owner, or independent task. Controller policy can use its result to gate successful completion; the observer itself does not decide motion success. |
| `components/safety_manager` | Present as an initialization stub; no independent safety-manager policy/state machine is implemented there. Safety behavior currently resides in the motion controller/executor paths. |
| `components/status_reporter` | Present as an initialization stub; no independent periodic status-reporting subsystem is implemented there. |
| `tests/host` | Host harnesses compile production C with injected clock, task, sensor, transport, and executor shims. They validate software transitions and error handling, not physical GPIO/RMT/I2C waveforms or motor position. |

## Main initialization and runtime flow

1. `app_main` initializes controller-owned GPIO safety and controller state; the expected boot state is EN HIGH, STEP LOW, and controller `UNREFERENCED`.
2. It establishes the UART/log TX serialization path, starts serial transport and protocol, and initializes the status stub.
3. It registers motion/Stop handling when controller initialization succeeded, then starts the read-only observer.
4. The main task receives framed NDJSON and dispatches it through the protocol layer. Motion execution is owned by the controller worker rather than waiting synchronously in the UART receive loop.
5. A first accepted motion lazily enables the driver, performs the provisional settle/reference sequence, establishes controller reference, then runs finite primary RMT output and fresh feedback verification. Depending on the measured error and bounded policy, correction/reverification may follow before one terminal is claimed.

The exact protocol fields, error mapping, and terminal contract are not duplicated here; use the frozen protocol documents and the corresponding source checkpoint.

## Capability/evidence ledger

Evidence grades inherit Root `docs/CHARACTER_DOCK_ENGINEERING_RULES.md` (E0-E5). E2 automation does not imply E4 hardware behavior, and historical E4 does not mean the current image was rerun.

| Capability | Software / automation evidence | Hardware evidence and boundary |
| --- | --- | --- |
| Protocol lifecycle | V0.2 implementation and host protocol/worker tests are part of the `7ddc61e` code line; 194/194 host tests recorded at that checkpoint. | Earlier protocol lifecycle and yaw motion have bounded hardware records. Do not infer every V0.2 branch or current image identity from those records. |
| Observer | Read-only AS5600 observer and state tests; observer continuity/session semantics are exercised in host tests. | Historical Gate A/B/C/D records verified boot sampling, direction/continuity, motion coexistence, and repeat endpoints in specified sessions. Hardware RAW wrap remains NOT VERIFIED. |
| Energized controller/feedback reference | Lazy arm/reference and feedback-reference state paths covered by transaction/worker tests. | Startup Reference SR-1 was recorded PASS: first `target=0` establishes references with the production zero-pulse path; subsequent +45 used 400 nominal pulses and observer delta about +44.38 degrees. This is bounded evidence, not calibration. |
| Feedback-gated completion | Fresh/stable feedback, verification, terminal ownership and deadline paths are host-tested. | CL1_HW1 +15 measured 14.766 degrees with +0.234 degree error; CL1_HW2 +45 measured 45.176 degrees with -0.176 degree error. Both completed without correction. This establishes feedback-gated success for those cases, not product precision. |
| Correction | Bounded correction/reverify logic is covered by host tests at `7ddc61e`. | The `7ddc61e` CL1_HW1/HW2 sessions did not naturally trigger correction. Root memory additionally records normal positive and negative correction hardware branches in a later integration context, but its flashed Firmware image identity is not recorded; do not attribute that result to a known binary. Abnormal/non-convergent branches remain unverified. |
| Stop and timeout | Single-owner terminal arbitration, generation checks, and atomic deadline arbitration are software-tested; the earlier P1 deadline race was closed before the `7ddc61e` checkpoint. | Earlier open-loop Stop/restart has bounded hardware evidence. Do not generalize it to every closed-loop phase, timeout, callback, or fault-injection path. |
| RMT executor | Finite pulse count, burst lifecycle, stop/fault cleanup behavior have host coverage. | Single-yaw finite RMT movement, direction, profile, and selected Stop behavior were historically verified. Host pulse ledgers are not instrumented electrical edge counts. |

## Build and host-test entry point

The recorded host test command in `tests/host/README.md` uses the local ESP-IDF v5.5.5 environment and a host C compiler, then runs `python -m unittest discover -s tests/host -v`. The documented setup may use a temporary compiler path outside the repository; that tool is not a Firmware dependency to commit. ESP-IDF build target is `esp32s3`. At `7ddc61e`, the recorded image size was approximately 277,216 bytes. See the actual test README and build logs for command/environment details; this summary does not claim a fresh run.

## Evidence rule

Apply Root E0-E5 without redefining it. A code commit is not a hardware acceptance; a host PASS is not hardware PASS; a build PASS is not product PASS; and a historical hardware report is scoped to its documented source/image, board, power, session, and action. When these are missing, record the gap rather than reconstructing identity from dates or nearby commits.
