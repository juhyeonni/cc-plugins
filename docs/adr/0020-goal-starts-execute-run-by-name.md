# A goal run starts the saved workflow execute-run by name

Status: Accepted, amended by #409

`goal` reads the run's steps from its own reference file, `plugins/macro-loop/reference/run.md`, and starts the saved workflow `macro-loop:execute-run` with the Workflow tool's `name`. It never starts it by `scriptPath` and never runs its script inline. If the saved workflow is refused or not found, the run stops and says so. `goal` keeps `disable-model-invocation`.

Why: the person started `goal`, so the run is theirs. A run started by `scriptPath` or inline is not the saved workflow the person approved: the #260 run used `scriptPath` from the dev checkout and mixed an installed verifier with main's `verdict.mjs`. Lifting `disable-model-invocation` would let the model start the costly workflow on its own.

Amended by #409: the run's steps were a command of their own, `/macro-loop:execute`, until `goal` took it over. The saved workflow keeps its name.

Source: #232 (https://github.com/juhyeonni/cc-plugins/issues/232#issuecomment-7193937638)
