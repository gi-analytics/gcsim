# KodieCalcs fork of gcsim

This is a fork of [gcsim](https://github.com/genshinsim/gcsim), the Genshin Impact combat simulator
built by the gcsim contributors. Almost all of the code here is theirs: the simulation core,
character, weapon and artifact implementations, frame data and the WASM build. This fork adds kits
and changes on top of it; see the commit history for what differs from upstream.

Licensing follows upstream: gcsim is licensed under the AGPLv3 since 2026-09-19 (see `LICENSE`),
and code released up to v2.47.2 remains available under the MIT License (see `LICENSE-MIT`).
Changes in this fork are released under the same AGPLv3 terms.

Upstream's original README follows.

---

# Overview

gcsim is a Monte Carlo simulation tool used to model Genshin Impact's combat. The user can input a set of characters, targets, options, and actions to perform, and then gcsim executes these actions. It outputs a variety of results, such as mean DPS and the DPS distribution across iterations. The user can also scroll through a sample of 1 iteration, which comprehensively lists every action, damage instance, reactions, buffs, etc. frame by frame.

# Getting Started

Primary usage of gcsim is through the webapp: [https://gcsim.app](https://gcsim.app). You also can download the latest build and run it as a CLI [here](https://github.com/genshinsim/gcsim/releases). Our [docs](https://docs.gcsim.app/guides/building_a_simulation_basic_tutorial) explain how to write and understand configs.

Issues and questions about gcsim itself can be shared with the upstream project (see its repository).

## License and status

This is a modified fork of [genshinsim/gcsim](https://github.com/genshinsim/gcsim) under the AGPL-3.0 (see `LICENSE`, `LICENSE-MIT` and `NOTICE`; modified 2026-12). It is not affiliated with or supported by the gcsim team, results may differ from gcsim.app, and bugs go to this repository, not upstream.


## Project Status

The project is entirely volunteer driven and under constant development as Genshin Impact is a live service game. A large majority of units, items, and game mechanics have been implemented, however there are limitations described in our [issues](https://github.com/genshinsim/gcsim/issues?q=is%3Aopen+is%3Aissue). Additionally, manpower is limited to provide timely releases especially as 5.8+ units require significant changes to the codebase to support.

## Contributing

Here are a few ways to help improve the quality of gcsim:
- Record exhaustive frame counts of new unit actions, methodology detailed [here](https://docs.gcsim.app/mechanics/frames/).
- Validate gameplay and sim results, ensure the sim can reproduce damage calculations, reactions, and buff uptimes faithfully.
- Build action lists aka "rotations" for any team composition and submit them to the [Config Database](https://simpact.app/).
- Use gcsim for gear, rotation, and team comparisons, while scrutinizing both expected and unexpected results. This is the best way potential issues can be spotted.

gcsim is always looking for volunteers and developers. If you would like to contribute, please look at the [contributing guidelines](CONTRIBUTING.md).
