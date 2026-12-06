// Waits 30 seconds, so the agent can read the parked list again later.
await new Promise((r) => setTimeout(r, 30_000));
console.log('waited 30 s');
