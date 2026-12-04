import { installSitePointer } from "./site-pointer";
import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { Repl } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing Monkey REPL root");

const pointer = Layer.effectDiscard(
	Effect.acquireRelease(Effect.sync(installSitePointer), (dispose) =>
		Effect.sync(dispose),
	),
);
Layer.merge(BrowserHost.mount(Repl, {}, root), pointer).pipe(
	Layer.launch,
	Effect.runFork,
);
