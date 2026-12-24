# Mote: notes for agents

## Sessions
- Start a fresh session for each new request. Also hand off once context passes ~200K tokens or the session has sat idle for more than an hour. Judge by context size, not by number of prompts.
- Review agents only read. If one does produce a working diff, keep it; do not revert it and implement the same plan again.
- Give small, tightly coupled tasks to one implementer, not a chain of agents that each reload the same files.

## Dev servers
- Prefer `preview_start` / `preview_stop`. Otherwise stop a server by its port, because `pkill -f "vite --port N"` does not match the real `vite.js --port N` process.
- Use the port Vite printed at startup. It moves to the next free port when 5173 is taken, so 5173 may belong to something else.
- Check that the listener runs from this checkout before stopping it:
  ```bash
  PORT=5174 # the port Vite printed
  PID=$(lsof -ti "tcp:$PORT" -sTCP:LISTEN)
  lsof -a -p "$PID" -d cwd -Fn # must print this checkout's path
  ```
  Then run `kill "$PID"`, and confirm that port is free before reporting the server as stopped.

## Measuring performance
- The app pauses its loop when hidden, and an off-screen preview pane may not paint even while `document.hidden` is `false`. Check that frames advance before trusting a number or awaiting `requestAnimationFrame`.
- Run timing benchmarks alone, interleave A and B, and include an idle control.
- Do not time canvas work with `getImageData`: the readback can move the canvas to software rendering.

## Tooling
- Lint, typecheck, test and build take 1–2 s each. Do not spend effort caching them.
- `ci` is a required check, so adding `paths-ignore` to its workflow would leave docs-only PRs unable to merge.
