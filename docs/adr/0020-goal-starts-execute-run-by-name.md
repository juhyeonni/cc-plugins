# A goal run starts the saved workflow execute-run, never a script of its own

Status: Accepted, amended by #409 and #413

`goal` reads the run's steps from its own reference file, `plugins/macro-loop/reference/run.md`, and starts the saved workflow `macro-loop:execute-run` once per Issue, through a small wrapper script that `execute.mjs` prints. The wrapper only names the run after its Issue and calls the saved workflow. It is the only inline script allowed to: the hook `verifier-repo.mjs` refuses any other script, and any `scriptPath`, given the args of such a run. A script's text cannot tell which workflow it calls, so the hook goes by the args. `goal` never starts the workflow by `scriptPath` and never runs its script inline. If the saved workflow is refused or not found, the run stops and says so. `goal` keeps `disable-model-invocation`.

Why: the person started `goal`, so the run is theirs. A run started by `scriptPath` or inline is not the saved workflow the person approved: the #260 run used `scriptPath` from the dev checkout and mixed an installed verifier with main's `verdict.mjs`. Lifting `disable-model-invocation` would let the model start the costly workflow on its own.

Amended by #409: the run's steps were a command of their own, `/macro-loop:execute`, until `goal` took it over. The saved workflow keeps its name.

Amended by #413: `goal` started the workflow by the Workflow tool's `name`, once for all Issues, because runs of one saved workflow all show the same name (#111). The wrapper gives each run its own name, so an Issue no longer waits for the slowest one.

Source: #232 (https://github.com/juhyeonni/cc-plugins/issues/232#issuecomment-7193937638)
